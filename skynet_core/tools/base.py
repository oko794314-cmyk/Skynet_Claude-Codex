"""Tool layer: one Tool type for built-in tools and tools from MCP servers, plus the permission gate."""

from __future__ import annotations

import re
from contextvars import ContextVar
from dataclasses import dataclass
from typing import Any, Awaitable, Callable, Iterable

from ..control import CONTROL, STOPPED_TEXT

# read: no side effects. write: changes files. exec: runs programs or external tools.
# sensitive: spends money or sends something to other people; always asks, even in "auto".
RISKS = ("read", "write", "exec", "sensitive")

# Confirmation texts for money/sending start with this, so clients can ask for an explicit, separate yes.
SENSITIVE_PREFIX = "💳 ГРОШІ АБО ВІДПРАВКА: "

ToolFn = Callable[..., Awaitable[str]]
ConfirmFn = Callable[[str], Awaitable[bool]]
# Looks at the arguments of one call and returns a reason (str) or None.
GuardFn = Callable[[dict[str, Any]], "str | None"]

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
    # This particular call pays, books or sends (e.g. a click on "Оплатити"): ask every time.
    sensitive_if: GuardFn | None = None
    # This particular call must never run (e.g. typing a card number): the person does it.
    refuse_if: GuardFn | None = None
    # Drives the PC or a browser: shown as "agent is controlling the PC" and blocked by Stop.
    controls_pc: bool = False

    def schema(self) -> dict[str, Any]:
        return {
            "type": "function",
            "function": {"name": self.name, "description": self.description, "parameters": self.parameters},
        }


class ToolBox:
    """Holds every tool the agent can use and decides whether a call may run."""

    def __init__(self, autonomy: str = "ask", confirm: ConfirmFn | None = None, parent: "ToolBox | None" = None):
        self.tools: dict[str, Tool] = {}
        self._autonomy = autonomy
        self._confirm = confirm
        self.parent = parent  # a subagent's box follows the main box's mode and confirm
        self._audit: Callable[[str, dict[str, Any], str], None] | None = None
        # Per-tool rules the person set in the window: "allow" (no question), "ask_user" (always ask), "deny".
        # Money, sending and other sensitive calls still ask whatever the rule says.
        self._rules: dict[str, str] = {}

    @property
    def rules(self) -> dict[str, str]:
        return self.parent.rules if self.parent else self._rules

    @property
    def autonomy(self) -> str:
        return self.parent.autonomy if self.parent else self._autonomy

    @autonomy.setter
    def autonomy(self, value: str) -> None:
        if self.parent:
            self.parent.autonomy = value
        else:
            self._autonomy = value

    @property
    def confirm(self) -> ConfirmFn | None:
        return self.parent.confirm if self.parent else self._confirm

    @confirm.setter
    def confirm(self, value: ConfirmFn | None) -> None:
        self._confirm = value

    @property
    def audit(self) -> "Callable[[str, dict[str, Any], str], None] | None":
        """Called after every tool call with (tool, redacted args, result): feeds the action log."""
        return self.parent.audit if self.parent else self._audit

    @audit.setter
    def audit(self, fn: "Callable[[str, dict[str, Any], str], None] | None") -> None:
        self._audit = fn

    def add(self, tool: Tool) -> None:
        self.tools[tool.name] = tool

    def view(self, names: Iterable[str]) -> "ToolBox":
        """A box with only these tools (those that exist), sharing mode and confirm with this one."""
        box = ToolBox(parent=self)
        for n in names:
            if n in self.tools:
                box.add(self.tools[n])
        return box

    def redact(self, name: str, args: dict[str, Any]) -> dict[str, Any]:
        """Arguments safe for logs and events: text that a secret guard refused (card, password) is hidden."""
        tool = self.tools.get(name)
        if tool and tool.refuse_if and "_raw" not in args:
            try:
                refused = tool.refuse_if(args)
            except Exception:  # noqa: BLE001
                refused = None
            if refused:
                return {k: ("[приховано]" if isinstance(v, str) and k in ("text", "value", "content") else v)
                        for k, v in args.items()}
        return args

    def sensitive_reason(self, tool: Tool, args: dict[str, Any]) -> str | None:
        if tool.risk == "sensitive":
            return "ця дія витрачає гроші або щось відправляє"
        return tool.sensitive_if(args) if tool.sensitive_if else None

    def schemas(self) -> list[dict[str, Any]]:
        return [t.schema() for t in self.tools.values() if self._allowed_at_all(t)]

    def _allowed_at_all(self, tool: Tool) -> bool:
        return self.autonomy != "readonly" or tool.risk == "read"

    def _needs_confirm(self, tool: Tool, args: dict[str, Any]) -> bool:
        if self.sensitive_reason(tool, args):
            return True
        rule = self.rules.get(tool.name)
        if rule == "ask_user":
            return True
        if rule == "allow" or tool.risk == "read":
            return False
        if self.autonomy == "ask":
            return True
        command = str(args.get("command", ""))
        return bool(command) and is_dangerous_command(command)

    async def call(self, name: str, args: dict[str, Any]) -> str:
        result = await self._call(name, args)
        if self.audit is not None:
            try:
                self.audit(name, self.redact(name, args), result)
            except Exception:  # noqa: BLE001 - a logging failure must never break an action
                pass
        return result

    async def _call(self, name: str, args: dict[str, Any]) -> str:
        tool = self.tools.get(name)
        if tool is None:
            return f"ПОМИЛКА: інструмента '{name}' немає. Доступні: {', '.join(self.tools)}"
        if not self._allowed_at_all(tool):
            return f"ВІДМОВА: режим readonly, '{name}' змінює систему."
        if CONTROL.stopped and (tool.controls_pc or tool.risk != "read"):
            return STOPPED_TEXT
        if self.rules.get(name) == "deny":
            return f"ВІДМОВА: користувач заборонив інструмент «{name}» у налаштуваннях. Не обходь це іншими інструментами."
        if "_raw" not in args and tool.refuse_if and (why := tool.refuse_if(args)):
            return f"ВІДМОВА: {why}"
        if self._needs_confirm(tool, args):
            sensitive = self.sensitive_reason(tool, args) if "_raw" not in args else None
            if UNATTENDED.get():
                if sensitive:
                    return ("ВІДМОВА: оплата, бронювання чи відправка без людини заборонені навіть у режимі auto. "
                            "Підготуй усе і попроси користувача підтвердити, коли він буде поруч.")
                return ("ВІДМОВА: це задача за розкладом, а дія потребує дозволу. "
                        "Щоб такі задачі діяли самі, увімкни режим auto (SKYNET_AUTONOMY=auto).")
            text = describe_call(tool, args)
            if sensitive:
                text = f"{SENSITIVE_PREFIX}{text}  ({sensitive})"
            ok = await self.confirm(text) if self.confirm else False
            if not ok:
                return "ВІДМОВА: користувач не дозволив цю дію. Запропонуй інший шлях або спитай."
            if CONTROL.stopped:  # Stop pressed while the question was open
                return STOPPED_TEXT
        if "_raw" in args:
            return f"ПОМИЛКА: аргументи не є валідним JSON: {args['_raw'][:300]}"
        try:
            if tool.controls_pc:
                with CONTROL.acting():
                    return await tool.fn(**args)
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
