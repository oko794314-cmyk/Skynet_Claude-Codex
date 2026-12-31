"""The alarm clock of the computer: when it rings, how loud, and that it can be answered. No Windows needed: a pretend speaker."""
from __future__ import annotations

import asyncio
from datetime import datetime

import pytest

from skynet import protocols
from skynet.tools import alarm as tool
from skynet_core import alarms as mod
from skynet_core.alarms import SOUNDS, Alarms, when

MON = datetime(2027, 1, 4, 6, 0).timestamp()  # a Monday


class Speaker:
    able = True

    def __init__(self, level=.1):
        self.now, self.said, self.loop = {"level": level, "muted": True}, [], False

    def play(self, name, loop=False):
        self.said.append(name)
        self.loop = loop
        return True

    def stop(self):
        self.loop = False

    def level(self):
        return dict(self.now)

    def turn(self, level, muted):
        self.now = {"level": level, "muted": muted}


@pytest.fixture
def clock(tmp_path):
    c = type("C", (), {})()
    c.t, c.news, c.speaker = MON, [], Speaker()
    c.make = lambda: Alarms(tmp_path, lambda k, d: c.news.append(k), c.speaker, now=lambda: c.t)
    c.a = c.make()
    return c


def one(time="07:00", days=(), **more):
    return {"id": 1, "time": time, "days": list(days), "title": "", "on": True} | more


def test_next_moment():
    assert datetime.fromtimestamp(when("07:00", [], MON)) == datetime(2027, 1, 4, 7)
    assert datetime.fromtimestamp(when("05:00", [], MON)) == datetime(2027, 1, 5, 5)
    assert datetime.fromtimestamp(when("06:00", [0], MON)) == datetime(2027, 1, 11, 6)  # this very minute is already now
    assert datetime.fromtimestamp(when("07:00", [5, 6], MON)) == datetime(2027, 1, 9, 7)


def test_bad_list_is_refused_and_a_good_one_is_kept(clock):
    with pytest.raises(ValueError):
        clock.a.set([one("25:00")])
    with pytest.raises(ValueError):
        clock.a.set([one() | {"id": i} for i in range(1, 22)])
    clock.a.set([one(days=[0, 0, 9, 3])])
    again = clock.make()
    assert again.list == clock.a.list and again.list[0]["days"] == [0, 3]


async def test_rings_loud_and_puts_the_sound_back(clock, monkeypatch):
    real = asyncio.sleep
    monkeypatch.setattr(mod.asyncio, "sleep", lambda s: real(.01))
    monkeypatch.setattr(mod, "GROW", .1)
    clock.a.set([one()])
    clock.t += 3600
    clock.a.tick()
    assert clock.a.ringing["time"] == "07:00" and not clock.a.list[0]["on"]  # once
    await real(.4)
    assert clock.speaker.loop and clock.speaker.said == ["alarm.wav"]
    assert clock.speaker.now == {"level": pytest.approx(.85, abs=.02), "muted": False}
    assert not clock.a.chime()  # a reminder does not cut the alarm off
    await clock.a.do("later")
    assert not clock.speaker.loop and clock.speaker.now == {"level": .1, "muted": True}
    assert clock.a.again["at"] == clock.t + 600
    clock.t += 600
    clock.a.tick()
    assert clock.a.ringing
    await clock.a.do("stop")
    assert clock.a.ringing is None and clock.a.again is None and clock.news.count("alarm.ring") == 2


async def test_the_person_turned_it_down_themselves(clock, monkeypatch):
    real = asyncio.sleep
    monkeypatch.setattr(mod.asyncio, "sleep", lambda s: real(.01))
    await clock.a.do("test")
    await real(.05)
    clock.speaker.now = {"level": .05, "muted": False}
    await real(.1)
    await clock.a.do("stop")
    assert clock.speaker.now["level"] == .05


async def test_nobody_answers(clock, monkeypatch):
    real = asyncio.sleep
    monkeypatch.setattr(mod.asyncio, "sleep", lambda s: real(.005))
    monkeypatch.setattr(mod, "RING", .03)
    clock.a.set([one(days=[0])])
    clock.t += 3600
    for n in range(3):
        clock.a.tick()
        assert clock.a.ringing["tries"] == n + 1
        await clock.a.bell
        assert not clock.speaker.loop
        clock.t += 600
    clock.a.tick()
    assert clock.a.ringing is None and clock.a.list[0]["on"]  # next Monday


async def test_computer_was_off(clock):
    clock.a.set([one(), one("06:30", [0]) | {"id": 2}])
    clock.t += 3 * 3600
    late = clock.make()
    late.tick()
    assert late.ringing is None and late.view()["missed"] in ("07:00", "06:30")
    assert [a["on"] for a in late.list] == [False, True]
    await late.do("seen")
    assert not late.view()["missed"]


async def test_the_agent_sets_it(clock, monkeypatch):
    monkeypatch.setattr(tool, "ALARMS", clock.a)
    await tool.alarm("set", "7:30", "будні", "Школа")
    await tool.alarm("set", "7:30")  # the same hour: the same alarm
    assert [(a["time"], a["days"], a["title"]) for a in clock.a.list] == [("07:30", [0, 1, 2, 3, 4], "Школа")]
    assert "07:30 (будні) Школа" in await tool.alarm("list")
    assert "07:30" in await tool.alarm("off")
    assert not clock.a.list[0]["on"]


@pytest.mark.parametrize("said,args", [
    ("постав будильник на 7:30", {"action": "set", "time": "07:30"}),
    ("розбуди мене о 7", {"action": "set", "time": "07:00"}),
    ("заведи будильник на 6 ранку по буднях", {"action": "set", "time": "06:00", "days": "будні"}),
    ("вимкни будильник", {"action": "off"}),
])
def test_plain_words(said, args):
    assert protocols.quick(said) == [("alarm", args)]


def test_sounds_are_there():
    import wave

    for name, longer in (("alarm.wav", 5), ("notify.wav", .5)):
        with wave.open(str(SOUNDS / name)) as f:
            assert f.getnframes() / f.getframerate() > longer
