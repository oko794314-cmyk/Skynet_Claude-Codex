"""Updates of the installed app, from the releases of a public repository that holds only them (the code is private).

A release is tagged v1.0.1 and carries Skynet-Setup.exe; its text is shown in the app as «what is new». The installer is taken only when the file matches the sha256
that GitHub itself reports for it; it then installs over the running app (silently) and starts it again.
"""

from __future__ import annotations

import asyncio
import hashlib
import os
import subprocess
import sys
import time
from pathlib import Path
from typing import Any

import httpx
from fastapi import FastAPI, HTTPException

from . import __version__

REPO = "oko794314-cmyk/skynet-releases"
ASSET = "Skynet-Setup.exe"
LATEST = f"https://api.github.com/repos/{REPO}/releases/latest"
HOSTS = ("https://github.com/" + REPO.lower() + "/releases/download/",)


def number(tag: str) -> tuple[int, ...]:
    """«v1.0.1» -> (1, 0, 1); anything else is older than everything."""
    parts = tag.strip().lstrip("vV").split(".")
    return tuple(int(p) for p in parts) + (0,) * (3 - len(parts)) if 0 < len(parts) <= 3 and all(p.isdigit() for p in parts) else (0, 0, 0)


def read(release: dict[str, Any]) -> dict[str, Any] | None:
    """What of a GitHub release can be installed here, or None."""
    tag = str(release.get("tag_name", ""))
    for a in release.get("assets") or []:
        url, digest = str(a.get("browser_download_url", "")), str(a.get("digest") or "")
        if a.get("name") == ASSET and url.lower().startswith(HOSTS) and digest.startswith("sha256:") and number(tag) > (0, 0, 0):
            return {"version": ".".join(map(str, number(tag))), "url": url, "sha256": digest[7:].lower(), "size": int(a.get("size") or 0),
                    "notes": str(release.get("body") or "").strip()[:3000]}
    return None


def installed() -> Path | None:
    """The folder Skynet-Setup.exe put the app into; None when it runs from the code (nothing to install over)."""
    home = Path(__file__).resolve().parents[2]
    return home if sys.platform == "win32" and (home / "Uninstall.exe").exists() else None


class Updates:
    def __init__(self, folder: Path | None = None, client: httpx.AsyncClient | None = None) -> None:
        self.folder, self._client = folder, client
        self.found: dict[str, Any] | None = None
        self.looked = 0.0
        self.stage, self.percent, self.error = "idle", 0, ""
        self._job: asyncio.Task[None] | None = None

    def client(self) -> httpx.AsyncClient:
        return self._client or httpx.AsyncClient(follow_redirects=True, timeout=30, headers={"user-agent": "Skynet-updates"})

    async def look(self, fresh: bool = False) -> dict[str, Any]:
        if fresh or time.monotonic() - self.looked > 3600 or not self.looked:
            client = self.client()
            try:
                r = await client.get(LATEST, headers={"accept": "application/vnd.github+json"})
                if r.status_code not in (200, 404):  # 404: nothing has been released yet
                    r.raise_for_status()
                self.found = read(r.json()) if r.status_code == 200 else None
                self.looked, self.error = time.monotonic(), ""
            except (httpx.HTTPError, ValueError):
                self.error = "Не вдалося перевірити оновлення. Чи є інтернет?"
            finally:
                if not self._client:
                    await client.aclose()
        return self.state()

    def state(self) -> dict[str, Any]:
        new = self.found if self.found and number(self.found["version"]) > number(__version__) else None
        return {"version": __version__, "latest": new["version"] if new else "", "size": new["size"] if new else 0, "notes": new.get("notes", "") if new else "",
                "stage": self.stage, "percent": self.percent, "error": self.error, "can_install": installed() is not None}

    async def fetch(self) -> Path:
        assert self.found and self.folder
        self.folder.mkdir(parents=True, exist_ok=True)
        path, part = self.folder / ASSET, self.folder / (ASSET + ".part")
        total, got, sha = self.found["size"], 0, hashlib.sha256()
        client = self.client()
        try:
            async with client.stream("GET", self.found["url"]) as r:
                r.raise_for_status()
                with part.open("wb") as f:
                    async for chunk in r.aiter_bytes(1 << 20):
                        f.write(chunk)
                        sha.update(chunk)
                        got += len(chunk)
                        self.percent = min(99, got * 100 // total) if total else 0
        finally:
            if not self._client:
                await client.aclose()
        if sha.hexdigest() != self.found["sha256"]:
            part.unlink(missing_ok=True)
            raise ValueError("Файл оновлення пошкоджений, встановлювати його не буду")
        os.replace(part, path)
        return path

    async def _install(self) -> None:
        try:
            setup = await self.fetch()
            self.stage, self.percent = "installing", 100
            # it closes this app and starts the new one, so it must not be tied to us
            subprocess.Popen([str(setup), "/S"], creationflags=0x00000008 | 0x00000200, close_fds=True)  # DETACHED | NEW_GROUP
        except (httpx.HTTPError, OSError, ValueError) as e:
            self.stage = "error"
            self.error = str(e) if isinstance(e, ValueError) else "Оновлення не завантажилось. Спробуй ще раз"

    def install(self) -> dict[str, Any]:
        if self.stage in ("downloading", "installing"):
            return self.state()
        if not self.state()["latest"]:
            raise HTTPException(409, "Новішої версії немає")
        if not installed():
            raise HTTPException(409, "Ця копія запущена з коду. Постав Skynet-Setup.exe, і далі оновлення йтимуть самі")
        self.stage, self.percent, self.error = "downloading", 0, ""
        self._job = asyncio.get_running_loop().create_task(self._install())
        return self.state()


def add(app: FastAPI, folder: Path) -> None:
    updates = app.state.updates = Updates(folder)

    @app.get("/update")
    async def look(fresh: bool = False) -> dict[str, Any]:
        return await updates.look(fresh)

    @app.post("/update/install")
    async def install() -> dict[str, Any]:
        return updates.install()
