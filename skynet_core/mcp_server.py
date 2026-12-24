"""Serves Skynet's built-in tools as an MCP server over stdio.

Any MCP client (Claude Desktop, Cursor, another Skynet) can then use them:
    python -m skynet_core.mcp_server
"""

from __future__ import annotations

import functools
import inspect

from mcp.server.mcpserver import MCPServer
from mcp.types import ToolAnnotations

from .access import ACCESS
from .config import Config
from .tools.builtin import BuiltinTools
from .undo import UNDO


def _guarded(name, fn):
    """The same folder policy as inside Skynet: this server calls the functions without a ToolBox."""
    @functools.wraps(fn)
    async def call(*args, **kwargs):
        named = dict(zip(inspect.signature(fn).parameters, args)) | kwargs
        if why := ACCESS.check_call(name, named):
            return f"ВІДМОВА: {why}."
        return await fn(*args, **kwargs)

    return call


def build_server(cfg: Config | None = None) -> MCPServer:
    cfg = cfg or Config.load()
    server = MCPServer(name="skynet-builtin", instructions="Файли і термінал на ПК користувача Скайнета.")
    ACCESS.configure(cfg.data_dir, cfg.workspace, cfg.notes_dir)
    UNDO.configure(cfg.data_dir)
    builtin = BuiltinTools(cfg.workspace, cfg.command_timeout)
    for tool in builtin.tools():
        server.add_tool(
            _guarded(tool.name, tool.fn),
            name=tool.name,
            description=tool.description,
            annotations=ToolAnnotations(read_only_hint=tool.risk == "read"),
        )
    return server


def main() -> None:
    build_server().run("stdio")


if __name__ == "__main__":
    main()
