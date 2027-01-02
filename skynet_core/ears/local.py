"""Our own recognition: a speech model that runs on this computer's processor, with no internet and no key.

The model is NVIDIA Parakeet TDT 0.6B v3 (CC-BY-4.0, 25 European languages with Ukrainian), int8, run by sherpa-onnx.
It is fetched once, about 470 MB. It reads a whole phrase at a time but so quickly (10 s of speech in half a second on
four cores) that the phrase being spoken is simply read again several times a second: words appear while they are said,
and the last reading is already the finished text. Measured numbers are in docs/speech.md."""

from __future__ import annotations

import asyncio
import logging
import os
import re
import threading
import time
from collections import deque
from pathlib import Path
from typing import Any, Awaitable, Callable, Iterator

import numpy as np

from .fetch import download, small

log = logging.getLogger(__name__)

RATE = 16_000
BASE = "https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/"
ARCHIVE = "sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8.tar.bz2"
ARCHIVE_BYTES = 488_140_948  # the publisher packed it anew on 25.12.2026: the encoder is two files now
FILES = {
    "encoder.int8.weights": "20ae5418d9d0a91e0ebe711d1c308dc01b63995aa7e46da42ab2b4e53106e98f",  # before the file that needs it
    "encoder.int8.onnx": "d3b34b1c10a55f1346d8d7d9ab20e162ecda65dc128c3eb46cc80580d5e126ec",
    "decoder.int8.onnx": "0222a86147299d4dee90edf95b6d13827edb42ad8b7c9cf0b2582f030937c0b5",
    "joiner.int8.onnx": "cbd02f3696e9944970111fb439d9c3fd365a80374565f13f2b9c7007d253fc98",
    "tokens.txt": "d58544679ea4bc6ac563d1f545eb7d474bd6cfa467f0a6e2c1dc1c7d37e3c35d",
}
VAD = ("silero_vad.onnx", "9e2449e1087496d8d4caba907f23e0bd3f78d91fa552479bb9c23ac09cbb1fd6")
UNPACKED = 680 * 2**20
IDLE_S = 30 * 60  # then the 1.3 GB of memory is given back

# The model guesses the language from the sound, and on a word or two it guesses wrong: «ну» becomes "No". When the
# language is known, the pieces of words of other languages get a handicap. It is added to the last layer's bias, whose
# place in the file is known because the file itself is pinned by its hash above. On 60 one-second scraps of Ukrainian
# the wrong language went from 12 to about 2, and whole phrases did not change.
BIAS_AT = 8859
FOREIGN, LATIN = 4.0, 3.0   # Latin less: names like YouTube are said in Ukrainian too
ALPHABET = {"uk": set("абвгґдеєжзиіїйклмнопрстуфхцчшщьюя")}

SPEECH = 0.45        # how sure the detector must be that this is a voice
WHISPER = 0.3        # for the microphone: with the usual measure parts of a whisper were lost
SINGING = 0.25       # over music it is less sure, and with the usual measure the ends of sung lines were lost


def to_float(pcm: bytes) -> np.ndarray:
    return np.frombuffer(pcm, "<i2").astype(np.float32) / 32768


