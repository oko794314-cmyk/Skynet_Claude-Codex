"""«Покажи раз»: watch what the person does, so it can be repeated as a scenario.

Written down: a program the person opens during the recording (not the ones already open), mouse clicks and drags
(where inside that program's window; on the taskbar, the desktop or the Start menu, where on the screen), key combinations with Ctrl, Alt or Win, Enter, Esc and Tab, and when each
happened, so that the pauses can be repeated. Typed letters are never read, so passwords and messages cannot end
up here; windows with keys, passwords or a bank are left out altogether.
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
LONE = ("enter", "esc", "tab")  # keys that mean an action by themselves
# virtual-key codes: letters, digits, F1..F12 and the keys people use in shortcuts
KEYS: dict[str, int] = {
    **{chr(c).lower(): c for c in range(0x41, 0x5B)},
    **{str(d): 0x30 + d for d in range(10)},
    **{f"f{n}": 0x6F + n for n in range(1, 13)},
    "tab": 0x09, "enter": 0x0D, "esc": 0x1B, "space": 0x20, "left": 0x25, "up": 0x26, "right": 0x27, "down": 0x28,
    "delete": 0x2E, "home": 0x24, "end": 0x23, "printscreen": 0x2C,
}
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
        self._held: set[str] = set()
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
            self.steps, self.since, self._app, self._held = [], time.time(), "", set()
            self._open, self._press = already, {}
        self._stop = threading.Event()
        if run:
            self._thread = threading.Thread(target=self._loop, args=(self._stop,), daemon=True)
            self._thread.start()

    def stop(self) -> list[dict[str, Any]]:
        self._stop.set()
        if self._thread and self._thread.is_alive():
            self._thread.join(timeout=1)
        self._thread = None
        with self._lock:
            self.since = 0.0
            return list(self.steps)

    def state(self) -> dict[str, Any]:
        with self._lock:
            return {"supported": self.supported, "active": self.active, "since": self.since, "steps": list(self.steps)}

    def _loop(self, stop: threading.Event) -> None:
        while not stop.wait(0.015):
            if time.time() - self.since > LIMIT_S:
                stop.set()
                return
            try:
                self.tick()
            except OSError:
                pass

    def tick(self) -> None:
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
        self._mouse()
        down = self.probe.down
        mods = [m for m, codes in MODS.items() if any(down(c) for c in codes)]
        chord = any(m in mods for m in ("ctrl", "alt", "win"))
        pressed: set[str] = set()
        for key, code in KEYS.items():
            if not (chord or key in LONE) or not down(code):
                continue
            pressed.add(key)
            altgr = "ctrl" in mods and "alt" in mods and "win" not in mods and len(key) == 1 and key.isalpha()
            if key in self._held or own or altgr or (key == "tab" and "alt" in mods):
                continue  # Alt+Tab is already seen as the program that came to the front
            combo = "+".join([*mods, key])
            self._add({"kind": "keys", "value": combo, "text": f"Натиснув {combo.title()}"})
        self._held = pressed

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
        """A program that was opened from the taskbar or the Start menu is replayed by opening it, not by those clicks
        (the icons move around), so doing both would open it twice."""
        with self._lock:
            while self.steps and time.time() - self.steps[-1]["at"] < LAUNCH_S and self.steps[-1]["kind"] == "click" and json.loads(self.steps[-1]["value"])["app"] == SCREEN:
                self.steps.pop()

    def _add(self, step: dict[str, Any], at: float | None = None) -> None:
        with self._lock:
            last = self.steps[-1] if self.steps else None
            if len(self.steps) < LIMIT_STEPS and not (last and last["kind"] == "app" == step["kind"] and last["value"] == step["value"]):
                self.steps.append({**step, "at": at or time.time()})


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
        end_at = time.time() + 8  # a program that has just been started needs a moment for its window
        while True:
            hwnd = next((h for h, title, pname in windows.windows() if identity(pname, title) == app.lower()), None)
            if hwnd or time.time() > end_at:
                break
            time.sleep(0.3)
        if not hwnd:
            raise RuntimeError(f"Не бачу вікна «{app.removeprefix('store:')}»")
        try:
            windows.focus(hwnd)
        except Exception as e:  # noqa: BLE001 - a private window is refused
            raise RuntimeError(str(e)) from None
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


def press(combo: str) -> None:
    """Repeat one recorded combination. Only for a scenario the person runs."""
    parts = [p.strip().lower() for p in combo.split("+") if p.strip()]
    mods = [p for p in parts if p in MODS]
    keys = [p for p in parts if p in KEYS]
    if len(keys) != 1 or len(mods) + len(keys) != len(parts) or ((not mods or mods == ["shift"]) and keys[0] not in LONE):
        raise ValueError("Незрозуміле поєднання клавіш")
    if sys.platform != "win32":
        raise RuntimeError("Натискати клавіші можна лише на Windows")
    import ctypes

    u = ctypes.windll.user32  # type: ignore[attr-defined]
    codes = [MODS[m][0] for m in mods] + [KEYS[keys[0]]]
    for code in codes:
        u.keybd_event(code, 0, 0, 0)
    for code in reversed(codes):
        u.keybd_event(code, 0, 2, 0)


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
