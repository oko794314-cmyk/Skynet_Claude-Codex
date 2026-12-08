"""Settings → Доступ: the folder switches really change where the agent may search and open files."""

from __future__ import annotations

from conftest import ScriptedLLM
from fastapi.testclient import TestClient

from skynet_core.server import create_app


def test_folder_access_is_real(cfg, tmp_path, monkeypatch):
    env = tmp_path / "test.env"
    monkeypatch.setenv("SKYNET_ENV_FILE", str(env))
    cfg.data_dir = tmp_path / "data"
    cfg.data_dir.mkdir()
    docs = tmp_path / "docs"
    docs.mkdir()
    with TestClient(create_app(cfg, llm=ScriptedLLM([]), token="", ui_dir=None)) as c:
        st = c.get("/agent/folders").json()
        assert st["available"] and any(f["path"] == str(cfg.workspace.resolve()) for f in st["folders"])
        st = c.put("/agent/folders", json={"paths": [str(docs)]}).json()
        assert [f["path"] for f in st["folders"] if f["on"]] == [str(docs.resolve())]
        agent = c.app.state.agent
        assert agent.files.roots == [docs.resolve()]
        assert "SKYNET_SEARCH_ROOTS" in env.read_text(encoding="utf-8")
        assert c.put("/agent/folders", json={"paths": []}).status_code == 400
        assert c.put("/agent/folders", json={"paths": [str(tmp_path / "nope")]}).status_code == 400


def test_memory_facts_can_be_seen_and_forgotten(cfg, tmp_path):
    cfg.data_dir = tmp_path / "data"
    cfg.data_dir.mkdir()
    with TestClient(create_app(cfg, llm=ScriptedLLM([]), token="", ui_dir=None)) as c:
        mem = c.app.state.agent.memory
        fid = mem.add_fact("Улюблений кіносайт: MEGOGO")
        facts = c.get("/agent/memory").json()
        assert facts == [{"id": fid, "text": "Улюблений кіносайт: MEGOGO"}]
        assert c.delete(f"/agent/memory/{fid}").json() == {"ok": True}
        assert c.get("/agent/memory").json() == []
        assert c.delete(f"/agent/memory/{fid}").status_code == 404
