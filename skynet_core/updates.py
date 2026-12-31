"""Updates of the installed app, from our own site (the repository of the site holds only finished files, the code is private).

`update.json` on the site names the newest version: {"version": "1.0.1", "notes": "what is new",
"exe": {"urls": ["…part1", "…part2"], "size": 123, "sha256": "…"}, "apk": {…}}. A big installer lies there in parts.
A newer one is downloaded by itself in the background and is kept only when the whole file matches the sha256;
the person's press opens the installer, which shows its progress, updates the running app and starts it again.
"""

from __future__ import annotations

import asyncio
import hashlib
import os
import re
import subprocess
import sys
import time
from pathlib import Path
from typing import Any

import httpx
from fastapi import FastAPI, HTTPException

from . import __version__
from .reminders import windows_toast

SITE = "https://oko794314-cmyk.github.io/skynet-releases/"
ASSET = "Skynet-Setup.exe"
LATEST = SITE + "update.json"
# For those who asked to get a new version before everyone: it is tried out here, then copied to update.json.
EARLY = SITE + "early.json"
# Where a file may lie: the site itself (small), or a release of the same repository (no limit on downloads).
PLACES = (SITE, "https://github.com/oko794314-cmyk/skynet-releases/releases/download/")


def number(tag: str) -> tuple[int, ...]:
    """«v1.0.1» -> (1, 0, 1); anything else is older than everything."""
    parts = tag.strip().lstrip("vV").split(".")
    return tuple(int(p) for p in parts) + (0,) * (3 - len(parts)) if 0 < len(parts) <= 3 and all(p.isdigit() for p in parts) else (0, 0, 0)


