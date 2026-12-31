"""«Покажи раз»: watch what the person does, so it can be repeated as a scenario.

Written down: a program the person opens during the recording (not the ones already open), mouse clicks and drags
(where inside that program's window; on the taskbar, the desktop or the Start menu, where on the screen), key combinations with Ctrl, Alt or Win, Enter, Esc and Tab, and when each
happened, so that the pauses can be repeated. Typed text is written down too, but only once Windows has said, both
before and after a letter, that the cursor is not in a password field; otherwise the letters are thrown away and the
step says that a password was there. Windows with keys, passwords or a bank are left out altogether.
Nothing is recorded unless the person pressed «Почати запис», and it stops by itself.
"""

from __future__ import annotations

import json
import sys
import threading
import time
from pathlib import Path
from typing import Any, Protocol

LIMIT_S = 15 * 60
LIMIT_STEPS = 200
DRAG_PX = 8
DOUBLE_S = 0.45
BUTTONS = {"left": 0x01, "right": 0x02, "middle": 0x04}
CHECK_S = 0.1  # how often Windows is asked whether the cursor is in a password field
HOLD_S = 0.6  # a key held this long was held on purpose (walking in a game), not typed
HOLD_MAX_S = 60.0
# virtual-key codes: letters, digits, F1..F12 and the keys people use in shortcuts
KEYS: dict[str, int] = {
    **{chr(c).lower(): c for c in range(0x41, 0x5B)},
    **{str(d): 0x30 + d for d in range(10)},
    **{f"f{n}": 0x6F + n for n in range(1, 13)},
    "tab": 0x09, "enter": 0x0D, "esc": 0x1B, "space": 0x20, "left": 0x25, "up": 0x26, "right": 0x27, "down": 0x28,
    "delete": 0x2E, "home": 0x24, "end": 0x23, "printscreen": 0x2C, "backspace": 0x08, "insert": 0x2D, "pageup": 0x21, "pagedown": 0x22,
}
LONE = ("enter", "esc", "tab", "backspace", "delete", "insert", "home", "end", "pageup", "pagedown", "left", "up", "right", "down",
        *(f"f{n}" for n in range(1, 13)))  # keys that mean an action by themselves
SAID = {"enter": "Enter", "esc": "Esc", "space": "пробіл", "left": "стрілку вліво", "right": "стрілку вправо", "up": "стрілку вгору", "down": "стрілку вниз"}
# keys that write something: letters, digits, space, punctuation and the number pad
TEXT_VK = (0x20, *range(0x30, 0x3A), *range(0x41, 0x5B), *range(0x60, 0x6A), 0x6A, 0x6B, 0x6D, 0x6E, 0x6F, *range(0xBA, 0xC1), *range(0xDB, 0xE0), 0xE2)
NAMES = {code: name for name, code in KEYS.items()}
EXTENDED = {0x21, 0x22, 0x23, 0x24, 0x25, 0x26, 0x27, 0x28, 0x2C, 0x2D, 0x2E, 0x5B, 0x5C}
MODS: dict[str, tuple[int, ...]] = {"ctrl": (0x11,), "alt": (0x12,), "shift": (0x10,), "win": (0x5B, 0x5C)}
OWN = ("skynet",)  # our own windows are not part of what is being shown
SHELL = {"explorer": "Провідник", "searchhost": "", "startmenuexperiencehost": "", "shellexperiencehost": "", "lockapp": ""}


SCREEN = "screen"  # a click that belongs to no program's window: the taskbar, the desktop, the Start menu
SURFACES = ("Shell_TrayWnd", "Shell_SecondaryTrayWnd", "Progman", "WorkerW", "Windows.UI.Core.CoreWindow")
LAUNCH_S = 6.0  # clicks on those surfaces this shortly before a program appears are how it was opened
FRAME = "applicationframehost"  # every Microsoft Store program's window belongs to this one process


def identity(program: str, title: str) -> str:
    """What tells one program from another: its file name, or for a Store program the title of its window."""
    stem = program.lower().removesuffix(".exe")
    return f"store:{title.strip().lower()}" if stem == FRAME else stem


