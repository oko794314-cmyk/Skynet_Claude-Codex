"""The player inside SkyNet: what it learns, what it offers, and how it really sounds in the window."""
from __future__ import annotations

import asyncio
import os
import random
import shutil
import socket
import subprocess
from collections import Counter
from datetime import datetime, timedelta
from pathlib import Path

import httpx
import pytest
from fastapi.testclient import TestClient

from skynet import about, config, memory, player, runguard, winenv
from skynet.tools import appctl, music
from skynet.tools.base import ToolError
from skynet_core import desktop_media
from skynet_core.config import Config
from skynet_core.server import create_app
from tests.conftest import ScriptedLLM

UI = Path(__file__).resolve().parents[1] / "desktop" / "ui"
CHROME = "/opt/pw-browsers/chromium" if os.path.exists("/opt/pw-browsers/chromium") else shutil.which("chromium")
NOW = datetime(2027, 1, 5, 20, 0)
GAME = {"game": "Counter-Strike 2", "mode": "", "part": "evening"}


@pytest.fixture(autouse=True)
def home(tmp_path, monkeypatch):
    monkeypatch.setattr(config, "home", lambda: tmp_path)
    monkeypatch.setattr(winenv, "folder", lambda kind: tmp_path / kind)
    monkeypatch.setattr(player, "_scanned", None)
    monkeypatch.setattr(player, "GAME", "")
    monkeypatch.setattr(desktop_media, "OWN", desktop_media.OWN)
    for d in (player._files, player.FOUND, player.NOW):
        d.clear()
    desktop_media.OWN.take(None)
    (tmp_path / "Music").mkdir()
    yield tmp_path
    desktop_media.OWN.take(None)


def song(n: int, artist: str, **more):
    return player.track("audius", f"{artist}{n}", f"Song {n}", artist, duration=200, **more)


def listen(t, at=GAME, times=1, end="done", ago=5.0):
    for k in range(times):
        player.heard(t["id"], 200 if end == "done" else 5, 200, end, at, NOW - timedelta(days=ago + k), info=t)


# ---- learning ----

def test_mix_is_not_only_the_favourite():
    cats = [song(i, "Коти") for i in range(12)]
    for t in cats:
        listen(t, times=6)
    for i in range(24):
        listen(song(i, f"Гурт {i % 8}"))
    for seed in range(20):
        got = player.mix(GAME, 20, NOW, random.Random(seed))
        assert len(got) == 20 and len({t["id"] for t in got}) == 20
        who = [t["artist"] for t in got]
        assert max(Counter(who).values()) <= 4  # one artist: a fifth at most
        assert all(a != b for a, b in zip(who, who[1:]))


def test_mix_does_not_repeat_what_has_just_sounded_and_drops_the_skipped():
    old, fresh, bad = song(1, "А"), song(2, "Б"), song(3, "В")
    listen(old, times=3, ago=5)
    listen(old, ago=0.05)
    listen(fresh, times=3, ago=5)
    listen(bad, times=4, end="skip")
    firsts = Counter(player.mix(GAME, 1, NOW, random.Random(s))[0]["artist"] for s in range(200))
    assert firsts["Б"] > firsts["А"] * 3 and not firsts["В"]


def test_new_songs_get_a_place():
    for i in range(30):
        listen(song(i, f"Гурт {i}"), times=2)
    new = [song(i, f"Новий {i}") for i in range(6)]
    n = sum(t["artist"].startswith("Новий") for s in range(30) for t in player.mix(GAME, 20, NOW, random.Random(s), new=new))
    assert n / 30 >= 2


def test_games_do_not_mix_with_the_night():
    loud, quiet = song(1, "Гучні"), song(2, "Тихі")
    listen(loud, times=8)
    listen(quiet, {"game": "", "mode": "", "part": "night"}, times=8)
    firsts = Counter(player.mix(GAME, 1, NOW, random.Random(s))[0]["artist"] for s in range(100))
    assert firsts["Гучні"] > 70


async def test_offer_only_when_known_and_not_after_two_refusals(monkeypatch):
    assert player.offer_for("Counter-Strike 2", NOW) is None
    p = player.put("Катка", [song(1, "А")], {"game": "кс2"})
    got = player.offer_for("Counter-Strike 2", NOW)
    assert got and got["name"] == "Катка"  # «кс2» is the same game
    assert (await player.songs_for({"game": "CS2"}))[0] == "Катка"
    player.refused("Counter-Strike 2", True, NOW)
    assert player.offer_for("Counter-Strike 2", NOW)
    player.refused("Counter-Strike 2", True, NOW)
    assert player.offer_for("Counter-Strike 2", NOW) is None
    assert player.offer_for("Counter-Strike 2", NOW + timedelta(days=31))
    player.put("Інша", [song(2, "Б")], {"game": "CS2"})
    player.forget()
    assert {x["name"] for x in player.lists()} == {"Катка", "Інша"} and p["id"]


