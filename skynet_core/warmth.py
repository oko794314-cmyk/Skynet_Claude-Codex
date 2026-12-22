"""Warmer screen colours through the display gamma ramp. Fully reversible: 0 restores the normal picture.

The ramp stays until it is set again, so while the screen is warm a small watcher process waits for Skynet to exit (even
if it is killed) and restores the normal colours.
"""

from __future__ import annotations

import subprocess
import sys

_watcher: subprocess.Popen[bytes] | None = None
_percent = 0


def ramp(percent: int) -> list[list[int]]:
    k = max(0, min(100, percent)) / 100
    return [[min(65535, int(i * 257 * scale)) for i in range(256)] for scale in (1.0, 1 - 0.16 * k, 1 - 0.42 * k)]


def _write(percent: int) -> bool:
    import ctypes
    from ctypes import wintypes

    data = ((wintypes.WORD * 256) * 3)()
    for channel, values in enumerate(ramp(percent)):
        data[channel][:] = values
    user, gdi = ctypes.windll.user32, ctypes.windll.gdi32
    user.GetDC.restype = wintypes.HDC
    gdi.SetDeviceGammaRamp.argtypes = [wintypes.HDC, ctypes.c_void_p]
    user.ReleaseDC.argtypes = [wintypes.HWND, wintypes.HDC]
    screen = user.GetDC(None)
    try:
        return bool(gdi.SetDeviceGammaRamp(screen, ctypes.byref(data)))
    finally:
        user.ReleaseDC(None, screen)


def get() -> dict[str, object]:
    return {"percent": _percent, "available": sys.platform == "win32"}


def put(percent: int) -> bool:
    """Set the warmth; False when the display driver refuses (some HDR screens and drivers do)."""
    global _percent, _watcher
    if sys.platform != "win32":
        return False
    percent = max(0, min(100, int(percent)))
    if not _write(percent):
        return False
    _percent = percent
    if percent and (_watcher is None or _watcher.poll() is not None):
        import os

        _watcher = subprocess.Popen([sys.executable, "-m", "skynet_core.warmth", str(os.getpid())],
                                    creationflags=0x08000000, stdin=subprocess.DEVNULL,
                                    stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    elif not percent and _watcher is not None:
        _watcher.kill()
        _watcher = None
    return True


def _watch(pid: int) -> None:
    import ctypes

    kernel = ctypes.windll.kernel32
    kernel.OpenProcess.restype = ctypes.c_void_p
    handle = kernel.OpenProcess(0x00100000, False, pid)  # SYNCHRONIZE
    if handle:
        kernel.WaitForSingleObject(ctypes.c_void_p(handle), 0xFFFFFFFF)
    _write(0)


if __name__ == "__main__":
    _watch(int(sys.argv[1]))
