"""Lets a phone or another computer reach the account server running inside this core.

Only the account app gets a public address (a Cloudflare quick tunnel to its own port). The core, which can control
the computer, stays on 127.0.0.1. The address is new after every start; a hosted server is the lasting answer.
"""

from __future__ import annotations

import os
import re
import shutil
import socket
import subprocess
import sys
import threading
import time
from pathlib import Path
from typing import Any

from .store import AccountError

PLACES = (r"%ProgramFiles(x86)%\cloudflared\cloudflared.exe", r"%ProgramFiles%\cloudflared\cloudflared.exe",
          r"%LOCALAPPDATA%\Microsoft\WinGet\Links\cloudflared.exe", r"C:\AI\cloudflared.exe")
_running: list["Share"] = []


def find_cloudflared() -> str | None:
    named = os.environ.get("SKYNET_CLOUDFLARED")
    if named:
        return named if Path(named).exists() else None
    return shutil.which("cloudflared") or next((p for p in map(os.path.expandvars, PLACES) if Path(p).exists()), None)


class Share:
    def __init__(self, app: Any) -> None:
        self.app, self.url = app, ""
        self.server: Any = None
        self.tunnel: subprocess.Popen[str] | None = None
        self.lock = threading.Lock()

    @property
    def on(self) -> bool:
        return bool(self.url) and self.tunnel is not None and self.tunnel.poll() is None

    def start(self) -> str:
        with self.lock:
            if self.on:
                return self.url
            self._stop()
            program = find_cloudflared()
            if not program:
                raise AccountError(400, "cloudflared", "Потрібна безкоштовна програма cloudflared. Встанови її командою: "
                                                       "winget install Cloudflare.cloudflared")
            import uvicorn

            sock = socket.socket()
            sock.bind(("127.0.0.1", 0))
            port = sock.getsockname()[1]
            self.server = uvicorn.Server(uvicorn.Config(self.app, log_level="warning", proxy_headers=False, lifespan="off"))
            threading.Thread(target=self.server.run, kwargs={"sockets": [sock]}, name="skynet-accounts", daemon=True).start()
            self.tunnel = subprocess.Popen(
                [program, "tunnel", "--no-autoupdate", "--url", f"http://127.0.0.1:{port}"], stdin=subprocess.DEVNULL,
                stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, text=True, encoding="utf-8", errors="replace",
                creationflags=0x08000000 if sys.platform == "win32" else 0)  # no console window
            _running.append(self)
            found, ready = threading.Event(), threading.Event()
            threading.Thread(target=self._read, args=(self.tunnel, found, ready), name="skynet-tunnel", daemon=True).start()
            end = time.monotonic() + 40
            while time.monotonic() < end and self.tunnel.poll() is None and not (found.is_set() and ready.is_set()):
                ready.wait(0.2) if found.is_set() else found.wait(0.2)
            if not self.on:
                self._stop()
                raise AccountError(502, "tunnel", "Не вдалося відкрити доступ. Перевір інтернет і спробуй ще раз")
            return self.url

    def _read(self, tunnel: subprocess.Popen[str], found: threading.Event, ready: threading.Event) -> None:
        for line in tunnel.stderr or ():  # keep reading to the end: a full pipe would freeze the tunnel
            hit = re.search(r"https://[a-z0-9-]+\.trycloudflare\.com", line)
            if hit and not found.is_set() and "api.trycloudflare.com" not in hit[0]:
                self.url = hit[0]
                found.set()
            if "Registered tunnel connection" in line:
                ready.set()
        if self.tunnel is tunnel:
            self.url = ""

    def _stop(self) -> None:
        tunnel, self.tunnel, self.url = self.tunnel, None, ""
        if tunnel is not None and tunnel.poll() is None:
            tunnel.terminate()
        if self.server is not None:
            self.server.should_exit = True
            self.server = None
        if self in _running:
            _running.remove(self)

    def stop(self) -> None:
        with self.lock:
            self._stop()


def stop_all() -> None:
    for share in list(_running):
        share._stop()
