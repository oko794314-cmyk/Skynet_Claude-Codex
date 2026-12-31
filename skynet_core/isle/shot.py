"""Screenshots. The screen is frozen first and shown to the person as a picture (desktop/ui/shot.html): they pick a part and
draw over it. The picture goes to the clipboard and to Pictures/Skynet."""

from __future__ import annotations

import base64
import io
import threading
import time
from typing import Any

from ..control import CONTROL
from ..quick import win
from ..quick.win import QuickError
from .places import new_file

MODES = ("area", "color")
KEEP_S = 180.0  # a frozen screen is not kept in memory longer


def thumb(img: Any) -> str:
    im, buf = img.copy(), io.BytesIO()
    im.thumbnail((240, 120))
    im.convert("RGB").save(buf, "JPEG", quality=82)
    return "data:image/jpeg;base64," + base64.b64encode(buf.getvalue()).decode()


def _grab() -> tuple[Any, int, int]:
    """The main monitor, where the island is."""
    try:
        import mss
        from PIL import Image

        with mss.mss() as sct:
            m = sct.monitors[1]
            s = sct.grab(m)
            return Image.frombytes("RGB", s.size, s.bgra, "raw", "BGRX"), m["left"], m["top"]
    except Exception as e:  # noqa: BLE001 - no screen (a locked one, a service)
        raise QuickError("Не вийшло зняти екран") from e


class Shots:
    def __init__(self, clips: Any) -> None:
        self.clips = clips  # the history of copies
        self.made: set[str] = set()  # files the island may show and put on the shelf
        self._now: dict[str, Any] = {}
        self._forget: threading.Timer | None = None

    def open(self, mode: str) -> None:
        if mode not in MODES:
            raise QuickError("Такого знімка немає")
        img, _, _ = _grab()
        buf = io.BytesIO()
        img.save(buf, "PNG", compress_level=1)
        self._now = {"mode": mode, "png": buf.getvalue(), "at": time.time(), "w": img.width, "h": img.height}
        if self._forget:
            self._forget.cancel()
        self._forget = threading.Timer(KEEP_S, self.close)
        self._forget.daemon = True
        self._forget.start()
        CONTROL.signal({"type": "shot-open", "mode": mode})

    def now(self) -> dict[str, Any]:
        if not self._now:
            raise QuickError("Знімка вже немає")
        return self._now

    def close(self) -> None:
        self._now = {}
        if self._forget:
            self._forget.cancel()
            self._forget = None

    def screen(self) -> dict[str, Any]:
        img, _, _ = _grab()
        buf = io.BytesIO()
        img.save(buf, "PNG", compress_level=4)
        return self.keep(buf.getvalue())

    def keep(self, png: bytes) -> dict[str, Any]:
        from PIL import Image

        try:
            img = Image.open(io.BytesIO(png))
            if img.format != "PNG" or img.width * img.height > 80_000_000:
                raise ValueError
            img.load()
        except Exception:  # noqa: BLE001
            raise QuickError("Знімок зіпсувався") from None
        path = new_file("Pictures", "Знімок", ".png")
        path.write_bytes(png)
        self.made.add(str(path))
        if win.IS_WIN:
            win.set_clipboard(lambda: win.put_image(png))
            self.clips.add({"kind": "image", "png": png, "app": "Skynet"})
        return {"path": str(path), "name": path.name, "w": img.width, "h": img.height, "thumb": thumb(img)}


def copy_text(text: str) -> None:
    if win.IS_WIN:
        win.set_clipboard(lambda: win.put_text(text))
