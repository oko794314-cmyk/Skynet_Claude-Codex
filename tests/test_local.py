from __future__ import annotations

from conftest import ScriptedLLM

from skynet_core.agent import Agent, tool_call_from_text
from skynet_core.llm import Reply, ToolCall
from skynet_core.local import MAX_TOOLS, select_tools, wants_action
from skynet_core.tools.base import ToolBox
from skynet_core.tools.builtin import BuiltinTools

ALL = {"read_file", "write_file", "list_dir", "run_command", "open_app", "weather", "web_search", "add_reminder",
       "note_write", "system_status", "set_volume", "word_create", "remember", "search_files"}


def test_tools_follow_the_task():
    assert "weather" in select_tools("яка погода в Києві?", ALL)
    assert "open_app" in select_tools("відкрий калькулятор", ALL)
    assert "add_reminder" in select_tools("нагадай через 10 хвилин", ALL)
    assert "word_create" in select_tools("створи ворд з планом", ALL)
    assert "set_volume" in select_tools("зроби тихіше", ALL)
    assert "run_command" in select_tools("щось незрозуміле", ALL)
    assert "weather" in select_tools("а у Львові?", ALL, history="яка погода")
    assert len(select_tools("відкрий файл у блокноті, пошукай в інтернеті і створи презентацію", ALL)) <= MAX_TOOLS
    assert wants_action("створи файл") and not wants_action("чому небо синє?")


def make(cfg, replies):
    llm = ScriptedLLM(replies)
    llm.model = "ollama_chat/qwen3:4b-instruct"
    box = ToolBox(autonomy="auto")
    for t in BuiltinTools(cfg.workspace).tools():
        box.add(t)
    return Agent(llm, box, cfg), llm


async def test_local_model_acts_without_planner_or_checker(cfg):
    call = Reply(tool_calls=[ToolCall("1", "write_file", {"path": "a.txt", "content": "ок"})])
    agent, llm = make(cfg, [call, Reply(content="Створив a.txt")])
    r = await agent.run("створи файл a.txt з текстом ок")
    assert r.verified and (cfg.workspace / "a.txt").read_text(encoding="utf-8") == "ок" and len(llm.calls) == 2


async def test_local_model_is_nudged_then_reports_honestly(cfg):
    agent, llm = make(cfg, [Reply(content="Готово!"), Reply(content="Готово!")])
    r = await agent.run("створи файл b.txt")
    assert not r.verified and "жодної дії" in r.answer and len(llm.calls) == 2


async def test_call_written_as_text_still_runs(cfg):
    agent, _ = make(cfg, [Reply(content='<tool_call>{"name": "write_file", "arguments": {"path": "c.txt", "content": "1"}}</tool_call>'),
                          Reply(content="ок")])
    await agent.run("створи файл c.txt")
    assert (cfg.workspace / "c.txt").exists()
    assert tool_call_from_text('{"name": "nope", "arguments": {}}', agent.tools) is None


def test_mode_follows_the_model_that_will_really_answer(cfg, monkeypatch):
    agent, llm = make(cfg, [])
    llm.model, llm.fallbacks = "gemini/gemini-2.5-flash", ["ollama_chat/qwen3:4b-instruct"]
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    assert agent.is_local()  # no key: the local fallback answers, so it gets the compact tool set
    monkeypatch.setenv("GEMINI_API_KEY", "test")
    assert not agent.is_local()
