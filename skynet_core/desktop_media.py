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
import tempfile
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
    """One long-lived PowerShell that knows the player. It prints the state a few times a second; a named event wakes it
    at once after a press, and a small file carries «seek»: a new PowerShell for each move took a second or two."""

    def __init__(self) -> None:
        self.lock = threading.Lock()
        self.proc: subprocess.Popen[str] | None = None
        self.now: dict[str, Any] | None = None
        self.at = 0.0  # when `now` was read
        self.cover = b""
        self.asked = 0.0
        self.order = Path(tempfile.gettempdir()) / f"skynet-media-{os.getpid()}.txt"
        self.bell = f"Local\\SkynetMedia{os.getpid()}"
        self._event = 0
        self._seeking = threading.Lock()
        self._answered = threading.Event()
        self._answer: tuple[int, bool] = (0, False)
        self._n = 0

    def get(self) -> dict[str, Any] | None:
        self.asked = time.monotonic()
        if sys.platform != "win32":
            return None
        with self.lock:
            if self.proc is None or self.proc.poll() is not None:
                self._make_bell()
                self.proc = subprocess.Popen(
                    ["powershell", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass",
                     "-File", str(READER), "-ParentId", str(os.getpid()), "-Order", str(self.order), "-Bell", self.bell],
                    stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, stdin=subprocess.DEVNULL,
                    text=True, encoding="utf-8", errors="replace", creationflags=subprocess.CREATE_NO_WINDOW)
                threading.Thread(target=self._read, args=(self.proc,), daemon=True).start()
        return self.state()

    def state(self) -> dict[str, Any] | None:
        """The last look, with the position moved on to this very moment."""
        now, at = self.now, self.at
        if not now or not now.get("playing"):
            return now
        spot = float(now.get("position_s") or 0) + time.monotonic() - at
        end = float(now.get("duration_s") or 0)
        return {**now, "position_s": round(min(spot, end) if end else spot, 2)}

    def _make_bell(self) -> None:
        if self._event or sys.platform != "win32":
            return
        import ctypes

        make = ctypes.windll.kernel32.CreateEventW
        make.restype = ctypes.c_void_p
        make.argtypes = [ctypes.c_void_p, ctypes.c_int, ctypes.c_int, ctypes.c_wchar_p]
        self._event = make(None, 0, 0, self.bell) or 0

    def hurry(self) -> None:
        """Something was pressed: look now, and often for the next moments."""
        if self._event:
            import ctypes

            ctypes.windll.kernel32.SetEvent(ctypes.c_void_p(self._event))

    def seek(self, seconds: float) -> bool | None:
        """True or False is the player's own answer; None means the reader did not answer in time."""
        with self._seeking:
            if self.proc is None or self.proc.poll() is not None:
                return None
            self._n += 1
            self._answered.clear()
            try:
                half = self.order.with_suffix(".tmp")
                half.write_text(f"seek {self._n} {seconds:.2f}", encoding="ascii")
                half.replace(self.order)
            except OSError:
                return None
            self.hurry()
            if not self._answered.wait(1.5) or self._answer[0] != self._n:
                self.order.unlink(missing_ok=True)  # too late: nobody should jump there later
                return None
            return self._answer[1]

    def moved(self, seconds: float) -> None:
        """The song is there now; the player's own report comes a little later."""
        if self.now:
            self.now, self.at = {**self.now, "position_s": seconds}, time.monotonic()

    def _take(self, data: Any) -> None:
        if data and "seek" in data:
            self._answer = (int(data["seek"]), bool(data.get("ok")))
            self._answered.set()
            return
        if data:
            if "cover" in data:  # printed only when it is another picture
                cover = data.pop("cover")
                self.cover = base64.b64decode(cover) if cover else b""
            data["has_cover"] = bool(self.cover)
        else:
            self.cover = b""
        self.now, self.at = data, time.monotonic()

    def _read(self, proc: subprocess.Popen[str]) -> None:
        assert proc.stdout
        for line in proc.stdout:
            try:
                data = json.loads(line.lstrip("\ufeff"))
            except ValueError:
                continue
            self._take(data)
            if time.monotonic() - self.asked > IDLE_S:
                proc.kill()
                break
        self.now = None


_reader = _Reader()


class _Own:
    """SkyNet's own player (desktop/ui/v2/core/player.js) as everybody else sees it. While it has a song, it is «the music»:
    the island, the pet, the media buttons and the agent look at one answer and press one set of buttons."""

    FRESH_S = 20  # the window reports every few seconds; a closed one plays nothing

    def __init__(self) -> None:
        self.now: dict[str, Any] | None = None
        self.at = 0.0
        self.cover: tuple[str, bytes] = ("", b"")

    def take(self, data: dict[str, Any] | None) -> None:
        self.now, self.at = data, time.monotonic()

    def state(self) -> dict[str, Any] | None:
        n, gone = self.now, time.monotonic() - self.at
        if not n or gone > self.FRESH_S:
            return None
        spot = n["position_s"] + (gone if n["playing"] else 0)
        end = n["duration_s"]
        return {**n, "position_s": round(min(spot, end) if end else spot, 2), "app": "skynet", "has_cover": bool(n.get("cover"))}

    def picture(self) -> bytes:
        url = (self.now or {}).get("cover") or ""
        if url and url != self.cover[0]:
            from skynet import player

            data = b""
            if m := re.match(r"/player/cover/(\w+)", url):
                data = (player.picture(m[1]) or (b"", ""))[0]
            elif player.host_ok(url):
                with urlopen(Request(url, headers={"User-Agent": "SkyNet"}), timeout=6) as r:  # noqa: S310 - https only, checked above
                    data = r.read(4_000_000)
            self.cover = (url, data)
        return self.cover[1] if url else b""

    @staticmethod
    def press(action: str, **more: Any) -> None:
        from skynet.tools import appctl

        appctl.tell("player.key", {"action": action, **more})


