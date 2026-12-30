"""The Windows side of the quick window: take what is selected, put a result back, watch the clipboard.

Two rules hold everywhere: the person's clipboard comes back as it was, and nothing is pasted unless the window the
selection came from is in front again."""

from __future__ import annotations

import logging
import re
import sys
import threading
import time
from contextlib import contextmanager
from pathlib import Path
from typing import Any, Callable, Iterator

log = logging.getLogger(__name__)
IS_WIN = sys.platform == "win32"

CF_TEXT, CF_DIB, CF_UNICODETEXT, CF_HDROP = 1, 8, 13, 15
NOT_MEMORY = {2, 3, 9, 14, 0x80, 0x82, 0x83, 0x8E}  # bitmaps, metafiles and palettes are handles, not blocks of memory
MAX_KEPT = 64 * 2**20
# what password managers put beside a password so that clipboard histories leave it alone
SECRET_MARKS = ("ExcludeClipboardContentFromMonitorProcessing", "Clipboard Viewer Ignore")
VAULTS = re.compile(r"1password|bitwarden|keepass|lastpass|dashlane|enpass|nordpass|roboform|proton ?pass|keeper", re.I)
TERMINALS = {"windowsterminal", "conhost", "cmd", "powershell", "pwsh", "mintty", "alacritty", "wezterm-gui", "putty"}
MODIFIERS = (0x11, 0x12, 0x10, 0x5B, 0x5C)


class QuickError(Exception):
    """A sentence for the person."""


# One operation on the clipboard at a time; the history does not write down what Skynet itself moves.
_lock = threading.RLock()
_seen = 0


if IS_WIN:
    import ctypes
    from ctypes import wintypes as w

    u32 = ctypes.WinDLL("user32", use_last_error=True)  # own copies: argument types set here touch nobody else
    k32 = ctypes.WinDLL("kernel32", use_last_error=True)
    sh32 = ctypes.WinDLL("shell32")

    def _sig(fn: Any, res: Any, *args: Any) -> None:
        fn.restype, fn.argtypes = res, list(args)

    _sig(u32.GetForegroundWindow, w.HWND)
    _sig(u32.SetForegroundWindow, w.BOOL, w.HWND)
    _sig(u32.IsWindow, w.BOOL, w.HWND)
    _sig(u32.GetWindowThreadProcessId, w.DWORD, w.HWND, ctypes.POINTER(w.DWORD))
    _sig(u32.GetWindowTextW, ctypes.c_int, w.HWND, w.LPWSTR, ctypes.c_int)
    _sig(u32.GetAsyncKeyState, ctypes.c_short, ctypes.c_int)
    _sig(u32.OpenClipboard, w.BOOL, w.HWND)
    _sig(u32.GetClipboardData, w.HANDLE, w.UINT)
    _sig(u32.SetClipboardData, w.HANDLE, w.UINT, w.HANDLE)
    _sig(u32.EnumClipboardFormats, w.UINT, w.UINT)
    _sig(u32.RegisterClipboardFormatW, w.UINT, w.LPCWSTR)
    _sig(u32.IsClipboardFormatAvailable, w.BOOL, w.UINT)
    _sig(u32.GetClipboardSequenceNumber, w.DWORD)
    _sig(k32.GlobalAlloc, w.HGLOBAL, w.UINT, ctypes.c_size_t)
    _sig(k32.GlobalLock, ctypes.c_void_p, w.HGLOBAL)
    _sig(k32.GlobalUnlock, w.BOOL, w.HGLOBAL)
    _sig(k32.GlobalSize, ctypes.c_size_t, w.HGLOBAL)
    _sig(k32.GlobalFree, w.HGLOBAL, w.HGLOBAL)
    _sig(k32.OpenProcess, w.HANDLE, w.DWORD, w.BOOL, w.DWORD)
    _sig(k32.CloseHandle, w.BOOL, w.HANDLE)
    _sig(k32.QueryFullProcessImageNameW, w.BOOL, w.HANDLE, w.DWORD, w.LPWSTR, ctypes.POINTER(w.DWORD))
    _sig(sh32.DragQueryFileW, w.UINT, w.HANDLE, w.UINT, w.LPWSTR, w.UINT)


