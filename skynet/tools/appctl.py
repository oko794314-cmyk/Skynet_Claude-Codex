"""The SkyNet window itself: modes, tabs, colour, timer, the person's notes. The agent queues a command, the window runs it
and reports what really happened, so «зроблено» means it is visible in the app.

The window listens on one long request (GET /ui/feed): commands for it and, from `ACTIVITY`, what the agent is doing.
It also reports what the person has open (`CONTEXT`), so the agent knows it before it answers."""
from __future__ import annotations

import asyncio
import colorsys
import difflib
import re
import threading
import time
import uuid
from collections import deque
from typing import Any

from .base import FREE, ToolError, tool, section

section(__name__, "app")

HUES = {"син": 220, "блакит": 200, "бірюз": 180, "зелен": 135, "салатов": 95, "жовт": 48, "золот": 42, "помаранч": 26,
        "оранж": 26, "червон": 2, "малинов": 345, "рожев": 328, "фіолет": 265, "пурпур": 290, "blue": 220, "cyan": 190,
        "teal": 175, "green": 135, "yellow": 48, "orange": 26, "red": 2, "pink": 328, "purple": 265, "violet": 265}

_queue: list[dict[str, Any]] = []
_waiting: dict[str, asyncio.Future] = {}
_lock = threading.Lock()
ACTIVITY: deque[dict[str, Any]] = deque(maxlen=400)  # what the agent does, for every tab of the window
_seq = 0
_sleepers: set[tuple[asyncio.AbstractEventLoop, asyncio.Event]] = set()
CONTEXT: dict[str, Any] = {}  # what the window last said about itself: tab, mode, list of modes


def take() -> list[dict[str, Any]]:
    """The window collects what is queued; each command is handed out once."""
    with _lock:
        items = _queue[:]
        _queue.clear()
    return items


def _wake() -> None:
    for loop, ev in list(_sleepers):
        try:
            loop.call_soon_threadsafe(ev.set)
        except RuntimeError:  # that loop is closed
            _sleepers.discard((loop, ev))


def _put(item: dict[str, Any]) -> None:
    with _lock:
        _queue.append(item)
    _wake()


def note_activity(run: str, kind: str, data: dict[str, Any]) -> None:
    """One step of a run (or a message for the person) for the window's island. Safe from any thread."""
    global _seq
    with _lock:
        _seq += 1
        ACTIVITY.append({"seq": _seq, "run": run, "kind": kind, "data": data, "at": int(time.time() * 1000)})
    _wake()


def tell(kind: str, data: dict[str, Any]) -> None:
    """News for the window that needs no answer: «план змінився»."""
    note_activity("", kind, data)


async def feed(after: int, wait: float) -> dict[str, Any]:
    """Commands and activity newer than `after`; waits until there is something. `after=-1`: a window that has just
    opened gets at once the tasks that are still running, not old news."""
    ev = asyncio.Event()
    me = (asyncio.get_running_loop(), ev)
    _sleepers.add(me)
    try:
        end = time.monotonic() + wait
        while True:
            ev.clear()
            with _lock:
                fresh = after < 0 or after > _seq  # the window has just opened, or the core was restarted
                if fresh:
                    over = {a["run"] for a in ACTIVITY if a["kind"] == "run.status" and a["data"].get("status") != "running"}
                    news = [a for a in ACTIVITY if a["run"] and a["run"] not in over]
                else:
                    news = [a for a in ACTIVITY if a["seq"] > after]
                seq = _seq
            commands = take()
            left = end - time.monotonic()
            if commands or news or fresh or left <= 0:
                return {"commands": commands, "activity": news, "seq": seq}
            try:
                await asyncio.wait_for(ev.wait(), left)
            except asyncio.TimeoutError:
                pass
    finally:
        _sleepers.discard(me)


def listening() -> bool:
    """Is a window waiting for news right now."""
    return bool(_sleepers)


