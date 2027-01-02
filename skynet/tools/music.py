"""Music for the person: SkyNet's own player inside the window, its playlists, and what other programs already play.

What to play is found by skynet/player.py, the window plays it. Only when the person chose so in Settings, music goes to the
SoundCloud tab of their own browser (through the extension) instead."""
from __future__ import annotations

import asyncio
import re
from typing import Any, Callable

import httpx

from .. import player, webbridge
from . import appctl
from .base import ALWAYS, FREE, ToolError, section, tool

section(__name__, "media")

NOW: Callable[[], dict[str, Any] | None] | None = None  # what sounds now, set by the app
MOOD = re.compile(r"\b(mix|мікс\w*|lo-?fi|лоу?фа?й|chill|чіл\w*|focus|energy|instrumental|ambient|релакс\w*|спокійн\w*|енергійн\w*|фонов\w*|сумн\w*|весел\w*|бадьор\w*|"
                  r"phonk|фонк\w*|synthwave|jazz|джаз\w*|rock|рок|rap|реп|techno|техно|house|хаус|класик\w*|для (?:роботи|сну|навчання|тренування|гри))\b", re.I)
ENGLISH = {"спокій": "chill", "енергій": "energetic", "фонов": "background", "сумн": "sad", "весел": "happy", "бадьор": "upbeat", "релакс": "relax", "джаз": "jazz",
           "рок": "rock", "реп": "hip hop", "техно": "techno", "хаус": "house", "класик": "classical", "фонк": "phonk", "чіл": "chill", "лофай": "lofi", "лоуфай": "lofi",
           "для роботи": "focus", "для навчання": "study", "для сну": "sleep", "для тренування": "workout", "для гри": "gaming", "мікс": ""}


def _name(r: dict[str, Any]) -> str:
    return " — ".join(x for x in (r.get("artist"), r.get("title")) if x) or "музика"


async def _now() -> dict[str, Any] | None:
    if NOW is None:
        return None
    got = await asyncio.to_thread(NOW)
    from skynet_core.desktop_media import silence_known

    if got is None and not silence_known():  # the reader starts with the first question
        for _ in range(12):
            await asyncio.sleep(0.1)
            got = await asyncio.to_thread(NOW)
            if got:
                break
    return got


async def _key(action: str, ok: Callable[[dict[str, Any]], bool]) -> dict[str, Any] | None:
    """A media key, and what plays after it (None when it did not help)."""
    from .pc import media_key

    from skynet_core.desktop_media import look_now

    media_key(action)
    look_now()
    for _ in range(64):
        await asyncio.sleep(0.05)
        got = await _now()
        if got and ok(got):
            return got
    return None


def _own(now: dict[str, Any] | None) -> bool:
    return bool(now) and now.get("app") == "skynet"  # type: ignore[union-attr]


def _in_tab() -> bool:
    """Did the person choose their own SoundCloud tab, and is it there."""
    link = webbridge.state()
    return bool(appctl.CONTEXT.get("music_tab") and link["connected"] and link["tabs"])


async def hush() -> None:
    """Another program plays: it is paused first, not two songs at once."""
    now = await _now()
    if now and now.get("playing") and not _own(now):
        try:
            await _key("play_pause", lambda m: not m.get("playing") or _own(m))
        except ToolError:  # not Windows
            pass


async def start(songs: list[dict[str, Any]], name: str = "") -> str:
    """Hands the songs to the window and waits until the first one really sounds."""
    if not songs:
        raise ToolError("нема що ставити")
    await hush()
    player.met(songs)
    player.sent(songs[:3])
    shown = [player.shown(t) for t in songs[:100]]
    return await appctl.ask_window("player.play", {"tracks": shown, "name": name[:60]}, wait=30)


def _mood(query: str) -> str:
    q = query.lower()
    for uk, en in ENGLISH.items():
        q = re.sub(rf"\b{uk}\w*" if " " not in uk else uk, en, q)
    return " ".join(re.findall(r"[a-z0-9&' -]+", q)).strip() or query


