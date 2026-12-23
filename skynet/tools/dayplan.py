"""The day plan the person sees in SkyNet («Ранок»): the agent writes the same list the window shows."""
from __future__ import annotations

import re
from datetime import date, datetime, timedelta
from typing import Any

from .base import FREE, Context, ToolError, section, tool

section(__name__, "time")

PLAN: Any = None  # skynet_core.dayplan.DayPlan, set by the app; None when the agent runs without the window
SHORT = ("пн", "вт", "ср", "чт", "пт", "сб", "нд")
STEMS = ("понед", "вівт", "серед", "четв", "п'ятн", "субот", "неділ")
EVERY = {"daily": "щодня", "weekdays": "у будні", "weekly": "щотижня", "monthly": "щомісяця", "hourly": "щогодини"}


def plan() -> Any:
    if PLAN is None:
        raise ToolError("план дня живе у вікні SkyNet, а воно зараз не запущене")
    return PLAN


def parse_days(text: str, weekly: bool = False, today: date | None = None) -> list[tuple[date, str]]:
    """«завтра», «пн, ср, пт», «24.12», «2026-12-24», «будні», «щодня» as (first day, repeat)."""
    today = today or date.today()
    t = " ".join((text or "").lower().replace("’", "'").replace("ʼ", "'").split())
    if not t:
        return [(today, "")]
    if re.search(r"щодня|кожен день|кожного дня|daily", t):
        return [(today, "daily")]
    if re.search(r"будн|weekdays", t):
        first = today
        while first.weekday() > 4:
            first += timedelta(days=1)
        return [(first, "weekdays")]
    out: list[tuple[date, str]] = []
    for part in [p.strip() for p in re.split(r",|;|\s+(?:і|й|та)\s+", t) if p.strip()]:
        part = re.sub(r"^(?:на|в|у|о|об|кожен|кожну|кожного|кожної|щотижня)\s+", "", part)
        if part.startswith("післязавтра"):
            out.append((today + timedelta(days=2), ""))
        elif part.startswith("завтра"):
            out.append((today + timedelta(days=1), ""))
        elif part.startswith("сьогодні"):
            out.append((today, ""))
        elif m := re.fullmatch(r"(\d{4})-(\d{1,2})-(\d{1,2})", part):
            out.append((_date(int(m[1]), int(m[2]), int(m[3]), part), ""))
        elif m := re.fullmatch(r"(\d{1,2})\.(\d{1,2})(?:\.(\d{4}))?", part):
            d = _date(int(m[3] or today.year), int(m[2]), int(m[1]), part)
            out.append((d if m[3] or d >= today else _date(today.year + 1, d.month, d.day, part), ""))
        else:
            wd = next((i for i in range(7) if part == SHORT[i] or part.startswith(STEMS[i])), None)
            if wd is None:
                raise ToolError(f"не зрозумів день «{part}»: сьогодні, завтра, пн…нд, 24.12, будні або щодня")
            out.append((today + timedelta(days=(wd - today.weekday()) % 7), "weekly" if weekly else ""))
    return out


def _date(y: int, m: int, d: int, said: str) -> date:
    try:
        return date(y, m, d)
    except ValueError:
        raise ToolError(f"нема такої дати: {said}") from None


def parse_time(text: str) -> str:
    t = str(text or "").strip()
    if not t:
        return ""
    m = re.fullmatch(r"(?:о |об )?(\d{1,2})(?:[:.](\d{2}))?", t)
    if not m or int(m[1]) > 23 or int(m[2] or 0) > 59:
        raise ToolError(f"не зрозумів час «{t}»: треба ГГ:ХХ")
    return f"{int(m[1]):02d}:{m[2] or '00'}"


def day_name(d: date) -> str:
    left = (d - date.today()).days
    return {0: "сьогодні", 1: "завтра"}.get(left, f"{SHORT[d.weekday()]} {d:%d.%m}")


def line(i: dict[str, Any]) -> str:
    return (f"{'✓ ' if i['done'] else ''}{i['time'] or 'без часу'} {i['title']}"
            + (f" ({EVERY[i['repeat']]})" if i["repeat"] else "") + f" [{i['id']}]")


def show(d: date) -> str:
    items = plan().of(d)
    return f"{day_name(d).capitalize()} ({len(items)}):\n" + "\n".join(map(line, items)) if items else f"{day_name(d).capitalize()}: порожньо"


