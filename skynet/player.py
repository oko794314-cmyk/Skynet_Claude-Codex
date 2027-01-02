"""Music inside SkyNet: the library, the playlists and what the person listens to at which moment.

The window plays (desktop/ui/v2/core/player.js); this file knows what to play. Three sources are allowed to sound inside a
program of our own:
  file     the person's own music on this PC
  audius   Audius, a music network with an open interface for other programs: whole songs, free
  sc       SoundCloud through its official widget: it plays from SoundCloud, nothing is saved
YouTube forbids background players and downloads, and Spotify opens its player to five test users only: neither is here.
`seen` is a song heard in another program: only its name is known, a source is looked for when it is time to play it.

Learning is counting. Every listen is kept with its moment (the game, the mode, the part of the day), and a mix for a moment
is drawn from those counts with limits: no artist takes it over, favourites get less than half, what sounded today waits."""
from __future__ import annotations

import asyncio
import difflib
import hashlib
import hmac
import json
import logging
import math
import random
import re
import secrets
import threading
from collections import Counter
from datetime import datetime, timedelta
from functools import lru_cache
from itertools import zip_longest
from pathlib import Path
from typing import Any, Iterable
from urllib.parse import quote, urlsplit

import httpx

from . import config, winenv

log = logging.getLogger(__name__)

AUDIUS = "https://api.audius.co/v1"
WHO = {"app_name": "Skynet"}  # Audius asks every program to name itself
SOUNDS = {".mp3", ".flac", ".ogg", ".opus", ".m4a", ".aac", ".wav"}  # what the window's engine can play
MAX_FILES, MAX_PLAYS, MAX_TRACKS, MAX_LISTS = 5000, 4000, 3000, 60
PARTS = {"morning": "Ранок", "day": "День", "evening": "Вечір", "night": "Ніч"}
MIX_FROM = 4  # different songs in one moment before a mix for it is offered
PASSING = {"url", "take", "want", "shuffle", "alt", "auto"}  # how a song is played this time; not kept with the song
KEY = secrets.token_bytes(16)  # signs addresses of files: <audio> cannot send the launch token

_lock = threading.RLock()
_files: dict[str, dict[str, Any]] = {}
_scanned: datetime | None = None
GAME = ""  # what is being played right now, set by `loop`
NOW: dict[str, Any] = {}  # what the window's player reports
FOUND: dict[str, dict[str, Any]] = {}  # songs met by a search or handed to the window: they may be liked, kept in a playlist, learned from


# ---- the store ----

def _path() -> Path:
    return config.home() / "music.json"


def load() -> dict[str, Any]:
    try:
        d = json.loads(_path().read_text("utf-8"))
        if isinstance(d, dict):
            return {"tracks": d.get("tracks") or {}, "lists": d.get("lists") or [], "plays": d.get("plays") or [],
                    "folders": d.get("folders") or [], "no": d.get("no") or {}, "sent": d.get("sent") or [], "artists": d.get("artists") or {}}
    except (OSError, ValueError):
        pass
    return {"tracks": {}, "lists": [], "plays": [], "folders": [], "no": {}, "sent": [], "artists": {}}


def save(d: dict[str, Any]) -> None:
    d["plays"] = d["plays"][-MAX_PLAYS:]
    if len(d["tracks"]) > MAX_TRACKS:  # songs nobody returned to make room; what is in a list or liked stays
        keep = {t for p in d["lists"] for t in p["tracks"]} | {x[0] for x in d["plays"][-1500:]}
        for k in [k for k, t in d["tracks"].items() if k not in keep and not t.get("liked")][:len(d["tracks"]) - MAX_TRACKS]:
            del d["tracks"][k]
    p = _path()
    p.parent.mkdir(parents=True, exist_ok=True)
    tmp = p.with_suffix(".tmp")
    tmp.write_text(json.dumps(d, ensure_ascii=False), "utf-8")
    tmp.replace(p)


def tid(src: str, ref: str) -> str:
    return hashlib.sha1(f"{src}:{ref}".encode()).hexdigest()[:12]


def track(src: str, ref: str, title: str, artist: str = "", **more: Any) -> dict[str, Any]:
    if artist and src != "seen":  # «Dr Tikov - Not Alone» by Dr Tikov: the name once is enough
        title = re.sub(rf"^\s*{re.escape(artist.strip())}\s*[-–—:]\s+(?=\S)", "", title, flags=re.I)
    return {"id": tid(src, ref), "src": src, "ref": ref, "title": " ".join(title.split())[:160] or "Без назви",
            "artist": " ".join(artist.split())[:100], **{k: v for k, v in more.items() if v}}


def sign(what: str, i: str) -> str:
    return hmac.new(KEY, f"{what}/{i}".encode(), "sha256").hexdigest()[:24]


def shown(t: dict[str, Any]) -> dict[str, Any]:
    """A track as the window needs it: with the address the sound comes from."""
    mine, t = t["id"], {**t, **(t.get("via") or {})}
    out = {"id": mine, **{k: t[k] for k in ("src", "title", "artist", "cover", "duration", "liked", "set", "take", "want", "shuffle", "alt", "auto") if t.get(k)}}
    i = quote(t["id"])
    if t["src"] == "file":
        out["url"] = f"/player/file/{i}?k={sign('file', t['id'])}"
        if t.get("pic"):
            out["cover"] = f"/player/cover/{i}?k={sign('cover', t['id'])}"
    elif t["src"] == "audius":
        out.update(url=f"{AUDIUS}/tracks/{quote(t['ref'])}/stream?app_name={WHO['app_name']}", link=t.get("link"))
    elif t["src"] == "sc":
        out.update(url=t["ref"], link=t["ref"])
    return out


def known(d: dict[str, Any], i: str) -> dict[str, Any] | None:
    return d["tracks"].get(i) or _files.get(i)


def met(tracks: list[dict[str, Any]]) -> None:
    if len(FOUND) > 2000:
        FOUND.clear()
    FOUND.update({t["id"]: t for t in tracks})


