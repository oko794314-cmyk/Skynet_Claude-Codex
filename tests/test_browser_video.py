import asyncio
from pathlib import Path

from skynet_core.browser import Browser


class FakeFrame:
    def __init__(self, video: dict | None, broken: bool = False):
        self.video, self.broken, self.calls = video, broken, []

    async def evaluate(self, js, arg):
        if self.broken:
            raise RuntimeError("cross-origin")
        self.calls.append(arg)
        if self.video is None:
            return None
        if arg["action"] == "seek":
            self.video["time"], self.video["paused"] = arg["seconds"], False
        if arg["action"] == "pause":
            self.video["paused"] = True
        return dict(self.video)


class FakePage(FakeFrame):
    def __init__(self, frames):
        super().__init__(None)
        self.main_frame = self
        self.frames = [self, *frames]


def make(frames):
    page = FakePage(frames)

    async def factory():
        return page

    return Browser(Path("."), Path("."), page_factory=factory), page


def test_seek_finds_the_video_inside_an_embedded_player():
    player = FakeFrame({"time": 0, "duration": 7140, "paused": True})
    b, _ = make([FakeFrame(None, broken=True), player])
    out = asyncio.run(b.browser_video("seek", "1:05:30"))
    assert out == "OK: відео 01:05:30 з 01:59:00, грає."
    assert {"action": "seek", "seconds": 3930, "query": ""} in player.calls


def test_status_and_errors():
    b, _ = make([])
    assert asyncio.run(b.browser_video("status")).startswith("ПОМИЛКА: на сторінці не знайдено відео")
    assert asyncio.run(b.browser_video("seek", "abc")).startswith("ПОМИЛКА: час")


def test_tool_is_offered():
    b, _ = make([])
    assert "browser_video" in {t.name for t in b.tools()}


def test_video_js_in_a_real_browser(tmp_path):
    """Seek and subtitle search on a real page (skipped where no Chrome or Edge for Playwright)."""
    import pytest

    pw = pytest.importorskip("playwright.async_api")
    import base64

    vtt = ("WEBVTT\n\n00:01:05.000 --> 00:01:08.000\nСофі піднімається на другий поверх\n\n"
           "00:02:10.000 --> 00:02:12.000\nКальцифер палає\n").encode("utf-8")
    src = "data:text/vtt;base64," + base64.b64encode(vtt).decode()  # file:// tracks are blocked in Chromium
    (tmp_path / "page.html").write_text(
        f'<html><body><video><track kind="subtitles" src="{src}" srclang="uk"></video></body></html>', encoding="utf-8")

    async def go():
        async with pw.async_playwright() as p:
            browser = None
            for channel in ("chrome", "msedge", None):
                try:
                    browser = await p.chromium.launch(channel=channel) if channel else await p.chromium.launch()
                    break
                except Exception:  # noqa: BLE001
                    continue
            if browser is None:
                pytest.skip("no browser for Playwright")
            page = await browser.new_page()
            await page.goto((tmp_path / "page.html").as_uri())

            async def factory():
                return page

            b = Browser(tmp_path, tmp_path, page_factory=factory)
            found = await b.browser_video("find", query="Софі йде на другий поверх")
            seek = await b.browser_video("seek", "1:05")
            await browser.close()
            return found, seek

    found, seek = asyncio.run(go())
    assert "00:01:05: Софі піднімається на другий поверх" in found and "Кальцифер" not in found
    assert seek.startswith("OK: відео 00:01:05")


def test_fullscreen_in_a_real_browser(tmp_path):
    """«Увімкни фільм»: the player fills the screen, also when it sits in an iframe (skipped without a browser)."""
    import pytest

    pw = pytest.importorskip("playwright.async_api")
    (tmp_path / "player.html").write_text('<html><body><div id="box" style="width:640px;height:360px">'
                                          '<video style="width:100%;height:100%"></video></div></body></html>', encoding="utf-8")
    (tmp_path / "site.html").write_text('<html><body><h1>Фільм</h1><iframe allow="fullscreen" allowfullscreen '
                                        'src="player.html" width="700" height="400"></iframe></body></html>', encoding="utf-8")

    async def go(name: str) -> tuple[str, str | None]:
        async with pw.async_playwright() as p:
            try:
                browser = await p.chromium.launch()
            except Exception:  # noqa: BLE001
                pytest.skip("no browser for Playwright")
            page = await browser.new_page()
            await page.goto((tmp_path / name).as_uri())

            async def factory():
                return page

            out = await Browser(tmp_path, tmp_path, page_factory=factory).browser_video("fullscreen")
            fs = await page.evaluate("() => document.fullscreenElement && document.fullscreenElement.tagName")
            await browser.close()
            return out, fs

    out, fs = asyncio.run(go("player.html"))
    assert out.startswith("OK: відео") and "на весь екран" in out and fs == "DIV"  # the player box, with its controls
    out, fs = asyncio.run(go("site.html"))
    assert out.startswith("OK: відео") and fs == "IFRAME"
