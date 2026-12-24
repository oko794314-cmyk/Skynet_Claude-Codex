from __future__ import annotations

import json

from conftest import ScriptedLLM, call

from skynet_core.memory import Store
from skynet_core.session import open_agent


def test_store_facts(tmp_path):
    st = Store(tmp_path / "m.db")
    a = st.add_fact("Користувача звати Свят")
    assert st.add_fact("користувача звати свят") == a  # no duplicates
    st.add_fact("Улюблений редактор VS Code")
    assert [r["text"] for r in st.search_facts("як звати користувача")][0].startswith("Користувача")
    assert "Свят" in st.facts_prompt()
    assert st.delete_fact(a) and not st.delete_fact(a)


async def test_memory_survives_restart(cfg, tmp_path):
    cfg.data_dir = tmp_path / "data"
    llm = ScriptedLLM([
        json.dumps({"needs_tools": True, "steps": ["запам'ятати"]}),
        call("remember", fact="Користувача звати Свят"),
        "Запам'ятав.",
        json.dumps({"done": True}),
    ])
    async with open_agent(cfg, llm=llm) as (agent, _):
        assert agent.tools.tools["remember"].risk == "read"
        await agent.run("запам'ятай, мене звати Свят")

    # new launch: fact is in the prompts, conversation restored
    llm2 = ScriptedLLM([json.dumps({"needs_tools": False, "answer": "Тебе звати Свят."})])
    async with open_agent(cfg, llm=llm2) as (agent, _):
        assert agent.history[0]["content"] == "запам'ятай, мене звати Свят"
        r = await agent.run("як мене звати?")
        planner_prompt = llm2.calls[0]["messages"][0]["content"]
        assert "Свят" in planner_prompt and r.answer == "Тебе звати Свят."
        agent.reset()
    async with open_agent(cfg, llm=ScriptedLLM([])) as (agent, _):
        assert agent.history == [] and agent.memory.facts()  # reset clears talk, keeps facts


async def test_channels_are_separate(cfg, tmp_path):
    st = Store(tmp_path / "c.db")
    st.add_message("user", "з телеграму", "telegram")
    async with open_agent(cfg, llm=ScriptedLLM([]), store=st) as (agent, _):
        assert agent.history == []
    async with open_agent(cfg, llm=ScriptedLLM([]), store=st, channel="telegram") as (agent, _):
        assert agent.history[0]["content"] == "з телеграму"