def keep(d: dict[str, Any], tracks: Iterable[dict[str, Any]]) -> list[str]:
    """Remembers tracks (a file only by its place, its tags are read from the file) and returns their ids."""
    ids = []
    for t in tracks:
        old = d["tracks"].get(t["id"], {})
        d["tracks"][t["id"]] = {**old, **{k: v for k, v in t.items() if k not in PASSING}}
        ids.append(t["id"])
    return ids


# ---- the person's own files ----

def _tags(p: Path) -> dict[str, Any]:
    artist, dash, title = p.stem.partition(" - ")
    by_name = {"title": title if dash else p.stem, "artist": artist if dash else ""}
    try:
        st = p.stat()
        if getattr(st, "st_file_attributes", 0) & 0x401000:  # OneDrive keeps it in the cloud: reading would download it
            return by_name
        from tinytag import TinyTag

        t = TinyTag.get(p)
        return {"title": t.title or by_name["title"], "artist": t.artist or by_name["artist"], "genre": t.genre or "",
                "duration": round(t.duration or 0, 1), "pic": p.suffix.lower() in (".mp3", ".flac", ".m4a", ".ogg", ".opus")}
    except Exception:  # noqa: BLE001 - a broken file still has a name
        return by_name


def folders(d: dict[str, Any] | None = None) -> list[Path]:
    d = d or load()
    return [winenv.folder("Music"), *(Path(f) for f in d["folders"])]


def scan(force: bool = False, now: datetime | None = None) -> dict[str, dict[str, Any]]:
    """The music files of the Music folder and the folders the person added. Closed folders are not looked into."""
    global _scanned
    from skynet_core.access import ACCESS

    now = now or datetime.now()
    if not force and _scanned and now - _scanned < timedelta(minutes=10):
        return _files
    found: dict[str, dict[str, Any]] = {}
    for root in folders():
        if not root.is_dir() or ACCESS.denied(root):
            continue
        for p in root.rglob("*"):
            if len(found) >= MAX_FILES:
                break
            if p.suffix.lower() not in SOUNDS or p.name.startswith("._") or ACCESS.denied(p):
                continue
            i = tid("file", str(p))
            old = _files.get(i)
            try:
                stamp = p.stat().st_mtime
            except OSError:
                continue
            found[i] = old if old and old["stamp"] == stamp else {**track("file", str(p), **_tags(p)), "stamp": stamp}
    with _lock:
        _files.clear()
        _files.update(found)
        _scanned = now
    return _files


def file_of(i: str) -> Path | None:
    """The file behind a track, if it is still there and open to Skynet."""
    from skynet_core.access import ACCESS

    t = known(load(), i)
    if not t or t["src"] != "file":
        return None
    p = Path(t["ref"])
    return p if p.suffix.lower() in SOUNDS and p.is_file() and not ACCESS.denied(p) else None


def picture(i: str) -> tuple[bytes, str] | None:
    p = file_of(i)
    if p is None:
        return None
    try:
        from tinytag import TinyTag

        img = TinyTag.get(p, image=True).images.any
        return (img.data, img.mime_type or "image/jpeg") if img and img.data else None
    except Exception:  # noqa: BLE001
        return None


# ---- finding ----

_word = re.compile(r"[\w']+", re.U)
FILLER = {"feat", "ft", "official", "video", "audio", "music", "the", "and", "пісня", "трек", "музика", "музику"}


def words(s: str) -> list[str]:
    return [w for w in _word.findall(s.casefold().replace("’", "'")) if len(w) > 1 and w not in FILLER]


@lru_cache(4000)
def plain(w: str) -> str:
    """«Ельзи» and «Elzy», «Скрябін» and «Skryabin» written one way."""
    from .tools.pc import _TRANSLIT

    w = w.casefold().translate(_TRANSLIT).replace("ie", "e").replace("ia", "ya").replace("iu", "yu").replace("ck", "k")
    return w.replace("c", "k").replace("y", "i")


def fit(query: str, t: dict[str, Any]) -> float:
    """0..1.3: how much of the wish is in the name; the artist named in full counts more than a stray word."""
    want, have = [plain(w) for w in words(query)], [plain(w) for w in words(f"{t.get('artist', '')} {t.get('title', '')}")]
    if not want:
        return 0
    hit = sum(1 for w in want if any(h == w or (len(w) > 4 and h[:5] == w[:5]) for h in have))
    a = [plain(w) for w in words(t.get("artist", ""))]
    return hit / len(want) + (0.3 if a and all(x in want for x in a) else 0)


def in_files(query: str, n: int = 20) -> list[dict[str, Any]]:
    hits = sorted(((fit(query, t), t) for t in scan().values()), key=lambda x: -x[0])
    return [t for f, t in hits[:n] if f >= 0.6]


def _audius(x: dict[str, Any]) -> dict[str, Any] | None:
    access = x.get("access") or {}
    if not x.get("id") or x.get("is_streamable") is False or access.get("stream") is False or x.get("is_delete"):
        return None
    art = x.get("artwork") or {}
    link = x.get("permalink") or ""
    return track("audius", str(x["id"]), str(x.get("title") or ""), str((x.get("user") or {}).get("name") or ""), duration=x.get("duration"),
                 cover=art.get("480x480") or art.get("150x150"), genre=x.get("genre"),
                 link=f"https://audius.co{link}" if link.startswith("/") else link)


async def audius(path: str, http: httpx.AsyncClient, **params: Any) -> list[dict[str, Any]]:
    r = await http.get(f"{AUDIUS}/{path}", params={**params, **WHO})
    r.raise_for_status()
    return [t for x in r.json().get("data") or [] if (t := _audius(x))]


SC = re.compile(r"https?://(?:www\.|m\.)?soundcloud\.com/([\w-]+)/(sets/)?([\w-]+)(?=[/?#\s)\"'&<]|$)", re.I)
SC_SHORT = re.compile(r"https?://on\.soundcloud\.com/\w+", re.I)
SC_PAGES = {"discover", "search", "stream", "you", "charts", "upload", "settings", "pages", "jobs", "tags", "stations", "people", "mobile", "imprint", "terms-of-use"}
SC_TABS = {"tracks", "sets", "albums", "popular-tracks", "reposts", "likes", "followers", "following", "comments"}


