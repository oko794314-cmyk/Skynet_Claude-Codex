"""/ears/... for the window: turn listening on and off, follow the words, open the saved recordings."""

from __future__ import annotations

import asyncio
import json
import logging
import secrets
import shutil
import tempfile
from pathlib import Path
from typing import Any

from fastapi import APIRouter, HTTPException, Request, WebSocket, WebSocketDisconnect
from fastapi.responses import PlainTextResponse, StreamingResponse
from pydantic import BaseModel, Field

from .engine import JOBS, STRANGE, Ears
from .library import clock
from .media import SOUND, VIDEO, is_link
from .mine import NEED
from .notes import plain
from .phrases import plain as command
from .phrases import verdict

log = logging.getLogger(__name__)
MAX_FILE = 3 * 2**30
SPARE = 500 * 2**20


class LinkIn(BaseModel):
    source: str = Field(min_length=4, max_length=2000)


class RecordIn(BaseModel):
    title: str = Field(min_length=1, max_length=120)


def no(text: str, code: int = 400) -> HTTPException:
    return HTTPException(code, {"message": text[:1].upper() + text[1:]})


def ears_router(ears: Ears, token: str = "") -> APIRouter:
    r = APIRouter(prefix="/ears")

    def saved(rid: str) -> dict[str, Any]:
        try:
            return ears.library.get(rid)
        except KeyError:
            raise no("запису немає", 404) from None

    @r.get("")
    async def state() -> dict[str, Any]:
        return ears.state()

    @r.put("/set")
    async def choose(body: dict[str, Any]) -> dict[str, Any]:
        try:
            await ears.choose(**body)
        except (ValueError, TypeError) as e:
            raise no(str(e)) from None
        return ears.state()

    @r.post("/on/{job}")
    async def on(job: str) -> dict[str, Any]:
        if job not in JOBS:
            raise no("немає такої дії", 404)
        try:
            await ears.start(job)
        except RuntimeError as e:
            raise no(str(e)) from None
        return ears.state()

    @r.post("/off/{job}")
    async def off(job: str) -> dict[str, Any]:
        rec = await ears.stop(job)
        if rec:
            ears.sum_up_later(rec["id"])
        return {**ears.state(), "saved": rec["id"] if rec else ""}

    @r.get("/events")
    async def events(request: Request) -> StreamingResponse:
        q: asyncio.Queue[dict[str, Any]] = asyncio.Queue(maxsize=300)

        def listener(ev: dict[str, Any]) -> None:
            if not q.full():
                q.put_nowait(ev)

        ears.subscribe(listener)

        async def stream() -> Any:
            try:
                yield f"event: state\ndata: {json.dumps(ears.state(), ensure_ascii=False)}\n\n"
                while not await request.is_disconnected():
                    try:
                        ev = await asyncio.wait_for(q.get(), 15)
                    except asyncio.TimeoutError:
                        yield ": ping\n\n"
                        continue
                    yield f"event: {ev['type']}\ndata: {json.dumps(ev, ensure_ascii=False)}\n\n"
            finally:
                ears.unsubscribe(listener)

        return StreamingResponse(stream(), media_type="text/event-stream", headers={"Cache-Control": "no-store"})

    @r.post("/model", status_code=202)
    async def model() -> dict[str, bool]:
        ears._go(ears.prepare())
        return {"ok": True}

    @r.delete("/me", status_code=204)
    async def forget() -> None:
        ears.forget_me()

    @r.websocket("/mic")
    async def mic(ws: WebSocket) -> None:
        """The window's microphone. In: {"token"}, then Int16 PCM 16 kHz mono, then {"type": "end"}.
        Out: {"type": "words", "text", "final", "command"} while the person speaks, then {"type": "end"}; or {"type": "error"}."""
        await _line(ws, lambda put: ears.mic(lambda: put({"type": "stranger", "message": STRANGE})), lambda text, final: {"type": "words", "text": text, "final": final, "command": final and bool(command(text))})

    @r.websocket("/yes")
    async def yes(ws: WebSocket) -> None:
        """The same, but out comes only {"type": "answer", "yes"}, when the person allowed or refused aloud."""
        await _line(ws, lambda put: ears.yes(), lambda text, final: {"type": "answer", "yes": v == "yes"} if final and (v := verdict(text)) else None)

    @r.websocket("/learn")
    async def learn(ws: WebSocket) -> None:
        """Out: {"type": "learn", "what": "got" | "short" | "other" | "done", "have", "need"}."""
        def news(what: str, have: int) -> dict[str, Any]:
            if what == "done":
                ears.watch_for_phrase()
                ears._tell()
            return {"type": "learn", "what": what, "have": have, "need": NEED}

        await _line(ws, lambda put: ears.lesson(), news)

    @r.websocket("/phrase")
    async def phrase(ws: WebSocket) -> None:
        """Out: {"type": "phrase", "what": "short" | "long" | "other" | "unlike" | "got" | "done", "text"}."""
        def news(what: str, text: str) -> dict[str, Any]:
            if what in ("got", "done"):
                ears._go(ears.phrase_taken())
            return {"type": "phrase", "what": what, "text": text}

        await _line(ws, lambda put: ears.take_phrase(), news)

    @r.delete("/phrase", status_code=204)
    async def forget_phrase() -> None:
        ears.forget_phrase()

    async def _line(ws: WebSocket, open_ear: Any, news: Any) -> None:
        await ws.accept()
        words: asyncio.Queue[dict[str, Any]] = asyncio.Queue()
        try:
            first = json.loads(await asyncio.wait_for(ws.receive_text(), 10))
            if token and not secrets.compare_digest(str(first.get("token", "")), token):
                await ws.close(code=1008)
                return
        except Exception:  # noqa: BLE001 - not our window
            await ws.close(code=1008)
            return

        ear: Any = None
        early: list[bytes | None] = []  # said while the models were getting ready; None is the end

        async def listen() -> None:
            nonlocal ear
            try:
                got = await open_ear(words.put_nowait)
                for pcm in early:
                    got.feed(pcm) if pcm is not None else got.finish()
                early.clear()
                ear = got
                await ear.run(lambda *x: words.put_nowait(ev) if (ev := news(*x)) else None)
                words.put_nowait({"type": "end"})
            except RuntimeError as e:
                words.put_nowait({"type": "error", "message": str(e)[:1].upper() + str(e)[1:]})
            except Exception as e:  # noqa: BLE001
                log.exception("microphone")
                words.put_nowait({"type": "error", "message": f"Розпізнавання зупинилось: {type(e).__name__}"})

        async def tell() -> None:
            while True:
                ev = await words.get()
                await ws.send_text(json.dumps(ev, ensure_ascii=False))
                if ev["type"] in ("end", "error"):
                    return

        async def take() -> None:
            while (m := await ws.receive())["type"] != "websocket.disconnect":
                # read all the time: a line nobody reads is taken for a dead one and cut in 40 s
                if ear is None:
                    early.append(m.get("bytes") or None)
                    if len(early) > 2000:  # two minutes: what was said first is of no use any more
                        del early[:500]
                elif m.get("bytes"):
                    ear.feed(m["bytes"])
                else:
                    ear.finish()

        ears.window += 1
        jobs = [asyncio.create_task(f()) for f in (tell, take, listen)]
        try:
            await asyncio.wait(jobs[:2], return_when=asyncio.FIRST_COMPLETED)
        finally:
            for j in jobs:
                j.cancel()
            await asyncio.gather(*jobs, return_exceptions=True)
            ears.window -= 1
        if jobs[0].done() and not jobs[0].cancelled():
            try:
                await ws.close()
            except (RuntimeError, WebSocketDisconnect):  # the window has already gone
                pass

    # ---- files and links ----

    async def work(source: str, title: str, folder: Path | None) -> None:
        try:
            await ears.take(source, title)
        except asyncio.CancelledError:
            pass
        except RuntimeError as e:
            ears.error = str(e)[:1].upper() + str(e)[1:]
            ears._tell()
        except Exception as e:  # noqa: BLE001
            log.exception("file failed")
            ears.error = f"Файл не розібрався: {type(e).__name__}"
            ears._tell()
        finally:
            if folder:
                await asyncio.to_thread(shutil.rmtree, folder, True)

    @r.post("/link", status_code=202)
    async def link(body: LinkIn) -> dict[str, bool]:
        if not is_link(body.source):
            raise no("це не посилання")
        if ears.job:
            raise no("я ще розбираю попередній файл", 409)
        ears.error = ""
        ears._go(work(body.source, "", None))
        return {"ok": True}

    @r.post("/file", status_code=202)
    async def file(request: Request, name: str) -> dict[str, bool]:
        """The body is the file itself; it lies in a temporary folder only while it is being read."""
        if Path(name).suffix.lower() not in SOUND | VIDEO:
            raise no("це не відео й не звук")
        if ears.job:
            raise no("я ще розбираю попередній файл", 409)
        size = int(request.headers.get("content-length") or 0)
        folder = Path(tempfile.mkdtemp(prefix="sky-file-"))
        try:
            if size > MAX_FILE:
                raise no("файл більший за 3 ГБ")
            if shutil.disk_usage(folder).free < size + SPARE:
                raise no("на диску замало місця для цього файлу")
            path, got = folder / f"media{Path(name).suffix.lower()}", 0
            with path.open("wb") as f:
                async for part in request.stream():
                    got += len(part)
                    if got > MAX_FILE:
                        raise no("файл більший за 3 ГБ")
                    await asyncio.to_thread(f.write, part)
        except BaseException:
            shutil.rmtree(folder, ignore_errors=True)
            raise
        ears.error = ""
        ears._go(work(str(path), Path(name).stem, folder))
        return {"ok": True}

    @r.post("/file/cancel", status_code=204)
    async def cancel() -> None:
        ears.cancel_file()

    # ---- saved recordings ----

    @r.get("/records")
    async def records() -> list[dict[str, Any]]:
        now = (ears.record or {}).get("id")
        return [x for x in await asyncio.to_thread(ears.library.list) if x["id"] != now]

    @r.get("/records/{rid}")
    async def one(rid: str) -> dict[str, Any]:
        return {**saved(rid), "lines": ears.library.lines(rid)}

    @r.get("/records/{rid}/text")
    async def text(rid: str) -> PlainTextResponse:
        rec = saved(rid)
        top = f"{rec['title']}\n{clock(rec['seconds'])}\n\n" + (plain(rec["summary"]) + "\n\n---\n\n" if rec["summary"] else "")
        return PlainTextResponse(top + ears.library.text(rid))

    @r.patch("/records/{rid}")
    async def rename(rid: str, body: RecordIn) -> dict[str, Any]:
        saved(rid)
        return ears.library.change(rid, title=body.title.strip())

    @r.delete("/records/{rid}", status_code=204)
    async def delete(rid: str) -> None:
        saved(rid)
        if ears.record and ears.record["id"] == rid:
            raise no("цей запис ще триває", 409)
        ears.library.delete(rid)

    @r.post("/records/{rid}/summary", status_code=202)
    async def again(rid: str) -> dict[str, bool]:
        if saved(rid)["state"] != "thinking" or not ears._tasks:
            ears.sum_up_later(rid)
        return {"ok": True}

    return r