def test_a_video_in_a_browser_is_not_a_song():
    assert player.is_song("Океан Ельзи - Обійми", "Okean Elzy", "chrome")
    assert not player.is_song("Як зібрати ПК за годину", "Канал", "chrome")


@pytest.mark.parametrize("asked,ok", [("увімкни музику", True), ("постав щось спокійне", True), ("сідаю працювати", False), ("запусти кс", False), ("яка погода", False)])
def test_music_only_when_asked(asked, ok):
    assert runguard.may_play(asked, []) is ok


def test_yes_counts_only_after_a_question_about_music():
    assert runguard.may_play("так", [{"role": "assistant", "text": "Увімкнути музику?"}])
    assert not runguard.may_play("так", [{"role": "assistant", "text": "Закрити програму?"}])


def test_soundcloud_links():
    assert player.sc_link("see https://soundcloud.com/a-b/song-1?utm=x ok") == "https://soundcloud.com/a-b/song-1"
    assert player.sc_link("https://soundcloud.com/a/sets/mix") == "https://soundcloud.com/a/sets/mix"
    assert not player.sc_link("https://soundcloud.com/search/sounds?q=x") and not player.sc_link("https://evil.example/soundcloud")


# ---- taste ----

@pytest.fixture
def offline(monkeypatch):
    """No sites: the artist pages, the catalogue and Audius are stand-ins."""
    async def page(name, http):
        return player.track("sc", f"https://soundcloud.com/{player.slugs(name)[0]}", name, name, set=True)

    async def real(name, http):
        return None if name == "Невідомо" else name in ("Cavetown", "Скрябін", "Artist Seen")

    async def aud(path, http, **q):
        return [song(i, f"Новий {i % 9}") for i in range(30)]

    monkeypatch.setattr(player, "sc_artist", page); monkeypatch.setattr(player, "is_artist", real); monkeypatch.setattr(player, "audius", aud)


async def test_what_was_said_leads_and_adverts_do_not_count(offline, monkeypatch):
    monkeypatch.setattr(memory, "facts", lambda: ["Подобається Cavetown (наприклад, Devil Town)", "Подобається Піца", "Музика: любить «Dark Synthwave»", "Не подобається Скрябін"])
    for name in ("Сільпо", "CNBC-TV18", "Artist Seen"):
        about.saw("music", name, NOW)
    async with httpx.AsyncClient() as http:
        assert await player.liked_artists(http) == ["Cavetown", "Artist Seen"]
    firsts = set()
    for _ in range(6):
        _, songs = await player.songs_for({"part": "evening"})
        assert "Cavetown" in [t["artist"] for t in songs[:2]] and len({t["id"] for t in songs}) == len(songs) and all(t["auto"] for t in songs)
        firsts |= {t["id"] for t in songs[2:4]}
    assert len(firsts) > 3  # not one and the same


async def test_a_mood_is_another_handful_each_time(offline):
    seen = []
    for _ in range(5):
        got = await player.mood("synthwave", 10)
        player.sent(got[:3])
        seen += [t["id"] for t in got[:3]]
    assert len(set(seen)) == 15


def test_what_skynet_chose_itself_does_not_become_a_favourite():
    a, b = song(1, "Сам"), song(2, "Людина")
    for k in range(5):
        player.heard(a["id"], 200, 200, "done", GAME, NOW - timedelta(days=5 + k), a, auto=True)
        player.heard(b["id"], 200, 200, "done", GAME, NOW - timedelta(days=5 + k), b)
    s = player.scores(player.load(), GAME, NOW)
    assert s[b["id"]]["all"] > 4 * s[a["id"]]["all"]
    skip = song(3, "Набрид")
    player.heard(skip["id"], 5, 200, "skip", GAME, NOW - timedelta(days=1), skip, auto=True)
    assert skip["id"] not in {t["id"] for t in player.rested([a, b, skip], NOW)}


async def test_no_refusal_when_the_name_was_heard_wrong(offline, monkeypatch):
    async def none(q, n=12):
        return []

    said = []

    async def window(kind, args, wait=8):
        said.append(args["tracks"])
        return "грає"

    async def quiet():
        return None

    monkeypatch.setattr(player, "find", none); monkeypatch.setattr(appctl, "ask_window", window); monkeypatch.setattr(music, "_now", quiet)
    monkeypatch.setattr(memory, "facts", lambda: ["Музика: любить «Cavetown»"])
    out = await music.play("покислар псонг очень шестьдесят")
    assert out.startswith("саме «покислар") and said[0]
    out = await music.play("девіл таун кавтаун")
    assert "Cavetown" in out and said[1][0]["set"] and said[1][0]["shuffle"]


