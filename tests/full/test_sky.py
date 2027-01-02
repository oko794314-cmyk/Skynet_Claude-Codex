"""Sky 1.0 (own model): hands/brain routing, stage-1 speed settings, training episodes and their code check."""
import asyncio
import importlib.util
import json
import os
import sys
import tempfile
from pathlib import Path

os.environ.setdefault("SKYNET_HOME", tempfile.mkdtemp())

from skynet import agent as agent_mod, config, dataset, llm, sky  # noqa: E402
from skynet.tools import base, screen  # noqa: E402

import pytest  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]


@pytest.fixture(autouse=True)
def hands_up():
    sky._hands_down_at = 0.0
    yield
    sky._hands_down_at = 0.0


def load_script(name):
    spec = importlib.util.spec_from_file_location(name, ROOT / "scripts" / f"{name}.py")
    mod = importlib.util.module_from_spec(spec)
    sys.modules[name] = mod
    spec.loader.exec_module(mod)
    return mod


@base.tool("sky_echo", "test", {"x": {"type": "string"}}, ["x"])
def sky_echo(x: str) -> str:
    if x == "bad":
        raise base.ToolError("не вийшло")
    return "echo " + x


class Scripted:
    """Answers by model: {"hands/…": [...], "local/…": [...]}; an Exception item is raised. Records every call."""

    def __init__(self, scripts):
        self.scripts = {k: list(v) for k, v in scripts.items()}
        self.calls = []

    async def stream(self, model, thinking, system, history, tools):
        self.calls.append((model, thinking))
        step = self.scripts[model.split("/")[0]].pop(0)
        if isinstance(step, Exception):
            raise step
        turn = llm.Turn(model=model)
        if isinstance(step, str):
            turn.text = step
            yield {"type": "text", "text": step}
        else:
            turn.calls = [{"id": f"c{len(self.calls)}", "name": step[0], "args": step[1]}]
        yield {"type": "done", "turn": turn}


def run(agent, text, overrides=None):
    evs = []

    async def emit(ev):
        evs.append(ev)
        if ev["type"] == "approve":
            agent.answer(ev["id"], "once")

    asyncio.run(agent.handle(text, emit, overrides))
    return evs


SKY = {"chat_model": "sky/1.0", "task_model": "sky/1.0", "dataset": "off"}


def test_names():
    assert llm.is_sky("sky/1.0") and llm.is_sky("Sky 1.0") and not llm.is_sky("local/qwen4-35b")
    assert llm.is_own("hands/qwen3.5-4b") and llm.is_own("local/qwen4-35b") and llm.is_own("sky/1.0")
    assert not llm.is_own("gemini-3.1-flash-lite") and not llm.is_own("coarena/claude-haiku-5-5")
    assert llm.split_model("hands/qwen3.5-4b") == ("hands", "qwen3.5-4b")


def test_router_hands_provider():
    r = llm.Router({**config.DEFAULTS})
    h = r._for("hands")
    assert h.local and h.base == "http://127.0.0.1:8081/v1" and h.start == config.DEFAULTS["sky_hands_start"]


def test_pilot_rules():
    p = sky.Pilot(config.DEFAULTS)
    user = [{"role": "user", "text": "привіт"}]
    assert p.choose(0, "привіт", set(), user)[0].startswith("hands/")  # chat: small model, no thinking
    m, think, why = p.choose(0, "відкрий калькулятор і порахуй 7*8", {"mouse"}, user)
    assert m.startswith("local/") and think == "medium" and why == "план"
    hist = user + [{"role": "assistant", "calls": [{"id": "1", "name": "click", "args": {}}]},
                   {"role": "tool", "results": [{"id": "1", "name": "click", "output": "помилка: мимо"}]}]
    assert p.choose(1, "x", {"mouse"}, hist)[2] == "крок не вдався"
    hist[-1]["results"][0]["output"] = "клікнув"
    assert p.choose(2, "x", {"mouse"}, hist)[0].startswith("hands/")  # routine step after a good one


def test_sky_hands_do_chat():
    m = Scripted({"hands": ["Привіт!"], "local": []})
    a = agent_mod.Agent(model_factory=lambda cfg: m)
    run(a, "привіт", SKY)
    assert m.calls == [("hands/qwen3.5-4b", None)] and a.answer_text == "Привіт!"


def test_sky_plan_on_brain_then_hands():
    m = Scripted({"local": [("sky_echo", {"x": "a"})], "hands": ["готово"]})
    a = agent_mod.Agent(model_factory=lambda cfg: m)
    run(a, "спочатку зроби echo a, а потім скажи готово", SKY)
    assert [c[0].split("/")[0] for c in m.calls] == ["local", "hands"]
    assert m.calls[0][1] == "medium" and m.calls[1][1] is None