def _alike(a: str, b: str) -> bool:
    """The same word in another case: «стоматолога» and «стоматолог», «зйомку» and «зйомка»."""
    short = min(len(a), len(b))
    same = next((n for n in range(short) if a[n] != b[n]), short)
    return abs(len(a) - len(b)) <= 3 and same >= (max(3, short - 2) if short > 3 else short)


def _said(what: str, title: str) -> bool:
    words = re.findall(r"[\w'’ʼ]+", title.lower())
    return all(any(_alike(w, t) for t in words) for w in re.findall(r"[\w'’ʼ]+", what))


def find(what: str, on: date | None = None) -> dict[str, Any]:
    p = plan()
    w = what.strip().strip("[]№").lower()
    if not w:
        raise ToolError("скажи, яку справу (назва або номер)")
    hit = p.get(w)
    if hit:
        return hit
    items = p.of(on) if on else [i for i in p.all(include_done=False)
                                 if i["repeat"] or i["day"] >= date.today().isoformat()]
    hits = [i for i in items if i["title"].lower() == w] or [i for i in items if w in i["title"].lower()] or [i for i in items if _said(w, i["title"])]
    if not hits:
        raise ToolError(f"у плані немає «{what}». Є: " + ("; ".join(f"{day_name(date.fromisoformat(i['day']))} {line(i)}" for i in items[:10]) or "порожньо"))
    if len(hits) > 1:
        raise ToolError("таких кілька, назви номер: " + "; ".join(f"{day_name(date.fromisoformat(i['day']))} {line(i)}" for i in hits[:8]))
    return hits[0]


def changed(text: str, day: date | None = None) -> None:
    """The window redraws the plan at once and says so on any tab."""
    from . import appctl

    appctl.tell("plan.changed", {"text": text, "day": (day or date.today()).isoformat()})


ITEM = {"type": "object", "properties": {
    "title": {"type": "string", "description": "коротко, що зробити"},
    "time": {"type": "string", "description": "ГГ:ХХ; порожньо, якщо без часу"},
    "day": {"type": "string", "description": "сьогодні | завтра | пн, ср, пт | 24.12 | будні | щодня; порожньо = сьогодні"},
    "weekly": {"type": "boolean", "description": "true: ці дні щотижня (розклад)"}}, "required": ["title"]}


def count(n: int) -> str:
    word = "справ" if n % 10 in (0, 5, 6, 7, 8, 9) or 11 <= n % 100 <= 14 else "справа" if n % 10 == 1 else "справи"
    return f"{n} {word}"


@tool("day_plan", "План дня й розклад, вкладка «Ранок» у SkyNet; справи з часом самі нагадують. «Склади план»: одразу add "
      "з усіма items, регулярні заняття (weekly), реалістичні години з перервами, не в минулому. Ще list, done, undo, move, remove, clear (за день).",
      {"action": {"type": "string", "enum": ["add", "list", "done", "undo", "move", "remove", "clear"]},
       "items": {"type": "array", "items": ITEM}, "what": {"type": "string", "description": "назва справи або [id]"},
       "day": {"type": "string"}, "time": {"type": "string"}}, ["action"], level=FREE, timeout=10)
def day_plan(action: str, items: list | None = None, what: str = "", day: str = "", time: str = "") -> str:
    p = plan()
    if action == "list":
        if re.search(r"тижд|week", day.lower()):
            return "\n".join(show(date.today() + timedelta(days=n)) for n in range(7))
        return "\n".join(show(d) for d, _ in parse_days(day)[:7])
    if action == "add":
        return _add(p, [i if isinstance(i, dict) else {"title": str(i)} for i in items or []] or
                    ([{"title": what, "time": time, "day": day}] if what else []), day)
    if action == "clear":
        on = parse_days(day)[0][0]
        gone = [i for i in p.of(on) if not i["repeat"]]
        kept = len(p.of(on)) - len(gone)
        for i in gone:
            p.remove(i["id"])
        changed(f"План на {day_name(on)} очищено", on)
        return f"прибрав {count(len(gone))} за {day_name(on)}" + (f"; {kept} повторюваних лишив, їх прибирай окремо" if kept else "")
    if action == "move":
        i = find(what)
        on = parse_days(day)[0][0] if day else date.fromisoformat(i["day"])
        new = p.move(i["id"], on.isoformat(), parse_time(time) or i["time"])
        changed(f"Переніс «{new['title']}»: {day_name(on)} {new['time']}".strip(), on)
        return f"переніс: {day_name(on)} {line(new)}"
    on = parse_days(day)[0][0] if day else date.today()
    i = find(what, on if action in ("done", "undo") else None)
    if action == "remove":
        p.remove(i["id"])
        changed(f"Прибрав з плану «{i['title']}»")
        return f"прибрав «{i['title']}» з плану"
    p.done(i["id"], action == "done", on.isoformat())
    changed(f"{'Зроблено' if action == 'done' else 'Повернув у план'}: {i['title']}", on)
    return f"{'позначив зробленим' if action == 'done' else 'повернув у план'}: {i['title']}"


