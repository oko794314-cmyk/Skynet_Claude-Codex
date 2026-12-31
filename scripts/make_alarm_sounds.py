"""Makes SkyNet's own two sounds (no samples, nothing of anyone else's): desktop/ui/v2/sounds/alarm.wav and notify.wav.

alarm.wav loops without a seam and is evenly loud: whoever plays it raises the volume. notify.wav is one short bell.
Run: python scripts/make_alarm_sounds.py   (needs numpy)
"""
from __future__ import annotations

import wave
from pathlib import Path

import numpy as np

RATE = 32000
OUT = Path(__file__).resolve().parents[1] / "desktop" / "ui" / "v2" / "sounds"


def note(freq: float, length: float, partials: list[tuple[float, float, float]], attack: float = .004) -> np.ndarray:
    """partials: (multiple of the frequency, loudness, seconds until it is almost gone)."""
    t = np.arange(int(length * RATE)) / RATE
    out = sum(a * np.sin(2 * np.pi * freq * m * t) * np.exp(-4 * t / d) for m, a, d in partials if freq * m < RATE * .45)
    return out * np.minimum(1, t / attack) * np.minimum(1, (length - t) / .02)


def save(name: str, x: np.ndarray, drive: float) -> None:
    x = np.tanh(x / np.abs(x).max() * drive)
    x = x / np.abs(x).max() * .97
    with wave.open(str(OUT / name), "wb") as f:
        f.setnchannels(1)
        f.setsampwidth(2)
        f.setframerate(RATE)
        f.writeframes((x * 32767).astype("<i2").tobytes())
    print(name, f"{len(x) / RATE:.2f} s", f"rms {20 * np.log10(np.sqrt((x ** 2).mean())):.1f} dB")


def alarm() -> np.ndarray:
    """Eight seconds: a rising call that comes back higher, then quick double knocks. Most of it sits at 1-4 kHz,
    where the ear is sharpest and small laptop speakers still play."""
    bell = [(1, 1, .5), (2, .8, .4), (3, .5, .3), (4.01, .35, .22), (5.02, .2, .15)]
    beat = .125
    call = [(0, 880), (1, 1108.7), (2, 1318.5), (4, 1760), (5, 1760), (8, 880), (9, 1108.7), (10, 1318.5), (12, 1760), (13, 1760)]
    high = [(0, 987.8), (1, 1318.5), (2, 1661.2), (4, 1975.5), (5, 1975.5), (8, 987.8), (9, 1318.5), (10, 1661.2), (12, 1975.5), (13, 1975.5)]
    knock = [(i, 2093 if i % 4 < 2 else 1568) for i in range(16) if i % 4 != 3]
    x = np.zeros(int(64 * beat * RATE))
    for bar, notes in enumerate((call, high, call, knock)):
        for at, freq in notes:
            n = note(freq, .55, bell)
            i = int((bar * 16 + at) * beat * RATE)
            np.add.at(x, (i + np.arange(len(n))) % len(x), n)  # tails go round the end: no seam in the loop
    return x


def notify() -> np.ndarray:
    glass = [(1, 1, .9), (2.0, .35, .5), (2.76, .3, .35), (5.4, .12, .12)]
    x = np.zeros(int(1.1 * RATE))
    for at, freq, a in ((0, 784, .8), (.13, 1174.7, 1)):
        n = note(freq, .95, glass) * a
        i = int(at * RATE)
        x[i:i + len(n)] += n
    return x


if __name__ == "__main__":
    save("alarm.wav", alarm(), 2.2)
    save("notify.wav", notify(), 1.4)