def test_names_in_two_alphabets():
    t = player.track("sc", "x", "Obiymy", "Okean Elzy")
    assert player.fit("Океан Ельзи", t) > 1 and player.slugs("Океан Ельзи")[:2] == ["okeanelzy", "okean-elzy"]


@pytest.mark.parametrize("asked,query,playing,ok", [("давай Imagine Dragons", "Imagine Dragons", False, True), ("не цю, іншу", "", True, True),
                                                    ("сідаю працювати", "lofi", False, False), ("запусти кс", "gaming mix", False, False)])
def test_a_named_artist_is_a_request(asked, query, playing, ok):
    assert runguard.may_play(asked, [], query, playing) is ok


# ---- the window's side of the core ----

def tone(path: Path, seconds: float = 3, **tags) -> Path:
    args = [a for k, v in tags.items() for a in ("-metadata", f"{k}={v}")]
    subprocess.run(["ffmpeg", "-loglevel", "error", "-f", "lavfi", "-i", f"sine=f=440:d={seconds}", *args, str(path)], check=True)
    return path


needs_ffmpeg = pytest.mark.skipif(not shutil.which("ffmpeg"), reason="needs ffmpeg")


def app(home: Path, token: str):
    return create_app(Config(workspace=home, autonomy="auto", mcp_config=home / "none.json", max_steps=4, max_retries=1, data_dir=home / "data"),
                      llm=ScriptedLLM([]), token=token, ui_dir=UI)


@needs_ffmpeg
def test_files_need_a_signed_address_and_open_folders(home, monkeypatch):
    from skynet_core.access import ACCESS

    tone(home / "Music" / "a.ogg", title="Тиша", artist="Хтось")
    auth = {"Authorization": "Bearer secret"}
    with TestClient(app(home, "secret")) as c:
        assert c.get("/player").status_code == 401
        got = c.get("/player/search", params={"q": "хтось тиша"}, headers=auth).json()
        url = got[0]["url"]
        part = c.get(url, headers={"Range": "bytes=0-99"})
        assert part.status_code == 206 and len(part.content) == 100 and part.headers["content-type"].startswith("audio/")
        assert c.get(url[:-2] + "zz").status_code == 403 and c.get(url.split("?")[0]).status_code in (401, 403)
        other = got[0]["id"]
        assert c.get(f"/player/cover/{other}?k={url.split('k=')[1]}").status_code == 403  # a key opens one thing only
        monkeypatch.setattr(type(ACCESS), "denied", lambda self, p, *a, **k: True)
        assert c.get(url).status_code == 404  # closed later: closed at once
        assert c.put("/player/folders", json={"folders": [str(home)]}, headers=auth).status_code == 403


def test_playlists_and_state(home):
    with TestClient(app(home, "")) as c:
        t = song(1, "А")
        player.met([t])
        p = c.post("/player/lists", json={"name": "Моя", "tracks": [t["id"], "nope"]}).json()
        assert p["tracks"] == [t["id"]] and c.post("/player/lists", json={"name": "моя"}).status_code == 409
        c.put(f"/player/lists/{p['id']}", json={"name": "Моя", "tracks": p["tracks"], "when": {"mode": "Робота"}})
        assert c.post("/player/like", json={"id": t["id"], "on": True}).json() == {"ok": True}
        v = c.get("/player").json()
        assert v["lists"][0]["when"] == {"mode": "Робота"} and v["liked"][0]["title"] == "Song 1"
        c.post("/player/state", json={"title": "Song 1", "artist": "А", "playing": True, "position": 5, "duration": 200})
        m = c.get("/system/media").json()
        assert m["app"] == "skynet" and m["playing"] and m["title"] == "Song 1"
        assert c.post("/system/media/next").json() == {"ok": True}
        assert [a["data"] for a in appctl.ACTIVITY if a["kind"] == "player.key"][-1] == {"action": "next"}
        c.post("/player/state", json={})
        assert c.get("/system/media").json() is None
        assert c.delete(f"/player/lists/{p['id']}").json() == {"name": "Моя"}


# ---- the real window ----

