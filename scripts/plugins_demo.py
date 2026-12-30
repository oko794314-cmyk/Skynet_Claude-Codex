"""Writes desktop/ui/v2/core/plugins-demo.js from plugins/: what the «Плагіни» tab shows in a plain browser, without the core.
Run it after changing plugins/*/plugin.json (tests/test_plugins.py checks it)."""

from __future__ import annotations

import json
import sys
from pathlib import Path
from types import SimpleNamespace

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
OUT = ROOT / "desktop" / "ui" / "v2" / "core" / "plugins-demo.js"
KEEP = ("id", "name", "letter", "description", "category", "icon", "color", "ideas", "steps", "kind", "trust", "secrets", "login")


def text() -> str:
    from skynet_core.plugins import Plugins

    rows = [{k: p[k] for k in KEEP if p[k]} for p in Plugins(None, SimpleNamespace(extra_prompt="")).listing()]
    return ("// Made by scripts/plugins_demo.py from plugins/. Do not edit by hand.\nexport const DEMO = [\n"
            + "".join(f" {json.dumps(r, ensure_ascii=False)},\n" for r in rows) + "];\n")


if __name__ == "__main__":
    OUT.write_text(text(), encoding="utf-8")