class LocalModel:
    """One copy of the model for everybody who needs it. Loaded when first asked, dropped after half an hour of rest."""

    def __init__(self, folder: Path) -> None:
        self.folder = folder / "parakeet-v3"
        self.part: float | None = None  # 0..1 while it is being fetched
        self.on_part: Callable[[], None] = lambda: None
        self.load_s = 0.0
        self._ears: dict[str, Any] = {}  # by language; '' hears any
        self._gate = asyncio.Lock()
        self._getting: dict[str, asyncio.Task[None]] = {}
        self._over = threading.Event()  # Skynet is closing: the download stops and goes on from there next time
        self._read = threading.Lock()   # one reading at a time: two would only slow each other down
        self._used: dict[str, float] = {}
        self._rest: asyncio.Task[None] | None = None

    def here(self) -> bool:
        """The whole model. One fetched before the new packing has no weights apart: they are inside a large encoder."""
        try:
            old = (self.folder / "encoder.int8.onnx").stat().st_size > 400 * 2**20
        except OSError:
            return False
        return all((self.folder / n).is_file() for n in (*FILES, VAD[0]) if not (old and n.endswith(".weights")))

    held = False  # somebody waits for a phrase: loading the model then would take longer than the answer

    @property
    def loaded(self) -> bool:
        return bool(self._ears)

    async def get(self, language: str = "") -> LocalModel:
        """Fetches and loads what is missing. RuntimeError has a text for the person.
        Who stops waiting does not stop the work: the next one finds the model ready, and two never write one file."""
        language = language if language in ALPHABET else ""
        work = self._getting.get(language)
        if work is None or work.done():
            work = self._getting[language] = asyncio.create_task(self._get(language))
            work.add_done_callback(lambda t: t.cancelled() or t.exception())  # perhaps nobody waits any more
        await asyncio.shield(work)
        return self

    async def _get(self, language: str) -> None:
        async with self._gate:
            self._used[language] = time.monotonic()
            if language not in self._ears:
                if not self.here():
                    await self._fetch()
                t = time.monotonic()
                try:
                    self._ears[language] = await asyncio.to_thread(self._load, language)
                except ImportError:
                    raise RuntimeError("локального розпізнавання не встановлено: запусти build-app.bat") from None
                except Exception as e:  # noqa: BLE001 - onnxruntime raises its own types
                    raise RuntimeError(f"модель мови не запустилась: {str(e)[:160]}") from None
                self.load_s = time.monotonic() - t
            if self._rest is None or self._rest.done():
                self._rest = asyncio.create_task(self._let_go())

    async def detector(self) -> None:
        """Only the detector of voice, half a megabyte, for those who do not need the words."""
        await asyncio.to_thread(small, self.folder, BASE + VAD[0], *VAD, self._over)

    async def close(self) -> None:
        self._over.set()
        for t in self._getting.values():
            t.cancel()
        if self._rest:
            self._rest.cancel()
        self._ears.clear()

    async def _let_go(self) -> None:
        while self._ears:
            await asyncio.sleep(60)
            for k in [k for k in self._ears if time.monotonic() - self._used[k] > IDLE_S and not (self.held and k == "uk")]:
                del self._ears[k]

    # ---- the files ----

    async def _fetch(self) -> None:
        loop, self.part = asyncio.get_running_loop(), 0.0
        self.on_part()

        def step(got: int) -> None:
            part = min(0.99, got / ARCHIVE_BYTES)
            if self.part is None or part - self.part >= 0.01:
                self.part = part
                loop.call_soon_threadsafe(self.on_part)

        try:
            await asyncio.to_thread(self._download, step)
        except RuntimeError:
            raise
        except Exception as e:  # noqa: BLE001 - network, disk and archive errors alike
            log.warning("speech model: %s", e)
            raise RuntimeError("модель мови не завантажилась, перевір інтернет і натисни ще раз") from None
        finally:
            self.part = None
            self.on_part()

    def _download(self, step: Callable[[int], None]) -> None:
        download(self.folder, BASE + ARCHIVE, ARCHIVE_BYTES, FILES, UNPACKED, step, {BASE + VAD[0]: VAD}, self._over)

    # ---- reading ----

    def _joiner(self, language: str) -> Path:
        plain = self.folder / "joiner.int8.onnx"
        if not language:
            return plain
        data = bytearray(plain.read_bytes())
        names = [x.rsplit(" ", 1)[0].lower() for x in (self.folder / "tokens.txt").read_text(encoding="utf-8").splitlines()]
        bias = np.frombuffer(data, "<f4", len(names), BIAS_AT)  # a view: changes go into `data`
        for i, name in enumerate(names):
            letters = {c for c in name if c.isalpha()}
            if name.startswith("<") or letters <= ALPHABET[language]:
                continue
            bias[i] -= LATIN if letters <= set("abcdefghijklmnopqrstuvwxyz") else FOREIGN
        out = self.folder / f"joiner.{language}.onnx"
        out.write_bytes(data)
        return out

    def _load(self, language: str = "") -> Any:
        import sherpa_onnx as so

        threads = int(os.environ.get("SKYNET_STT_THREADS") or min(4, max(2, (os.cpu_count() or 4) // 2)))
        d = self.folder
        ear = so.OfflineRecognizer.from_transducer(
            encoder=str(d / "encoder.int8.onnx"), decoder=str(d / "decoder.int8.onnx"), joiner=str(self._joiner(language)),
            tokens=str(d / "tokens.txt"), num_threads=threads, model_type="nemo_transducer")
        s = ear.create_stream()  # the first reading is slower: let it not be the person's first word
        s.accept_waveform(RATE, np.zeros(RATE, np.float32))
        ear.decode_stream(s)
        return ear

    def read(self, audio: np.ndarray, language: str = "") -> list[tuple[str, float]]:
        """float32 at 16 kHz -> words with punctuation and the second each begins at. Blocks: call it in a thread."""
        ear = self._ears.get(language)
        if ear is None or len(audio) < RATE // 5:
            return []
        self._used[language] = time.monotonic()
        top = float(np.abs(audio).max())
        if 1e-4 < top < 0.5:
            audio = audio * (0.5 / top)  # a quiet microphone or a whisper: read louder, fewer mistakes
        with self._read:
            s = ear.create_stream()
            s.accept_waveform(RATE, audio)
            ear.decode_stream(s)
            words: list[tuple[str, float]] = []
            for piece, at in zip(s.result.tokens, s.result.timestamps, strict=False):
                piece = piece.replace("<unk>", "")  # a sound it has no letter for
                if not piece:
                    continue
                if piece[:1] in " \u2581" or not words:
                    words.append((piece.lstrip(" \u2581"), float(at)))
                else:
                    words[-1] = (words[-1][0] + piece, words[-1][1])
            return [w for w in words if w[0]]

    def text(self, audio: np.ndarray, language: str = "") -> str:
        return " ".join(w for w, _ in self.read(audio, language))

    def voices(self, silence: float = 0.1, longest: float = 60, sure: float = SPEECH) -> Any:
        """A detector of human voice: music, keys and a fan are not speech."""
        import sherpa_onnx as so

        c = so.VadModelConfig()
        c.silero_vad.model = str(self.folder / VAD[0])
        c.silero_vad.threshold = sure
        c.silero_vad.min_silence_duration = silence
        c.silero_vad.min_speech_duration = 0.1
        c.silero_vad.max_speech_duration = longest
        c.sample_rate, c.num_threads = RATE, 1
        return so.VoiceActivityDetector(c, buffer_size_in_seconds=max(30, longest + 10))


# ---------- live ----------

BEFORE_S = 0.8       # kept from before the voice was noticed: the first sound of a word is quiet
FALLEN = 0.07        # 23 dB below the loudest of the last seconds
END_S = 0.7          # a pause that ends a phrase
READY_S = 0.3        # and one that ends a plain command: there is nothing to wait for
SURE_READY_S = 0.15  # «скріншот», «пауза»: nothing could follow that would change what is done
OPEN_READY_S = 0.5   # «відкрий ютуб» may still go on: «…і знайди котів», «згорни все, крім хрому»
GOES_ON = re.compile(r"\b(відкри|запусти|увімкн|включи|постав|нагадай|порахуй|скільки)|\bвсе\W*$", re.IGNORECASE)
LONG_S = 10.0        # a phrase this long ends at a shorter pause
LONG_END_S = 0.3
CUT_S = 6.0          # while a longer phrase goes on, its settled beginning is not read again: guesses stay quick
OPEN_S = 2.5         # the newest words may still change, so a cut never comes closer to the end than this
VOICE_S = 1.2        # with less than this it is too early to say whose voice it is
AGAIN_S = 0.4        # and after this much more it is asked again
MAX_S = 25.0         # and here it ends even without a pause

Word = tuple[str, float]


class Louder:
    """An amplifier: the voice detectors miss a quiet microphone and a whisper, so they get the sound at an even level."""

    def __init__(self) -> None:
        self.peak = 0.0

    def __call__(self, x: np.ndarray) -> np.ndarray:
        self.peak = max(self.peak * 0.5 ** (len(x) / RATE / 1.5), float(np.abs(x).max(initial=0)))
        return x * min(150.0, 0.4 / self.peak) if 0.001 < self.peak < 0.4 else x


class Fallen:
    """After a whisper the detector takes the noise of the room for a voice for seconds. Much quieter than what was
    just said is silence, whatever it says."""

    def __init__(self, part: float = FALLEN) -> None:
        self.top, self.part = 0.0, part

    def __call__(self, x: np.ndarray) -> bool:
        now = float(np.sqrt(np.mean(x * x))) if len(x) else 0.0
        self.top = max(now, self.top * 0.5 ** (len(x) / RATE / 3))
        return now < self.part * self.top


def _bare(word: str) -> str:
    return re.sub(r"\W", "", word).lower()


def cut_at(before: list[Word], now: list[Word], until: float) -> int:
    """How many first words are settled and can be let go: two readings in a row agree on them. Prefers the end of a
    sentence, then a comma, then the longest gap between words. 0 when there is no good place."""
    same = 0
    while same < min(len(before), len(now)) and _bare(before[same][0]) == _bare(now[same][0]):
        same += 1
    best, score = 0, 0.0
    for k in range(3, min(same, len(now) - 1) + 1):
        if now[k][1] > until:
            break
        last = now[k - 1][0][-1]
        points = 3 if last in ".!?" else 2 if last in ",:;" else min(1.0, now[k][1] - now[k - 1][1])
        if points >= score:
            best, score = k, points
    return best


class Local:
    """Live words from the local model. `better` may read the finished phrase more carefully (Groq)."""

    def __init__(self, model: Any, language: str = "", quick: bool = True,
                 better: Callable[[np.ndarray], Awaitable[str]] | None = None,
                 mine: Callable[[np.ndarray], bool] | None = None) -> None:
        self.model, self.better = model, better
        self.mine = mine  # whether this phrase is the person's own: a stranger's is not written down
        self.strange: Callable[[], None] = lambda: None  # such a phrase was heard
        self.playing: Callable[[], bool] = lambda: False  # the speakers are not silent: it may be they who speak
        self.echo: Callable[[np.ndarray, int], bool] = lambda x, end: False  # it was they; `end` counts samples since the start
        self.plain: Callable[[str], str] = lambda text: ""  # the command, when the phrase is a plain one
        self.whole: Callable[[str], bool] = lambda text: False  # and nothing more can follow it
        self.every, self.cut_s, self.sure = (0.12, CUT_S, WHISPER) if quick else (0.6, 14.0, SINGING)
        self.language = language if language in ALPHABET else ""
        self.queue: asyncio.Queue[bytes | None] = asyncio.Queue()
        self.ready = False  # the model is still being fetched or loaded

    def feed(self, pcm: bytes) -> None:
        self.queue.put_nowait(pcm)

    def finish(self) -> None:
        self.queue.put_nowait(None)

    async def run(self, say: Callable[[str, bool], None]) -> None:
        await self.model.get(self.language)
        ear = self.model.voices(sure=self.sure)
        self.ready = True
        louder, fallen = Louder(), Fallen()
        before: deque[np.ndarray] = deque()
        empty = np.zeros(0, np.float32)
        whole = phrase = empty               # all of the phrase; the part of it that is still being read
        settled = ""                         # the words before that part
        tried = early = ""                   # the words last asked whether they are a command, and one that ends at once
        sure = False                         # it is the person who speaks
        asked = total = 0                    # samples: of the phrase when that was last asked; of all the sound
        quiet = 0.0
        voiced = known = covers = 0          # samples: up to the last voice; read in full; being read now
        words: list[Word] = []               # the last reading
        reading: asyncio.Task[list[Word]] | None = None
        next_at = began = 0.0
        ending: asyncio.Queue[tuple[np.ndarray, str] | None] = asyncio.Queue()

        def text() -> str:
            out = " ".join(w for w, _ in words)
            if settled and settled[-1] not in ".!?" and out[1:2].islower():
                out = out[:1].lower() + out[1:]  # the model starts every reading with a capital
            return f"{settled} {out}".strip()

        def read(audio: np.ndarray) -> asyncio.Task[list[Word]]:
            return asyncio.create_task(asyncio.to_thread(self.model.read, audio, self.language))

        async def check() -> None:
            """Whose phrase it is. The sound of the speakers is forgotten at once: the person may begin to speak over it."""
            nonlocal sure, asked, whole, phrase, words, settled, known, voiced, reading
            if sure:
                return
            asked = len(whole)
            if await asyncio.to_thread(self.echo, whole, total):
                if reading:
                    await reading
                whole = phrase = whole[-int(AGAIN_S * RATE):]
                words, settled, reading, asked, known, voiced = [], "", None, 0, 0, 0
            else:
                sure = self.mine is None or await asyncio.to_thread(self.mine, whole)

        async def finals() -> None:  # in order, while the next phrase is already being heard
            while (x := await ending.get()) is not None:
                audio, ready = x
                out = ready
                if self.better:
                    try:
                        out = await self.better(audio) or ready
                    except Exception as e:  # noqa: BLE001 - offline or out of quota: ours is good enough
                        log.warning("the cloud did not read a phrase: %s", e)
                say(out, bool(out))

        def heard() -> None:
            """A reading is ready: show it, and stop reading the settled beginning of a long phrase."""
            nonlocal phrase, words, known, voiced, reading, next_at, settled
            last, words, known = words, reading.result(), covers  # type: ignore[union-attr]
            reading = None
            next_at = time.monotonic() + max(self.every, (time.monotonic() - began) * 0.4)
            if known >= self.cut_s * RATE and (k := cut_at(last, words, known / RATE - OPEN_S)):
                at = int(max(0.0, words[k][1] - 0.04) * RATE)
                rest = [(w, t - at / RATE) for w, t in words[k:]]
                words = words[:k]
                settled, words = text(), rest
                phrase, known, voiced = phrase[at:], known - at, max(0, voiced - at)
            if words and sure:
                say(text().rstrip("."), False)  # the full stop of a guess only means that the sound ended there

        async def end() -> None:
            """A phrase that was read whole and to the last word is ready at once. One read in parts is read once more
            as a whole: with all of its sense in view the model makes fewer mistakes."""
            nonlocal reading, words, known, voiced, whole, phrase, quiet, next_at, settled, sure, asked, tried, early
            was = len(whole)
            await check()
            ours = len(whole) < was  # it was the computer itself, there is nothing to tell about
            if not sure:
                if reading:
                    await reading
                words, settled, voiced = [], "", 0
                known, reading = 0, None
            elif reading:
                words, known, reading = await reading, covers, None
            if known < voiced or settled:
                words, settled = await read(whole), ""
            if ours:
                pass
            elif not sure:
                self.strange()
            else:
                done = text()
                ending.put_nowait((whole, self.plain(done) or done))
            sure = False
            whole = phrase = empty
            words = []
            voiced = known = asked = 0
            quiet = next_at = 0.0
            tried = early = ""

        worker = asyncio.create_task(finals())
        more: asyncio.Task[bytes | None] | None = None
        try:
            while True:
                more = more or asyncio.create_task(self.queue.get())
                await asyncio.wait([t for t in (more, reading) if t], return_when=asyncio.FIRST_COMPLETED)
                if reading and reading.done():
                    if len(whole) >= VOICE_S * RATE:
                        await check()
                    heard()
                if not more.done():
                    continue
                pcm, more = more.result(), None
                if pcm is None:
                    break
                x = to_float(pcm)
                total += len(x)
                ear.accept_waveform(louder(x))
                while not ear.empty():
                    ear.pop()
                voice = not fallen(x) and ear.is_speech_detected()
                if not len(whole) and not voice:
                    before.append(x)
                    while sum(map(len, before)) - len(before[0]) >= BEFORE_S * RATE:
                        before.popleft()
                    continue
                x = np.concatenate([*before, x])
                whole, phrase = np.concatenate([whole, x]), np.concatenate([phrase, x])
                before.clear()
                quiet = 0.0 if voice else quiet + len(pcm) / 2 / RATE
                if voice:
                    voiced = len(phrase)
                aloud = self.playing()
                if not sure and self.mine is None and not aloud:
                    sure = True
                elif not sure and aloud and len(whole) >= VOICE_S * RATE and len(whole) - asked >= AGAIN_S * RATE:
                    await check()
                elif not sure and aloud and quiet >= READY_S and asked < voiced:
                    await check()
                command = False
                if quiet >= SURE_READY_S and reading is None and words and known >= voiced and text() != tried:
                    now = text()
                    if quiet >= (OPEN_READY_S if GOES_ON.search(now) else READY_S):
                        tried = now
                        command = bool(self.plain(now))
                    elif now != early:
                        early = now
                        command = self.whole(now)
                if command or quiet >= (LONG_END_S if len(whole) > LONG_S * RATE else END_S) or len(whole) >= MAX_S * RATE:
                    await end()
                elif reading is None and (sure or not aloud) and known < voiced and self.queue.qsize() < 3 and (quiet or time.monotonic() >= next_at):
                    # in a pause it does not rest: these may be the last words
                    covers, began, reading = len(phrase), time.monotonic(), read(phrase)
            if len(whole):
                await end()
            ending.put_nowait(None)
            await worker
        finally:
            for task in (reading, worker, more):
                if task and not task.done():
                    task.cancel()


def lines(model: LocalModel, pieces: Iterator[tuple[float, float, np.ndarray]]) -> Iterator[tuple[float, list[dict[str, Any]]]]:
    """A whole recording, phrase by phrase: (seconds done, new lines). Blocks: call it in a thread."""
    ear, louder = model.voices(silence=0.6, longest=20), Louder()
    raw, first = np.zeros(0, np.float32), 0  # the sound that may still be needed, and the number of its first sample

    def ready() -> list[dict[str, Any]]:
        nonlocal raw, first
        out = []
        while not ear.empty():
            at, size = ear.front.start, len(ear.front.samples)
            ear.pop()
            text = model.text(raw[max(0, at - RATE // 4 - first):at + size + RATE // 10 - first])
            if text:
                out.append({"at": round(at / RATE, 1), "who": "", "text": text})
        if len(raw) > 60 * RATE:  # a phrase is never longer than 20 s
            first += len(raw) - 30 * RATE
            raw = raw[-30 * RATE:]
        return out

    done = 0.0
    for start, _, pcm in pieces:
        x = pcm.astype(np.float32) / 32768
        for i in range(0, len(x), RATE * 5):
            part = x[i:i + RATE * 5]
            raw = np.concatenate([raw, part])
            for j in range(0, len(part), 512):
                ear.accept_waveform(louder(part[j:j + 512]))
            done = start + (i + len(part)) / RATE
            yield done, ready()
    ear.flush()
    yield done, ready()
