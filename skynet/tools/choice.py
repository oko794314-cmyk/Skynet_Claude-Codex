"""Offering instead of guessing: a question with a few options the person can press or name, and what to offer them from."""
from __future__ import annotations

import asyncio
import random
import re
from datetime import datetime, timedelta
from typing import Any

import httpx

from . import appctl
from .base import FREE, Context, ToolError, section, tool

section(__name__, "memory")


@tool("choose", "Дати людині 2-5 конкретних варіантів кнопками; вибір прийде наступним повідомленням. Для загальних прохань («музику», «щось подивитись»).",
      {"question": {"type": "string", "maxLength": 200},
       "options": {"type": "array", "items": {"type": "string"}},
       "about": {"type": "string", "enum": ["music", "video", "film", "game", "food", "place"]}},
      ["question", "options"], level=FREE, timeout=5)
def choose(ctx: Context, question: str, options: list, about: str = "other") -> str:
    labels = list(dict.fromkeys(" ".join(str(o).split())[:90] for o in options if str(o).strip()))
    if len(labels) < 2:
        raise ToolError("потрібні хоча б два різні варіанти")
    ctx.extra["choice"] = {"question": " ".join(question.split()), "options": [{"label": x} for x in labels[:5]], "about": about}
    return "показав варіанти; чекай на вибір"


FIRST = (r"перш\w*|один|1", r"друг\w*|два|2", r"трет\w*|три|3", r"четверт\w*|чотири|4", r"п'ят\w*|5")
NONE = re.compile(r"\b(ні|жоден|жодн\w+|інш\w+|нічого|не треба|не хочу)\b")


def picked(text: str, options: list[dict[str, Any]]) -> int | None:
    """Which option the person named: a number, «друге», or words of the label. None when it is something else."""
    t = " ".join(re.sub(r"[^\w'+\- ]+", " ", text.lower().replace("’", "'")).split())
    if not t or len(t) > 120:
        return None
    for i, o in enumerate(options):
        if t == " ".join(re.sub(r"[^\w'+\- ]+", " ", o["label"].lower().replace("’", "'")).split()):
            return i
    if NONE.search(t):
        return None
    short = re.sub(r"\b(давай|хай|нехай|ну|тоді|краще|мабуть|включи|увімкни|вмикай|варіант|номер|буде|будь ласка|будь-ласка|ок|так|хочу|обираю|беру)\b", " ", t).split()
    if len(short) <= 1:
        word = short[0] if short else ""
        if word in ("останній", "останнє", "остання"):
            return len(options) - 1
        for i, rx in enumerate(FIRST[:len(options)]):
            if word and re.fullmatch(rx, word):
                return i
    if not any(len(w) > 2 for w in short) or len(short) > 6:
        return None
    from .dayplan import _alike
    labels = [re.findall(r"[\w'+-]{3,}", o["label"].lower().replace("’", "'")) for o in options]
    hits = [i for i, words in enumerate(labels) if all(any(w[:5] == n[:5] or _alike(w, n) for w in words) for n in short if len(n) > 2)]
    return hits[0] if len(hits) == 1 else None


def shown(choice: dict[str, Any]) -> str:
    return choice["question"] + "\n" + "\n".join(f"{i}. {o['label']}" for i, o in enumerate(choice["options"], 1))


# ---- what to offer ----

async def new_tracks(artist: str, http: httpx.AsyncClient) -> list[tuple[datetime, str]]:
    """The artist's songs, newest first, from Apple's open catalogue (no key, only the artist's name is sent)."""
    r = await http.get("https://itunes.apple.com/search", params={"term": artist, "media": "music", "entity": "song", "attribute": "artistTerm",
                                                                  "limit": 60, "country": "UA"})
    out: dict[str, tuple[datetime, str]] = {}
    for x in r.json().get("results") or []:
        if artist.casefold() not in str(x.get("artistName", "")).casefold():
            continue
        try:
            when = datetime.strptime(str(x["releaseDate"])[:10], "%Y-%m-%d")
        except (KeyError, ValueError):
            continue
        name = re.sub(r"\s*[(\[](?:feat|ft|remaster|deluxe|explicit)[^)\]]*[)\]]", "", str(x.get("trackName", "")), flags=re.I).strip()
        if name and when <= datetime.now() and (name.casefold() not in out or out[name.casefold()][0] > when):
            out[name.casefold()] = (when, name)
    return sorted(out.values(), reverse=True)


