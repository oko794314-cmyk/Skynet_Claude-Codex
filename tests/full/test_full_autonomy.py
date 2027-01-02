"""The agent carries a task to the end: plan, retries, one confirmation for a list, modes and scenarios without a model."""
from __future__ import annotations

import asyncio

import pytest
from test_full_core import FakeModel, collect

from skynet import agent as agent_mod
from skynet import modes, protocols, runguard
from skynet.tools import base, messages, windows

OUT: list[dict] = []


@base.tool("auto_fail", "test", {"way": {"type": "string"}}, ["way"], level=base.FREE)
def auto_fail(way: str) -> str:
    if way != "c":
        raise base.ToolError("не вийшло")
    return "вийшло"


@base.tool("auto_send", "test", {"to": {"type": "string"}}, ["to"], level=base.ALWAYS)
def auto_send(to: str) -> str:
    OUT.append({"to": to})
    return "ok"


MINE = {n: base.REGISTRY.pop(n) for n in ("auto_fail", "auto_send")}  # only during these tests


@pytest.fixture(autouse=True)
def _home(monkeypatch, tmp_path):
    for n, t in MINE.items():
        monkeypatch.setitem(base.REGISTRY, n, t)
    monkeypatch.setenv("SKYNET_HOME", str(tmp_path))
    monkeypatch.setattr(agent_mod.health, "battery_too_low", lambda cfg: False)
    OUT.clear()
    messages._approved.clear()
    messages._sent.clear()
    messages._draft.clear()


async def run(script, text, cfg=None, answer="yes"):
    fm = FakeModel(script)
    a = agent_mod.Agent(lambda cfg: fm)
    ev = []

    async def emit(e):
        ev.append(e)
        if e["type"] == "approve":
            a.answer(e["id"], answer)
    await a.handle(text, emit, cfg or {})
    return a, ev


def said(ev):
    return "".join(e.get("text", "") for e in ev if e["type"] in ("text", "delta"))


async def test_failures_do_not_end_the_task():
    _, ev = await run([("auto_fail", {"way": "a"}), ("auto_fail", {"way": "b"}), ("auto_fail", {"way": "c"}), "Готово."], "зроби це")
    assert [e["ok"] for e in ev if e["type"] == "step_done"] == [False, False, True]
    assert "Готово." in said(ev)


async def test_unfinished_plan_sends_the_model_back():
    a, ev = await run([("plan", {"steps": ["раз", "два"]}), ("plan", {"done": [1]}), "Все.", ("plan", {"done": [2]}), "Зроблено обидва."],
                      "зроби два кроки")
    assert "Все." not in said(ev) and "Зроблено обидва." in said(ev)
    assert [e for e in ev if e["type"] == "plan"][-1]["plan"][1]["state"] == "done"


async def test_words_instead_of_work_are_sent_back_once():
    _, ev = await run(["Хочеш, я зроблю?", ("auto_fail", {"way": "c"}), "Готово."], "зроби це")
    assert "Хочеш" not in said(ev) and "Готово." in said(ev)
    _, ev = await run(["Кому саме?", "Кому саме писати?"], "напиши привіт")
    assert said(ev).count("Кому саме писати?") == 1  # a real question still reaches the person


async def test_sending_always_asks_even_in_auto():
    _, ev = await run([("auto_send", {"to": "Аня"}), "Гаразд."], "зроби це", {"autonomy": "auto"}, answer="no")
    assert [e for e in ev if e["type"] == "approve"] and OUT == []


def test_batch_confirms_exactly_these_messages_once():
    t = base.REGISTRY["message_send"]
    one = {"app": "viber", "to": "+380501112233", "text": "Добрий день"}
    assert base.level_for(t, one) == base.ALWAYS
    assert base.level_for(base.REGISTRY["message_batch"], {"app": "viber", "messages": [one]}) == base.ALWAYS
    messages.message_batch("Viber", [{"to": one["to"], "text": one["text"]}])
    assert base.level_for(t, one) == base.FREE
    assert base.level_for(t, {**one, "text": "Інший текст"}) == base.ALWAYS
    assert base.level_for(t, {**one, "to": "+380509999999"}) == base.ALWAYS
    messages._mark(messages._key(**one))
    assert base.level_for(t, one) == base.ALWAYS  # used up: a second send asks again


def test_enter_in_a_messenger_is_refused(monkeypatch):
    monkeypatch.setattr(windows, "_need_win", lambda: None)
    monkeypatch.setattr(windows, "wait_window", lambda *a, **k: (1, "@El_Carbon - Discord", "Discord.exe"))
    typed = []
    monkeypatch.setattr(windows, "_send_text", lambda *a, **k: typed.append(a), raising=False)
    with pytest.raises(base.ToolError, match="message_draft"):
        windows.type_text("привіт", "Discord", enter=True)
    assert not typed


