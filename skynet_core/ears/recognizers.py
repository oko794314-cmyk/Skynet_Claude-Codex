"""Sound to words, live. Every recognizer eats 100 ms pieces and calls `say(text, final)`: a guess that may still
change (final=False) or a finished phrase."""

from __future__ import annotations

import asyncio
import logging
import os
import re
import time
from collections import deque
from typing import Any, Callable, Protocol

import numpy as np

from ..stt_stream import RATE, StreamSession, cloud_key

log = logging.getLogger(__name__)

Say = Callable[[str, bool], None]
ENGINES = {
    "google": "Google наживо",
    "groq": "Groq",
    "pc": "На цьому ПК",
}
GOOGLE_MODELS = ("gemini-transcribe-live-1", "gemini-3.5-transcribe-live")  # the second is the one before it
SESSION_S = 9 * 60            # Google ends a session at 10 minutes: change it earlier, between two phrases
HARD_SESSION_S = 9.75 * 60
IDLE_S = 3.0                  # after this much silence nothing is sent: quiet hours cost nothing
VOCABULARY = ["Скайнет", "SkyNet", "Telegram", "Discord", "YouTube", "Gemini", "Qwen"]
LOUD = 0.004                  # RMS below this is silence for sure


def rms(pcm: bytes) -> float:
    x = np.frombuffer(pcm, "<i2").astype(np.float32) / 32768
    return float(np.sqrt(np.mean(x * x))) if len(x) else 0.0


def missing(engine: str) -> str:
    """Why this engine cannot work now, '' when it can."""
    if engine == "google" and not google_key():
        return "Потрібен ключ Gemini (Налаштування → Ключі)"
    if engine == "groq" and not cloud_key("groq"):
        return "Потрібен ключ Groq (Налаштування → Ключі)"
    if engine == "pc":
        try:
            import faster_whisper  # noqa: F401
        except ImportError:
            return "Розпізнавання не встановлено: запусти build-app.bat"
    return "" if engine in ENGINES else "Обери, де розпізнавати мову"


def google_key() -> str:
    return os.environ.get("GEMINI_API_KEY", "") or os.environ.get("GOOGLE_API_KEY", "")


class Recognizer(Protocol):
    def feed(self, pcm: bytes) -> None: ...
    async def run(self, say: Say) -> None: ...     # until finish(); raises RuntimeError with a readable reason
    def finish(self) -> None: ...                  # no more sound: say what is left and return


# ---------- Google ----------

class Phrases:
    """Google may send a finished phrase whole or in several pieces: puts them together."""

    def __init__(self, say: Say, clock: Callable[[], float] = time.monotonic) -> None:
        self.say, self.clock, self.text, self.at = say, clock, "", 0.0

    def add(self, piece: str, finished: bool = False) -> None:
        self.text += piece
        self.at = self.clock()
        if finished or re.search(r"[.!?…]['\"»)]*\s*$", self.text):
            self.flush()

    def flush(self) -> None:
        text, self.text = " ".join(self.text.split()), ""
        if text:
            self.say(text, True)

    def tick(self) -> None:
        if self.text and self.clock() - self.at > 0.8:
            self.flush()


