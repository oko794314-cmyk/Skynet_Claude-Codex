"""Tool layer: one Tool type for built-in tools and tools from MCP servers, plus the permission gate."""

from __future__ import annotations

import re
from contextvars import ContextVar
from dataclasses import dataclass
from typing import Any, Awaitable, Callable

# read: no side effects. write: changes files. exec: runs programs or external tools.
RISKS = ("read", "write", "exec")

ToolFn = Callable[..., Awaitable[str]]
ConfirmFn = Callable[[str], Awaitable[bool]]

# Commands that always need a yes from the person, even in "auto" mode.
DANGEROUS_PATTERNS = [
    r"\brm\s+-[a-z]*r", r"\brmdir\b", r"\bdel\b", r"\berase\b", r"Remove-Item", r"\bformat\b",
    r"\bdiskpart\b", r"\bshutdown\b", r"Stop-Computer", r"Restart-Computer", r"\breg\s+delete\b",
    r"Remove-ItemProperty", r"\bmkfs", r"\bdd\s+if=", r"Set-ExecutionPolicy", r"\bgit\s+push\b.*--force",
    r"\bcipher\s+/w", r"\bbcdedit\b", r"\btakeown\b", r"\bicacls\b",
]


# Set while a scheduled task runs with nobody at the keyboard: actions that need a yes are refused.
UNATTENDED: ContextVar[bool] = ContextVar("skynet_unattended", default=False)


def is_dangerous_command(command: str) -> bool:
    return any(re.search(p, command, re.IGNORECASE) for p in DANGEROUS_PATTERNS)


@dataclass
class Tool:
    name: str
    description: str
    parameters: dict[str, Any]  # JSON schema of the arguments
    fn: ToolFn
    risk: str = "read"
    source: str = "builtin"     # "builtin" or the MCP server name

    def schema(self) -> dict[str, Any]:
        return {
            "type": "function",
            "function": {"name": self.name, "description": self.description, "parameters": self.parameters},
        }


class ToolBox:
    """Holds every tool the agent can use and decides whether a call may run."""

    def __init__(self, autonomy: str = "ask", confirm: ConfirmFn | None = None):
        self.tools: dict[str, Tool] = {}
        self.autonomy = autonomy
        self.confirm = confirm

    def add(self, tool: Tool) -> None:
        self.tools[tool.name] = tool

    def schemas(self) -> list[dict[str, Any]]:
        return [t.schema() for t in self.tools.values() if self._allowed_at_all(t)]

    def _allowed_at_all(self, tool: Tool) -> bool:
        return self.autonomy != "readonly" or tool.risk == "read"

    def _needs_confirm(self, tool: Tool, args: dict[str, Any]) -> bool:
        if tool.risk == "read":
            return False
        if self.autonomy == "ask":
            return True
        command = str(args.get("command", ""))
        return bool(command) and is_dangerous_command(command)

    async def call(self, name: str, args: dict[str, Any]) -> str:
        tool = self.tools.get(name)
        if tool is None:
            return f"ПОМИЛКА: інструмента '{name}' немає. Доступні: {', '.join(self.tools)}"
        if not self._allowed_at_all(tool):
            return f"ВІДМОВА: режим readonly, '{name}' змінює систему."
        if self._needs_confirm(tool, args):
            if UNATTENDED.get():
                return ("ВІДМОВА: це задача за розкладом, а дія потребує дозволу. "
                        "Щоб такі задачі діяли самі, увімкни режим auto (SKYNET_AUTONOMY=auto).")
            ok = await self.confirm(describe_call(tool, args)) if self.confirm else False
            if not ok:
                return "ВІДМОВА: користувач не дозволив цю дію. Запропонуй інший шлях або спитай."
        if "_raw" in args:
            return f"ПОМИЛКА: аргументи не є валідним JSON: {args['_raw'][:300]}"
        try:
            return await tool.fn(**args)
        except TypeError as e:
            return f"ПОМИЛКА в аргументах {name}: {e}"
        except Exception as e:  # noqa: BLE001 - errors go back to the model so it can fix them
            return f"ПОМИЛКА {type(e).__name__}: {e}"


def describe_call(tool: Tool, args: dict[str, Any]) -> str:
    if "command" in args:
        return f"Виконати команду: {args['command']}" + (f"  (у {args['cwd']})" if args.get("cwd") else "")
    if tool.name == "write_file":
        size = len(str(args.get("content", "")))
        mode = "дописати в" if args.get("append") else "записати"
        return f"{mode} файл {args.get('path')} ({size} символів)"
    shown = ", ".join(f"{k}={str(v)[:80]!r}" for k, v in args.items())
    return f"{tool.source}: {tool.name}({shown})"
