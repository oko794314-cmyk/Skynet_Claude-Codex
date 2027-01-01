"""«Скайнет, прокидайся»: the microphone waits for one phrase, and a voice chat begins.

Two steps, so that waiting costs almost nothing. A 6 MB keyword model (sherpa-onnx, Apache-2.0) listens all the time for
the sounds of the word «Скайнет»: about 2 % of one processor core. It is easily mistaken, so what it noticed is then
checked: is it the voice of the person, and does the big recognizer read there the phrase that was chosen. The sound stays
in memory for some seconds and is not saved or sent anywhere.

A phrase the person has recorded may be any, even one word, and is known by its sound, with no model at all (sounds.py).
When only the voice of the person is known, the first step is the voice: what sounds like the person is read."""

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

from . import sounds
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
AFTER_LONGEST_S = 6.0          # the talk opens sooner than this
QUIET = 0.0006         # a whisper into a quiet microphone is still louder


TAKES, UNLIKE = 3, 0.76   # so many times the phrase may be recorded; further than this from the first is another phrase
SURE = 0.3     # the voice detector, the same as for the microphone
OWN_PAUSE_S, EARLY_S = 0.35, 0.1   # it is read already at the shorter pause, and counts if the person was silent till the longer one
ALIKE = 0.72   # letters; less than for a written phrase, because the voice is checked too


class Phrase:
    """The phrase in the person's own voice. <data>/my-phrase.json has the outlines of its sound (sounds.py), the numbers
    of the voice and, if the big model was at hand, the words. The recording itself is not kept."""

    def __init__(self, data: Path) -> None:
        self.file = data / "my-phrase.json"
        self._clear()
        try:
            d = json.loads(self.file.read_text(encoding="utf-8"))
            takes = [np.array(t, np.float32) / 10 for t in d.get("takes", [])]
            voice = np.array(d["voice"], np.float32)
            if all(t.ndim == 2 and t.shape[1] == sounds.KEPT and len(t) > 10 for t in takes) and (takes or d["text"]):
                self.text, self.seconds, self.voice, self.takes = str(d["text"]), float(d["seconds"]), voice, takes
        except (OSError, ValueError, KeyError, TypeError, AttributeError):
            pass

    def _clear(self) -> None:
        self.text, self.seconds, self.voice = "", 0.0, np.zeros(0, np.float32)
        self.takes: list[np.ndarray] = []

    @property
    def recorded(self) -> bool:
        return bool(self.text or self.takes)

    @classmethod
    def written(cls, text: str, voice: np.ndarray) -> Phrase:
        """A phrase that was not recorded, for a person whose voice is known: the same quick way, nothing is saved."""
        p = cls.__new__(cls)
        p._clear()
        p.text, p.seconds, p.voice = text, 0.075 * len("".join(bare(text))), voice
        return p

    def keep(self, text: str, seconds: float, voice: np.ndarray, takes: list[np.ndarray]) -> None:
        self.text, self.seconds, self.voice, self.takes = text, seconds, voice, takes
        self.file.parent.mkdir(parents=True, exist_ok=True)
        self.file.write_text(json.dumps({"text": text, "seconds": round(seconds, 2), "voice": [round(float(a), 5) for a in voice],
                                         "takes": [np.rint(t * 10).astype(int).tolist() for t in takes]}, ensure_ascii=False), encoding="utf-8")

    def forget(self) -> None:
        self._clear()
        self.file.unlink(missing_ok=True)