def test_sky_bad_hands_call_goes_to_brain():
    m = Scripted({"hands": [("no_such_tool", {}), "ок"], "local": [("sky_echo", {"x": "b"})]})
    a = agent_mod.Agent(model_factory=lambda cfg: m)
    evs = run(a, "echo b", SKY)
    assert [c[0].split("/")[0] for c in m.calls] == ["hands", "local", "hands"]
    assert any(e.get("dropped") for e in evs if e["type"] == "model_done")
    assert a.answer_text == "ок"


def test_sky_failed_step_escalates():
    m = Scripted({"hands": [("sky_echo", {"x": "bad"})], "local": ["не вийшло, вибач"]})
    a = agent_mod.Agent(model_factory=lambda cfg: m)
    run(a, "echo bad", SKY)
    assert [c[0].split("/")[0] for c in m.calls] == ["hands", "local"]


def test_sky_hands_down_brain_carries_on():
    m = Scripted({"hands": [llm.ModelError("локальна модель не запустилась")], "local": ["Привіт від мозку"]})
    a = agent_mod.Agent(model_factory=lambda cfg: m)
    evs = run(a, "привіт", SKY)
    assert a.answer_text == "Привіт від мозку" and a.pilot and not a.pilot.hands_ok
    assert any("малий Qwen недоступний" in e.get("text", "") for e in evs if e["type"] == "note")


def test_local_thinking_only_for_plan_and_failures():
    cfg = {**config.DEFAULTS}
    user = [{"role": "user", "text": "x"}]
    ok = user + [{"role": "assistant", "calls": [{"id": "1", "name": "click", "args": {}}]},
                 {"role": "tool", "results": [{"id": "1", "name": "click", "output": "клікнув"}]}]
    bad = ok[:-1] + [{"role": "tool", "results": [{"id": "1", "name": "click", "output": "помилка: x"}]}]
    assert agent_mod.local_level(cfg, None, 0, user) == "medium"
    assert agent_mod.local_level(cfg, None, 1, ok) is None
    assert agent_mod.local_level(cfg, None, 1, bad) == "medium"
    assert agent_mod.local_level({**cfg, "local_think": "always"}, None, 1, ok) == "medium"
    assert agent_mod.local_level({**cfg, "local_think": "off"}, None, 0, user) is None


def test_tool_order_keeps_prefix_for_cache():
    core = [t["name"] for t in agent_mod.tool_schemas(set())]
    more = [t["name"] for t in agent_mod.tool_schemas({"mouse"})]
    assert more[:len(core)] == core and len(more) > len(core)
    both = [t["name"] for t in agent_mod.tool_schemas({"mouse", "browser"})]
    assert both[:len(core)] == core


def test_local_system_prompt_is_stable():
    cfg = {**config.DEFAULTS}
    assert agent_mod.system_prompt(cfg, set(), True) == agent_mod.system_prompt(cfg, {"mouse"}, True)
    assert agent_mod.system_prompt(cfg, set(), False) != agent_mod.system_prompt(cfg, {"mouse"}, False)


def test_crop_box():
    mon = {"left": 0, "top": 0, "width": 1920, "height": 1080}
    assert screen.crop_box((100, 100, 600, 800), mon) == {"left": 100, "top": 100, "width": 500, "height": 700}
    assert screen.crop_box((-8, -8, 1928, 1048), mon) is None  # maximised: whole screen
    assert screen.crop_box((10, 10, 100, 100), mon) is None  # too small to be the work area
    assert screen.crop_box((1800, 900, 2400, 1500), mon) is None  # mostly off the screen
    assert screen.crop_box((1500, 500, 2400, 1500), mon) == {"left": 1500, "top": 500, "width": 420, "height": 580}


def test_cache_prompt_sent_to_own_qwen(monkeypatch):
    bodies = []

    class Resp:
        status_code = 200

        async def aiter_lines(self):
            yield 'data: {"choices":[{"delta":{"content":"ок"}}]}'
            yield "data: [DONE]"

    class Ctx:
        def __init__(self, body):
            bodies.append(body)

        async def __aenter__(self):
            return Resp()

        async def __aexit__(self, *a):
            return False

    class Client:
        def __init__(self, *a, **k):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *a):
            return False

        def stream(self, method, url, json=None, headers=None):
            return Ctx(json)

    monkeypatch.setattr(llm.httpx, "AsyncClient", Client)
    api = llm.OpenAICompat("hands", "", "https://sky.example/v1")

    async def go():
        return [e async for e in api.stream("qwen3.5-4b", None, "s", [{"role": "user", "text": "hi"}], [])]

    evs = asyncio.run(go())
    assert evs[-1]["turn"].text == "ок"
    assert bodies[0]["cache_prompt"] is True and bodies[0]["chat_template_kwargs"] == {"enable_thinking": False}


