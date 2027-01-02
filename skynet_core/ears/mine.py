"""Whose voice it is. The person says a few phrases once; after that Skynet can tell them from a video, a guest or a game.

The model is CAM++ by 3D-Speaker (Apache-2.0), 27 MB, run by sherpa-onnx on the processor. What is kept is not a recording
but a few hundred numbers in <data>/my-voice.json; they never leave this computer. This is a filter against a stranger's
sound, not a lock: a good imitation or a recording of the person can pass, so nothing dangerous hangs on it alone."""

from __future__ import annotations

import asyncio
import json
import logging
import threading
from pathlib import Path
from typing import Any, Callable

import numpy as np

from .fetch import small

log = logging.getLogger(__name__)

RATE = 16_000
URL = ("https://github.com/k2-fsa/sherpa-onnx/releases/download/speaker-recongition-models/"
       "3dspeaker_speech_campplus_sv_zh_en_16k-common_advanced.onnx")
NAME, SHA = "voice.onnx", "53cab20ba8f2eb2f6e2d89ecc18e88ef3222169b61b4419cbc13666744a4574b"
NEED, PHRASE_S = 4, 1.5      # so many phrases, each with this much voice, make a portrait
SAME = 0.40                  # two phrases of one lesson must be this alike, or somebody else spoke
USUAL, SHORT, STRICT = 0.38, 0.28, 0.45   # measured in docs/speech.md
WHISPER = 0.20               # a whisper has no pitch and is less alike to the same voice, but strangers are still further
WHISPER_SHORT = 0.13
PITCH = 0.75                 # less periodic than this is a whisper: about 0.6 against 0.9 of a voice
SHORT_S = 1.0                # less voice than this says little about who it was


