"""Settings, read from environment variables and an optional core/.env file."""

from __future__ import annotations

import os
from dataclasses import dataclass, field
from pathlib import Path

from dotenv import load_dotenv
from .datadir import data_dir

CORE_DIR = Path(__file__).resolve().parent.parent

AUTONOMY_LEVELS = ("readonly", "ask", "auto")


def _int(name: str, default: int) -> int:
    try:
        return int(os.environ.get(name, default))
    except ValueError:
        return default


@dataclass
class Config:
    # Main model in LiteLLM format, e.g. "gemini/gemini-3.5-flash" or "ollama_chat/qwen3:4b".
    model: str = "gemini/gemini-3.5-flash"
    # Tried in order when the main model fails (no key, rate limit, offline).
    fallback_models: list[str] = field(default_factory=list)
    # Folder where relative paths resolve and commands run by default.
    workspace: Path = Path.home() / "SkynetWorkspace"
    # readonly: only reading tools. ask: confirm every change/command. auto: confirm only dangerous ones.
    autonomy: str = "ask"
    max_steps: int = 20        # tool calls per attempt
    max_task_seconds: int = 600  # wall-clock limit for one task (the agent stops and reports)
    max_retries: int = 2       # extra attempts after a failed check
    # Fast mode: a simple task goes straight to the acting model (no separate planner call), and the checker runs only
    # when something on the PC was changed. Two model calls fewer per task: faster, and free tiers hit limits less.
    fast: bool = False
    command_timeout: int = 120  # seconds for one terminal command
    mcp_config: Path = CORE_DIR / "mcp_servers.json"
    # Memory, reminders and other state live here. None turns memory off (used in tests).
    data_dir: Path | None = field(default_factory=data_dir)
    # Screen, mouse and keyboard tools (Windows). Off in tests.
    desktop: bool = False
    # Model that can see images; "" means the main model.
    vision_model: str = ""
    # Main agent hands big steps to subagents (researcher, files, desktop, browser, secretary).
    orchestrator: bool = False
    # Markdown notes folder (can be an Obsidian vault). None turns notes off (used in tests).
    notes_dir: Path | None = None
    # Internet search and page reading.
    web: bool = False
    # Browser for bookings, tickets and forms (Playwright). channel: msedge/chrome/"" (bundled Chromium).
    browser: bool = False
    browser_channel: str | None = None
    browser_headless: bool = False
    # Folders where find_files / open_file may work (empty list: Documents, Desktop, Downloads and the workspace).
    search_roots: list[Path] = field(default_factory=list)
    # Extra folders or .exe files that open_app may start besides the Start Menu and registered apps.
    app_paths: list[Path] = field(default_factory=list)
    # Global Stop hotkey (Windows) and the "agent is controlling the PC" bar.
    stop_hotkey: str = "ctrl+alt+s"
    indicator: bool = False
    # "Agent zone": hotkey for the selection overlay, and a switch that forbids sending fragments to cloud models.
    zone_hotkey: str = "ctrl+alt+z"
    local_only: bool = False
    language_hint: str = "Відповідай мовою користувача (за замовчуванням українською)."
    # Extra lines for every system prompt (enabled plugins list their skills here; see plugins.py).
    extra_prompt: str = ""

    @classmethod
    def load(cls, env_file: Path | None = None) -> "Config":
        load_dotenv(env_file or CORE_DIR / ".env", override=False)
        cfg = cls()
        cfg.model = os.environ.get("SKYNET_MODEL", cfg.model)
        fb = os.environ.get("SKYNET_FALLBACK_MODELS", "")
        cfg.fallback_models = [m.strip() for m in fb.split(",") if m.strip()]
        if ws := os.environ.get("SKYNET_WORKSPACE"):
            cfg.workspace = Path(ws).expanduser()
        autonomy = os.environ.get("SKYNET_AUTONOMY", cfg.autonomy).strip().lower()
        cfg.autonomy = autonomy if autonomy in AUTONOMY_LEVELS else "ask"
        cfg.max_steps = _int("SKYNET_MAX_STEPS", cfg.max_steps)
        cfg.max_task_seconds = _int("SKYNET_MAX_TASK_SECONDS", cfg.max_task_seconds)
        cfg.max_retries = _int("SKYNET_MAX_RETRIES", cfg.max_retries)
        cfg.fast = os.environ.get("SKYNET_FAST", "1") != "0"
        cfg.command_timeout = _int("SKYNET_COMMAND_TIMEOUT", cfg.command_timeout)
        if mc := os.environ.get("SKYNET_MCP_CONFIG"):
            cfg.mcp_config = Path(mc).expanduser()
        cfg.desktop = os.environ.get("SKYNET_DESKTOP", "1") != "0"
        cfg.vision_model = os.environ.get("SKYNET_VISION_MODEL", "")
        if dd := os.environ.get("SKYNET_DATA_DIR"):
            cfg.data_dir = Path(dd).expanduser()
        else:
            cfg.data_dir = data_dir(move=True)  # ~/.skynet becomes ~/Skynet, once
        cfg.orchestrator = os.environ.get("SKYNET_ORCHESTRATOR", "1") != "0"
        cfg.notes_dir = Path(os.environ.get("SKYNET_NOTES_DIR") or Path.home() / "SkynetNotes").expanduser()
        cfg.web = os.environ.get("SKYNET_WEB", "1") != "0"
        cfg.browser = os.environ.get("SKYNET_BROWSER", "1") != "0"
        if "SKYNET_BROWSER_CHANNEL" in os.environ:
            cfg.browser_channel = os.environ["SKYNET_BROWSER_CHANNEL"].strip()
        cfg.browser_headless = os.environ.get("SKYNET_BROWSER_HEADLESS", "0") == "1"
        from .apps import parse_paths
        from .files import parse_roots

        cfg.search_roots = parse_roots(os.environ.get("SKYNET_SEARCH_ROOTS", ""))
        cfg.app_paths = parse_paths(os.environ.get("SKYNET_APP_PATHS", ""))
        cfg.stop_hotkey = os.environ.get("SKYNET_STOP_HOTKEY", cfg.stop_hotkey).strip()
        cfg.indicator = os.environ.get("SKYNET_INDICATOR", "0") == "1"
        cfg.zone_hotkey = os.environ.get("SKYNET_ZONE_HOTKEY", cfg.zone_hotkey).strip()
        cfg.local_only = os.environ.get("SKYNET_LOCAL_ONLY", "0") == "1"
        cfg.workspace.mkdir(parents=True, exist_ok=True)
        return cfg
