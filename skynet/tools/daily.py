"""Everyday answers that need no model: the weather, the official NBU rate, a search page opened for the person."""
from __future__ import annotations

import re
from urllib.parse import quote_plus

import httpx

from .. import config, winenv
from .base import FREE, ToolError, tool, section

section(__name__, "web")

ASK_CITY = "не знаю твого міста"
# Cities as people say them after «у/в»: the geocoder only knows the plain name.
CITIES = {"києв": "Київ", "київ": "Київ", "львов": "Львів", "львів": "Львів", "одес": "Одеса", "харков": "Харків", "харків": "Харків",
          "дніпр": "Дніпро", "запоріж": "Запоріжжя", "вінниц": "Вінниця", "полтав": "Полтава", "черкас": "Черкаси",
          "чернівц": "Чернівці", "чернігов": "Чернігів", "чернігів": "Чернігів", "сум": "Суми", "рівн": "Рівне", "луцьк": "Луцьк",
          "терноп": "Тернопіль", "ужгород": "Ужгород", "франківськ": "Івано-Франківськ", "хмельниц": "Хмельницький",
          "житомир": "Житомир", "миколаєв": "Миколаїв", "миколаїв": "Миколаїв", "херсон": "Херсон", "кропивниц": "Кропивницький",
          "кривому роз": "Кривий Ріг", "кривий ріг": "Кривий Ріг", "варшав": "Варшава", "краков": "Краків", "праз": "Прага",
          "берлін": "Берлін", "лондон": "Лондон"}


def city(name: str) -> str:
    low = name.strip().lower().strip(" .,!?")
    for stem, full in CITIES.items():
        if low.startswith(stem) or (stem == "франківськ" and stem in low):
            return full
    return name.strip().title() if low else ""


async def _geo(http: httpx.AsyncClient, place: str) -> dict | None:
    r = await http.get("https://geocoding-api.open-meteo.com/v1/search", params={"name": place, "count": 1, "language": "uk"})
    return ((r.json() or {}).get("results") or [None])[0]


@tool("weather", "Погода зараз і прогноз (безкоштовно, без пошуку). Без place: місто людини.",
      {"place": {"type": "string"}, "days": {"type": "integer", "minimum": 1, "maximum": 7}}, [], level=FREE, timeout=25)
async def weather(place: str = "", days: int = 2) -> str:
    from skynet_core.system_tools import weather as forecast

    home = str(config.load().get("home_city") or "")
    name = city(place) or home
    if not name:
        raise ToolError(f"{ASK_CITY}: скажи, наприклад, «погода у Львові», і я запам'ятаю")
    try:
        out = await forecast(name, days)
    except (httpx.HTTPError, KeyError, ValueError):
        raise ToolError("сервіс погоди не відповів") from None
    if "не знайдено" in out[:80]:
        raise ToolError(f"не знайшов міста «{name}»")
    if not home:
        config.save({"home_city": name})
    return out.replace("\n(джерело: open-meteo.com)", "")


@tool("currency_rate", "Офіційний курс НБУ (безкоштовно). codes: USD,EUR,PLN… on_date: РРРР-ММ-ДД.",
      {"codes": {"type": "string"}, "on_date": {"type": "string"}}, [], level=FREE, timeout=25)
async def currency_rate(codes: str = "USD,EUR", on_date: str = "") -> str:
    from skynet_core.system_tools import currency_rate as rate

    try:
        out = await rate(codes, on_date)
    except (httpx.HTTPError, KeyError, ValueError):
        raise ToolError("НБУ не відповів") from None
    if out.startswith("ПОМИЛКА"):
        raise ToolError(out.removeprefix("ПОМИЛКА: "))
    return out


@tool("google", "Відкрити людині пошук Google у її браузері (сам результатів не бачиш; прочитати: web_search).",
      {"query": {"type": "string", "maxLength": 300}}, ["query"], level=FREE, timeout=10)
def google(query: str) -> str:
    winenv.shell_open("https://www.google.com/search?q=" + quote_plus(query.strip()))
    return f"відкрив у браузері пошук «{query.strip()}»"


CURRENCY = {"долар": "USD", "доллар": "USD", "бакс": "USD", "usd": "USD", "євро": "EUR", "евро": "EUR", "eur": "EUR", "злот": "PLN", "фунт": "GBP",
            "франк": "CHF", "крон": "CZK"}


def quick(t: str) -> list[tuple[str, dict]] | None:
    """«яка погода у Львові завтра», «знайди курс долара» as a tool call, or None. `t` is already cleaned."""
    m = re.fullmatch(r"(?:скажи |покажи |подивись |глянь |знайди |дізнайся )?(?:там )?(?:яка |який |що )?(?:там )?(?:з |за |по )?(?:зараз |сьогодні |завтра )?"
                     r"(?:буде )?погод\w*(?: буде)?(?: на)?(?: (зараз|сьогодні|завтра|тиждень))?(?: (?:у|в|по|для) (.{3,30}?))?"
                     r"(?: (?:на )?(зараз|сьогодні|завтра|тиждень))?", t)
    if m:
        days = 7 if "тиждень" in t else 2
        return [("weather", {"days": days, **({"place": city(m.group(2))} if m.group(2) else {})})]
    m = re.fullmatch(r"(?:скажи |покажи |подивись |глянь |знайди |дізнайся |пошукай )?(?:там )?(?:який |яка |скільки )?(?:зараз |сьогодні )?курс\w* (.{3,40})", t)
    if m:
        words = re.sub(r"\b(зараз|сьогодні|на|до|гривні|гривня|нбу|і|та|й|валют|валюти|актуальний)\b", " ", m.group(1)).split()
        codes = [next((c for s, c in CURRENCY.items() if w.startswith(s)), "") for w in words]
        if all(codes):
            return [("currency_rate", {"codes": ",".join(dict.fromkeys(codes)) or "USD,EUR"})]
    return None
