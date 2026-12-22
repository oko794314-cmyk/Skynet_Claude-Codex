"""Tool layer: one Tool type for built-in tools and tools from MCP servers, plus the permission gate."""

from __future__ import annotations

import time

import asyncio
import re
from contextvars import ContextVar
from dataclasses import dataclass
from typing import Any, Awaitable, Callable, Iterable

from ..access import ACCESS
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
    # A human-readable line for the permission question (e.g. the app's name instead of id=a1).
    describe: Callable[[dict[str, Any]], str] | None = None

    def schema(self) -> dict[str, Any]:
        return {
            "type": "function",
            "function": {"name": self.name, "description": self.description, "parameters": self.parameters},
        }


# Categories the window's "Довіряю на час" works with. Terminal commands, deleting saved data and building tools
# are never in a category: they always ask.
FILE_TOOLS_T = {"write_file", "read_file", "list_dir", "search_files", "find_files", "open_file",
                "note_write", "note_append", "note_read", "notes_list",
                "office_read", "word_create", "excel_write", "powerpoint_create"}
INPUT_TOOLS_T = {"mouse_click", "mouse_move", "scroll", "press_keys", "type_text", "ui_click"}
WINDOW_TOOLS_T = {"open_app", "find_app", "focus_window", "window_action", "close_program", "list_programs", "open_url"}
MEDIA_TOOLS_T = {"media_control", "set_volume"}
TASK_TOOLS_T = {"add_reminder", "cancel_reminder", "event_add", "event_respond", "list_reminders", "events_list"}
MEMORY_TOOLS_T = {"remember", "forget", "recall", "clear_context"}


def tool_category(tool: "Tool") -> str | None:
    n, src = tool.name, tool.source
    if n in FILE_TOOLS_T:
        return "files"
    if n in INPUT_TOOLS_T:
        return "input"
    if n in WINDOW_TOOLS_T:
        return "windows"
    if n in MEDIA_TOOLS_T:
        return "media"
    if n in TASK_TOOLS_T:
        return "tasks"
    if n in MEMORY_TOOLS_T:
        return "memory"
    if src == "browser":
        return "browser"
    if src == "web":
        return "web"
    return None


# Set while a scenario that the person built runs its steps (scenarios/runner.py).
PREAPPROVED: ContextVar[bool] = ContextVar("skynet_preapproved", default=False)
ALWAYS_ASK = {"run_command", "close_program", "clipboard_read", "queue_claude_task", "shutdown_routine"}
# Web and browser calls that can hang on a slow site: the task must go on, not freeze (seconds).
TIMED = {"web_search": 60, "fetch_page": 60, "ask_perplexity": 75, "weather": 30, "currency_rate": 30, "open_url": 45,
         "my_sites": 15, "look_at_screen": 90, "find_files": 90, "search_files": 90, "list_dir": 30}


def time_limit(name: str) -> float | None:
    if name in TIMED:
        return float(TIMED[name])
    if name.startswith("browser_") and name != "browser_wait_for_user":
        return 60.0
    return None


