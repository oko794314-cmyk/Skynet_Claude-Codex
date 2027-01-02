"""The phrase by its sound: what is heard now is compared with how the person said it when it was recorded.

No model and no download, so it works on any computer and takes a few per cent of one processor core while somebody
speaks, nothing in silence. Any sounds will do: one word, a name, another language. The recording itself is not kept,
only its outline: twelve numbers for every hundredth of a second (mel cepstrum). Two outlines are laid over each other
with dynamic time warping, because nobody says a phrase twice at the same pace. Measured numbers are in docs/speech.md."""

from __future__ import annotations

from collections import deque

import numpy as np

RATE = 16_000
HOP, WIN, FFT = 160, 400, 512
BANDS, KEPT = 26, 12
SHORTEST, LONGEST = 0.3, 4.0      # seconds of a phrase
PACES = (0.8, 1.0, 1.25)          # the phrase may be said quicker or slower than in the recording
NEAR = (0.60, 0.68)               # closer than this is the phrase: for one of half a second and of a second and a half
EVERY = 8                         # frames between two comparisons
LIVELY = 4.0                      # so many times louder than the room is a sound
STILL, LOWEST = 1e-5, 1e-4        # below the first the microphone is not giving sound yet; no room is quieter than the second


def _room(was: float, now: float, rise: float) -> float:
    """How loud the room is by itself: falls at once, grows slowly. The silence of a microphone that is starting is no room."""
    return was if now < STILL else max(LOWEST, min(now, was * rise))


def _bands() -> np.ndarray:
    top = 2595 * np.log10(1 + np.array([80.0, 7200.0]) / 700)
    at = np.floor((FFT + 1) * 700 * (10 ** (np.linspace(*top, BANDS + 2) / 2595) - 1) / RATE).astype(int)
    out = np.zeros((BANDS, FFT // 2 + 1))
    for i, (a, b, c) in enumerate(zip(at, at[1:], at[2:])):
        out[i, a:b] = (np.arange(a, b) - a) / max(1, b - a)
        out[i, b:c] = (c - np.arange(b, c)) / max(1, c - b)
    return out.T


MEL = _bands()
COS = np.cos(np.pi * np.arange(1, KEPT + 1)[:, None] * (np.arange(BANDS) + 0.5) / BANDS).T
SHAPE = np.hamming(WIN)


def outline(x: np.ndarray) -> np.ndarray:
    """A row of KEPT numbers for every HOP samples."""
    n = (len(x) - WIN) // HOP + 1
    if n < 1:
        return np.zeros((0, KEPT), np.float32)
    y = np.append(0.0, x[1:] - 0.97 * x[:-1])
    f = np.lib.stride_tricks.sliding_window_view(y, WIN)[::HOP][:n] * SHAPE
    return (np.log(np.abs(np.fft.rfft(f, FFT)) ** 2 @ MEL + 1e-7) @ COS).astype(np.float32)


def even(c: np.ndarray) -> np.ndarray:
    """Without the colour of the microphone and the room, and with how the sound moves."""
    c = (c - c.mean(0)) / (c.std(0) + 1e-3)
    d = np.gradient(c, axis=0)
    return np.hstack([c, d * (0.5 / (d.std() + 1e-3))])


def apart(a: np.ndarray, b: np.ndarray) -> float:
    """How far two even() outlines are, whole against whole: about 0.5 for the same words, 0.8 for others."""
    d = np.sqrt(np.maximum(0.0, (a * a).sum(1)[:, None] + (b * b).sum(1) - 2 * a @ b.T) / a.shape[1])
    n, k = d.shape
    best = np.full(k, np.inf)
    best[:4] = d[0, :4]  # the edges of a word are never exact
    for i in range(1, n):
        step = best.copy()
        step[1:] = np.minimum(step[1:], best[:-1])
        step[2:] = np.minimum(step[2:], best[:-2])
        best = step + d[i]
        if i < 4:
            best[0] = min(best[0], d[i, 0])
    return float(best[-4:].min()) / n


class Matcher:
    """heard(x) is fed with the sound as it comes and is true once, right when the phrase has been said."""

    def __init__(self, takes: list[np.ndarray]) -> None:
        self.takes = [(len(t), even(t)) for t in takes]
        self.near = float(np.interp(np.mean([n for n, _ in self.takes]) * HOP / RATE, (0.5, 1.5), NEAR))
        self.keep = int(max(n for n, _ in self.takes) * max(PACES)) + 20
        self.rows: deque[np.ndarray] = deque(maxlen=self.keep)
        self.loud: deque[float] = deque(maxlen=self.keep)
        self.tail = np.zeros(0, np.float32)
        self.floor, self.n, self.rest = 1e-3, 0, 0
        self.last = 9.0

    def heard(self, x: np.ndarray) -> bool:
        y = np.concatenate([self.tail, x])
        rows = outline(y)
        self.tail = y[len(rows) * HOP:]
        hit = False
        for i, row in enumerate(rows):
            e = float(np.sqrt(np.mean(y[i * HOP: i * HOP + WIN] ** 2)))
            self.floor = _room(self.floor, e, 1.003)
            self.rows.append(row)
            self.loud.append(e / self.floor)
            self.n += 1
            self.rest -= 1
            if self.n % EVERY == 0 and self.rest <= 0 and self._now():
                self.rest, hit = self.keep, True
        return hit

    def _now(self) -> bool:
        loud = np.array(self.loud)
        on = np.flatnonzero(loud > LIVELY)
        if not len(on) or len(loud) - on[-1] > 25:  # nothing was said a moment ago
            return False
        end, c = on[-1] + 1, np.array(self.rows)
        self.last = 9.0
        for n, take in self.takes:
            for pace in PACES:
                start = end - int(n * pace)
                if start >= 0 and np.mean(loud[start:end] > LIVELY) > 0.4:
                    self.last = min(self.last, apart(take, even(c[start:end])))
        return self.last < self.near


class Ear:
    """A detector of sound with no model, used as the detector of voice: louder than the room, and not a click."""

    def __init__(self) -> None:
        self.floor, self.on = 1e-3, False

    def accept_waveform(self, x: np.ndarray) -> None:
        e = np.sqrt((x[: len(x) // HOP * HOP].reshape(-1, HOP) ** 2).mean(1)) if len(x) >= HOP else np.zeros(1)
        self.floor = _room(self.floor, float(np.quantile(e, 0.2)), 1.03)
        self.on = int((e > LIVELY * self.floor).sum()) >= max(2, len(e) // 4)

    def empty(self) -> bool:
        return True

    def is_speech_detected(self) -> bool:
        return self.on
