"""/quick/... for the small window over all programs (desktop/ui/quick.html) and for its settings."""

from __future__ import annotations

import asyncio
import re
from typing import Any

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field

from ..scenarios.runner import ScenarioRunner
from ..scenarios.types import AppError
from . import mine, text, win
from .recipe import RECIPES, short
from .service import MODES, Quick
from .win import QuickError


class RewriteIn(BaseModel):
    do: str
    wish: str = Field(default="", max_length=1000)


class PasteIn(BaseModel):
    text: str | None = Field(default=None, max_length=200_000)
    clip: int | None = None
    plain: bool = False


class DoIn(BaseModel):
    do: str = Field(max_length=60)


class PinIn(BaseModel):
    pin: bool


class RecipeIn(BaseModel):
    phrase: str = Field(min_length=1, max_length=100)


def quick_router(q: Quick, runner: ScenarioRunner) -> APIRouter:
    r = APIRouter(prefix="/quick")

    def no(e: Exception, code: int = 400) -> HTTPException:
        return HTTPException(code, {"message": str(e)})

    async def off(fn: Any, *args: Any) -> Any:
        """In a thread: the clipboard and the keys take their time."""
        try:
            return await asyncio.to_thread(fn, *args)
        except QuickError as e:
            raise no(e) from None

    @r.get("/settings")
    async def settings() -> dict[str, Any]:
        return q.settings()

    @r.put("/settings")
    async def change(body: dict[str, Any]) -> dict[str, Any]:
        return await off(q.change, body)

    @r.post("/open/{mode}")
    async def open_(mode: str) -> dict[str, bool]:
        await off(q.open, mode)
        return {"ok": True}

    @r.get("/now/{mode}")
    async def now(mode: str) -> dict[str, Any]:
        if mode not in MODES:
            raise no(QuickError("Такої дії немає"), 404)
        return await off(q.payload, mode)

    @r.post("/text")
    async def rewrite(body: RewriteIn) -> dict[str, str]:
        try:
            return {"text": await text.rewrite(await asyncio.to_thread(q.model), q.now.get("text", ""), body.do, body.wish)}
        except QuickError as e:
            raise no(e) from None
        except Exception as e:  # noqa: BLE001 - no key, no network: a sentence instead of a stack
            raise no(QuickError(f"Модель не відповіла: {str(e)[:200]}"), 502) from None

    @r.post("/paste")
    async def paste(body: PasteIn) -> dict[str, bool]:
        """ok false: the window did not come back to the front, the result lies on the clipboard."""
        if body.clip is not None:
            return {"ok": await off(q.paste_clip, body.clip, body.plain)}
        return {"ok": await off(q.paste_text, body.text or "")}

    @r.post("/copy")
    async def copy(body: PasteIn) -> dict[str, bool]:
        if win.IS_WIN:
            await off(win.set_clipboard, lambda: win.put_text(body.text or ""))
        return {"ok": win.IS_WIN}

    # ---- files ----

    @r.post("/files", status_code=202)
    async def files(body: DoIn) -> dict[str, Any]:
        return await off(q.convert, body.do)

    @r.get("/files")
    async def job() -> dict[str, Any]:
        return q.job or {"state": "none", "files": []}

    @r.post("/files/cancel", status_code=204)
    async def cancel() -> None:
        q.cancel()

    @r.post("/files/show", status_code=204)
    async def show() -> None:
        await off(q.show)

    # ---- what was copied ----

    @r.get("/clips")
    async def clips(find: str = "") -> list[dict[str, Any]]:
        return q.clips.find(find[:200])

    @r.patch("/clips/{cid}")
    async def pin(cid: int, body: PinIn) -> dict[str, bool]:
        return {"ok": q.clips.pin(cid, body.pin)}

    @r.delete("/clips/{cid}", status_code=204)
    async def forget(cid: int) -> None:
        q.clips.forget(cid)

    @r.delete("/clips", status_code=204)
    async def forget_all() -> None:
        q.clips.forget()

    # ---- the ring, the line ----

    @r.post("/press")
    async def press(body: DoIn) -> dict[str, Any]:
        return await off(q.press, body.do)

    @r.get("/live")
    async def live() -> dict[str, Any]:
        """The open menu asks again and again while a scenario runs."""
        return {"live": q.live()}

    @r.post("/sounds")
    async def add_sound(request: Request, name: str = "") -> dict[str, str]:
        """The file itself is the body."""
        if q.sounds is None:
            raise no(QuickError("Немає куди зберегти"))
        data = bytearray()
        async for part in request.stream():
            data += part
            if len(data) > mine.SOUND_BYTES:
                raise no(QuickError("Файл має бути до 10 МБ"))
        return {"sound": await off(mine.save_sound, q.sounds, name[:200], bytes(data))}

    @r.get("/sounds/{name}")
    async def sound(name: str) -> FileResponse:
        if q.sounds is None:
            raise no(QuickError("Цього звуку вже немає"), 404)
        p = await off(mine.sound_file, q.sounds, name)
        return FileResponse(p, media_type=mine.AUDIO[p.suffix])

    @r.post("/fire")
    async def fire(body: DoIn) -> dict[str, Any]:
        return await off(q.fire, body.do)

    @r.post("/pause/{on}", status_code=204)
    async def pause(on: bool) -> None:
        """While a new button is being chosen the old ones stay quiet."""
        await off(q.pause, on)

    @r.post("/count")
    async def count(body: PasteIn) -> dict[str, str]:
        """«230 × 7» while it is being typed: an answer without a model, or nothing."""
        from skynet.tools import sysinfo

        t = re.sub(r"скільки буде|порахуй|сколько будет|=|\?", " ", (body.text or "").lower())
        t = " ".join(re.sub(r"(\d)\s*[xх×]\s*(?=\d)", r"\1*", t).replace("÷", "/").replace("−", "-").split())
        if not re.search(r"\d\s*[-+*/^%]", t) or re.search(r"[^\d\s.,+\-*/^%()а-яіїє]", t) or len(t) > 120:
            return {"said": ""}
        try:
            return {"said": sysinfo.fmt_num(sysinfo.safe_eval(t))}
        except Exception:  # noqa: BLE001 - not an expression yet
            return {"said": ""}

    # ---- a done task as a command ----

    @r.post("/recipes/{run}")
    async def keep(run: str, body: RecipeIn) -> dict[str, Any]:
        rec = RECIPES.get(run)
        if rec is None:
            raise no(QuickError("Я вже не пам'ятаю кроків цієї задачі. Повтори її, і збережемо"), 404)
        phrase = " ".join(body.phrase.split())
        name = base = phrase[:1].upper() + phrase[1:60]
        have, n = {s["name"].strip().lower() for s in runner.service.list()}, 2
        while name.lower() in have:  # another command with this name keeps its own steps
            name, n = f"{base} ({n})", n + 1
        try:
            sc, _ = runner.save_steps(name, rec["steps"], [phrase], "Запустив: " + ", ".join(short(s) for s in rec["steps"]) + ".", exact=True)
        except AppError as e:
            raise no(QuickError(e.message)) from None
        return {"id": sc["id"], "name": sc["name"], "phrase": phrase}

    # ---- events of the PC, for the form in «Сценарії» ----

    @r.get("/running")
    async def running() -> list[str]:
        """Programs with a window, to pick from."""
        if not win.IS_WIN:
            return []
        from skynet.tools import windows

        found = await asyncio.to_thread(windows.windows)
        return sorted({p.removesuffix(".exe") for _, _, p in found if p}, key=str.lower)

    return r
