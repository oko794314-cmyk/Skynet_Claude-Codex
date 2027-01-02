"""The person's own hand on this computer, reached out from their phone: pointer, keys, sound and the lock of Windows.

Unlike the tools of the agent there is no model here: every act is a finger of the owner. So there is no question before each click,
but Skynet's own windows stay closed to it: they hold permissions, payments and the account, and those are answered at the computer.
Places are parts of the main screen (0…1), the same screen the live picture shows.
"""

from __future__ import annotations

import sys
import time
from typing import Any

IS_WIN = sys.platform == "win32"
KEYS = {"play": 0xB3, "next": 0xB0, "prev": 0xB1, "mute": 0xAD, "louder": 0xAF, "quieter": 0xAE}
COMBOS = {"enter", "esc", "tab", "shift+tab", "backspace", "delete", "space", "up", "down", "left", "right", "home", "end", "pageup", "pagedown", "win", "alt+tab",
          "alt+f4", "win+d", "ctrl+c", "ctrl+v", "ctrl+x", "ctrl+z", "ctrl+a", "ctrl+s", "ctrl+f", "ctrl+t", "ctrl+w", "f5", "f11",
          "ctrl+y", "ctrl+tab", "ctrl+shift+tab", "ctrl+shift+t", "ctrl+shift+esc", "alt+left", "alt+right", "win+e", "win+tab", "win+up", "win+down", "win+left", "win+right",
          "ctrl+enter", "shift+enter", "ctrl+home", "ctrl+end", "f2", "f4"}
POWER = {"sleep": "ПК засинає", "restart": "ПК перезапускається. Незбережене він спершу спитає", "off": "ПК вимикається. Незбережене він спершу спитає"}
held: tuple[int, int] | None = None  # where the left button went down and is still held
OWN = "Вікна самого Скайнета натискаються лише за комп’ютером"


class Windows:
    """The real pointer and keys."""

    def __init__(self) -> None:
        import ctypes

        from . import screen, windows

        screen.dpi_aware()
        self.known, self.at = (0, 0, 0, 0), 0.0
        self.u, self.s, self.w = ctypes.windll.user32, screen, windows  # type: ignore[attr-defined]

    def size(self) -> tuple[int, int, int, int]:
        import mss

        if time.monotonic() - self.at > 2:  # a moving finger asks many times a second
            with mss.mss() as sct:
                m = sct.monitors[1]
            self.known, self.at = (m["left"], m["top"], m["width"], m["height"]), time.monotonic()
        return self.known

    def own(self, at: tuple[int, int] | None = None) -> bool:
        """Is it Skynet's window: under this point, or the one that hears the keys."""
        from ctypes import c_void_p, wintypes

        if at is None:
            h, title = self.s.fg_window()
        else:
            self.u.WindowFromPoint.restype = self.u.GetAncestor.restype = c_void_p
            h = self.u.GetAncestor(c_void_p(self.u.WindowFromPoint(wintypes.POINT(*at)) or 0), 2) or 0  # GA_ROOT
            title = self.w._title(h) if h else ""
        return bool(h) and self.s.is_own(h, title)

    def move(self, x: int, y: int) -> None:
        self.s.signal({"type": "cursor", "x": x, "y": y})
        self.u.SetCursorPos(x, y)

    def button(self, name: str, down: bool) -> None:
        self.u.mouse_event({"left": (0x04, 0x02), "right": (0x10, 0x08)}[name][down], 0, 0, 0, 0)

    def wheel(self, amount: int) -> None:
        self.u.mouse_event(0x0800, 0, 0, amount, 0)

    def combo(self, name: str) -> None:
        self.w._combo(*[self.w.VKEYS.get(k) or ord(k.upper()) for k in name.split("+")])

    def media(self, name: str) -> None:
        self.u.keybd_event(KEYS[name], 0, 0, 0)
        self.u.keybd_event(KEYS[name], 0, 2, 0)

    def text(self, text: str) -> None:
        if self.s.focused_is_password():  # a password does not pass through the clipboard and its history
            raw = text.encode("utf-16-le")
            for i in range(0, len(raw), 2):
                unit = int.from_bytes(raw[i:i + 2], "little")
                self.w._send([self.w._uni(unit), self.w._uni(unit, True)])
            return
        old = self.w._clip_get()
        if not self.w._clip_set(text.replace("\n", "\r\n")):
            raise OSError("clipboard")
        try:
            self.combo("ctrl+v")
            time.sleep(.3)  # the program reads the clipboard a moment later
        finally:
            if old is not None:
                self.w._clip_set(old)

    def copied(self) -> str:
        return self.w._clip_get() or ""

    def power(self, name: str) -> None:
        """A moment later, so that the phone still hears the answer. Nothing is forced: a program with unsaved work may ask."""
        import ctypes
        import subprocess
        import threading

        def go() -> None:
            if name == "sleep":
                ctypes.windll.powrprof.SetSuspendState(0, 0, 0)  # type: ignore[attr-defined]
            else:
                subprocess.run(["shutdown", "/r" if name == "restart" else "/s", "/t", "0"], creationflags=0x08000000, check=False)
        threading.Timer(1.5, go).start()

    def lock(self) -> None:
        if not self.u.LockWorkStation():
            raise OSError("lock")


