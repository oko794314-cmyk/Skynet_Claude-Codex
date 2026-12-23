"""A living connection to one MCP server.

Everything about a connection happens inside its own task: the MCP library opens and closes its pipes in the task that
created them, while installing, calling and switching off come from different web requests.
"""

from __future__ import annotations

import asyncio
import logging
from contextlib import AsyncExitStack
from typing import Any, Awaitable, Callable

from .runtime import child_env, ensure, which

log = logging.getLogger(__name__)
START_S = 90  # the first npx/uvx start downloads the server


class NeedLogin(Exception):
    """The server wants the person to sign in, and nobody pressed «Увійти»."""


def reason(e: BaseException) -> str:
    """The first real error inside exception groups, in one line."""
    while isinstance(e, BaseExceptionGroup) and e.exceptions:
        e = e.exceptions[0]
    if isinstance(e, asyncio.TimeoutError):
        return "сервер не відповів вчасно"
    if isinstance(e, FileNotFoundError):
        return f"немає програми: {e.filename or e}"
    code = getattr(getattr(e, "response", None), "status_code", None)
    if code in (401, 403):
        return f"сервер не прийняв ключ ({code})"
    return f"{type(e).__name__}: {' '.join(str(e).split())[:240]}" if str(e) else type(e).__name__


def _find(e: BaseException, kind: type[BaseException]) -> bool:
    if isinstance(e, kind):
        return True
    if isinstance(e, BaseExceptionGroup) and any(_find(x, kind) for x in e.exceptions):
        return True
    return any(x is not None and _find(x, kind) for x in (e.__cause__, e.__context__))


class Link:
    """spec: {"command", "args", "env", "cwd"} for a program on this PC, or {"url", "headers", "transport"}."""

    def __init__(self, name: str, spec: dict[str, Any], oauth_store: Any = None,
                 open_url: Callable[[str], Awaitable[object]] | None = None):
        self.name, self.spec, self.oauth_store, self.open_url = name, spec, oauth_store, open_url
        self.session: Any = None
        self.tools: list[Any] = []
        self.on_tools: Callable[[], None] | None = None  # the server's list of tools changed
        self._task: asyncio.Task[None] | None = None
        self._stop = asyncio.Event()
        self._again = asyncio.Lock()

    @property
    def alive(self) -> bool:
        return self.session is not None and self._task is not None and not self._task.done()

    async def open(self, login: bool = False, wait: float = START_S) -> None:
        """login: the person is here and pressed the button, so a sign-in page may open."""
        await self.close()
        self._stop = asyncio.Event()
        ready: asyncio.Future[None] = asyncio.get_running_loop().create_future()
        self._task = asyncio.create_task(self._live(ready, login), name=f"mcp:{self.name}")
        try:
            await asyncio.wait_for(asyncio.shield(ready), 330 if login else wait)
        except BaseException:
            await self.close()
            raise

    async def close(self) -> None:
        self._stop.set()
        task, self._task, self.session = self._task, None, None
        if task is not None and not task.done():
            done, _ = await asyncio.wait({task}, timeout=8)
            if not done:
                task.cancel()
                await asyncio.wait({task}, timeout=5)

    async def call(self, tool: str, args: dict[str, Any], again: bool = False) -> Any:
        """again: calling twice does no harm (reading), so after a broken connection it is tried once more."""
        if not self.alive:
            await self._reopen()
        session = self.session
        try:
            return await self._race(session.call_tool(tool, args))
        except Exception:
            if self.alive or not again:
                raise
        await self._reopen()
        return await self._race(self.session.call_tool(tool, args))

    async def _race(self, coro: Any) -> Any:
        """A server that dies in the middle of a call must not leave the agent waiting."""
        work = asyncio.ensure_future(coro)
        try:
            await asyncio.wait({work, self._task}, return_when=asyncio.FIRST_COMPLETED)
            if not work.done():
                raise ConnectionError("сервер плагіна закрився посеред дії")
            return work.result()
        finally:
            work.cancel()

    async def _reopen(self) -> None:
        async with self._again:
            if not self.alive:
                await self.open()

    async def _transport(self, stack: AsyncExitStack, login: bool) -> tuple[Any, Any]:
        s = self.spec
        if s.get("url"):
            import httpx2

            auth = None
            if self.oauth_store is not None:
                from mcp.client.oauth import BrowserAuth

                async def page(url: str) -> object:
                    if not login:
                        raise NeedLogin(self.name)
                    return await self.open_url(url) if self.open_url else None

                auth = BrowserAuth("SkyNet", store=self.oauth_store, open_url=page)
            if s.get("transport") == "sse":
                from mcp.client.sse import sse_client

                return (await stack.enter_async_context(sse_client(s["url"], headers=s.get("headers") or None, auth=auth)))[:2]
            from mcp.client.streamable_http import streamable_http_client

            http = await stack.enter_async_context(httpx2.AsyncClient(
                headers=s.get("headers") or {}, auth=auth, follow_redirects=True, timeout=httpx2.Timeout(30, read=300)))
            return (await stack.enter_async_context(streamable_http_client(s["url"], http_client=http)))[:2]
        from mcp import StdioServerParameters
        from mcp.client.stdio import stdio_client

        await ensure(s["command"])
        params = StdioServerParameters(command=which(s["command"]) or s["command"], args=[str(a) for a in s.get("args") or []],
                                       env=child_env(s.get("env")), cwd=s.get("cwd"))
        return (await stack.enter_async_context(stdio_client(params)))[:2]

    async def _live(self, ready: asyncio.Future[None], login: bool) -> None:
        from mcp import ClientSession

        try:
            async with AsyncExitStack() as stack:
                read, write = await self._transport(stack, login)
                session = await stack.enter_async_context(ClientSession(read, write))
                await session.initialize()
                self.tools = await all_tools(session)
                self.session = session
                if not ready.done():
                    ready.set_result(None)
                await self._stop.wait()
        except asyncio.CancelledError:
            if not ready.done():
                ready.set_exception(ConnectionError("зупинено"))
                ready.exception()
            raise
        except BaseException as e:  # noqa: BLE001 - told to whoever is waiting, or logged when the server died later
            if not ready.done():
                ready.set_exception(NeedLogin(self.name) if _find(e, NeedLogin) else e if isinstance(e, Exception) else RuntimeError(reason(e)))
                ready.exception()
            else:
                log.warning("plugin %s: connection lost: %s", self.name, reason(e))
        finally:
            if self._task is asyncio.current_task():
                self.session = None


