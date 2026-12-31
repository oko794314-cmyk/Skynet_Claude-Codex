"""Routes for the Tauri window: launch token, providers saved to .env, runs streamed as events, approvals on a card."""

from __future__ import annotations

import json
import threading
import time

from conftest import ScriptedLLM, call
from fastapi.testclient import TestClient

from skynet_core.server import create_app


def sse(text: str) -> list[tuple[str, dict]]:
    out = []
    for block in text.split("\n\n"):
        kind = data = None
        for line in block.splitlines():
            if line.startswith("event: "):
                kind = line[7:]
            elif line.startswith("data: "):
                data = json.loads(line[6:])
        if kind:
            out.append((kind, data))
    return out


def test_token_guards_api_but_not_pages(cfg, tmp_path):
    ui = tmp_path / "ui"
    ui.mkdir()
    (ui / "index.html").write_text("<p>вікно</p>", encoding="utf-8")
    with TestClient(create_app(cfg, llm=ScriptedLLM([]), token="t0k", ui_dir=ui)) as client:
        assert client.get("/health").status_code == 401
        assert client.get("/health", headers={"Authorization": "Bearer nope"}).status_code == 401
        assert client.get("/health", headers={"Authorization": "Bearer t0k"}).json()["ok"] is True
        assert "вікно" in client.get("/ui/index.html").text


def test_providers_saved_to_env_and_models_listed(cfg, tmp_path, monkeypatch):
    from skynet_core import desktop_api

    env = tmp_path / ".env"
    monkeypatch.setenv("SKYNET_ENV_FILE", str(env))
    monkeypatch.delenv("GROQ_API_KEY", raising=False)
    monkeypatch.delenv(desktop_api.LOCAL_ENV, raising=False)

    async def fake_fetch(p, key, base_url=""):
        if key == "bad":
            raise desktop_api.KeyRejected("ключ не підходить (401)")
        return ["m-1", "m-2"] if p.id == "groq" else ["qwen3:4b"]

    monkeypatch.setattr(desktop_api, "fetch_models", fake_fetch)
    with TestClient(create_app(cfg, llm=ScriptedLLM([]), token="")) as client:
        groq = next(p for p in client.get("/providers").json() if p["id"] == "groq")
        assert groq["connected"] is False and groq["key_required"] is True
        r = client.put("/providers/groq", json={"api_key": "bad"})
        assert r.status_code == 400 and "не підходить" in r.json()["detail"]["message"]
        assert client.put("/providers/groq", json={"api_key": "gsk_test"}).json() == {"id": "groq", "connected": True, "models": 2}
        assert "GROQ_API_KEY=gsk_test" in env.read_text(encoding="utf-8")
        assert client.put("/providers/ollama", json={"api_key": ""}).json()["connected"] is True
        ids = {m["id"] for m in client.get("/models").json()}
        assert {"groq/m-1", "groq/m-2", "ollama_chat/qwen3:4b"} <= ids
        client.delete("/providers/groq")
        assert "GROQ_API_KEY" not in env.read_text(encoding="utf-8")
        assert not any(m["provider"] == "groq" for m in client.get("/models").json())


def test_run_streams_tools_and_waits_for_approval_card(cfg):
    cfg.autonomy = "ask"
    llm = ScriptedLLM([
        json.dumps({"needs_tools": True, "steps": ["запис"]}),
        call("write_file", path="w.txt", content="так"),
        "записав",
        json.dumps({"done": True}),
    ])
    with TestClient(create_app(cfg, llm=llm, token="")) as client:
        run = client.post("/runs", json={"model": "ollama_chat/qwen3:4b", "messages": [{"role": "user", "content": "запиши w.txt"}]}).json()

        def approve_when_asked() -> None:
            for _ in range(100):
                ok = client.post(f"/runs/{run['id']}/approvals/a1", json={"approved": True})
                if ok.status_code == 200:
                    return
                time.sleep(0.05)

        t = threading.Thread(target=approve_when_asked)
        t.start()
        events = sse(client.get(f"/runs/{run['id']}/events").text)
        t.join()
    kinds = [k for k, _ in events]
    assert "approval.requested" in kinds and "tool.started" in kinds and "tool.finished" in kinds
    assert ("message.delta", {"text": "записав"}) in events
    assert events[-1] == ("run.status", {"status": "completed"})
    assert (cfg.workspace / "w.txt").read_text(encoding="utf-8") == "так"


def test_models_offer_only_qwen_when_connected(cfg, tmp_path, monkeypatch):
    from skynet_core import desktop_api

    monkeypatch.setenv("SKYNET_ENV_FILE", str(tmp_path / ".env"))
    monkeypatch.setenv(desktop_api.LOCAL_ENV, "qwen,ollama")
    monkeypatch.setattr(desktop_api, "qwen_entry", lambda: {"id": "qwen"})
    monkeypatch.setattr(desktop_api, "qwen_model", lambda: {"id": "local/qwen4-35b", "provider": "qwen", "name": "Qwen"})
    with TestClient(create_app(cfg, llm=ScriptedLLM([]), token="t")) as client:
        h = {"Authorization": "Bearer t"}
        assert [m["id"] for m in client.get("/models", headers=h).json()] == ["local/qwen4-35b", "sky/1.0"]
        monkeypatch.setenv("SKYNET_UI_QWEN_ONLY", "0")
        assert len(client.get("/models", headers=h).json()) > 1


def test_plain_commands_work_without_any_model(cfg, monkeypatch):
    from skynet.tools import base

    async def fake(t, args, ctx):
        return f"зроблено {t.name}"

    monkeypatch.setattr(base, "run", fake)
    monkeypatch.setenv("SKYNET_ENGINE", "full")
    with TestClient(create_app(cfg, llm=ScriptedLLM([]), token="")) as client:
        say = lambda text: client.post("/runs", json={"model": "none", "messages": [{"role": "user", "content": text}]})  # noqa: E731
        r = say("ну згорни мені всі вікна")
        assert r.status_code == 202
        got = sse(client.get(f"/runs/{r.json()['id']}/events").text)
        assert ("run.status", {"status": "completed"}) in got and any(k == "message.completed" and "window" in d["text"] for k, d in got)
        r = say("напиши вірш про сніг")
        assert r.status_code == 400 and "жодної моделі" in r.json()["detail"]["message"]