WIDGET = """<script>
const say = (method, value) => parent.postMessage(JSON.stringify({ method, value }), '*'); let pos = 0, on = false, dur = 5000, subs = {};
const url = new URLSearchParams(location.search).get('url'); let n = 0; const many = [0, 1, 2, 3].map((i) => ({ id: i, title: 'p' + i, policy: i < 2 ? 'SNIP' : 'ALLOW', permalink_url: 'https://soundcloud.com/page/p' + i, user: { username: 'Page' } }));
const ev = (m, v) => subs[m] && say(m, v), at = () => ({ currentPosition: pos, relativePosition: pos / dur });
addEventListener('message', (e) => { const m = JSON.parse(e.data);
  if (m.method === 'addEventListener') subs[m.value] = 1;
  if (m.method === 'play') { if (url.includes('blocked')) return ev('error'); on = true; ev('play', at()); }
  if (m.method === 'pause') { on = false; ev('pause', at()); }
  if (m.method === 'getDuration') say('getDuration', dur);
  if (m.method === 'getSounds') say('getSounds', many);
  if (m.method === 'skip') { n = m.value; pos = 0; on = true; ev('play', at()); }
  if (m.method === 'getCurrentSound' && url.endsWith('/page')) return say('getCurrentSound', many[n]);
  if (m.method === 'getCurrentSound') say('getCurrentSound', { title: 'x', policy: url.includes('snip') ? 'SNIP' : 'ALLOW' });
});
setInterval(() => { if (!on) return; pos += 100; ev('playProgress', at()); if (pos >= dur) { on = false; ev('finish', at()); } }, 100);
setTimeout(() => say('ready'), 50);
</script>"""


@needs_ffmpeg
@pytest.mark.skipif(not CHROME, reason="needs Chromium")
async def test_it_plays_inside_the_window(home, monkeypatch):
    import uvicorn
    from playwright.async_api import async_playwright

    tone(home / "Music" / "a.ogg", 2, title="Перша", artist="Я")
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        port = s.getsockname()[1]
    monkeypatch.setattr(music, "NOW", desktop_media.now_playing)
    server = uvicorn.Server(uvicorn.Config(app(home, "secret"), port=port, log_level="error"))
    run = asyncio.create_task(server.serve())
    sc = lambda name: player.track("sc", f"https://soundcloud.com/a/{name}", name, "Автор")  # noqa: E731
    try:
        async with async_playwright() as pw:
            b = await pw.chromium.launch(executable_path=CHROME, args=["--autoplay-policy=no-user-gesture-required"])
            page = await b.new_page()
            errors: list[str] = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            await page.route(lambda u: "127.0.0.1" not in u, lambda r: r.abort())
            await page.route("https://w.soundcloud.com/**", lambda r: r.fulfill(content_type="text/html", body=WIDGET))
            while not server.started:
                await asyncio.sleep(0.05)
            await page.goto(f"http://127.0.0.1:{port}/ui/v2/#skapi=http://127.0.0.1:{port}&sktoken=secret")
            for _ in range(100):
                if appctl.CONTEXT.get("tab"):
                    break
                await asyncio.sleep(0.1)
            state = "import('./core/player.js').then(({ player: p }) => p.now && { title: p.now.title, playing: p.now.playing })"

            mine = player.in_files("перша")
            out = await music.start([*mine, sc("blocked"), sc("snip"), sc("second")], "Моя катка")
            assert "грає всередині SkyNet: «Я — Перша»" in out and "Моя катка" in out
            assert desktop_media.now_playing()["title"] == "Перша"
            for _ in range(80):  # the file ends, the two that cannot be played are passed over
                now = await page.evaluate(state)
                if now["title"] == "second" and now["playing"]:
                    break
                await asyncio.sleep(0.1)
            assert now == {"title": "second", "playing": True}
            while not desktop_media.now_playing()["playing"]:  # the news is on its way to the core
                await asyncio.sleep(0.05)
            assert (await music.music("pause")).startswith("пауза") and not (await page.evaluate(state))["playing"]
            assert "second" in await music.music("play")
            for _ in range(80):
                if not (await page.evaluate(state))["playing"]:
                    break
                await asyncio.sleep(0.1)
            assert not (await page.evaluate(state))["playing"]  # the end of the queue: silence, nothing more by itself
            plays = {(player.load()["tracks"][i]["title"], how) for i, _, how, *_ in player.load()["plays"]}
            assert ("Перша", "done") in plays and ("second", "done") in plays and not any(t in ("blocked", "snip") for t, _ in plays)
            with pytest.raises(ToolError, match="не заграло"):
                await music.start([sc("blocked")])
            page_ = player.track("sc", "https://soundcloud.com/page", "Page", "Page", set=True)
            first = await music.start([{**page_, "shuffle": True}])  # an artist's page: only whole songs, every time another one
            assert "Page — p2" in first or "Page — p3" in first
            nxt = await music.music("next")
            assert {first.split("«")[1][:9], nxt.split("«")[1][:9]} == {"Page — p2", "Page — p3"}
            await asyncio.sleep(0.3)
            assert ("p2" if "p2" in first else "p3", "skip") in {(player.load()["tracks"][i]["title"], how) for i, _, how, *_ in player.load()["plays"]}
            assert not errors
            await b.close()
    finally:
        appctl._wake()
        server.should_exit = server.force_exit = True
        await run
