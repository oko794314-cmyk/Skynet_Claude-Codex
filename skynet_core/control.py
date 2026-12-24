"""Who is driving the PC right now, and the Stop switch.

Stop does not depend on the model: it is a flag that the tool layer checks before every action that changes
anything, and the agent loop checks between steps. It can be flipped by a global hotkey (Windows),
the indicator window's button, or the HTTP API (POST /stop). A new task from the person clears it.
"""

from __future__ import annotations

import logging
import re
import sys
import threading
from contextlib import contextmanager
from typing import Callable, Iterator

log = logging.getLogger(__name__)

STOPPED_TEXT = ("ЗУПИНЕНО: користувач натиснув «Стоп». Жодних нових дій; коротко скажи, що встигло виконатись, "
                "і чекай нової команди.")

Listener = Callable[[dict], None]


class Control:
    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._stopped = False
        self._depth = 0          # how many PC-controlling actions run right now
        self._task_active = False
        self._touched_pc = False  # this task really drove the PC (window, mouse, keys, browser)
        self.task_serial = 0     # grows with every new request; pauses last until the next one
        self._listeners: list[Listener] = []

    # ---- state ----

    @property
    def stopped(self) -> bool:
        return self._stopped

    @property
    def controlling(self) -> bool:
        """True only once the task really drives the PC (a window, mouse, keys or the browser), until the task ends.
        A question, a search or a note never lights the "agent is controlling the PC" glow and bar."""
        return (self._depth > 0 or (self._task_active and self._touched_pc)) and not self._stopped

    @property
    def busy(self) -> bool:
        """A task is running (whether or not it touches the PC)."""
        return self._task_active or self._depth > 0

    def state(self) -> dict:
        return {"controlling": self.controlling, "stopped": self._stopped}

    def reset(self) -> None:
        """Back to the idle state (used by tests)."""
        with self._lock:
            self._stopped = False
            self._depth = 0
            self._task_active = False
            self._touched_pc = False
            self._listeners.clear()

    def subscribe(self, fn: Listener) -> None:
        self._listeners.append(fn)

    def has_listeners(self) -> bool:
        return bool(self._listeners)

    def unsubscribe(self, fn: Listener) -> None:
        if fn in self._listeners:
            self._listeners.remove(fn)

    def signal(self, event: dict) -> None:
        """A pointer event for the window's overlay (agent cursor, clicks): {"type": "cursor"|"click", "x", "y"}."""
        for fn in list(self._listeners):
            try:
                fn({**self.state(), "signal": event})
            except Exception:  # noqa: BLE001
                log.exception("control listener failed")

    def _emit(self) -> None:
        st = self.state()
        for fn in list(self._listeners):
            try:
                fn(st)
            except Exception:  # noqa: BLE001 - a broken indicator must not break the agent
                log.exception("control listener failed")

    # ---- changes ----

    def stop(self) -> None:
        with self._lock:
            self._stopped = True
        self._emit()

    def begin_task(self) -> None:
        """A new request from the person: clears an old Stop and shows the 'agent is working' state."""
        with self._lock:
            self._stopped = False
            self._task_active = True
            self._touched_pc = False
            self.task_serial += 1
        self._emit()

    def end_task(self) -> None:
        with self._lock:
            self._task_active = False
            self._touched_pc = False
        self._emit()

    @contextmanager
    def acting(self) -> Iterator[None]:
        with self._lock:
            self._depth += 1
            self._touched_pc = True
        self._emit()
        try:
            yield
        finally:
            with self._lock:
                self._depth -= 1
            self._emit()


CONTROL = Control()


# ---------------- global hotkey (Windows) ----------------

MODS = {"alt": 0x1, "ctrl": 0x2, "shift": 0x4, "win": 0x8}
MOD_NOREPEAT = 0x4000
NAMED_KEYS = {"space": 0x20, "enter": 0x0D, "tab": 0x09, "esc": 0x1B, "backspace": 0x08, "delete": 0x2E, "insert": 0x2D,
              "home": 0x24, "end": 0x23, "pageup": 0x21, "pagedown": 0x22, "left": 0x25, "up": 0x26, "right": 0x27,
              "down": 0x28, "pause": 0x13, "scrolllock": 0x91, "printscreen": 0x2C, "multiply": 0x6A, "add": 0x6B, "subtract": 0x6D,
              "decimal": 0x6E, "divide": 0x6F, "`": 0xC0, "-": 0xBD, "=": 0xBB, "[": 0xDB, "]": 0xDD, "\\": 0xDC, ";": 0xBA,
              "'": 0xDE, ",": 0xBC, ".": 0xBE, "/": 0xBF, **{f"num{i}": 0x60 + i for i in range(10)}}
SOLO = {"pause", "scrolllock", "insert"}  # nobody types with these or with F1-F24: they may stand without Ctrl or Alt