class Probe(Protocol):
    def window(self) -> tuple[str, str]: ...  # (program file path, window title)
    def down(self, vk: int) -> bool: ...
    def opened(self) -> set[str]: ...  # programs that already have a window
    def cursor(self) -> tuple[int, int]: ...  # where the mouse is on the screen
    def under(self) -> tuple[str, str, int, int]: ...  # the program under the mouse, its title, and its window's left and top
    def char(self, vk: int, shift: bool, altgr: bool) -> str: ...  # what this key writes in the layout of the front window
    def secret(self) -> bool | None: ...  # is the cursor in a password field; None when Windows did not answer


def _sharp() -> None:
    """Real pixels on every monitor, so that what was recorded and where the mouse goes are the same thing at 125 %."""
    import ctypes

    try:
        ctypes.windll.shcore.SetProcessDpiAwareness(2)  # type: ignore[attr-defined]
    except Exception:  # noqa: BLE001 - already set
        pass


class WinProbe:
    def __init__(self) -> None:
        import ctypes
        from ctypes import wintypes

        _sharp()
        self.ctypes, self.wintypes = ctypes, wintypes
        self.user = ctypes.WinDLL("user32", use_last_error=True)  # type: ignore[attr-defined]
        self.kernel = ctypes.WinDLL("kernel32", use_last_error=True)  # type: ignore[attr-defined]
        self.user.GetForegroundWindow.restype = wintypes.HWND
        self.kernel.OpenProcess.restype = wintypes.HANDLE
        self.user.GetKeyboardLayout.restype = wintypes.HKL
        self.user.GetKeyboardLayout.argtypes = [wintypes.DWORD]
        self.user.MapVirtualKeyExW.argtypes = [wintypes.UINT, wintypes.UINT, wintypes.HKL]
        self.user.ToUnicodeEx.argtypes = [wintypes.UINT, wintypes.UINT, ctypes.POINTER(ctypes.c_ubyte), wintypes.LPWSTR, ctypes.c_int, wintypes.UINT, wintypes.HKL]

    def window(self) -> tuple[str, str]:
        return self._about(self.user.GetForegroundWindow())

    def _about(self, hwnd: Any) -> tuple[str, str]:
        c, w = self.ctypes, self.wintypes
        if not hwnd:
            return "", ""
        title = c.create_unicode_buffer(200)
        self.user.GetWindowTextW(w.HWND(hwnd), title, 200)
        pid = w.DWORD()
        self.user.GetWindowThreadProcessId(w.HWND(hwnd), c.byref(pid))
        handle = self.kernel.OpenProcess(0x1000, False, pid.value)  # query limited information only
        if not handle:
            return "", title.value
        try:
            path, size = c.create_unicode_buffer(520), w.DWORD(520)
            ok = self.kernel.QueryFullProcessImageNameW(w.HANDLE(handle), 0, path, c.byref(size))
            return (path.value if ok else ""), title.value
        finally:
            self.kernel.CloseHandle(w.HANDLE(handle))

    def cursor(self) -> tuple[int, int]:
        point = self.wintypes.POINT()
        self.user.GetCursorPos(self.ctypes.byref(point))
        return point.x, point.y

    def under(self) -> tuple[str, str, int, int]:
        from skynet.tools.windows import window_rect

        hwnd = window_at(*self.cursor())
        if not hwnd:
            return "", "", 0, 0
        kind = self.ctypes.create_unicode_buffer(64)
        self.user.GetClassNameW(self.wintypes.HWND(hwnd), kind, 64)
        if kind.value in SURFACES:
            return SCREEN, "на екрані", 0, 0
        path, title = self._about(hwnd)
        stem = Path(path.replace("\\", "/")).stem if path else ""
        if not stem or "skynet" in f"{stem} {title}".lower() or _private(title):
            return "", "", 0, 0
        left, top, _, _ = window_rect(hwnd)
        name = title.strip() if stem.lower() == FRAME else stem
        return identity(stem, title) if stem.lower() == FRAME else stem, name, left, top

    def char(self, vk: int, shift: bool, altgr: bool) -> str:
        c, w, u = self.ctypes, self.wintypes, self.user
        thread = u.GetWindowThreadProcessId(w.HWND(u.GetForegroundWindow()), None)
        layout = w.HKL(u.GetKeyboardLayout(thread))
        state = (c.c_ubyte * 256)()
        state[vk] = 0x80
        for on, codes in ((shift, (0x10,)), (altgr, (0x11, 0x12))):
            for code in codes if on else ():
                state[code] = 0x80
        state[0x14] = u.GetKeyState(0x14) & 1  # Caps Lock
        out = c.create_unicode_buffer(8)
        # flag 4: do not touch the keyboard's own state, or an accent the person is typing would be lost
        n = u.ToUnicodeEx(vk, u.MapVirtualKeyExW(vk, 0, layout), state, out, 8, 4, layout)
        text = out.value[:n] if n > 0 else ""
        return text if text.isprintable() else ""

    def secret(self) -> bool | None:
        try:
            import uiautomation as auto  # type: ignore[import-not-found]

            with auto.UIAutomationInitializerInThread():
                field = auto.GetFocusedControl()
                return bool(field.IsPassword) if field else None
        except Exception:  # noqa: BLE001 - a window that is just closing; asked again in a moment
            return None

    def opened(self) -> set[str]:
        from skynet.tools.windows import windows

        return {identity(pname, title) for _, title, pname in windows() if pname}

    def down(self, vk: int) -> bool:
        state = self.user.GetAsyncKeyState(vk)
        # a mouse button also counts when it was pressed and let go between two looks (a tap on a touchpad)
        return bool(state & (0x8001 if vk in BUTTONS.values() else 0x8000))


