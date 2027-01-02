"""Only the person, not the computer: takes out of the microphone what the speakers are playing.

What every program plays is known exactly (the loopback in capture.py). A filter learns how that sound changes on its
way from the speakers to the microphone, and subtracts it. The filter is linear on purpose: the usual echo suppressors
of calls also press down the person who speaks over the music, and then the words are lost (docs/speech.md has numbers).

It is a partitioned block Kalman filter in the frequency domain: it learns in a second or two, and does not get confused
when the person and the computer speak at the same time."""

from __future__ import annotations

import asyncio
import logging
import threading
from typing import Any, Callable

import numpy as np

log = logging.getLogger(__name__)

RATE = 16_000
BLOCK = 256
PARTS = 14              # 14 blocks: 0.22 s of the room's echo
KEEP = 0.997            # how fast the room may change
AHEAD = 480             # the filter begins 30 ms before the found delay
HOLD = RATE * 2 // 5    # the speakers may be told about this much later than the microphone
SILENT = 3e-4           # below this the computer plays nothing
LEFT = 0.2              # less than this part of the echo remained: it is the echo itself, nobody spoke
LOOK = 4 * RATE         # the delay is looked for in this much sound
TAIL = 28 * RATE        # what was played is remembered for the longest phrase
SPEAKERS = 0.25         # a cleaned phrase this alike to what was played is a remainder of it (docs/speech.md)
RAW, FAINT = 0.45, 0.4  # so is one of which the cleaning left less than this part, if before it the voice was theirs
EARLIEST, LATEST = -RATE // 2, RATE  # where it may be