# ---------------- windows and keys ----------------

def front() -> dict[str, Any]:
    """The window in front: {"hwnd", "title", "app", "path"} (app: the program without .exe, lower case)."""
    if not IS_WIN:
        return {"hwnd": 0, "title": "", "app": "", "path": ""}
    h = u32.GetForegroundWindow() or 0
    title = ctypes.create_unicode_buffer(512)
    u32.GetWindowTextW(h, title, 512)
    pid = w.DWORD()
    u32.GetWindowThreadProcessId(h, ctypes.byref(pid))
    app = where = ""
    proc = k32.OpenProcess(0x1000, False, pid.value)  # PROCESS_QUERY_LIMITED_INFORMATION
    if proc:
        path, n = ctypes.create_unicode_buffer(1024), w.DWORD(1024)
        if k32.QueryFullProcessImageNameW(proc, 0, path, ctypes.byref(n)):
            where = path.value.replace("/", "\\").lower()
            app = where.rsplit("\\", 1)[-1].removesuffix(".exe")
        k32.CloseHandle(proc)
    return {"hwnd": int(h), "title": title.value, "app": app, "path": where}


def is_game(path: str) -> bool:
    """Games lie in the folders of their shops; the shops' own programs do not count."""
    return bool(re.search(r"\\(steamapps\\common|epic games|riot games|xboxgames|gog galaxy\\games|ubisoft game launcher\\games|\.minecraft|roblox)\\", path)
                and not re.search(r"\\(epic games\\launcher|riot games\\riot client)\\|wallpaper", path))


def private(win: dict[str, Any]) -> bool:
    from skynet.tools.windows import is_sensitive

    return is_sensitive(win["title"]) or bool(VAULTS.search(win["app"]))


def _keys(*vks: int) -> None:
    from skynet.tools import windows

    windows._send([windows._key(k) for k in vks] + [windows._key(k, True) for k in reversed(vks)])


def _release() -> None:
    """The person still holds Ctrl+Alt from the hotkey: wait, then let the keys go for them."""
    from skynet.tools import windows

    end = time.monotonic() + 0.6
    while time.monotonic() < end and any(u32.GetAsyncKeyState(k) & 0x8000 for k in MODIFIERS):
        time.sleep(0.01)
    held = [k for k in MODIFIERS if u32.GetAsyncKeyState(k) & 0x8000]
    if held:
        windows._send([windows._key(k, True) for k in held])


def back_to(hwnd: int, wait: float = 1.2) -> bool:
    """True once that window is in front again."""
    from skynet.tools import windows

    if not hwnd or not u32.IsWindow(hwnd):
        return False
    end, pushed = time.monotonic() + wait, False
    while time.monotonic() < end:
        if (u32.GetForegroundWindow() or 0) == hwnd:
            return True
        if not pushed and time.monotonic() > end - wait + 0.25:  # the window closing normally gives the focus back by itself
            windows._send([windows._key(0x87), windows._key(0x87, True)])  # F24 lifts Windows' lock on taking the focus
            u32.SetForegroundWindow(hwnd)
            pushed = True
        time.sleep(0.02)
    return False


# ---------------- clipboard ----------------

@contextmanager
def _open() -> Iterator[None]:
    for _ in range(25):  # another program may hold it for a moment
        if u32.OpenClipboard(None):
            break
        time.sleep(0.02)
    else:
        raise QuickError("Буфер обміну зайнятий іншою програмою, спробуй ще раз")
    try:
        yield
    finally:
        u32.CloseClipboard()


def _bytes(fmt: int) -> bytes | None:
    h = u32.GetClipboardData(fmt)
    size = k32.GlobalSize(h) if h else 0
    if not size or size > MAX_KEPT:
        return None
    ptr = k32.GlobalLock(h)
    if not ptr:
        return None
    try:
        return ctypes.string_at(ptr, size)
    finally:
        k32.GlobalUnlock(h)


