"""What the island shows about the computer: the music Windows is playing, the pointer position, and song lyrics.

Everything here is read-only except the media keys (play/pause, next, previous) and setting the volume.
Lyrics are fetched from lrclib.net only when the window asks, and only the track title and artist are sent.
"""

from __future__ import annotations

import base64
import json
import os
import re
import subprocess
import sys
import threading
import time
from functools import lru_cache
from pathlib import Path
from typing import Any
from urllib.parse import urlencode
from urllib.request import Request, urlopen

from fastapi import APIRouter, HTTPException, Response
from pydantic import BaseModel, Field

READER = Path(__file__).with_name("media_reader.ps1")
SEEKER = Path(__file__).with_name("media_seek.ps1")
IDLE_S = 30  # the reader process stops when nobody has asked for this long
_KEYS = {"toggle": 0xB3, "play": 0xB3, "pause": 0xB3, "next": 0xB0, "prev": 0xB1}


class _Reader:
    def __init__(self) -> None:
        self.lock = threading.Lock()
        self.proc: subprocess.Popen[str] | None = None
        self.now: dict[str, Any] | None = None
        self.cover = b""
        self.asked = 0.0

    def get(self) -> dict[str, Any] | None:
        self.asked = time.monotonic()
        if sys.platform != "win32":
            return None
        with self.lock:
            if self.proc is None or self.proc.poll() is not None:
                self.proc = subprocess.Popen(
                    ["powershell", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass",
                     "-File", str(READER), "-ParentId", str(os.getpid())],
                    stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, stdin=subprocess.DEVNULL,
                    text=True, encoding="utf-8", errors="replace", creationflags=subprocess.CREATE_NO_WINDOW)
                threading.Thread(target=self._read, args=(self.proc,), daemon=True).start()
        return self.now

    def _read(self, proc: subprocess.Popen[str]) -> None:
        assert proc.stdout
        for line in proc.stdout:
            try:
                data = json.loads(line.lstrip("\ufeff"))
            except ValueError:
                continue
            if data:
                cover = data.pop("cover", "")
                self.cover = base64.b64decode(cover) if cover else b""
                data["has_cover"] = bool(self.cover)
            else:
                self.cover = b""
            self.now = data
            if time.monotonic() - self.asked > IDLE_S:
                proc.kill()
                break
        self.now = None


_reader = _Reader()


def _pointer() -> dict[str, Any]:
    """Pointer position as a share of the primary screen, and whether something runs full screen (a game, a film)."""
    if sys.platform != "win32":
        return {"x": 0.5, "y": 0.5, "full": False}
    import ctypes
    from ctypes import wintypes

    user = ctypes.windll.user32
    point, rect = wintypes.POINT(), wintypes.RECT()
    user.GetCursorPos(ctypes.byref(point))
    width, height = user.GetSystemMetrics(0) or 1, user.GetSystemMetrics(1) or 1
    window = user.GetForegroundWindow()
    name = ctypes.create_unicode_buffer(64)
    user.GetClassNameW(window, name, 64)
    full = False
    if window and name.value not in ("Progman", "WorkerW", "Shell_TrayWnd") and user.GetWindowRect(window, ctypes.byref(rect)):
        full = rect.left <= 0 and rect.top <= 0 and rect.right >= width and rect.bottom >= height
    return {"x": round(point.x / width, 4), "y": round(point.y / height, 4), "full": full}


def _parse_lrc(text: str) -> list[list[Any]]:
    lines = []
    for raw in text.splitlines():
        match = re.match(r"\[(\d+):(\d+(?:\.\d+)?)\]\s*(.*)", raw)
        if match:
            lines.append([int(match[1]) * 60 + float(match[2]), match[3]])
    return lines


_NOISE = re.compile(r"[\(\[【][^\)\]】]*(official|video|audio|lyric|visuali[sz]er|clip|remaster|mv|hd|4k|текст|кліп|клип|прем)[^\)\]】]*[\)\]】]", re.I)
_TAIL = re.compile(r"\s*(\||//).*$|\s+[-–—]\s*(official.*|lyrics?.*|audio)$", re.I)


def _queries(title: str, artist: str) -> list[dict[str, str]]:
    """Ways to ask for one song: browsers hand over "Artist - Title (Official Video)" with the channel as the artist."""
    clean = _TAIL.sub("", _NOISE.sub("", title)).strip(" -–—|") or title
    artist = re.sub(r"\s*-\s*Topic$|VEVO$|\s*Official$", "", artist, flags=re.I).strip()
    out: list[dict[str, str]] = []
    parts = re.split(r"\s+[-–—]\s+", clean, maxsplit=1)
    if len(parts) == 2:
        out.append({"track_name": parts[1], "artist_name": parts[0]})
        out.append({"track_name": parts[0], "artist_name": parts[1]})
    if artist:
        out.append({"track_name": clean, "artist_name": artist})
    out.append({"q": clean if len(parts) == 2 or not artist else f"{artist} {clean}"})
    return out


