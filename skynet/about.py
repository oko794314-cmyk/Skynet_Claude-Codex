"""What Skynet knows about the person, the way a good secretary does: learned quietly, used to offer, easy to erase.

Two sources. What the person says («ходжу на тренування по вівторках») becomes a short fact in the same list the window
shows in «Пам'ять», so everything learned can be seen, changed and deleted there. What they really play and open is counted
by days in seen.json. `taste` joins both: names the person likes, best first. Everything stays on this PC; a sentence is
shown only to the model the person already talks to."""
from __future__ import annotations

import asyncio
import json
import re
import threading
from datetime import date, datetime, timedelta
from typing import Any, Callable

from . import config, memory
from .tools.base import redact

KINDS = {"music": "Музика", "video": "Відео", "film": "Фільми", "game": "Ігри", "food": "Їжа", "place": "Місця", "routine": "Розклад",
         "person": "Люди", "work": "Робота", "dislike": "Не любить", "other": "Про мене"}
KEEP_DAYS = 120
_lock = threading.Lock()
ASIDE: set[asyncio.Task[Any]] = set()  # background learning, kept from the garbage collector


# ---- what is seen ----

def _path():
    return config.home() / "seen.json"


def _load() -> dict[str, dict[str, dict[str, Any]]]:
    try:
        d = json.loads(_path().read_text("utf-8"))
        return d if isinstance(d, dict) else {}
    except (OSError, ValueError):
        return {}


def _save(d: dict[str, Any]) -> None:
    p = _path()
    p.parent.mkdir(parents=True, exist_ok=True)
    tmp = p.with_suffix(".tmp")
    tmp.write_text(json.dumps(d, ensure_ascii=False), "utf-8")
    tmp.replace(p)


def saw(kind: str, name: str, now: datetime | None = None, weight: int = 1) -> None:
    """The person played, opened or chose this. Counted once a day; a choice from offered ones weighs more, a refusal less."""
    name = " ".join(name.split()).strip(" .\"'«»")[:60]
    if len(name) < 2 or kind not in KINDS:
        return
    day = (now or datetime.now()).date()
    with _lock:
        d = _load()
        group = d.setdefault(kind, {})
        key = next((k for k in group if k.casefold() == name.casefold()), name)
        x = group.setdefault(key, {"days": [], "extra": 0})
        if weight != 1:
            x["extra"] = max(-6, min(12, x["extra"] + weight))
        if weight > 0 and day.isoformat() not in x["days"]:
            x["days"].append(day.isoformat())
        old = (day - timedelta(days=KEEP_DAYS)).isoformat()
        for k in list(group):
            group[k]["days"] = [i for i in group[k]["days"] if i >= old][-90:]
            if not group[k]["days"] and not group[k]["extra"]:
                del group[k]
        for k in sorted(group, key=lambda k: (len(group[k]["days"]) + group[k]["extra"], group[k]["days"][-1:]))[:-150]:
            del group[k]
        _save(d)


CHANNEL = re.compile(r"\s*(?:- topic|vevo|official|music)$", re.I)


def heard(now_playing: str) -> None:
    """«Artist — Title» from the window: the artist is what matters."""
    artist, dash, _ = now_playing.partition(" — ")
    if dash:
        saw("music", CHANNEL.sub("", artist.split(",")[0].split(" feat")[0]))


# ---- what is said ----

NAME = re.compile(r"«([^»]{2,50})»")


def taste(kind: str, k: int = 5) -> list[str]:
    """Names the person likes, best first: said ones, then the ones they return to."""
    points: dict[str, float] = {}
    shown: dict[str, str] = {}
    refused = {n.casefold() for f in memory.facts() if f.startswith(KINDS["dislike"] + ":") for n in NAME.findall(f)}

    def add(name: str, n: float) -> None:
        points[name.casefold()] = points.get(name.casefold(), 0) + n
        shown.setdefault(name.casefold(), name)

    for f in memory.facts():
        if f.startswith(KINDS[kind] + ":"):
            for name in NAME.findall(f):
                add(name, 6)
    for name, x in _load().get(kind, {}).items():
        add(name, min(len(x["days"]), 14) + x["extra"])
    if kind == "music":  # an advert or a news channel that played in a browser is not whom the person listens to
        from . import player

        refused |= {n for n, x in player.load()["artists"].items() if x.get("real") is False} | {n for n in points if player.is_genre(n)}
    best = sorted((n for n in points if points[n] >= 1 and n not in refused), key=lambda n: -points[n])
    return [shown[n] for n in best[:k]]