def parse_hotkey(spec: str) -> tuple[int, int]:
    """'ctrl+alt+s' -> (modifiers, virtual-key code). Letters, digits, F1-F24 and NAMED_KEYS; F-keys also alone."""
    parts = [p.strip().lower() for p in spec.split("+") if p.strip()]
    if not parts or len(parts) < 2 and parts[0] not in SOLO and not re.fullmatch(r"f\d+", parts[0]):
        raise ValueError("гаряча клавіша має містити модифікатор і клавішу, напр. ctrl+alt+s")
    *mods, key = parts
    mask = 0
    for m in mods:
        if m not in MODS:
            raise ValueError(f"невідомий модифікатор «{m}»")
        mask |= MODS[m]
    if len(key) == 1 and key.isascii() and key.isalnum():
        vk = ord(key.upper())
    elif key in NAMED_KEYS:
        vk = NAMED_KEYS[key]
    elif key.startswith("f") and key[1:].isdigit() and 1 <= int(key[1:]) <= 24:
        vk = 0x70 + int(key[1:]) - 1
    else:
        raise ValueError(f"невідома клавіша «{key}»")
    return mask | MOD_NOREPEAT, vk


def start_hotkey(spec: str, callback: Callable[[], None], hotkey_id: int = 1) -> bool:
    """Registers a system-wide hotkey that calls `callback` on its own thread. Windows only; False if it could not be set."""
    if sys.platform != "win32":
        return False
    try:
        mods, vk = parse_hotkey(spec)
    except ValueError as e:
        log.warning("hotkey off: %s", e)
        return False
    import ctypes
    from ctypes import wintypes

    ok = threading.Event()
    registered: list[bool] = []

    def loop() -> None:
        u = ctypes.windll.user32  # type: ignore[attr-defined]
        registered.append(bool(u.RegisterHotKey(None, hotkey_id, mods, vk)))
        ok.set()
        if not registered[0]:
            return
        msg = wintypes.MSG()
        while u.GetMessageW(ctypes.byref(msg), None, 0, 0) > 0:
            if msg.message == 0x0312:  # WM_HOTKEY
                try:
                    callback()
                except Exception:  # noqa: BLE001
                    log.exception("hotkey callback failed")

    threading.Thread(target=loop, name=f"skynet-hotkey-{hotkey_id}", daemon=True).start()
    ok.wait(2)
    if not registered or not registered[0]:
        log.warning("hotkey %s is taken by another program", spec)
        return False
    return True


def normalize_hotkey(spec: str) -> str:
    """'Ctrl + Alt + 1' -> 'ctrl+alt+1' (modifiers in a fixed order); ValueError if it cannot be a hotkey."""
    parts = [p.strip().lower() for p in str(spec).replace(" ", "").split("+") if p.strip()]
    parse_hotkey("+".join(parts))  # raises with a readable reason
    *mods, key = parts
    order = [m for m in ("ctrl", "alt", "shift", "win") if m in mods]
    return "+".join([*order, key])


def register_hotkey(spec: str, callback: Callable[[], None], hotkey_id: int) -> Callable[[], None] | None:
    """Like start_hotkey, but returns a function that removes the hotkey again (None if it could not be set).
    Used for the hotkeys of scenarios, which the person adds and removes while Skynet runs."""
    if sys.platform != "win32":
        return None
    try:
        mods, vk = parse_hotkey(spec)
    except ValueError as e:
        log.warning("hotkey off: %s", e)
        return None
    import ctypes
    from ctypes import wintypes

    ready = threading.Event()
    state: dict[str, int | bool] = {}

    def loop() -> None:
        u = ctypes.windll.user32  # type: ignore[attr-defined]
        state["tid"] = ctypes.windll.kernel32.GetCurrentThreadId()  # type: ignore[attr-defined]
        state["ok"] = bool(u.RegisterHotKey(None, hotkey_id, mods, vk))
        ready.set()
        if not state["ok"]:
            return
        msg = wintypes.MSG()
        try:
            while u.GetMessageW(ctypes.byref(msg), None, 0, 0) > 0:  # WM_QUIT ends the loop
                if msg.message == 0x0312:
                    try:
                        callback()
                    except Exception:  # noqa: BLE001
                        log.exception("hotkey callback failed")
        finally:
            u.UnregisterHotKey(None, hotkey_id)

    thread = threading.Thread(target=loop, name=f"skynet-hotkey-{hotkey_id}", daemon=True)
    thread.start()
    ready.wait(2)
    if not state.get("ok"):
        log.warning("hotkey %s is taken by another program", spec)
        return None

    def remove() -> None:
        ctypes.windll.user32.PostThreadMessageW(int(state["tid"]), 0x0012, 0, 0)  # type: ignore[attr-defined]
        if thread is not threading.current_thread():
            thread.join(1)  # until then Windows still counts the combination as taken

    return remove


def start_stop_hotkey(spec: str, control: Control = CONTROL) -> bool:
    return start_hotkey(spec, control.stop, 1)
