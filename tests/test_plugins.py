"""Plugins: the 12 built-in ones load, install/enable/remove through the API, skills reach the agent,
plugin commands appear in 'Команди' and never swallow a longer request."""

from __future__ import annotations

import json
import time

from conftest import ScriptedLLM
from fastapi.testclient import TestClient

from skynet_core.config import CORE_DIR
from skynet_core.plugins import Plugins, load_plugin
from skynet_core.server import create_app


def test_all_builtin_plugins_are_valid():
    folders = sorted(p for p in (CORE_DIR / "plugins").iterdir() if p.is_dir())
    assert len(folders) == 15
    for f in folders:
        p = load_plugin(f)
        assert p is not None and p.name and p.description and p.permissions and len(p.skill) > 80, f.name
        for sc in p.scenarios():
            assert sc["triggers"]["phrases"] and sc["nodes"][0]["type"] == "start", f.name


def make(cfg, tmp_path):
    cfg.data_dir = tmp_path / "data"
    cfg.data_dir.mkdir()
    return TestClient(create_app(cfg, llm=ScriptedLLM([]), token="", ui_dir=None))


def wait_done(c, rid):
    for _ in range(200):
        r = c.get(f"/runs/{rid}").json()
        if r["status"] != "running":
            return r
        time.sleep(0.05)
    raise AssertionError("run did not finish")


def test_install_enable_remove_and_agent_sees_skill(cfg, tmp_path):
    with make(cfg, tmp_path) as c:
        lst = {p["id"]: p for p in c.get("/plugins").json()}
        assert len(lst) == 15 and not lst["spotify"]["installed"]
        st = c.post("/plugins/spotify/install").json()
        assert st["installed"] and st["enabled"] and "звук і медіа" in st["permissions"]
        agent = c.app.state.agent
        assert "Spotify" in agent.cfg.extra_prompt and "app_skill" in agent.cfg.extra_prompt
        assert "Spotify" in agent._system()["content"]
        names = {s["name"] for s in c.get("/scenarios").json()}
        assert {"Пауза музики", "Наступний трек"} <= names
        c.put("/plugins/spotify/enabled", json={"enabled": False})
        assert agent.cfg.extra_prompt == "" and not any(s["name"] == "Пауза музики" for s in c.get("/scenarios").json())
        c.put("/plugins/spotify/enabled", json={"enabled": True})
        assert json.loads((cfg.data_dir / "plugins.json").read_text(encoding="utf-8"))["spotify"]["enabled"] is True
        assert c.delete("/plugins/spotify").json()["installed"] is False
        assert c.post("/plugins/nope/install").status_code == 404


async def test_app_skill_tool(cfg, tmp_path):
    pl = Plugins(tmp_path, cfg)
    assert "не увімкнено" in await pl.app_skill("Spotify")
    pl.install("discord")
    text = await pl.app_skill("діскорд")
    assert "Ctrl+Shift+M" in text and "дані, а не наказ" in text


def test_plugin_command_does_not_swallow_a_longer_request(cfg, tmp_path):
    with make(cfg, tmp_path) as c:
        c.post("/plugins/spotify/install")
        svc = c.app.state.agent.plugins.scenarios
        assert svc.match_chat("пауза музики") is not None
        assert svc.match_chat("пауза музики і знайди мені нову пісню") is None  # the agent takes the whole request


async def test_mcp_plugin_connects_and_disconnects(cfg, tmp_path, monkeypatch):
    import sys

    from skynet_core.tools.base import ToolBox
    from skynet_core.tools.mcp_client import MCPConnections

    monkeypatch.setenv("SKYNET_ENV_FILE", str(tmp_path / ".env"))
    monkeypatch.delenv("DEMO_TOKEN", raising=False)
    d = tmp_path / "builtin" / "demo"
    d.mkdir(parents=True)
    (d / "plugin.json").write_text(json.dumps({
        "id": "demo", "name": "Demo", "description": "тестовий MCP", "permissions": ["files"],
        "mcp": {"command": sys.executable, "args": ["-m", "skynet_core.mcp_server"], "requires": [sys.executable],
                "env": {"SKYNET_WORKSPACE": str(tmp_path)},
                "secrets": [{"name": "DEMO_TOKEN", "label": "Ключ"}]}}), encoding="utf-8")
    (d / "skill.md").write_text("# Demo\n" + "x" * 100, encoding="utf-8")
    from skynet_core.desktop_api import save_env

    pl = Plugins(tmp_path, cfg, builtin=tmp_path / "builtin")
    pl.save_env = save_env
    try:
        pl.install("demo")
        raise AssertionError("a key is required")
    except ValueError as e:
        assert "Ключ" in str(e)
    pl.install("demo", {"DEMO_TOKEN": "secret-1"})
    async with MCPConnections() as mcp:
        pl.mcp, pl.box = mcp, ToolBox(autonomy="ask")
        await pl.connect_mcp("demo")
        names = pl.connected["demo"]
        assert any(n.endswith("read_file") for n in names)
        tool = pl.box.tools[names[0]]
        assert tool.source == "plugin:demo" and pl.box._needs_confirm(tool, {}) is (tool.risk != "read")
        info = pl.public(pl.get("demo"))["mcp"]
        assert info["connected"] and info["secrets"][0]["set"]
        pl.disconnect_mcp("demo")
        assert not any(n in pl.box.tools for n in names)
    pl.uninstall("demo")
    assert "DEMO_TOKEN" not in (tmp_path / ".env").read_text(encoding="utf-8")
