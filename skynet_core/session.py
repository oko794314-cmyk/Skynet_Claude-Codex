"""Builds a ready agent: config + model + built-in tools + MCP servers. Shared by the CLI and the HTTP server."""

from __future__ import annotations

from contextlib import asynccontextmanager
from typing import AsyncIterator

from .agent import Agent, EventFn
from .config import Config
from .llm import ChatModel, LiteLLMModel
from .memory import Store, memory_tools
from .reminders import Notifier, Reminders, Scheduler, reminder_tools
from .tools.base import UNATTENDED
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
        for tool in reminder_tools(Reminders(store)):
            toolbox.add(tool)
    async with MCPConnections() as mcp:
        await mcp.load_config(cfg.mcp_config)
        for tool in await mcp.tools():
            toolbox.add(tool)
        model = llm or LiteLLMModel(cfg.model, cfg.fallback_models)
        if cfg.desktop:
            from .desktop import desktop_tools

            vision = LiteLLMModel(cfg.vision_model, cfg.fallback_models) if cfg.vision_model and llm is None else model
            for tool in desktop_tools(cfg.workspace / "screens", vision):
                toolbox.add(tool)
        try:
            yield Agent(model, toolbox, cfg, on_event=on_event, memory=store, channel=channel), mcp
        finally:
            if own_store and store is not None:
                store.close()


def make_scheduler(agent: Agent, notifiers: list[Notifier], interval: float = 15) -> Scheduler | None:
    """Scheduler that fires reminders through `notifiers` and runs scheduled tasks on `agent`."""
    if agent.memory is None:
        return None

    async def run_task(text: str) -> str:
        token = UNATTENDED.set(True)
        try:
            return (await agent.run(text)).answer
        finally:
            UNATTENDED.reset(token)

    return Scheduler(Reminders(agent.memory), notifiers, run_task, interval)
