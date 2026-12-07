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
    assert player.calls[-1] == {"action": "seek", "seconds": 3930}


def test_status_and_errors():
    b, _ = make([])
    assert asyncio.run(b.browser_video("status")).startswith("ПОМИЛКА: на сторінці не знайдено відео")
    assert asyncio.run(b.browser_video("seek", "abc")).startswith("ПОМИЛКА: час")


def test_tool_is_offered():
    b, _ = make([])
    assert "browser_video" in {t.name for t in b.tools()}
