"""Skynet speaks first: the day's brief, «за 10 хвилин», a habit it has noticed, what is left in the evening.

It learns habits without a model, by counting: what the person switched on, on how many days, at about this hour. It only
offers (the window shows a question); a habit the person refused twice is not offered again for a month. Everything stays
in habits.json on this PC."""
from __future__ import annotations

import asyncio
import json
import threading
from datetime import date, datetime, timedelta
from typing import Any

from . import config

KEEP_DAYS = 60
WINDOW_MIN = 35  # the same thing at 18:50 and 19:20 is one habit
MIN_DAYS = 3
_lock = threading.Lock()
OFFERED: dict[str, dict[str, Any]] = {}  # id -> the offer waiting for an answer


def _path():
    return config.home() / "habits.json"


def load() -> dict[str, Any]:
    try:
        d = json.loads(_path().read_text("utf-8"))
        return {"events": list(d.get("events", [])), "no": dict(d.get("no", {})), "said": dict(d.get("said", {}))}
    except (OSError, ValueError, AttributeError):
        return {"events": [], "no": {}, "said": {}}


def _save(d: dict[str, Any], now: datetime) -> None:
    old = (now - timedelta(days=KEEP_DAYS)).isoformat()
    d["events"] = [e for e in d["events"] if e[1] >= old][-3000:]
    d["said"] = {k: v for k, v in d["said"].items() if v >= (now.date() - timedelta(days=2)).isoformat()}
    p = _path()
    p.parent.mkdir(parents=True, exist_ok=True)
    tmp = p.with_suffix(".tmp")
    tmp.write_text(json.dumps(d, ensure_ascii=False), "utf-8")
    tmp.replace(p)


def note(what: str, now: datetime | None = None) -> None:
    """The person did something that may become a habit: «mode:Гра», «music:»."""
    now = now or datetime.now()
    with _lock:
        d = load()
        last = next((e for e in reversed(d["events"]) if e[0] == what), None)
        if last and abs((now - datetime.fromisoformat(last[1])).total_seconds()) < 1800:
            return  # switched off and on again
        d["events"].append([what, now.isoformat(timespec="minutes")])
        _save(d, now)


def saw_window(before: dict[str, Any], after: dict[str, Any]) -> None:
    """The window reported its state: a mode or music that has just been switched on."""
    if after.get("mode") and after["mode"] != before.get("mode") and before:
        note(f"mode:{after['mode']}")
    if after.get("music") and not before.get("music") and before:
        note("music:")


def habit(now: datetime, context: dict[str, Any], d: dict[str, Any] | None = None) -> tuple[str, int] | None:
    """(what the person usually does about now and has not done today, on how many days)."""
    d = d or load()
    today, minute = now.date(), now.hour * 60 + now.minute
    weekend = today.weekday() > 4
    days: dict[str, set[date]] = {}
    first: dict[str, date] = {}
    for what, at in d["events"]:
        t = datetime.fromisoformat(at)
        first[what] = min(first.get(what, t.date()), t.date())
        gap = t.hour * 60 + t.minute - minute
        if t.date() == today:
            if abs(gap) <= 120:
                days.setdefault(what, set()).add(today)
        elif abs(gap) <= WINDOW_MIN and (t.weekday() > 4) == weekend and (today - t.date()).days <= 28:
            days.setdefault(what, set()).add(t.date())
    best: tuple[str, int] | None = None
    for what, on in days.items():
        if today in on or len(on) < MIN_DAYS:
            continue
        no = d["no"].get(what)
        if no and no[0] >= 2 and (today - date.fromisoformat(no[1])).days < 30:
            continue
        start = max(first[what], today - timedelta(days=28))
        chances = sum((start + timedelta(days=i)).weekday() > 4 if weekend else (start + timedelta(days=i)).weekday() < 5
                      for i in range((today - start).days))
        if len(on) / max(chances, 1) < 0.5:
            continue
        kind, _, name = what.partition(":")
        if (kind == "mode" and context.get("mode")) or (kind == "music" and context.get("music")):
            continue
        if kind == "mode" and name not in [m.get("name") for m in context.get("modes") or []]:
            continue  # that mode was removed
        if best is None or len(on) > best[1]:
            best = (what, len(on))
    return best


def brief_text(items: list[dict[str, Any]], now: datetime) -> str:
    from .tools.dayplan import count

    left = [i for i in items if not i["done"]]
    hello = "Доброго ранку." if now.hour < 12 else "Добрий день." if now.hour < 18 else "Добрий вечір."
    if not left:
        return f"{hello} План на сьогодні вільний."
    nxt = next((i for i in left if i["time"] and i["time"] >= f"{now:%H:%M}"), None)
    return f"{hello} Сьогодні {count(len(left))}" + (f", найближча «{nxt['title']}» о {nxt['time']}." if nxt else ".")