class Filter:
    def __init__(self) -> None:
        k = BLOCK + 1
        self.x = np.zeros((PARTS, k), complex)
        self.w = np.zeros((PARTS, k), complex)
        self.r = np.full((PARTS, k), 0.1)
        self.s = np.full(k, 1e-3)
        self.last = np.zeros(BLOCK)

    def __call__(self, mic: np.ndarray, far: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
        """What is left of the microphone, and the echo that was taken away."""
        self.x = np.roll(self.x, 1, 0)
        self.x[0] = np.fft.rfft(np.concatenate([self.last, far]))
        self.last = far
        echo = np.fft.irfft((self.x * self.w).sum(0))[BLOCK:]
        left = mic - echo
        e = np.fft.rfft(np.concatenate([np.zeros(BLOCK), left]))
        self.s = 0.8 * self.s + 0.2 * np.abs(e) ** 2
        gain = self.r * self.x.conj() / (0.5 * (np.abs(self.x) ** 2 * self.r).sum(0) + self.s + 1e-6)
        step = np.fft.irfft(gain * e, axis=1)
        step[:, BLOCK:] = 0
        self.w += np.fft.rfft(step, axis=1)
        self.r = KEEP**2 * (1 - 0.5 * gain * self.x).real * self.r + (1 - KEEP**2) * np.abs(self.w) ** 2 + 1e-10
        return left, echo


def delay(mic: np.ndarray, far: np.ndarray) -> int | None:
    """How many samples later `far` is heard in `mic`; None when it is not heard there."""
    n = 2 ** int(np.ceil(np.log2(len(mic) * 2)))
    c = np.fft.rfft(mic, n) * np.fft.rfft(far, n).conj()
    c[: int(100 * n / RATE)] = 0  # hum
    r = np.abs(np.fft.irfft(c / (np.abs(c) + 1e-9)))
    r = np.concatenate([r[EARLIEST:], r[:LATEST]])
    at = int(r.argmax())
    peak = r[at]
    r[max(0, at - 400): at + 400] = 0
    return at + EARLIEST if peak > 1.6 * r.max() else None


class Cleaner:
    """far(pcm) and mic(pcm) come from two threads at the pace of the clock; out(pcm) gets the clean microphone."""

    def __init__(self, out: Callable[[bytes], None]) -> None:
        self.out = out
        self.filter = Filter()
        self.shift: int | None = None    # the found delay
        self.echo = self.near = 0.0      # smoothed loudness of the echo taken away and of what is left
        self._mic = np.zeros(0, np.float32)
        self._far = np.zeros(0, np.float32)
        self._at = 0                     # the number of the first sample of _mic
        self._far_at = 0
        self._past = np.zeros(0, np.float32)  # the microphone as it was, to look for the delay
        self._played = np.zeros(0, np.float32)  # the speakers as they were in the last samples given out
        self._was = np.zeros(0, np.float32)     # and the microphone before the cleaning
        self._given = 0                  # how many samples were given out
        self._next = 0
        self._loud_until = 0
        self._mic_begun = self._far_begun = False
        self._lock = threading.Lock()

    @property
    def playing(self) -> bool:
        return self._at < self._loud_until

    def played(self, end: int, n: int) -> tuple[np.ndarray, np.ndarray]:
        """What the speakers played, and the microphone before the cleaning, in the `n` samples given out before number `end`."""
        with self._lock:
            to = len(self._played) - (self._given - end)
            part = slice(max(0, to - n), max(0, to))
            return self._played[part].copy(), self._was[part].copy()

    def far(self, pcm: bytes) -> None:
        x = np.frombuffer(pcm, "<i2").astype(np.float32) / 32768
        with self._lock:
            if not self._far_begun:  # from here on both are counted by the same clock
                self._far_begun = True
                self._far_at = self._at + len(self._mic) - len(x)
            self._far = np.concatenate([self._far, x])
            end = self._far_at + len(self._far)
            if len(x) and np.sqrt(np.mean(x * x)) > SILENT:
                self._loud_until = end + RATE // 2
            extra = len(self._far) - (LOOK + 2 * RATE)
            if extra > 0:
                self._far, self._far_at = self._far[extra:], self._far_at + extra

    def mic(self, pcm: bytes) -> None:
        x = np.frombuffer(pcm, "<i2").astype(np.float32) / 32768
        with self._lock:
            if not self._mic_begun:
                self._mic_begun = True
                self._at = max(0, self._far_at + len(self._far) - len(x)) if self._far_begun else 0
            self._mic = np.concatenate([self._mic, x])
            done = self._work()
        if len(done):
            self.out((np.clip(done, -1, 1) * 32767).astype("<i2").tobytes())

    def end(self) -> None:
        """No more sound: gives out what was waiting."""
        with self._lock:
            done, self._mic = self._mic, np.zeros(0, np.float32)
            self._at += len(done)
        if len(done):
            self.out((np.clip(done, -1, 1) * 32767).astype("<i2").tobytes())

    # ---- inside ----

    def _take(self, start: int, n: int) -> np.ndarray:
        """Speakers from sample `start`; what is not known is silence."""
        out = np.zeros(n, np.float32)
        a, b = max(start, self._far_at), min(start + n, self._far_at + len(self._far))
        if b > a:
            out[a - start: b - start] = self._far[a - self._far_at: b - self._far_at]
        return out

    def _work(self) -> np.ndarray:
        end = self._at + len(self._mic)
        if self.playing and abs(end - self._far_at - len(self._far)) > RATE // 2:  # one of them fell behind (sleep, other headphones): begin anew
            self._far, self._far_at, self._loud_until = np.zeros(0, np.float32), end, self._at
            self.shift = None
        done: list[np.ndarray] = []
        sound: list[np.ndarray] = []
        was: list[np.ndarray] = []
        while len(self._mic) >= BLOCK:
            known = self._far_at + len(self._far)
            shift = (self.shift or 0) - AHEAD
            if self.playing and self._at + BLOCK - shift > known and len(self._mic) < HOLD + BLOCK:
                break
            x, self._mic = self._mic[:BLOCK], self._mic[BLOCK:]
            was.append(x)
            self._past = np.concatenate([self._past, x])[-LOOK:]
            if self.playing:
                if self._at >= self._next:
                    self._find()
                    shift = (self.shift or 0) - AHEAD
                if self.shift is not None:
                    left, echo = self.filter(x.astype(float), self._take(self._at - shift, BLOCK).astype(float))
                    self.echo = 0.7 * self.echo + 0.3 * float(np.mean(echo * echo))
                    self.near = 0.7 * self.near + 0.3 * float(np.mean(left * left))
                    x = left.astype(np.float32)
                    if self.near < LEFT**2 * self.echo:
                        x = x * 0.05
            sound.append(self._take(self._at - (self.shift or 0), BLOCK) if self.playing else np.zeros(BLOCK, np.float32))
            self._at += BLOCK
            done.append(x)
        if not done:
            return np.zeros(0, np.float32)
        self._played = np.concatenate([self._played, *sound])[-TAIL:]
        self._was = np.concatenate([self._was, *was])[-TAIL:]
        self._given += len(done) * BLOCK
        return np.concatenate(done)

    def _find(self) -> None:
        self._next = self._at + (RATE // 2 if self.shift is None else 2 * RATE)
        n = len(self._past)
        if n < RATE:
            return
        found = delay(self._past, self._take(self._at - n, n))
        if found is None or (self.shift is not None and abs(found - self.shift) < 240):
            return
        if self.shift is not None:
            log.debug("the way from the speakers changed: %d -> %d", self.shift, found)
        self.shift, self.filter = found, Filter()


class Heard:
    """A recognizer whose microphone is cleaned first. When the speakers cannot be heard, the sound goes on as it is."""

    def __init__(self, ear: Any, speakers: Any, lost: Callable[[str], None] = lambda text: None,
                 alike: Callable[[np.ndarray, np.ndarray], float] | None = None) -> None:
        self.ear, self.speakers = ear, speakers
        self.cleaner = Cleaner(ear.feed)
        self.alike = alike  # how much two voices are the same one
        if alike and hasattr(ear, "echo"):
            ear.playing, ear.echo = lambda: self.cleaner.playing, self.echo
        self.lost = lost
        self._over = False

    def _fail(self, text: str) -> None:
        self.lost(text)
        log.info("the microphone is not cleaned: %s", text)

    def echo(self, x: np.ndarray, end: int) -> bool:
        """What is left of the speakers after the cleaning still sounds with their voice, the person has another one."""
        far, was = self.cleaner.played(end, len(x))
        if not self.alike or not len(far) or np.sqrt(np.mean(far * far)) < 10 * SILENT:
            return False
        if self.alike(x, far) >= SPEAKERS:
            return True
        faint = float(np.mean(x * x)) < FAINT**2 * float(np.mean(was * was))
        return faint and self.alike(was, far) >= RAW

    @property
    def ready(self) -> bool:
        return getattr(self.ear, "ready", True)

    def feed(self, pcm: bytes) -> None:
        if not self._over:
            self.cleaner.mic(pcm)

    def finish(self) -> None:
        if not self._over:
            self._over = True
            self.cleaner.end()
        self.ear.finish()

    async def run(self, say: Callable[..., None]) -> None:
        self.speakers.start(self.cleaner.far, self._fail)
        try:
            await self.ear.run(say)
        finally:
            await asyncio.to_thread(self.speakers.stop)