class Take:
    """A recognizer that remembers one phrase, any, even one word. It works after the first time; the second and the
    third only make it surer. Needs no model. Tells say(kind, text): 'short', 'long', 'other' (not the person),
    'unlike' (another phrase than the first time), 'got' and, the last time, 'done'."""

    def __init__(self, phrase: Phrase, model: Any, mine: Any) -> None:
        self.phrase, self.model, self.mine = phrase, model, mine
        self.queue: asyncio.Queue[bytes | None] = asyncio.Queue()

    def feed(self, pcm: bytes) -> None:
        self.queue.put_nowait(pcm)

    def finish(self) -> None:
        self.queue.put_nowait(None)

    async def run(self, say: Callable[[str, str], None]) -> None:
        takes: list[np.ndarray] = []
        text, voice, seconds = "", np.zeros(0, np.float32), 0.0
        async for sound, whole in pieces(self.queue, sounds.Ear(), sounds.LONGEST + 1, 0.6):
            x = voiced(sound)
            if not whole or len(x) > sounds.LONGEST * RATE:
                say("long", "")
                continue
            if len(x) < sounds.SHORTEST * RATE:
                say("short", "")
                continue
            take = sounds.outline(x)
            if takes and sounds.apart(sounds.even(takes[0]), sounds.even(take)) > UNLIKE:
                say("unlike", text)
                continue
            knows = self.mine.ready  # the check of the voice is welcome, but nobody waits for its model
            if knows and self.mine.known and len(x) >= 0.8 * RATE and not await asyncio.to_thread(self.mine.passes, sound):
                say("other", "")
                continue
            if not takes:
                seconds = len(x) / RATE
                if self.model.loaded:
                    text = (await asyncio.to_thread(self.model.text, sound, "uk")).strip(" .")
            if knows and not len(voice):
                voice = await asyncio.to_thread(self.mine.print, x)
            takes.append(take)
            self.phrase.keep(text, seconds, voice, list(takes))
            say("done" if len(takes) == TAKES else "got", text)
            if len(takes) == TAKES:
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
        ear.accept_waveform(x if isinstance(ear, sounds.Ear) else louder(x))  # that one compares with the room by itself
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
                 busy: Callable[[], bool] = lambda: False, over: threading.Event | None = None, own: Phrase | None = None,
                 strong: bool = True) -> None:
        self.own = own if own and own.recorded else None  # the phrase recorded by the person
        self.strong = strong  # the computer has room for the big model all the time
        self._read: asyncio.Queue[bytes | None] | None = None
        self._after: list[np.ndarray] | None = None  # what was said after the phrase, while the talk was opening
        self._at = 0.0
        self.folder, self.model, self.mine, self.phrase, self.woke = folder / "wake-word", model, mine, phrase, woke
        self.over = over or threading.Event()
        self.queue: asyncio.Queue[bytes | None] = asyncio.Queue()
        self.ready = False
        self.busy = busy    # Skynet already listens to the person some other way

    def feed(self, pcm: bytes) -> None:
        if self._after is not None:
            self._after.append(np.frombuffer(pcm, "<i2").astype(np.float32) / 32768)
            if time.monotonic() - self._at > AFTER_LONGEST_S:
                self._after = None
        if self.ready:
            self.queue.put_nowait(pcm)
            if self._read:
                self._read.put_nowait(pcm)

    def finish(self) -> None:
        self.queue.put_nowait(None)

    async def run(self, say: Any = None) -> None:
        if self.own and self.own.takes:
            return await self._run_sound()
        if self.own:
            return await self._run_own(self.queue)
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

    async def _run_sound(self) -> None:
        """The phrase by its sound, right when it has been said. On a strong computer the big model listens as well: for
        «Скайнет, згорни всі вікна» and as a second chance."""
        match, reader = sounds.Matcher(self.own.takes), None
        if self.strong:
            self._read = asyncio.Queue()
            reader = asyncio.create_task(self._run_own(self._read))
            reader.add_done_callback(self._read_over)
        past: deque[np.ndarray] = deque()
        self.ready = True
        try:
            while (pcm := await self.queue.get()) is not None:
                x = np.frombuffer(pcm, "<i2").astype(np.float32) / 32768
                past.append(x)
                while sum(map(len, past)) - len(past[0]) > self.own.seconds * 1.3 * RATE:
                    past.popleft()
                if not await asyncio.to_thread(match.heard, x) or self.busy():
                    continue
                if not await asyncio.to_thread(self._same_voice, np.concatenate(past)):
                    log.info("wake: the phrase by another voice")
                    continue
                log.info("wake: the sound of the phrase, %.2f", match.last)
                self._wake("")
                self._after = []
        finally:
            if reader:
                reader.cancel()
                await asyncio.gather(reader, return_exceptions=True)

    def _read_over(self, task: asyncio.Task[None]) -> None:
        self._read = None
        if not task.cancelled() and task.exception():
            log.warning("wake, reading: %s", task.exception())

    def _same_voice(self, x: np.ndarray) -> bool:
        """Only a stranger is turned away: half a second says little about the voice, and a whisper nothing."""
        x = voiced(x)
        own = self.own.voice if len(self.own.voice) else self.mine.portrait
        if not self.mine.ready or own is None or whispered(x):
            return True
        return float(self.mine.print(x) @ own) >= (SHORT if len(x) >= RATE else 0.12)

    def _wake(self, *what: Any) -> None:
        if time.monotonic() - self._at > 2:  # both ways may hear the same phrase
            self._at = time.monotonic()
            self.woke(*what)

    def after(self) -> bytes:
        """What the person has said since the phrase, without its own end. Given once."""
        parts, self._after = self._after, None
        if not parts or time.monotonic() - self._at > AFTER_LONGEST_S:
            return b""
        loud = [float(np.sqrt(np.mean(p * p))) if len(p) else 0.0 for p in parts]
        first = next((i for i, v in enumerate(loud[:4]) if v < 0.25 * max(loud)), 1)
        return (np.clip(np.concatenate([*parts[first:], np.zeros(0, np.float32)]), -1, 1) * 32767).astype("<i2").tobytes()

    async def _run_own(self, queue: asyncio.Queue[bytes | None]) -> None:
        await self.mine.get()
        await self.model.get("uk")
        self.ready = True
        phrase = self.own
        ready: tuple[int, str] | None = None  # what was read at the short pause
        # of a longer speech the beginning is enough to know whether the phrase is there
        async for sound, whole in pieces(queue, self.model.voices(sure=SURE), phrase.seconds * 1.4 + 1.0, OWN_PAUSE_S, EARLY_S):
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
            rest = wakes(text, phrase.text, ALIKE) if len("".join(bare(phrase.text))) > 5 else None
            if rest is None:
                if whole and self._command(text) and not self.busy():
                    self._wake(plain(text), True)
                continue
            if not whole:  # «…, відкрий ютуб»: to the end of the request
                if (more := await self._rest([sound], queue)) is None:
                    return
                rest = wakes(await asyncio.to_thread(self.model.text, more, "uk"), phrase.text, ALIKE) or rest
            log.info("wake: the recorded phrase")
            if not self.busy():
                self._wake(rest)

    def _by_the_same(self, x: np.ndarray) -> bool:
        n = int(self.own.seconds * 1.2 * RATE)
        parts = [x[i: i + n] for i in range(0, max(1, len(x) - n // 2), n // 2)]
        need = WHISPER if whispered(x) else SHORT
        own = self.own.voice if len(self.own.voice) else self.mine.portrait
        return own is None or any(float(self.mine.print(p) @ own) >= need and (not self.mine.known or self.mine.passes(p)) for p in parts)

    async def _rest(self, parts: list[np.ndarray], queue: asyncio.Queue[bytes | None] | None = None) -> np.ndarray | None:
        """Up to the end of the phrase: perhaps the person goes on, «…прокидайся, відкрий ютуб»."""
        top = max(float(np.sqrt(np.mean(p * p))) for p in parts if len(p))
        got = quiet = 0.0
        while got < LONGEST_S and (got < AFTER_S or quiet < PAUSE_S):
            pcm = await (queue or self.queue).get()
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
