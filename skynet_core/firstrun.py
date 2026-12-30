"""Те, що людина обрала у вікні встановлення (installer/window): тло і чи показувати маскота.

Встановлювач лишає %LOCALAPPDATA%\\Skynet\\first.json, програма читає його один раз при першому запуску.
Уже збережене в програмі важливіше, воно не змінюється.
"""

from __future__ import annotations

import json
import os
from pathlib import Path

from .chatstore import ChatStore

SCENES = ("hory", "siayvo", "more", "nich", "dyuny")


def chosen_file() -> Path | None:
    base = os.environ.get("LOCALAPPDATA")
    return Path(base) / "Skynet" / "first.json" if base else None


def take(store: ChatStore, file: Path | None) -> None:
    if not file or not file.is_file():
        return
    try:
        got = json.loads(file.read_text(encoding="utf-8"))
        saved, new = store.state(), {}
        if got.get("scene") in SCENES and "v2.scene" not in saved:
            new["v2.scene"] = json.dumps({"name": got["scene"]})
        if got.get("pet") is False and "v2.prefs" not in saved:
            new["v2.prefs"] = json.dumps({"pet": False})
        store.set_state(new, [])
    except (OSError, ValueError, AttributeError, TypeError):
        pass  # без вибору програма просто відкриється зі звичайним виглядом
    file.unlink(missing_ok=True)
