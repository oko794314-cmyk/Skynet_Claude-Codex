"""«Скайнет, прокидайся»: the microphone waits for one phrase, and a voice chat begins.

Two steps, so that waiting costs almost nothing. A 6 MB keyword model (sherpa-onnx, Apache-2.0) listens all the time for
the sounds of the word «Скайнет»: about 2 % of one processor core. It is easily mistaken, so what it noticed is then
checked: is it the voice of the person, and does the big recognizer read there the phrase that was chosen. The sound stays
in memory for some seconds and is not saved or sent anywhere.

A phrase the person has recorded may be any («Доброго ранку, друже»), and the keyword model does not know its sounds.
Then, and also when the voice of the person is known, the first step is the voice itself: only what sounds like the
person is read. A recorded phrase is compared not with how it is spelled but with what the same recognizer heard in the
recording, so its mistakes are the same both times."""

from __future__ import annotations

import asyncio
import json
import logging
import threading
import time
from collections import deque
from pathlib import Path
from typing import Any, AsyncIterator, Callable

import numpy as np

from .fetch import download
from .mine import SHORT, WHISPER, voiced, whispered
from .phrases import bare, plain, wakes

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
AFTER_S, PAUSE_S, LONGEST_S = 0.5, 0.35, 7.0
QUIET = 0.0006         # a whisper into a quiet microphone is still louder


LETTERS, VOICE_S, LONG_S = 8, 0.6, 4.0   # a recorded phrase: at least so many letters and so much voice, and not longer
SURE = 0.3     # the voice detector, the same as for the microphone
OWN_PAUSE_S, EARLY_S = 0.35, 0.1   # it is read already at the shorter pause, and counts if the person was silent till the longer one
ALIKE = 0.72   # letters; less than for a written phrase, because the voice is checked too


class Phrase:
    """The phrase in the person's own voice: <data>/my-phrase.json has the words, their length and the numbers of the
    voice, not the recording."""

    def __init__(self, data: Path) -> None:
        self.file = data / "my-phrase.json"
        self.text, self.seconds, self.voice = "", 0.0, np.zeros(0, np.float32)
        try:
            d = json.loads(self.file.read_text(encoding="utf-8"))
            text, seconds, voice = str(d["text"]), float(d["seconds"]), np.array(d["voice"], np.float32)
            if text and voice.ndim == 1 and len(voice) > 50:
                self.text, self.seconds, self.voice = text, seconds, voice
        except (OSError, ValueError, KeyError, TypeError):
            pass

    @classmethod
    def written(cls, text: str, voice: np.ndarray) -> Phrase:
        """A phrase that was not recorded, for a person whose voice is known: the same quick way, nothing is saved."""
        p = cls.__new__(cls)
        p.text, p.seconds, p.voice = text, 0.075 * len("".join(bare(text))), voice
        return p

    def keep(self, text: str, seconds: float, voice: np.ndarray) -> None:
        self.text, self.seconds, self.voice = text, seconds, voice
        self.file.parent.mkdir(parents=True, exist_ok=True)
        self.file.write_text(json.dumps({"text": text, "seconds": round(seconds, 2), "voice": [round(float(a), 5) for a in voice]}, ensure_ascii=False), encoding="utf-8")

    def forget(self) -> None:
        self.text = ""
        self.file.unlink(missing_ok=True)


class Take:
    """A recognizer that remembers one phrase. Tells say(kind, text): 'short', 'long', 'other' (not the person), 'done'."""

    def __init__(self, phrase: Phrase, model: Any, mine: Any) -> None:
        self.phrase, self.model, self.mine = phrase, model, mine
        self.queue: asyncio.Queue[bytes | None] = asyncio.Queue()

    def feed(self, pcm: bytes) -> None:
        self.queue.put_nowait(pcm)

    def finish(self) -> None:
        self.queue.put_nowait(None)

    async def run(self, say: Callable[[str, str], None]) -> None:
        await self.model.get("uk")
        async for sound, whole in pieces(self.queue, self.model.voices(sure=SURE), LONG_S + 1, 0.7):
            x = voiced(sound)
            if not whole:
                say("long", "")
                continue
            text = await asyncio.to_thread(self.model.text, sound, "uk") if len(x) >= VOICE_S * RATE else ""
            if len("".join(bare(text))) < LETTERS:
                say("short", text)
                continue
            if self.mine.known and not await asyncio.to_thread(self.mine.passes, sound):
                say("other", text)
                continue
            await asyncio.to_thread(lambda x=x, text=text: self.phrase.keep(text.rstrip("."), len(x) / RATE, self.mine.print(x)))
            say("done", self.phrase.text)
            return