def _put(fmt: int, data: bytes) -> None:
    h = k32.GlobalAlloc(0x0002, max(1, len(data)))  # GMEM_MOVEABLE
    ptr = k32.GlobalLock(h) if h else None
    if not ptr:
        raise QuickError("Windows не дала пам'яті для буфера обміну")
    ctypes.memmove(ptr, data, len(data))
    k32.GlobalUnlock(h)
    if not u32.SetClipboardData(fmt, h):  # on success the clipboard owns the memory
        k32.GlobalFree(h)


def _formats() -> list[int]:
    out, f = [], u32.EnumClipboardFormats(0)
    while f:
        out.append(f)
        f = u32.EnumClipboardFormats(f)
    return out


def _text() -> str:
    raw = _bytes(CF_UNICODETEXT)
    return raw.decode("utf-16-le", "replace").split("\0", 1)[0].replace("\r\n", "\n") if raw else ""


def _files() -> list[str]:
    h = u32.GetClipboardData(CF_HDROP) if u32.IsClipboardFormatAvailable(CF_HDROP) else None
    if not h:
        return []
    out = []
    for i in range(min(500, sh32.DragQueryFileW(h, 0xFFFFFFFF, None, 0))):
        n = sh32.DragQueryFileW(h, i, None, 0) + 1
        buf = ctypes.create_unicode_buffer(n)
        sh32.DragQueryFileW(h, i, buf, n)
        out.append(buf.value)
    return out


def _snapshot() -> list[tuple[int, bytes]]:
    kept, total = [], 0
    for f in _formats():
        if f in NOT_MEMORY:
            continue  # a picture also lies there as CF_DIB
        data = _bytes(f)
        if data is not None and total + len(data) <= MAX_KEPT:
            kept.append((f, data))
            total += len(data)
    return kept


def _mine() -> None:
    """Marks what Skynet puts there for a second, so that no clipboard history (Windows' or ours) writes it down."""
    _put(u32.RegisterClipboardFormatW(SECRET_MARKS[0]), b"\0")


def _restore(kept: list[tuple[int, bytes]]) -> None:
    with _open():
        u32.EmptyClipboard()
        for f, data in kept:
            _put(f, data)


def _settled() -> None:
    global _seen
    _seen = u32.GetClipboardSequenceNumber()


def keep_on_top(hwnd: int) -> bool:
    """Pins a window over the others, or lets it go. Returns whether it is pinned now."""
    if not IS_WIN:
        raise QuickError("Закріпити вікно можна лише в Windows")
    if not hwnd or front()["app"] in ("explorer", "skynet"):
        raise QuickError("Спершу відкрий вікно, яке закріпити")
    get, place = u32.GetWindowLongW, u32.SetWindowPos
    get.argtypes = [w.HWND, ctypes.c_int]
    place.argtypes = [w.HWND, w.HWND, ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_uint]
    on = not get(hwnd, -20) & 0x8  # WS_EX_TOPMOST
    if not place(hwnd, w.HWND(-1 if on else -2), 0, 0, 0, 0, 0x13):  # no move, no resize, no focus
        raise QuickError("Це вікно закріпити не дає Windows")
    return on


def grab() -> dict[str, Any]:
    """What is selected in the window in front: {"text", "files"}. The clipboard is as before afterwards."""
    if not IS_WIN:
        return {"text": "", "files": []}
    win = front()
    if private(win):
        raise QuickError("Це особисте вікно (паролі, ключі або гроші), його не чіпаю")
    with _lock:
        with _open():
            kept = _snapshot()
        before = u32.GetClipboardSequenceNumber()
        try:
            _release()
            _keys(0x11, 0x2D) if win["app"] in TERMINALS else _keys(0x11, 0x43)  # Ctrl+C would stop a program in a terminal
            end = time.monotonic() + 0.8
            while u32.GetClipboardSequenceNumber() == before and time.monotonic() < end:
                time.sleep(0.015)
            if u32.GetClipboardSequenceNumber() == before:
                return {"text": "", "files": []}
            time.sleep(0.03)
            with _open():
                return {"text": _text(), "files": _files()}
        finally:
            if u32.GetClipboardSequenceNumber() != before:
                _restore(kept)
            _settled()


