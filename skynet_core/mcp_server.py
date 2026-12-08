"""Serves Skynet's built-in tools as an MCP server over stdio.

Any MCP client (Claude Desktop, Cursor, another Skynet) can then use them:
    python -m skynet_core.mcp_server
"""

from __future__ import annotations

from mcp.server.mcpserver import MCPServer
from mcp.types import ToolAnnotations

from .config import Config
from .tools.builtin import BuiltinTools


def build_server(cfg: Config | None = None) -> MCPServer:
    cfg = cfg or Config.load()
    server = MCPServer(name="skynet-builtin", instructions="Файли і термінал на ПК користувача Скайнета.")
    builtin = BuiltinTools(cfg.workspace, cfg.command_timeout)
    for tool in builtin.tools():
        server.add_tool(
            tool.fn,
            name=tool.name,
            description=tool.description,
            annotations=ToolAnnotations(read_only_hint=tool.risk == "read"),
        )
    return server


def main() -> None:
    build_server().run("stdio")


if __name__ == "__main__":
    main()