def window_note() -> str:
    """What the person sees in SkyNet now, for the model."""
    if not CONTEXT.get("tab"):
        return ""
    mode = f", режим «{CONTEXT['mode']}»" if CONTEXT.get("mode") else ""
    music = f", грає «{CONTEXT['music']}»" if CONTEXT.get("music") else ""
    talk = ("\n[Це голосова розмова: відповідай коротко, для слуху. Людина прощається чи хоче закінчити її: app_control talk_end]"
            if CONTEXT.get("talk") else "")
    return f"\n[У вікні SkyNet відкрито «{CONTEXT['tab']}»{mode}{music}]{talk}"


# ---- modes said in words --------------------------------------------------------

ON = r"(?:увімкни|ввімкни|вмикай|включи|включай|врубай|запусти|постав|активуй|перейди (?:в|у|на)|перемкни на|зроби)"
OFF = r"(?:вимкни|виключи|вируби|вийди з|закінчи|прибери)"
SAID = {"game": ("гра", "гри", "ігровий", "геймінг", "йду грати", "іду грати"), "work": ("робота", "роботи", "робочий", "йду працювати"),
        "study": ("навчання", "навчальний", "йду вчитися", "йду вчитись"), "film": ("кіно", "фільм", "дивимось кіно"),
        "night": ("ніч", "нічний", "сон", "сну"), "chill": ("чіл", "чил", "відпочинок", "відпочинку"), "call": ("дзвінок", "дзвінка"),
        "stream": ("стрім", "стріму"), "sport": ("спорт", "тренування", "спортивний"), "read": ("читання",)}


def known_modes() -> list[dict[str, str]]:
    return [m for m in CONTEXT.get("modes") or [] if m.get("id") and m.get("name")]


def find_mode(said: str) -> dict[str, str] | None:
    """The window's mode by its name in any form: «гри», «ігровий», «Малювання»."""
    w = " ".join(said.lower().replace("’", "'").split()).strip(" .!«»\"")
    w = re.sub(r"^режим\w*\s+|\s+режим\w*$", "", w)
    if not w:
        return None
    modes = known_modes()
    for m in modes:
        if w in (m["name"].lower(), m["id"].lower()):
            return m
    for m in modes:
        if w in SAID.get(m["id"], ()):
            return m
    near = [(difflib.SequenceMatcher(None, w, m["name"].lower()).ratio(), m) for m in modes]
    best = max(near, key=lambda x: x[0], default=(0, None))
    return best[1] if best[0] >= 0.75 else None


def mode_command(text: str) -> dict[str, Any] | None:
    """«включи режим гри», «ігровий режим», «йду грати», «вимкни режим» as app_mode arguments; None when it is anything
    else. Only for modes the window really has."""
    t = " ".join(re.sub(r"^\s*(скайнет|skynet|скай)[\s,!.:-]*", "", text.lower().replace("’", "'")).split()).strip(" .!?")
    t = re.sub(r"\b(будь ласка|пліз|плз|мені|нам|мій)\b", " ", t)
    t = " ".join(t.split()).strip(" ,")
    if not known_modes():
        return None
    if re.fullmatch(rf"{OFF} (?:цей |поточний )?режим(?: .{{2,20}})?|{OFF} .{{2,20}} режим|звичайний режим", t):
        named = find_mode(re.sub(rf"^{OFF} ", "", t))
        return {"action": "off"} if named is None or not CONTEXT.get("mode") or named["name"] == CONTEXT["mode"] else None
    m = re.fullmatch(rf"(?:{ON} )?(режим .{{2,24}}|.{{2,24}} режим)", t)
    hit = find_mode(m[1]) if m else next((x for x in known_modes() if any(" " in p and p == t for p in SAID.get(x["id"], ()))), None)
    return {"action": "on", "name": hit["name"]} if hit else None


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
    _put(item)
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