def sc_link(text: str) -> str:
    """The address of a song or a set in this text, clean of tracking; "" when there is none."""
    for m in SC.finditer(text):
        if m[1].lower() not in SC_PAGES and (m[2] or m[3].lower() not in SC_TABS):
            return f"https://soundcloud.com/{m[1]}/{m[2] or ''}{m[3]}"
    return ""


async def sc_track(url: str, http: httpx.AsyncClient) -> dict[str, Any] | None:
    """What SoundCloud itself says about a link, through its public oEmbed address."""
    if SC_SHORT.match(url):
        r = await http.get(url)
        url = sc_link(str(r.url))
    if not url:
        return None
    r = await http.get("https://soundcloud.com/oembed", params={"format": "json", "url": url})
    if r.status_code != 200:  # gone, private, or its author does not let it play elsewhere
        return None
    x = r.json()
    artist = str(x.get("author_name") or "")
    cover = str(x.get("thumbnail_url") or "")
    return track("sc", url, re.sub(rf"\s+by\s+{re.escape(artist)}$", "", str(x.get("title") or "")), artist,
                 cover=cover if cover.startswith("https://") and "placeholder" not in cover else "", set="/sets/" in url)


async def sc_search(query: str, http: httpx.AsyncClient, n: int = 4) -> list[dict[str, Any]]:
    """SoundCloud gives no search to small programs, so links come from the ordinary web search."""
    from .tools import web

    async def ddg() -> str:
        return await web.duckduckgo(f"site:soundcloud.com {query}")

    async def bing() -> str:
        return " ".join(u for u, _, _ in await web.bing_rss(f"site:soundcloud.com {query}"))

    got = await asyncio.gather(ddg(), bing(), return_exceptions=True)
    links = list(dict.fromkeys(u for text in got if isinstance(text, str) for part in text.split() if (u := sc_link(part)) and "/sets/" not in u))
    found = await asyncio.gather(*(sc_track(u, http) for u in links[:n + 2]), return_exceptions=True)
    return [t for t in found if isinstance(t, dict)][:n]


def slugs(name: str) -> list[str]:
    """How an artist or a song may be written in a SoundCloud address."""
    from .tools.pc import _TRANSLIT

    out = []
    for x in dict.fromkeys((name.casefold(), name.casefold().translate(_TRANSLIT))):
        w = re.findall(r"[a-z0-9]+", x.replace("'", "").replace("’", ""))
        if w and re.sub(r"[\W_]", "", x).isascii():
            out += ["".join(w), "-".join(w)]
    return list(dict.fromkeys(out))[:4]


async def _embed(path: str, http: httpx.AsyncClient) -> dict[str, Any]:
    r = await http.get("https://soundcloud.com/oembed", params={"format": "json", "url": f"https://soundcloud.com/{path}"})
    return r.json() if r.status_code == 200 else {}


async def sc_artist(name: str, http: httpx.AsyncClient) -> dict[str, Any] | None:
    """The artist's own page on SoundCloud: the official widget plays all of it. Found by its address, remembered for a month."""
    k = name.casefold()
    was = load()["artists"].get(k) or {}
    if was.get("page_at", "") > (datetime.now() - timedelta(days=30)).isoformat():
        page = was.get("page")
    else:
        tries = [s for s in slugs(name) if s not in SC_PAGES and len(s) > 2]
        got = [x if isinstance(x, dict) else {} for x in await asyncio.gather(*(_embed(s, http) for s in tries), return_exceptions=True)]
        same = [plain(w) for w in words(name)]
        # the name on the page says it; a page with another name counts when its address is the artist's name itself
        hit = next((x for x in got if x and same and all(w in [plain(y) for y in words(str(x.get("title")))] for w in same)), None) or \
            next((x for x, s in zip(got, tries) if x and len(s) > 5 and s == re.sub(r"[\W_]", "", k)), None)
        page = [str(hit.get("author_url") or ""), str(hit.get("thumbnail_url") or "")] if hit else None
        if hit or tries and all(x == {} for x in got):
            _know(k, page=page, page_at=datetime.now().isoformat(timespec="minutes"))
    if not page or not page[0].startswith("https://soundcloud.com/"):
        return None
    return track("sc", page[0], name, name, cover=page[1] if page[1].startswith("https://") and "placeholder" not in page[1] else "", set=True)


async def sc_guess(query: str, http: httpx.AsyncClient) -> list[dict[str, Any]]:
    """«Imagine Dragons Believer» is most likely at soundcloud.com/imaginedragons/believer: asked directly, without a search."""
    w = query.replace("—", " ").replace(" - ", " ").split()
    if not 2 <= len(w) <= 7:
        return []
    ways = []
    for k in range(1, min(len(w), 5)):
        for who, what in ((w[:k], w[k:]), (w[-k:], w[:-k])):
            title = [s for s in slugs(" ".join(what)) if "-" in s or len(what) == 1][:1]
            ways += [f"{a}/{t}" for a in slugs(" ".join(who))[:2] for t in title if a not in SC_PAGES and t not in SC_TABS]
    got = await asyncio.gather(*(sc_track(f"https://soundcloud.com/{x}", http) for x in dict.fromkeys(ways)), return_exceptions=True)
    return [t for t in got if isinstance(t, dict) and fit(query, t) >= 0.8][:4]


def _know(k: str, **more: Any) -> None:
    with _lock:
        d = load()
        d["artists"][k] = {**(d["artists"].get(k) or {}), **more}
        for old in list(d["artists"])[:-400]:
            del d["artists"][old]
        save(d)


async def is_artist(name: str, http: httpx.AsyncClient) -> bool | None:
    """Does Apple's open catalogue know such an artist. None: it did not answer."""
    k = name.casefold()
    was = load()["artists"].get(k) or {}
    if "real" in was:
        return was["real"]
    try:
        r = await http.get("https://itunes.apple.com/search", params={"term": name, "entity": "musicArtist", "limit": 5})
        rows = r.json().get("results") or [] if r.status_code == 200 else None
    except (httpx.HTTPError, ValueError):
        rows = None
    if rows is None:
        return None
    same = [plain(w) for w in words(name)]
    hit = next((x for x in rows if [plain(w) for w in words(str(x.get("artistName", "")))] == same), None)
    _know(k, real=bool(hit), genre=APPLE.get(g := str((hit or {}).get("primaryGenreName") or ""), g))
    return bool(hit)


