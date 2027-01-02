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
    assert q("зроби тихіше") == [("volume_by", {"by": -10})] and q("трохи голосніше") == [("volume_by", {"by": 4})]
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


async def test_a_silent_model_is_asked_again(monkeypatch):
    """On a real PC a few calls hung for the whole 40 seconds while the usual answer began in one."""
    asked = []
    real = httpx.AsyncClient

    async def answer(req):
        asked.append(1)
        if len(asked) == 1:
            await asyncio.sleep(30)
        return httpx.Response(200, text='data: {"choices":[{"delta":{"content":"ок"}}]}\n\ndata: [DONE]\n\n')

    monkeypatch.setattr(httpx, "AsyncClient", lambda **kw: real(transport=httpx.MockTransport(answer), **kw))
    monkeypatch.setattr(llm, "FIRST_WORD", 0.2)
    t0 = time.monotonic()
    got = [e async for e in llm.OpenAICompat("custom", "k", "https://b.example/v1").stream("m", "minimal", "s", [{"role": "user", "text": "x"}], [])]
    assert got[-1]["turn"].text == "ок" and len(asked) == 2 and time.monotonic() - t0 < 2
    assert [e["type"] for e in got] == ["retry", "text", "done"]


async def test_silent_twice_means_the_other_model(home, monkeypatch):  # noqa: F811
    used = []

    class Mute(Model):
        async def stream(self, name, level, system, history, tools):
            used.append(name)
            if len(used) == 1:
                raise llm.ModelError(f"модель {name} не відповіла вчасно")
            yield {"type": "done", "turn": llm.Turn(text="Ось.")}

    a = agent_mod.Agent(lambda cfg: Mute())
    t0 = time.monotonic()
    await say(a, "розкажи про котів")
    assert a.answer_text == "Ось." and len(set(used)) == 2 and time.monotonic() - t0 < 2


def test_one_wish():
    assert runguard.single("відкрий мені телеграм") and not runguard.single("відкрий блокнот і напиши список") and not runguard.single("відкрий хром, увімкни відео")


async def test_a_dead_browser_is_started_again(monkeypatch):
    from skynet.tools import browser

    class Dead:
        pages: list = []

        async def new_page(self):
            raise RuntimeError("Target page, context or browser has been closed")

    class Page:
        def is_closed(self):
            return False

    class Fresh:
        pages = [Page()]

        def on(self, *_):
            pass

    class Chromium:
        async def launch_persistent_context(self, *a, **k):
            return Fresh()

    class Play:
        chromium = Chromium()

        async def start(self):
            return self

        async def stop(self):
            pass

    import playwright.async_api

    monkeypatch.setattr(playwright.async_api, "async_playwright", Play)
    monkeypatch.setattr(browser, "_ctx", Dead()); monkeypatch.setattr(browser, "_page", None); monkeypatch.setattr(browser, "_pw", None)
    assert await browser.page() is Fresh.pages[0]


def test_the_trace_says_why_without_the_words():
    from skynet import trace

    t = trace.Trace("x")
    t.see({"type": "step_done", "tool": "browser_open", "ok": False, "ms": 4, "result": "помилка: не відкрив «моя сторінка» https://a.example/secret"})
    t.see({"type": "model_failed", "model": "m", "ms": 9000, "why": "модель m не відповіла вчасно"})
    rec = t.finish()
    assert rec["steps"][0]["why"] == "помилка: не відкрив … …" and rec["failed"][0]["ms"] == 9000