# Names models mix up: one opens the same page as the other.
TWINS = {"browser_open": "open_url", "open_url": "browser_open", "open_link": "open_url", "open_website": "open_url"}
# Still asked after "до кінця сесії": reading the clipboard, Claude jobs, shutting the PC down.
SESSION_STILL_ASKS = {"clipboard_read", "queue_claude_task", "shutdown_routine"}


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
        # "Довіряю на час": for a while, calls in the chosen categories run without a question (see trust_covers)
        self._trust: dict[str, Any] | None = None
        # "Дозволяти до кінця сесії" on an approval card: until Skynet restarts, ordinary actions run without a
        # question. Money, sending, deleting, dangerous commands and SESSION_STILL_ASKS still ask.
        self._session_ok = False

    @property
    def rules(self) -> dict[str, str]:
        return self.parent.rules if self.parent else self._rules

    @property
    def trust(self) -> dict[str, Any] | None:
        root = self.parent.trust if self.parent else self._trust
        if root is not None and root["until"] <= time.time():
            return None
        return root

    @trust.setter
    def trust(self, value: dict[str, Any] | None) -> None:
        if self.parent:
            self.parent.trust = value
        else:
            self._trust = value

    def trust_covers(self, tool: Tool, args: dict[str, Any]) -> bool:
        t = self.trust
        if t is None:
            return False
        cat = tool_category(tool)
        if cat is None or (cat not in t["categories"] and tool.name not in t.get("tools", [])):
            return False
        path = args.get("path") or args.get("folder")
        if t.get("paths") and isinstance(path, str) and path:
            from pathlib import Path as _P

            try:
                rp = _P(path).expanduser().resolve()
                if not any(rp == _P(x).resolve() or _P(x).resolve() in rp.parents for x in t["paths"]):
                    return False
            except OSError:
                return False
        url = args.get("url")
        if t.get("domains") and isinstance(url, str) and url:
            from urllib.parse import urlparse

            host = (urlparse(url).hostname or "").lower()
            if not any(host == d.lower() or host.endswith("." + d.lower()) for d in t["domains"]):
                return False
        return True

    @property
    def session_ok(self) -> bool:
        return self.parent.session_ok if self.parent else self._session_ok

    @session_ok.setter
    def session_ok(self, value: bool) -> None:
        if self.parent:
            self.parent.session_ok = value
        else:
            self._session_ok = bool(value)

    def session_covers(self, tool: Tool, args: dict[str, Any]) -> bool:
        if not self.session_ok or tool.name in SESSION_STILL_ASKS or tool.name.startswith(("delete_", "workshop_")):
            return False
        command = str(args.get("command", ""))
        return not (command and is_dangerous_command(command))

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
        if self.trust_covers(tool, args) or self.session_covers(tool, args):
            return False
        if PREAPPROVED.get() and tool.name not in ALWAYS_ASK and not tool.name.startswith(("delete_", "workshop_")):
            return False  # a step of a scenario the person built and started: ordinary actions need no second yes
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
        return result.partition(" ⟲")[0] if name == "write_file" else result  # the undo mark is for the log only

    async def _call(self, name: str, args: dict[str, Any]) -> str:
        tool = self.tools.get(name)
        if tool is None:
            # the model called a real tool that this narrowed view does not offer (or its twin): run it anyway,
            # the same permission checks apply below
            root = self
            while root.parent is not None:
                root = root.parent
            twin = TWINS.get(name)
            tool = root.tools.get(name) or (self.tools.get(twin) or root.tools.get(twin) if twin else None)
        if tool is None:
            return f"ПОМИЛКА: інструмента '{name}' немає. Доступні: {', '.join(self.tools)}"
        if not self._allowed_at_all(tool):
            return f"ВІДМОВА: режим readonly, '{name}' змінює систему."
        if CONTROL.stopped and (tool.controls_pc or tool.risk != "read"):
            return STOPPED_TEXT
        if self.rules.get(name) == "deny":
            return f"ВІДМОВА: користувач заборонив інструмент «{name}» у налаштуваннях. Не обходь це іншими інструментами."
        if "_raw" not in args and (why := ACCESS.check_call(name, args)):
            return f"ВІДМОВА: {why}. Не обходь це іншими інструментами, скажи про це людині."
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
        limit = time_limit(tool.name)
        try:
            if tool.controls_pc:
                with CONTROL.acting():
                    return await asyncio.wait_for(tool.fn(**args), limit)
            return await asyncio.wait_for(tool.fn(**args), limit)
        except asyncio.TimeoutError:
            return (f"ПОМИЛКА: {name} не впорався за {limit:.0f} с (сайт чи програма зависли). Не повторюй те саме: "
                    "спробуй інше джерело чи спосіб або скажи користувачу, що саме не вийшло.")
        except TypeError as e:
            return f"ПОМИЛКА в аргументах {name}: {e}"
        except Exception as e:  # noqa: BLE001 - errors go back to the model so it can fix them
            return f"ПОМИЛКА {type(e).__name__}: {e}"


def describe_call(tool: Tool, args: dict[str, Any]) -> str:
    if tool.describe:
        try:
            return tool.describe(args)
        except Exception:  # noqa: BLE001 - fall back to the plain form
            pass
    if "command" in args:
        return f"Виконати команду: {args['command']}" + (f"  (у {args['cwd']})" if args.get("cwd") else "")
    if tool.name == "write_file":
        size = len(str(args.get("content", "")))
        mode = "дописати в" if args.get("append") else "записати"
        return f"{mode} файл {args.get('path')} ({size} символів)"
    shown = ", ".join(f"{k}={str(v)[:80]!r}" for k, v in args.items())
    return f"{tool.source}: {tool.name}({shown})"
