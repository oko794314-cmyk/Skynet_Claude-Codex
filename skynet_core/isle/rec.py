"""Recording of the screen into an MP4: the main monitor with the cursor, and the sound of the computer, with the
microphone too when the person wants. The clock leads: a slow computer gives fewer frames, never a shorter film."""

from __future__ import annotations

import logging
import sys
import threading
import time
from fractions import Fraction
from typing import Any, Callable

import numpy as np

from ..quick.win import QuickError
from .places import new_file

log = logging.getLogger(__name__)
FPS, RATE, LATE_S = 30, 48_000, 0.35
MAX_S, MAX_SIDE = 2 * 3600, 2560
SOUNDS = ("none", "pc", "both")
ENCODERS = ("libx264", "h264_mf", "h264", "mpeg4")
ARROW = ["X...........", "XX..........", "XoX.........", "XooX........", "XoooX.......", "XooooX......", "XoooooX.....", "XooooooX....", "XoooooooX...",
         "XooooooooX..", "XoooooXXXXX.", "XooXooX.....", "XoXXooX.....", "XX..XooX....", "X...XooX....", ".....XX....."]


def to_stereo48k(x: np.ndarray, rate: int) -> np.ndarray:
    """int16 frames x channels at any rate -> float32 frames x 2 at 48 kHz."""
    f = x.astype(np.float32) / 32768
    f = np.repeat(f, 2, axis=1) if f.shape[1] == 1 else f[:, :2]
    if rate == RATE or not len(f):
        return f
    n = round(len(f) * RATE / rate)
    at = np.arange(n) * rate / RATE
    return np.stack([np.interp(at, np.arange(len(f)), f[:, c]) for c in (0, 1)], axis=1).astype(np.float32)


