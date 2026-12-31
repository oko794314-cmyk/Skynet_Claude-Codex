"""«Скайнет, прокидайся»: the microphone waits for one phrase, and a voice chat begins.

Two steps, so that waiting costs almost nothing. A 6 MB keyword model (sherpa-onnx, Apache-2.0) listens all the time for
the sounds of the word «Скайнет»: about 2 % of one processor core. It is easily mistaken, so what it noticed is then
checked: is it the voice of the person, and does the big recognizer read there the phrase that was chosen. The sound stays
in memory for some seconds and is not saved or sent anywhere."""

from __future__ import annotations

import asyncio
import logging
import threading
import time
from collections import deque
from pathlib import Path
from typing import Any, Callable

import numpy as np

from .fetch import download
from .phrases import wakes

log = logging.getLogger(__name__)

RATE = 16_000
ARCHIVE = "https://github.com/k2-fsa/sherpa-onnx/releases/download/kws-models/sherpa-onnx-kws-zipformer-zh-en-3M-2025-12-20.tar.bz2"
ARCHIVE_BYTES = 32_885_699
_E = "epoch-13-avg-2-chunk-16-left-64"
FILES = {
    f"encoder-{_E}.int8.onnx": "408bbd740838c42d5bf6d1c5b80b3c88b616c7860b92d980328b5b068c76ae48",
    f"decoder-{_E}.onnx": "63a22dd60f40fff082ac3e09afa507f6787da36df76ded2fbe145fa233e22c21",
    f"joiner-{_E}.int8.onnx": "190d4067b4cc20b72a42a1916e69d92052000fb7051a427ebb1bc72a69207dc1",
    "tokens.txt": "2d3f32311f9b692b964da3c90e830258d3e78e013cb0c992dbfb15cd5a1a71b0",
}
UNPACKED = 8 * 2**20
# «Скайнет» as an English ear writes it down; the model knows only English and Chinese sounds
SOUNDS = ("S K AY1 N EH1 T|S K AY1 N EH2 T|S K AY2 N EH1 T|S K AY0 N EH1 T|S K AA1 Y N EH1 T|S K AY1 N IH0 T|S K AY1 N AH0 T|"
          "S K AY1 N AE1 T|S K AY1 N EH1 D|S K AY1 M EH1 T|S K AY1 N EY1 T|S G AY1 N EH1 T|S K AY1 N EH1|S K AY1 N EH0|"
          "S K AY1 N IH1|S K AY1 N AH0|S K AY1 N Y EH1|K AY1 N EH1 T|S K AA1 N EH1 T").split("|")
SCORE, THRESHOLD = 4.0, 0.03   # generous: the second step is strict
BEFORE_S = 2.5                 # «Гей, Скайнет»: what was said before the name
AFTER_S, PAUSE_S, LONGEST_S = 0.7, 0.6, 7.0
QUIET = 0.0015


def fetch(folder: Path, over: threading.Event) -> None:
    if not all((folder / n).is_file() for n in FILES):
        download(folder, ARCHIVE, ARCHIVE_BYTES, FILES, UNPACKED, lambda n: None, None, over)


def spotter(folder: Path) -> Any:
    import sherpa_onnx as so

    words = folder / "skynet.txt"
    words.write_text("".join(f"{s} @SKYNET\n" for s in SOUNDS), encoding="utf-8")
    return so.KeywordSpotter(tokens=str(folder / "tokens.txt"), encoder=str(folder / f"encoder-{_E}.int8.onnx"),
                             decoder=str(folder / f"decoder-{_E}.onnx"), joiner=str(folder / f"joiner-{_E}.int8.onnx"),
                             keywords_file=str(words), num_threads=1, keywords_score=SCORE, keywords_threshold=THRESHOLD)


class Wake:
    """Eats the sound of the microphone like a recognizer; woke(rest) is called when the phrase was said."""

    def __init__(self, folder: Path, model: Any, mine: Any, phrase: Callable[[], str], woke: Callable[[str], None],
                 busy: Callable[[], bool] = lambda: False, over: threading.Event | None = None) -> None:
        self.folder, self.model, self.mine, self.phrase, self.woke = folder / "wake-word", model, mine, phrase, woke
        self.over = over or threading.Event()
        self.queue: asyncio.Queue[bytes | None] = asyncio.Queue()
        self.ready = False
        self.busy = busy    # Skynet already listens to the person some other way

    def feed(self, pcm: bytes) -> None:
        if self.ready:
            self.queue.put_nowait(pcm)

    def finish(self) -> None:
        self.queue.put_nowait(None)

    async def run(self, say: Any = None) -> None:
        await asyncio.to_thread(fetch, self.folder, self.over)
        if self.mine.known:
            await self.mine.get()
        net = await asyncio.to_thread(spotter, self.folder)
        stream = net.create_stream()
        past: deque[np.ndarray] = deque()
        size, quiet, self.ready = 0, 0.0, True

        def spot(x: np.ndarray) -> bool:
            nonlocal stream
            stream.accept_waveform(RATE, x)
            hit = False
            while net.is_ready(stream):
                net.decode_stream(stream)
                if net.get_result(stream):
                    hit = True
                    net.reset_stream(stream)
            return hit

        while (pcm := await self.queue.get()) is not None:
            x = np.frombuffer(pcm, "<i2").astype(np.float32) / 32768
            past.append(x)
            size += len(x)
            while size - len(past[0]) >= BEFORE_S * RATE:
                size -= len(past.popleft())
            loud = float(np.sqrt(np.mean(x * x))) if len(x) else 0.0
            quiet = 0.0 if loud > QUIET else quiet + len(x) / RATE
            if quiet > 1.5 or self.busy():  # silence costs nothing at all
                continue
            if not await asyncio.to_thread(spot, x):
                continue
            sound = await self._rest(list(past))
            stream = net.create_stream()
            past.clear()
            size = 0
            if sound is None:
                return
            await self._check(sound)
            while self.queue.qsize() > 20:  # what was said during the check is old by now
                self.queue.get_nowait()

    async def _rest(self, parts: list[np.ndarray]) -> np.ndarray | None:
        """Up to the end of the phrase: perhaps the person goes on, «…прокидайся, відкрий ютуб»."""
        top = max(float(np.sqrt(np.mean(p * p))) for p in parts if len(p))
        got = quiet = 0.0
        while got < LONGEST_S and (got < AFTER_S or quiet < PAUSE_S):
            pcm = await self.queue.get()
            if pcm is None:
                return None
            x = np.frombuffer(pcm, "<i2").astype(np.float32) / 32768
            parts.append(x)
            got += len(x) / RATE
            quiet = 0.0 if float(np.sqrt(np.mean(x * x))) > max(QUIET, top * 0.12) else quiet + len(x) / RATE
        return np.concatenate(parts)

    async def _check(self, sound: np.ndarray) -> None:
        t = time.monotonic()
        try:
            if self.mine.known:
                await self.mine.get()
                if not await asyncio.to_thread(self.mine.passes, sound):
                    log.info("wake: another voice")
                    return
            await self.model.get("uk")
            text = await asyncio.to_thread(self.model.text, sound, "uk")
        except RuntimeError as e:
            log.warning("wake: %s", e)
            return
        rest = wakes(text, self.phrase())
        log.info("wake: %s in %.1f s", "yes" if rest is not None else "not the phrase", time.monotonic() - t)
        if rest is not None and not self.busy():
            self.woke(rest)
