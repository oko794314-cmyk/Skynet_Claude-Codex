"""Scenarios through the core's HTTP API: save, run, chat phrase, draft, schedule preview, permissions."""

from __future__ import annotations

import time
from typing import Any

from conftest import ScriptedLLM
from fastapi.testclient import TestClient

from skynet.tools import appctl
from skynet_core.server import create_app


def node(id_: str, type_: str, **params: Any) -> dict[str, Any]:
    return {"id": id_, "type": type_, "x": 0, "y": 0, "params": params}


def edge(a: str, b: str, port: str = "out") -> dict[str, Any]:
    return {"id": f"{a}-{port}-{b}", "from": a, "port": port, "to": b}


def wait_done(c: TestClient, run_id: str) -> dict[str, Any]:
    for _ in range(200):
        r = c.get(f"/runs/{run_id}").json()
        if r["status"] != "running":
            return r
        time.sleep(0.05)
    raise AssertionError("run did not finish")


def make(cfg, tmp_path):
    cfg.data_dir = tmp_path / "data"
    cfg.data_dir.mkdir()
    return TestClient(create_app(cfg, llm=ScriptedLLM([]), token="", ui_dir=None))


def test_scenario_roundtrip_and_chat_phrase(cfg, tmp_path):
    cfg.autonomy = "ask"  # a scenario the person built still writes without a second question
    target = cfg.workspace / "out.txt"
    scenario = {"name": "Запис", "nodes": [node("n1", "start"), node("n2", "tool:write_file", path=str(target),
                content="привіт {{input.rest}}"), node("n3", "result", text="записано")],
                "edges": [edge("n1", "n2"), edge("n2", "n3")], "triggers": {"phrases": ["запиши привіт"], "schedule": []}}
    with make(cfg, tmp_path) as c:
        cat = c.get("/scenarios/nodes").json()
        assert len(cat["nodes"]) > 50 and any(t["type"] == "tool:write_file" for t in cat["tools"])
        sid = c.post("/scenarios", json=scenario).json()["id"]
        assert c.post("/scenarios", json=scenario).status_code == 400  # the same name
        rid = c.post(f"/scenarios/{sid}/run", json={"text": "світ"}).json()["run_id"]
        assert wait_done(c, rid)["status"] == "completed" and target.read_text(encoding="utf-8") == "привіт світ"
        assert "message.completed" in c.get(f"/runs/{rid}/events").text
        hist = c.get(f"/scenarios/{sid}/history").json()
        assert hist and hist[0]["ok"] and hist[0]["nodes"]["n2"]["status"] == "ok"
        # a chat phrase runs the scenario before (and instead of) the model
        target.unlink()
        r = c.post("/runs", json={"model": "x/y", "messages": [{"role": "user", "content": "Запиши привіт, Київ"}]})
        assert r.status_code == 202 and wait_done(c, r.json()["id"])["status"] == "completed"
        assert target.read_text(encoding="utf-8") == "привіт Київ"
        d = c.post("/scenario-drafts/run", json={"scenario": {"name": "ч", "nodes": [node("a", "start"), node("r", "result", text="чернетка")],
                                                              "edges": [edge("a", "r")]}}).json()
        assert wait_done(c, d["run_id"])["status"] == "completed"
        d = c.post("/scenario-drafts/run", json={"scenario": {"name": "п", "nodes": [node("a", "start"), node("m", "notify", text="Готово")],
                                                              "edges": [edge("a", "m")]}}).json()
        assert wait_done(c, d["run_id"])["status"] == "completed"
        assert {"kind": "notify", "value": "Готово"} in [a["data"] for a in appctl.ACTIVITY]  # the window shows it in the island
        assert len(c.post("/scenario-schedule/preview", json={"rules": [{"kind": "daily", "time": "08:00"}]}).json()["next"]) == 6
        assert c.delete(f"/scenarios/{sid}").status_code == 204
        assert (cfg.data_dir / "scenarios" / "scenarios.json").is_file()


def test_terminal_step_still_asks_and_unanswered_card_stops(cfg, tmp_path):
    cfg.autonomy = "ask"
    scenario = {"name": "Команда", "nodes": [node("a", "start"), node("c", "tool:run_command", command="echo hi")], "edges": [edge("a", "c")]}
    with make(cfg, tmp_path) as c:
        sid = c.post("/scenarios", json=scenario).json()["id"]
        rid = c.post(f"/scenarios/{sid}/run", json={}).json()["run_id"]
        for _ in range(100):
            if c.post(f"/runs/{rid}/approvals/a1", json={"approved": False}).status_code == 200:
                break
            time.sleep(0.05)
        r = wait_done(c, rid)
        assert r["status"] == "failed"
        assert "approval.requested" in c.get(f"/runs/{rid}/events").text
