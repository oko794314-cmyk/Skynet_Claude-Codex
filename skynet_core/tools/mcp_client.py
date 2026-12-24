"""Connects external MCP servers (same mcp_servers.json format as Claude Desktop) and wraps their tools."""

from __future__ import annotations

import json
import logging
import re
from pathlib import Path
from typing import Any

from ..plug.link import Link, reason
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
    """The servers from mcp_servers.json, alive for the session. Use as `async with`. Plugins keep their own links."""

    def __init__(self) -> None:
        self.sessions: dict[str, Link] = {}
        self.errors: dict[str, str] = {}
        self._trust: dict[str, bool] = {}

    async def __aenter__(self) -> "MCPConnections":
        return self

    async def __aexit__(self, *exc: Any) -> None:
        for link in self.sessions.values():
            await link.close()

    async def connect(self, name: str, spec: dict[str, Any]) -> None:
        """A server gets only the keys written for it in the file, never Skynet's own."""
        link = Link(name, spec)
        await link.open()
        self.sessions[name] = link

    async def load_config(self, path: Path) -> None:
        if not path.is_file():
            return
        data = json.loads(path.read_text(encoding="utf-8"))
        for name, spec in (data.get("mcpServers") or {}).items():
            self._trust[name] = bool(spec.get("trusted"))
            if spec.get("disabled"):
                continue
            try:
                await self.connect(name, spec)
            except Exception as e:  # noqa: BLE001 - one broken server must not stop the agent
                log.warning("MCP server %s failed to start: %s", name, e)
                self.errors[name] = reason(e)

    async def tools(self) -> list[Tool]:
        trust = self._trust
        out: list[Tool] = []
        for server, link in self.sessions.items():
            for t in link.tools:
                out.append(self._wrap(server, link, t, trusted=trust.get(server, False)))
        return out

    @staticmethod
    def _wrap(server: str, link: Link, t: Any, trusted: bool) -> Tool:
        remote_name = t.name

        async def call(**kwargs: Any) -> str:
            return _result_text(await link.call(remote_name, kwargs))

        ro = bool(getattr(getattr(t, "annotations", None), "read_only_hint", False))
        return Tool(
            name=f"{_safe(server)}__{_safe(remote_name)}",
            description=(t.description or remote_name)[:1000],
            parameters=t.input_schema or {"type": "object", "properties": {}},
            fn=call,
            risk="read" if (trusted or ro) else "exec",
            source=server,
        )
