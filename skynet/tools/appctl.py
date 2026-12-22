"""The SkyNet window itself: theme colour, tabs, the person's notes. The agent queues a command, the window runs it
and reports what really happened, so «зроблено» means it is visible in the app."""
from __future__ import annotations

import asyncio
import colorsys
import re
import uuid
from typing import Any

from .base import FREE, ToolError, tool, section

section(__name__, "app")

HUES = {"син": 220, "блакит": 200, "бірюз": 180, "зелен": 135, "салатов": 95, "жовт": 48, "золот": 42, "помаранч": 26,
        "оранж": 26, "червон": 2, "малинов": 345, "рожев": 328, "фіолет": 265, "пурпур": 290, "blue": 220, "cyan": 190,
        "teal": 175, "green": 135, "yellow": 48, "orange": 26, "red": 2, "pink": 328, "purple": 265, "violet": 265}

_queue: list[dict[str, Any]] = []
_waiting: dict[str, asyncio.Future] = {}


def take() -> list[dict[str, Any]]:
    """The window collects what is queued; each command is handed out once."""
    items = _queue[:]
    _queue.clear()
    return items


def done(cid: str, result: dict[str, Any]) -> bool:
    fut = _waiting.get(cid)
    if fut is None or fut.done():
        return False
    fut.set_result(result)
    return True


def hue_of(value: str) -> int:
    low = value.strip().lower()
    m = re.fullmatch(r"#?([0-9a-f]{6})", low)
    if m:
        r, g, b = (int(m.group(1)[i:i + 2], 16) / 255 for i in (0, 2, 4))
        if max(r, g, b) != min(r, g, b):
            return round(colorsys.rgb_to_hls(r, g, b)[0] * 360) % 360
    for stem, hue in HUES.items():
        if stem in low:
            return hue
    raise ToolError(f"не знаю кольору «{value}»: назви синій, зелений, червоний… або #rrggbb (чорний і білий тема не вміє)")


async def ask_window(kind: str, args: dict[str, Any], wait: float = 8.0) -> str:
    cid = uuid.uuid4().hex[:10]
    item = {"id": cid, "kind": kind, "args": args}
    fut = _waiting[cid] = asyncio.get_running_loop().create_future()
    _queue.append(item)
    try:
        res = await asyncio.wait_for(asyncio.shield(fut), wait)
    except asyncio.TimeoutError:
        if item in _queue:  # never collected: nothing happened
            _queue.remove(item)
            raise ToolError("вікно SkyNet не відповідає: головне вікно застосунку має бути відкрите") from None
        return "не підтверджено: вікно прийняло команду, але не відповіло"
    finally:
        _waiting.pop(cid, None)
    message = str(res.get("message", ""))
    if not res.get("ok", True):
        raise ToolError(message or "вікно не виконало команду")
    if res.get("verified") is False:
        return f"{message} (не підтверджено)"
    return message or "готово"


@tool("app_control", "Керувати самим застосунком SkyNet. action: color (value колір, target accent|background), "
      "open_tab (value chat|notes|commands|plugins|settings|account), note_write (text, folder назва нотатки, "
      "new=true створити нову), note_read (folder), note_list.",
      {"action": {"type": "string", "enum": ["color", "open_tab", "note_write", "note_read", "note_list"]},
       "value": {"type": "string"}, "target": {"type": "string", "enum": ["accent", "background"]},
       "folder": {"type": "string"}, "text": {"type": "string", "maxLength": 5000}, "new": {"type": "boolean"}},
      ["action"], level=FREE, timeout=15)
async def app_control(action: str, value: str = "", target: str = "accent", folder: str = "", text: str = "",
                      new: bool = False) -> str:
    if action == "color":
        return await ask_window("app.color", {"target": target, "hue": hue_of(value)})
    if action == "open_tab":
        return await ask_window("app.open", {"tab": value.strip().lower()})
    if action == "note_write":
        if not text.strip():
            raise ToolError("порожня нотатка")
        return await ask_window("notes.write", {"folder": folder, "title": folder, "text": text.strip(),
                                                "mode": "new" if new else "append"})
    if action == "note_read":
        return await ask_window("notes.read", {"folder": folder})
    return await ask_window("notes.list", {})
