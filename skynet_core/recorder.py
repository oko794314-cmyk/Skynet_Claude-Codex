"""«Покажи раз»: watch what the person does, so it can be repeated as a scenario.

Only two things are written down: which program came to the front, and key combinations with
Ctrl, Alt or Win. Plain typing is never read, so passwords and messages cannot end up here.
Nothing is recorded unless the person pressed «Почати запис», and it stops by itself.
"""

from __future__ import annotations

import sys
import threading
import time
from pathlib import Path
from typing import Any, Protocol

LIMIT_S = 15 * 60
LIMIT_STEPS = 60
# virtual-key codes: letters, digits, F1..F12 and the keys people use in shortcuts
KEYS: dict[str, int] = {
    **{chr(c).lower(): c for c in range(0x41, 0x5B)},
    **{str(d): 0x30 + d for d in range(10)},
    **{f"f{n}": 0x6F + n for n in range(1, 13)},
    "tab": 0x09, "enter": 0x0D, "space": 0x20, "left": 0x25, "up": 0x26, "right": 0x27, "down": 0x28,
    "delete": 0x2E, "home": 0x24, "end": 0x23, "printscreen": 0x2C,
}
MODS: dict[str, tuple[int, ...]] = {"ctrl": (0x11,), "alt": (0x12,), "shift": (0x10,), "win": (0x5B, 0x5C)}
OWN = ("skynet",)  # our own windows are not part of what is being shown
SHELL = {"explorer": "Провідник", "searchhost": "", "startmenuexperiencehost": "", "shellexperiencehost": "", "lockapp": ""}


class Probe(Protocol):
    def window(self) -> tuple[str, str]: ...  # (program file path, window title)
    def down(self, vk: int) -> bool: ...


class WinProbe:
    def __init__(self) -> None:
        import ctypes
        from ctypes import wintypes

        self.ctypes, self.wintypes = ctypes, wintypes
        self.user = ctypes.WinDLL("user32", use_last_error=True)  # type: ignore[attr-defined]
        self.kernel = ctypes.WinDLL("kernel32", use_last_error=True)  # type: ignore[attr-defined]
        self.user.GetForegroundWindow.restype = wintypes.HWND
        self.kernel.OpenProcess.restype = wintypes.HANDLE

    def window(self) -> tuple[str, str]:
        c, w = self.ctypes, self.wintypes
        hwnd = self.user.GetForegroundWindow()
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

    def down(self, vk: int) -> bool:
        return bool(self.user.GetAsyncKeyState(vk) & 0x8000)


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
        with self._lock:
            self.steps, self.since, self._app, self._held = [], time.time(), "", set()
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
        while not stop.wait(0.03):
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
        name = SHELL.get(stem.lower(), stem)
        own = any(o in f"{stem} {title}".lower() for o in OWN)
        if name and not own and path != self._app:
            self._app = path
            self._add({"kind": "app", "value": name, "path": path, "text": f"Відкрив {name}"})
        down = self.probe.down
        mods = [m for m, codes in MODS.items() if any(down(c) for c in codes)]
        pressed: set[str] = set()
        if any(m in mods for m in ("ctrl", "alt", "win")):
            for key, code in KEYS.items():
                if not down(code):
                    continue
                pressed.add(key)
                altgr = "ctrl" in mods and "alt" in mods and "win" not in mods and len(key) == 1 and key.isalpha()
                if key in self._held or own or altgr or (key == "tab" and "alt" in mods):
                    continue  # Alt+Tab is already seen as the program that came to the front
                combo = "+".join([*mods, key])
                self._add({"kind": "keys", "value": combo, "text": f"Натиснув {combo.title()}"})
        self._held = pressed

    def _add(self, step: dict[str, Any]) -> None:
        with self._lock:
            last = self.steps[-1] if self.steps else None
            if len(self.steps) < LIMIT_STEPS and not (last and last["kind"] == "app" == step["kind"] and last["value"] == step["value"]):
                self.steps.append({**step, "at": time.time()})


def press(combo: str) -> None:
    """Repeat one recorded combination. Only for a scenario the person runs."""
    parts = [p.strip().lower() for p in combo.split("+") if p.strip()]
    mods = [p for p in parts if p in MODS]
    keys = [p for p in parts if p in KEYS]
    if len(keys) != 1 or not mods or len(mods) + len(keys) != len(parts) or mods == ["shift"]:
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