def next_offer(now: datetime, context: dict[str, Any], plan: Any) -> dict[str, Any] | None:
    """The one thing worth saying now, or None. Marks it as said, so each is said once a day."""
    if not context.get("proactive") or not context.get("tab"):
        return None
    today = now.date().isoformat()
    with _lock:
        d = load()
        offer: dict[str, Any] | None = None

        def new(key: str) -> bool:
            return d["said"].get(key) != today

        items = plan.of(now.date()) if plan is not None else []
        soon = [i for i in items if not i["done"] and i["time"]
                and 540 < (datetime.combine(now.date(), datetime.strptime(i["time"], "%H:%M").time()) - now).total_seconds() <= 660]
        busy = context.get("mode") in ("Кіно", "Дзвінок", "Стрім")  # nothing but a coming appointment may interrupt these
        if soon and not context.get("warns") and new(f"soon:{soon[0]['id']}"):
            i = soon[0]
            offer = {"key": f"soon:{i['id']}", "icon": "clock", "text": f"Через 10 хвилин: {i['title']}.", "yes": "Показати", "act": {"tab": "morning"}}
        elif busy:
            return None
        elif 5 <= now.hour < 20 and plan is not None and new("brief"):
            left = any(not i["done"] for i in items)
            offer = {"key": "brief", "icon": "sun", "text": brief_text(items, now), "brief": True, "yes": "Показати" if left else "Скласти план",
                     "act": {"tab": "morning"} if left else {"chat": "Склади мені план на сьогодні: спитай, що важливо, і запропонуй розклад"}}
        elif now.hour >= 21 and (undone := [i for i in items if not i["done"] and not i["repeat"]]) and new("evening"):
            from .tools.dayplan import count

            offer = {"key": "evening", "icon": "moon", "text": f"На сьогодні лишилось {count(len(undone))}. Перенести на завтра?", "yes": "Перенести",
                     "act": {"core": "move_left"}}
        elif not any(k.startswith("habit") and v == today and OFFERED.get(k) for k, v in d["said"].items()) and (h := habit(now, context, d)) and new(f"habit:{h[0]}"):
            kind, _, name = h[0].partition(":")
            offer = {"key": f"habit:{h[0]}", "icon": "sparkles", "yes": "Увімкни",
                     **({"text": f"Зазвичай о цій порі ти вмикаєш режим «{name}». Увімкнути?", "act": {"do": "mode.on", "args": {"name": name}}} if kind == "mode"
                        else {"text": "Зазвичай о цій порі в тебе грає музика. Увімкнути?", "act": {"core": "music"}})}
        if offer is None:
            return None
        d["said"][offer["key"]] = today
        _save(d, now)
    offer["id"] = offer.pop("key")
    OFFERED[offer["id"]] = offer
    return offer


async def answered(oid: str, yes: bool, plan: Any, now: datetime | None = None) -> str:
    """The person pressed a button. A refused habit is remembered; what the core can do itself is done here."""
    now = now or datetime.now()
    offer = OFFERED.pop(oid, None)
    if offer is None:
        return ""
    if oid.startswith("habit:"):
        what = oid.removeprefix("habit:")
        with _lock:
            d = load()
            if yes:
                d["no"].pop(what, None)
            else:
                n = d["no"].get(what, [0, ""])[0]
                d["no"][what] = [n + 1, now.date().isoformat()]
            _save(d, now)
    if not yes:
        return ""
    if offer["act"].get("core") == "music":
        from .tools import music

        return await music.play("")
    if offer["act"].get("core") == "move_left" and plan is not None:
        from .tools.dayplan import changed, count

        tomorrow, moved = now.date() + timedelta(days=1), 0
        for i in plan.of(now.date()):
            if not i["done"] and not i["repeat"]:
                plan.move(i["id"], tomorrow.isoformat(), i["time"])
                moved += 1
        changed(f"Переніс на завтра: {count(moved)}", tomorrow)
    return ""


async def loop(every: float = 30) -> None:
    from .tools import appctl, dayplan

    while True:
        await asyncio.sleep(every)
        try:
            if not appctl.listening():
                continue  # nobody would see it: said later, when the window is open
            offer = await asyncio.to_thread(next_offer, datetime.now(), dict(appctl.CONTEXT), dayplan.PLAN)
            if offer:
                appctl.tell("suggest", offer)
        except Exception as e:  # noqa: BLE001  a hint never breaks the core
            import logging

            logging.getLogger(__name__).warning("initiative: %s", e)
