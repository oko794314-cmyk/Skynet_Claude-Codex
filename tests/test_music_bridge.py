"""Music in the tab the person has open: the real extension in a real Chromium, on a stand-in SoundCloud page."""
from __future__ import annotations

import asyncio
import base64
import hashlib
import json
import os
import shutil
from pathlib import Path

import pytest

from skynet import modes, webbridge
from skynet.tools import appctl, music
from skynet.tools.base import ToolError

EXT = Path(__file__).resolve().parent.parent / "extension"
# The same class names as the live site (checked 2026-12-23); search and playing work in the page, without reloading.
PAGE = """<!doctype html><meta charset="utf-8"><title>SoundCloud</title><form class="headerSearch"><input name="q"><button class="headerSearch__submit">s</button></form>
<div id="list"></div><div class="playControls"><button class="playControls__play">p</button><button class="playControls__next">n</button>
<a class="playbackSoundBadge__titleLink" title=""></a></div><script>
let songs = [], at = -1; window.loads = (window.loads || 0) + 1;
const $ = (q) => document.querySelector(q);
const set = (i, on) => { at = i; $('.playbackSoundBadge__titleLink').title = songs[i] || ''; $('.playControls__play').classList.toggle('playing', on); };
const results = (q) => { songs = q === 'немає такого' ? [] : [q + ' one', q + ' two'];
  $('#list').innerHTML = songs.length ? '<div class="searchList__item"><a class="soundTitle__title" href="/a/sets/mix">mix</a><button class="sc-button-play" onclick="set(1, true)">x</button></div>' + songs.map((s, i) => `<div class="searchList__item"><a class="soundTitle__title" href="/a/${encodeURIComponent(s)}">${s}</a><button class="sc-button-play" onclick="LOGIN ? login() : set(${i}, true)">x</button></div>`).join('') : '<div class="searchList__empty">no</div>'; };
const LOGIN = location.hash === '#guest';
const login = () => { document.body.insertAdjacentHTML('beforeend', '<div class="authModal" style="width:300px">sign in</div>'); };
$('form').onsubmit = (e) => { e.preventDefault(); const q = $('input').value; history.pushState(0, '', '/search?q=' + encodeURIComponent(q) + location.hash); setTimeout(() => results(q), 150); };
$('.playControls__play').onclick = () => { if (at >= 0) set(at, !$('.playControls__play').classList.contains('playing')); };
$('.playControls__next').onclick = () => set((at + 1) % songs.length, true);
const q = new URLSearchParams(location.search).get('q'); if (q) results(q);
</script>"""


def test_extension_id_and_reach():
    m = json.loads((EXT / "manifest.json").read_text("utf-8"))
    digest = hashlib.sha256(base64.b64decode(m["key"])).hexdigest()[:32]
    assert "".join(chr(97 + int(c, 16)) for c in digest) == webbridge.EXTENSION_ID
    assert m["host_permissions"] == ["https://soundcloud.com/*", "http://127.0.0.1/*"] and "sessions" in m["permissions"]
    assert m["optional_host_permissions"] == ["https://*/*", "http://*/*"]  # other sites only after Chrome itself asked the person


async def test_a_web_page_cannot_connect():
    from websockets.asyncio.client import connect
    from websockets.exceptions import InvalidStatus

    server = asyncio.create_task(webbridge.run(18797))
    await asyncio.sleep(0.3)
    try:
        for origin in ("https://evil.example", None):
            with pytest.raises(InvalidStatus):
                async with connect("ws://127.0.0.1:18797", origin=origin):
                    pass
        assert not webbridge.state()["connected"]
    finally:
        server.cancel()


def test_plain_music_is_background_not_youtube():
    assert modes.step("включи музику") == ("music", {"action": "play"})
    assert modes.step("увімкни музику океан ельзи") == ("music", {"action": "play", "query": "океан ельзи"})
    assert modes.step("увімкни музику на ютубі")[0] == "play_youtube"


@pytest.mark.skipif(not (os.path.exists("/opt/pw-browsers/chromium") or shutil.which("chromium")), reason="needs Chromium")
@pytest.mark.xdist_group("bridge")
async def test_plays_in_the_open_tab(tmp_path, monkeypatch):
    from playwright.async_api import async_playwright

    exe = "/opt/pw-browsers/chromium" if os.path.exists("/opt/pw-browsers/chromium") else shutil.which("chromium")
    server = asyncio.create_task(webbridge.run())
    async with async_playwright() as pw:
        ctx = await pw.chromium.launch_persistent_context(str(tmp_path / "p"), executable_path=exe, headless=False, args=[
            "--headless=new", "--no-sandbox", f"--disable-extensions-except={EXT}", f"--load-extension={EXT}"])
        try:
            await ctx.route("https://soundcloud.com/**", lambda r: r.fulfill(content_type="text/html", body=PAGE))
            tab = await ctx.new_page()
            await tab.goto("https://soundcloud.com/discover")
            work = await ctx.new_page()  # the person is looking at something else
            await work.goto("about:blank")
            for _ in range(60):
                if webbridge.state()["tabs"]:
                    break
                await asyncio.sleep(0.25)
            assert webbridge.state()["connected"] and webbridge.state()["tabs"] == 1

            monkeypatch.setitem(appctl.CONTEXT, "music_tab", True)  # the person chose their own tab in the music settings
            out = await music.play("Океан Ельзи")
            assert "у твоїй вкладці SoundCloud" in out and "Океан Ельзи one" in out  # the track, not the playlist above it
            assert await tab.evaluate("window.loads") == 1  # inside the page: no reload, nothing opened
            assert len(ctx.pages) == 3 and await work.evaluate("document.visibilityState") == "visible"
            assert "Океан Ельзи two" in await music.music("next")
            assert (await music.music("pause")).startswith("пауза")
            assert "Океан Ельзи two" in await music.play()  # «включи музику» goes on from where it was
            assert "Скрябін one" in await music.play("Скрябін")
            with pytest.raises(ToolError, match="нічого не знайшов"):
                await music.play("немає такого")
            await tab.goto("https://soundcloud.com/#guest")
            assert (await webbridge.ask("play", query="Хайд"))["code"] == "login"
        finally:
            await ctx.close()
            server.cancel()
    await asyncio.sleep(0.2)
    assert not webbridge.state()["connected"]
