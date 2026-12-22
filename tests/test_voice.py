from __future__ import annotations

import numpy as np
import pytest

from skynet_core.agent import RunResult
from skynet_core.voice import VoiceSession, clean_for_speech, is_yes, segment_speech, strip_wake_word


def test_clean_for_speech():
    t = clean_for_speech("**Готово!** Файл `a.py`:\n```python\nprint(1)\n```\nДив. [тут](http://x.y) https://a.b")
    assert "```" not in t and "**" not in t and "print" not in t
    assert "код показано в чаті" in t and "тут" in t and "посилання" in t
    long = clean_for_speech("Речення. " * 200, limit=100)
    assert len(long) < 140 and long.endswith("Решта в чаті.")


def test_wake_word_and_yes():
    assert strip_wake_word("Скайнет, відкрий блокнот") == "відкрий блокнот"
    assert strip_wake_word("Ей скайнет") == ""
    assert strip_wake_word("відкрий блокнот") is None
    assert is_yes("так, давай") and is_yes("Так.")
    assert not is_yes("ні") and not is_yes("ні, не треба") and not is_yes("")


def test_segment_speech():
    quiet = [np.full(480, 0.001, np.float32) for _ in range(20)]
    loud = [np.full(480, 0.2, np.float32) for _ in range(10)]
    assert segment_speech(quiet, noise=0.001) is None
    audio = segment_speech(quiet + loud + quiet * 3, noise=0.001)
    assert audio is not None
    assert 10 * 480 <= len(audio) <= (10 + 10 + 31) * 480  # speech + pre-roll + trailing silence


class FakeListener:
    def __init__(self, phrases):
        self.phrases = list(phrases)

    async def hear(self, timeout=15.0):
        return self.phrases.pop(0) if self.phrases else None


class FakeSpeaker:
    def __init__(self):
        self.said = []

    async def say(self, text):
        self.said.append(text)


class FakeAgent:
    def __init__(self):
        self.tasks = []

    async def run(self, text):
        self.tasks.append(text)
        return RunResult(answer=f"зроблено: {text}")


async def test_voice_session_wake_mode():
    agent, sp = FakeAgent(), FakeSpeaker()
    s = VoiceSession(agent, FakeListener(["відкрий калькулятор"]), sp, wake=True)
    assert await s.handle("просто розмова поруч") is None and agent.tasks == []
    assert await s.handle("Скайнет, котра година?") == "зроблено: котра година?"
    assert await s.handle("Скайнет") == "зроблено: відкрий калькулятор"  # asks "Слухаю" then hears the command
    assert "Слухаю." in sp.said
    assert await s.confirm("видалити файл") is False  # nothing heard -> no
    with pytest.raises(EOFError):
        await s.handle("Скайнет, стоп")


async def test_voice_confirm_yes():
    s = VoiceSession(FakeAgent(), FakeListener(["так, дозволяю"]), FakeSpeaker())
    assert await s.confirm("записати файл") is True
