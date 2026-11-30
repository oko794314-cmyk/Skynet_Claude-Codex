"""Builds a ready agent: config + model + built-in tools + MCP servers. Shared by the CLI and the HTTP server."""

from __future__ import annotations

from contextlib import asynccontextmanager
from typing import AsyncIterator

from .agent import Agent, EventFn
from .config import Config
from .llm import ChatModel, LiteLLMModel
from .memory import Store, memory_tools
from .tools.base import ConfirmFn, ToolBox
from .tools.builtin import BuiltinTools
from .tools.mcp_client import MCPConnections


@asynccontextmanager
async def open_agent(cfg: Config, confirm: ConfirmFn | None = None, on_event: EventFn | None = None,
                     llm: ChatModel | None = None, store: Store | None = None,
                     channel: str = "main") -> AsyncIterator[tuple[Agent, MCPConnections]]:
    toolbox = ToolBox(autonomy=cfg.autonomy, confirm=confirm)
    for tool in BuiltinTools(cfg.workspace, cfg.command_timeout).tools():
        toolbox.add(tool)
    own_store = store is None and cfg.data_dir is not None
    if own_store:
        store = Store(cfg.data_dir / "skynet.db")  # type: ignore[operator]
    if store is not None:
        for tool in memory_tools(store):
            toolbox.add(tool)
    async with MCPConnections() as mcp:
        await mcp.load_config(cfg.mcp_config)
        for tool in await mcp.tools():
            toolbox.add(tool)
        model = llm or LiteLLMModel(cfg.model, cfg.fallback_models)
        try:
            yield Agent(model, toolbox, cfg, on_event=on_event, memory=store, channel=channel), mcp
        finally:
            if own_store and store is not None:
                store.close()