LIKES = re.compile(r"подоба|люби|обожню|слуха|фанат|улюблен", re.I)
NOT = re.compile(r"\bне (?:\w+ )?(?:подоба|люби|слуха|хоче)|ненавид", re.I)
PROPER = re.compile(r"(?:[A-ZА-ЯІЇЄҐ0-9][\w'’&.$-]*)(?: (?:(?:of|the|and|&|та|і) )?[A-ZА-ЯІЇЄҐ0-9][\w'’&.$-]*)*")


def music_names() -> tuple[dict[str, bool], list[str]]:
    """({named by the person: is it certainly about music}, [only counted while playing]). «Подобається Cavetown (наприклад, Devil Town)»
    has no kind and no quotes, and still says whom to play; whether the name is an artist is checked where the songs are looked for."""
    said: dict[str, bool] = {}
    off: set[str] = set()
    for f in memory.facts():
        kind, colon, rest = f.partition(": ")
        known = colon and kind in KINDS.values()
        body = rest if known else f
        if known and kind not in (KINDS["music"], KINDS["other"], KINDS["dislike"]):
            continue
        names = NAME.findall(body) or [m for m in PROPER.findall(re.sub(r"^\W*\w+", lambda x: x[0] if x[0].isascii() else "", re.sub(r"\([^)]*\)", "", body))) if len(m) > 2]
        if kind == KINDS["dislike"] or NOT.search(body):
            off |= {n.casefold() for n in names}
        elif known and kind == KINDS["music"] or LIKES.search(body):
            for n in names:
                said[n] = said.get(n, False) or bool(known and kind == KINDS["music"])
    seen = _load().get("music", {})
    chosen = {n: True for n, x in seen.items() if x["extra"] > 0}
    counted = sorted((n for n, x in seen.items() if x["extra"] == 0), key=lambda n: -len(seen[n]["days"]))
    return {n: v for n, v in {**chosen, **said}.items() if n.casefold() not in off}, [n for n in counted if n.casefold() not in off]


def line() -> str:
    """For every request: what the person returns to most, so an offer starts from it."""
    parts = [f"{KINDS[k]}: {', '.join(t)}" for k in ("music", "video", "film", "game") if (t := taste(k, 4))]
    return "\n[Що людина любить (для порад, не завдання; згадуй зрідка й не пропонуй щоразу те саме): " + "; ".join(parts) + "]" if parts else ""


PERSONAL = re.compile(r"\b(я|мені|мене|мій|моя|моє|мої|моєму|моїй|зі мною|нам|ми|наш\w*|люблю|обожнюю|ненавиджу|подобає\w+|улюблен\w+|"
                      r"ходжу|граю|слухаю|дивлюс[ья]|дивлюся|працюю|вчусь|навчаюсь|живу|зазвичай|завжди|щодня|щотиж\w+|"
                      r"(?:що|по )(?:понеділ\w+|вівтор\w+|серед\w+|четвер\w*|п'ятниц\w+|субот\w+|неділ\w+))\b", re.I)
ONLY_ASKS = re.compile(r"^\W*(?:скай\w*\W+)?(?:відкрий|запусти|увімкни|вмикай|включи|вимкни|закрий|згорни|постав|зроби|покажи|знайди)\b(?!.*\b(?:люблю|обожнюю|зазвичай|завжди|улюблен))", re.I)
STUDY = """Ти тихо вивчаєш людину для її особистого помічника. З її ОСТАННЬОГО повідомлення випиши лише тривкі факти про неї саму: що любить чи не любить, \
у що грає, що дивиться й слухає, куди й коли ходить, робота, навчання, місто, як до неї звертатись, стосунки з названими людьми («Саша, брат»).
Не записуй: разові прохання, настрій зараз, здогади, паролі, коди, картки, адреси, діагнози, політику, релігію, те, що вже є у списку.
Назви виконавців, ігор, фільмів, каналів і місць бери в «лапки» у називному відмінку.
Уже відомо:
{known}
Відповідай лише JSON-масивом (порожній [] майже завжди правильний):
[{{"kind": "music|video|film|game|food|place|routine|person|work|dislike|other", "fact": "коротко, від третьої особи", "replaces": номер застарілого факту або 0, \
"title": "для routine: назва справи", "days": "для routine: пн, ср", "time": "для routine: ГГ:ХХ"}}]"""
FORBIDDEN = re.compile(r"парол|пін[- ]?код|cvv|\b\d{12,19}\b|діагноз|хвор\w+ на|\bвіл\b|вагітн", re.I)