async def music_options() -> dict[str, Any]:
    """The choice shown for a bare «включи музику»: what was paused, then something from the artists the person returns to."""
    from .. import about
    from . import music

    options: list[dict[str, Any]] = []
    try:
        now = await asyncio.wait_for(music._now(), 3)
    except Exception:  # noqa: BLE001
        now = None
    if now and now.get("title") and not now.get("playing"):
        options.append({"label": f"Продовжити «{music._name(now)}»", "do": ("music", {"action": "play"})})
    from .. import player

    when = {k: v for k, v in player.moment(str(appctl.CONTEXT.get("mode") or "")).items() if v}
    tied = await asyncio.to_thread(player.for_moment, when)
    mix = next((m for m in await asyncio.to_thread(player.mixes) if all(when.get(k) == v for k, v in m["when"].items())), None)
    if tied:
        options.append({"label": f"Плейлист «{tied['name']}»", "do": ("playlist", {"action": "play", "name": tied["name"]})})
    elif mix:
        options.append({"label": f"Мікс: {mix['name']}", "do": ("playlist", {"action": "play"})})
    async with httpx.AsyncClient(timeout=4) as http:
        liked = await player.liked_artists(http, 8)
    artists = liked[:1] + random.sample(liked[1:], min(1 if options else 2, len(liked[1:])))  # not the same three every time

    async def best(http: httpx.AsyncClient, a: str) -> dict[str, Any]:
        try:
            songs = await new_tracks(a, http)
        except (httpx.HTTPError, ValueError, AttributeError):
            songs = []
        if songs:
            when, name = songs[0]
            fresh = datetime.now() - when < timedelta(days=150)
            return {"label": f"{a}: «{name}»" + (" (новий трек)" if fresh else ""), "do": ("music", {"action": "play", "query": f"{a} {name}"}), "taste": a}
        return {"label": f"{a}: мікс", "do": ("music", {"action": "play", "query": a}), "taste": a}

    if artists:
        async with httpx.AsyncClient(timeout=5) as http:
            options += await asyncio.gather(*(best(http, a) for a in artists))
        question = "Що вмикаємо? Ось те, що ти любиш." if len(options) > 1 else "Увімкнути це чи щось під настрій?"
    else:
        question = "Яку музику? Скажи виконавця або обери настрій, а я запам'ятаю, що тобі заходить."
    for name, query in (("Щось спокійне", "chill mix"), ("Щось енергійне", "energy mix"), ("Фоном для роботи", "focus instrumental mix")):
        if len(options) < 4:
            options.append({"label": name, "do": ("music", {"action": "play", "query": query})})
    return {"question": question, "options": options[:4], "about": "music"}


def _videos(query: str, n: int) -> list[str]:
    from .video import _ydl

    with _ydl(None, extract_flat=True, playlist_items=f"1-{n}") as y:
        got = y.extract_info(f"ytsearchdate{n}:{query}", download=False) or {}
    return [f"«{e.get('title')}» ({e.get('channel') or e.get('uploader') or '?'}) {e.get('url')}" for e in got.get("entries") or [] if e]


@tool("my_taste", "Що людина любить і що їй запропонувати: music (нові треки її виконавців), video (свіжі ролики за її темами), film, game, food, "
      "place. Клич перед choose, коли прохання загальне. wish: побажання, якщо є.",
      {"kind": {"type": "string", "enum": ["music", "video", "film", "game", "food", "place"]}, "wish": {"type": "string", "maxLength": 100}},
      ["kind"], level=FREE, timeout=30)
async def my_taste(kind: str, wish: str = "") -> str:
    from .. import about

    names = await asyncio.to_thread(about.taste, kind, 6)
    out = [f"Любить ({about.KINDS[kind]}): " + (", ".join(names) or "ще не знаю; спитай через choose і потім запам'ятай")]
    if kind == "music" and names:
        async with httpx.AsyncClient(timeout=6) as http:
            got = await asyncio.gather(*(new_tracks(a, http) for a in names[:4]), return_exceptions=True)
        out += [f"{a}: " + "; ".join(f"«{t}» ({d:%m.%Y})" for d, t in s[:3]) for a, s in zip(names, got) if isinstance(s, list) and s]
    elif kind == "video" and (names or wish):
        for q in ([f"{wish} {names[0]}" if names and wish else wish or names[0]] + names[1:3])[:3]:
            try:
                out += await asyncio.wait_for(asyncio.to_thread(_videos, q, 2), 9)
            except Exception:  # noqa: BLE001
                continue
    elif kind == "game":
        from .pc import app_index

        low = {n.casefold(): n for n in await asyncio.to_thread(app_index)}
        here = [n for n in names if any(n.casefold() in x for x in low)]
        out += ["Встановлено: " + ", ".join(here)] if here else []
    elif kind in ("film", "food", "place"):
        out.append("Свіже знайди через web_search" + (" поруч із містом людини" if kind != "film" else "") + ", тоді choose")
    return "\n".join(out)