# ---- training episodes -------------------------------------------------------------------

def test_episode_saved_only_for_own_models(tmp_path, monkeypatch):
    monkeypatch.setenv("SKYNET_DATASET_DIR", str(tmp_path))
    m = Scripted({"local": [("sky_echo", {"x": "a"}), "готово, ключ sk-abcdefghijklmnopqrstuvwxyz123"]})
    a = agent_mod.Agent(model_factory=lambda cfg: m)
    a.trace_tag = "bench50"
    run(a, "зроби echo a", {"chat_model": "local/qwen4-35b", "task_model": "local/qwen4-35b"})
    assert a.last_episode is not None
    ep = json.loads((a.last_episode / "episode.json").read_text("utf-8"))
    assert ep["models"] == ["local/qwen4-35b"] and ep["check"] is None
    assert [x["role"] for x in ep["messages"]] == ["user", "assistant", "tool", "assistant"]
    assert "abcdefghijklmnop" not in json.dumps(ep, ensure_ascii=False)  # secrets masked
    dataset.verdict(a.last_episode, True, task="t")
    assert json.loads((a.last_episode / "episode.json").read_text("utf-8"))["check"]["ok"] is True

    g = Scripted({"gemini-3.1-flash-lite": ["Привіт"]})
    b = agent_mod.Agent(model_factory=lambda cfg: g)
    b.trace_tag = "bench50"
    run(b, "привіт", {"chat_model": "gemini-3.1-flash-lite"})
    assert b.last_episode is None  # cloud answers never become training data

    c = agent_mod.Agent(model_factory=lambda cfg: Scripted({"local": ["Привіт"]}))
    run(c, "привіт", {"chat_model": "local/qwen4-35b"})  # normal use with the default "bench": not recorded
    assert c.last_episode is None


def episode(msgs, ok=True, models=("local/qwen4-35b",), finished=True):
    return {"v": 1, "models": list(models), "finished": finished, "answer": "", "system": "s",
            "tools": [base.REGISTRY["sky_echo"].schema()], "messages": msgs, "check": {"ok": ok}}


GOOD = [{"role": "user", "text": "echo a"},
        {"role": "assistant", "model": "local/qwen4-35b", "text": "", "tools": ["sky_echo"],
         "calls": [{"id": "1", "name": "sky_echo", "args": {"x": "a"}}]},
        {"role": "tool", "results": [{"id": "1", "name": "sky_echo", "output": "echo a"}]},
        {"role": "assistant", "model": "hands/qwen3.5-4b", "text": "готово", "calls": [], "tools": ["sky_echo"]}]


def test_dataset_check_rules(tmp_path):
    dc = load_script("dataset_check")
    reg = base.REGISTRY
    assert dc.check(episode(GOOD), tmp_path, reg) == ""
    assert dc.check(episode(GOOD, models=("gemini-3.1-flash-lite",)), tmp_path, reg) == "licence"
    gem = [dict(m) for m in GOOD]
    gem[3]["model"] = "coarena/gpt-5"
    assert dc.check(episode(gem), tmp_path, reg) == "licence"
    assert dc.check(episode(GOOD, ok=False), tmp_path, reg) == "checked"
    assert dc.check(episode(GOOD, finished=False), tmp_path, reg) == "finished"
    bad_args = json.loads(json.dumps(GOOD))
    bad_args[1]["calls"][0]["args"] = {}
    assert dc.check(episode(bad_args), tmp_path, reg) == "format"
    failed = json.loads(json.dumps(GOOD))
    failed[2]["results"][0]["output"] = "помилка: не вийшло"
    assert dc.check(episode(failed), tmp_path, reg) == "honest"
    leak = json.loads(json.dumps(GOOD))
    leak[3]["text"] = "ключ sk-abcdefghijklmnopqrstuvwxyz123"
    assert dc.check(episode(leak), tmp_path, reg) == "secrets"
    pic = json.loads(json.dumps(GOOD))
    pic[2]["results"][0]["image"] = "step-1.jpg"
    assert dc.check(episode(pic), tmp_path, reg) == "images"
    (tmp_path / "step-1.jpg").write_bytes(b"\xff\xd8\xff\xe0rest")
    assert dc.check(episode(pic), tmp_path, reg) == ""
    s = dc.to_sample(episode(pic), "episodes/d/e")
    roles = [m["role"] for m in s["messages"]]
    assert roles == ["system", "user", "assistant", "tool", "user", "assistant"]
    assert s["images"] == ["episodes/d/e/step-1.jpg"] and s["meta"]["teacher_turns"] == 1
    assert s["messages"][2]["tool_calls"][0]["function"]["name"] == "sky_echo"
