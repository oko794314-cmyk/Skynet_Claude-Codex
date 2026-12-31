"""The alarm clock of the computer. It is kept and rung by skynet_core/alarms.py; the server puts it into ALARMS."""
from __future__ import annotations

from datetime import datetime
from typing import Any

from .base import FREE, ToolError, section, tool
from .reminders import _say, parse_when

section(__name__, "time")

ALARMS: Any = None
DAYS = ["пн", "вт", "ср", "чт", "пт", "сб", "нд"]
OFTEN = {"щодня": [0, 1, 2, 3, 4, 5, 6], "будні": [0, 1, 2, 3, 4], "вихідні": [5, 6], "один раз": []}


def _days(text: str) -> list[int] | None:
    t = text.lower().strip()
    if not t:
        return None
    if t in OFTEN:
        return OFTEN[t]
    got = [DAYS.index(d.strip()[:2]) for d in t.split(",") if d.strip()[:2] in DAYS]
    if not got:
        raise ToolError("дні: щодня, будні, вихідні або «пн, ср, пт»")
    return got


def _often(days: list[int]) -> str:
    return next((k for k, v in OFTEN.items() if v == days), "") or ", ".join(DAYS[d] for d in days)


@tool("alarm", "Будильник, щоб прокинутись («розбуди о 7»): set поставити або змінити, off вимкнути (без time: усі), list показати. "
      "Гучно дзвонить на цьому комп'ютері, поки не вимкнуть. Нагадування про справи: set_reminder.",
      {"action": {"type": "string", "enum": ["set", "off", "list"]}, "time": {"type": "string", "description": "ГГ:ХХ або «через 8 годин»"},
       "days": {"type": "string", "description": "щодня, будні, вихідні, «пн, ср»; порожньо: один раз"},
       "title": {"type": "string", "maxLength": 60}}, ["action"], level=FREE, timeout=5)
async def alarm(action: str, time: str = "", days: str = "", title: str = "") -> str:
    if ALARMS is None:
        raise ToolError("будильник працює лише в застосунку SkyNet")
    if action == "list":
        return "\n".join(f"{a['time']} ({_often(a['days'])}){' ' + a['title'] if a['title'] else ''}"
                         + ("" if a["on"] else ", вимкнено") for a in ALARMS.list) or "будильників немає"
    at = f"{parse_when(time):%H:%M}" if time.strip() else ""
    if action == "off":
        if ALARMS.ringing:
            await ALARMS.do("stop")
            return "Вимкнув. Доброго дня!"
        hit = ALARMS.off(at)
        return f"Будильник вимкнено: {', '.join(hit)}" if hit else "такого увімкненого будильника немає"
    if not at:
        raise ToolError("скажи, о котрій")
    try:
        a = ALARMS.put(at, _days(days), title or None)
    except ValueError as e:
        raise ToolError(str(e)) from None
    return f"Будильник: {_say(datetime.fromtimestamp(a['at']))}" + (f", {_often(a['days'])}" if a["days"] else "") + ". Комп'ютер лиши ввімкненим"