def paste(hwnd: int, fill: Callable[[], None]) -> bool:
    """Puts `fill` on the clipboard and pastes into that window. False: the window did not come back, nothing was typed
    and the result stays on the clipboard for the person."""
    if not IS_WIN:
        raise QuickError("Вставляти можна лише в Windows")
    with _lock:
        ready = back_to(hwnd)
        win = front() if ready else {}
        if ready and private(win):
            ready = False
        with _open():
            kept = _snapshot() if ready else []
            u32.EmptyClipboard()
            fill()
            if ready:
                _mine()
        if not ready:
            _settled()
            return False
        _release()
        if (u32.GetForegroundWindow() or 0) != hwnd:
            _settled()
            return False
        _keys(0x10, 0x2D) if win["app"] in TERMINALS else _keys(0x11, 0x56)
        time.sleep(0.45)  # the program reads the clipboard when it gets to the keys
        _restore(kept)
        _settled()
        return True


def put_text(text: str) -> None:
    _put(CF_UNICODETEXT, text.replace("\r\n", "\n").replace("\n", "\r\n").encode("utf-16-le", "replace") + b"\0\0")


def put_image(png: bytes) -> None:
    import io

    from PIL import Image

    out = io.BytesIO()
    Image.open(io.BytesIO(png)).convert("RGB").save(out, "BMP")
    _put(CF_DIB, out.getvalue()[14:])  # a BMP file without its file header is a DIB
    _put(u32.RegisterClipboardFormatW("PNG"), png)


def put_files(paths: list[str]) -> None:
    import struct

    head = struct.pack("<IiiII", 20, 0, 0, 0, 1)  # DROPFILES, names in UTF-16
    _put(CF_HDROP, head + ("\0".join(paths) + "\0\0").encode("utf-16-le"))


def set_clipboard(fill: Callable[[], None]) -> None:
    with _lock:
        with _open():
            u32.EmptyClipboard()
            fill()
        _settled()


# ---------------- what the person copies ----------------

def _secret_now() -> bool:
    if any(u32.IsClipboardFormatAvailable(u32.RegisterClipboardFormatW(m)) for m in SECRET_MARKS):
        return True
    flag = _bytes(u32.RegisterClipboardFormatW("CanIncludeInClipboardHistory"))
    return flag is not None and not any(flag[:4])


def copied() -> dict[str, Any] | None:
    """What was copied since the last look, or None. Never what a password manager put there."""
    global _seen
    if not IS_WIN:
        return None
    now = u32.GetClipboardSequenceNumber()
    if now == _seen:
        return None
    if not _lock.acquire(blocking=False):
        return None  # Skynet itself is moving something right now
    try:
        time.sleep(0.05)  # the program may still be writing its formats
        win = front()
        with _open():
            _seen = u32.GetClipboardSequenceNumber()
            if _secret_now() or private(win):
                return None
            if files := _files():
                return {"kind": "files", "files": files, "app": win["app"]}
            if text := _text():
                return {"kind": "text", "text": text, "app": win["app"]}
            dib = _bytes(CF_DIB)
        return {"kind": "image", "png": dib_png(dib), "app": win["app"]} if dib else None
    except QuickError:
        return None  # busy: the next look will get it
    finally:
        _lock.release()


def start_watching() -> None:
    """What is on the clipboard now was copied before Skynet started: it stays out of the history."""
    if IS_WIN:
        _settled()


