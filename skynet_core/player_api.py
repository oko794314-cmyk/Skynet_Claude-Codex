"""The Music tab's side of skynet/player.py: the library, playlists, search, and the sound of the person's own files."""
from __future__ import annotations

import asyncio
import secrets
from typing import Any

import httpx
from fastapi import APIRouter, HTTPException, Response
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field

from skynet import player

from .desktop_media import OWN

TYPES = {".mp3": "audio/mpeg", ".flac": "audio/flac", ".ogg": "audio/ogg", ".opus": "audio/ogg", ".m4a": "audio/mp4", ".aac": "audio/aac", ".wav": "audio/wav"}


class TrackIn(BaseModel):
    id: str = Field(max_length=40, pattern=r"^\w+$")


class ListIn(BaseModel):
    name: str = Field(min_length=1, max_length=60)
    tracks: list[str] = Field(default=[], max_length=500)
    when: dict[str, str] | None = None


class StateIn(BaseModel):
    title: str = Field(default="", max_length=300)
    artist: str = Field(default="", max_length=200)
    cover: str = Field(default="", max_length=1000)
    playing: bool = False
    position: float = Field(default=0, ge=0)
    duration: float = Field(default=0, ge=0)


class HeardIn(BaseModel):
    id: str = Field(max_length=40)
    seconds: float = Field(ge=0)
    duration: float = Field(default=0, ge=0)
    end: str = "stop"
    auto: bool = False
    title: str = Field(default="", max_length=300)  # one song inside an artist's page or a set
    artist: str = Field(default="", max_length=200)
    link: str = Field(default="", max_length=300)
    cover: str = Field(default="", max_length=500)


class SeenIn(BaseModel):
    title: str = Field(max_length=300)
    artist: str = Field(default="", max_length=200)
    app: str = Field(default="", max_length=200)


def fail(code: int, text: str) -> HTTPException:
    return HTTPException(code, {"message": text})