def _timed_words(text: str) -> dict[float, list[list[Any]]]:
    """Per-word timings from lrclib's "lyricsfile" (when the song has them), keyed by the line's start in seconds."""
    try:
        import yaml

        lines = yaml.safe_load(text)["lines"]
        return {
            round(line["start_ms"] / 1000, 1): [[w["start_ms"] / 1000, str(w["text"]).strip()] for w in line["words"]]
            for line in lines
            if line.get("words")
        }
    except Exception:  # noqa: BLE001 - a missing or odd file only means no word timings
        return {}


def _best(found: list[dict[str, Any]], duration: float) -> list[list[Any]]:
    synced = [item for item in found if item.get("syncedLyrics")]
    if not synced:
        return []
    # the version whose length matches the playing one; among equals, one with word timings
    item = min(synced, key=lambda i: (round(abs((i.get("duration") or 0) - duration) / 3) if duration else 0, not i.get("hasWordSync")))
    words = _timed_words(item["lyricsfile"]) if item.get("lyricsfile") else {}
    return [[at, text, words[round(at, 1)]] if round(at, 1) in words else [at, text] for at, text in _parse_lrc(item["syncedLyrics"])]


@lru_cache(maxsize=64)
def _lyrics(title: str, artist: str, duration: int = 0) -> list[list[Any]]:
    for query in _queries(title, artist):
        request = Request("https://lrclib.net/api/search?" + urlencode(query), headers={"User-Agent": "SkyNet"})
        with urlopen(request, timeout=8) as response:  # noqa: S310 - fixed https address
            lines = _best(json.load(response), duration)
        if lines:
            return lines
    return []


class Seek(BaseModel):
    seconds: float = Field(ge=0, le=24 * 3600)


class Volume(BaseModel):
    level: int = Field(ge=0, le=100)


def add_media_routes(router: APIRouter) -> None:
    @router.get("/system/media")
    def media() -> dict[str, Any] | None:
        return _reader.get()

    @router.get("/system/media-cover")
    def cover() -> Response:
        if not _reader.cover:
            raise HTTPException(404, {"message": "Обкладинки немає"})
        kind = "image/png" if _reader.cover.startswith(b"\x89PNG") else "image/jpeg"
        return Response(_reader.cover, media_type=kind)

    @router.post("/system/media-seek")
    def seek(body: Seek) -> dict[str, bool]:
        if sys.platform != "win32":
            raise HTTPException(400, {"message": "Лише для Windows"})
        try:
            done = subprocess.run(["powershell", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", str(SEEKER)],
                                  capture_output=True, text=True, timeout=10, creationflags=subprocess.CREATE_NO_WINDOW,
                                  env={**os.environ, "SKYNET_SEEK_TO": f"{body.seconds:.2f}"}).stdout.strip() == "ok"
        except (OSError, subprocess.TimeoutExpired):
            done = False
        if not done:
            raise HTTPException(409, {"message": "Ця програма не дає перемотувати"})
        return {"ok": True}

    @router.post("/system/media/{action}")
    def control(action: str) -> dict[str, bool]:
        key = _KEYS.get(action)
        if key is None or sys.platform != "win32":
            raise HTTPException(400, {"message": "Невідома дія"})
        import ctypes

        ctypes.windll.user32.keybd_event(key, 0, 0, 0)
        ctypes.windll.user32.keybd_event(key, 0, 2, 0)
        return {"ok": True}

    @router.post("/system/volume")
    def volume(body: Volume) -> dict[str, int]:
        if sys.platform != "win32":
            raise HTTPException(400, {"message": "Лише для Windows"})
        from .desktop_volume import set_volume

        try:
            return {"level": body.level, "before": set_volume(body.level)}
        except OSError as error:
            raise HTTPException(502, {"message": "Не вдалося змінити гучність"}) from error

    @router.get("/system/cursor")
    def cursor() -> dict[str, Any]:
        return _pointer()

    @router.get("/system/lyrics")
    def lyrics(title: str, artist: str = "", duration: int = 0) -> dict[str, Any]:
        try:
            return {"lines": _lyrics(title[:200], artist[:200], duration)}
        except (OSError, ValueError) as error:
            raise HTTPException(502, {"message": "Не вдалося дістати текст пісні"}) from error