async def liked_artists(http: httpx.AsyncClient, k: int = 12) -> list[str]:
    """Whom the person likes: said in words first, then those they come back to. A shop's advert or a news channel that sounded in
    a browser is not an artist, and a genre is not one either."""
    from . import about

    said, seen_ = await asyncio.to_thread(about.music_names)
    names = [n for n in dict.fromkeys([*said, *seen_]) if not is_genre(n)][:20]
    real = await asyncio.gather(*(is_artist(n, http) for n in names))
    return [n for n, ok in zip(names, real) if ok or said.get(n)][:k]  # Apple does not know everyone: the person's word is enough


GENRE = re.compile(r"\b(?:\w*wave|phonk|lo-?fi|techno|house|trance|dubstep|drum (?:and|&|n) bass|ambient|rock|pop|rap|hip-?hop|jazz|metal|punk|edm|electro\w*|mix|remix|"
                   r"фонк|рок|поп|реп|техно|хаус|джаз|метал|мікс|сінтвейв|синтвейв)$", re.I)


def is_genre(name: str) -> bool:
    return bool(GENRE.search(name)) and len(name.split()) < 3


APPLE = {"Hip-Hop/Rap": "Hip-Hop/Rap", "Dance": "House", "Singer/Songwriter": "Acoustic", "Indie Pop": "Alternative", "Indie Rock": "Alternative", "Hard Rock": "Rock",
         "Heavy Metal": "Metal", "Pop/Rock": "Rock", "Ukrainian": "Pop", "Worldwide": "World", "K-Pop": "Pop"}
KINDRED = {"lofi": "Lo-Fi", "lo-fi": "Lo-Fi", "chill": "Downtempo", "relax": "Ambient", "sleep": "Ambient", "focus": "Ambient", "study": "Lo-Fi", "ambient": "Ambient",
           "energ": "Electronic", "workout": "Electronic", "gaming": "Electronic", "techno": "Techno", "house": "House", "hip hop": "Hip-Hop/Rap", "rap": "Hip-Hop/Rap",
           "rock": "Rock", "metal": "Metal", "jazz": "Jazz", "classical": "Classical", "happy": "Pop", "upbeat": "Pop", "pop": "Pop"}


async def nearest(query: str) -> tuple[str, list[dict[str, Any]]]:
    """Nothing is called exactly so (or speech was heard wrong): (what was taken instead, its songs)."""
    w = words(query)
    async with httpx.AsyncClient(timeout=5, follow_redirects=True) as http:
        spans = [" ".join(w[a:b]) for size in (3, 2, 1) if size <= len(w) for a in range(len(w) - size + 1) if (b := a + size)]
        known_ = {plain(n): n for n in await liked_artists(http)}
        hit = next((n for s in spans for k, n in known_.items() if difflib.SequenceMatcher(None, plain(s), k).ratio() >= (0.66 if len(k) > 5 else 0.8)), "")
        if hit and (page := await sc_artist(hit, http)):
            return hit, [{**page, "shuffle": True}]
        sure = [s for s in spans[:6] if len(s) > 4]
        pages = await asyncio.gather(*(is_artist(s, http) for s in sure))
        for s in (s for s, ok in zip(sure, pages) if ok):
            if page := await sc_artist(s, http):
                return s, [{**page, "shuffle": True}]
    return "", []


async def find(query: str, n: int = 12) -> list[dict[str, Any]]:
    """The best first: own files, then the open sources, only what really matches the wish."""
    query = " ".join(query.split())[:300]
    if not query:
        return []
    async with httpx.AsyncClient(timeout=8, follow_redirects=True) as http:
        if (link := sc_link(query)) or SC_SHORT.match(query):
            t = await sc_track(link or query, http)
            return [t] if t else []
        mine = await asyncio.to_thread(in_files, query)
        got = await asyncio.gather(audius("tracks/search", http, query=query), sc_search(query, http), sc_guess(query, http), return_exceptions=True)
    for g in got:
        if isinstance(g, BaseException):
            log.info("music search: %s", type(g).__name__)
    out, seen = [], set()
    rank = {"file": 0.2, "sc": 0.05, "audius": 0.0}
    for t in sorted([*mine, *(t for g in got if isinstance(g, list) for t in g)], key=lambda t: -(fit(query, t) + rank[t["src"]])):
        name = (tuple(words(t["title"])), tuple(words(t["artist"])))
        if fit(query, t) >= 0.6 and name not in seen:
            seen.add(name)
            out.append(t)
    return out[:n]


async def mood(query: str, n: int = 20) -> list[dict[str, Any]]:
    """«Щось спокійне», «lofi»: no exact song is meant, so every time it is a different handful."""
    async with httpx.AsyncClient(timeout=8, follow_redirects=True) as http:
        kind = next((g for w, g in KINDRED.items() if w in query.casefold()), "")
        got = await asyncio.gather(audius("tracks/search", http, query=query, limit=50), *([audius("tracks/trending", http, genre=kind, time="month")] if kind else []),
                                   return_exceptions=True)
    if isinstance(got[0], (httpx.HTTPError, ValueError)) and len(got) < 2:
        raise got[0]
    songs = list({t["id"]: t for g in got if isinstance(g, list) for t in g if 60 < t.get("duration", 0) < 1200}.values())
    return spread(rested(songs)[:n])


async def resolve(i: str) -> dict[str, Any] | None:
    """A sound for a song that was only heard elsewhere."""
    with _lock:
        t = known(load(), i)
    if t is None or t["src"] != "seen" or t.get("via"):
        return t
    want = f"{t['artist']} {t['title']}"
    hit = next((x for x in await find(want) if fit(want, x) >= 0.8), None)
    if hit is None:
        return None
    with _lock:
        d = load()
        if i in d["tracks"]:
            # the song keeps its own id, so what was learned about it stays
            d["tracks"][i]["via"] = {k: hit[k] for k in ("src", "ref", "cover", "duration", "link", "genre", "pic") if hit.get(k)}
            if hit["src"] == "file":
                d["tracks"][i]["via"]["id"] = hit["id"]
            save(d)
            return d["tracks"][i]
    return None


