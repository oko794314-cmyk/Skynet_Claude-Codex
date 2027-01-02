"""The person's folders the way Windows knows them (they may live in OneDrive), and downloads that are going on."""

from __future__ import annotations

import os
import sys
import time
from pathlib import Path
from typing import Any

from ..access import ACCESS

IS_WIN = sys.platform == "win32"
PARTS = {".crdownload", ".part", ".opdownload", ".download", ".partial"}
FRESH_S = 90.0  # an unfinished file nobody writes to is an old broken download
KNOWN = {"Pictures": 0x27, "Videos": 0x0E}
DOWNLOADS = "{374DE290-123F-4565-9164-39C4925E467B}"


def folder(kind: str) -> Path:
    if IS_WIN:
        try:
            if kind == "Downloads":
                import winreg

                with winreg.OpenKey(winreg.HKEY_CURRENT_USER, r"Software\Microsoft\Windows\CurrentVersion\Explorer\User Shell Folders") as k:
                    return Path(os.path.expandvars(str(winreg.QueryValueEx(k, DOWNLOADS)[0])))
            import ctypes

            buf = ctypes.create_unicode_buffer(260)
            if ctypes.windll.shell32.SHGetFolderPathW(None, KNOWN[kind], None, 0, buf) == 0 and buf.value:
                return Path(buf.value)
        except OSError:
            pass
    return Path.home() / kind


def new_file(kind: str, name: str, ext: str) -> Path:
    """A free name like «Знімок 2026-12-30 14-03-11.png» in the Skynet folder of the pictures or the videos."""
    d = folder(kind) / "Skynet"
    d.mkdir(parents=True, exist_ok=True)
    base = f"{name} {time.strftime('%Y-%m-%d %H-%M-%S')}"
    p, n = d / f"{base}{ext}", 2
    while p.exists():
        p, n = d / f"{base} ({n}){ext}", n + 1
    return p


def _from_web(p: Path) -> bool:
    """Windows marks what a browser has brought."""
    if not IS_WIN:
        return False
    try:
        with open(f"{p}:Zone.Identifier", "rb"):
            return True
    except OSError:
        return False


class Downloads:
    def __init__(self, where: Path | None = None) -> None:
        self.where = where
        self._going = False
        self._last: dict[str, Any] = {"name": "", "at": 0}

    def look(self) -> dict[str, Any]:
        d = self.where or folder("Downloads")
        out: dict[str, Any] = {"files": [], "last": self._last}
        if ACCESS.denied(d) or not d.is_dir():
            return out
        now, newest = time.time(), None
        for e in os.scandir(d):
            try:
                if not e.is_file():
                    continue
                st = e.stat()
            except OSError:  # gone between two looks
                continue
            stem, ext = os.path.splitext(e.name)
            if ext.lower() in PARTS:
                if now - st.st_mtime < FRESH_S:
                    out["files"].append({"name": stem, "size": st.st_size, "at": st.st_mtime})
            elif not e.name.startswith((".", "~$")) and ext.lower() not in (".tmp", ".ini"):
                at = max(st.st_ctime, st.st_mtime)
                if newest is None or at > newest[0]:
                    newest = (at, e.name)
        out["files"].sort(key=lambda f: -f["at"])
        if newest and newest[0] > self._last["at"] and now - newest[0] < FRESH_S and (self._going or _from_web(d / newest[1])):
            self._last = out["last"] = {"name": newest[1], "at": newest[0]}
        self._going = bool(out["files"])
        return out

    def path(self, name: str) -> Path | None:
        d = self.where or folder("Downloads")
        p = d / Path(name.replace("\\", "/")).name
        return p if name and p.is_file() else None