class GoogleLive:
    """Gemini Transcribe Live over a WebSocket: words appear while they are spoken."""

    def __init__(self, language: str = "", smart: bool = False, client: Any = None) -> None:
        self.language, self.smart, self._client = language, smart, client
        self.queue: deque[bytes] = deque(maxlen=300)  # 30 s of sound waits while the line is reconnected
        self.fresh = asyncio.Event()
        self.over = False
        self.quiet_from = 0.0  # when silence began; 0 while somebody speaks
        self.model = 0

    def feed(self, pcm: bytes) -> None:
        now = time.monotonic()
        if rms(pcm) > LOUD:
            self.quiet_from = 0.0
        elif not self.quiet_from:
            self.quiet_from = now
        if self.quiet_from and now - self.quiet_from > IDLE_S:
            return
        self.queue.append(pcm)
        self.fresh.set()

    def finish(self) -> None:
        self.over = True
        self.fresh.set()

    def config(self) -> dict[str, Any]:
        ears: dict[str, Any] = {"custom_vocabulary": VOCABULARY, "mode": "SMART" if self.smart else "VERBATIM"}
        if self.language:
            ears["language_codes"] = [self.language]
        return {"response_modalities": ["TEXT"], "input_audio_transcription": ears}

    async def run(self, say: Say) -> None:
        if self._client is None:
            from google import genai

            self._client = genai.Client(api_key=google_key())
        fails = 0
        while not (self.over and not self.queue):
            if not self.queue:  # no line is held open for silence
                self.fresh.clear()
                await self.fresh.wait()
                continue
            started = time.monotonic()
            try:
                await self._session(say)
                fails = 0
            except asyncio.CancelledError:
                raise
            except Exception as e:  # noqa: BLE001 - websockets, google and network errors alike
                text = str(e)
                if re.search(r"API.?key|401|403|PERMISSION|UNAUTHENTICATED", text, re.I):
                    raise RuntimeError("ключ Gemini не підходить для живого розпізнавання") from None
                if re.search(r"not found|not supported|404|1008", text, re.I) and self.model + 1 < len(GOOGLE_MODELS):
                    self.model += 1
                    continue
                fails = 1 if time.monotonic() - started > 30 else fails + 1
                log.warning("live transcription dropped (%s): %s", fails, text[:200])
                if re.search(r"quota|RESOURCE_EXHAUSTED|429", text, re.I) and fails >= 2:
                    raise RuntimeError("ліміт Google на зараз вичерпано") from None
                if fails >= 5:
                    raise RuntimeError(f"Google не відповідає: {text[:120]}") from None
                await asyncio.sleep(min(8, 0.5 * 2 ** fails))

    async def _session(self, say: Say) -> None:
        from google.genai import types

        async with self._client.aio.live.connect(model=GOOGLE_MODELS[self.model], config=self.config()) as line:
            born, phrases, done = time.monotonic(), Phrases(say), False

            async def talk() -> None:
                while True:
                    while self.queue:
                        await line.send_realtime_input(audio=types.Blob(data=self.queue[0], mime_type=f"audio/pcm;rate={RATE}"))
                        self.queue.popleft()  # only after it was sent: a dropped line loses nothing
                    age = time.monotonic() - born
                    if self.over or age > HARD_SESSION_S or (age > SESSION_S and self.quiet_from):
                        await line.send_realtime_input(audio_stream_end=True)
                        return
                    self.fresh.clear()
                    try:
                        await asyncio.wait_for(self.fresh.wait(), 0.5)
                    except asyncio.TimeoutError:
                        pass

            async def hear() -> None:
                while True:  # receive() ends after each turn
                    async for m in line.receive():
                        c = m.server_content
                        if c is None:
                            continue
                        if c.interim_input_transcription and c.interim_input_transcription.text:
                            say(" ".join((phrases.text + c.interim_input_transcription.text).split()), False)
                        if c.input_transcription and c.input_transcription.text:
                            phrases.add(c.input_transcription.text, bool(c.input_transcription.finished))
                        if c.turn_complete:
                            phrases.flush()
                    if done:
                        return
                    await asyncio.sleep(0)

            async def tick() -> None:
                while True:
                    await asyncio.sleep(0.2)
                    phrases.tick()

            jobs = [asyncio.create_task(f()) for f in (talk, hear, tick)]
            try:
                ended, _ = await asyncio.wait(jobs, return_when=asyncio.FIRST_COMPLETED)
                for j in ended:
                    j.result()  # a dropped line raises here
                if jobs[0] in ended:  # everything is sent: the last words are still on their way
                    done = True
                    await asyncio.wait([jobs[1]], timeout=2.5)
            finally:
                for j in jobs:
                    j.cancel()
                await asyncio.gather(*jobs, return_exceptions=True)
                phrases.flush()


# ---------- by phrase: Whisper here, or Groq ----------

