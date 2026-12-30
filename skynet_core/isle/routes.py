"""/isle/... for the island over all programs (desktop/ui/isle) and for the page of a screenshot (desktop/ui/shot.html)."""

from __future__ import annotations

import asyncio
import json
from pathlib import Path
from typing import Any, AsyncIterator, Callable

from fastapi import APIRouter, HTTPException, Request, Response
from fastapi.responses import FileResponse, StreamingResponse
from pydantic import BaseModel, Field

from ..access import ACCESS
from ..quick import text as rewriting
from ..quick import win
from ..quick.service import Quick
from ..quick.win import QuickError
from . import pc, shot, sound
from .places import Downloads
from .rec import Recorder
from .shelf import MAX_FILE, Shelf

MAX_PNG = 80 * 2**20


class SwitchIn(BaseModel):
    on: bool
    name: str = Field(default="", max_length=200)


class JoinIn(BaseModel):
    name: str = Field(min_length=1, max_length=64)
    password: str = Field(default="", max_length=64, repr=False)


class LevelIn(BaseModel):
    app: str = Field(default="", max_length=300)
    level: float


class TextIn(BaseModel):
    text: str = Field(max_length=200_000)
    do: str = Field(max_length=20)


class RecIn(BaseModel):
    sound: str = "pc"


class FileIn(BaseModel):
    """A file by its name in the downloads, or by the path of something the island itself has just made."""

    name: str = Field(default="", max_length=400)
    path: str = Field(default="", max_length=1000)


class BoxIn(BaseModel):
    x: int
    y: int
    w: int
    h: int
    allow_cloud: bool = False


class WordsIn(BaseModel):
    text: str = Field(max_length=200_000)


class Isle:
    def __init__(self, quick: Quick, data_dir: Path) -> None:
        self.quick = quick
        self.shots, self.rec, self.pulse = shot.Shots(quick.clips), Recorder(), sound.Pulse()
        self.shelf, self.downloads = Shelf(data_dir / "shelf"), Downloads()

    def stop(self) -> None:
        """The program closes: the film that is being recorded is finished and kept."""
        if self.rec.now:
            try:
                self.rec.stop()
            except QuickError:
                pass

    def file(self, body: FileIn) -> Path:
        p = Path(body.path) if body.path in self.shots.made else self.downloads.path(body.name) if body.name else None
        if p is None or not p.is_file():
            raise QuickError("Цього файлу вже немає")
        if why := ACCESS.denied(p):
            raise QuickError(why[:1].upper() + why[1:])
        return p

    def plain(self) -> str:
        words = _clipboard()
        if not words.strip():
            raise QuickError("У буфері немає тексту")
        shot.copy_text(words)
        return " ".join(words[:120].split())

    def copy(self, cid: int) -> None:
        x = self.quick.clips.get(cid)
        if x is None:
            raise QuickError("Цього вже немає в історії")
        if win.IS_WIN:
            win.set_clipboard({"text": lambda: win.put_text(x["text"]), "files": lambda: win.put_files(x["files"]), "image": lambda: win.put_image(x["png"])}[x["kind"]])


def _clipboard() -> str:
    if not win.IS_WIN:
        return ""
    with win._lock, win._open():
        return win._text()


async def _body(request: Request, limit: int, into: Any) -> None:
    size = 0
    async for part in request.stream():
        size += len(part)
        if size > limit:
            raise QuickError("Файл завеликий")
        into(part)