def voiced(x: np.ndarray) -> np.ndarray:
    """Without the silence around the words."""
    n = RATE // 100
    if len(x) < n * 10:
        return x
    e = np.sqrt((x[: len(x) // n * n].reshape(-1, n) ** 2).mean(1))
    loud = np.flatnonzero(e > max(1e-4, float(np.quantile(e, 0.97)) * 0.08))
    return x[loud[0] * n: (loud[-1] + 1) * n] if len(loud) else x[:0]


def whispered(x: np.ndarray) -> bool:
    """No pitch even in the louder half of the sound."""
    n = RATE // 25
    x = voiced(x)
    if len(x) < 4 * n:
        return False
    f = np.stack([x[i: i + n] for i in range(0, len(x) - n + 1, n // 2)])
    e = (f**2).mean(1)
    f = f[e >= np.quantile(e, 0.6)]
    s = np.fft.rfft(f - f.mean(1, keepdims=True), 2048)
    s[:, 2048 * 1000 // RATE:] = 0
    r = np.fft.irfft(np.abs(s) ** 2)[:, :n]
    r = r / (r[:, :1] + 1e-12) * n / (n - np.arange(n))
    return float(np.quantile(r[:, RATE // 400: RATE // 70].max(1), 0.7)) < PITCH


class Mine:
    def __init__(self, data: Path, models: Path) -> None:
        self.folder, self.file = models / "whose-voice", data / "my-voice.json"
        self.portrait: np.ndarray | None = None
        self._net: Any = None
        self._lock = threading.Lock()
        self._over = threading.Event()
        try:
            v = np.array(json.loads(self.file.read_text(encoding="utf-8"))["voice"], np.float32)
            self.portrait = v / np.linalg.norm(v) if v.ndim == 1 and len(v) > 50 else None
        except (OSError, ValueError, KeyError, TypeError):
            pass

    @property
    def known(self) -> bool:
        return self.portrait is not None

    @property
    def ready(self) -> bool:
        """The model is loaded."""
        return self._net is not None

    def close(self) -> None:
        self._over.set()

    async def get(self) -> None:
        """RuntimeError has a text for the person."""
        if self._net is None:
            await asyncio.to_thread(self._load)

    async def soon(self) -> None:
        """The same for those who can do without: no internet is not their trouble."""
        try:
            await self.get()
        except Exception as e:  # noqa: BLE001
            log.info("no model of voices yet: %s", e)

    def _load(self) -> None:
        with self._lock:
            if self._net is not None:
                return
            small(self.folder, URL, NAME, SHA, self._over)
            import sherpa_onnx as so

            self._net = so.SpeakerEmbeddingExtractor(so.SpeakerEmbeddingExtractorConfig(model=str(self.folder / NAME), num_threads=1))

    def print(self, x: np.ndarray) -> np.ndarray:
        with self._lock:
            s = self._net.create_stream()
            s.accept_waveform(RATE, x)
            s.input_finished()
            v = np.array(self._net.compute(s), np.float32)
        return v / (np.linalg.norm(v) + 1e-9)

    def score(self, x: np.ndarray) -> float:
        """How much it sounds like the person, about 0.2 for a stranger and 0.6 for the person. Blocks for some 30 ms.
        If somebody else is heard in the same phrase, the best second and a half counts."""
        x = voiced(x)
        if self.portrait is None or len(x) < RATE // 4:
            return 0.0
        win = int(1.6 * RATE)
        parts = [x] + ([x[i: i + win] for i in range(0, len(x) - win + 1, win)][:6] if len(x) > 2 * win else [])
        return max(float(self.print(p) @ self.portrait) for p in parts)

    def alike(self, a: np.ndarray, b: np.ndarray) -> float:
        """Of two sounds: near 0 for different voices. 0 also while the model is not here yet."""
        a, b = voiced(a), voiced(b)
        if self._net is None or min(len(a), len(b)) < RATE // 4:
            return 0.0
        return float(self.print(a) @ self.print(b))

    def passes(self, x: np.ndarray, strict: bool = False) -> bool:
        short = len(voiced(x)) < SHORT_S * RATE
        need = STRICT if strict else (WHISPER_SHORT if short else WHISPER) if whispered(x) else SHORT if short else USUAL
        got = self.score(x)
        log.debug("voice %.2f, needed %.2f", got, need)
        return got >= need

    def keep(self, phrases: list[np.ndarray]) -> None:
        v = np.mean([self.print(voiced(x)) for x in phrases], 0)
        self.portrait = v / np.linalg.norm(v)
        self.file.parent.mkdir(parents=True, exist_ok=True)
        self.file.write_text(json.dumps({"voice": [round(float(a), 5) for a in self.portrait]}), encoding="utf-8")

    def forget(self) -> None:
        self.portrait = None
        self.file.unlink(missing_ok=True)


class Lesson:
    """A recognizer that writes nothing down: it collects phrases until the portrait is ready.
    Tells say(kind, how many are ready): 'got', 'short', 'other' (another voice), 'done'."""

    def __init__(self, mine: Mine, voices: Callable[[], Any]) -> None:
        self.mine, self.voices = mine, voices
        self.queue: asyncio.Queue[bytes | None] = asyncio.Queue()

    def feed(self, pcm: bytes) -> None:
        self.queue.put_nowait(pcm)

    def finish(self) -> None:
        self.queue.put_nowait(None)

    async def run(self, say: Callable[[str, int], None]) -> None:
        from .local import Louder, to_float

        ear, louder = self.voices(), Louder()
        got: list[np.ndarray] = []
        prints: list[np.ndarray] = []
        now: list[np.ndarray] = []
        quiet = 0.0
        while (pcm := await self.queue.get()) is not None:
            x = to_float(pcm)
            ear.accept_waveform(louder(x))
            while not ear.empty():
                ear.pop()
            if ear.is_speech_detected():
                now.append(x)
                quiet = 0.0
            elif now:
                now.append(x)
                quiet += len(x) / RATE
            if not now or quiet < 0.6:
                continue
            phrase, now = voiced(np.concatenate(now)), []
            if len(phrase) < PHRASE_S * RATE:
                say("short", len(got))
                continue
            v = await asyncio.to_thread(self.mine.print, phrase)
            if prints and np.mean([float(v @ p) for p in prints]) < SAME:
                if len(got) == 1:  # who of the two is the person is not known: the lesson begins with the new one
                    got, prints = [], []
                say("other", len(got))
                if got:
                    continue
            got.append(phrase)
            prints.append(v)
            if len(got) >= NEED:
                await asyncio.to_thread(self.mine.keep, got)
                say("done", len(got))
                return
            say("got", len(got))
