"""Programs that MCP servers need: npx (Node.js) and uvx. The person does not have to install them: both exist as
ordinary Python packages, so a missing one is put next to the core on the first plugin that needs it."""

from __future__ import annotations

import asyncio
import os
import shutil
import sys
from pathlib import Path

PACKAGES = {"npx": "nodejs-wheel>=22", "npm": "nodejs-wheel>=22", "node": "nodejs-wheel>=22", "uvx": "uv>=0.8", "uv": "uv>=0.8"}
_lock = asyncio.Lock()


def own_bin() -> Path:
    return Path(sys.executable).parent  # .venv/Scripts on Windows, .venv/bin elsewhere


def which(cmd: str) -> str | None:
    if os.path.dirname(cmd):
        return cmd if os.path.exists(cmd) else None
    names = [cmd + ".cmd", cmd + ".exe", cmd] if sys.platform == "win32" else [cmd]  # npx is npx.cmd on Windows; a bare name finds only .ps1
    path = os.environ.get("PATH", "") + os.pathsep + str(own_bin())
    return next((p for n in names if (p := shutil.which(n, path=path))), None)


def missing(commands: list[str]) -> list[str]:
    """What the app cannot get by itself (docker, a program of the person's own)."""
    return [c for c in commands if c and not which(c) and (c not in PACKAGES or getattr(sys, "frozen", False))]


async def ensure(command: str) -> None:
    if which(command) or command not in PACKAGES:
        return
    async with _lock:
        if which(command):
            return
        p = await asyncio.create_subprocess_exec(sys.executable, "-m", "pip", "install", "--quiet", "--disable-pip-version-check",
                                                 PACKAGES[command], stdout=asyncio.subprocess.DEVNULL, stderr=asyncio.subprocess.PIPE)
        try:
            _, err = await asyncio.wait_for(p.communicate(), 300)
        except (asyncio.TimeoutError, asyncio.CancelledError):
            p.kill()
            raise
        if p.returncode or not which(command):
            raise RuntimeError(f"не вдалося поставити {command}: {err.decode(errors='replace').strip()[-200:]}")


def child_env(extra: dict[str, str] | None = None) -> dict[str, str]:
    """The person's ordinary environment without Skynet's keys, plus what this plugin was given."""
    from skynet import winenv

    env = winenv.child_env()
    env["PATH"] = env.get("PATH", "") + os.pathsep + str(own_bin())  # npx starts node by name
    return {**env, **(extra or {})}