async def pieces(queue: asyncio.Queue[bytes | None], ear: Any, longest: float, pause: float, early: float = 0.0) -> AsyncIterator[tuple[np.ndarray, bool | None]]:
    """What was said between two pauses, with a little of the silence before it. Of a long speech only the beginning
    comes, at once, with False; the rest of it is skipped. With `early` it comes also at so short a pause, with None."""
    from .local import Fallen, Louder

    fallen = Fallen(0.1)
    louder, now, skip, quiet, told = Louder(), [], False, 0.0, False
    before: deque[np.ndarray] = deque(maxlen=6)
    while (pcm := await queue.get()) is not None:
        x = np.frombuffer(pcm, "<i2").astype(np.float32) / 32768
        ear.accept_waveform(louder(x))
        while not ear.empty():
            ear.pop()
        voice = not fallen(x) and ear.is_speech_detected()
        quiet = 0.0 if voice else quiet + len(x) / RATE
        if skip:
            skip = quiet < pause
        elif now or voice:
            now = now or list(before)
            now.append(x)
            size = sum(map(len, now)) / RATE
            if voice:
                told = False
            elif early and not told and early <= quiet < pause and size < longest:
                told = True
                yield np.concatenate(now), None
            if quiet >= pause or size >= longest:
                yield np.concatenate(now), quiet >= pause
                skip, now = quiet < pause, []
        before.append(x)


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

    def __init__(self, folder: Path, model: Any, mine: Any, phrase: Callable[[], str], woke: Callable[..., None],
                 busy: Callable[[], bool] = lambda: False, over: threading.Event | None = None, own: Phrase | None = None) -> None:
        self.own = own if own and own.text else None  # the phrase recorded by the person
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
        if self.own:
            return await self._run_own()
        await asyncio.to_thread(fetch, self.folder, self.over)
        if self.mine.known:
            await self.mine.get()
        from .local import Louder

        net = await asyncio.to_thread(spotter, self.folder)
        stream = net.create_stream()
        past: deque[np.ndarray] = deque()
        size, quiet, self.ready = 0, 0.0, True
        louder = Louder()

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
            if not await asyncio.to_thread(spot, louder(x)):
                continue
            parts = list(past)
            sound = await self._rest(parts)
            stream = net.create_stream()
            past.clear()
            size = 0
            if sound is None:
                return
            if not await self._check(sound):  # perhaps a slow «Скайнет… прокидайся»
                if (sound := await self._rest(parts)) is None:
                    return
                if len(voiced(sound)) and float(np.abs(sound[-int(0.8 * RATE):]).max()) > 4 * QUIET:
                    await self._check(sound)
            while self.queue.qsize() > 20:  # what was said during the check is old by now
                self.queue.get_nowait()

    async def _run_own(self) -> None:
        await self.mine.get()
        await self.model.get("uk")
        self.ready = True
        phrase = self.own
        ready: tuple[int, str] | None = None  # what was read at the short pause
        # of a longer speech the beginning is enough to know whether the phrase is there
        async for sound, whole in pieces(self.queue, self.model.voices(sure=SURE), phrase.seconds * 1.4 + 1.0, OWN_PAUSE_S, EARLY_S):
            x = voiced(sound)
            if self.busy() or len(x) < phrase.seconds * RATE * 0.5:
                continue
            if whole is None or ready is None or len(sound) - ready[0] > (OWN_PAUSE_S - EARLY_S + 0.12) * RATE:
                text = ""
                if await asyncio.to_thread(self._by_the_same, x):
                    await self.model.get("uk")
                    text = await asyncio.to_thread(self.model.text, sound, "uk")
                ready = (len(sound), text)
            if whole is None:
                continue
            text, ready = ready[1], None
            rest = wakes(text, phrase.text, ALIKE)
            if rest is None:
                if whole and self._command(text) and not self.busy():
                    self.woke(plain(text), True)
                continue
            if not whole:  # «…, відкрий ютуб»: to the end of the request
                if (more := await self._rest([sound])) is None:
                    return
                rest = wakes(await asyncio.to_thread(self.model.text, more, "uk"), phrase.text, ALIKE) or rest
            log.info("wake: the recorded phrase")
            if not self.busy():
                self.woke(rest)

    def _by_the_same(self, x: np.ndarray) -> bool:
        n = int(self.own.seconds * 1.2 * RATE)
        parts = [x[i: i + n] for i in range(0, max(1, len(x) - n // 2), n // 2)]
        need = WHISPER if whispered(x) else SHORT
        return any(float(self.mine.print(p) @ self.own.voice) >= need and (not self.mine.known or self.mine.passes(p)) for p in parts)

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

    async def _check(self, sound: np.ndarray) -> bool:
        """False when the name is there, but not yet the phrase."""
        t = time.monotonic()
        try:
            if self.mine.known:
                await self.mine.get()
                if not await asyncio.to_thread(self.mine.passes, sound):
                    log.info("wake: another voice")
                    return True
            await self.model.get("uk")
            text = await asyncio.to_thread(self.model.text, sound, "uk")
        except RuntimeError as e:
            log.warning("wake: %s", e)
            return True
        rest = wakes(text, self.phrase())
        log.info("wake: %s in %.1f s", "yes" if rest is not None else "not the phrase", time.monotonic() - t)
        if self.busy():
            return True
        if rest is not None:
            self.woke(rest)
        elif self._command(text):
            self.woke(plain(text), True)
        else:
            return False
        return True

    @staticmethod
    def _command(text: str) -> bool:
        """«Скайнет, згорни всі вікна»: the name and a plain command, done at once and without a talk."""
        words = bare(text)
        return len(words) > 1 and words[0] == "скайнет" and bool(plain(text))