PHRASE_MAX_S = 14
PAUSE_S = 0.7


class Cutter:
    """Finds the end of a phrase: a pause, or 14 s when somebody never stops (music under a lecture hides the pauses)."""

    def __init__(self) -> None:
        self.floor, self.speaking, self.quiet, self.length = 0.003, False, 0.0, 0.0

    def add(self, level: float, seconds: float = 0.1) -> str:
        """'' nothing yet, 'start' speech began, 'go' it goes on, 'end' the phrase is over."""
        loud = level > max(self.floor * 2.5, LOUD)
        if not loud:
            self.floor += (level - self.floor) * 0.1
        else:
            self.floor += (level - self.floor) * 0.002  # a steady noise slowly becomes the floor
        if not self.speaking:
            if not loud:
                return ""
            self.speaking, self.quiet, self.length = True, 0.0, seconds
            return "start"
        self.length += seconds
        self.quiet = 0.0 if loud else self.quiet + seconds
        if self.quiet >= PAUSE_S or self.length >= PHRASE_MAX_S:
            self.speaking = False
            return "end"
        return "go"


class ByPhrase:
    """Whisper on this computer, or Groq for the finished phrase with a local guess while it is spoken."""

    def __init__(self, voice: Any, engine: str = "pc", language: str = "") -> None:
        self.voice, self.engine, self.language = voice, engine, language  # voice: desktop_voice.Recognizer
        self.queue: asyncio.Queue[bytes | None] = asyncio.Queue()

    def feed(self, pcm: bytes) -> None:
        self.queue.put_nowait(pcm)

    def finish(self) -> None:
        self.queue.put_nowait(None)

    def _session(self) -> StreamSession:
        s = StreamSession(self.voice, self.language or None)
        if not self.language.startswith("uk"):
            s.prompt = ""  # the Ukrainian hint pulls other languages towards Ukrainian
        return s

    async def run(self, say: Say) -> None:
        how = "cloud:groq" if self.engine == "groq" else "local"
        try:
            await self.voice.get()
        except Exception as e:  # noqa: BLE001
            if how == "local":
                raise RuntimeError(f"розпізнавання на ПК не запустилось: {str(e)[:160]}") from None
        cut, before, now = Cutter(), deque(maxlen=3), self._session()
        guess: asyncio.Task[Any] | None = None
        ready: asyncio.Queue[StreamSession | None] = asyncio.Queue()

        async def finals() -> None:  # one at a time and in order, while the next phrase is already being heard
            while (s := await ready.get()) is not None:
                try:
                    text = await s.final(how)
                except Exception as e:  # noqa: BLE001
                    log.warning("phrase lost: %s", e)
                    text = ""
                say(text, True) if text else say("", False)

        async def try_guess(s: StreamSession) -> None:
            out = await s.partial()
            if out and s is now and (text := f"{out['stable']} {out['tail']}".strip()):
                say(text, False)

        worker = asyncio.create_task(finals())
        try:
            while (pcm := await self.queue.get()) is not None:
                state = cut.add(rms(pcm))
                if not state:
                    before.append(pcm)
                    continue
                if state == "start":
                    for b in before:  # the first sound of a word is quiet
                        now.feed(b)
                    before.clear()
                now.feed(pcm)
                if state == "end":
                    ready.put_nowait(now)
                    now = self._session()
                elif self.queue.qsize() < 5 and ready.empty() and (guess is None or guess.done()) and now.due():
                    guess = asyncio.create_task(try_guess(now))
            if now.samples:
                ready.put_nowait(now)
            ready.put_nowait(None)
            await worker
        finally:
            for t in (guess, worker):
                if t and not t.done():
                    t.cancel()


def make(engine: str, voice: Any, language: str = "", smart: bool = False) -> Recognizer:
    if engine == "google":
        codes = {"uk": "uk-UA", "en": "en-US", "pl": "pl-PL", "de": "de-DE", "ru": "ru-RU"}
        return GoogleLive(codes.get(language, language), smart)
    return ByPhrase(voice, engine, language)
