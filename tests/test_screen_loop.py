"""Repeated screen requests against a synthetic window, with no real desktop or provider."""
from unittest.mock import Mock

import pytest
from PIL import Image

from conftest import FakeBackend, ScriptedLLM, call
from skynet import agent as full_agent, llm
from skynet.tools import screen
from skynet_core.agent import Agent
from skynet_core.config import Config
from skynet_core.desktop import Desktop
from skynet_core.llm import Reply, ToolCall
from skynet_core.tools import ToolBox

TASK = "Перевір на екрані тестове вікно Discord. Нічого не надсилай."


def fake_desktop(tmp_path, vision=None):
    fake = FakeBackend()
    fake.fg = "Discord - test"
    fake.wins = [{"title": fake.fg, "rect": [0, 0, 320, 200]}]
    fake.screenshot = Mock(return_value=Image.new("RGB", (320, 200), "navy"))
    box = ToolBox(autonomy="auto")
    for tool in Desktop(fake, tmp_path / "shots", vision).tools():
        box.add(tool)
    return fake, box


@pytest.mark.parametrize("tool", ["screenshot", "look_at_screen"])
async def test_local_screen_loop(tmp_path, tool):
    cfg = Config(workspace=tmp_path, data_dir=None, model="ollama_chat/qwen3:4b")
    vision = ScriptedLLM(["Discord - test"] * cfg.max_steps)
    fake, box = fake_desktop(tmp_path, vision)
    model = ScriptedLLM([call(tool) for _ in range(cfg.max_steps)] + ["limit"])
    model.model = cfg.model
    result = await Agent(model, box, cfg).run(TASK)
    print(tool, "captures", fake.screenshot.call_count, "model", len(model.calls), "vision", len(vision.calls))
    assert fake.screenshot.call_count == 2
    assert len(model.calls) == 3
    assert len(vision.calls) == (2 if tool == "look_at_screen" else 0)
    assert not result.verified and "знім" in result.answer


async def test_mixed_observations_do_not_reset_limit(tmp_path):
    cfg = Config(workspace=tmp_path, data_dir=None, model="ollama_chat/qwen3:4b")
    vision = ScriptedLLM(["Test window"])
    fake, box = fake_desktop(tmp_path, vision)
    model = ScriptedLLM([call("screenshot"), call("list_windows"), call("look_at_screen", question="Title?"),
                         call("focus_window", title="Missing"), call("screenshot"), "unexpected"])
    model.model = cfg.model
    result = await Agent(model, box, cfg).run(TASK)
    assert not result.verified and "знім" in result.answer
    assert fake.screenshot.call_count == 2
    assert len(model.calls) == 5 and len(vision.calls) == 1


async def test_screen_action_allows_a_fresh_view(tmp_path):
    cfg = Config(workspace=tmp_path, data_dir=None, model="ollama_chat/qwen3:4b")
    fake, box = fake_desktop(tmp_path)
    model = ScriptedLLM([call("screenshot"), call("screenshot"), call("scroll", amount=1),
                         call("screenshot"), "done"])
    model.model = cfg.model
    result = await Agent(model, box, cfg).run(TASK)
    assert result.verified and result.answer == "done"
    assert fake.screenshot.call_count == 3 and len(model.calls) == 5


async def test_batch_stops_before_third_capture_and_skips_remaining_actions(tmp_path):
    cfg = Config(workspace=tmp_path, data_dir=None, model="ollama_chat/qwen3:4b")
    fake, box = fake_desktop(tmp_path)
    batch = Reply(tool_calls=[ToolCall(id=str(i), name="screenshot", arguments={}) for i in range(3)])
    batch.tool_calls.append(ToolCall(id="3", name="scroll", arguments={"amount": 1}))
    model = ScriptedLLM([batch])
    model.model = cfg.model
    result = await Agent(model, box, cfg).run(TASK)
    assert not result.verified and "знім" in result.answer
    assert fake.screenshot.call_count == 2 and len(model.calls) == 1
    assert not fake.log


async def test_full_screen_loop(monkeypatch, tmp_path):
    monkeypatch.setenv("SKYNET_HOME", str(tmp_path))
    capture = Mock(return_value={"text": "Discord - test", "image": b"fake frame"})
    monkeypatch.setattr(screen, "observe", capture)
    monkeypatch.setattr(full_agent.health, "battery_too_low", lambda cfg: False)

    class RepeatScreen:
        calls = 0

        async def stream(self, model, thinking, system, history, tools):
            self.calls += 1
            turn = llm.Turn(model=model)
            turn.calls = [{"id": str(self.calls), "name": "screenshot", "args": {"marks": bool(self.calls % 2)}}]
            yield {"type": "done", "turn": turn}

    model = RepeatScreen()
    agent = full_agent.Agent(lambda cfg: model)
    events = []

    async def emit(event):
        events.append(event)

    await agent.handle(TASK, emit, {"chat_model": "test", "task_model": "test"})
    print("full captures", capture.call_count, "model", model.calls)
    assert capture.call_count == 2
    assert model.calls == 5  # refused looks go back to the model as «зміни підхід» a few times, then the run ends
    assert not agent.finished and "знім" in agent.answer_text
    assert agent.history[-1]["role"] == "tool"
    assert events[-1]["type"] == "end"