def read(manifest: Any) -> dict[str, Any] | None:
    """What of the site's update.json can be installed here, or None. Files are taken only from the site itself."""
    try:
        tag, exe = str(manifest["version"]), manifest["exe"]
        urls, digest, size = [str(u) for u in exe["urls"]], str(exe["sha256"]).lower(), int(exe.get("size") or 0)
        notes = str(manifest.get("notes") or "").strip()[:3000]
    except (KeyError, TypeError, ValueError, AttributeError):
        return None
    ours = urls and all(u.startswith(PLACES) and ".." not in u and "%" not in u for u in urls)
    if not ours or not re.fullmatch(r"[0-9a-f]{64}", digest) or number(tag) <= (0, 0, 0):
        return None
    return {"version": ".".join(map(str, number(tag))), "urls": urls, "sha256": digest, "size": size, "notes": notes}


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
        self._wanted = False  # the person pressed: install as soon as the file is here
        self._got = ""  # the version whose installer is on the disk

    def early(self) -> bool:
        return bool(self.folder and (self.folder / "early").exists())

    async def set_early(self, on: bool) -> dict[str, Any]:
        if self.folder:
            self.folder.mkdir(parents=True, exist_ok=True)
            (self.folder / "early").touch() if on else (self.folder / "early").unlink(missing_ok=True)
        return await self.look(fresh=True)

    def client(self) -> httpx.AsyncClient:
        return self._client or httpx.AsyncClient(follow_redirects=True, timeout=30, headers={"user-agent": "Skynet-updates"})

    async def look(self, fresh: bool = False) -> dict[str, Any]:
        if fresh or time.monotonic() - self.looked > 600 or not self.looked:
            client = self.client()
            try:
                seen = []
                for feed in (LATEST, EARLY) if self.early() else (LATEST,):
                    r = await client.get(feed, headers={"cache-control": "no-cache"})
                    if r.status_code not in (200, 404):  # 404: nothing newer has ever been published
                        r.raise_for_status()
                    seen.append(read(r.json()) if r.status_code == 200 else None)
                self.found = max(filter(None, seen), key=lambda m: number(m["version"]), default=None)
                self.looked, self.error = time.monotonic(), ""
                self._fetch_by_itself()
            except (httpx.HTTPError, ValueError):
                self.error = "Не вдалося перевірити оновлення. Чи є інтернет?"
            finally:
                if not self._client:
                    await client.aclose()
        return self.state()

    def _fetch_by_itself(self) -> None:
        if not self.folder:
            return
        if not self.state()["latest"]:
            if self.found:  # up to date: the installer of the last update is no longer needed
                (self.folder / ASSET).unlink(missing_ok=True)
        elif installed() and (self.stage in ("idle", "error") or (self.stage == "ready" and self._got != self.found["version"])):
            self._start()

    def _start(self) -> None:
        self.stage, self.percent, self.error = "downloading", 0, ""
        self._job = asyncio.get_running_loop().create_task(self._download())

    def state(self) -> dict[str, Any]:
        new = self.found if self.found and number(self.found["version"]) > number(__version__) else None
        return {"early": self.early(), "version": __version__, "latest": new["version"] if new else "", "size": new["size"] if new else 0, "notes": new.get("notes", "") if new else "",
                "stage": self.stage, "percent": self.percent, "error": self.error, "can_install": installed() is not None}

    def _here(self, path: Path) -> bool:
        """The file of this very version is already on the disk, whole."""
        assert self.found
        if not path.is_file():
            return False
        with path.open("rb") as f:
            return hashlib.file_digest(f, "sha256").hexdigest() == self.found["sha256"]

    async def fetch(self) -> Path:
        assert self.found and self.folder
        self.folder.mkdir(parents=True, exist_ok=True)
        path, part = self.folder / ASSET, self.folder / (ASSET + ".part")
        if await asyncio.to_thread(self._here, path):
            return path
        total, got, sha = self.found["size"], 0, hashlib.sha256()
        client = self.client()
        try:
            with part.open("wb") as f:
                for url in self.found["urls"]:
                    async with client.stream("GET", url) as r:
                        r.raise_for_status()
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

    async def _download(self) -> None:
        try:
            setup = await self.fetch()
            self.percent, self._got = 100, self.found["version"]
            if not self._wanted:
                self.stage = "ready"
                await windows_toast(f"Вийшла нова версія {self.found['version']}. Відкрий Скайнет і натисни «Оновити».")
                return
            self._run(setup)
        except (httpx.HTTPError, OSError, ValueError) as e:
            self.stage, self._wanted = "error", False
            self.error = str(e) if isinstance(e, ValueError) else "Оновлення не завантажилось. Спробуй ще раз"

    async def keep_looking(self, every: float = 600) -> None:
        """The core looks by itself: the window may be hidden, and Windows still says that a new version came."""
        while True:
            await asyncio.sleep(every)
            await self.look(fresh=True)

    def _run(self, setup: Path) -> None:
        self.stage = "installing"
        # /U: its window shows the progress by itself. It closes this app and starts the new one, so it must not be tied to us
        subprocess.Popen([str(setup), "/U"], creationflags=0x00000008 | 0x00000200, close_fds=True)  # DETACHED | NEW_GROUP

    def install(self) -> dict[str, Any]:
        if self.stage == "installing":
            return self.state()
        if not self.state()["latest"]:
            raise HTTPException(409, "Новішої версії немає")
        if not installed():
            raise HTTPException(409, "Ця копія запущена з коду. Постав Skynet-Setup.exe, і далі оновлення йтимуть самі")
        self._wanted = True
        if self.stage != "downloading":
            self._start()  # a file that is already here is only checked, not downloaded again
        return self.state()


def add(app: FastAPI, folder: Path) -> None:
    updates = app.state.updates = Updates(folder)

    @app.get("/update")
    async def look(fresh: bool = False) -> dict[str, Any]:
        return await updates.look(fresh)

    @app.post("/update/early")
    async def early(body: dict[str, Any]) -> dict[str, Any]:
        return await updates.set_early(bool(body.get("on")))

    @app.post("/update/install")
    async def install() -> dict[str, Any]:
        return updates.install()
