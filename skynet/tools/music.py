"""Music in the background: in the SoundCloud tab the person already has open, never full screen, never over their work.

Order: the open tab (through the extension) → what the computer already plays (media keys) → SkyNet's own small
player in a minimized window."""
from __future__ import annotations

import asyncio
import sys
from typing import Any, Callable
from urllib.parse import quote_plus

from .. import webbridge
from . import appctl, browser
from .base import ToolError, section, tool

section(__name__, "media")

NOW: Callable[[], dict[str, Any] | None] | None = None  # what Windows is playing, set by the app
DEFAULT = "lofi chill mix"
_page: Any = None  # SkyNet's own player


def _name(r: dict[str, Any]) -> str:
    return " — ".join(x for x in (r.get("artist"), r.get("title")) if x) or "музика"


async def _now() -> dict[str, Any] | None:
    if NOW is None:
        return None
    got = await asyncio.to_thread(NOW)
    if got is None:  # the reader starts with the first question
        for _ in range(12):
            await asyncio.sleep(0.1)
            got = await asyncio.to_thread(NOW)
            if got:
                break
    return got


async def _key(action: str, ok: Callable[[dict[str, Any]], bool]) -> dict[str, Any] | None:
    """A media key, and what plays after it (None when it did not help)."""
    from .pc import media_key

    media_key(action)
    for _ in range(20):
        await asyncio.sleep(0.16)
        got = await _now()
        if got and ok(got):
            return got
    return None


async def _open_in_browser() -> bool:
    """Is SoundCloud on the screen in some browser window? (Only the title of the active tab is visible.)"""
    if sys.platform != "win32":
        return False
    from .windows import windows

    try:
        return any("soundcloud" in t.lower() for _, t, _ in await asyncio.to_thread(windows))
    except Exception:  # noqa: BLE001
        return False


async def _own_page() -> Any:
    """A separate minimized window of SkyNet's browser, so the site the agent works with stays as it is."""
    global _page
    if _page is not None and not _page.is_closed():
        return _page
    was = browser._page if browser._page is not None and not browser._page.is_closed() else None
    first = was or await browser.page()
    cdp = await first.context.new_cdp_session(first)
    try:
        async with first.context.expect_page(timeout=8000) as opened:
            await cdp.send("Target.createTarget", {"url": "about:blank", "newWindow": True, "background": True})
        _page = await opened.value
    finally:
        await cdp.detach()
    browser._page = first  # the new window is not the page the agent reads and clicks
    await browser.window_state(_page, "minimized")
    if was is None:
        await browser.window_state(first, "minimized")  # opened only for the music: nothing to look at
    return _page


async def _own(query: str, hush: Callable[[], Any]) -> str:
    p = await _own_page()
    try:
        await p.goto(f"https://soundcloud.com/search/sounds?q={quote_plus(query)}", wait_until="domcontentloaded", timeout=15000)
        first = p.locator(".searchList__item a.soundTitle__title").first
        await first.wait_for(state="attached", timeout=12000)
        href = await first.get_attribute("href")
    except Exception:  # noqa: BLE001
        raise ToolError(f"на SoundCloud нічого не знайшов за «{query}»") from None
    await hush()  # what plays now stops first: not two songs at once
    # The site itself asks to sign in before it plays; its own embeddable player does not.
    await p.goto("https://w.soundcloud.com/player/?auto_play=true&visual=true&url=" + quote_plus(f"https://soundcloud.com{href}"),
                 wait_until="domcontentloaded", timeout=15000)
    button = p.locator(".playButton").first
    for attempt in range(10):
        try:
            if "playing" in (await button.get_attribute("class", timeout=3000) or ""):
                return " — ".join([x.strip() for x in (await p.evaluate("document.body.innerText")).split("\n") if x.strip()][:2])
            if attempt == 3:
                await button.click(timeout=2000)
        except Exception:  # noqa: BLE001 - the player is still loading
            pass
        await asyncio.sleep(0.6)
    raise ToolError("трек на SoundCloud не заграв")


async def _own_button(play: bool) -> bool:
    if _page is None or _page.is_closed():
        return False
    try:
        b = _page.locator(".playButton").first
        if ("playing" in (await b.get_attribute("class", timeout=2000) or "")) != play:
            await b.evaluate("b => b.click()")
        return True
    except Exception:  # noqa: BLE001
        return False


async def play(query: str = "") -> str:
    link = webbridge.state()
    why = ""
    if link["connected"] and link["tabs"]:
        r = await webbridge.ask("play", query=query)
        if r["ok"]:
            await _own_button(False)
            return f"грає у твоїй вкладці SoundCloud, фоном: «{_name(r)}»"
        why = r["message"]
        if r.get("code") in ("silent", "nothing"):  # the tab is fine, a second player beside it would only confuse
            raise ToolError(why)
    now = await _now()
    if not query and now:
        if now.get("playing"):
            return f"вже грає: «{_name(now)}»"
        got = await _key("play_pause", lambda m: bool(m.get("playing")))
        if got:
            return f"продовжив: «{_name(got)}»"
    if not query and await _own_button(True):
        return "продовжив музику SkyNet"
    if not why and not link["connected"] and await _open_in_browser():
        why = "бачу твою вкладку SoundCloud, але керувати нею зможу після під'єднання: SkyNet → Музика → «Під'єднати браузер»"

    async def hush() -> None:
        if _page is not None and not _page.is_closed() and await _own_button(False):
            return
        if now and now.get("playing"):
            await _key("play_pause", lambda m: not m.get("playing"))

    name = await _own(query or DEFAULT, hush)
    return f"грає фоном у згорнутому вікні SkyNet: «{name}»" + (f" ({why})" if why else "")


@tool("music", "Музика ФОНОМ: у вкладці SoundCloud, яку людина вже відкрила, інакше у згорнутому плеєрі. "
      "play (query; порожньо = продовжити), pause, next, prev, now (що грає).",
      {"action": {"type": "string", "enum": ["play", "pause", "next", "prev", "now"]},
       "query": {"type": "string", "maxLength": 120}}, ["action"], timeout=60)
async def music(action: str, query: str = "") -> str:
    query = " ".join(query.split())
    if action == "play":
        return await play(query)
    link = webbridge.state()
    if link["connected"] and link["tabs"]:
        r = await webbridge.ask({"pause": "pause", "now": "state"}.get(action, "skip"), back=action == "prev")
        if r["ok"] and (action != "now" or r.get("title")):
            return ("пауза: " if action == "pause" else "грає: " if r.get("playing") else "на паузі: ") + f"«{_name(r)}»"
    now = await _now()
    if action == "now":
        playing = appctl.CONTEXT.get("music")
        return f"{'грає' if now.get('playing') else 'на паузі'}: «{_name(now)}»" if now else f"грає: «{playing}»" if playing else "нічого не грає"
    if action == "pause":
        if await _own_button(False) and not (now and now.get("playing")):
            return "музику на паузі"
        if not now or not now.get("playing"):
            return "і так нічого не грає"
        got = await _key("play_pause", lambda m: not m.get("playing"))
        if got is None:
            raise ToolError("пауза не спрацювала")
        return f"пауза: «{_name(got)}»"
    if not now:
        raise ToolError("нічого не грає, перемикати нема чого")
    got = await _key("next" if action == "next" else "previous", lambda m: m.get("title") != now.get("title"))
    if got is None:
        raise ToolError("пісня не перемкнулась: у цього плеєра може не бути черги")
    return f"грає: «{_name(got)}»"
