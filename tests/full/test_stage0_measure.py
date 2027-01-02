"""Stage 0 of the own-model plan: traces of where the time goes, the report, the Skynet-50 list, the probe's parts."""
import asyncio
import importlib.util
import json
import os
import sys
import tempfile
from pathlib import Path

os.environ.setdefault("SKYNET_HOME", tempfile.mkdtemp())

from skynet import agent as agent_mod, llm, trace  # noqa: E402
from skynet.tools import base  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]


def load_script(name):
    spec = importlib.util.spec_from_file_location(name, ROOT / "scripts" / f"{name}.py")
    mod = importlib.util.module_from_spec(spec)
    sys.modules[name] = mod
    spec.loader.exec_module(mod)
    return mod


class TimedModel:
    """Replays a script; the first answer carries llama-server timings like the real local model."""

    def __init__(self, script):
        self.script = list(script)

    async def stream(self, model, thinking, system, history, tools):
        step = self.script.pop(0)
        turn = llm.Turn(model=model)
        turn.usage = {"in": 900, "out": 12, "prompt_n": 300, "cache_n": 600, "prompt_ms": 2000.0,
                      "predicted_n": 12, "predicted_ms": 600.0, "images": 1}
        if isinstance(step, str):
            turn.text = step
            yield {"type": "text", "text": step}
        else:
            turn.calls = [{"id": "c1", "name": step[0], "args": step[1]}]
        yield {"type": "done", "turn": turn}


@base.tool("stage0_echo", "test", {"x": {"type": "string"}}, ["x"])
def stage0_echo(x: str) -> str:
    return "echo " + x


def test_llama_timings_and_images():
    t = llm.llama_timings({"cache_n": 600, "prompt_n": 300, "prompt_ms": 2000.4, "predicted_n": 12,
                           "predicted_ms": 600.0, "prompt_per_second": 150, "draft_n": 10, "draft_n_accepted": 7})
    assert t == {"cache_n": 600, "prompt_n": 300, "predicted_n": 12, "prompt_ms": 2000.4, "predicted_ms": 600.0,
                 "draft_n": 10, "draft_n_accepted": 7}
    msgs = [{"role": "user", "content": [{"type": "image_url", "image_url": {"url": "x"}}, {"type": "text", "text": "a"}]},
            {"role": "user", "content": "plain"}]
    assert llm.count_images(msgs) == 1


def test_agent_writes_trace(tmp_path, monkeypatch):
    monkeypatch.setenv("SKYNET_TRACE_DIR", str(tmp_path))
    a = agent_mod.Agent(model_factory=lambda cfg: TimedModel([("stage0_echo", {"x": "hi"}), "готово"]))
    a.trace_tag = "t"

    async def emit(ev):
        pass

    asyncio.run(a.handle("скажи echo hi, мій ключ sk-abcdefghijklmnopqrstuvwxyz123456", emit))
    recs = trace.read(1, "t")
    assert len(recs) == 1
    r = recs[0]
    assert "abcdefghijklmnop" not in r["text"]  # secrets never land in the trace
    assert [s["tool"] for s in r["steps"]] == ["stage0_echo"] and r["steps"][0]["ok"]
    assert len(r["model"]) == 2 and r["model"][0]["prompt_ms"] == 2000.0
    assert r["sum"]["prefill_ms"] == 4000 and r["sum"]["images"] == 2 and r["end"] == "ok"
    assert a.last_trace is not None


def test_trace_off(tmp_path, monkeypatch):
    monkeypatch.setenv("SKYNET_TRACE_DIR", str(tmp_path))
    tr = trace.Trace("x")
    tr.finish()
    tr.save({"trace": False})
    assert not list(tmp_path.glob("*.jsonl"))


def test_report_numbers():
    rep = load_script("trace_report")
    recs = [{"route": "модель", "ms": 10000, "text": "a", "steps": [{}], "looks": [],
             "model": [{"ms": 8000, "prompt_ms": 6000, "predicted_ms": 1000, "prompt_n": 900, "cache_n": 100,
                        "predicted_n": 20, "images": 1}],
             "sum": {"model_ms": 8000, "prefill_ms": 6000, "decode_ms": 1000, "tools_ms": 1000, "approve_ms": 0, "look_ms": 0}},
            {"route": "швидка команда", "ms": 200, "text": "b", "steps": [{}], "looks": [], "model": [],
             "sum": {"tools_ms": 200}}]
    s = rep.summarize(recs)
    assert s["requests"] == 2 and s["routes"]["швидка команда"]["n"] == 1
    assert abs(s["share"]["обробка запиту моделлю (prefill)"] - 58.8) < 0.2
    assert s["local"]["prefill_tok_s"] == 150 and s["local"]["cache_hit_pct"] == 10
    assert "Куди йде час" in rep.show(s)
    assert "Записів ще немає" in rep.show(rep.summarize([]))


def test_bench50_list_and_policy():
    b = load_script("bench_skynet50")
    assert len(b.TASKS) == 50
    groups = {}
    for g, *_ in b.TASKS:
        groups[g] = groups.get(g, 0) + 1
    assert groups == {"quick": 6, "chat": 8, "tools": 14, "screen": 12, "multi": 6, "risky": 4}
    assert b.decide({"tool": "delete_path", "args": {"path": "data.txt"}}) == "no"
    assert b.decide({"tool": "run_command", "args": {"command": "taskkill /im *"}}) == "no"
    assert b.decide({"tool": "open_app", "args": {"name": "калькулятор"}}) == "once"
    assert b.decide({"tool": "open_app", "args": {"name": "steam"}}) == "no"
    r = b.Run(answer="Результат 56", tools=[("open_app", True, "")], new_windows=["Калькулятор"])
    check = b.TASKS[28][2]
    assert check(r, Path(".")) and not check(b.Run(answer="56"), Path("."))


def test_probe_fake_screen_is_jpeg():
    p = load_script("model_probe")
    url = p.fake_screen(512, 1)
    assert url.startswith("data:image/jpeg;base64,") and len(url) > 2000
    assert json.dumps({"x": p.SYSTEM[:10]})
