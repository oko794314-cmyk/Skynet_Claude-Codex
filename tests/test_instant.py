"""Plain commands are done at once, without a model, and say honestly what came of them."""
from __future__ import annotations

import asyncio
import sys
import time
import types

import pytest

from skynet import pictures, protocols
from skynet.tools import base, music, pc, system
from skynet_core import desktop_media, full_engine
from skynet_core.desktop_api import MessageIn, Run
from tests.test_full_engine import engine, events  # noqa: F401


@pytest.fixture
def sound(monkeypatch):
    """A made-up Windows sound card."""
    class Card:
        level, muted, stuck = 0.5, 0, False

        def GetMasterVolumeLevelScalar(self): return self.level
        def SetMasterVolumeLevelScalar(self, v, _): self.level = self.level if self.stuck else v
        def SetMute(self, v, _): self.muted = self.muted if self.stuck else v
        def GetMute(self): return self.muted

    card = Card()
    monkeypatch.setattr(pc, "IS_WIN", True)
    monkeypatch.setattr(pc, "_endpoint", lambda: card)
    monkeypatch.setitem(sys.modules, "comtypes", types.SimpleNamespace(CoInitialize=lambda: None, CoUninitialize=lambda: None))
    return card


def test_volume_says_what_windows_really_has(sound):
    assert pc.volume_by(10) == "гучність 60% (була 50%)"
    assert pc.set_volume(60) == "гучність 60% (так і було)"
    assert pc.volume_by(-100) == "гучність 0% (була 60%)"
    sound.muted = 1
    assert "звук вимкнено" in pc.volume_by(-5) and sound.muted  # «тихіше» does not turn a silent computer on
    assert pc.volume_by(30) == "гучність 30% (була 0%)" and not sound.muted
    sound.stuck = True
    with pytest.raises(base.ToolError, match="30%"):
        pc.set_volume(80)
    with pytest.raises(base.ToolError):
        pc.media_key("mute")


def test_play_never_stops_the_music(sound, monkeypatch):
    monkeypatch.setattr(desktop_media, "now_playing", lambda: {"title": "x", "playing": True})
    assert pc.media_key("play") == "вже грає"


async def test_silence_is_known_at_once(monkeypatch):
    monkeypatch.setattr(music, "NOW", lambda: None)
    monkeypatch.setattr(desktop_media._reader, "now", None)
    monkeypatch.setattr(desktop_media._reader, "at", time.monotonic())
    t = time.monotonic()
    assert await music.music("pause") == "і так нічого не грає"
    assert time.monotonic() - t < 0.5


def test_brightness_remembers_the_way_that_works(monkeypatch):
    asked = []

    def way(name, works):
        def go(p, by):
            asked.append(name)
            if not works:
                raise LookupError(name)
            return system._level(p, by, lambda: 8)
        return go

    monkeypatch.setattr(system, "IS_WIN", True)
    monkeypatch.setattr(system, "_way", None)
    for name, works in (("_direct", False), ("_shell", False), ("_cable", True)):
        monkeypatch.setattr(system, name, way(name, works))
    assert system.set_brightness(70) == "яскравість 70%" and asked == ["_direct", "_shell", "_cable"]
    asked.clear()
    assert system.brightness_by(-20) == "яскравість 5%" and asked == ["_cable"]  # never a black screen


def test_a_short_name_is_not_looked_for_inside_others(monkeypatch):
    index = {"microsoft ексель": "x", "telegram": "t"}
    assert pc.find_app("кс", index) is None and pc.find_app("тг", index)[0] == "telegram"
    monkeypatch.setattr(pc, "_index", index), monkeypatch.setattr(pc, "_index_time", time.time())
    monkeypatch.setattr(pc, "_games", {"counter-strike 2": "steam://rungameid/730"})
    assert protocols.quick("запусти кс") == [("open_app", {"name": "кс"})] and protocols.quick("відкрий диспетчер задач")


