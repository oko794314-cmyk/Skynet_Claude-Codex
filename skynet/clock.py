"""Time questions answered by counting, at once and to the second: «скільки до Нового року», «коли Великдень», «котра година».

`answer` is the whole reply when the question is only about time; `facts` is the same count as a note for the model when
the person asked for something more.
"""
from __future__ import annotations

import re
from datetime import date, datetime, timedelta

MONTHS = ("січня", "лютого", "березня", "квітня", "травня", "червня", "липня", "серпня", "вересня", "жовтня", "листопада", "грудня")
DAYS = ("понеділок", "вівторок", "середа", "четвер", "п'ятниця", "субота", "неділя")
_MONTH = "|".join(MONTHS)

# name in the genitive («до …»), what the person may say, (month, day)
HOLIDAYS: tuple[tuple[str, str, tuple[int, int] | None], ...] = (
    ("старого Нового року", r"стар\w+ нов\w+ р[оі]к\w*|стар\w+ нов\w+ год\w*", (1, 14)),
    ("Нового року", r"нов\w+ р[оі]к\w*|нов\w+ год\w*|new year(?:'?s)?(?: eve| day)?|\bнг\b", (1, 1)),
    ("Різдва", r"різдв\w*|рождеств\w*|christmas", (12, 25)),
    ("Великодня", r"велик(?:день|одн\w+)|пасх\w*|easter", None),
    ("Дня Незалежності", r"д(?:ень|ня) незалежності", (8, 24)),
    ("Дня закоханих", r"д(?:ень|ня) (?:святого )?(?:закохан\w+|валентина)|валентина", (2, 14)),
    ("Геловіну", r"гел+оу?[вi]і?н\w*|хел+оу?[іи]н\w*|halloween", (10, 31)),
    ("Святого Миколая", r"(?:д(?:ень|ня) )?(?:святого )?миколая", (12, 6)),
)
LEFT = re.compile(r"(?:скільки|сколько|скіко|how long|how many|how much).{0,60}?\b(?:до|until|till|to)\b|"
                  r"(?:через скільки|за скільки|через сколько).{0,30}|(?:залиш\w+|лиш\w+|остал\w+|відлік\w*).{0,40}\bдо\b", re.I)
WHEN = re.compile(r"\b(?:коли|когда|when)\b", re.I)
TIME_NOW = re.compile(r"(?:скажи |підкажи )?(?:котра (?:зараз |вже )?годин[аи]?|(?:який|яка) (?:зараз |тепер )?(?:час|година)|скільки (?:зараз )?(?:часу|годин)|"
                      r"котра|точний час|сколько времени|который час|what time is it)(?: зараз| тепер)?")
DAY_NOW = re.compile(r"(?:скажи |підкажи )?(?:(?:який|яка|яке|какой|какое) (?:сьогодні|сегодня|зараз) (?:день|дата|число|день тижня)|"
                     r"(?:яке|який|яка) (?:число|день|дата|день тижня) (?:сьогодні|зараз)|what day is it)(?: сьогодні)?")
# words that carry no wish of their own around a time question, in dictated speech too
FILLER = re.compile(r"\b(?:скайнет|skynet|скай|скажи|підкажи|порахуй|будь|ласка|мені|нам|а|і|й|та|ну|от|ось|там|типу|типа|коротше|блін|чувак|знаєш|це|цей|цього|ця|"
                    r"буде|настане|наступить|прийде|є|зараз|вже|ще|точно|рівно|скільки|сколько|скіко|коли|когда|через|за|залиш\w+|лиш\w+|остал\w+|час\w*|днів|дні|день|"
                    r"дня|доби|діб|годин\w*|хвилин\w*|секунд\w*|тижн\w*|місяц\w*|з|із|до|в|у|по|точніст\w+|точностью|с|секундах?|наш\w*|наступн\w*|самого|самий|хочу|знати|можеш|"
                    r"сказати|будь ласка|року|київськ\w+|києву)\b", re.I)
# another New Year or another place: counting by this PC's clock would be a wrong answer
OTHER = re.compile(r"кита[йїє]|chinese|єврейськ|юдей|іслам|мусульм|католи|правосл|юліан|\bпо \w+(?:ськ|цьк)ому|час(?:ом|у) (?!до\b)\w+(?:а|у|і)\b", re.I)


def plural(n: int, one: str, few: str, many: str) -> str:
    word = many if 11 <= n % 100 <= 14 else one if n % 10 == 1 else few if 2 <= n % 10 <= 4 else many
    return f"{n:,} {word}".replace(",", " ")