SCENES = {"hory": "гори", "lis": "ліс", "more": "море", "siayvo": "сяйво", "misto": "місто", "nich": "ніч", "dyuny": "дюни", "snih": "сніг"}


def _scene(value: str) -> str:
    low = value.strip().lower()
    hit = next((k for k, n in SCENES.items() if low == k or n[:4] in low), None)
    if hit is None:
        raise ToolError(f"фону «{value}» немає. Є: {', '.join(SCENES.values())}")
    return hit


@tool("app_control", "Керувати самим застосунком SkyNet: state (що відкрито), open_tab, color, scene (фон), timer, quiet (тиша), "
      "run_scenario, widget_add, widget_remove, widgets (Головна), talk_start, talk_end (голосова розмова), chat_new, chat_open, chat_rename; нотатки людини: note_write, note_read, note_list.",
      {"action": {"type": "string", "enum": ["state", "open_tab", "color", "scene", "timer", "quiet", "run_scenario", "widget_add", "widget_remove", "widgets",
                                             "talk_start", "talk_end", "chat_new", "chat_open", "chat_rename",
                                             "note_write", "note_read", "note_list"]},
       "value": {"type": "string", "description": "вкладка (Ранок, Музика…) чи сторінка налаштувань (Налаштування: Голос); колір; фон (гори, ліс, море, сяйво, місто, ніч, "
                                                  "дюни, сніг); хвилини (0 = вимкнути); назва сценарію, віджета чи чату"},
       "target": {"type": "string", "description": "color: accent|background"},
       "folder": {"type": "string", "description": "назва нотатки"}, "text": {"type": "string", "maxLength": 5000},
       "new": {"type": "boolean", "description": "створити нову нотатку"}},
      ["action"], level=FREE, timeout=15)
async def app_control(action: str, value: str = "", target: str = "accent", folder: str = "", text: str = "",
                      new: bool = False) -> str:
    if action == "color":
        return await ask_window("app.color", {"target": target, "hue": hue_of(value)})
    if action == "open_tab":
        return await ask_window("app.open", {"tab": value.strip().lower()})
    if action == "scene":
        return await ask_window("app.scene", {"name": _scene(value)})
    if action in ("timer", "quiet"):
        m = re.search(r"\d+(?:[.,]\d+)?", value)
        if not m:
            raise ToolError("скажи, на скільки хвилин (0 = вимкнути)")
        return await ask_window(f"app.{action}", {"minutes": min(1440.0, float(m[0].replace(",", ".")))})
    if action.startswith("widget"):
        return await ask_window("home.widgets", {"action": {"widget_add": "add", "widget_remove": "remove"}.get(action, "list"), "name": value})
    if action in ("talk_start", "talk_end"):
        return await ask_window("app.talk", {"on": action == "talk_start"})
    if action.startswith("chat_"):
        if action != "chat_new" and not value.strip():
            raise ToolError("назви чат")
        return await ask_window(f"chat.{action[5:]}", {"name": value.strip()[:60]})
    if action == "run_scenario":
        return await ask_window("app.scenario", {"name": value})
    if action == "state":
        return await ask_window("app.state", {})
    if action == "note_write":
        if not text.strip():
            raise ToolError("порожня нотатка")
        return await ask_window("notes.write", {"folder": folder, "title": folder, "text": text.strip(),
                                                "mode": "new" if new else "append"})
    if action == "note_read":
        return await ask_window("notes.read", {"folder": folder})
    return await ask_window("notes.list", {})


CHANGED_AT = 0.0  # when settings were last changed by the agent: «поверни як було» right after it means them