async def test_a_screenshot_comes_back_as_a_picture(engine, monkeypatch, tmp_path):  # noqa: F811
    from PIL import Image

    from skynet import winenv
    from skynet.tools import screen

    monkeypatch.setattr(screen, "look", lambda max_w, window_only=False: (Image.new("RGB", (2560, 1440), "navy"), 1.0, 0, 0, False, []))
    monkeypatch.setattr(winenv, "folder", lambda name: tmp_path / name)
    monkeypatch.setattr(pictures, "FOLDER", tmp_path / "uploads")
    run = Run(id="r1", model="none")
    assert await engine.beside(run, protocols.instant("зроби скріншот"), "зроби скріншот", [MessageIn(role="user", content="зроби скріншот")])
    got = dict(events(run))
    assert got["card"]["w"] == 1280 and pictures.find(got["card"]["file"])
    assert got["message.completed"]["text"] == "Скріншот готовий: Картинки, тека Skynet"
    assert Image.open(next((tmp_path / "Pictures" / "Skynet").glob("*.jpg"))).size == (2560, 1440)
    assert engine.agent.history[-2]["text"] == "зроби скріншот" and run.status == "completed"  # «а скинь його мамі» is understood


async def test_an_old_stop_does_not_hold_a_new_command(engine, monkeypatch):  # noqa: F811
    async def fake(t, args, ctx):
        return "гучність 40%"

    monkeypatch.setattr(base, "run", fake)
    base.STOP.set()
    run = Run(id="r2", model="none")
    await engine.beside(run, [("set_volume", {"percent": 40})], "гучність 40", [MessageIn(role="user", content="гучність 40")])
    assert dict(events(run))["message.completed"]["text"] == "Гучність 40%"


async def test_a_failure_is_said_or_given_to_the_model(engine, monkeypatch):  # noqa: F811
    async def broken(t, args, ctx):
        raise base.ToolError("немає доступу")

    monkeypatch.setattr(base, "run", broken)
    chat = [MessageIn(role="user", content="тихіше")]
    run = Run(id="r3", model="x/y")
    assert await engine.beside(run, [("volume_by", {"by": -10})], "тихіше", chat, model=True)
    assert dict(events(run))["message.completed"]["text"] == "Не вийшло: немає доступу"
    run = Run(id="r4", model="x/y")
    assert not await engine.beside(run, [("open_app", {"name": "x"})], "відкрий x", chat, model=True)
    assert run.status == "running" and "message.completed" not in dict(events(run))
    # the same without a model, and after something was done: no second try
    assert await engine.beside(Run(id="r5", model="none"), [("open_app", {"name": "x"})], "відкрий x", chat)
    assert await engine.beside(Run(id="r6", model="x/y"), [("volume_by", {"by": 5}), ("open_app", {"name": "x"})], "x", chat, model=True)


def test_what_the_person_reads():
    assert protocols.told("open_app", "відкрито: telegram (вікно «Telegram» спереду, готове)") == "відкрито: telegram"
    assert protocols.told("open_app", "відкрито: x (вікно «x» є, але НЕ спереду: зроби window action=focus, потім подивись)").endswith("позаду інших")
    assert protocols.told("open_path", "НЕ виконано: тека закрита" + base.CLOSED_NOTE) == "не вийшло: тека закрита"


def test_a_rule_for_the_volume_covers_its_changes(monkeypatch):
    monkeypatch.setattr(full_engine, "PERSON", types.SimpleNamespace(rules={"set_volume": "deny"}))
    assert not full_engine.Engine.may_beside([("volume_by", {"by": 10})])


def test_closing_waits_for_an_idle_moment():
    assert protocols.instant("закрий телеграм", alone=True) and not protocols.instant("закрий телеграм")


def test_what_is_complete_as_it_stands():
    from skynet_core.ears.phrases import whole

    assert all(whole(t) for t in ("Зроби скріншот.", "пауза", "Скайнет, вимкни звук", "наступний трек"))
    assert not any(whole(t) for t in ("гучність сорок", "згорни все", "тихіше", "відкрий ютуб", "включи музику", "зроби скріншот і згорни все", "привіт"))


def test_a_speech_model_from_before_the_new_packing_still_counts(tmp_path):
    from skynet_core.ears import local

    m = local.LocalModel(tmp_path)
    m.folder.mkdir()
    for n in (*local.FILES, local.VAD[0]):
        (m.folder / n).touch()
    assert m.here()
    (m.folder / "encoder.int8.weights").unlink()
    assert not m.here()
    with (m.folder / "encoder.int8.onnx").open("wb") as f:  # the old encoder has its weights inside
        f.truncate(620 * 2**20)
    assert m.here()
