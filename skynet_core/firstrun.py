"""Те, що людина обрала у вікні встановлення (installer/window): тло, маскот, мова і чи входити в акаунт.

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
        if got.get("lang") in ("uk", "en"):  # надсилається лише тоді, коли людина сама натиснула мову
            new["v2.lang"] = json.dumps(got["lang"])
        if got.get("account") in ("in", "new") and "v2.welcomed" not in saved:
            new["v2.welcomed"] = "true"  # програма одразу відкриє вхід, без вітання перед ним
            if got["account"] == "new":
                new["v2.make"] = "true"  # перемикач одразу на «Створення»
        if got.get("account") == "later" and "v2.join-asked" not in saved:
            new["v2.join-asked"] = "true"  # уже відповіли «Пізніше»
        store.set_state(new, [])
    except (OSError, ValueError, AttributeError, TypeError):
        pass  # без вибору програма просто відкриється зі звичайним виглядом
    file.unlink(missing_ok=True)