def worth(text: str) -> bool:
    """Is there anything about the person in this message at all? Most requests need no second model call."""
    t = " ".join(text.split())
    return 8 <= len(t) <= 1200 and bool(PERSONAL.search(t)) and not ONLY_ASKS.search(t) and not (t.endswith("?") and len(t) < 80)


def _alike(a: str, b: str) -> bool:
    x, y = ({w[:5] for w in re.findall(r"\w{3,}", s.casefold())} for s in (a, b))
    return bool(x) and len(x & y) / len(x | y) >= 0.7


def keep(items: Any, now: datetime | None = None) -> list[str]:
    """Stores what the model picked out; anything that does not look like a plain fact is dropped."""
    added, known = [], memory.facts()
    for it in items[:4] if isinstance(items, list) else []:
        if not isinstance(it, dict) or it.get("kind") not in KINDS:
            continue
        fact = redact(" ".join(str(it.get("fact") or "").split()).strip(" ."))[:160]
        if len(fact) < 4 or FORBIDDEN.search(fact):
            continue
        text = f"{KINDS[it['kind']]}: {fact}"
        n = it.get("replaces")
        old = known[n - 1] if isinstance(n, int) and 0 < n <= len(known) else ""
        if any(f != old and _alike(f, text) for f in memory.facts()):
            continue
        if old:
            memory.drop(old)
        memory.add(text)
        added.append(text)
        if it["kind"] == "routine" and it.get("title") and it.get("time"):
            from . import initiative

            initiative.ask_routine(str(it["title"])[:80], str(it.get("days") or ""), str(it["time"]), now)
    return added


async def study(model: Any, name: str, text: str, timeout: float = 25) -> list[str]:
    """One small model call after the answer. Never raises: learning is not worth an error."""
    try:
        known = "\n".join(f"{i}. {f}" for i, f in enumerate(memory.facts(), 1)) or "нічого"
        async with asyncio.timeout(timeout):
            async for ev in model.stream(name, "minimal", STUDY.format(known=known), [{"role": "user", "text": redact(text[:1200])}], []):
                if ev["type"] == "done":
                    m = re.search(r"\[.*\]", ev["turn"].text, re.S)
                    return await asyncio.to_thread(keep, json.loads(m.group(0))) if m else []
    except Exception:  # noqa: BLE001
        pass
    return []


def study_later(model: Callable[[], Any], name: str, text: str, own: bool = False, free: Any = None) -> None:
    """own: a model on the person's own computer does one thing at a time, so learning waits for a quiet moment."""
    async def quiet() -> None:
        for _ in range(60 if own else 0):
            await asyncio.sleep(20)
            if free is None or free():
                break
        await study(model(), name, text, 120 if own else 25)

    if worth(text):
        t = asyncio.get_running_loop().create_task(quiet())
        ASIDE.add(t)
        t.add_done_callback(ASIDE.discard)


async def settled() -> None:
    """Waits until everything heard so far is written down (for checks)."""
    await asyncio.gather(*ASIDE, return_exceptions=True)


# ---- the moment: what is next, and what the weather is ----

SKY: dict[str, Any] = {}  # {"at", "city", "temp", "feels", "what", "rain"}
OUT = re.compile(r"трен|\bзал|зустріч|стомат|лікар|магаз|школ|універ|пар[аи]\b|зйомк|прогул|кіно|концерт|поїзд|потяг|вокзал|футбол|басейн|пробіж|кафе|"
                 r"ресторан|перукар|барбер|стриж|робот[аиу]\b|матч|бокс|йог|спорт|театр|вистав|побачен", re.I)