def easter(year: int) -> date:
    """Easter as most of Ukraine keeps it: the Julian rule, thirteen days later in this and the last century."""
    d = (19 * (year % 19) + 15) % 30
    n = d + (2 * (year % 4) + 4 * (year % 7) - d + 34) % 7 + 114
    return date(year, n // 31, n % 31 + 1) + timedelta(days=13)


def _next(month: int, day: int, now: datetime) -> datetime:
    for year in range(now.year, now.year + 9):
        try:
            at = datetime(year, month, day)
        except ValueError:  # 29 February
            continue
        if at > now:
            return at
    raise ValueError("no such day")


def target(text: str, now: datetime) -> tuple[str, datetime, str] | None:
    """(name for «до …», the moment, the text without it)."""
    low = text.lower().replace("’", "'").replace("ʼ", "'")
    for name, rx, day in HOLIDAYS:
        m = re.search(rx, low)
        if m:
            if day:
                at = _next(*day, now)
            else:
                at = next(datetime.combine(e, datetime.min.time()) for e in (easter(now.year), easter(now.year + 1)) if datetime.combine(e, datetime.min.time()) > now)
            return name, at, low[:m.start()] + " " + low[m.end():]
    m = re.search(rf"\b(\d{{1,2}})(?:-?го)? ({_MONTH})(?: (\d{{4}}))?(?: року)?(?:,? (?:о|об|на) (\d{{1,2}})[:.](\d\d))?", low)
    if m:
        try:
            day, month = int(m[1]), MONTHS.index(m[2]) + 1
            at = datetime(int(m[3]), month, day) if m[3] else _next(month, day, now)
            at += timedelta(hours=int(m[4] or 0), minutes=int(m[5] or 0))
        except (ValueError, OverflowError):
            return None
        return f"{day} {m[2]}" + (f" {m[3]} року" if m[3] else "") + (f" {int(m[4]):02}:{m[5]}" if m[4] else ""), at, low[:m.start()] + " " + low[m.end():]
    m = re.search(r"\bдо (\d{1,2})[:.](\d\d)\b", low)
    if m and int(m[1]) < 24 and int(m[2]) < 60:
        at = now.replace(hour=int(m[1]), minute=int(m[2]), second=0, microsecond=0)
        return f"{int(m[1]):02}:{m[2]}", at if at > now else at + timedelta(days=1), low[:m.start()] + " до " + low[m.end():]
    return None


def left(at: datetime, now: datetime) -> int:
    """Whole seconds between two local times; a change to summer time on the way is counted."""
    return max(0, round(at.timestamp() - now.timestamp()))


def spell(seconds: int, whole: bool = False) -> str:
    """«4 години 23 хвилини 11 секунд»; seconds are left out when it is more than two days, unless asked for."""
    d, rest = divmod(seconds, 86400)
    h, rest = divmod(rest, 3600)
    m, s = divmod(rest, 60)
    parts = [(d, "день", "дні", "днів"), (h, "година", "години", "годин"), (m, "хвилина", "хвилини", "хвилин"), (s, "секунда", "секунди", "секунд")]
    if d >= 2 and not whole:
        parts = parts[:2]
    return " ".join(plural(n, *w) for n, *w in parts if n) or "0 секунд"


def _count(text: str, now: datetime) -> tuple[str, str] | None:
    """(the reply, words of the person that it does not cover)."""
    low = " ".join(text.lower().split())
    if OTHER.search(low):
        return None
    asks_left = LEFT.search(low)
    if not asks_left and not WHEN.search(low):
        return None
    got = target(low, now)
    if not got:
        return None
    name, at, rest = got
    seconds = left(at, now)
    precise = bool(re.search(r"секунд|second|точн", low))
    out = f"До {name} {'залишилась' if re.match(r'^1 ', spell(seconds, precise)) else 'залишилось'} {spell(seconds, precise)}."
    if at.time() == datetime.min.time():
        when = f"{at.day} {MONTHS[at.month - 1]} {at.year} року, {DAYS[at.weekday()]}"
        out += f" Це {when}" + (", рівно о 00:00:00." if precise and name == "Нового року" else ".")
    unit = re.search(r"\bв (секундах|хвилинах|годинах|днях)|скільки (секунд|хвилин|годин|днів)", low)
    if unit:
        u = (unit[1] or unit[2])[0]
        size, words = {"с": (1, ("секунда", "секунди", "секунд")), "х": (60, ("хвилина", "хвилини", "хвилин")),
                       "г": (3600, ("година", "години", "годин")), "д": (86400, ("день", "дні", "днів"))}[u]
        n = seconds // size if u != "д" else (at.date() - now.date()).days
        out = f"{plural(n, *words)[0].upper()}{plural(n, *words)[1:]} до {name}. " + out.split(". ", 1)[-1] if u == "д" else out + f" Тобто {plural(n, *words)}."
    if name == "Нового року" and now.month == 1 and now.day == 1:
        out = "Новий рік уже настав, з Новим роком! До наступного " + out.removeprefix("До Нового року ")
    left_over = " ".join(re.findall(r"[\w'+-]+", FILLER.sub(" ", rest)))
    return out, left_over


def answer(text: str, now: datetime | None = None) -> str | None:
    """The full reply, or None when the question is not about time, or not only about it."""
    now = now or datetime.now()
    low = re.sub(r"^(?:скайнет|skynet|скай)\s+", "", " ".join(re.sub(r"[?!.,…]+(?=\s|$)", " ", (text or "").lower().replace("’", "'").replace("ʼ", "'")).split()))
    if not low or len(low) > 160:
        return None
    if TIME_NOW.fullmatch(low):
        return f"Зараз {now:%H:%M:%S}." if "точн" in low else f"Зараз {now:%H:%M}."
    if DAY_NOW.fullmatch(low):
        return f"Сьогодні {DAYS[now.weekday()]}, {now.day} {MONTHS[now.month - 1]} {now.year} року."
    got = _count(low, now)
    return got[0] if got and not got[1] else None


def facts(text: str, now: datetime | None = None) -> str:
    """The count for the model, when the person asked for more than the time."""
    got = _count(re.sub(r"[?!.,…]+(?=\s|$)", " ", text or "")[:600], now or datetime.now())
    return got[0] if got else ""


def until(expression: str, now: datetime | None = None) -> str | None:
    """«до 8 березня 2027», «до Нового року»: the same count for the `calculate` tool."""
    if not re.match(r"\s*(?:до|until)\b", expression or "", re.I):
        return None
    got = _count(f"скільки секунд точно {expression}", now or datetime.now())
    return got[0] if got else None