async def play(query: str = "") -> str:
    query = " ".join(query.split())
    if _in_tab():
        r = await webbridge.ask("play", query=query)
        if r["ok"]:
            return f"грає у твоїй вкладці SoundCloud, фоном: «{_name(r)}»"
        raise ToolError(r["message"])
    now = await _now()
    if not query:
        if now and now.get("playing"):
            return f"вже грає: «{_name(now)}»"
        if _own(now):
            return await appctl.ask_window("player.resume", {}, wait=12)
        if now and (got := await _key("play_pause", lambda m: bool(m.get("playing")))):
            return f"продовжив: «{_name(got)}»"
        return await play_moment()
    p = player.named(query)
    if p and ("плейл" in query.lower() or p["name"].casefold() == query.casefold()):
        return await play_list(p)
    moody = bool(MOOD.search(query)) and "soundcloud.com" not in query
    said = ""
    try:
        songs = await player.mood(_mood(query)) if moody else await player.find(query)
        if not songs:
            songs = await player.find(query) if moody else []
    except (httpx.HTTPError, ValueError):
        songs = await asyncio.to_thread(player.in_files, query)
    if moody and songs:
        return await start([{**t, "auto": True} for t in songs], query)
    if songs and "soundcloud.com" not in query:
        songs = await _whole(query, songs)
    if not songs:
        # a refusal helps nobody: the closest thing plays, and the answer says so
        near, songs = await player.nearest(query)
        if not songs:
            near, songs = "те, що може зайти", (await player.songs_for({k: v for k, v in player.moment().items() if v and k != "part"}))[1]
        if not songs:
            raise ToolError(f"не знайшов «{query}», і пошук музики зараз не відповідає. Можна дати посилання на SoundCloud")
        said = f"саме «{query}» не знайшов, увімкнув найближче ({near}): "
    out = said + await start(songs, "")
    if not songs[0].get("set"):
        t = asyncio.create_task(_more(songs[0]))  # what comes after one song is found while it already plays
        LATER.add(t)
        t.add_done_callback(LATER.discard)
    return out


LATER: set[asyncio.Task[Any]] = set()


