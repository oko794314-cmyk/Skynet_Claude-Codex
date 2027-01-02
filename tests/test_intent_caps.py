from __future__ import annotations

from conftest import ScriptedLLM
from PIL import Image

from skynet_core.capabilities import answer_text, capabilities, prompt_block
from skynet_core.intent import asks_capabilities, is_small_talk, needs_the_picture
from skynet_core.llm import Reply
from skynet_core.zone import Region, ZoneService


def test_small_talk_is_not_a_screen_task():
    for t in ["привіт", "Привіт!", "привіт скайнет", "дякую", "як справи?", "добрий вечір", "hi", "хто ти"]:
        assert is_small_talk(t) and not needs_the_picture(t), t
    for t in ["що тут?", "переклади", "привіт, що на екрані?", "так", "відкрий блокнот", "прочитай текст"]:
        assert not is_small_talk(t), t
    assert asks_capabilities("що ти вмієш?") and not needs_the_picture("що ти вмієш")


class NoGrab:
    def bounds(self):
        return Region(0, 0, 100, 100)

    def grab(self, region):
        raise AssertionError("a greeting must not take a screenshot")


async def test_zone_answers_hello_without_looking():
    vision = ScriptedLLM([])
    said = []

    async def chat(text):
        said.append(text)
        return "Привіт!"

    z = ZoneService(NoGrab(), vision, "ollama_chat/qwen3-vl:2b-instruct", chat=chat)
    assert await z.ask(Region(0, 0, 50, 50), "привіт") == "Привіт!"
    assert said == ["привіт"] and not vision.calls
    assert "зору" in await z.ask(Region(0, 0, 50, 50), "що ти вмієш?")


def test_http_live_zone_hello_is_chat(cfg):
    from fastapi.testclient import TestClient

    from skynet_core.server import create_app

    llm = ScriptedLLM([])
    app = create_app(cfg, llm)
    with TestClient(app) as c:
        app.state.agent.zone = ZoneService(NoGrab(), llm, "gemini/x")
        r = c.post("/zone/live", json={"left": 0, "top": 0, "width": 50, "height": 50, "question": "привіт"}).json()
        assert r["ok"] and r["chat"] and not r["running"] and not llm.calls
        caps = c.get("/capabilities").json()
        assert caps["can"] and caps["models"][0]["role"] == "Мозок" and caps["limits"]


async def test_agent_greeting_skips_planner_and_tools(cfg):
    from skynet_core.server import create_app
    from fastapi.testclient import TestClient

    llm = ScriptedLLM([Reply(content="Привіт! Чим допомогти?")])
    app = create_app(cfg, llm)
    with TestClient(app) as c:
        out = c.post("/chat", json={"message": "привіт"}).json()
        assert "Привіт" in out["answer"]
        assert len(llm.calls) == 1 and not llm.calls[0].get("tools")  # one chat call, no planner, no tools
        caps = c.post("/chat", json={"message": "що ти вмієш?"}).json()["answer"]
        assert "Ось що я вмію" in caps and "паролі" in caps and len(llm.calls) == 1  # no model call at all


def test_capabilities_text_mentions_limits():
    class Cfg:
        model = "ollama_chat/qwen3:4b"
        vision_model = "ollama_chat/qwen3-vl:2b-instruct"
        desktop = True
        autonomy = "ask"

    class Box:
        tools = {"read_file": 1, "web_search": 1}

    class Agent:
        tools = Box()
        subagents = None
        zone = None

    caps = capabilities(Agent(), Cfg())
    text = prompt_block(caps)
    assert "Файли" in text and "не можеш" in text.lower() and "екрана сам не бачить" in text
    assert "маленька локальна модель" in answer_text(caps)
