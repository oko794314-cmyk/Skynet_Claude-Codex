"""The person's real Windows folders and environment.

The window starts this core with its own USERPROFILE/APPDATA/TEMP (a private profile inside .runtime), which is right
for the core's data and wrong for everything it opens for the person: Chrome never starts with a foreign USERPROFILE
(measured 2026-12-22: 20 s timeout, with the real one 0.9 s), Discord or Steam come up logged out, and «Документи»
point to an empty folder. So programs are started with `child_env()`, and folders come from `folder()`.
Outside the window (tests, the Lab) nothing is replaced.
"""
from __future__ import annotations

import os
import re
import subprocess
import sys
from functools import lru_cache
from pathlib import Path

IS_WIN = sys.platform == "win32"
_SECRET = re.compile(r"key|token|secret|passw", re.I)
_SHELL = {"Desktop": "Desktop", "Documents": "Personal", "Pictures": "My Pictures", "Music": "My Music",
          "Videos": "My Video", "Downloads": "{374DE290-123F-4565-9164-39C4925E467B}", "AppData": "AppData",
          "Local AppData": "Local AppData"}


def isolated() -> bool:
    """Started by the window with a private profile (see .runtime/Start-SkyNet.py)."""
    return IS_WIN and bool(os.environ.get("SKYNET_CORE_DIR"))


def in_window() -> bool:
    """This core belongs to the SkyNet window on the person's PC, with a private profile or not (Skynet.exe started
    directly sets no SKYNET_CORE_DIR, only this)."""
    return isolated() or IS_WIN and os.environ.get("SKYNET_EXIT_ON_STDIN_EOF") == "1"


@lru_cache(maxsize=1)
def _real_home() -> Path | None:
    import ctypes
    import uuid

    try:
        out = ctypes.c_wchar_p()
        guid = (ctypes.c_byte * 16).from_buffer_copy(uuid.UUID("5E6C858F-0E22-4760-9AFE-EA3317B67173").bytes_le)
        if ctypes.windll.shell32.SHGetKnownFolderPath(ctypes.byref(guid), 0, None, ctypes.byref(out)) == 0 and out.value:
            p = Path(out.value)
            return p if p.is_dir() else None
    except Exception:  # noqa: BLE001
        pass
    return None


def home() -> Path:
    return (_real_home() if isolated() else None) or Path.home()


@lru_cache(maxsize=16)
def _shell_folder(name: str) -> Path | None:
    import winreg

    try:
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER,
                            r"Software\Microsoft\Windows\CurrentVersion\Explorer\User Shell Folders") as k:
            raw = str(winreg.QueryValueEx(k, _SHELL[name])[0])
    except OSError:
        return None
    raw = re.sub(r"%USERPROFILE%", lambda _: str(home()), raw, flags=re.I)
    p = Path(raw)
    return p if p.is_dir() else None


def folder(name: str) -> Path:
    """Desktop, Documents, Downloads… where Windows really keeps them (OneDrive included)."""
    if isolated() and name in _SHELL:
        p = _shell_folder(name)
        if p:
            return p
    return home() / name


def child_env() -> dict[str, str]:
    """Environment for programs opened for the person: their own profile, none of Skynet's settings or keys."""
    env = {k: v for k, v in os.environ.items() if not (_SECRET.search(k) or k.upper().startswith("SKYNET_"))}
    if not isolated() or _real_home() is None:
        return env
    h = home()
    roaming, local = h / "AppData" / "Roaming", h / "AppData" / "Local"
    env = {k: v for k, v in env.items() if not k.upper().startswith(("WEBVIEW2_", "PYTHON", "OLLAMA_", "LITELLM_", "HF_"))}
    env.update(USERPROFILE=str(h), HOMEDRIVE=h.drive, HOMEPATH=str(h)[len(h.drive):], APPDATA=str(roaming),
               LOCALAPPDATA=str(local), TEMP=str(local / "Temp"), TMP=str(local / "Temp"),
               PUBLIC=env.get("PUBLIC") or str(h.parent / "Public"))
    return env


def shell_open(target: str) -> None:
    """Open a program, a file or an address the way a double click does, with the person's environment."""
    if not IS_WIN:
        subprocess.Popen(["xdg-open", target], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        return
    if not isolated():
        if target.startswith("shell:"):
            subprocess.Popen(["explorer.exe", target])
        else:
            os.startfile(target)  # type: ignore[attr-defined]
        return
    if re.match(r"[a-z][a-z0-9+.-]+:", target, re.I) and not target.lower().startswith("shell:"):
        args = ["rundll32.exe", "url.dll,FileProtocolHandler", target]  # http, tg://, ms-settings: …
    else:
        args = ["explorer.exe", target]  # the running shell starts it, so it is nobody's child
    subprocess.Popen(args, env=child_env(), cwd=str(home()))