async def _whole(query: str, songs: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """An artist alone was named: their songs in a new order. A song was named: that song, its other copies only in case it does not play."""
    want = {player.plain(w) for w in player.words(query)}
    if any(want - {player.plain(w) for w in player.words(t["artist"])} for t in songs[:1]) and not all(
            want <= {player.plain(w) for w in player.words(f"{t['artist']} {t['title']}")} and len(player.words(t["title"])) > len(want) for t in songs[:3]):
        return [songs[0], *({**t, "alt": True} for t in songs[1:6])]
    try:
        async with httpx.AsyncClient(timeout=5, follow_redirects=True) as http:
            page = await player.sc_artist(query, http)
    except (httpx.HTTPError, ValueError):
        page = None
    mine = player.spread(player.rested(songs)) or songs
    return [{**page, "shuffle": True}, *mine[:6]] if page else mine


async def _more(first: dict[str, Any]) -> None:
    """After the song that was asked for: what the person likes, not eleven more versions of it."""
    try:
        _, songs = await player.songs_for({k: v for k, v in player.moment(str(appctl.CONTEXT.get("mode") or "")).items() if v}, 15)
    except (httpx.HTTPError, ValueError, OSError):
        return
    same = player.words(first["title"])
    songs = [t for t in songs if t["id"] != first["id"] and player.words(t["title"]) != same]
    player.met(songs)
    appctl.tell("player.more", {"after": first["id"], "tracks": [player.shown(t) for t in songs]})


async def play_list(p: dict[str, Any]) -> str:
    d = player.load()
    songs = [t for i in p["tracks"] if (t := player.known(d, i))]
    if not songs:
        raise ToolError(f"плейлист «{p['name']}» порожній")
    return await start(songs, p["name"])


async def play_moment(when: dict[str, str] | None = None) -> str:
    """The playlist tied to this moment, or a fresh mix for it."""
    when = when or {k: v for k, v in player.moment(str(appctl.CONTEXT.get("mode") or "")).items() if v}
    name, songs = await player.songs_for(when)
    if not songs:
        raise ToolError("ще не знаю, що людині подобається: спитай виконавця, жанр або настрій")
    return await start(songs, name)


@tool("music", "Музика у внутрішньому плеєрі SkyNet, без браузера, ЛИШЕ коли людина просить музику. play (query: пісня, виконавець, настрій, назва плейлиста "
      "чи посилання SoundCloud; порожньо = продовжити або мікс під цей момент), pause, next, prev, now (що грає).",
      {"action": {"type": "string", "enum": ["play", "pause", "next", "prev", "now"]},
       "query": {"type": "string", "maxLength": 200}}, ["action"], timeout=60)
async def music(action: str, query: str = "") -> str:
    if action == "play":
        return await play(query)
    if _in_tab():
        r = await webbridge.ask({"pause": "pause", "now": "state"}.get(action, "skip"), back=action == "prev")
        if r["ok"] and (action != "now" or r.get("title")):
            return ("пауза: " if action == "pause" else "грає: " if r.get("playing") else "на паузі: ") + f"«{_name(r)}»"
    now = await _now()
    if action == "now":
        playing = appctl.CONTEXT.get("music")
        return f"{'грає' if now.get('playing') else 'на паузі'}: «{_name(now)}»" if now else f"грає: «{playing}»" if playing else "нічого не грає"
    if action == "pause" and (not now or not now.get("playing")):
        return "і так нічого не грає"
    if not now:
        raise ToolError("нічого не грає, перемикати нема чого")
    if _own(now):
        return await appctl.ask_window(f"player.{action}", {}, wait=20)
    if action == "pause":
        got = await _key("play_pause", lambda m: not m.get("playing"))
        if got is None:
            raise ToolError("пауза не спрацювала")
        return f"пауза: «{_name(got)}»"
    got = await _key("next" if action == "next" else "previous", lambda m: m.get("title") != now.get("title"))
    if got is None:
        raise ToolError("пісня не перемкнулась: у цього плеєра може не бути черги")
    return f"грає: «{_name(got)}»"


PART_WORDS = {"ран": "morning", "вран": "morning", "зран": "morning", "ден": "day", "вдень": "day", "веч": "evening", "увеч": "evening", "ніч": "night", "ноч": "night", "вноч": "night"}


def _when(text: str) -> dict[str, str]:
    """«Counter-Strike», «режим Робота», «вечір» as the moment a playlist belongs to."""
    t = " ".join(text.split()).strip(" «»\"'.")
    if not t:
        return {}
    mode = appctl.find_mode(t)
    if mode and (t.lower().startswith("режим") or mode["name"].lower() == t.lower()):
        return {"mode": mode["name"]}
    part = next((v for k, v in PART_WORDS.items() if t.lower().startswith(k) and len(t) < 9), "")
    return {"part": part} if part else {"game": re.sub(r"^(?:гра|гри|гру)\s+", "", t, flags=re.I)}


async def _collect(items: list[str]) -> tuple[list[dict[str, Any]], list[str]]:
    """The songs for these wishes, and the wishes nothing was found for. A named song gives one track, an artist a few."""
    gate = asyncio.Semaphore(4)

    async def one(q: str) -> list[dict[str, Any]]:
        async with gate:
            try:
                got = await player.find(q)
            except (httpx.HTTPError, ValueError):
                got = []
        if got and all(w in player.words(got[0].get("artist", "")) for w in player.words(q)):
            return got[:4]  # only an artist was named
        return got[:1]

    parts = await asyncio.gather(*(one(q) for q in items))
    return [t for p in parts for t in p], [q for q, p in zip(items, parts) if not p]


@tool("playlist", "Плейлисти у плеєрі SkyNet: list, show, create (songs і/або mix=true: з того, що людина слухає), add, remove (songs), "
      "play (name або moment), tie (name, moment: коли вмикати), delete. Різноманітно: не все навколо одного вподобання.",
      {"action": {"type": "string", "enum": ["list", "show", "create", "add", "remove", "play", "tie", "delete"]},
       "name": {"type": "string", "maxLength": 40}, "songs": {"type": "array", "items": {"type": "string"}, "maxItems": 30, "description": "«Виконавець Пісня», виконавець або посилання SoundCloud"},
       "moment": {"type": "string", "maxLength": 60, "description": "гра («CS2»), режим («режим Робота») або час (ранок, день, вечір, ніч)"},
       "mix": {"type": "boolean"}}, ["action"], timeout=90,
      danger=lambda a: ALWAYS if a.get("action") == "delete" else FREE)
async def playlist(action: str, name: str = "", songs: list | None = None, moment: str = "", mix: bool = False) -> str:
    when = _when(moment)
    want = [" ".join(str(s).split())[:200] for s in songs or [] if str(s).strip()]
    if action == "list":
        d = player.load()
        rows = [f"«{p['name']}»: {len(p['tracks'])} пісень{_tied(p)}" for p in player.lists(d)]
        rows += [f"мікс «{m['name']}»: Скайнет збирає сам із {m['n']} пісень" for m in player.mixes(d=d)]
        return "\n".join(rows) or "плейлистів ще немає"
    if action == "play" and not name:
        return await play_moment(when or None)
    if action == "create":
        found, lost = await _collect(want)
        if mix or not want:
            at = when or {k: v for k, v in player.moment(str(appctl.CONTEXT.get("mode") or "")).items() if v}
            await asyncio.to_thread(player.scan)
            new = await player.fresh_for(at, 6)
            have = {t["id"] for t in found}
            found += [t for t in await asyncio.to_thread(player.mix, at, 25, None, None, new) if t["id"] not in have]
        if not found:
            raise ToolError("не знайшов жодної пісні, плейлист не створив" if want else "ще замало знаю про смак людини: назви пісні чи виконавців")
        try:
            p = player.put(name or next(iter(when.values()), "") or "Мікс", found, when, by="sky")
        except ValueError as e:
            raise ToolError(str(e)) from None
        _changed()
        return f"створив «{p['name']}», пісень: {len(p['tracks'])}{_tied(p)}: " + "; ".join(_name(t) for t in found[:12]) + _lost(lost)
    p = player.named(name)
    if p is None:
        raise ToolError(f"плейлиста «{name}» немає. Є: " + (", ".join(x["name"] for x in player.lists()) or "жодного"))
    d = player.load()
    now = [t for i in p["tracks"] if (t := player.known(d, i))]
    if action == "play":
        return await play_list(p)
    if action == "show":
        return f"«{p['name']}»{_tied(p)}:\n" + "\n".join(f"{n}. {_name(t)}" for n, t in enumerate(now, 1))
    if action == "delete":
        player.drop(p["id"])
        _changed()
        return f"видалив плейлист «{p['name']}»"
    if action == "tie":
        player.tie(p["id"], when)
        _changed()
        return f"«{p['name']}»" + (_tied(player.named(p["id"]) or p) or ": більше ні до чого не прив'язаний")
    if not want:
        raise ToolError("назви пісні: songs")
    if action == "add":
        found, lost = await _collect(want)
        if not found:
            raise ToolError("нічого не знайшов" + _lost(lost))
        player.put(p["name"], [*now, *found], pid=p["id"])
        _changed()
        return f"додав у «{p['name']}»: " + "; ".join(_name(t) for t in found) + _lost(lost)
    gone = [t for t in now if any(player.fit(q, t) >= 0.9 for q in want)]
    if not gone:
        raise ToolError("таких пісень у плейлисті немає")
    player.put(p["name"], [t for t in now if t not in gone], pid=p["id"])
    _changed()
    return f"прибрав із «{p['name']}»: " + "; ".join(_name(t) for t in gone)


def _tied(p: dict[str, Any]) -> str:
    w = p.get("when") or {}
    said = [*([f"гри {w['game']}"] if w.get("game") else []), *([f"режиму «{w['mode']}»"] if w.get("mode") else []),
            *([{"morning": "ранку", "day": "дня", "evening": "вечора", "night": "ночі"}.get(w["part"], "")] if w.get("part") else [])]
    return f" (для {', '.join(said)})" if said else ""


def _lost(lost: list[str]) -> str:
    return f". Не знайшов: {', '.join(lost)}" if lost else ""


def _changed() -> None:
    appctl.tell("player.changed", {})
