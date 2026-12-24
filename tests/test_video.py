from __future__ import annotations

from pathlib import Path

import pytest
from conftest import ScriptedLLM

from skynet_core.files import Files
from skynet_core.llm import Reply
from skynet_core.tools import ToolBox
from skynet_core.video import (Cue, PlayResult, Video, VlcPlayer, fmt_time, parse_subtitles, search_cues, to_srt)

SRT = """1
00:00:05,000 --> 00:00:08,000
Привіт, ти запізнився.

2
00:41:10,500 --> 00:41:14,000
У кафе на розі вони сідають за столик.

3
00:41:15,000 --> 00:41:19,000
Дай мені ту карту, я покажу, де це.

4
00:41:20,000 --> 00:41:22,000
<i>Ось вона.</i>

5
01:12:00,000 --> 01:12:03,000
Карта міста лежить у багажнику.
"""


def test_parse_srt_and_vtt():
    cues = parse_subtitles(SRT)
    assert len(cues) == 5 and cues[1].start == pytest.approx(2470.5) and cues[3].text == "Ось вона."
    vtt = "WEBVTT\n\n00:01.000 --> 00:03.500 align:start\nПерша <b>репліка</b>\n\n01:00:00.000 --> 01:00:02.000\nДруга"
    c = parse_subtitles(vtt)
    assert [(x.start, x.text) for x in c] == [(1.0, "Перша репліка"), (3600.0, "Друга")] and fmt_time(3725) == "01:02:05"


def test_scene_search_returns_real_times_and_no_guesses():
    cues = parse_subtitles(SRT)
    found = search_cues(cues, "знайди момент, де вони в кафе говорять про карту")
    assert found and abs(found[0][1].start - (41 * 60 + 10.5)) < 1  # the cafe scene, from the subtitles
    assert len(found) <= 3 and all(f[0] >= 0.5 for f in found)
    assert search_cues(cues, "динозаври нападають на космічний корабель") == []
    assert search_cues(cues, "в на що") == []  # only stop words: nothing to match


@pytest.fixture
def library(tmp_path):
    root = tmp_path / "Movies"
    root.mkdir()
    (root / "Test Film (2020).mp4").write_bytes(b"x")
    (root / "Test Film (2020).uk.srt").write_text(SRT, encoding="utf-8")
    (root / "Other Film.mkv").write_bytes(b"x")
    return root


class FakePlayer:
    def __init__(self, result=None):
        self.calls = []
        self.result = result

    async def open_at(self, path, seconds):
        self.calls.append((path.name, seconds))
        return self.result or PlayResult(True, f"VLC відтворює з {fmt_time(seconds)}", seconds)


def make_video(library, tmp_path, **kw):
    return Video(Files([library]), tmp_path / "cache", **kw)


async def test_find_video_and_scene_then_play(library, tmp_path):
    player = FakePlayer()
    v = make_video(library, tmp_path, player=player)
    found = await v.find_video("test film")
    assert "Test Film (2020).mp4" in found and "субтитри" in found and "Other" not in found
    assert "без субтитрів" in await v.find_video("other film")
    path = str(library / "Test Film (2020).mp4")
    scene = await v.find_scene(path, "в кафе говорять про карту")
    assert "00:41:10" in scene and "Кандидати" in scene
    assert (await v.play_video_at(path, "00:41:10")).startswith("OK")
    assert player.calls == [("Test Film (2020).mp4", 2470.0)]


async def test_unmatched_description_does_not_invent_a_time(library, tmp_path):
    v = make_video(library, tmp_path)
    r = await v.find_scene(str(library / "Test Film (2020).mp4"), "вибух на мосту")
    assert "Час не вгадую" in r and "00:" not in r.split("Час не вгадую")[0].split("«вибух на мосту»")[-1]


