"""Calendar by its private iCal address (Google, Outlook, Apple): events are read, a new one opens ready to save."""

from __future__ import annotations

import asyncio
from datetime import date, datetime, timedelta
from typing import Any
from urllib.parse import urlencode

import httpx

from .kinds import WRITE, Native, Tools

DAYS = ["пн", "вт", "ср", "чт", "пт", "сб", "нд"]


def _local(v: Any) -> datetime:
    if isinstance(v, datetime):
        return v.astimezone().replace(tzinfo=None) if v.tzinfo else v
    return datetime(v.year, v.month, v.day)


def events(ics: bytes, start: date, days: int) -> list[dict[str, Any]]:
    import icalendar
    import recurring_ical_events

    out = []
    for e in recurring_ical_events.of(icalendar.Calendar.from_ical(ics)).between(start, start + timedelta(days=days)):
        if str(e.get("STATUS", "")).upper() == "CANCELLED":
            continue
        a, b = e["DTSTART"].dt, e["DTEND"].dt if "DTEND" in e else e["DTSTART"].dt
        out.append({"start": _local(a), "end": _local(b), "all_day": not isinstance(a, datetime),
                    "title": str(e.get("SUMMARY", "без назви")), "place": str(e.get("LOCATION", ""))})
    return sorted(out, key=lambda x: x["start"])


def make(ctx: Any) -> Native:
    t = Tools()

    async def load() -> bytes:
        url = ctx.key("CALENDAR_ICS").strip().replace("webcal://", "https://")
        if not url.startswith("https://"):
            raise ValueError("Потрібна приватна адреса iCal: починається з https:// і закінчується на .ics")
        async with httpx.AsyncClient(timeout=20, follow_redirects=True) as http:
            r = await http.get(url)
        if r.status_code != 200 or b"BEGIN:VCALENDAR" not in r.content[:2000]:
            raise ValueError(f"За цією адресою немає календаря (відповідь {r.status_code}). Скопіюй «Секретна адреса у форматі iCal» ще раз")
        return r.content

    @t.add("events", "Події з календаря людини: від дня start (РРРР-ММ-ДД, типово сьогодні) на days днів.",
           {"start": {"type": "string"}, "days": {"type": "integer", "minimum": 1, "maximum": 62}}, title="Дивлюсь календар")
    async def events_(start: str = "", days: int = 7) -> str:
        day = date.fromisoformat(start) if start else date.today()
        rows = await asyncio.to_thread(events, await load(), day, days)
        return "\n".join(f"{DAYS[e['start'].weekday()]} {e['start']:%d.%m} " + ("весь день" if e["all_day"] else f"{e['start']:%H:%M}–{e['end']:%H:%M}")
                         + f" · {e['title'][:120]}" + (f" · {e['place'][:80]}" if e["place"] else "") for e in rows[:80]) or "На ці дні подій немає."

    @t.add("add", "Підготувати подію: відкриє Google Календар із заповненою формою, людина тисне «Зберегти». start і end: РРРР-ММ-ДДTГГ:ХХ.",
           {"title": {"type": "string"}, "start": {"type": "string"}, "end": {"type": "string"}, "place": {"type": "string"}, "details": {"type": "string"}},
           ["title", "start"], WRITE, title="Готую подію")
    async def add(title: str, start: str, end: str = "", place: str = "", details: str = "") -> str:
        a = datetime.fromisoformat(start)
        b = datetime.fromisoformat(end) if end else a + timedelta(hours=1)
        if b <= a:
            raise ValueError("кінець події раніше за початок")
        await ctx.open("https://calendar.google.com/calendar/render?" + urlencode(
            {"action": "TEMPLATE", "text": title, "dates": f"{a:%Y%m%dT%H%M%S}/{b:%Y%m%dT%H%M%S}", "location": place, "details": details}))
        return f"Відкрив форму події «{title}» {a:%d.%m %H:%M}. Ще НЕ збережено: людина має натиснути «Зберегти»."

    async def check() -> str:
        return f"Подій на тиждень: {len(await asyncio.to_thread(events, await load(), date.today(), 7))}"

    return Native(t.items, check=check)
