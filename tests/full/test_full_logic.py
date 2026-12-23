"""Waiting for the person, stop, greetings, memory about the person, and the cloud model's thinking."""
from __future__ import annotations

import asyncio
import time

import pytest
from test_full_core import FakeModel

from skynet import agent as agent_mod
from skynet import llm, runguard, vault


@pytest.fixture(autouse=True)
def _home(monkeypatch, tmp_path):
    monkeypatch.setenv("SKYNET_HOME", str(tmp_path))
    monkeypatch.setattr(agent_mod.health, "battery_too_low", lambda cfg: False)


def test_greetings_are_not_tasks():
    for t in ("привіт", "Привіт фраєр!", "дякую", "добрий вечір", "Скайнет, як справи?"):
        assert runguard.is_greeting(t), t
    for t in ("привіт відкрий хром", "запусти chrome", "привіт, напиши Саші що буду пізно", "давай"):
        assert not runguard.is_greeting(t), t


async def run(a, text, emit=None):
    async def quiet(e):
        pass
    await a.handle(text, emit or quiet)


async def test_greeting_gets_no_action_tools():
    seen = []

    class Spy(FakeModel):
        async def stream(self, model, thinking, system, history, tools):
            seen.append(([t["name"] for t in tools], history[-1]["text"]))
            async for ev in super().stream(model, thinking, system, history, tools):
                yield ev
    a = agent_mod.Agent(lambda cfg: Spy(["Привіт!"]))
    a.history = [{"role": "user", "text": "напиши Ані привіт"}, {"role": "assistant", "text": "Набираю.", "calls": []}]
    await run(a, "привіт фраєр")
    assert seen[0][0] == ["remember"] and "Старі завдання НЕ виконуй" in seen[0][1] and len(seen) == 1


async def test_stop_marks_the_task_as_cancelled():
    class Slow:
        async def stream(self, *a):
            await asyncio.sleep(30)
            yield {}
    a = agent_mod.Agent(lambda cfg: Slow())
    t = asyncio.create_task(run(a, "зроби щось довге"))
    await asyncio.sleep(0.5)
    t.cancel()
    with pytest.raises(asyncio.CancelledError):
        await t
    assert "Стоп" in a.history[-1]["text"]
    assert agent_mod.Agent(lambda cfg: None).load_checkpoint() == ""  # not offered again after a restart


@pytest.mark.parametrize("answer,passes", [("once", False), (None, True)])
async def test_waits_for_the_person_and_goes_on(monkeypatch, answer, passes):
    from skynet.tools import browser

    looks = iter(["вхід"] + [""] * 9 if passes else ["вхід"] * 30)

    async def blocker():
        return next(looks)
    monkeypatch.setattr(browser, "open_blocker", blocker)
    a = agent_mod.Agent(lambda cfg: FakeModel([("wait_for_user", {"what": "увійди"}), "Продовжив і закінчив."]))
    ev = []

    async def emit(e):
        ev.append(e)
        if e["type"] == "approve" and answer:
            a.answer(e["id"], answer)
    await run(a, "зареєструйся на сайті", emit)
    done = [e for e in ev if e["type"] == "step_done"]
    assert done and done[0]["ok"]
    assert any(e["type"] == "approve_done" for e in ev) is passes


def test_memory_about_the_person(tmp_path):
    vault.learn("я люблю грати в роблокс", [])
    vault.learn("вруби музику хайд", [{"role": "assistant", "calls": [{"name": "play_youtube", "args": {"query": "Hyde"}}]}])
    vault.learn("ще раз хайд, музика", [{"role": "assistant", "calls": [{"name": "play_youtube", "args": {"query": "hyde"}}]}])
    vault.learn("що я люблю?", [])
    p = vault.profile()
    assert "роблокс" in p and "Hyde" in p and "що я люблю" not in p
    assert "×2" in (vault.root() / "Людина" / "Музика.md").read_text("utf-8")
    assert "[[Музика]]" in (vault.root() / "Людина" / "Речі" / "Hyde.md").read_text("utf-8")


def test_reasoning_blocks_go_back_to_the_same_model_only():
    parts: dict = {}
    for piece in ({"index": 0, "type": "reasoning.text", "text": "a"}, {"index": 0, "type": "reasoning.text", "text": "b"},
                  {"index": 1, "type": "reasoning.encrypted", "data": "xx"}):
        llm.merge_reasoning(parts, piece)
    assert [p.get("text") or p.get("data") for p in parts.values()] == ["ab", "xx"]
    h = [{"role": "assistant", "text": "", "calls": [{"id": "1", "name": "n", "args": {}}], "raw": {"model": "google/g", "rd": list(parts.values())}}]
    assert llm.to_openai("s", h, "google/g")[1]["reasoning_details"]
    assert "reasoning_details" not in llm.to_openai("s", h, "other/m")[1]


def test_the_named_service_is_the_service():
    from skynet import protocols

    q = protocols.quick("згорни всі вікна та запусти музику на саунд клауд себе не згортай")
    assert q == [("window", {"action": "minimize_all", "name": "skynet"}), ("music", {"action": "play"})]
    assert protocols.quick("увімкни музику на ютубі") == [("play_youtube", {"query": "музика для настрою мікс"})]
    assert protocols.quick("увімкни музику hyde на soundcloud") == [("music", {"action": "play", "query": "hyde"})]
    for t in ("увімкни музику на спотіфай", "увімкни музику але не ютуб"):
        assert protocols.quick(t) is None, t
    assert protocols.quick("згорни все окрім хрома") == [("window", {"action": "minimize_all", "name": "хрома"})]


def test_delay_is_understood():
    assert runguard.delayed("кароч запусти через 20 секунд хром")[::2] == (20, "кароч запусти хром")
    assert runguard.delayed("через хвилину згорни всі вікна")[::2] == (60, "згорни всі вікна")
    for t in ("нагадай через 5 хвилин купити хліб", "що буде через 20 хвилин?", "відкрий хром, а через 10 секунд закрий",
              "поставка прийде через 5 годин", "постав таймер через 5 хвилин"):
        assert runguard.delayed(t)[0] == 0, t


async def test_delayed_command_waits_first(monkeypatch):
    a = agent_mod.Agent(lambda cfg: FakeModel(["ok"]))
    ran = []

    async def call(name, args, *x, **k):
        ran.append((name, time.monotonic()))
        return "ok"
    monkeypatch.setattr(a, "call_tool", call)
    t0 = time.monotonic()
    await run(a, "згорни всі вікна через 1 с")
    assert ran and ran[0][0] == "window" and ran[0][1] - t0 >= 1