def dib_png(dib: bytes) -> bytes:
    import io
    import struct

    from PIL import Image

    size, _, _, _, bits, comp, _, _, _, used = struct.unpack_from("<IiiHHIIiiI", dib)
    table = (used or (1 << bits if bits <= 8 else 0)) * 4 + (12 if comp == 3 and size == 40 else 0)
    head = b"BM" + struct.pack("<IHHI", 14 + len(dib), 0, 0, 14 + size + table)
    out = io.BytesIO()
    Image.open(io.BytesIO(head + dib)).convert("RGB").save(out, "PNG")
    return out.getvalue()


# ---------------- the state of the PC, for scenarios that start by themselves ----------------

def idle_seconds() -> float:
    class Info(ctypes.Structure):
        _fields_ = [("size", w.UINT), ("tick", w.DWORD)]

    i = Info(ctypes.sizeof(Info), 0)
    u32.GetLastInputInfo(ctypes.byref(i))
    return ((k32.GetTickCount() - i.tick) & 0xFFFFFFFF) / 1000


def running() -> set[str]:
    """Programs that are open: names without .exe, lower case. One cheap snapshot, no process is opened."""
    class Entry(ctypes.Structure):
        _fields_ = [("size", w.DWORD), ("usage", w.DWORD), ("pid", w.DWORD), ("heap", ctypes.c_size_t), ("module", w.DWORD),
                    ("threads", w.DWORD), ("parent", w.DWORD), ("pri", w.LONG), ("flags", w.DWORD), ("exe", w.WCHAR * 260)]

    k32.CreateToolhelp32Snapshot.restype = w.HANDLE
    snap = k32.CreateToolhelp32Snapshot(2, 0)
    e, out = Entry(), set()
    e.size = ctypes.sizeof(Entry)
    try:
        more = k32.Process32FirstW(w.HANDLE(snap), ctypes.byref(e))
        while more:
            out.add(e.exe.lower().removesuffix(".exe"))
            more = k32.Process32NextW(w.HANDLE(snap), ctypes.byref(e))
    finally:
        k32.CloseHandle(snap)
    return out


def power() -> tuple[bool | None, int | None]:
    """(is the charger in, battery per cent); None where there is no battery."""
    class Status(ctypes.Structure):
        _fields_ = [("ac", ctypes.c_ubyte), ("flag", ctypes.c_ubyte), ("percent", ctypes.c_ubyte), ("saver", ctypes.c_ubyte),
                    ("left", w.DWORD), ("full", w.DWORD)]

    s = Status()
    if not k32.GetSystemPowerStatus(ctypes.byref(s)) or s.flag & 128 or s.percent > 100:
        return None, None
    return s.ac == 1, s.percent


HEADPHONES = re.compile(r"навушник|наушник|гарнітур|headphone|headset|earphone|earbud|airpod|buds|hands-?free", re.I)
FORM_FACTOR = "{1DA5D803-D492-4EDD-8C23-E0C0FFEE7F0E} 0"


def headphones() -> bool:
    """Is a pair of headphones connected (Bluetooth, USB, or a jack that Windows reports as headphones)?"""
    import comtypes
    from pycaw.pycaw import AudioUtilities

    comtypes.CoInitialize()
    for d in AudioUtilities.GetAllDevices():
        if "Active" not in str(d.state) or not str(d.id).startswith("{0.0.0"):  # {0.0.0…}: devices that play, {0.0.1…}: that record
            continue
        if str((d.properties or {}).get(FORM_FACTOR)) in ("3", "5") or HEADPHONES.search(d.FriendlyName or ""):
            return True
    return False


def wifi() -> str:
    """The name of the network the PC is on, "" when there is none."""
    import comtypes
    import comtypes.client

    comtypes.CoInitialize()
    nets = comtypes.client.CreateObject("{DCB00C01-570F-4A9B-8D69-199FDBA5723B}", dynamic=True).GetNetworks(1)
    return next((str(n.GetName()) for n in nets), "")


def show_file(path: str) -> None:
    import subprocess

    subprocess.Popen(f'explorer /select,"{Path(path)}"')  # noqa: S603 - explorer wants this exact quoting