OWN = _Own()


def now_playing() -> dict[str, Any] | None:
    """What sounds now. SkyNet's own song wins, unless it is paused and something else plays."""
    own = OWN.state()
    if own and own["playing"]:
        return own
    other = _reader.get()
    return other if other and other.get("playing") and other.get("title") != (own or {}).get("title") else own or other


def silence_known() -> bool:
    """Nothing plays, and that was seen just now: there is nothing to wait for."""
    return _reader.now is None and bool(_reader.at) and time.monotonic() - _reader.at < 2


def look_now() -> None:
    """A media key was pressed: the reader looks at once instead of at its next turn."""
    _reader.hurry()


def _is_own(now: dict[str, Any] | None) -> bool:
    return bool(now) and now.get("app") == "skynet"  # type: ignore[union-attr]


# Full screen in one of these is a film or a slide show; in anything else, also when its name can't be read, it is a game.
FILMS = {"chrome.exe", "msedge.exe", "firefox.exe", "opera.exe", "brave.exe", "vivaldi.exe", "browser.exe", "arc.exe", "vlc.exe", "mpv.exe", "mpc-hc.exe",
         "mpc-hc64.exe", "mpc-be.exe", "mpc-be64.exe", "potplayer.exe", "potplayermini.exe", "potplayermini64.exe", "kmplayer.exe", "kmplayer64.exe", "wmplayer.exe",
         "microsoft.media.player.exe", "video.ui.exe", "netflix.exe", "stremio.exe", "plex.exe", "kodi.exe", "powerpnt.exe", "acrobat.exe", "applicationframehost.exe"}
_seen: tuple[int, bool] = (0, False)  # the last full-screen window and whether it is a game


def is_game(path: str) -> bool:
    return path.replace("\\", "/").rsplit("/", 1)[-1].lower() not in FILMS


def _program(window: int) -> str:
    """Path of the program that owns the window, "" when Windows does not tell."""
    import ctypes
    from ctypes import wintypes as w

    kernel, pid = ctypes.WinDLL("kernel32"), w.DWORD()
    kernel.OpenProcess.restype = w.HANDLE
    ctypes.windll.user32.GetWindowThreadProcessId(w.HWND(window), ctypes.byref(pid))
    handle = kernel.OpenProcess(0x1000, False, pid)  # only its name may be asked: PROCESS_QUERY_LIMITED_INFORMATION
    if not handle:
        return ""
    try:
        path, size = ctypes.create_unicode_buffer(520), w.DWORD(520)
        return path.value if kernel.QueryFullProcessImageNameW(w.HANDLE(handle), 0, path, ctypes.byref(size)) else ""
    finally:
        kernel.CloseHandle(w.HANDLE(handle))


def _pointer() -> dict[str, Any]:
    """Pointer position as a share of the primary screen, and whether something runs full screen (a game, a film)."""
    if sys.platform != "win32":
        return {"x": 0.5, "y": 0.5, "full": False, "game": False}
    global _seen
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
        # a maximized window with a frame also covers everything when the taskbar hides itself: that is ordinary work
        full = full and not (user.IsZoomed(window) and user.GetWindowLongW(window, -16) & 0x00C40000)
    if full and _seen[0] != window:
        _seen = (window, is_game(_program(window)))
    return {"x": round(point.x / width, 4), "y": round(point.y / height, 4), "full": full, "game": full and _seen[1]}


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
        return now_playing()

    @router.get("/system/media-cover")
    def cover() -> Response:
        try:
            data = OWN.picture() if _is_own(now_playing()) else _reader.cover
        except (OSError, ValueError):
            data = b""
        if not data:
            raise HTTPException(404, {"message": "Обкладинки немає"})
        kind = "image/png" if data.startswith(b"\x89PNG") else "image/jpeg"
        return Response(data, media_type=kind)

    @router.post("/system/media-seek")
    def seek(body: Seek) -> dict[str, bool]:
        if _is_own(now_playing()):
            OWN.press("seek", seconds=body.seconds)
            return {"ok": True}
        if sys.platform != "win32":
            raise HTTPException(400, {"message": "Лише для Windows"})
        done = _reader.seek(body.seconds)
        try:
            done = done if done is not None else subprocess.run(["powershell", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", str(SEEKER)],
                                  capture_output=True, text=True, timeout=10, creationflags=subprocess.CREATE_NO_WINDOW,
                                  env={**os.environ, "SKYNET_SEEK_TO": f"{body.seconds:.2f}"}).stdout.strip() == "ok"
        except (OSError, subprocess.TimeoutExpired):
            done = False
        if not done:
            raise HTTPException(409, {"message": "Ця програма не дає перемотувати"})
        _reader.moved(body.seconds)
        return {"ok": True}

    @router.post("/system/media/{action}")
    def control(action: str) -> dict[str, bool]:
        key = _KEYS.get(action)
        if key is not None and _is_own(now_playing()):
            OWN.press(action)
            return {"ok": True}
        if key is None or sys.platform != "win32":
            raise HTTPException(400, {"message": "Невідома дія"})
        import ctypes

        ctypes.windll.user32.keybd_event(key, 0, 0, 0)
        ctypes.windll.user32.keybd_event(key, 0, 2, 0)
        _reader.hurry()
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
