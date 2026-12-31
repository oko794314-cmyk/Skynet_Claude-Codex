"""Sound in, as steady 16 kHz mono PCM.

The speakers are taken through WASAPI loopback: whatever any program plays, no driver and no «Stereo mix» needed.
Loopback is silent in a special way: while nothing plays, Windows sends nothing at all. Speech recognition needs real
silence to know that a phrase is over, and the time in a recording must match the clock, so `Steady` fills the gaps."""

from __future__ import annotations

import logging
import sys
import threading
import time
from typing import Any, Callable, Protocol

import numpy as np

log = logging.getLogger(__name__)

RATE = 16_000
TICK_S = 0.1
GAP_S = 0.3           # a source this late is silent, not slow
DEVICE_CHECK_S = 3.0

Sink = Callable[[bytes], None]


class NoSound(RuntimeError):
    """The source cannot be opened; the text is for the person."""


def to_mono16k(data: np.ndarray, rate: int) -> np.ndarray:
    """int16 frames x channels at any rate -> int16 mono at 16 kHz. Averages the samples it merges, so high notes
    do not fold back into the voice."""
    x = data.astype(np.float32)
    if x.ndim == 2:
        x = x.mean(axis=1)
    if rate != RATE and len(x):
        if rate % RATE == 0:
            k = rate // RATE
            x = x[: len(x) // k * k].reshape(-1, k).mean(axis=1)
        else:
            if rate > RATE:
                w = max(1, round(rate / RATE))
                x = np.convolve(x, np.ones(w, np.float32) / w, mode="same")
            n = round(len(x) * RATE / rate)
            x = np.interp((np.arange(n) + 0.5) * rate / RATE - 0.5, np.arange(len(x)), x)
    return np.clip(np.round(x), -32768, 32767).astype("<i2")


class Steady:
    """Collects what the driver gives and hands out 100 ms pieces at the pace of the clock."""

    def __init__(self, rate: int, channels: int, clock: Callable[[], float] = time.monotonic) -> None:
        self.rate, self.channels, self.clock = rate, channels, clock
        self._raw = bytearray()
        self._lock = threading.Lock()
        self._last = clock()
        self._filled = False
        self.block = rate // 10 * channels * 2  # bytes in 100 ms

    def push(self, data: bytes) -> None:
        with self._lock:
            now = self.clock()
            if self._filled:  # the end of a silence is known now to the moment: the time of the sound must not drift
                self._filled = False
                gap = int((now - self._last) * self.rate) - len(data) // (self.channels * 2)
                self._raw.extend(bytes(max(0, gap) * self.channels * 2))
            self._raw.extend(data)
            self._last = now

    def pull(self) -> list[bytes]:
        """Every whole 100 ms that is ready; silence for the time in which the driver said nothing."""
        out: list[bytes] = []
        with self._lock:
            while len(self._raw) >= self.block:
                piece = bytes(self._raw[: self.block])
                del self._raw[: self.block]
                out.append(to_mono16k(np.frombuffer(piece, "<i2").reshape(-1, self.channels), self.rate).tobytes())
            late = self.clock() - self._last
            if not out and late >= GAP_S:
                self._raw.clear()  # less than 100 ms left over: the end of the last sound
                n = int(late / TICK_S)
                out = [bytes(RATE // 10 * 2)] * n
                self._last += n * TICK_S
                self._filled = True
        return out


class NoModule(NoSound):
    """Trying again will not help."""


class Source(Protocol):
    def start(self, sink: Sink, fail: Callable[[str], None]) -> None: ...
    def stop(self) -> None: ...


class _Threaded:
    """A source with its own thread. `open()` returns (Steady, close, changed): changed() is True when the person
    switched to other headphones and the source must be opened again."""

    name = "sound"

    def __init__(self) -> None:
        self._stop = threading.Event()
        self._thread: threading.Thread | None = None

    def open(self) -> tuple[Steady, Callable[[], None], Callable[[], bool]]:
        raise NotImplementedError

    def start(self, sink: Sink, fail: Callable[[str], None]) -> None:
        self._thread = threading.Thread(target=self._run, args=(sink, fail), name=f"skynet-ears-{self.name}", daemon=True)
        self._thread.start()

    def stop(self) -> None:
        self._stop.set()
        if self._thread and self._thread is not threading.current_thread():
            self._thread.join(3)

    def _run(self, sink: Sink, fail: Callable[[str], None]) -> None:
        tries = 0
        while not self._stop.is_set():
            try:
                steady, close, changed = self.open()
            except Exception as e:  # noqa: BLE001 - drivers raise their own types
                tries += 1
                if tries >= 5 or isinstance(e, NoModule):  # headphones may be between two states for a second or two
                    fail(str(e) if isinstance(e, NoSound) else f"не вдалося відкрити звук: {str(e)[:160]}")
                    return
                self._stop.wait(1)
                continue
            tries, checked = 0, time.monotonic()
            try:
                while not self._stop.wait(TICK_S):
                    for piece in steady.pull():
                        sink(piece)
                    if time.monotonic() - checked > DEVICE_CHECK_S:
                        checked = time.monotonic()
                        if changed():
                            break
            finally:
                try:
                    close()
                except Exception:  # noqa: BLE001 - the device may already be gone
                    log.debug("closing %s failed", self.name, exc_info=True)


def _speakers_id() -> str:
    """Which output Windows uses now, '' when it cannot tell."""
    try:
        import comtypes

        comtypes.CoInitialize()
        try:
            from pycaw.pycaw import AudioUtilities

            return str(AudioUtilities.GetSpeakers().id)
        finally:
            comtypes.CoUninitialize()
    except Exception:  # noqa: BLE001
        return ""


class Speakers(_Threaded):
    """Everything this computer plays."""

    name = "speakers"

    def open(self) -> tuple[Steady, Callable[[], None], Callable[[], bool]]:
        if sys.platform != "win32":
            raise NoModule("звук комп'ютера можна слухати лише на Windows")
        try:
            import pyaudiowpatch as pa
        except ImportError:
            raise NoModule("бракує модуля звуку: запусти build-app.bat ще раз") from None
        device = _speakers_id()
        audio = pa.PyAudio()  # a new one each time: PortAudio reads the list of devices only when it starts
        try:
            info = audio.get_default_wasapi_loopback()
            rate, channels = int(info["defaultSampleRate"]), int(info["maxInputChannels"])
            steady = Steady(rate, channels)

            def got(data: bytes, _n: int, _t: Any, _f: int) -> tuple[None, int]:
                steady.push(data)
                return None, pa.paContinue

            stream = audio.open(format=pa.paInt16, channels=channels, rate=rate, input=True, frames_per_buffer=rate // 50,
                                input_device_index=info["index"], stream_callback=got)
        except Exception:
            audio.terminate()
            raise

        def close() -> None:
            stream.close()
            audio.terminate()

        def changed() -> bool:
            now = _speakers_id()
            return bool(device and now and now != device) or not stream.is_active()

        return steady, close, changed


class Microphone(_Threaded):
    name = "mic"

    def open(self) -> tuple[Steady, Callable[[], None], Callable[[], bool]]:
        try:
            import sounddevice as sd
        except (ImportError, OSError):
            raise NoModule("мікрофон недоступний: бракує модуля звуку") from None
        steady = Steady(RATE, 1)
        try:
            stream = sd.RawInputStream(samplerate=RATE, channels=1, dtype="int16", blocksize=RATE // 50,
                                       callback=lambda data, *_: steady.push(bytes(data)))
            stream.start()
        except Exception as e:  # noqa: BLE001
            raise NoSound("мікрофон не відкрився. Перевір, що він під'єднаний і дозволений у Windows") from e
        return steady, stream.close, lambda: not stream.active