# ---- learning ----

def part_of(now: datetime) -> str:
    h = now.hour
    return "night" if h < 5 or h >= 23 else "morning" if h < 11 else "day" if h < 18 else "evening"


def moment(mode: str = "", now: datetime | None = None) -> dict[str, str]:
    return {"game": GAME, "mode": mode, "part": part_of(now or datetime.now())}


def heard(i: str, seconds: float, duration: float, end: str, at: dict[str, str], now: datetime | None = None, info: dict[str, Any] | None = None,
          auto: bool = False) -> str:
    """One listen is over: «done», «part» or «skip». `auto`: Skynet chose the song, so hearing it out says little about taste."""
    how = "done" if end == "done" or (duration and seconds >= min(duration * 0.6, 240)) else "skip" if end == "skip" and seconds < 30 else "part"
    if how == "part" and seconds < 15:
        return ""  # stopped at once: says nothing about the song
    with _lock:
        d = load()
        t = known(d, i) or info
        if t is None:
            return ""
        keep(d, [t])
        if duration and not t.get("duration"):
            d["tracks"][i]["duration"] = round(duration, 1)
        d["plays"].append([i, (now or datetime.now()).isoformat(timespec="minutes"), "auto" if auto and how == "done" else how,
                           at.get("game", ""), at.get("mode", ""), at.get("part", "")])
        save(d)
    if how == "done" and not auto and t.get("artist"):
        from . import about

        about.heard(f"{t['artist']} — {t['title']}")
    return how


MUSIC_APPS = re.compile(r"spotify|soundcloud|deezer|applemusic|itunes|zunemusic|media.?player|aimp|foobar|winamp|vlc|tidal|yandex.?music|musicbee", re.I)
CHANNEL = re.compile(r"\s*- topic$|vevo$", re.I)


def is_song(title: str, artist: str, app: str) -> bool:
    """Windows calls every video in a browser «music»: only what is named like a song is learned from."""
    if MUSIC_APPS.search(app):
        return bool(title and artist)
    return bool(artist and CHANNEL.search(artist)) or bool(re.search(r"\S \W* ?[-–—] \S", title) and len(title) < 90)


def seen(title: str, artist: str, app: str, at: dict[str, str], now: datetime | None = None) -> bool:
    """A song played in another program."""
    if not is_song(title, artist, app):
        return False
    from skynet_core.desktop_media import _queries

    clean = _queries(title, CHANNEL.sub("", artist))[0]
    a, t = clean.get("artist_name", artist), clean.get("track_name", title)
    x = track("seen", f"{a}|{t}".casefold(), t, a)
    return bool(heard(x["id"], 60, 60, "done", at, now, info=x))


WEIGHT = {"done": 1.0, "auto": 0.2, "part": 0.3, "skip": -1.0}  # auto: Skynet chose it and the person only did not mind


def scores(d: dict[str, Any], at: dict[str, str], now: datetime) -> dict[str, dict[str, Any]]:
    """For every known song: how it fits this moment, how it is liked at all, and when it sounded last."""
    out: dict[str, dict[str, Any]] = {}
    for i, when, how, game, mode, part in d["plays"]:
        t = datetime.fromisoformat(when)
        age = max((now - t).total_seconds() / 86400, 0)
        w = WEIGHT.get(how, 0) * 0.5 ** (age / 45)  # half as important after a month and a half
        near = 1.0 if at.get("game") and game == at["game"] else 0.7 if at.get("mode") and mode == at["mode"] and not at.get("game") \
            else 0.35 if part == at.get("part") and not game and not at.get("game") else 0
        x = out.setdefault(i, {"here": 0.0, "all": 0.0, "n": 0, "skips": 0, "last": t})
        x["here"] += w * near
        x["all"] += w
        x["n"] += how != "skip"
        x["skips"] += how == "skip"
        x["last"] = max(x["last"], t)
    return out


def weight(t: dict[str, Any], s: dict[str, Any] | None, now: datetime) -> float:
    if s is None:
        return 0.8 if t.get("liked") else 0.45
    if s["skips"] >= 3 and s["skips"] > s["n"]:
        return 0  # passed over again and again
    if s["skips"] and not s["n"] and now - s["last"] < timedelta(days=30):
        return 0  # passed over at the first meeting
    w = 0.3 + 1.6 * math.log1p(max(s["here"], 0)) + 0.35 * math.log1p(max(s["all"], 0)) + (0.4 if t.get("liked") else 0)
    if s["here"] < 0:
        w *= 0.25
    hours = (now - s["last"]).total_seconds() / 3600
    return w * (0.04 if hours < 3 else 0.3 if hours < 24 else 0.7 if hours < 72 else 1)


