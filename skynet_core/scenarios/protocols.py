"""Protocols: the person's own chains of actions ("протокол робота" opens every work app), run without a model.

A protocol is an ordinary scenario of the node editor, so it is built, changed and run there for free. This module
adds the shortcuts around it: the phrase «протокол <назва>» finds a protocol by its name even without a trigger
phrase, a ready chain from a plain list of apps and sites, and agent tools to list and create protocols."""

from __future__ import annotations

import difflib
from typing import Any

from ..tools.base import Tool
from .service import ScenarioService, normalize

PREFIXES = ("запусти протокол", "увімкни протокол", "включи протокол", "активуй протокол", "протокол")


def _bare(name: str) -> str:
    n = normalize(name)
    return n[len("протокол "):] if n.startswith("протокол ") else n


def _stem(text: str) -> str:
    """Drops each word's ending, so «роботи» meets «робота» and «гри» meets «гра»."""
    return " ".join(w[:-1] if len(w) >= 3 else w for w in text.split())


def match_protocol(service: ScenarioService, text: str) -> tuple[dict[str, Any], dict[str, Any]] | None:
    """«протокол робота» / «запусти протокол гра» -> the enabled scenario named «Робота» or «Протокол Робота»."""
    t = normalize(text)
    rest = next((t[len(p):].strip() for p in PREFIXES if t == p or t.startswith(p + " ")), None)
    if not rest:
        return None
    best: tuple[float, dict[str, Any]] | None = None
    for s in service.list():
        if not s.get("enabled", True):
            continue
        name = _bare(s.get("name", ""))
        score = 1.0 if name == rest else 0.9 if _stem(name) == _stem(rest) else \
            difflib.SequenceMatcher(None, name, rest).ratio()
        if score >= 0.8 and (best is None or score > best[0]):
            best = (score, s)
    if best is None:
        return None
    return best[1], {"text": text, "rest": "", "trigger": "chat"}


def build_protocol(name: str, apps: list[str] | None = None, sites: list[str] | None = None,
                   phrases: list[str] | None = None, pause: float = 2.0) -> dict[str, Any]:
    """A straight chain: start -> open each app -> open each site -> a short "done" result."""
    nodes: list[dict[str, Any]] = [{"id": "n0", "type": "start", "x": 80, "y": 120, "params": {}}]
    edges: list[dict[str, Any]] = []

    def add(typ: str, params: dict[str, Any], label: str = "") -> None:
        i = len(nodes)
        nodes.append({"id": f"n{i}", "type": typ, "name": label[:40], "x": 80 + 240 * i, "y": 120, "params": params})
        edges.append({"id": f"e{i}", "from": f"n{i - 1}", "port": "out", "to": f"n{i}"})

    for app in [a.strip() for a in apps or [] if a.strip()]:
        add("tool:open_app", {"query": app}, app)
        if pause > 0:
            add("wait", {"seconds": pause})
    for site in [s.strip() for s in sites or [] if s.strip()]:
        add("tool:open_url", {"url": site if "://" in site else "https://" + site}, site)
    opened = ", ".join([*(apps or []), *(sites or [])]) or "нічого"
    add("result", {"text": f"Протокол «{name}» виконано: {opened}."})
    title = name.strip()
    say = phrases or [f"протокол {_bare(title)}"]
    return {"name": title, "description": "Протокол: власний ланцюжок дій без ШІ", "nodes": nodes, "edges": edges,
            "triggers": {"phrases": say, "schedule": []}}


def protocol_tools(service: ScenarioService) -> list[Tool]:
    async def protocols_list() -> str:
        items = service.list()
        if not items:
            return "Протоколів ще немає. Їх створюють у вкладці сценаріїв (вузли) або командою protocol_create."
        out = []
        for s in items:
            ph = ", ".join(s.get("triggers", {}).get("phrases", [])[:3]) or "без фрази"
            out.append(f"- {s['name']} ({'увімкнено' if s.get('enabled', True) else 'вимкнено'}; фрази: {ph}; "
                       f"кроків: {max(0, len(s.get('nodes', [])) - 1)})")
        return "Протоколи (запуск: «протокол <назва>», без моделі і безкоштовно):\n" + "\n".join(out)

    async def protocol_create(name: str, apps: list[str] | None = None, sites: list[str] | None = None,
                              phrases: list[str] | None = None) -> str:
        if not (apps or sites):
            return "ПОМИЛКА: назви хоча б одну програму (apps) чи сайт (sites)."
        try:
            item = service.save(build_protocol(name, apps, sites, phrases), author="user")
        except Exception as e:  # noqa: BLE001 - name taken, unknown tool
            return f"ПОМИЛКА: {getattr(e, 'message', e)}"
        say = ", ".join(item["triggers"]["phrases"])
        return (f"Протокол «{item['name']}» створено ({len(apps or [])} програм, {len(sites or [])} сайтів). "
                f"Запуск фразою: {say}. Змінити кроки можна у вкладці сценаріїв.")

    arr = {"type": "array", "items": {"type": "string"}}
    return [
        Tool("protocols_list", "Список протоколів користувача (його власні ланцюжки дій, що запускаються фразою без ШІ).",
             {"type": "object", "properties": {}, "required": []}, protocols_list, "read", "protocols"),
        Tool("protocol_create", "Створити протокол: ланцюжок, що відкриває програми й сайти за фразою «протокол <назва>» "
             "(наприклад «Робота»: Telegram, VS Code, сайт CRM). Працює потім без моделі. Створюй лише коли користувач просить.",
             {"type": "object", "properties": {"name": {"type": "string"}, "apps": arr, "sites": arr,
                                               "phrases": {**arr, "description": "фрази запуску; типово «протокол <назва>»"}},
              "required": ["name"]}, protocol_create, "write", "protocols"),
    ]
