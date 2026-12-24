"""Settings and data folder.

Everything lives in one folder: %APPDATA%/Skynet on Windows, ~/.skynet elsewhere
(override with SKYNET_HOME). Keys are kept only in config.json there.
"""
from __future__ import annotations

import json
import os
import threading
from pathlib import Path
from typing import Any

from . import winenv

DEFAULTS: dict[str, Any] = {
    "gemini_key": "",
    "perplexity_key": "",
    "coarena_key": "",
    "coarena_base": "https://coarena.ai/api/v1",
    # Local Qwen4-35B-A3B through llama.cpp (llama-server, OpenAI-compatible): model name "local/qwen4-35b".
    # The key is read from local_key_file when local_key is empty; the server is started on demand.
    "local_key": "",
    "local_base": "http://127.0.0.1:8080/v1",
    "local_key_file": r"C:\AI\llama-key.txt",
    "local_start": r"C:\AI\qwen-start.bat",
    "local_timeout": 300,
    # Sky 1.0 (Svat's own model, model name "sky/1.0"): a small Qwen "hands" model does the routine steps
    # (click, type, read the result) and hands over to the big Qwen "brain" (local_base) for plans, failures and
    # anything it cannot do. The hands server runs on the PC (GTX 1650): scripts/sky/sky-hands-start.bat.
    "sky_hands_base": "http://127.0.0.1:8081/v1",
    "sky_hands_key": "",
    "sky_hands_model": "qwen3.5-4b",
    "sky_hands_start": r"C:\AI\sky-hands-start.bat",
    "sky_brain_model": "qwen4-35b",
    # Speed (own-model plan, stage 1). local_think: "plan" = the local model thinks only when it plans a screen task
    # and right after a failed step; "always" = every screen step (old behaviour); "off".
    "local_think": "plan",
    # Screenshots for the local model: width in pixels, and "window" = only the active window when it is not
    # full-screen (fewer image tokens: Qwen reads ~32x32 px per token), "screen" = the whole screen.
    "local_screen_width": 1024,
    "local_screen_crop": "window",
    # Training data for a future LoRA (stage 3): full episodes of the own Qwen models only, never cloud models.
    # "bench" = only Skynet-50 runs (checked by code), "all" = normal use too, "off".
    "dataset": "bench",
    # Fast model for chat and one-step actions, stronger one for multi-step tasks.
    # A name like "coarena/claude-haiku-5-5" uses Coarena instead of Google.
    # Measured on Svat's PC (2026-12-08, «привіт» with all tools): 3.5-flash-lite minimal 0.7 s,
    # 3.1-flash-lite low 0.9 s; 3.5-flash-lite on low 11.9 s, 3.5-flash 53 s.
    "chat_model": "gemini-3.5-flash-lite",
    "chat_thinking": "minimal",
    "task_model": "gemini-3.1-flash-lite",
    "task_thinking": "low",
    "learn": True,  # quietly write down lasting facts the person says about themselves (skynet/about.py)
    "film_site": "uaserials.com",
    "max_steps": 1000,  # computer-use tasks take many small steps (look, click, look)
    "max_task_seconds": 86400,  # a long job may run a day; loops are cut by the run rules, not by the clock  # the whole run, not counting the time a permission card waits for the person
    # After a click or typing Skynet looks again by itself: "image" (screenshot with marks), "text" (UI Automation,
    # cheap), "off", or "auto": image for cloud models, text for the local one (each picture costs it ~25 s).
    "auto_look": "auto",
    "local_screen_thinking": "medium",  # local Qwen thinks on screen tasks (checking clicks); off for chat
    "coord_mode": "pixels",  # "norm1000" for models that answer coordinates on a 0..1000 grid
    # "auto": ordinary steps (clicks, typing, closing a program, moving files) run without a card; a terminal command asks
    # once per session; sending, money and deleting ask every time. "ask": every changing step asks once per session.
    "autonomy": "auto",
    "home_city": "",  # for «яка погода»; remembered from the first question that names a city
    "stop_hotkey": "ctrl+alt+s",  # works without the model, even while Skynet holds the mouse
    # Memory vault (Obsidian-style Markdown notes); empty = Documents/Skynet/Пам'ять
    "vault_dir": "",
    "history_turns": 6,  # requests kept word for word in the chat; older ones live in the vault's journal
    # Laptop care: the local model loads the CPU and GPU hard.
    "local_on_battery": "cloud",
    "cloud_fallback": "gemini-3.1-flash-lite",  # cloud: use the cloud model on battery; allow: keep local; pause: wait for the charger
    "gpu_temp_pause": 85,   # °C: stop sending work to the local model until it cools down
    "gpu_temp_resume": 76,
    "battery_low": 25,      # %: below this on battery, long tasks stop and ask
    "model_timeout": 40,
    "browser_channel": "chrome",  # chrome | msedge | chromium
    "documents_dir": "",  # empty = ~/Documents/Skynet
}

_lock = threading.Lock()


def home() -> Path:
    env = os.environ.get("SKYNET_HOME")
    if env:
        p = Path(env)
    elif os.name == "nt" and os.environ.get("APPDATA"):
        p = Path(os.environ["APPDATA"]) / "Skynet"
    else:
        p = Path.home() / ".skynet"
    p.mkdir(parents=True, exist_ok=True)
    return p


def _path() -> Path:
    return home() / "config.json"


def load() -> dict[str, Any]:
    data = dict(DEFAULTS)
    p = _path()
    if p.exists():
        try:
            data.update(json.loads(p.read_text("utf-8")))
        except (OSError, ValueError):
            pass
    if not data["gemini_key"]:
        data["gemini_key"] = os.environ.get("GEMINI_API_KEY", "") or os.environ.get("GOOGLE_API_KEY", "")
    if not data["coarena_key"]:
        data["coarena_key"] = os.environ.get("COARENA_API_KEY", "")
    if not data["local_key"] and data.get("local_key_file"):
        data["local_key"] = read_key_file(data["local_key_file"])
    if not data["perplexity_key"]:
        data["perplexity_key"] = os.environ.get("PERPLEXITY_API_KEY", "")
    return data


def read_key_file(path: str) -> str:
    """First non-comment line of a key file (llama-server's --api-key-file format), or ""."""
    try:
        for line in Path(path).read_text("utf-8").splitlines():
            line = line.strip()
            if line and not line.startswith("#"):
                return line
    except OSError:
        pass
    return ""


def save(changes: dict[str, Any]) -> dict[str, Any]:
    with _lock:
        p = _path()
        current: dict[str, Any] = {}
        if p.exists():
            try:
                current = json.loads(p.read_text("utf-8"))
            except (OSError, ValueError):
                current = {}
        for k, v in changes.items():
            if k in DEFAULTS:
                current[k] = v
        p.write_text(json.dumps(current, ensure_ascii=False, indent=2), "utf-8")
    return load()


def public(cfg: dict[str, Any]) -> dict[str, Any]:
    """Settings safe to show in the UI: keys are masked."""
    out = dict(cfg)
    for k in ("gemini_key", "perplexity_key", "coarena_key", "local_key", "sky_hands_key"):
        v = out.get(k) or ""
        out[k] = ("…" + v[-4:]) if v else ""
    return out


def documents_dir(cfg: dict[str, Any] | None = None) -> Path:
    cfg = cfg or load()
    d = Path(cfg["documents_dir"]) if cfg.get("documents_dir") else winenv.folder("Documents") / "Skynet"
    d.mkdir(parents=True, exist_ok=True)
    return d
