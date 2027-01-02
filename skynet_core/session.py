"""Builds a ready agent: config + model + built-in tools + MCP servers. Shared by the CLI and the HTTP server."""

from __future__ import annotations

from pathlib import Path

import asyncio
import logging
from contextlib import asynccontextmanager
from typing import AsyncIterator

from .access import ACCESS
from .agent import Agent, EventFn
from .config import Config
from .llm import ChatModel, LiteLLMModel
from .memory import Store, memory_tools
from .reminders import Notifier, Reminders, Scheduler, reminder_tools
from .tools.base import UNATTENDED
from .tools.base import ConfirmFn, ToolBox
from .tools.builtin import BuiltinTools
from .tools.mcp_client import MCPConnections
from .undo import UNDO


log = logging.getLogger(__name__)


@asynccontextmanager
async def open_agent(cfg: Config, confirm: ConfirmFn | None = None, on_event: EventFn | None = None,
                     llm: ChatModel | None = None, store: Store | None = None,
                     channel: str = "main") -> AsyncIterator[tuple[Agent, MCPConnections]]:
    ACCESS.configure(cfg.data_dir, cfg.workspace, cfg.notes_dir)
    UNDO.configure(cfg.data_dir)
    toolbox = ToolBox(autonomy=cfg.autonomy, confirm=confirm)
    for tool in BuiltinTools(cfg.workspace, cfg.command_timeout).tools():
        toolbox.add(tool)
    own_store = store is None and cfg.data_dir is not None
    if own_store:
        store = Store(cfg.data_dir / "skynet.db")  # type: ignore[operator]
    plans = None
    if store is not None:
        for tool in memory_tools(store):
            toolbox.add(tool)
        from .sites import Sites, site_tools

        sites = Sites(store)
        for tool in site_tools(sites):
            toolbox.add(tool)
        reminders = Reminders(store)
        for tool in reminder_tools(reminders):
            toolbox.add(tool)
        from .plans import Plans, plan_tools

        plans = Plans(store, reminders, cfg.data_dir or cfg.workspace)
        for tool in plan_tools(plans):
            toolbox.add(tool)
    async with MCPConnections() as mcp:
        await mcp.load_config(cfg.mcp_config)
        for tool in await mcp.tools():
            toolbox.add(tool)
        model = llm or LiteLLMModel(cfg.model, cfg.fallback_models)
        from .files import Files, default_roots

        files = Files(cfg.search_roots or default_roots())
        office = None
        for tool in files.tools():
            toolbox.add(tool)
        try:
            from .office import Office

            office = Office(cfg.search_roots or default_roots(), cfg.workspace)
            for tool in office.tools():
                toolbox.add(tool)
        except ImportError:  # python-docx / openpyxl / python-pptx not installed
            pass
        from .video import Video

        vision_for_video = LiteLLMModel(cfg.vision_model, cfg.fallback_models) if cfg.vision_model and llm is None else model
        video = Video(files, cfg.data_dir or cfg.workspace, vision=vision_for_video)
        for tool in video.tools():
            toolbox.add(tool)
        apps = None
        if cfg.desktop:
            from .apps import Apps, RealSystem
            from .desktop import Desktop, make_backend

            vision = LiteLLMModel(cfg.vision_model, cfg.fallback_models) if cfg.vision_model and llm is None else model
            backend = make_backend()
            if backend is not None:
                desktop = Desktop(backend, cfg.workspace / "screens", vision)
                for tool in desktop.tools():
                    toolbox.add(tool)

                def after_open(title: str) -> None:
                    desktop.set_target(title)

                apps = Apps(RealSystem(lambda: [w["title"] for w in backend.windows()], backend.focus), cfg.app_paths,
                            on_window=after_open)
                for tool in apps.tools():
                    toolbox.add(tool)
        if llm is None and (cfg.desktop or cfg.browser):
            start_stop_controls(cfg)
        from .plugins import Plugins

        plugins = Plugins(cfg.data_dir, cfg)
        for tool in plugins.tools():
            toolbox.add(tool)
        from .system_tools import system_tools

        for tool in system_tools():
            toolbox.add(tool)
        from .pc_doctor import pc_doctor_tools

        for tool in pc_doctor_tools():
            toolbox.add(tool)
        if cfg.notes_dir is not None:
            from .notes import Notes

            for tool in Notes(cfg.notes_dir).tools():
                toolbox.add(tool)
        web = None
        if cfg.web:
            from .web import Web

            web = Web()
            for tool in web.tools():
                toolbox.add(tool)
        browser = None
        if cfg.browser:
            from .browser import browser_tools

            browser, tools = browser_tools(cfg.data_dir, cfg.workspace, confirm, cfg.browser_headless, cfg.browser_channel)
            for tool in tools:
                toolbox.add(tool)
            if web is not None:
                web.browser_search = browser.search  # when plain requests are refused, search in Skynet's Chrome
                web.browser_fetch = browser.page_text
                web.browser_perplexity = browser.perplexity  # Perplexity without a key: perplexity.ai in the background
            if (plain := toolbox.tools.get("open_url")) is not None:
                # one browser for everything: a page opened "just to show" can then be clicked, scrolled, its video
                # rewound, and the sites the person logged into once stay logged in
                async def open_in_browser(url: str, _b=browser) -> str:
                    if not url.strip().lower().startswith(("http://", "https://")):
                        return "ВІДМОВА: відкриваю лише адреси http:// чи https://."
                    return await _b.browser_open(url.strip())

                plain.fn = open_in_browser
                plain.source = "browser"
                plain.controls_pc = True
                plain.description = ("Відкрити посилання (http/https) у браузері Скайнета, щоб показати користувачу. "
                                     "Далі на сторінці можна діяти browser_look, browser_click, browser_video.")
        agent = Agent(model, toolbox, cfg, on_event=on_event, memory=store, channel=channel)
        agent.apps = apps  # Start-menu catalogue, for the window's app tiles
        if apps is not None and cfg.data_dir:
            apps.custom_file = Path(cfg.data_dir) / "apps.json"
        agent.files = files  # the folders the agent may search and open; changed live from Settings → Доступ
        agent.office = office
        agent.plugins = plugins
        agent.all_tools = toolbox  # every tool, before the orchestrator wraps them
        agent.plans = plans
        from .settings import SettingsService, settings_tools

        agent.settings = SettingsService(cfg)
        for tool in settings_tools(agent.settings, lambda k, d: agent.on_event(k, d)):
            toolbox.add(tool)
        if cfg.data_dir:
            from .workshop import Workshop, workshop_tools

            agent.workshop = Workshop(cfg.data_dir / "workshop")
            for tool in [*workshop_tools(agent.workshop), *agent.workshop.active_tools()]:
                toolbox.add(tool)
        if store is not None:
            from .memory import memory_manage_tools

            for tool in memory_manage_tools(store, agent.reset, channel):
                toolbox.add(tool)
            toolbox.audit = lambda tool, args, result: store.log_action(channel, tool, args, result)
        if cfg.orchestrator:
            from .subagents import SubAgents, orchestrator_box

            # on_event is looked up on the agent each time, so clients can swap it after start
            subs = SubAgents(model, toolbox, cfg, on_event=lambda k, d: agent.on_event(k, d))
            agent.tools = orchestrator_box(toolbox, subs)
            agent.subagents = subs
        if cfg.desktop and llm is None:
            try:
                from .zone import MssGrabber, ZoneService, start_zone_overlay

                async def run_text_task(text: str) -> str:
                    return (await agent.run(text)).answer

                zone_vision = (LiteLLMModel(cfg.vision_model, cfg.fallback_models, max_tokens=220,
                                            extra={"frequency_penalty": 1.25})  # = Ollama repeat_penalty
                               if cfg.vision_model else vision_for_video)
                agent.zone = ZoneService(MssGrabber(), zone_vision, cfg.vision_model or cfg.model, cfg.local_only,
                                         agent_task=run_text_task, chat=agent.small_talk,
                                         reader=LiteLLMModel(cfg.vision_model or cfg.model, cfg.fallback_models, max_tokens=6000))
                if cfg.zone_hotkey and channel != "api":  # in the app this key is one of quick/binds.py
                    start_zone_overlay(agent.zone, asyncio.get_running_loop(), cfg.zone_hotkey)
            except ImportError as e:  # mss / pillow not installed
                log.info("agent zone off: %s", e)
        try:
            yield agent, mcp
        finally:
            if browser is not None:
                await browser.close()
            if own_store and store is not None:
                store.close()


_controls_started = False


def start_stop_controls(cfg: Config) -> None:
    """Global Stop hotkey and the "agent is controlling the PC" bar, once per process."""
    global _controls_started
    if _controls_started:
        return
    _controls_started = True
    from .control import start_stop_hotkey

    if cfg.stop_hotkey:
        start_stop_hotkey(cfg.stop_hotkey)
    if cfg.indicator:
        from .indicator import start_indicator

        start_indicator(cfg.stop_hotkey)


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

    return Scheduler(Reminders(agent.memory), notifiers, run_task, interval, plans=getattr(agent, "plans", None))