class Recorder:
    def __init__(self, probe: Probe | None = None) -> None:
        self.probe = probe
        self.steps: list[dict[str, Any]] = []
        self.since = 0.0
        self._stop = threading.Event()
        self._thread: threading.Thread | None = None
        self._lock = threading.Lock()
        self._app = ""
        self._front: tuple[str, str, bool] = ("", "", True)  # the program in front, its name, and «not to be recorded»
        self._shell = False
        self._held: dict[int, tuple[float, dict[str, Any] | None, list[Any] | None]] = {}
        self._win: float | None = None
        self._secret: bool | None = None
        self._open: set[str] = set()
        self._press: dict[str, tuple[int, int, int, int, str, str, float] | None] = {}

    @property
    def supported(self) -> bool:
        return self.probe is not None or sys.platform == "win32"

    @property
    def active(self) -> bool:
        return bool(self.since) and not self._stop.is_set()

    def start(self, run: bool = True) -> None:
        if not self.supported:
            raise RuntimeError("Запис дій працює лише на Windows")
        self.stop()
        if self.probe is None:
            self.probe = WinProbe()
        try:
            already = self.probe.opened()
        except OSError:
            already = set()
        with self._lock:
            self.steps, self.since, self._app, self._held = [], time.time(), "", {}
            self._open, self._press = already, {}
            self._front, self._shell, self._win, self._secret = ("", "", True), False, None, None
        self._stop = threading.Event()
        if run:
            self._thread = threading.Thread(target=self._loop, args=(self._stop,), daemon=True)
            self._thread.start()
            threading.Thread(target=self._guard, args=(self._stop,), daemon=True).start()

    def stop(self) -> list[dict[str, Any]]:
        self._stop.set()
        if self._thread and self._thread.is_alive():
            self._thread.join(timeout=1)
        self._thread = None
        if self.probe is not None and any(c[2] is None for x in self.steps for c in x.get("_chars", ())):
            for _ in range(3):  # the last letters have not been checked yet
                if self.check() is not None:
                    break
        with self._lock:
            self.since = 0.0
            for x in self.steps:
                if any(c[2] is None for c in x.get("_chars", ())):
                    _hide(x)  # Windows never answered: better no text than a password
            return self._shown()

    def state(self) -> dict[str, Any]:
        with self._lock:
            return {"supported": self.supported, "active": self.active, "since": self.since, "steps": self._shown()}

    def _shown(self) -> list[dict[str, Any]]:
        """The steps as the window gets them: only the letters known not to be a password."""
        out = []
        for x in self.steps:
            step = {k: v for k, v in x.items() if not k.startswith("_")}
            if x["kind"] == "type":
                text = "".join(c[0] for c in x["_chars"] if c[2])
                if not text:
                    continue
                step["value"], step["text"] = text, f"Надрукував «{text if len(text) <= 60 else text[:59] + '…'}»"
            out.append(step)
        return out

    def _guard(self, stop: threading.Event) -> None:
        """Asks Windows about password fields. Its own thread: a busy program may answer slowly, and no key may be missed."""
        while not stop.is_set():
            self.check()
            stop.wait(CHECK_S)

    def check(self) -> bool | None:
        """A letter is kept when the answers before and after it were both «not a password»."""
        assert self.probe is not None
        asked = time.time()
        secret = self.probe.secret()
        if secret is None:
            return None
        with self._lock:
            self._secret = secret
            for x in self.steps:
                late = [c for c in x.get("_chars", ()) if c[2] is None and c[1] <= asked]
                if late and (secret or any(c[3] is not False for c in late)):
                    _hide(x)
                for c in late:
                    c[2] = True
        return secret

    def _loop(self, stop: threading.Event) -> None:
        turn = 0
        while not stop.is_set():
            time.sleep(0.005)  # quick typing: a key is down for some 50 ms, and two of them only a little apart
            if time.time() - self.since > LIMIT_S:
                stop.set()
                return
            try:
                if turn % 3 == 0:
                    self._look()
                    self._mouse()
                self._keys()
            except OSError:
                pass
            turn += 1

    def tick(self) -> None:
        self._look()
        self._mouse()
        self._keys()

    def _look(self) -> None:
        """Which program is in front now."""
        assert self.probe is not None
        path, title = self.probe.window()
        stem = Path(path.replace("\\", "/")).stem if path else ""
        program = identity(stem, title) if stem else ""
        name = title.strip() if stem.lower() == FRAME else SHELL.get(stem.lower(), stem)
        own = any(o in f"{stem} {title}".lower() for o in OWN) or _private(title)
        if name and not own and program != self._app:
            self._app = program
            if program not in self._open and stem.lower() not in SHELL:  # opened now, not just switched to
                self._open.add(program)
                self._forget_launch()
                self._add({"kind": "app", "value": name, "path": path, "text": f"Відкрив {name}"})
        self._shell = stem.lower() in SHELL and not name  # the Start menu and its search
        self._front = ("" if self._shell else program, name, own or not stem)

    def _keys(self) -> None:
        assert self.probe is not None
        down, now = self.probe.down, time.time()
        mods = [m for m, codes in MODS.items() if any(down(c) for c in codes)]
        altgr = "ctrl" in mods and "alt" in mods and "win" not in mods
        chord = any(m in mods for m in ("ctrl", "alt", "win"))
        app, _, own = self._front
        for code in [c for c in self._held if not down(c)]:
            self._let_go(code, now)
        if "win" in mods and self._win is None:
            self._win = now
        for code in {*KEYS.values(), *TEXT_VK}:
            if not down(code):
                continue
            if code in self._held:
                at, step, char = self._held[code]
                if code == KEYS["backspace"] and step is None and not own and now - at > 0.5:
                    self._held[code] = (at + 0.033, None, char)  # held down it goes on erasing
                    self._erase()
                continue
            self._held[code] = (now, None, None)
            if self._win is not None:
                self._win = -1.0  # Win was part of a combination
            if own:
                continue
            char = self.probe.char(code, "shift" in mods, altgr) if code in TEXT_VK and (not chord or altgr) else ""
            if char:
                self._held[code] = (now, None, self._letter(char, app, now))
                continue
            key = NAMES.get(code, "")
            if not key or altgr and len(key) == 1 and key.isalpha() or not (chord or key in LONE) or key == "tab" and "alt" in mods:
                continue  # Alt+Tab is already seen as the program that came to the front
            if key == "backspace" and not mods and self._erase():
                continue
            self._held[code] = (now, self._key_step("+".join([*mods, key]), app, now), None)
        if "win" not in mods and self._win is not None:
            if self._win > 0 and not own and now - self._win < 1:  # pressed alone: the Start menu
                self._key_step("win", "", now)
            self._win = None

    def _letter(self, char: str, app: str, now: float) -> list[Any]:
        """Adds to the text being typed. A letter: what, when, is it safe to keep (None: not known yet), what was known before it."""
        letter = [char, now, None, self._secret]
        with self._lock:
            last = self.steps[-1] if self.steps else None
            if last and last["kind"] == "type" and last["app"] == app or last and last["kind"] == "secret" and last["app"] == app:
                last["end"] = now
                if last["kind"] == "type":
                    last["_chars"].append(letter)
                return letter
        self._add({"kind": "type", "value": "", "text": "", "app": app, "end": now, "_chars": [letter], "_shell": self._shell}, now)
        return letter

    def _erase(self) -> bool:
        """Backspace right after typing takes the last letter back, so only the final text is kept."""
        with self._lock:
            last = self.steps[-1] if self.steps else None
            if last and last["kind"] == "secret":
                return True
            if not last or last["kind"] != "type":
                return False
            last["_chars"].pop()
            last["end"] = time.time()
            if not last["_chars"]:
                self.steps.pop()
            return True

    def _key_step(self, combo: str, app: str, now: float) -> dict[str, Any] | None:
        with self._lock:
            last = self.steps[-1] if self.steps else None
            if last and last["kind"] == "keys" and last["value"] == combo and last["app"] == app and not last.get("hold") and now - last["end"] < 1.5:
                last["times"] = last.get("times", 1) + 1  # the same arrow five times is one step
                last["end"], last["text"] = now, f"Натиснув {_name(combo)} ×{last['times']}"
                return None
        step = {"kind": "keys", "value": combo, "text": f"Натиснув {_name(combo)}", "app": app, "end": now, "_shell": self._shell or combo in ("win", "win+s", "win+q")}
        self._add(step, now)
        with self._lock:
            return self.steps[-1] if self.steps and self.steps[-1].get("value") == combo else None

    def _let_go(self, code: int, now: float) -> None:
        """A key that was held: a letter becomes «hold W for 2 s», because nobody writes wwwwww."""
        at, step, char = self._held.pop(code)
        held = round(min(now - at, HOLD_MAX_S), 1)
        key = NAMES.get(code, "")
        if held < HOLD_S or not key:
            return
        with self._lock:
            if step is not None and "+" not in step["value"] and step.get("times", 1) == 1:
                step["hold"], step["end"], step["text"] = held, now, f"Тримав {_name(key)} {held:g} с"
                return
            if char is None or not char[2]:
                return  # in a password field, or not known yet
            home = next((x for x in self.steps if any(c is char for c in x.get("_chars", ()))), None)
            if home is None:
                return
            i = next(i for i, c in enumerate(home["_chars"]) if c is char)
            before, after = home["_chars"][:i], home["_chars"][i + 1:]
            new = [{**home, "_chars": before, "end": before[-1][1]}] if before else []
            new.append({"kind": "keys", "value": key, "text": f"Тримав {_name(key)} {held:g} с", "app": home["app"], "hold": held, "at": at, "end": now})
            if after:
                new.append({**home, "_chars": after, "at": after[0][1]})
            where = next(i for i, x in enumerate(self.steps) if x is home)
            self.steps[where:where + 1] = new

    def _mouse(self) -> None:
        """A button is written down when it is let go: a click, a double click or a drag."""
        assert self.probe is not None
        for button, code in BUTTONS.items():
            held = self.probe.down(code)
            start = self._press.get(button)
            if held and start is None:
                # the window under the mouse, not the front one: the press itself is what brings it to the front
                where, name, left, top = self.probe.under()
                sx, sy = self.probe.cursor()
                self._press[button] = (sx, sy, sx - left, sy - top, where, name, time.time())
            elif not held and start is not None:
                self._press[button] = None
                sx, sy, x, y, where, name, at = start
                if not where:
                    continue
                now_x, now_y = self.probe.cursor()
                x2, y2 = x + now_x - sx, y + now_y - sy
                spot: dict[str, Any] = {"app": where, "x": x, "y": y, "button": button}
                place = name if where == SCREEN else f"у {name}"
                if abs(x2 - x) > DRAG_PX or abs(y2 - y) > DRAG_PX:
                    self._add({"kind": "drag", "value": json.dumps({**spot, "x2": x2, "y2": y2}), "text": f"Перетягнув {place}"}, at)
                    continue
                with self._lock:
                    last = self.steps[-1] if self.steps else None
                    if last and last["kind"] == "click" and at - last["at"] < DOUBLE_S:
                        was = json.loads(last["value"])
                        if was["app"] == where and was["button"] == button and abs(was["x"] - x) <= DRAG_PX and abs(was["y"] - y) <= DRAG_PX:
                            last["value"] = json.dumps({**was, "double": True})
                            last["text"] = f"Двічі клацнув {place}"
                            continue
                self._add({"kind": "click", "value": json.dumps(spot), "text": f"Клацнув{' правою' if button == 'right' else ''} {place}"}, at)

    def _forget_launch(self) -> None:
        """A program that was opened from the taskbar, the Start menu, its search or Win+R is replayed by opening it, not
        by those clicks and letters (the icons move around), so doing both would open it twice."""
        with self._lock:
            if not self.steps or time.time() - self.steps[-1].get("end", self.steps[-1]["at"]) > LAUNCH_S:
                return
            tail = [(x["kind"], x["value"]) for x in self.steps[-3:]]
            if len(tail) == 3 and tail[0] == ("keys", "win+r") and tail[1][0] == "type" and tail[2] == ("keys", "enter"):
                del self.steps[-3:]
                return
            while self.steps:
                x = self.steps[-1]
                taskbar = x["kind"] == "click" and json.loads(x["value"])["app"] == SCREEN and time.time() - x["at"] < LAUNCH_S
                if not taskbar and not x.get("_shell"):
                    return
                self.steps.pop()

    def _add(self, step: dict[str, Any], at: float | None = None) -> None:
        with self._lock:
            last = self.steps[-1] if self.steps else None
            if len(self.steps) < LIMIT_STEPS and not (last and last["kind"] == "app" == step["kind"] and last["value"] == step["value"]):
                self.steps.append({**step, "at": at or time.time()})


