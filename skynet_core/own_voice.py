"""Skynet's own voice: a speech model on this computer's processor, with no internet and no key.

The model is Supertonic 3 by Supertone (OpenRAIL-M: any use except harmful ones; 31 languages with Ukrainian), int8, run by
sherpa-onnx, the same library that listens. It is fetched once, 129 MB. Four seconds of speech take under a second on four
cores, and the window asks for one sentence at a time, so an answer starts to sound while it is still being written.
Measured numbers are in docs/speech.md."""

from __future__ import annotations

import asyncio
import io
import logging
import os
import threading
import time
import wave
from pathlib import Path
from typing import Any

import numpy as np

from .ears.fetch import download
from .spoken import aloud

log = logging.getLogger(__name__)

ARCHIVE = "https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/sherpa-onnx-supertonic-3-tts-int8-2026-05-11.tar.bz2"
ARCHIVE_BYTES = 128_774_318
FILES = {
    "duration_predictor.int8.onnx": "c3eb91414d5ff8a7a239b7fe9e34e7e2bf8a8140d8375ffb14718b1c639325db",
    "text_encoder.int8.onnx": "c7befd5ea8c3119769e8a6c1486c4edc6a3bc8365c67621c881bbb774b9902ff",
    "vector_estimator.int8.onnx": "20cd86fa5c6effedfda0e7cffe5b0569ca401c440a0c3a1d72bf39286c0db3fd",
    "vocoder.int8.onnx": "e923d60f53f95eb1ce235f1dc33ec56d9c057823c96fa6f8acf98f32b0da6152",
    "tts.json": "42078d3aef1cd43ab43021f3c54f47d2d75ceb4e75f627f118890128b06a0d09",
    "unicode_indexer.bin": "8402ca48e5189a8950138580b0fff64db6f072f24ac07cd54ba8b2fbb9883b30",
    "voice.bin": "67d5209b0ee8ce6c74105ffbe12fe6a7628aea3b4ba2fcb308a4a67938a93ce8",
}
UNPACKED = 140 * 2**20
IDLE_S = 30 * 60
STEPS = 6       # more steps are slower, and by ear of the recognizer not clearer (docs/speech.md)
LOUD = 0.1      # the model speaks quietly: every piece is brought to one level
# the window's voice -> number in the model. The first of each kind is the one the recognizer understood best.
VOICES = {"male": 9, "male2": 7, "male3": 6, "male4": 8, "male5": 5, "female": 4, "female2": 1, "female3": 0, "female4": 2, "female5": 3}


def tidy(s: np.ndarray, rate: int) -> np.ndarray:
    """One level, and no long silence around the words: pieces follow each other as one speech."""
    if not len(s):
        return s
    win = rate // 100
    level = np.sqrt((s[: len(s) // win * win].reshape(-1, win) ** 2).mean(1))
    voiced = np.flatnonzero(level > max(0.004, level.max(initial=0) * 0.03))
    if not len(voiced):
        return s
    s = s[max(0, voiced[0] * win - rate // 25): (voiced[-1] + 1) * win + rate // 6]
    rms = float(np.sqrt((level[voiced] ** 2).mean()))
    return s * min(LOUD / rms, 0.95 / float(np.abs(s).max()))


class OwnVoice:
    """Loaded when first asked, dropped after half an hour of rest."""

    def __init__(self, folder: Path) -> None:
        self.folder = folder / "supertonic-3"
        self.part: float | None = None  # 0..1 while it is being fetched
        self.error = ""
        self._tts: Any = None
        self._gate = asyncio.Lock()
        self._one = threading.Lock()
        self._over = threading.Event()  # Skynet is closing
        self._used = 0.0
        self._rest: asyncio.Task[None] | None = None
        self._fetching: asyncio.Task[None] | None = None

    def here(self) -> bool:
        return all((self.folder / n).is_file() for n in FILES)

    def state(self) -> dict[str, Any]:
        return {"here": self.here(), "part": self.part, "error": self.error}

    def fetch(self) -> asyncio.Task[None]:
        """Starts the download, or gives the one that already goes. Never raises: the reason is in `error`."""
        if self._fetching is None or self._fetching.done():
            self._fetching = asyncio.create_task(self._fetch())
        return self._fetching

    async def _fetch(self) -> None:
        if self.here():
            return
        self.part, self.error = 0.0, ""

        def step(got: int) -> None:
            self.part = min(0.99, got / ARCHIVE_BYTES)

        try:
            await asyncio.to_thread(download, self.folder, ARCHIVE, ARCHIVE_BYTES, FILES, UNPACKED, step, None, self._over)
        except RuntimeError as e:
            self.error = str(e)
        except Exception as e:  # noqa: BLE001 - network, disk and archive errors alike
            log.warning("own voice: %s", e)
            self.error = "голос не завантажився, перевір інтернет"
        finally:
            self.part = None

    async def close(self) -> None:
        self._over.set()
        for t in (self._rest, self._fetching):
            if t:
                t.cancel()
        self._tts = None

    async def _let_go(self) -> None:
        while self._tts is not None:
            await asyncio.sleep(60)
            if time.monotonic() - self._used > IDLE_S:
                self._tts = None

    def _load(self) -> Any:
        import sherpa_onnx as so

        d = self.folder
        # half of the processor: the recognizer listens at the same time, so that Skynet can be interrupted
        threads = int(os.environ.get("SKYNET_TTS_THREADS") or min(4, max(2, (os.cpu_count() or 4) // 2)))
        parts = so.OfflineTtsSupertonicModelConfig(
            duration_predictor=str(d / "duration_predictor.int8.onnx"), text_encoder=str(d / "text_encoder.int8.onnx"),
            vector_estimator=str(d / "vector_estimator.int8.onnx"), vocoder=str(d / "vocoder.int8.onnx"),
            tts_json=str(d / "tts.json"), unicode_indexer=str(d / "unicode_indexer.bin"), voice_style=str(d / "voice.bin"))
        return so.OfflineTts(so.OfflineTtsConfig(model=so.OfflineTtsModelConfig(supertonic=parts, num_threads=threads)))

    def _read(self, tts: Any, text: str, sid: int, speed: float) -> bytes:
        import sherpa_onnx as so

        how = so.GenerationConfig()
        how.sid, how.num_steps, how.speed, how.extra = sid, STEPS, speed, {"lang": "uk"}
        with self._one:
            out = tts.generate(text, how)
        sound = tidy(np.array(out.samples, np.float32), out.sample_rate)
        if not len(sound):
            raise RuntimeError("голос нічого не сказав")
        buf = io.BytesIO()
        with wave.open(buf, "wb") as w:
            w.setparams((1, 2, out.sample_rate, 0, "NONE", ""))
            w.writeframes((np.clip(sound, -1, 1) * 32767).astype("<i2").tobytes())
        return buf.getvalue()

    async def say(self, text: str, voice: str = "male", speed: float = 1.0) -> bytes:
        """WAV of the text. The files must be here. Raises whatever the library raises."""
        async with self._gate:
            self._used = time.monotonic()
            if self._tts is None:
                self._tts = await asyncio.to_thread(self._load)
            tts = self._tts
            if self._rest is None or self._rest.done():
                self._rest = asyncio.create_task(self._let_go())
        return await asyncio.to_thread(self._read, tts, aloud(text), VOICES[voice], speed)