@tool("app_settings", "Будь-яке налаштування вікна SkyNet: list (query: знайти назву й можливі значення), set (items), "
      "undo (повернути, як було до останньої зміни). Дозволи, теки, ключі, акаунт і чи показувати острівець міняє лише людина: про острівець поясни, де це.",
      {"action": {"type": "string", "enum": ["list", "set", "undo"]}, "query": {"type": "string", "maxLength": 60},
       "items": {"type": "array", "items": {"type": "object", "properties": {
           "key": {"type": "string", "description": "назва по-людськи: Розмір усього, Анімації, Панель справа, Голос Скайнета, Читати відповіді вголос, Тихі години з, "
                                                    "Погода в острівці, Затемнення фону, Як Скайнет говорить…"},
           "value": {"type": "string", "description": "значення словами: так/ні, 110, +10, більше, жіночий, 22:00"}}, "required": ["key", "value"]}}},
      ["action"], level=FREE, timeout=15)
async def app_settings(action: str, query: str = "", items: list | None = None) -> str:
    global CHANGED_AT
    if action == "list":
        return await ask_window("set.list", {"query": query})
    if action == "undo":
        out = await ask_window("set.undo", {})
        CHANGED_AT = 0.0
        return out
    clean = [{"key": str(i["key"])[:60], "value": str(i.get("value", ""))[:1500]} for i in items or [] if isinstance(i, dict) and i.get("key")]
    if not clean:
        raise ToolError("скажи, що змінити: items [{key, value}]")
    out = await ask_window("set.put", {"items": clean[:20]})
    CHANGED_AT = time.monotonic()
    return out


def undo_command(text: str) -> bool:
    """«Поверни як було» within ten minutes after the agent changed settings."""
    t = " ".join(re.sub(r"^\s*(скайнет|skynet|скай)[\s,!.:-]*", "", text.lower()).split()).strip(" .!?")
    return bool(CHANGED_AT) and time.monotonic() - CHANGED_AT < 600 and bool(
        re.fullmatch(r"(?:ні,? )?(?:поверни|верни|зроби)(?: все| усе| назад)? як було|поверни назад|верни назад|скасуй(?: це| зміни)?|відміни(?: це| зміни)?", t))


@tool("app_mode", "Режими SkyNet (Робота, Гра, Чіл, Ніч, Навчання, Кіно…): on (name) увімкнути, off вимкнути, list, "
      "save (name і що змінити) створити чи налаштувати.",
      {"action": {"type": "string", "enum": ["on", "off", "list", "save"]}, "name": {"type": "string", "maxLength": 14},
       "volume": {"type": "integer", "minimum": 0, "maximum": 100}, "warmth": {"type": "integer", "minimum": 0, "maximum": 100},
       "quiet": {"type": "boolean"}, "music": {"type": "boolean"}, "scene": {"type": "string"},
       "apps": {"type": "array", "items": {"type": "string"}, "description": "програми, які відкрити"},
       "timer": {"type": "integer", "minimum": 0, "maximum": 600},
       "more": {"type": "object", "description": "інші поля режиму, назви полів показує list"}}, ["action"], level=FREE, timeout=15)
async def app_mode(action: str, name: str = "", volume: int | None = None, warmth: int | None = None, quiet: bool | None = None,
                   music: bool | None = None, scene: str = "", apps: list | None = None, timer: int | None = None,
                   more: dict | None = None) -> str:
    if action in ("list", "off"):
        return await ask_window(f"mode.{action}", {})
    if not name.strip():
        raise ToolError("назви режим")
    hit = find_mode(name)
    if action == "on":
        if hit is None and known_modes():
            raise ToolError(f"режиму «{name}» немає. Є: {', '.join(m['name'] for m in known_modes())}. Новий: action=save")
        return await ask_window("mode.on", {"id": hit["id"] if hit else "", "name": name})
    want = {"volume": volume, "warmth": warmth, "quiet": quiet, "music": music, "timer": timer,
            "scene": _scene(scene) if scene else None, "apps": [str(a) for a in apps] if apps is not None else None, "more": more or None}
    return await ask_window("mode.save", {"id": hit["id"] if hit else "", "name": name.strip(),
                                          "set": {k: v for k, v in want.items() if v is not None}})
