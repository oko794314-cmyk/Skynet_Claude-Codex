"""Long-term facts about the person: short lines shown to the model every time.

Inside the app they are the same list the window shows in «Пам'ять» (STORE); without the window, facts.json."""
from __future__ import annotations

import json
import threading
from typing import Any

from . import config
from .tools.base import FREE, ToolError, section, tool

section(__name__, "memory")

_lock = threading.RLock()
STORE: Any = None  # skynet_core.memory.Store, set by the app
LIMIT = 60


def _path():
    return config.home() / "facts.json"


def facts() -> list[str]:
    """Oldest first."""
    if STORE is not None:
        return [str(r["text"]) for r in STORE.facts(LIMIT)]
    return _file()


def _file() -> list[str]:
    p = _path()
    if not p.exists():
        return []
    try:
        return [str(x) for x in json.loads(p.read_text("utf-8"))][:40]
    except (OSError, ValueError):
        return []


def _save(items: list[str]) -> None:
    _path().write_text(json.dumps(items, ensure_ascii=False, indent=1), "utf-8")


def use(store: Any, move: bool = True) -> None:
    """The app has started: one list from now on. What the file already held is moved there once."""
    global STORE
    STORE = store
    if move and store is not None and (old := _file()):
        for f in old:
            store.add_fact(f)
        _path().replace(_path().with_suffix(".moved.json"))


def add(fact: str) -> None:
    with _lock:
        if STORE is not None:
            STORE.add_fact(fact[:200])
        elif fact not in (items := facts()):
            _save([*items, fact[:200]][-LIMIT:])


def drop(fact: str) -> None:
    with _lock:
        if STORE is not None:
            for r in STORE.facts(500):
                if r["text"] == fact:
                    STORE.delete_fact(r["id"])
        else:
            _save([f for f in facts() if f != fact])


@tool("remember", "Запам'ятати факт про людину надовго (улюблені сайти, місто, звички).",
      {"fact": {"type": "string"}}, ["fact"], level=FREE, timeout=5)
def remember(fact: str) -> str:
    fact = " ".join(fact.split())
    if len(fact) < 3:
        raise ToolError("порожній факт")
    add(fact)
    return "запам'ятав"


@tool("forget", "Забути факт (за частиною тексту).", {"text": {"type": "string"}}, ["text"], level=FREE, timeout=5)
def forget(text: str) -> str:
    text = text.strip()
    if len(text) < 2:
        raise ToolError("скажи, що саме забути (хоч кілька літер)")  # "" would match and wipe every fact
    gone = [f for f in facts() if text.lower() in f.lower()]
    for f in gone:
        drop(f)
    return f"забув {len(gone)}"
