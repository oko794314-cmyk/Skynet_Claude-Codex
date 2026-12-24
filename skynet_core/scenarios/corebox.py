"""The chat agent's tools (package `skynet`) as steps of node scenarios, so a scenario can do everything the agent can,
without a model. The classic toolbox keeps its own tools; the names below go to the new core even when both have them,
because the new core starts programs with the person's real profile and checks that the window appeared.

Rules are the agent's own: ordinary steps of a scenario the person built run at once; a terminal command, sending, money
and deleting ask on a card; a scheduled run has nobody to ask, so such a step is refused."""

from __future__ import annotations

from typing import Any, Awaitable, Callable

from ..tools.base import Tool
from .types import ToolResult

Ask = Callable[[str], Awaitable[bool]]
Args = dict[str, Any]


def _exe(name: str) -> str:
    return name[:-4] if name.lower().endswith(".exe") else name


_S = {"type": "string"}
# scenario name -> (core tool, arguments of the node -> arguments of the core tool, the node's own schema or None)
RENAMED: dict[str, tuple[str, Callable[[Args], Args], dict[str, Any] | None]] = {
    "open_app": ("open_app", lambda a: {"name": a.get("query") or a.get("name")},
                 {"type": "object", "properties": {"query": {**_S, "description": "назва програми, напр. Discord"}}, "required": ["query"]}),
    "close_program": ("close_app", lambda a: {"name": _exe(str(a.get("name") or ""))},
                      {"type": "object", "properties": {"name": {**_S, "description": "програма, напр. Discord"}}, "required": ["name"]}),
    "set_volume": ("set_volume", lambda a: a, None),
    "type_text": ("type_text", lambda a: a, None),
    "press_keys": ("press_keys", lambda a: a, None),
}
SITE = {"type": "object", "properties": {"url": _S}, "required": ["url"]}
HIDDEN = {"plan", "more_tools", "capabilities", "save_protocol", "list_protocols", "close_app", "open_url"}
ASK_ALWAYS = {"run_command", "kill_process"}
TO_NODE = {"close_app": "close_program"}


def _open_site(url: str) -> str:
    from skynet import winenv

    u = url.strip()
    if "://" not in u:
        u = "https://" + u
    if not u.lower().startswith(("http://", "https://")):
        return "ВІДМОВА: відкриваю лише адреси http:// чи https://."
    winenv.shell_open(u)
    return f"відкрито {u}"


class CoreBox:
    """Tools of the new core by their scenario names."""

    def __init__(self) -> None:
        import skynet.agent  # noqa: F401 - registers every tool
        from skynet.tools import base

        self.base = base
        self.tools: dict[str, Tool] = {"open_url": self._view("open_url", "Відкрити сайт у браузері людини.", SITE, "read", "web")}
        for node, (core, _, schema) in RENAMED.items():
            t = base.REGISTRY[core]
            self.tools[node] = self._view(node, t.description, schema or t.schema()["parameters"], self._risk(t), t.category)
        for t in base.REGISTRY.values():
            if t.name not in self.tools and t.name not in HIDDEN and t.category != "internal":
                self.tools[t.name] = self._view(t.name, t.description, t.schema()["parameters"], self._risk(t), t.category)
        self.first = {"open_url", *RENAMED}

    @staticmethod
    def _view(name: str, desc: str, schema: dict[str, Any], risk: str, category: str) -> Tool:
        async def unused(**_: Any) -> str:
            return ""

        return Tool(name, desc, schema, unused, risk, category or "general")

    def _risk(self, t: Any) -> str:
        return {self.base.FREE: "read", self.base.SESSION: "write"}.get(t.level, "sensitive")

    async def call(self, name: str, args: Args, *, user_made: bool, ask: Ask | None) -> ToolResult:
        """ask: shows a card, or None when nobody is there to answer."""
        from skynet import config

        from ..desktop_api import SENSITIVE_PREFIX

        if name == "open_url":
            text = _open_site(str(args.get("url") or ""))
            return ToolResult(not text.startswith("ВІДМОВА"), text)
        core, convert, _ = RENAMED.get(name, (name, lambda a: a, None))
        t = self.base.REGISTRY[core]
        try:
            clean = self.base.check_args(t, convert(args))
            level = self.base.level_for(t, clean)
            if level == self.base.ALWAYS or (level == self.base.SESSION and (core in ASK_ALWAYS or not user_made)):
                shown = "; ".join(f"{k}: {str(v)[:600]}" for k, v in self.base.redact_any(clean).items())
                if ask is None:
                    return ToolResult(False, f"ВІДМОВА: «{name}» потребує дозволу, а сценарій запущено за розкладом")
                if not await ask(f"{SENSITIVE_PREFIX}{name}: {shown}"):
                    return ToolResult(False, "ВІДМОВА: людина не дозволила")
            out = await self.base.run(t, clean, self.base.Context(cfg=config.load()))
        except self.base.ToolError as e:
            return ToolResult(False, str(e))
        except Exception as e:  # noqa: BLE001 - the scenario shows the step that failed
            return ToolResult(False, f"{type(e).__name__}: {str(e)[:300]}")
        text = str(out.get("text", "")) if isinstance(out, dict) else str(out)
        ok = not text.startswith(("НЕ виконано", "зупинив")) and "(помилка)" not in text[:40]
        return ToolResult(ok, text)


def to_nodes(steps: list[tuple[str, Args]], say: str) -> dict[str, Any]:
    """A straight chain of the agent's tool calls as a node graph the editor can show and change. A step that fails
    (a game that is not installed) does not stop the ones after it."""
    nodes: list[dict[str, Any]] = [{"id": "n0", "type": "start", "x": 80, "y": 120, "params": {}}]
    edges: list[dict[str, Any]] = []
    for name, args in steps:
        params = dict(args)
        if name == "wait" and set(params) <= {"seconds"}:
            typ = "wait"
        else:
            typ = "tool:" + TO_NODE.get(name, name)
        if name == "open_app":
            params = {"query": params.get("name", "")}
        if typ.startswith("tool:"):
            params["onError"] = "continue"
        i = len(nodes)
        from skynet import modes

        said = modes.say((name, args))
        if said == name:  # no short words of its own
            from ..full_engine import label

            said = label(name)[0]
        nodes.append({"id": f"n{i}", "type": typ, "name": said[:40], "x": 80 + 240 * (i % 6),
                      "y": 120 + 160 * (i // 6), "params": params})
        edges.append({"id": f"e{i}", "from": f"n{i - 1}", "port": "out", "to": f"n{i}"})
    i = len(nodes)
    nodes.append({"id": f"n{i}", "type": "result", "name": "", "x": 80 + 240 * (i % 6), "y": 120 + 160 * (i // 6), "params": {"text": say}})
    edges.append({"id": f"e{i}", "from": f"n{i - 1}", "port": "out", "to": f"n{i}"})
    return {"nodes": nodes, "edges": edges}