async def look_outside(city: str) -> None:
    """The weather now, at most once in half an hour; without an answer the last one simply grows old."""
    if not city or SKY.get("city") == city and (datetime.now() - SKY["at"]).total_seconds() < 1800:
        return
    import httpx

    from skynet_core.system_tools import WEATHER_CODES

    from .tools.daily import _geo

    async with httpx.AsyncClient(timeout=12) as http:
        place = await _geo(http, city)
        if not place:
            return
        d = (await http.get("https://api.open-meteo.com/v1/forecast", params={
            "latitude": place["latitude"], "longitude": place["longitude"], "timezone": "auto", "forecast_days": 1,
            "current": "temperature_2m,apparent_temperature,weather_code", "daily": "precipitation_probability_max"})).json()
    c = d["current"]
    SKY.update(at=datetime.now(), city=city, temp=round(c["temperature_2m"]), feels=round(c["apparent_temperature"]),
               what=WEATHER_CODES.get(c["weather_code"], ""), rain=(d["daily"]["precipitation_probability_max"] or [0])[0] or 0)


def outside(now: datetime | None = None) -> str:
    """«надворі −7°, сніг», or "" when it is not known or old."""
    if not SKY or abs(((now or datetime.now()) - SKY["at"]).total_seconds()) > 5400:
        return ""
    return f"надворі {SKY['temp']:+d}°".replace("-", "−").replace("+0°", "0°") + (f", {SKY['what']}" if SKY["what"] else "")


def dress(title: str, now: datetime | None = None) -> str:
    """Advice for something that is not at home: « Надворі −7°, сніг: вдягни куртку.»"""
    sky = outside(now)
    if not sky or not OUT.search(title):
        return ""
    feels = SKY["feels"]
    tip = "вдягнись дуже тепло" if feels <= -10 else "вдягни теплу куртку" if feels <= 5 else "візьми воду" if feels >= 28 else ""
    if feels > 5 and SKY["rain"] >= 60 or re.search(r"дощ|злив|мряк", SKY["what"]):
        tip = (tip + " і " if tip else "") + ("візьми парасолю" if "візьми воду" not in tip else "парасолю")
    return f" {sky[:1].upper()}{sky[1:]}" + (f": {tip}." if tip else ".")


def moment(plan: Any, now: datetime) -> str:
    """What a secretary keeps in mind while answering: the nearest item of the plan and the street."""
    parts = []
    if plan is not None:
        t = f"{now:%H:%M}"
        timed = [i for i in plan.of(now.date()) if i["time"] and not i["done"]]
        going = [i for i in timed if i["time"] <= t and (now - datetime.combine(now.date(), datetime.strptime(i["time"], "%H:%M").time())).total_seconds() <= 5400]
        nxt = next((i for i in timed if i["time"] > t), None)
        parts += [f"за планом зараз: {going[-1]['time']} {going[-1]['title']}"] if going else []
        parts += [f"далі: {nxt['time']} {nxt['title']}"] if nxt else []
    parts += [s] if (s := outside(now)) else []
    return "\n[На цю хвилину: " + "; ".join(parts) + ". Згадай, лише якщо доречно]" if parts else ""


def usual(now: datetime, plan: Any) -> tuple[str, str] | None:
    """(title, time) of something done at about this time on at least 3 similar days lately, and not in today's plan."""
    if plan is None:
        return None
    today = now.date()
    here = [i["title"] for i in plan.of(today)]
    seen: dict[str, list[tuple[date, str, str]]] = {}
    for i in plan.all():
        if i["repeat"] or not i["time"]:
            continue
        d = date.fromisoformat(i["day"])
        if d < today and (today - d).days <= 28 and (d.weekday() > 4) == (today.weekday() > 4):
            seen.setdefault(" ".join(w[:5] for w in re.findall(r"\w+", i["title"].casefold())), []).append((d, i["time"], i["title"]))
    best = None
    for rows in seen.values():
        if len({d for d, _, _ in rows}) < 3 or any(_alike(rows[-1][2], h) for h in here):
            continue
        same = [r for r in rows if r[0].weekday() == today.weekday()]
        if not same and len({d for d, _, _ in rows}) < 6:
            continue  # other weekdays only: not today's habit
        times = sorted(r[1] for r in rows)
        at = times[len(times) // 2]
        if best is None or len(rows) > best[0]:
            best = (len(rows), rows[-1][2], at)
    return (best[1], best[2]) if best else None