class Track:
    """One source of sound laid along the clock: what came too late or did not come at all is silence."""

    def __init__(self, source: Any) -> None:
        self.steady, self._close, _ = source.open()  # the driver pushes into `steady`; its raw bytes are read here
        self._have = np.zeros((0, 2), np.float32)
        self._bytes = 2 * self.steady.channels

    def _pull(self) -> None:
        with self.steady._lock:
            n = len(self.steady._raw) // self._bytes * self._bytes
            raw = bytes(self.steady._raw[:n])
            del self.steady._raw[:n]
        if raw:
            self._have = np.concatenate([self._have, to_stereo48k(np.frombuffer(raw, "<i2").reshape(-1, self.steady.channels), self.steady.rate)])

    def take(self, n: int) -> np.ndarray:
        self._pull()
        got, self._have = self._have[:n], self._have[n:]
        if len(self._have) > RATE:  # a second behind: catch up
            self._have = self._have[-RATE // 5:]
        return got if len(got) == n else np.concatenate([got, np.zeros((n - len(got), 2), np.float32)])

    def close(self) -> None:
        try:
            self._close()
        except Exception:  # noqa: BLE001 - the device may already be gone
            log.debug("closing the sound failed", exc_info=True)


def _arrow(k: int) -> tuple[np.ndarray, np.ndarray]:
    grid = np.array([list(r) for r in ARROW]).repeat(k, 0).repeat(k, 1)
    pic = np.zeros((*grid.shape, 4), np.uint8)
    pic[grid == "o"] = 255
    pic[..., 3] = 255
    return pic, grid != "."


def draw_cursor(frame: np.ndarray, x: int, y: int, k: int = 1) -> None:
    """frame: BGRA. A screenshot never has the cursor on it."""
    pic, mask = _arrow(k)
    h, w = min(pic.shape[0], frame.shape[0] - y), min(pic.shape[1], frame.shape[1] - x)
    if x < 0 or y < 0 or h <= 0 or w <= 0:
        return
    spot = frame[y:y + h, x:x + w]
    spot[mask[:h, :w]] = pic[:h, :w][mask[:h, :w]]


def _cursor() -> tuple[int, int] | None:
    if sys.platform != "win32":
        return None
    import ctypes
    from ctypes import wintypes as w

    class Info(ctypes.Structure):
        _fields_ = [("size", w.DWORD), ("flags", w.DWORD), ("cursor", w.HANDLE), ("at", w.POINT)]

    i = Info(size=ctypes.sizeof(Info))
    return (i.at.x, i.at.y) if ctypes.windll.user32.GetCursorInfo(ctypes.byref(i)) and i.flags & 1 else None


class Screen:
    """The main monitor through mss; opened and read on the thread of the recorder."""

    def __init__(self) -> None:
        import mss

        self._sct = mss.mss()
        self.mon = self._sct.monitors[1]
        s = self._sct.grab(self.mon)
        self.size = s.size

    def frame(self) -> np.ndarray:
        s = self._sct.grab(self.mon)
        a = np.frombuffer(bytearray(s.raw), np.uint8).reshape(s.height, s.width, 4)
        if at := _cursor():
            draw_cursor(a, at[0] - self.mon["left"], at[1] - self.mon["top"], 2 if s.width > 2200 else 1)
        return a

    def close(self) -> None:
        self._sct.close()


def _sources(sound: str) -> list[Any]:
    from ..ears.capture import Microphone, Speakers

    return {"none": [], "pc": [Speakers()], "both": [Speakers(), Microphone()]}[sound]


class Recorder:
    def __init__(self, screen: Callable[[], Any] = Screen, sources: Callable[[str], list[Any]] = _sources) -> None:
        self._screen, self._sources = screen, sources
        self._lock = threading.Lock()
        self._stop = threading.Event()
        self._thread: threading.Thread | None = None
        self.now: dict[str, Any] | None = None
        self._done: dict[str, Any] = {}

    def start(self, sound: str) -> dict[str, Any]:
        if sound not in SOUNDS:
            raise QuickError("Такого звуку немає")
        with self._lock:
            if self.now:
                raise QuickError("Запис уже йде")
            self._stop.clear()
            self._done = {}
            ready = threading.Event()
            path = new_file("Videos", "Запис", ".mp4")
            self._thread = threading.Thread(target=self._work, args=(path, sound, ready), name="skynet-rec", daemon=True)
            self._thread.start()
            ready.wait(15)
            if self._done.get("error") or not ready.is_set():
                self._stop.set()
                self.now = None
                raise QuickError(self._done.get("error") or "Запис не почався")
            return dict(self.now or {})

    def stop(self) -> dict[str, Any]:
        with self._lock:
            if not self._thread:
                raise QuickError("Запис не йде")
            self._stop.set()
            self._thread.join(30)
            self._thread = None
            done, self._done, self.now = self._done, {}, None
        if done.get("error") or "path" not in done:
            raise QuickError(done.get("error") or "Запис не зберігся")
        return done

    def _work(self, path: Any, sound: str, ready: threading.Event) -> None:
        tracks: list[Track] = []
        screen = None
        try:
            import av

            screen = self._screen()
            for s in self._sources(sound):
                tracks.append(Track(s))
            w, h = screen.size
            k = min(1.0, MAX_SIDE / max(w, h))
            size = int(w * k) // 2 * 2, int(h * k) // 2 * 2
            with av.open(str(path), "w", options={"movflags": "+faststart"}) as out:
                video = self._video(out, size)
                audio = out.add_stream("aac", rate=RATE, layout="stereo") if tracks else None
                if audio:
                    audio.bit_rate = 160_000
                begun = time.monotonic()
                self.now = {"on": True, "at": time.time(), "sound": sound}
                ready.set()
                last, said, spent = -1, 0, 0.0
                while True:
                    ending = self._stop.is_set() or spent > MAX_S
                    spent = time.monotonic() - begun
                    n = int(spent * FPS)
                    if n > last:
                        last = n
                        f = av.VideoFrame.from_ndarray(screen.frame(), format="bgra").reformat(*size, format="yuv420p")
                        f.pts, f.time_base = n, Fraction(1, FPS)
                        out.mux(video.encode(f))
                    if audio:
                        due = int((spent if ending else spent - LATE_S) * RATE)
                        while due - said >= 1024:
                            mix = np.clip(sum(t.take(1024) for t in tracks), -1, 1)
                            a = av.AudioFrame.from_ndarray(np.ascontiguousarray(mix.T, np.float32), format="fltp", layout="stereo")
                            a.sample_rate, a.pts, a.time_base = RATE, said, Fraction(1, RATE)
                            out.mux(audio.encode(a))
                            said += 1024
                    if ending:
                        break
                    self._stop.wait(max(0.001, begun + (last + 1) / FPS - time.monotonic()))
                out.mux(video.encode())
                if audio:
                    out.mux(audio.encode())
            self._done = {"path": str(path), "name": path.name, "size": path.stat().st_size, "seconds": round(spent)}
        except Exception as e:  # noqa: BLE001 - drivers and codecs raise their own types; the person gets a sentence
            log.warning("screen recording failed", exc_info=True)
            path.unlink(missing_ok=True)
            from ..ears.capture import NoSound

            said = isinstance(e, (QuickError, NoSound)) and str(e)  # our own words; a driver speaks English and in codes
            self._done = {"error": f"Запис не вийшов: {said}" if said else "Запис не вийшов. Спробуй ще раз або без звуку" if sound != "none" else "Запис не вийшов. Спробуй ще раз"}
        finally:
            for t in tracks:
                t.close()
            if screen:
                screen.close()
            self.now = None
            ready.set()

    @staticmethod
    def _video(out: Any, size: tuple[int, int]) -> Any:
        import av

        for name in ENCODERS:
            try:
                av.codec.Codec(name, "w")
            except Exception:  # noqa: BLE001 - this build of the codecs has no such one
                continue
            v = out.add_stream(name, rate=FPS)
            v.width, v.height, v.pix_fmt = *size, "yuv420p"
            v.codec_context.time_base = Fraction(1, FPS)
            if name == "libx264":
                v.options = {"preset": "veryfast", "crf": "23", "tune": "zerolatency"}
            else:
                v.bit_rate = 8_000_000
            return v
        raise QuickError("бракує кодека для відео")