_real: Windows | None = None


def _num(v: Any, low: float = 0, high: float = 1) -> float:
    v = float(v)
    if not low <= v <= high:  # NaN does not pass either
        raise ValueError("out of the screen")
    return v


def let_go(hand: Any = None) -> None:
    """The line broke while a finger was dragging: the button does not stay pressed."""
    global held
    hand = hand or _real
    if held is not None and hand is not None:
        held = None
        try:
            hand.button("left", False)
        except Exception:  # noqa: BLE001 - a locked screen has let it go by itself
            pass


def copied(hand: Any = None) -> dict[str, str]:
    """The text that was copied on the computer, for the clipboard of the phone."""
    global _real
    try:
        if hand is None:
            if not IS_WIN:
                raise OSError
            hand = _real = _real or Windows()
        text = hand.copied()
    except Exception:  # noqa: BLE001
        return {"note": "Буфер обміну зараз зайнятий. Спробуй ще раз"}
    return {"clip": text[:12_000]} if text else {"note": "На ПК ще нічого не скопійовано"}


def act(acts: Any, hand: Any = None) -> str:
    """Does what the finger did, in order. Answers with words for the person if something was not done."""
    global _real, held
    if hand is None:
        if not IS_WIN:
            return "Мишка й клавіатура здалеку працюють лише на Windows"
    if not isinstance(acts, list) or len(acts) > 40:
        return "Незрозуміла команда"
    left = top = width = height = 0

    def place(x: Any, y: Any) -> tuple[int, int]:  # two pixels from the corner: the very corner stops the agent
        return left + max(2, min(width - 1, round(_num(x) * width))), top + max(2, min(height - 1, round(_num(y) * height)))

    try:
        if hand is None:
            hand = _real = _real or Windows()
        left, top, width, height = hand.size()
        for a in acts:
            kind = a.get("k")
            if kind in ("move", "click", "drag", "scroll", "down", "up"):
                at = place(a["x"], a["y"])
                if kind == "drag":
                    to = place(a["x2"], a["y2"])
                if kind == "up":
                    if held is None:
                        continue
                    own = hand.own(at)
                    hand.move(*(held if own else at))  # nothing is dropped onto Skynet's windows
                    let_go(hand)
                    if own:
                        return OWN
                    continue
                if kind != "move" and (hand.own(at) or (kind == "drag" and hand.own(to))):
                    return OWN
                hand.move(*at)
                if kind == "click":
                    name = "right" if a.get("b") == "right" else "left"
                    time.sleep(.04)
                    for _ in range(2 if a.get("n") == 2 else 1):
                        hand.button(name, True)
                        hand.button(name, False)
                        time.sleep(.05)
                elif kind == "down" and held is None:
                    held = at
                    hand.button("left", True)
                elif kind == "drag":
                    hand.button("left", True)
                    try:
                        for i in range(1, 13):
                            time.sleep(.015)
                            hand.move(round(at[0] + (to[0] - at[0]) * i / 12), round(at[1] + (to[1] - at[1]) * i / 12))
                    finally:
                        hand.button("left", False)  # never leave the button held down
                elif kind == "scroll":
                    hand.wheel(round(_num(a["d"], -20, 20) * 120))
            elif kind in ("text", "key"):
                if hand.own():
                    return OWN
                if kind == "text":
                    hand.text(str(a["t"]).replace("\r\n", "\n")[:2000])
                elif a["t"] in COMBOS:
                    hand.combo(a["t"])
                else:
                    return "Такої клавіші немає"
            elif kind == "media" and a.get("t") in KEYS:
                hand.media(a["t"])
            elif kind == "power" and a.get("t") in POWER:
                hand.power(a["t"])
                return POWER[a["t"]]
            elif kind == "lock":
                hand.lock()
                return "ПК заблоковано. Відкрити його можна лише за ним самим"
            else:
                return "Незрозуміла команда"
    except (KeyError, TypeError, ValueError, AttributeError):
        return "Незрозуміла команда"
    except Exception:  # noqa: BLE001 - a locked screen or a question of Windows itself
        return "Windows не дала це зробити: екран заблокований або питає дозволу адміністратора"
    return ""