def _name(combo: str) -> str:
    return SAID.get(combo) or combo.title()


def _hide(step: dict[str, Any]) -> None:
    """The letters are gone from memory; what is left is that the person has to type it."""
    step.pop("_chars", None)
    step.update(kind="secret", value="", text="Тут був пароль. Я його не записав, введеш сам")


def _private(title: str) -> bool:
    try:
        from skynet.tools.windows import is_sensitive
    except Exception:  # noqa: BLE001
        return False
    return is_sensitive(title)


def replay(step: dict[str, Any]) -> None:
    """Repeat one recorded click or drag inside the same program's window. Only for a scenario the person runs."""
    spot = [int(step[k]) for k in ("x", "y")]
    end = [int(step[k]) for k in ("x2", "y2")] if "x2" in step else None
    button, app = str(step.get("button", "left")), str(step.get("app", ""))
    if button not in BUTTONS or not app:
        raise ValueError("Незрозумілий крок")
    if sys.platform != "win32":
        raise RuntimeError("Клацати мишкою можна лише на Windows")
    import ctypes
    from ctypes import wintypes

    from skynet.tools import windows

    _sharp()
    u = ctypes.windll.user32  # type: ignore[attr-defined]
    points = [spot, *([end] if end else [])]
    if app == SCREEN:
        left, top = 0, 0
    else:
        hwnd = _to_front(app)
        left, top, right, bottom = windows.window_rect(hwnd)
        if not all(0 <= x <= right - left and 0 <= y <= bottom - top for x, y in points):
            raise RuntimeError(f"Вікно «{app}» стало меншим, це місце вже поза ним")
    press_flag, release_flag = {"left": (0x02, 0x04), "right": (0x08, 0x10), "middle": (0x20, 0x40)}[button]
    _glide(u, left + spot[0], top + spot[1])
    if app == SCREEN:
        title = ctypes.create_unicode_buffer(200)
        u.GetWindowTextW(wintypes.HWND(window_at(left + spot[0], top + spot[1])), title, 200)
        if _private(title.value):
            raise RuntimeError("Там зараз особисте вікно, не клацаю")
    u.mouse_event(press_flag, 0, 0, 0, 0)
    if end:
        _glide(u, left + end[0], top + end[1])
    u.mouse_event(release_flag, 0, 0, 0, 0)
    if step.get("double"):
        time.sleep(0.08)
        u.mouse_event(press_flag, 0, 0, 0, 0)
        u.mouse_event(release_flag, 0, 0, 0, 0)


