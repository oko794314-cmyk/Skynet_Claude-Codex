"""The link with the browser the person already uses: the small extension in `extension/` connects here.

It listens on this computer only and accepts one origin, the extension's fixed id; a web page cannot forge that header.
Music commands for soundcloud.com tabs go through it, and the tab commands of the Chrome plugin (skynet_core/plug/native_chrome.py)."""
from __future__ import annotations

import asyncio
import itertools
import json
import logging
from pathlib import Path
from typing import Any

log = logging.getLogger(__name__)

PORT = 8797
EXTENSION_ID = "jcjechkneakcalhocccomghcjiffgmha"  # follows from "key" in extension/manifest.json
FOLDER = Path(__file__).resolve().parent.parent / "extension"
ORIGIN = f"chrome-extension://{EXTENSION_ID}"

_link: Any = None
_tabs = 0
_waiting: dict[int, asyncio.Future] = {}
_ids = itertools.count(1)
_problem = ""
on_link: Any = None  # called when the browser comes or goes (the Chrome plugin shows it)
_version = ""  # of the connected extension; the first one did not tell it


def state() -> dict[str, Any]:
    return {"connected": _link is not None, "tabs": _tabs if _link is not None else 0, "folder": str(FOLDER), "problem": _problem,
            "version": _version if _link is not None else ""}


async def _serve(ws: Any) -> None:
    global _link, _tabs, _version
    _version = ""
    old, _link = _link, ws  # a restarted extension replaces its old connection
    if old is not None:
        await old.close()
    try:
        async for raw in ws:
            try:
                m = json.loads(raw)
            except ValueError:
                continue
            if m.get("type") == "hello":
                _version = str(m.get("version") or "")[:20]
                _told()
            elif m.get("type") == "tabs":
                _tabs = int(m.get("count") or 0)
            elif m.get("type") == "result":
                fut = _waiting.get(m.get("id"))
                if fut is not None and not fut.done():
                    fut.set_result(m)
    finally:
        if _link is ws:
            _link, _tabs = None, 0
            _told()
            for fut in _waiting.values():
                if not fut.done():
                    fut.set_result({"ok": False, "code": "gone", "message": "браузер закрився"})


def _told() -> None:
    if on_link is not None:
        on_link()


async def ask(cmd: str, wait: float = 35, **args: Any) -> dict[str, Any]:
    """{"ok", "title", "artist", "playing"} or {"ok": False, "code", "message"}."""
    if _link is None:
        return {"ok": False, "code": "off", "message": "розширення не під'єднане"}
    n = next(_ids)
    fut = _waiting[n] = asyncio.get_running_loop().create_future()
    try:
        await _link.send(json.dumps({**args, "id": n, "cmd": cmd}))
        return await asyncio.wait_for(fut, wait)
    except asyncio.TimeoutError:
        return {"ok": False, "code": "silent", "message": "вкладка не відповіла"}
    except Exception as e:  # noqa: BLE001 - closed while sending
        return {"ok": False, "code": "gone", "message": f"зв'язок із браузером урвався ({type(e).__name__})"}
    finally:
        _waiting.pop(n, None)


async def run(port: int = PORT) -> None:
    """Listens until cancelled. A busy port is told in the Music tab, the rest of SkyNet works without it."""
    global _problem
    from websockets.asyncio.server import serve

    for pause in (0, 3, 10, 30, 60):  # the previous SkyNet may still be closing
        await asyncio.sleep(pause)
        try:
            async with serve(_serve, "127.0.0.1", port, origins=[ORIGIN], max_size=2_000_000):
                _problem = ""
                await asyncio.Future()
        except OSError as e:
            _problem = f"порт {port} зайнятий іншою програмою"
            log.warning("web bridge: %s", e)