@pytest.fixture
def apps(monkeypatch):
    from skynet.tools import pc

    have = {"discord": "d", "steam": "s", "google chrome": "c"}
    names = {"дискорд": "discord", "стім": "steam", "хром": "google chrome", "chrome": "google chrome"}
    monkeypatch.setattr(pc, "find_app", lambda n: next(((k, v) for k, v in have.items() if k == names.get(n.lower(), n.lower())), None))
    monkeypatch.setattr(protocols, "find_app", pc.find_app, raising=False)


def test_quick_commands_need_no_model(apps):
    q = protocols.quick
    assert q("Відкрий Chrome")[0][0] == "open_app"
    assert q("яка сьогодні погода?") == [("weather", {"days": 2})]
    assert q("яка погода завтра у Львові") == [("weather", {"days": 2, "place": "Львів"})]
    assert q("знайди там курс долара") == [("currency_rate", {"codes": "USD"})]
    assert q("відкрий хром і знайди там курс долара") == [("google", {"query": "курс долара"}), ("currency_rate", {"codes": "USD"})]
    assert q("запусти дискорд, постав гучність 40")[1] == ("set_volume", {"percent": 40})
    assert q("запусти дискорд і напиши Саші привіт") is None and q("знайди мені клієнтів на картах") is None


def test_mode_from_words(apps):
    m = modes.parse_mode("збери мені ігровий режим, запусти Discord, гучність, вистав яскравість, запусти майнкрафт, Steam і ще щось")
    assert m["name"] == "Ігровий режим" and m["unknown"] == ["запусти майнкрафт"]
    assert m["steps"] == [("open_app", {"name": "discord"}), ("set_volume", {"percent": 60}), ("set_brightness", {"percent": 80}),
                          ("open_app", {"name": "steam"})]
    assert len(modes.parse_mode("збери ігровий режим запусти стім гучність 40 вистав яскравість 70")["steps"]) == 3
    assert modes.parse_mode("що таке ігровий режим") is None and modes.parse_mode("запусти ігровий режим") is None


def test_followups_keep_the_goal():
    h = [{"role": "user", "text": "напиши ель карбону\n[Зараз"}, {"role": "assistant", "text": "Де саме?", "calls": []}]
    assert "напиши ель карбону" in runguard.goal_of("в дс", h) and "messages" in agent_mod.pick_groups("в дс", [])
    assert runguard.goal_of("що таке гравітація?", h) == "що таке гравітація?"
    assert runguard.wants_booking("запиши мене на стрижку на 15:00") and runguard.wants_inbox("перевір мої повідомлення")


async def test_mode_runs_as_a_scenario_without_a_model(apps, monkeypatch, tmp_path):
    from skynet import winenv
    from skynet_core.scenarios import corebox
    from skynet_core.scenarios.runner import ScenarioRunner

    monkeypatch.setattr(winenv, "isolated", lambda: True)
    done = []

    async def fake_run(t, args, ctx):
        done.append((t.name, args))
        if args.get("name") == "steam":
            raise base.ToolError("не знайшов")
        return "ok"
    monkeypatch.setattr(base, "run", fake_run)

    class Box:
        tools: dict = {}
    r = ScenarioRunner(lambda: type("A", (), {"tools": Box, "all_tools": None})(), {"runs": {}, "run": None}, asyncio.Lock(), tmp_path)
    first = await r.chat_hook("збери мені ігровий режим: discord, гучність 40, steam")
    await first.task
    assert first.status == "completed"
    assert [d[0] for d in done] == ["open_app", "set_volume", "open_app"]
    text = next(e["text"] for e in _data(first) if "text" in e)
    assert "Не вдалося: steam" in text
    done.clear()
    again = await r.chat_hook("запусти мені ігровий режим, будь ласка")
    await again.task
    assert len(done) == 3 and len(r.service.list()) == 1
    assert r.chat_hook("розкажи про ігровий режим") is None

    # what always asks still asks inside a scenario, and is refused when nobody is there
    core = corebox.CoreBox()
    asked = []

    async def no(q):
        asked.append(q)
        return False
    assert not (await core.call("auto_send", {"to": "Аня"}, user_made=True, ask=no)).ok and asked
    assert not (await core.call("auto_send", {"to": "Аня"}, user_made=True, ask=None)).ok
    assert not (await core.call("run_command", {"command": "Remove-Item C:/x"}, user_made=True, ask=None)).ok
    assert "auto_send" not in [d[0] for d in done]


def _data(run):
    return [e[-1] if isinstance(e, tuple) else (e.get("data") or e) for e in run.events]