def add_player_routes(router: APIRouter) -> None:
    from skynet.tools import appctl


    def pick(ids: list[str]) -> list[dict[str, Any]]:
        d = player.load()
        return [t for i in ids if (t := player.known(d, i) or player.FOUND.get(i))]

    def at() -> dict[str, str]:
        return player.moment(str(appctl.CONTEXT.get("mode") or ""))

    def learns() -> bool:
        return appctl.CONTEXT.get("learn") is not False

    @router.get("/player")
    async def view() -> dict[str, Any]:
        await asyncio.to_thread(player.scan)
        return await asyncio.to_thread(player.view)

    @router.get("/player/search")
    async def search(q: str) -> list[dict[str, Any]]:
        try:
            got = await asyncio.wait_for(player.find(q[:300]), 14)
        except (httpx.HTTPError, ValueError, asyncio.TimeoutError):
            raise fail(502, "Пошук не відповів, спробуй ще раз") from None
        player.met(got)
        return [player.shown(t) for t in got]

    @router.get("/player/mix")
    async def mix(kind: str = "", value: str = "") -> dict[str, Any]:
        when = {kind: value[:60]} if kind in ("game", "mode", "part") and value else {k: v for k, v in at().items() if v}
        name, songs = await player.songs_for(when)
        if not songs:
            raise fail(404, "Ще не знаю, що тобі поставити. Послухай кілька пісень, і я зберу мікс")
        player.met(songs)
        return {"name": name, "tracks": [player.shown(t) for t in songs]}

    @router.post("/player/resolve")
    async def resolve(body: TrackIn) -> dict[str, Any]:
        """Where a song that was only heard in another program can be played."""
        try:
            t = await player.resolve(body.id)
        except (httpx.HTTPError, ValueError):
            t = None
        if t is None:
            raise fail(404, "Цієї пісні немає там, звідки мені можна грати")
        return player.shown(t)

    @router.post("/player/lists")
    async def create(body: ListIn) -> dict[str, Any]:
        try:
            return player.put(body.name, pick(body.tracks), body.when or {})
        except ValueError as e:
            raise fail(409, str(e)) from None

    @router.put("/player/lists/{pid}")
    async def change(pid: str, body: ListIn) -> dict[str, Any]:
        if not any(p["id"] == pid for p in player.lists()):
            raise fail(404, "Такого плейлиста вже немає")
        try:
            return player.put(body.name, pick(body.tracks), body.when, pid=pid)
        except ValueError as e:
            raise fail(409, str(e)) from None

    @router.delete("/player/lists/{pid}")
    async def remove(pid: str) -> dict[str, str]:
        try:
            return {"name": player.drop(pid)}
        except KeyError:
            raise fail(404, "Такого плейлиста вже немає") from None

    @router.post("/player/like")
    async def like(body: dict[str, Any]) -> dict[str, bool]:
        t = next(iter(pick([str(body.get("id") or "")])), None)
        if t is None:
            raise fail(404, "Не знаю такої пісні")
        player.like(t, body.get("on") is True)
        return {"ok": True}

    @router.post("/player/state")
    async def state(body: StateIn) -> dict[str, bool]:
        """The window's player tells what it does; everything else in SkyNet reads it from here."""
        now = {"title": body.title, "artist": body.artist, "cover": body.cover, "playing": body.playing,
               "position_s": body.position, "duration_s": body.duration} if body.title else None
        OWN.take(now)
        player.NOW.clear()
        player.NOW.update(now or {})
        return {"ok": True}

    @router.post("/player/heard")
    async def heard(body: HeardIn) -> dict[str, str]:
        if not learns():
            return {"how": ""}
        i, info = body.id, player.FOUND.get(body.id)
        if body.title and (link := player.sc_link(body.link)):
            info = player.track("sc", link, body.title, body.artist, cover=body.cover if body.cover.startswith("https://") else "")
            i = info["id"]
        return {"how": await asyncio.to_thread(player.heard, i, body.seconds, body.duration, body.end, at(), None, info, body.auto)}

    @router.post("/player/seen")
    async def seen(body: SeenIn) -> dict[str, bool]:
        return {"ok": learns() and await asyncio.to_thread(player.seen, body.title, body.artist, body.app, at())}

    @router.post("/player/hush")
    async def hush() -> dict[str, bool]:
        """The window starts a song by itself: what another program plays is paused first."""
        from skynet.tools import music

        await music.hush()
        return {"ok": True}

    @router.post("/player/offer")
    async def offer(body: dict[str, Any]) -> dict[str, bool]:
        """The answer to «увімкнути плейлист для гри?»."""
        player.refused(str(body.get("game") or "")[:60], body.get("yes") is not True)
        return {"ok": True}

    @router.put("/player/folders")
    async def folders(body: dict[str, Any]) -> dict[str, Any]:
        """The folders with the person's own music, besides the usual one."""
        from pathlib import Path

        from .access import ACCESS

        want = [str(f).strip() for f in body.get("folders") or [] if str(f).strip()][:20]
        for f in want:
            if ACCESS.denied(f):
                raise fail(403, f"Тека «{f}» закрита для Скайнета в налаштуваннях")
            if not Path(f).is_dir():
                raise fail(404, f"Теки «{f}» немає")
        with player._lock:
            d = player.load()
            d["folders"] = want
            player.save(d)
        return {"files": len(await asyncio.to_thread(player.scan, True)), "folders": want}

    @router.delete("/player/learned")
    async def forget() -> dict[str, bool]:
        player.forget()
        return {"ok": True}

    # ---- opened by <audio> and <img>, which cannot carry the launch token: the address is signed instead ----

    def signed(what: str, i: str, k: str) -> None:
        if not secrets.compare_digest(k.encode(), player.sign(what, i).encode()):
            raise fail(403, "Адреса застаріла")

    @router.get("/player/file/{i}")
    def file(i: str, k: str = "") -> FileResponse:
        signed("file", i, k)
        p = player.file_of(i)
        if p is None:
            raise fail(404, "Файлу вже немає")
        return FileResponse(p, media_type=TYPES[p.suffix.lower()])

    @router.get("/player/cover/{i}")
    def cover(i: str, k: str = "") -> Response:
        signed("cover", i, k)
        got = player.picture(i)
        if got is None or not got[1].startswith("image/") or "svg" in got[1]:
            raise fail(404, "Обкладинки немає")
        return Response(got[0], media_type=got[1], headers={"Cache-Control": "private, max-age=86400"})
