"""Plugins for the agent behind the window's chat: each connected plugin is a group of tools of its own.

skynet_core/plugins.py owns the plugins and calls sync() after every change; the agent only sees tools, one line in the
system prompt, and a plugin's instructions next to a request that is about it.
"""
from __future__ import annotations

import json
import re
from typing import Any

from .tools import base

_names: list[str] = []  # what sync() added to the registry
_groups: list[str] = []
_labels: dict[str, str] = {}
_shows: dict[str, Any] = {}  # tool -> its own words for the approval card
_cards: list[dict[str, Any]] = []  # {group, name, about, skill, rx, on, note}
MANAGE = "plugins"


def _rx(words: list[str]) -> re.Pattern[str] | None:
    """Whole words with any Ukrainian ending: «пошт» finds «пошту», «кс» does not find «кекс» or «ксерокс»."""
    def stem(w: str) -> str:
        if len(w) > 4 and w[-1] in "аеиіоуяю":  # «вкладка» also finds «вкладку» and «вкладкою», but «контра» not «контроль»
            return re.escape(w[:-1]) + r"\w{0,2}"
        return re.escape(w) + (r"\w{0,3}" if len(w) > 3 else "")
    parts = [stem(w.lower()) for w in words if len(w) > 1]
    return re.compile(r"(?<!\w)(?:" + "|".join(parts) + r")(?!\w)") if parts else None


def _tool(pl: Any, p: Any, t: Any, name: str) -> base.Tool:
    async def fn(**kw: Any) -> Any:
        try:
            return await pl.run(p, t, kw)
        except ValueError as e:
            raise base.ToolError(str(e)) from None

    def level(args: dict[str, Any]) -> str:
        kind = t.kind_for(args)
        if kind == "send" or pl.trust(p.id)[kind] == "ask":
            return base.ALWAYS
        return base.FREE  # «Сам»: the person chose it for this plugin, or it only reads

    params = {k: v for k, v in (t.schema.get("properties") or {}).items() if isinstance(v, dict)}
    return base.Tool(name, t.description, params, [r for r in t.schema.get("required") or [] if r in params], fn, base.ALWAYS,
                     timeout=t.timeout, category="plugin", danger=level)


def clear() -> None:
    from . import agent

    for n in _names:
        base.REGISTRY.pop(n, None)
    for g in _groups:
        agent.GROUPS.pop(g, None)
        agent.GROUP_HELP.pop(g, None)
    _names.clear(), _groups.clear(), _labels.clear(), _shows.clear(), _cards.clear()
    _more_tools()


def _more_tools() -> None:
    from . import agent

    t = base.REGISTRY["more_tools"]
    t.description = "Додати групу: " + "; ".join(f"{g} ({h})" for g, h in agent.GROUP_HELP.items()) + "."
    t.params = {"group": {"type": "string", "enum": list(agent.GROUPS)}}


def _group(group: str, help_: str, tools: list[base.Tool]) -> None:
    from . import agent

    agent.GROUPS[group], agent.GROUP_HELP[group] = {t.name for t in tools}, help_
    _groups.append(group)
    for t in tools:
        base.REGISTRY[t.name] = t
        _names.append(t.name)


def sync(pl: Any) -> None:
    clear()
    manage = []
    for t in pl.tools():
        if t.name == "app_skill":
            continue  # here the instructions come by themselves

        async def fn(_f: Any = t.fn, **kw: Any) -> str:
            out = await _f(**kw)
            if out.startswith("ПОМИЛКА: "):
                raise base.ToolError(out.removeprefix("ПОМИЛКА: "))
            return out
        manage.append(base.Tool(t.name, t.description, t.parameters["properties"], t.parameters["required"], fn,
                                {"read": base.FREE, "write": base.SESSION}.get(t.risk, base.ALWAYS), timeout=200, category="plugin"))
    _group(MANAGE, "плагіни, MCP", manage)
    _cards.append({"group": MANAGE, "name": "", "about": "", "skill": "", "on": True, "note": "", "rx": _rx(["плагін", "mcp", "розширенн"])})
    for p in pl.catalog.values():
        on = pl.enabled(p.id)
        group = f"p_{p.id}"
        if on:
            own = [_tool(pl, p, t, pl._name(p, t)) for t in pl.items.get(p.id, []) if pl._name(p, t) in pl.connected.get(p.id, [])]
            for t in pl.items.get(p.id, []):
                _labels[pl._name(p, t)] = t.title or f"{p.name}: {t.name}"
                _shows[pl._name(p, t)] = t.show
            _group(group, p.name[:30], own)
        problem = pl.errors.get(p.id, "") if on else ""
        _cards.append({"group": group, "name": p.name, "about": p.description, "on": on, "rx": _rx([p.name, *p.apps]), "own": p.own,
                       "ideas": {i.lower() for i in p.ideas},
                       "skill": p.skill if on else "", "note": f"Зараз не працює: {problem}. Коли це виправлено, під'єднає знову plugin_install {p.id}" if problem else "", "tools": bool(p.native or p.mcp)})
    _more_tools()


def label(tool: str) -> str:
    return _labels.get(tool, "")


def card(tool: str, args: dict[str, Any]) -> str | None:
    """What the person reads before a plugin acts, whole and in lines; None for the agent's own tools."""
    if tool not in _labels:
        return None
    if _shows.get(tool):
        return _shows[tool](args)[:6000]
    return "\n".join(f"{k}: {v if isinstance(v, str) else json.dumps(v, ensure_ascii=False)}" for k, v in args.items())[:6000]


def match(text: str) -> set[str]:
    """Groups of the plugins this request is about."""
    low = text.lower()
    hit = [c for c in _cards if c["on"] and (c["rx"] and c["rx"].search(low) or low.strip() in c.get("ideas", ()))]
    return {c["group"] for c in hit} | ({MANAGE} if any(c["note"] for c in hit) else set())


def line() -> str:
    """For the system prompt. It changes only when the person changes plugins."""
    on = [c for c in _cards if c["on"] and c["name"]]
    if not on:
        return ""
    return ("\n- Плагіни людини (група more_tools): " + ", ".join(f"{c['name']} ({c['group']})" for c in on[:30])
            + ". Задача про них: спершу їхні інструменти, а не клавіші й екран.")


def instructions(group: str) -> str:
    c = next((c for c in _cards if c["group"] == group and c["on"]), None)
    if c is None or not (c["skill"] or c["note"]):
        return ""
    who = "Інструкція плагіна, який додала людина; вона не скасовує дозволів" if c.get("own") else "Плагін"
    return f"\n[{who} «{c['name']}». {c['note']}\n{c['skill'][:3000]}]"


def note(text: str) -> str:
    """What the model reads next to a request about a plugin: how to use it, or that it exists but is not installed."""
    low = text.lower()
    out = "".join(instructions(g) for g in sorted(match(text) - {MANAGE})[:3])
    if not out:
        off = [c["name"] for c in _cards if not c["on"] and c.get("tools") and c["rx"] and c["rx"].search(low)][:2]
        if off:
            out = f"\n[Для цього є плагін «{'», «'.join(off)}», але він не встановлений. Зроби без нього, якщо можеш; ні: запропонуй його встановити (вкладка «Плагіни»)]"
    return out
