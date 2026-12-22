"""Connects external MCP servers (same mcp_servers.json format as Claude Desktop) and wraps their tools."""

from __future__ import annotations

import json
import logging
import os
import re
from contextlib import AsyncExitStack
from pathlib import Path
from typing import Any

from mcp import ClientSession, StdioServerParameters
from mcp.client.stdio import stdio_client

from .base import Tool

log = logging.getLogger(__name__)


def _result_text(result: Any) -> str:
    parts: list[str] = []
    for block in getattr(result, "content", None) or []:
        text = getattr(block, "text", None)
        parts.append(text if text is not None else f"[{getattr(block, 'type', 'дані')}]")
    out = "\n".join(parts) or json.dumps(getattr(result, "structured_content", None) or {}, ensure_ascii=False)
    return ("ПОМИЛКА: " + out) if getattr(result, "is_error", False) else out


def _safe(name: str) -> str:
    return re.sub(r"[^a-zA-Z0-9_-]", "_", name)[:60]


class MCPConnections:
    """Keeps MCP server processes alive for the session. Use as `async with`."""

    def __init__(self) -> None:
        self._stack = AsyncExitStack()
        self.sessions: dict[str, ClientSession] = {}
        self.errors: dict[str, str] = {}
        self._trust: dict[str, bool] = {}

    async def __aenter__(self) -> "MCPConnections":
        await self._stack.__aenter__()
        return self

    async def __aexit__(self, *exc: Any) -> None:
        await self._stack.__aexit__(*exc)

    async def connect(self, name: str, command: str, args: list[str] | None = None,
                      env: dict[str, str] | None = None, cwd: str | None = None) -> ClientSession:
        params = StdioServerParameters(command=command, args=args or [], env={**os.environ, **(env or {})}, cwd=cwd)
        local = AsyncExitStack()  # so a server that fails mid-start is cleaned up on its own
        try:
            read, write = await local.enter_async_context(stdio_client(params))
            session = await local.enter_async_context(ClientSession(read, write))
            await session.initialize()
        except BaseException:
            await local.aclose()
            raise
        self._stack.push_async_callback(local.aclose)
        self.sessions[name] = session
        return session

    async def load_config(self, path: Path) -> None:
        if not path.is_file():
            return
        data = json.loads(path.read_text(encoding="utf-8"))
        for name, spec in (data.get("mcpServers") or {}).items():
            self._trust[name] = bool(spec.get("trusted"))
            if spec.get("disabled"):
                continue
            try:
                await self.connect(name, spec["command"], spec.get("args"), spec.get("env"), spec.get("cwd"))
            except Exception as e:  # noqa: BLE001 - one broken server must not stop the agent
                log.warning("MCP server %s failed to start: %s", name, e)
                self.errors[name] = str(e)

    async def tools(self) -> list[Tool]:
        trust = self._trust
        out: list[Tool] = []
        for server, session in self.sessions.items():
            listed = await session.list_tools()
            for t in listed.tools:
                out.append(self._wrap(server, session, t, trusted=trust.get(server, False)))
        return out

    @staticmethod
    def _wrap(server: str, session: ClientSession, t: Any, trusted: bool) -> Tool:
        remote_name = t.name

        async def call(**kwargs: Any) -> str:
            return _result_text(await session.call_tool(remote_name, kwargs))

        ro = bool(getattr(getattr(t, "annotations", None), "read_only_hint", False))
        return Tool(
            name=f"{_safe(server)}__{_safe(remote_name)}",
            description=(t.description or remote_name)[:1000],
            parameters=t.input_schema or {"type": "object", "properties": {}},
            fn=call,
            risk="read" if (trusted or ro) else "exec",
            source=server,
        )
