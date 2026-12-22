from __future__ import annotations

import json

from conftest import ScriptedLLM, call

from skynet_core.agent import Agent, extract_json
from skynet_core.tools import BuiltinTools, ToolBox


def make_agent(cfg, llm, confirm=None, events=None):
    box = ToolBox(autonomy=cfg.autonomy, confirm=confirm)
    for t in BuiltinTools(cfg.workspace).tools():
        box.add(t)
    sink = events if events is not None else []
    return Agent(llm, box, cfg, on_event=lambda k, d: sink.append((k, d)))


def test_extract_json_variants():
    assert extract_json('```json\n{"a": 1}\n```') == {"a": 1}
    assert extract_json('<think>{"no": 1}</think> ok {"done": true, "problem": "x \\" }"}') == {"done": True, "problem": 'x " }'}
    assert extract_json("no json here") is None


async def test_chat_without_tools_answers_from_planner(cfg):
    llm = ScriptedLLM([json.dumps({"needs_tools": False, "steps": [], "answer": "Привіт! Я Скайнет."})])
    agent = make_agent(cfg, llm)
    r = await agent.run("розкажи анекдот")
    assert r.answer == "Привіт! Я Скайнет."
    assert len(llm.calls) == 1
    assert agent.history[-1]["content"] == "Привіт! Я Скайнет."


async def test_plan_act_check(cfg):
    llm = ScriptedLLM([
        json.dumps({"needs_tools": True, "steps": ["створити файл", "перевірити"]}),
        call("write_file", path="notes/hello.txt", content="Слава Україні"),
        call("read_file", path="notes/hello.txt"),
        "Готово: notes/hello.txt",
        json.dumps({"done": True, "problem": ""}),
    ])
    events: list = []
    agent = make_agent(cfg, llm, events=events)
    r = await agent.run("створи файл hello.txt")
    assert (cfg.workspace / "notes" / "hello.txt").read_text(encoding="utf-8") == "Слава Україні"
    assert r.verified and r.attempts == 1
    assert [a["tool"] for a in r.actions] == ["write_file", "read_file"]
    assert "Слава Україні" in r.actions[1]["result"]
    kinds = [k for k, _ in events]
    assert kinds[0] == "plan" and "check" in kinds and kinds[-1] == "answer"
    # the tool result went back to the model with the matching id
    tool_msgs = [m for m in llm.calls[2]["messages"] if m["role"] == "tool"]
    assert tool_msgs[0]["tool_call_id"] == "c_write_file"


async def test_failed_check_triggers_retry(cfg):
    llm = ScriptedLLM([
        json.dumps({"needs_tools": True, "steps": ["зробити"]}),
        "Зроблено",  # claims done without doing anything
        json.dumps({"done": False, "problem": "файл не створено"}),
        call("write_file", path="a.txt", content="1"),
        "Тепер точно зроблено",
        json.dumps({"done": True}),
    ])
    events: list = []
    agent = make_agent(cfg, llm, events=events)
    r = await agent.run("створи a.txt")
    assert r.verified and r.attempts == 2
    assert (cfg.workspace / "a.txt").exists()
    assert ("retry", {"attempt": 2, "problem": "файл не створено"}) in events
    retry_msg = llm.calls[3]["messages"][-1]["content"]
    assert "файл не створено" in retry_msg


async def test_gives_up_after_max_retries(cfg):
    cfg.max_retries = 1
    llm = ScriptedLLM([
        json.dumps({"needs_tools": True, "steps": ["x"]}),
        "ок", json.dumps({"done": False, "problem": "ні"}),
        "ок", json.dumps({"done": False, "problem": "все ще ні"}),
    ])
    r = await make_agent(cfg, llm).run("x")
    assert not r.verified and r.attempts == 2
    assert "перевірка не підтвердила" in r.answer


async def test_garbage_planner_output_still_acts(cfg):
    llm = ScriptedLLM(["я не вмію JSON", "відповідь", json.dumps({"done": True})])
    r = await make_agent(cfg, llm).run("щось зроби")
    assert r.answer == "відповідь" and r.plan == ["щось зроби"]


async def test_step_limit(cfg):
    cfg.max_steps = 2
    llm = ScriptedLLM([
        json.dumps({"needs_tools": True, "steps": ["x"]}),
        call("list_dir"), call("list_dir"),
        "підсумок", json.dumps({"done": True}),
    ])
    r = await make_agent(cfg, llm).run("x")
    assert r.answer == "підсумок" and len(r.actions) == 2


async def test_denied_action_is_reported_to_model(cfg):
    cfg.autonomy = "ask"
    asked: list[str] = []

    async def deny(desc: str) -> bool:
        asked.append(desc)
        return False

    llm = ScriptedLLM([
        json.dumps({"needs_tools": True, "steps": ["запис"]}),
        call("write_file", path="b.txt", content="x"),
        "Користувач не дозволив запис.",
        json.dumps({"done": True}),
    ])
    r = await make_agent(cfg, llm, confirm=deny).run("створи b.txt")
    assert not (cfg.workspace / "b.txt").exists()
    assert asked and "b.txt" in asked[0]
    assert r.actions[0]["result"].startswith("ВІДМОВА")
