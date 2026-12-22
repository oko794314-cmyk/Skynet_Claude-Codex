"""End-to-end: Skynet connects to its own built-in MCP server over stdio, and the HTTP API works."""

from __future__ import annotations

import json
import sys

from conftest import ScriptedLLM, call
from fastapi.testclient import TestClient

from skynet_core.server import create_app
from skynet_core.session import open_agent


async def test_agent_uses_tools_from_mcp_server(cfg, tmp_path):
    cfg.mcp_config.write_text(json.dumps({"mcpServers": {
        "self": {"command": sys.executable, "args": ["-m", "skynet_core.mcp_server"],
                 "env": {"SKYNET_WORKSPACE": str(tmp_path)}},
        "broken": {"command": "definitely-not-a-real-binary-xyz"},
        "off": {"command": "nothing", "disabled": True},
    }}), encoding="utf-8")
    llm = ScriptedLLM([
        json.dumps({"needs_tools": True, "steps": ["записати через MCP"]}),
        call("self__write_file", path="mcp.txt", content="через MCP"),
        call("self__read_file", path="mcp.txt"),
        "готово",
        json.dumps({"done": True}),
    ])
    async with open_agent(cfg, llm=llm) as (agent, mcp):
        assert "self" in mcp.sessions and "broken" in mcp.errors and "off" not in mcp.errors
        names = set(agent.tools.tools)
        assert {"self__read_file", "self__write_file", "self__run_command", "read_file"} <= names
        assert agent.tools.tools["self__read_file"].risk == "read"
        assert agent.tools.tools["self__write_file"].risk == "exec"
        r = await agent.run("запиши файл через mcp")
    assert (tmp_path / "mcp.txt").read_text(encoding="utf-8") == "через MCP"
    assert "через MCP" in r.actions[1]["result"]


def test_http_api(cfg):
    cfg.autonomy = "ask"
    llm = ScriptedLLM([
        json.dumps({"needs_tools": False, "answer": "Привіт"}),
        json.dumps({"needs_tools": True, "steps": ["запис"]}),
        call("write_file", path="h.txt", content="1"),
        "не дозволили",
        json.dumps({"done": True}),
    ])
    with TestClient(create_app(cfg, llm=llm)) as client:
        assert client.get("/health").json()["ok"] is True
        assert client.post("/chat", json={"message": "розкажи анекдот"}).json()["answer"] == "Привіт"
        body = client.post("/chat", json={"message": "створи h.txt"}).json()
        assert body["denied"] and "h.txt" in body["denied"][0]
        assert not (cfg.workspace / "h.txt").exists()
        assert client.post("/reset").json() == {"ok": True}