def window_at(x: int, y: int) -> int:
    """The top-level window at a point of the screen (Windows)."""
    import ctypes
    from ctypes import wintypes

    u = ctypes.WinDLL("user32")  # type: ignore[attr-defined]
    u.WindowFromPoint.argtypes, u.WindowFromPoint.restype = [wintypes.POINT], wintypes.HWND
    u.GetAncestor.argtypes, u.GetAncestor.restype = [wintypes.HWND, wintypes.UINT], wintypes.HWND
    hwnd = u.WindowFromPoint(wintypes.POINT(x, y))
    return int((u.GetAncestor(hwnd, 2) if hwnd else 0) or 0)


def _glide(u: Any, x: int, y: int, seconds: float = 0.35) -> None:
    """Moves the mouse there the way a hand does, so the person sees what is being done."""
    from ctypes import byref, wintypes

    start = wintypes.POINT()
    u.GetCursorPos(byref(start))
    for i in range(1, 25):
        k = i / 24
        k = k * k * (3 - 2 * k)  # gentle start and stop
        u.SetCursorPos(round(start.x + (x - start.x) * k), round(start.y + (y - start.y) * k))
        time.sleep(seconds / 24)
    time.sleep(0.05)


def _to_front(app: str) -> int:
    """Finds the program's window and brings it to the front."""
    from skynet.tools import windows

    end_at = time.time() + 8  # a program that has just been started needs a moment for its window
    while True:
        hwnd = next((h for h, title, pname in windows.windows() if identity(pname, title) == app.lower()), None)
        if hwnd or time.time() > end_at:
            break
        time.sleep(0.3)
    if not hwnd:  # a name the person wrote themselves: «Блокнот»
        found = windows.wait_window(app.removeprefix("store:"), 1)
        hwnd = found[0] if found else None
    if not hwnd:
        raise RuntimeError(f"Не бачу вікна «{app.removeprefix('store:')}»")
    try:
        windows.focus(hwnd)
    except Exception as e:  # noqa: BLE001 - a private window is refused
        raise RuntimeError(str(e)) from None
    return hwnd