def spread(tracks: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """The same songs so that one artist does not play twice in a row, when it can be avoided."""
    left, out = list(tracks), []
    while left:
        count = Counter(t.get("artist", "").casefold() for t in left)
        last = out[-1].get("artist", "").casefold() if out else None
        other = [t for t in left if t.get("artist", "").casefold() != last] or left
        # an artist with more than half of what is left must go now, or they will have to go in a row at the end
        big = next((t for t in other if count[t.get("artist", "").casefold()] * 2 > len(left)), other[0])
        left.remove(big)
        out.append(big)
    return out


def mix(at: dict[str, str], n: int = 25, now: datetime | None = None, rng: random.Random | None = None,
        new: Iterable[dict[str, Any]] = (), d: dict[str, Any] | None = None) -> list[dict[str, Any]]:
    """Songs for this moment. Favourites take at most 40 %, one artist at most a fifth, and there is always room for what
    is played rarely and for `new` songs nobody has heard here yet."""
    now, rng = now or datetime.now(), rng or random.Random()
    d = d or load()
    s = scores(d, at, now)
    pool = {i: t for i, t in {**_files, **d["tracks"]}.items() if not t.get("set")}
    n = max(1, min(n, 100))
    ranked = sorted((i for i in s if s[i]["n"] >= 3), key=lambda i: -s[i]["all"])
    loved = set(ranked[:max(3, len(ranked) // 3)])
    if at.get("game") and any(x["here"] > 0 for x in s.values()):  # what sounds in games is rarely what sounds at night
        pool = {i: t for i, t in pool.items() if s.get(i, {}).get("here", 0) >= 0}
    cand = {i: weight(t, s.get(i), now) for i, t in pool.items()}
    fresh = [t for t in new if t["id"] not in s]
    cand.update({t["id"]: 0.6 for t in fresh})
    pool.update({t["id"]: t for t in fresh})
    # weighted draw without return (Efraimidis and Spirakis): a heavier song comes earlier, but not always
    drawn = sorted((i for i, w in cand.items() if w > 0), key=lambda i: -(rng.random() ** (1 / cand[i])))
    artists = {pool[i].get("artist", "").casefold() for i in drawn}
    each = max(math.ceil(n * 0.2), 1) if len(artists) >= 5 else max(math.ceil(n / max(len(artists), 1)), 1)
    first = {t["id"] for t in fresh}
    out = [i for i in drawn if i in first][:n // 7]  # a few unknown songs always get in
    who: Counter[str] = Counter(pool[i].get("artist", "").casefold() for i in out)
    top = 0
    for strict in (True, False):
        for i in drawn:
            if len(out) >= n:
                break
            a = pool[i].get("artist", "").casefold()
            if i in out or (a and who[a] >= each) or (strict and i in loved and top >= math.ceil(n * 0.4)):
                continue
            out.append(i)
            who[a] += 1
            top += i in loved
    return spread([pool[i] for i in out])


GENRES = {"Electronic", "Rock", "Metal", "Alternative", "Hip-Hop/Rap", "Experimental", "Punk", "Folk", "Pop", "Ambient", "Soundtrack", "World",
          "Jazz", "Acoustic", "Funk", "R&B/Soul", "Classical", "Reggae", "Country", "Blues", "Latin", "Lo-Fi", "Hyperpop", "Dancehall",
          "Techno", "Trap", "House", "Tech House", "Deep House", "Disco", "Electro", "Jungle", "Progressive House", "Hardstyle", "Glitch Hop",
          "Trance", "Future Bass", "Future House", "Tropical House", "Downtempo", "Drum & Bass", "Dubstep", "Jersey Club", "Vaporwave", "Moombahton"}
_genre: dict[str, str] = {}


async def genre_of(artist: str, http: httpx.AsyncClient) -> str:
    if artist not in _genre:
        r = await http.get("https://itunes.apple.com/search", params={"term": artist, "entity": "musicArtist", "limit": 1})
        _genre[artist] = str(next((x.get("primaryGenreName") for x in r.json().get("results") or []), "") or "")
    return _genre[artist]


async def fresh_for(at: dict[str, str], n: int, now: datetime | None = None) -> list[dict[str, Any]]:
    """New songs of the kinds that sound at this moment, from artists the person may not know."""
    d = load()
    s = scores(d, at, now or datetime.now())
    best = sorted((i for i in s if s[i]["here"] > 0 and i in d["tracks"]), key=lambda i: -s[i]["here"])[:30]
    if not best:
        return []
    kinds: Counter[str] = Counter()
    try:
        async with httpx.AsyncClient(timeout=6, follow_redirects=True) as http:
            asked = 0
            for i in best:
                t = d["tracks"][i]
                g = t.get("genre") or (t.get("via") or {}).get("genre") or ""
                if not g and t["artist"] and (asked < 4 or t["artist"] in _genre):
                    asked += t["artist"] not in _genre
                    g = await genre_of(t["artist"], http)
                if g in GENRES:
                    kinds[g] += 1
            got = await asyncio.gather(*(audius("tracks/trending", http, genre=g, time="month") for g, _ in kinds.most_common(3)), return_exceptions=True)
    except (httpx.HTTPError, ValueError):
        return []  # no network: the mix is made of what is known
    out = [t for g in got if isinstance(g, list) for t in g if t["id"] not in d["tracks"] and 60 < t.get("duration", 0) < 600]
    random.shuffle(out)
    return out[:n]


# ---- playlists ----

def lists(d: dict[str, Any] | None = None) -> list[dict[str, Any]]:
    return (d or load())["lists"]


def named(name: str, d: dict[str, Any] | None = None) -> dict[str, Any] | None:
    n = " ".join(name.casefold().split()).strip(" «»\"'.")
    n = re.sub(r"^(?:мій |мою |мої )?(?:плейлист|плейліст|playlist|мікс)\s*[«\"]?", "", n).strip(" «»\"'")
    all_ = lists(d)
    return next((p for p in all_ if p["id"] == name or p["name"].casefold() == n), None) or \
        next((p for p in all_ if len(n) > 2 and (n in p["name"].casefold() or p["name"].casefold() in n)), None)


def put(name: str, tracks: list[dict[str, Any]], when: dict[str, str] | None = None, by: str = "me", pid: str = "") -> dict[str, Any]:
    """A new playlist, or a changed one when `pid` is given."""
    name = " ".join(name.split())[:40]
    if not name:
        raise ValueError("Назви плейлист")
    with _lock:
        d = load()
        p = next((x for x in d["lists"] if x["id"] == pid), None)
        if p is None:
            if any(x["name"].casefold() == name.casefold() for x in d["lists"]):
                raise ValueError(f"Плейлист «{name}» уже є")
            if len(d["lists"]) >= MAX_LISTS:
                raise ValueError(f"Уже {MAX_LISTS} плейлистів, спершу прибери зайві")
            p = {"id": secrets.token_hex(5), "by": by, "tracks": [], "when": {}}
            d["lists"].insert(0, p)
        p.update(name=name, tracks=list(dict.fromkeys(keep(d, tracks)))[:500])
        if when is not None:
            _tie(d, p, when)
        save(d)
        return p


def _tie(d: dict[str, Any], p: dict[str, Any], when: dict[str, str]) -> None:
    """One moment belongs to one playlist: the last one tied wins."""
    p["when"] = {k: str(v)[:60] for k, v in when.items() if k in ("game", "mode", "part") and v}
    for x in d["lists"]:
        if x is not p:
            x["when"] = {k: v for k, v in x["when"].items() if p["when"].get(k, "").casefold() != v.casefold()}


def tie(pid: str, when: dict[str, str]) -> None:
    with _lock:
        d = load()
        p = next((x for x in d["lists"] if x["id"] == pid), None)
        if p is None:
            raise KeyError(pid)
        _tie(d, p, when)
        save(d)


def drop(pid: str) -> str:
    with _lock:
        d = load()
        p = next((x for x in d["lists"] if x["id"] == pid), None)
        if p is None:
            raise KeyError(pid)
        d["lists"].remove(p)
        save(d)
        return p["name"]


def like(t: dict[str, Any], on: bool) -> None:
    with _lock:
        d = load()
        keep(d, [known(d, t["id"]) or t])
        d["tracks"][t["id"]]["liked"] = on
        save(d)


def forget() -> None:
    """Everything learned; the playlists and likes the person made stay."""
    with _lock:
        d = load()
        d["plays"], d["no"], d["sent"] = [], {}, []
        save(d)


def same_game(a: str, b: str) -> bool:
    """«CS2», «кс2» and «Counter-Strike 2» are one game."""
    from .tools import pc

    def forms(x: str) -> set[str]:
        x = pc.spoken_to_app(x).casefold()
        latin = "".join(re.findall(r"\w+", x.translate(pc._TRANSLIT)))
        parts = re.findall(r"[^\W\d]+|\d+", x)
        short = "".join(p if p.isdigit() else p[0] for p in parts) if len(parts) > 1 else ""
        return {f for f in ("".join(re.findall(r"\w+", x)), latin, short) if len(f) > 1}

    def heard_as(x: str) -> set[str]:
        return {f.replace("k", "c") for f in forms(x)}  # «кс» is «cs»

    return bool(a and b) and bool(heard_as(a) & heard_as(b))


def for_moment(at: dict[str, str], d: dict[str, Any] | None = None) -> dict[str, Any] | None:
    """The playlist tied to this moment: a game first, then a mode, then the part of the day."""
    all_ = lists(d)
    if at.get("game"):
        return next((p for p in all_ if same_game(p["when"].get("game", ""), at["game"])), None)
    for k in ("mode", "part"):
        if at.get(k) and (hit := next((p for p in all_ if p["when"].get(k, "").casefold() == at[k].casefold()), None)):
            return hit
    return None


def mixes(now: datetime | None = None, d: dict[str, Any] | None = None) -> list[dict[str, Any]]:
    """Moments Skynet already knows enough about, the most listened first."""
    d = d or load()
    since = ((now or datetime.now()) - timedelta(days=90)).isoformat()
    have: dict[tuple[str, str], Counter[str]] = {}
    for i, when, how, game, mode, part in d["plays"]:
        if how == "skip" or when < since:
            continue
        for k, v in (("game", game), ("mode", mode if not game else ""), ("part", part if not game and not mode else "")):
            if v:
                have.setdefault((k, v), Counter())[i] += 1
    out = []
    for (k, v), c in sorted(have.items(), key=lambda x: -sum(x[1].values())):
        if len(c) < MIX_FROM:
            continue
        top = [known(d, i) for i, _ in c.most_common(8)]
        out.append({"id": f"{k}:{v}", "name": PARTS.get(v, v) if k == "part" else v, "when": {k: v}, "n": len(c),
                    "covers": [x["cover"] for t in top if t and (x := shown(t)).get("cover")][:4]})
    return out[:8]


def view() -> dict[str, Any]:
    """Everything the Music tab shows."""
    d = load()
    n = Counter(i for i, _, how, *_ in d["plays"] if how != "skip")
    return {"lists": [{**p, "n": len(p["tracks"]), "tracks": [shown(t) for i in p["tracks"] if (t := known(d, i))]} for p in d["lists"]],
            "mixes": mixes(d=d), "often": [shown(t) for i, _ in n.most_common(12) if (t := known(d, i))],
            "liked": [shown(t) for t in d["tracks"].values() if t.get("liked")][::-1][:200],
            "files": len(_files), "folders": d["folders"], "game": GAME, "plays": len(d["plays"])}


def rested(tracks: list[dict[str, Any]], now: datetime | None = None, d: dict[str, Any] | None = None) -> list[dict[str, Any]]:
    """The same songs in a new order: nearer the beginning is likelier, what has just been put on goes last, what was passed over is left out."""
    now, d = now or datetime.now(), d or load()
    lately = (now - timedelta(days=3)).isoformat()
    s = scores(d, {}, now)
    old = {i for i, when in d["sent"] if when > lately} | {i for i, x in s.items() if x["last"].isoformat() > lately}
    good = [t for t in tracks if t["id"] not in s or weight(t, s[t["id"]], now) > 0]
    order = sorted(range(len(good)), key=lambda k: -(random.random() ** (1 + k / 12)))
    return [good[k] for k in sorted(order, key=lambda k: good[k]["id"] in old)]


def sent(tracks: list[dict[str, Any]], now: datetime | None = None) -> None:
    """What was put on now is not the first thing to put on next time."""
    with _lock:
        d = load()
        when = (now or datetime.now()).isoformat(timespec="minutes")
        d["sent"] = [*d["sent"], *([t["id"], when] for t in tracks)][-300:]
        save(d)


async def from_taste(n: int = 12) -> list[dict[str, Any]]:
    """Songs of the artists the person named or keeps coming back to (one from each at a time), and new ones of the same kinds."""
    async with httpx.AsyncClient(timeout=5, follow_redirects=True) as http:
        names = await liked_artists(http)
        some = random.sample(names, min(len(names), 6))
        pages = await asyncio.gather(*(sc_artist(a, http) for a in some), return_exceptions=True)
        have = load()["artists"]
        kinds = list(dict.fromkeys(g for a in some if (g := (have.get(a.casefold()) or {}).get("genre")) in GENRES))[:2]
        got = await asyncio.gather(*(audius("tracks/trending", http, time="month", **({"genre": g} if g else {})) for g in kinds or [""]), return_exceptions=True)
    new = rested([t for g in got if isinstance(g, list) for t in g[:40] if 60 < t.get("duration", 0) < 600])
    mine = [{**t, "take": 1, "shuffle": True} for t in pages if isinstance(t, dict)]
    out: list[dict[str, Any]] = []
    while len(out) < n and (mine or new):  # the person's own first, then one unknown after every two
        out += [mine.pop(0) for _ in range(2) if mine]
        out += [new.pop(0)] if new else []
    return out[:n]


async def songs_for(at: dict[str, str], n: int = 25) -> tuple[str, list[dict[str, Any]]]:
    """(name, songs) for a moment: its own playlist, else a fresh mix with something new in it."""
    d = load()
    p = for_moment(at, d)
    if p and p["tracks"]:
        songs = [t for i in p["tracks"] if (t := known(d, i))]
        s = scores(d, at, datetime.now())
        # the whole playlist, but what sounded today goes to the end
        songs.sort(key=lambda t: (random.random() + (0.8 if t["id"] in s and datetime.now() - s[t["id"]]["last"] < timedelta(hours=20) else 0)))
        return p["name"], spread(songs)

    async def soon(what: Any) -> list[dict[str, Any]]:
        try:
            return await asyncio.wait_for(what, 7)
        except (httpx.HTTPError, ValueError, asyncio.TimeoutError):
            return []

    new, taste, _ = await asyncio.gather(soon(fresh_for(at, max(2, n // 4))), soon(from_taste()), asyncio.to_thread(scan))
    got = await asyncio.to_thread(mix, at, n, None, None, new)
    learned = sum(1 for x in scores(d, at, datetime.now()).values() if x["here"] > 0)
    if learned < 8:  # too little is known about this moment: what the person said they like leads
        got = [t for t in got if t["id"] in _files or t.get("liked") or weight(t, scores(d, at, datetime.now()).get(t["id"]), datetime.now()) > 0.45]
    first, second = (got, taste) if learned >= 8 else (taste, got)
    out = [t for pair in zip_longest(first, second) for t in pair if t]
    out = list({t["id"]: t for t in out}.values())[:n]
    late = {i for i, when in d["sent"] if when > (datetime.now() - timedelta(hours=12)).isoformat()}
    out.sort(key=lambda t: t["id"] in late and not t.get("take"))
    return next((PARTS.get(v, v) for k in ("game", "mode", "part") if (v := at.get(k))), "Мікс"), [{**t, "auto": True} for t in out]


# ---- which game is on ----

def game_now() -> str:
    """The running game by its proper name: Steam tells its own, others are known by the folder of the window in front."""
    import sys

    if sys.platform != "win32":
        return ""
    import winreg

    try:
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, r"Software\Valve\Steam") as k:
            app = int(winreg.QueryValueEx(k, "RunningAppID")[0])
        if app:
            from skynet_core.apps import steam_games, steam_root

            if app not in _steam:
                _steam.update({int(g.target.rsplit("/", 1)[-1]): g.name for g in steam_games(steam_root())})
                _steam.setdefault(app, "")
            if _steam[app]:
                return _steam[app]
    except (OSError, ValueError):
        pass
    try:
        import ctypes

        import psutil

        pid = ctypes.c_ulong()
        ctypes.windll.user32.GetWindowThreadProcessId(ctypes.c_void_p(ctypes.windll.user32.GetForegroundWindow()), ctypes.byref(pid))
        exe = Path(psutil.Process(pid.value).exe())
        for folder, name in _epic_folders().items():
            if exe.is_relative_to(folder):
                return name
        tied = [p["when"]["game"] for p in lists() if p["when"].get("game")]  # any program the person tied a playlist to
        return next((g for g in tied if same_game(g, exe.stem)), "")
    except Exception:  # noqa: BLE001 - a protected process, no window in front
        return ""


_steam: dict[int, str] = {}
_epic: dict[str, str] = {}
_epic_at: datetime | None = None


def _epic_folders() -> dict[str, str]:
    global _epic_at
    if _epic_at is None or datetime.now() - _epic_at > timedelta(minutes=30):
        import os

        _epic_at = datetime.now()
        _epic.clear()
        for f in (Path(os.environ.get("ProgramData", r"C:\ProgramData")) / "Epic" / "EpicGamesLauncher" / "Data" / "Manifests").glob("*.item"):
            try:
                x = json.loads(f.read_text("utf-8", "replace"))
                _epic[str(x["InstallLocation"])] = str(x["DisplayName"])
            except (OSError, ValueError, KeyError, TypeError):
                continue
    return _epic


def offer_for(game: str, now: datetime | None = None) -> dict[str, Any] | None:
    """A game has just started: is there music for it, and does the person want to hear about it."""
    now, d = now or datetime.now(), load()
    no = d["no"].get(game)
    if no and no[0] >= 2 and now - datetime.fromisoformat(no[1]) < timedelta(days=30):
        return None
    p = for_moment({"game": game}, d)
    if p and p["tracks"]:
        return {"game": game, "name": p["name"], "when": {"game": game}}
    m = next((m for m in mixes(now, d) if m["when"].get("game") == game), None)
    return {"game": game, "name": f"мікс для {game}", "when": m["when"]} if m else None


def refused(game: str, no: bool, now: datetime | None = None) -> None:
    with _lock:
        d = load()
        if no:
            d["no"][game] = [d["no"].get(game, [0])[0] + 1, (now or datetime.now()).isoformat(timespec="minutes")]
        else:
            d["no"].pop(game, None)
        save(d)


async def loop(every: float = 6) -> None:
    """Watches which game is on. Music starts by itself only when the person allowed that; otherwise it is offered once."""
    global GAME
    from .tools import appctl

    while True:
        await asyncio.sleep(every)
        try:
            now = await asyncio.to_thread(game_now)
            if now == GAME:
                continue
            GAME = now
            if not now or not appctl.listening() or NOW.get("playing") or appctl.CONTEXT.get("music"):
                continue
            offer = await asyncio.to_thread(offer_for, now)
            if offer:
                appctl.tell("player.offer", {**offer, "auto": appctl.CONTEXT.get("music_self") is True})
        except Exception:  # noqa: BLE001 - music never breaks the core
            log.exception("game watch")


def host_ok(url: str) -> bool:
    """A cover may be fetched only from an ordinary https address."""
    u = urlsplit(url)
    return u.scheme == "https" and bool(u.hostname) and "." in (u.hostname or "") and not re.fullmatch(r"[\d.]+|.*\.(local|internal|lan)", u.hostname or "")
