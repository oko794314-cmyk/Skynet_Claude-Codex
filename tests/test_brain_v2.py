"""The faster, sturdier agent loop: fast path, checker only after changes, loop guard, Stop, timeouts, clear errors."""

from __future__ import annotations

import asyncio
import json

import litellm
from conftest import ScriptedLLM, call

from skynet_core.agent import Agent, act_loop, failure_text, is_complex
from skynet_core.control import CONTROL, STOPPED_TEXT
from skynet_core.llm import Reply, ToolCall
from skynet_core.tools import BuiltinTools, ToolBox
from skynet_core.tools.base import Tool


def make_agent(cfg, llm, events=None):
    cfg.fast = True
    box = ToolBox(autonomy=cfg.autonomy)
    for t in BuiltinTools(cfg.workspace).tools():
        box.add(t)
    sink = events if events is not None else []
    return Agent(llm, box, cfg, on_event=lambda k, d: sink.append((k, d)))


async def test_fast_chat_is_one_model_call(cfg):
    llm = ScriptedLLM(["Сонце це зоря."])
    r = await make_agent(cfg, llm).run("що таке сонце")
    assert r.answer == "Сонце це зоря." and r.verified
    assert len(llm.calls) == 1  # no planner, no checker


async def test_fast_read_only_task_skips_checker(cfg):
    (cfg.workspace / "data.txt").write_text("4821", encoding="utf-8")
    llm = ScriptedLLM([call("read_file", path="data.txt"), "Там число 4821."])
    r = await make_agent(cfg, llm).run("прочитай data.txt")
    assert "4821" in r.answer and r.verified
    assert len(llm.calls) == 2


async def test_fast_change_is_checked_and_retried(cfg):
    llm = ScriptedLLM([
        call("write_file", path="a.txt", content="1"),
        "Готово",
        json.dumps({"done": False, "problem": "немає b.txt"}),
        call("write_file", path="b.txt", content="2"),
        "Тепер обидва",
        json.dumps({"done": True}),
    ])
    events: list = []
    r = await make_agent(cfg, llm, events).run("створи a.txt і b.txt")
    assert r.verified and r.attempts == 2
    assert (cfg.workspace / "b.txt").exists()
    assert any(k == "retry" for k, _ in events)


async def test_fast_nudges_when_it_only_talks(cfg):
    llm = ScriptedLLM([
        "Щоб створити файл, відкрий блокнот…",
        call("write_file", path="x.txt", content="ok"),
        "Створив x.txt",
        json.dumps({"done": True}),
    ])
    r = await make_agent(cfg, llm).run("створи файл x.txt")
    assert (cfg.workspace / "x.txt").exists() and r.verified
    assert "Ти ще не викликав" in llm.calls[1]["messages"][-1]["content"]


async def test_complex_task_still_plans(cfg):
    assert is_complex("знайди звіт, потім надішли його в телеграм")
    assert not is_complex("відкрий телеграм")
    llm = ScriptedLLM([
        json.dumps({"needs_tools": True, "steps": ["a", "b"]}),
        "Зроблено без змін",
        json.dumps({"done": True}),
    ])
    events: list = []
    await make_agent(cfg, llm, events).run("подивись файли, потім скажи, скільки їх")
    assert events[0][0] == "plan"


async def test_dead_model_gives_clear_answer_not_crash(cfg):
    class Dead:
        async def chat(self, messages, tools=None):
            raise RuntimeError("Жодна модель не відповіла:\ngemini/x: ліміт запитів провайдера вичерпано")

    events: list = []
    r = await make_agent(cfg, Dead(), events).run("відкрий блокнот")
    assert not r.verified and "Ліміт запитів" in r.answer
    assert events[-1][0] == "answer"
    assert "Модель не відповіла" in failure_text(RuntimeError("Жодна модель не відповіла:\na: timeout"))


async def test_loop_guard_stops_endless_same_call(cfg):
    box = ToolBox(autonomy="auto")
    count = {"n": 0}

    async def look() -> str:
        count["n"] += 1
        return "та сама сторінка"

    box.add(Tool("look", "d", {"type": "object", "properties": {}}, look))
    replies = [Reply(tool_calls=[ToolCall(id=f"c{i}", name="look", arguments={})]) for i in range(5)] + ["Не вийшло."]
    llm = ScriptedLLM(replies)
    msgs: list = [{"role": "user", "content": "x"}]
    answer = await act_loop(llm, box, msgs, [], 10, lambda k, d: None)
    assert answer == "Не вийшло." and count["n"] == 5
    assert any("Не повторюй" in str(m.get("content")) for m in msgs if m["role"] == "tool")


async def test_stop_interrupts_a_slow_model(cfg):
    class Slow:
        async def chat(self, messages, tools=None):
            await asyncio.sleep(30)
            return Reply(content="пізно")

    async def press_stop():
        await asyncio.sleep(0.3)
        CONTROL.stop()

    asyncio.ensure_future(press_stop())
    started = asyncio.get_running_loop().time()
    answer = await act_loop(Slow(), ToolBox(), [{"role": "user", "content": "x"}], [], 3, lambda k, d: None)
    assert answer == STOPPED_TEXT
    assert asyncio.get_running_loop().time() - started < 3


def test_hung_model_times_out_to_next(monkeypatch):
    from skynet_core import llm as llm_mod

    monkeypatch.setenv("GEMINI_API_KEY", "x")
    monkeypatch.setenv("SKYNET_LLM_TIMEOUT", "0.2")
    monkeypatch.setattr(llm_mod, "COOLDOWN", {})
    seen: list[str] = []

    async def fake(**kw):
        seen.append(kw["model"])
        if kw["model"] == "gemini/slow":
            await asyncio.sleep(30)
        return litellm.ModelResponse(choices=[{"message": {"role": "assistant", "content": "ок"}}])

    monkeypatch.setattr(litellm, "acompletion", fake)
    m = llm_mod.LiteLLMModel("gemini/slow", ["ollama_chat/qwen3:4b"])
    r = asyncio.run(asyncio.wait_for(m.chat([{"role": "user", "content": "hi"}]), 15))
    assert r.content == "ок" and seen == ["gemini/slow", "ollama_chat/qwen3:4b"]


def test_orchestrator_does_simple_actions_itself():
    from skynet_core.subagents import ORCHESTRATOR_TOOLS, WEB_TOOLS

    for name in ("open_app", "close_program", "ask_perplexity", "protocol_create", "plugins_list"):
        assert name in ORCHESTRATOR_TOOLS
    assert "ask_perplexity" in WEB_TOOLS


def test_app_catalog_is_cached_and_rescanned_on_miss():
    from skynet_core.apps import AppEntry, Apps

    class Sys:
        scans = 0
        names = ["Telegram"]

        def start_menu_dirs(self):
            return []

        def registered_apps(self):
            Sys.scans += 1
            return [(n, f"C:/{n}.exe") for n in Sys.names]

        def store_apps(self):
            return []

    apps = Apps(Sys())
    apps.cache_seconds = 60
    assert apps.search("telegram") and apps.search("telegram")
    assert Sys.scans == 1
    Sys.names.append("Discord")
    assert apps.search("discord")[0][1] == AppEntry("Discord", "C:/Discord.exe", "registry")
    assert Sys.scans == 2