def isle_router(isle: Isle, zone: Callable[[], Any], model: Callable[[], str]) -> APIRouter:
    r = APIRouter(prefix="/isle")

    def no(e: Exception, code: int = 400) -> HTTPException:
        return HTTPException(code, {"message": str(e)})

    async def off(fn: Any, *args: Any) -> Any:
        try:
            return await asyncio.to_thread(fn, *args)
        except QuickError as e:
            raise no(e) from None
        except OSError as e:
            raise no(QuickError(f"Windows не дала цього зробити: {e.strerror or e}"[:200])) from None

    # ---- sound ----

    @r.get("/pulse")
    async def pulse() -> StreamingResponse:
        async def beat() -> AsyncIterator[str]:
            isle.pulse.enter()
            try:
                was, still = -1.0, 0
                while True:
                    v = round(isle.pulse.value, 3)
                    still = still + 1 if v == was else 0
                    if still < 3 or still % 100 == 0:  # silence costs nothing
                        yield f"data: {json.dumps({'v': v})}\n\n"
                    was = v
                    await asyncio.sleep(sound.STEP_S)
            finally:
                isle.pulse.leave()

        return StreamingResponse(beat(), media_type="text/event-stream", headers={"Cache-Control": "no-store"})

    @r.get("/player")
    async def player(app: str = "") -> dict[str, float]:
        return await off(sound.player, app[:300])

    @r.put("/player")
    async def player_level(body: LevelIn) -> dict[str, float]:
        return await off(sound.player, body.app, body.level)

    # ---- the computer ----

    @r.get("/pc")
    async def state() -> dict[str, Any]:
        return await off(pc.state)

    @r.post("/pc/{what}")
    async def switch(what: str, body: SwitchIn) -> dict[str, Any]:
        return await off(pc.switch, what, body.on, body.name)

    @r.get("/wifi")
    async def nets() -> dict[str, Any]:
        return {"list": await off(pc.wifi_list)}

    @r.post("/wifi", status_code=204)
    async def join(body: JoinIn) -> None:
        await off(pc.wifi_join, body.name, body.password)

    @r.post("/settings/{what}", status_code=204)
    async def settings(what: str) -> None:
        await off(pc.settings, what)

    @r.post("/power/{what}", status_code=204)
    async def power(what: str) -> None:
        await off(pc.power, what)

    # ---- screenshots ----

    @r.post("/shot/open/{mode}", status_code=204)
    async def shot_open(mode: str) -> None:
        await off(isle.shots.open, mode)

    @r.post("/shot/screen")
    async def shot_screen() -> dict[str, Any]:
        return await off(isle.shots.screen)

    @r.get("/shot")
    async def shot_now() -> dict[str, Any]:
        n = await off(isle.shots.now)
        z = zone()
        return {"mode": n["mode"], "w": n["w"], "h": n["h"], "destination": z.destination() if z else "", "blocked": bool(z is None or z.blocked)}

    @r.get("/shot/frame")
    async def shot_frame() -> Response:
        return Response((await off(isle.shots.now))["png"], media_type="image/png", headers={"Cache-Control": "no-store"})

    @r.post("/shot/done")
    async def shot_done(request: Request) -> dict[str, Any]:
        """The finished picture itself is the body."""
        data = bytearray()
        try:
            await _body(request, MAX_PNG, data.extend)
        except QuickError as e:
            raise no(e) from None
        return await off(isle.shots.keep, bytes(data))

    @r.post("/shot/text")
    async def shot_text(body: BoxIn) -> dict[str, str]:
        try:
            return {"text": await isle.shots.read(zone(), (body.x, body.y, body.w, body.h), body.allow_cloud)}
        except QuickError as e:
            raise no(e) from None
        except Exception as e:  # noqa: BLE001 - no key, no network
            raise no(QuickError(f"Модель не відповіла: {str(e)[:160]}"), 502) from None

    @r.post("/shot/copy", status_code=204)
    async def shot_copy(body: WordsIn) -> None:
        await off(shot.copy_text, body.text)

    @r.delete("/shot", status_code=204)
    async def shot_close() -> None:
        isle.shots.close()

    # ---- recording of the screen ----

    @r.get("/rec")
    async def rec() -> dict[str, Any] | None:
        return isle.rec.now

    @r.post("/rec/start")
    async def rec_start(body: RecIn) -> dict[str, Any]:
        return await off(isle.rec.start, body.sound)

    @r.post("/rec/stop")
    async def rec_stop() -> dict[str, Any]:
        done = await off(isle.rec.stop)
        isle.shots.made.add(done["path"])
        return done

    # ---- text and copies ----

    @r.post("/plain")
    async def plain() -> dict[str, str]:
        return {"text": await off(isle.plain)}

    @r.get("/clip/last")
    async def last() -> dict[str, str]:
        x = next((c for c in sorted(isle.quick.clips.find(), key=lambda c: -c["at"]) if c["kind"] == "text"), None)
        return {"text": isle.quick.clips.get(x["id"])["text"] if x else ""}

    @r.post("/clip/{cid}/copy", status_code=204)
    async def copy(cid: int) -> None:
        await off(isle.copy, cid)

    @r.post("/text")
    async def rewrite(body: TextIn) -> dict[str, str]:
        try:
            return {"text": await rewriting.rewrite(await asyncio.to_thread(model), body.text, body.do)}
        except QuickError as e:
            raise no(e) from None
        except Exception as e:  # noqa: BLE001 - no key, no network: a sentence instead of a stack
            raise no(QuickError(f"Модель не відповіла: {str(e)[:200]}"), 502) from None

    # ---- the shelf and the downloads ----

    @r.get("/shelf")
    async def shelf() -> list[dict[str, Any]]:
        return await off(isle.shelf.list)

    @r.post("/shelf", status_code=201)
    async def put(request: Request, name: str) -> dict[str, bool]:
        """The file itself is the body."""
        tmp = isle.shelf.coming()
        try:
            with tmp.open("wb") as f:
                await _body(request, MAX_FILE, f.write)
            await off(isle.shelf.arrived, tmp, name[:300])
        except QuickError as e:
            raise no(e) from None
        finally:
            tmp.unlink(missing_ok=True)
        return {"ok": True}

    @r.post("/shelf/take", status_code=204)
    async def take(body: FileIn) -> None:
        await off(lambda: isle.shelf.take(isle.file(body)))

    @r.post("/shelf/copy", status_code=204)
    async def shelf_copy() -> None:
        files = [str(p) for p in isle.shelf.files()]
        if files and win.IS_WIN:
            await off(win.set_clipboard, lambda: win.put_files(files))

    @r.get("/shelf/{fid}")
    async def get(fid: str) -> FileResponse:
        return FileResponse(await off(isle.shelf.get, fid), filename=fid, media_type="application/octet-stream")

    @r.delete("/shelf/{fid}", status_code=204)
    async def drop(fid: str) -> None:
        await off(isle.shelf.drop, fid)

    @r.get("/downloads")
    async def downloads() -> dict[str, Any]:
        return await off(isle.downloads.look)

    @r.post("/show", status_code=204)
    async def show(body: FileIn) -> None:
        p = await off(isle.file, body)
        if win.IS_WIN:
            await off(win.show_file, str(p))

    return r