async def test_no_subtitles_then_local_transcript_is_cached_and_used(library, tmp_path):
    cues = [Cue(100.0, 104.0, "Вони говорять про карту в кафе"), Cue(900.0, 903.0, "Інша розмова")]
    calls = []

    def fake_transcribe(p):
        calls.append(p.name)
        return cues

    v = make_video(library, tmp_path, transcriber=fake_transcribe)
    other = str(library / "Other Film.mkv")
    assert "transcribe_video" in await v.find_scene(other, "карта кафе")
    assert (await v.transcribe_video(other)).startswith("OK")
    assert "Транскрипція вже є" in await v.transcribe_video(other) and calls == ["Other Film.mkv"]
    assert (tmp_path / "cache" / "transcripts").is_dir() and not list(library.glob("*.srt"))[1:]  # nothing written next to the video
    assert "00:01:40" in await v.find_scene(other, "карта кафе")
    assert to_srt(cues).startswith("1\n00:01:40,000 --> 00:01:44,000")


async def test_visual_search_samples_frames_and_always_asks(library, tmp_path):
    class Frames:
        def frames(self, video, step, limit):
            return [(i * step, b"jpeg") for i in range(5)]

    vision = ScriptedLLM([Reply(content=x) for x in ["1", "2", "9", "3", "7"]])
    v = make_video(library, tmp_path, frames=Frames(), vision=vision)
    r = await v.find_scene_visually(str(library / "Other Film.mkv"), "двоє в кафе", step_seconds=30)
    assert "00:01:00 (оцінка 9/10)" in r and "00:02:00" in r and "приблизно" in r
    assert len(vision.calls) == 5
    asked = []

    async def no(t):
        asked.append(t)
        return False

    box = ToolBox("auto", confirm=no)
    for t in v.tools():
        box.add(t)
    out = await box.call("find_scene_visually", {"path": str(library / "Other Film.mkv"), "description": "x"})
    assert out.startswith("ВІДМОВА") and asked and "кадри" in asked[0]  # asks even in auto
    assert len(vision.calls) == 5  # and sent nothing


async def test_wrong_time_is_reported_not_hidden(library, tmp_path):
    player = FakePlayer(PlayResult(False, "VLC на 00:00:02, а просив 00:41:10: час НЕ збігається.", 2))
    v = make_video(library, tmp_path, player=player)
    r = await v.play_video_at(str(library / "Test Film (2020).mp4"), "2470")
    assert r.startswith("ПОМИЛКА") and "НЕ збігається" in r
    unknown = FakePlayer(PlayResult(True, "VLC відкрито, перевір час на екрані.", None))
    assert (await make_video(library, tmp_path, player=unknown).play_video_at(str(library / "Test Film (2020).mp4"), "10")).startswith("НЕВІДОМО")


async def test_vlc_position_is_read_back_and_compared(tmp_path, monkeypatch):
    launched = []
    monkeypatch.setattr("skynet_core.video.subprocess.Popen", lambda args, **kw: launched.append(args))
    vid = tmp_path / "a.mp4"
    vid.write_bytes(b"x")
    ok = VlcPlayer("vlc", http_get=lambda port, pw: {"time": 2471}, wait=0)
    res = await ok.open_at(vid, 2470)
    assert res.ok and res.verified_time == 2471 and "--start-time=2470" in launched[0]
    assert any(a.startswith("--http-password=") for a in launched[0]) and "--http-host=127.0.0.1" in launched[0]
    bad = await VlcPlayer("vlc", http_get=lambda port, pw: {"time": 3}, wait=0).open_at(vid, 2470)
    assert not bad.ok and "НЕ збігається" in bad.note
    def boom(port, pw):
        raise OSError("no")
    assert (await VlcPlayer("vlc", http_get=boom, wait=0).open_at(vid, 5)).verified_time is None


async def test_video_tools_stay_inside_allowed_folders(library, tmp_path):
    v = make_video(library, tmp_path)
    outside = tmp_path / "out.mp4"
    outside.write_bytes(b"x")
    assert (await v.find_scene(str(outside), "x")).startswith("ВІДМОВА")
    assert (await v.find_video("out", folder=str(tmp_path))).startswith("ВІДМОВА")
    (library / "doc.txt").write_text("x")
    assert "не схоже на відео" in await v.transcribe_video(str(library / "doc.txt"))