def _ready(app: str) -> None:
    """Keys go to whatever is in front, so the right program has to be there: Delete in another window does harm."""
    app = app.strip().lower().removesuffix(".exe")
    if not app:
        return
    probe = WinProbe()

    def there() -> bool:
        path, title = probe.window()
        return bool(path) and app in (identity(Path(path.replace("\\", "/")).name, title), title.strip().lower())

    for _ in range(6):  # a dialog or a new window may still be opening
        if there():
            return
        time.sleep(0.25)
    if app == "explorer":  # which of its windows, nobody knows
        raise RuntimeError("Потрібне вікно Провідника не спереду, клавіші не натискаю")
    hwnd = _to_front(app)
    time.sleep(0.3)
    if probe.user.GetForegroundWindow() != hwnd:
        raise RuntimeError(f"Не вдалося перейти у «{app.removeprefix('store:')}», клавіші не натискаю")


def press(combo: str, app: str = "", hold: float = 0, times: int = 1) -> None:
    """Repeat one recorded key or combination. Only for a scenario the person runs."""
    parts = [p.strip().lower() for p in combo.split("+") if p.strip()]
    mods = [p for p in parts if p in MODS]
    keys = [p for p in parts if p in KEYS]
    if len(mods) + len(keys) != len(parts) or not (len(keys) == 1 or parts == ["win"]):
        raise ValueError("Незрозуміле поєднання клавіш")
    if sys.platform != "win32":
        raise RuntimeError("Натискати клавіші можна лише на Windows")
    import ctypes

    u = ctypes.windll.user32  # type: ignore[attr-defined]
    _ready(app)
    codes = [MODS[m][0] for m in mods] + [KEYS[k] for k in keys]

    def key(code: int, up: bool = False) -> None:  # with the scan code: games look at it, not at the key's number
        u.keybd_event(code, u.MapVirtualKeyW(code, 0), (1 if code in EXTENDED else 0) | (2 if up else 0), 0)

    for _ in range(max(1, min(int(times), 200))):
        try:
            for code in codes:
                key(code)
            end, wait = time.time() + min(max(hold, 0), HOLD_MAX_S), 0.5
            while time.time() < end:  # a held key repeats itself, as on a real keyboard
                time.sleep(min(wait, max(0.0, end - time.time())))
                wait = 0.033
                if time.time() < end:
                    key(codes[-1])
        finally:
            for code in reversed(codes):
                key(code, True)
        time.sleep(0.04)