async def all_tools(session: Any) -> list[Any]:
    from mcp.types import PaginatedRequestParams

    out: list[Any] = []
    cursor = None
    for _ in range(20):
        page = await session.list_tools(params=PaginatedRequestParams(cursor=cursor) if cursor else None)
        out += page.tools
        cursor = getattr(page, "next_cursor", None)
        if not cursor:
            break
    return out


def _jpeg(raw: bytes) -> bytes | None:
    """The models get every picture as JPEG, at most 1600 px wide."""
    import io

    try:
        from PIL import Image

        im = Image.open(io.BytesIO(raw)).convert("RGB")
        im.thumbnail((1600, 1600))
        out = io.BytesIO()
        im.save(out, "JPEG", quality=82)
        return out.getvalue()
    except Exception:  # noqa: BLE001 - not a picture we can read
        return None


def result_of(result: Any) -> Any:
    """An MCP answer as text (and the first picture, when there is one)."""
    import base64
    import json

    parts, image = [], None
    for b in getattr(result, "content", None) or []:
        text = getattr(b, "text", None)
        res = getattr(b, "resource", None)
        if text is not None:
            parts.append(text)
        elif res is not None and getattr(res, "text", None) is not None:
            parts.append(res.text)
        elif getattr(b, "type", "") == "image" and image is None:
            image = _jpeg(base64.b64decode(b.data))
        else:
            parts.append(f"[{getattr(b, 'type', 'дані')}]")
    data = getattr(result, "structured_content", None)
    text = "\n".join(parts) or (json.dumps(data, ensure_ascii=False) if data else "")
    if getattr(result, "is_error", False):
        raise ValueError(text[:1500] or "сервер повернув помилку")
    return {"text": text or "зображення", "image": image} if image else text or "готово"
