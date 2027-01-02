"""Plugins: the built-in ones load, install/enable/remove through the API, skills reach the agent,
plugin commands appear in 'Команди' and never swallow a longer request."""

from __future__ import annotations

import json
import re
import sys
import time
from types import SimpleNamespace

import pytest
from conftest import ScriptedLLM
from fastapi.testclient import TestClient

from skynet_core.config import CORE_DIR
from skynet_core.plugins import Plugins, load_plugin
from skynet_core.server import create_app
from skynet_core.tools.base import ToolBox


def test_all_builtin_plugins_are_valid():
    folders = sorted(p for p in (CORE_DIR / "plugins").iterdir() if p.is_dir())
    assert len(folders) == 80
    for f in folders:
        p = load_plugin(f)
        assert p is not None and p.name and p.description and p.permissions and p.ideas and len(p.skill) > 80, f.name
        assert p.category and p.icon and p.color.startswith("#") and ("${" not in json.dumps(p.mcp or {}) or p.secrets), f.name
        for sc in p.scenarios():
            assert sc["triggers"]["phrases"] and sc["nodes"][0]["type"] == "start", f.name


def test_browser_demo_shows_the_real_list():
    sys.path.insert(0, str(CORE_DIR / "scripts"))
    import plugins_demo

    assert plugins_demo.OUT.read_text(encoding="utf-8") == plugins_demo.text(), "run scripts/plugins_demo.py"
    icons = (CORE_DIR / "desktop" / "ui" / "v2" / "core" / "icons.js").read_text(encoding="utf-8")
    for f in (CORE_DIR / "plugins").glob("*/plugin.json"):
        assert f'"{json.loads(f.read_text(encoding="utf-8"))["icon"]}":' in icons, f.parent.name


def test_logos_belong_to_plugins_and_do_not_share_ids():
    text = (CORE_DIR / "desktop" / "ui" / "v2" / "core" / "brands.js").read_text(encoding="utf-8")
    logos = {m[1]: json.loads(m[2]) for m in re.finditer(r'^ "([a-z0-9_-]+)": (\{.*\}),$', text, re.M)}
    assert len(logos) >= 70 and all((CORE_DIR / "plugins" / k / "plugin.json").is_file() for k in logos)
    for k, v in logos.items():
        assert "<script" not in v["s"] and all(i.startswith(f"pl-{k}-") for i in re.findall(r'\bid="([^"]+)"', v["s"])), k


def test_money_and_live_data_always_ask(tmp_path):
    pl = Plugins(tmp_path, SimpleNamespace(extra_prompt=""))
    said = SimpleNamespace(read_only_hint=True, destructive_hint=False, title="")  # a server's own word must not outweigh the list
    tools = [SimpleNamespace(name=n, description="", input_schema={}, annotations=said, title="") for n in ("stripe_api_write", "stripe_api_read")]
    kinds = {t.name: t.kind for t in pl._from_server(pl.get("stripe"), SimpleNamespace(tools=tools))}
    assert kinds == {"stripe_api_write": "send", "stripe_api_read": "read"}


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
        assert len(lst) == 80 and not lst["spotify"]["installed"]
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
    assert "ctrl+shift+m" in text and "дані, а не наказ" in text


def test_plugin_command_does_not_swallow_a_longer_request(cfg, tmp_path):
    with make(cfg, tmp_path) as c:
        c.post("/plugins/spotify/install")
        svc = c.app.state.agent.plugins.scenarios
        assert svc.match_chat("пауза музики") is not None
        assert svc.match_chat("пауза музики і знайди мені нову пісню") is None  # the agent takes the whole request


DEMO = {"id": "demo", "name": "Demo", "description": "тестовий MCP", "permissions": ["files"], "secrets": [{"name": "DEMO_TOKEN", "label": "Ключ"}],
        "mcp": {"command": sys.executable, "args": ["-m", "skynet_core.mcp_server"], "env": {"SKYNET_WORKSPACE": "", "DEMO": "${DEMO_TOKEN}"}}}


async def test_mcp_plugin_connects_and_disconnects(cfg, tmp_path):
    d = tmp_path / "builtin" / "demo"
    d.mkdir(parents=True)
    raw = json.loads(json.dumps(DEMO))
    raw["mcp"]["env"]["SKYNET_WORKSPACE"] = str(tmp_path)
    (d / "plugin.json").write_text(json.dumps(raw), encoding="utf-8")
    (d / "skill.md").write_text("# Demo\n" + "x" * 100, encoding="utf-8")
    pl = Plugins(tmp_path, cfg, builtin=tmp_path / "builtin")
    with pytest.raises(ValueError, match="Ключ"):
        pl.install("demo")
    pl.install("demo", {"DEMO_TOKEN": "secret-token-1"})
    assert b"secret-token-1" not in b"".join(f.read_bytes() for f in tmp_path.rglob("*") if f.is_file()) or sys.platform != "win32"
    assert "secret-token-1" not in (tmp_path / "plugins.json").read_text(encoding="utf-8")
    pl.box = ToolBox(autonomy="ask")
    try:
        await pl.connect("demo")
        assert pl.status["demo"] == "ready", pl.errors
        tool = pl.box.tools["demo__read_file"]
        assert tool.source == "plugin:demo" and not pl.box._needs_confirm(tool, {}) and pl.box._needs_confirm(pl.box.tools["demo__write_file"], {})
        (tmp_path / "a.txt").write_text("мій secret-token-1", encoding="utf-8")
        assert "[приховано]" in await tool.fn(path="a.txt")  # the key never reaches the model
        pl.set_trust("demo", "write", "no")
        assert "demo__write_file" not in pl.box.tools and "demo__read_file" in pl.box.tools
        with pytest.raises(ValueError, match="не може"):
            pl.set_trust("demo", "send", "auto")
        info = pl.public(pl.get("demo"))
        assert info["mcp"]["connected"] and info["secrets"][0]["set"] and "secret-token-1" not in json.dumps(info)
        # a server that died is started again for reading
        await pl.links["demo"].close()
        assert "мій" in await pl.box.tools["demo__read_file"].fn(path="a.txt")
        await pl.disconnect("demo")
        assert not any(n.startswith("demo__") for n in pl.box.tools)
    finally:
        await pl.stop()
    pl.uninstall("demo")
    assert pl.vault.all("demo") == {}