def write(text: str, app: str = "") -> None:
    """Repeat recorded typing where the cursor is. Only for a scenario the person runs."""
    if not text:
        return
    if sys.platform != "win32":
        raise RuntimeError("Друкувати можна лише на Windows")
    from skynet.tools import windows as w
    from skynet.tools.screen import focused_is_password

    _ready(app)
    if w.is_sensitive(w.fg_title()) or focused_is_password():
        raise RuntimeError("Тут пароль або ключі, сюди не друкую")
    old = w._clip_get()
    if old is None or not w._clip_set(text.replace("\r\n", "\n").replace("\n", "\r\n")):  # a copied picture must not be lost
        data = text.encode("utf-16-le")
        for i in range(0, len(data), 2):
            unit = int.from_bytes(data[i:i + 2], "little")
            w._send([w._uni(unit), w._uni(unit, True)])
            time.sleep(0.02)
        return
    try:
        w._combo(w.VKEYS["ctrl"], ord("V"))
        time.sleep(0.35)  # the program reads the clipboard a moment after Ctrl+V
    finally:
        w._clip_set(old)


ICON_SCRIPT = r"""
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$p = $env:SKYNET_ICON_SOURCE
if ($p -like '*.lnk') { $t = (New-Object -ComObject WScript.Shell).CreateShortcut($p).TargetPath; if ($t -and (Test-Path -LiteralPath $t)) { $p = $t } }
$b = [System.Drawing.Icon]::ExtractAssociatedIcon($p).ToBitmap()
$m = New-Object System.IO.MemoryStream
$b.Save($m, [System.Drawing.Imaging.ImageFormat]::Png)
[Convert]::ToBase64String($m.ToArray())
"""


def icon_png(target: str) -> bytes:
    """The program's own icon (Windows). Empty when there is none. The path goes through the environment, never the script."""
    if sys.platform != "win32" or not Path(target).is_file():
        return b""
    import base64
    import os
    import subprocess

    try:
        r = subprocess.run(["powershell.exe", "-NoProfile", "-NonInteractive", "-Command", ICON_SCRIPT], capture_output=True, text=True,
                           timeout=10, env={**os.environ, "SKYNET_ICON_SOURCE": target}, creationflags=0x08000000)
        return base64.b64decode(r.stdout.strip()) if r.returncode == 0 else b""
    except (OSError, ValueError, subprocess.TimeoutExpired):
        return b""
