"""Commands act within seconds: no second question to the model only to say «готово», no waiting for what can be ready before."""
from __future__ import annotations

import asyncio
import time

import httpx
import pytest

from skynet import agent as agent_mod, llm, modes, protocols, runguard
from skynet.tools import base, pc
from tests.test_secretary import Model, home, say  # noqa: F401


@pytest.fixture
def fake(monkeypatch):
    def put(name, answer, wait=0.0):
        async def run(**kw):
            await asyncio.sleep(wait)
            return answer
        monkeypatch.setattr(base.REGISTRY[name], "func", run)
    return put


async def test_one_action_asks_the_model_once(home, fake):  # noqa: F811
    fake("set_volume", "гучність 30%")
    m = Model(("set_volume", {"percent": 30}))
    a = agent_mod.Agent(lambda cfg: m)
    await say(a, "зроби комфортну гучність")
    assert a.answer_text == "Гучність 30%." and len(m.seen) == 1
    m.turns = ["Була 30%."]
    await say(a, "а яка вона була")  # the talk goes on from a whole history
    assert a.answer_text == "Була 30%."


@pytest.mark.parametrize("text", ["зроби гучність менше і скажи котра година", "зроби гучність менше, потім відкрий хром", "постав гучність і яскравість на половину"])
async def test_more_than_one_wish_goes_on(home, fake, text):  # noqa: F811
    fake("set_volume", "гучність 30%")
    m = Model(("set_volume", {"percent": 30}), "Готово, і решта теж.")
    a = agent_mod.Agent(lambda cfg: m)
    await say(a, text)
    assert len(m.seen) >= 2


def test_a_doubtful_result_is_not_enough():
    call = [{"name": "open_app", "args": {}}]
    assert runguard.enough("відкрий телеграм", call, [{"name": "open_app", "output": "відкрито: telegram (вікно «Telegram» спереду, готове)"}]) == "Відкрито: telegram."
    for out in ("помилка: ні", "відкрито: x (вікно «x» є, але НЕ спереду: зроби window)", "відкрито: x (вікна ще не видно: перевір)"):
        assert not runguard.enough("відкрий телеграм", call, [{"name": "open_app", "output": out}])
    assert not runguard.enough("відкрий телеграм", [{"name": "web_search", "args": {}}], [{"name": "web_search", "output": "ок"}])


async def test_searches_run_together(home, fake):  # noqa: F811
    fake("weather", "сонячно", 0.4); fake("currency_rate", "41", 0.4)

    class Two(Model):
        async def stream(self, name, level, system, history, tools):
            self.seen.append((system, [dict(x) for x in history], [t["name"] for t in tools]))
            t = llm.Turn(text="", calls=[{"id": "1", "name": "weather", "args": {}}, {"id": "2", "name": "currency_rate", "args": {}}]) if len(self.seen) == 1 else llm.Turn(text="Ось.")
            yield {"type": "done", "turn": t}

    m = Two(); a = agent_mod.Agent(lambda cfg: m)
    t0 = time.monotonic()
    await say(a, "зроби зведення погоди та курсу валют")
    assert time.monotonic() - t0 < 0.75
    assert [r["output"] for r in m.seen[1][1][-1]["results"]] == ["сонячно", "41"]


def test_everyday_commands_need_no_model(home):  # noqa: F811
    from skynet import about

    q = protocols.quick
    assert q("зроби тихіше") == [("media_key", {"action": "volume_down"})] * 5 and len(q("трохи голосніше")) == 2
    assert q("постав на паузу") == q("зупини музику") == [("music", {"action": "pause"})]
    assert q("постав таймер на 5 хвилин") == [("set_reminder", {"text": "Таймер", "when": "через 5 хвилин"})]
    assert q("нагадай через годину випити води") == [("set_reminder", {"text": "Випити води", "when": "через 60 хвилин"})]
    assert q("нагадай мені випити води через 10 хвилин") == [("set_reminder", {"text": "Випити води", "when": "через 10 хвилин"})]
    assert q("скільки буде 15% від 2400") == [("calculate", {"expression": "15% від 2400"})]
    assert q("відкрий папку завантаження") == [("open_path", {"path": "завантаження"})]
    about.saw("music", "Джекал", weight=3)
    assert q("включи джекала") == [("music", {"action": "play", "query": "Джекал"})]


@pytest.mark.parametrize("text", ["вимкни комп через годину", "закрий це вікно", "вимкни світло", "постав таймер на 20 секунд", "нагадай купити хліб", "включи дюну", "скільки буде тривати дощ"])
def test_not_sure_means_the_model(home, text):  # noqa: F811
    assert protocols.quick(text) is None and modes.step(text) is None


def test_the_list_of_programs_is_never_waited_for(tmp_path, monkeypatch):
    monkeypatch.setenv("SKYNET_HOME", str(tmp_path))
    monkeypatch.setattr(pc, "IS_WIN", True)
    monkeypatch.setattr(pc, "_index", {}); monkeypatch.setattr(pc, "_index_time", 0.0); monkeypatch.setattr(pc, "_refreshing", None)
    monkeypatch.setattr(pc, "_shortcut_dirs", list)

    def slow():
        time.sleep(0.5)
        return {"discord": "x", "steam": "y"}

    monkeypatch.setattr(pc, "_start_apps", slow)
    (tmp_path / "apps.json").write_text('{"discord": "x"}', "utf-8")
    t0 = time.monotonic()
    assert pc.find_app("discord") and not pc.find_app("steam")
    assert time.monotonic() - t0 < 0.3
    pc._refreshing.join()
    assert pc.find_app("steam") and "steam" in (tmp_path / "apps.json").read_text("utf-8")


async def test_one_connection_for_many_answers(monkeypatch):
    made = []
    real = httpx.AsyncClient

    def answer(req):
        return httpx.Response(200, text='data: {"choices":[{"delta":{"content":"ок"}}]}\n\ndata: [DONE]\n\n')

    def make(**kw):
        made.append(1)
        return real(transport=httpx.MockTransport(answer), **kw)

    monkeypatch.setattr(httpx, "AsyncClient", make)
    for _ in range(3):
        api = llm.OpenAICompat("custom", "k", "https://a.example/v1")
        assert [e async for e in api.stream("m", None, "s", [{"role": "user", "text": "x"}], [])][-1]["turn"].text == "ок"
    assert len(made) == 1
