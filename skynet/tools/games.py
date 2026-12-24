"""The games installed on this PC: every Steam library and the Epic Games launcher."""
from __future__ import annotations

import json
import os
from pathlib import Path

from .base import FREE, section, tool

section(__name__, "apps")


def _epic(folder: Path | None = None) -> list[tuple[str, str]]:
    folder = folder or Path(os.environ.get("ProgramData", r"C:\ProgramData")) / "Epic" / "EpicGamesLauncher" / "Data" / "Manifests"
    found = []
    for manifest in folder.glob("*.item"):
        try:
            d = json.loads(manifest.read_text(encoding="utf-8", errors="replace"))
            name, app = str(d["DisplayName"]), str(d["AppName"])
        except (OSError, ValueError, KeyError, TypeError):
            continue
        if "games" in d.get("AppCategories", ["games"]):
            found.append((name, f"com.epicgames.launcher://apps/{app}?action=launch&silent=true"))
    return found


def installed() -> list[tuple[str, str, str]]:
    """(name, what starts it, launcher), sorted by name."""
    out: list[tuple[str, str, str]] = []
    try:
        from skynet_core.apps import steam_games, steam_root

        out += [(g.name, g.target, "Steam") for g in steam_games(steam_root())]
    except Exception:  # noqa: BLE001 - Steam's files are not ours; a broken one must not hide the others
        pass
    out += [(name, target, "Epic") for name, target in _epic()]
    return sorted(out, key=lambda g: g[0].lower())


@tool("my_games", "Які ігри встановлені на цьому ПК (Steam, Epic). Відкрити гру: open_app з її назвою.", {}, [], level=FREE, timeout=30)
def my_games() -> str:
    games = installed()
    if not games:
        return "Ігор зі Steam чи Epic на цьому ПК не знайшов. Ігри з інших магазинів шукай у меню Пуск (open_app)."
    return f"Встановлено ігор: {len(games)}\n" + "\n".join(f"- {name} ({shop})" for name, _, shop in games)
