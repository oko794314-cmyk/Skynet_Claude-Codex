"""A video becomes steps: Gemini watches a link directly, a file is asked about and deleted from the cloud, and without a
Gemini key the current model gets subtitles and frames."""
from __future__ import annotations

import json
import shutil
import subprocess
from types import SimpleNamespace as NS

import pytest

from skynet import llm
from skynet.tools import base, video

ANSWER = {"title": "Свічка в Blender", "summary": "Як зробити свічку.", "steps": [
    {"at": "0:12", "do": "Відкрити програму", "app": "Blender"}, {"at": "0:40", "do": "Додати циліндр", "exact": "Shift+A"}], "manual": ["підправити форму"]}


class Google:
    def __init__(self, answers):
        self.answers, self.asked, self.deleted, self.uploaded = list(answers), [], [], []
        self.aio = NS(models=NS(generate_content=self.generate), files=NS(upload=self.upload, get=self.get, delete=self.delete))

    async def generate(self, model, contents, config):
        self.asked.append((model, contents.parts[0].file_data.file_uri, config.media_resolution))
        a = self.answers.pop(0)
        if isinstance(a, Exception):
            raise a
        return NS(text=json.dumps(a, ensure_ascii=False))

    async def upload(self, file, config):
        self.uploaded.append(file)
        return NS(name="files/1", state=NS(name="PROCESSING"), uri="", mime_type="video/mp4")

    async def get(self, name):
        return NS(name=name, state=NS(name="ACTIVE"), uri="https://g/files/1", mime_type="video/mp4")

    async def delete(self, name):
        self.deleted.append(name)


def ctx(**cfg):
    return base.Context(cfg={"gemini_key": "k", "chat_model": "gemini-3.5-flash-lite", "task_model": "coarena/x", **cfg})


@pytest.fixture
def clip(tmp_path):
    if not shutil.which("ffmpeg"):
        pytest.skip("needs ffmpeg")
    f = tmp_path / "clip.mp4"
    subprocess.run(["ffmpeg", "-v", "error", "-f", "lavfi", "-i", "testsrc=duration=4:size=320x180:rate=10", "-pix_fmt", "yuv420p", str(f)], check=True)
    return f


async def test_youtube_link_goes_to_gemini_as_it_is(monkeypatch):
    g = Google([ANSWER])
    monkeypatch.setattr(llm, "client", lambda key: g)
    out = await video.watch_video("https://youtu.be/abc", ctx(), goal="свічка")
    assert g.asked == [("gemini-3.5-flash-lite", "https://youtu.be/abc", None)]
    assert "1. 0:12 Відкрити програму · Blender" in out and "Shift+A" in out and "Руками: підправити форму" in out and "save_protocol" in out


async def test_long_video_is_tried_again_in_low_resolution(monkeypatch):
    e = Exception("input token count exceeds the maximum")
    e.code = 400
    g = Google([e, ANSWER])
    monkeypatch.setattr(llm, "client", lambda key: g)
    await video.watch_video("https://www.youtube.com/watch?v=abc", ctx())
    assert [bool(a[2]) for a in g.asked] == [False, True]


async def test_a_file_asks_first_and_does_not_stay_in_the_cloud(monkeypatch, clip):
    t = base.REGISTRY["watch_video"]
    assert base.level_for(t, {"source": str(clip)}) == base.ALWAYS and base.level_for(t, {"source": "https://youtu.be/a"}) == base.FREE
    monkeypatch.setattr(video.asyncio, "sleep", lambda s: _now())
    for answers in ([ANSWER], [Exception("x"), Exception("x")]):
        g = Google(answers)
        monkeypatch.setattr(llm, "client", lambda key, g=g: g)
        if isinstance(answers[0], Exception):
            with pytest.raises(base.ToolError):
                await video.watch_video(str(clip), ctx())
        else:
            assert "Свічка" in await video.watch_video(str(clip), ctx())
        assert g.uploaded == [str(clip)] and g.deleted == ["files/1"]


async def _now():
    return None


async def test_without_a_key_the_model_gets_frames(clip):
    out = await video.watch_video(str(clip), ctx(gemini_key=""))
    assert out["image"][:2] == b"\xff\xd8" and "12 кадрів" in out["text"] and "Субтитрів немає" in out["text"]


@pytest.mark.parametrize("url", ["http://127.0.0.1/x.mp4", "http://192.168.0.1/x", "http://localhost:8770/a"])
def test_home_network_is_closed(url):
    with pytest.raises(base.ToolError, match="домашньої"):
        video._public(url)


async def test_not_a_video(tmp_path):
    f = tmp_path / "a.txt"
    f.write_text("x")
    with pytest.raises(base.ToolError, match="не відео"):
        await video.watch_video(str(f), ctx())