def _add(p: Any, items: list[dict[str, Any]], day: str) -> str:
    if not items:
        raise ToolError("немає справ: передай items [{title, time, day}]")
    if len(items) > 60:
        raise ToolError("забагато справ за раз (макс 60)")
    todo = []  # everything is checked before the first one is written: no half-made plan
    for i in items:
        title = str(i.get("title") or "").strip()[:300]
        if not title:
            raise ToolError("справа без назви")
        at = parse_time(i.get("time") or "")
        for d, repeat in parse_days(str(i.get("day") or day or ""), bool(i.get("weekly"))):
            if repeat and not at:
                raise ToolError(f"«{title}» повторюється, тому потрібен час")
            todo.append((title, d, at, repeat))
    days: set[date] = set()
    new = late = 0
    now = datetime.now()
    for title, d, at, repeat in todo:
        _, fresh = p.add(title, d.isoformat(), at, repeat)
        new += fresh
        late += bool(at and not repeat and f"{d} {at}" < f"{now:%Y-%m-%d %H:%M}")
        days.add(d)
    first = min(days)
    changed(f"План на {day_name(first)}: {count(len([i for i in p.of(first) if not i['done']]))}" if len(days) == 1
            else f"Розклад готовий: {len(days)} дн.", first)
    out = [f"додав {new}, уже в «Ранку»." + (f" Вже були: {len(todo) - new}." if new < len(todo) else "")
           + (f" Час {late} уже минув: перенеси." if late else "")]
    return "\n".join(out + [show(d) for d in sorted(days)[:7]])


@tool("briefing", "Брифінг: план на сьогодні, перше на завтра, погода, батарея, що відкрито в SkyNet. Для «що в мене сьогодні», «доброго ранку».",
      {}, [], level=FREE, timeout=20)
async def briefing(ctx: Context) -> str:
    return await brief(ctx.cfg)


async def brief(cfg: dict[str, Any], now: datetime | None = None) -> str:
    """Facts only: the model (or the person) reads them as they are."""
    import asyncio

    from .. import health
    from . import appctl, daily

    now, out = now or datetime.now(), []
    if PLAN is not None:
        today = [i for i in PLAN.of(now.date()) if not i["done"]]
        late = [i for i in today if i["time"] and i["time"] < f"{now:%H:%M}"]
        ahead = [i for i in today if i not in late]
        out.append("Сьогодні: " + ("; ".join(f"{i['time']} {i['title']}".strip() for i in ahead) if ahead else "нічого не заплановано" if not late else "усе решта минуло"))
        if late:
            out.append("Час минув, не відмічено: " + "; ".join(f"{i['time']} {i['title']}" for i in late))
        clash = [a["time"] for a, b in zip(today, today[1:]) if a["time"] and a["time"] == b["time"]]
        if clash:
            out.append(f"Накладка: дві справи о {clash[0]}")
        nxt = [i for i in PLAN.of(now.date() + timedelta(days=1)) if not i["done"]]
        if nxt:
            out.append(f"Завтра {count(len(nxt))}, перша: {nxt[0]['time']} {nxt[0]['title']}".replace("  ", " "))
    try:
        out.append((await asyncio.wait_for(daily.weather(days=1), 5)).strip()[:300])
    except Exception:  # noqa: BLE001  no internet: the rest of the brief still stands
        pass
    b = health.battery()
    if b and not b[1] and b[0] <= 30:
        out.append(f"Батарея {b[0]}%, не заряджається")
    if appctl.CONTEXT.get("mode"):
        out.append(f"Увімкнено режим «{appctl.CONTEXT['mode']}»")
    return "\n".join(out)
