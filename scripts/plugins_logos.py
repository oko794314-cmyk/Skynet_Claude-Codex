"""Writes desktop/ui/v2/core/brands.js: the real logos of the programs in «Плагіни».

The logos come from npm packages, unpacked into one folder (npm pack simple-icons, @iconify-json/logos, @iconify-json/vscode-icons):
    python scripts/plugins_logos.py <folder with simple-icons/, logos/, vscode-icons/>
A plugin without a logo here is shown with its Lucide icon."""

from __future__ import annotations

import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "desktop" / "ui" / "v2" / "core" / "brands.js"
WHITE, INK, PAPER = "#fff", "#16181d", "#f7f7f5"

# plugin: (simple-icons name, tile colour, logo colour)
ONE = {
    "telegram": ("telegram", "#26a5e4", WHITE), "discord": ("discord", "#5865f2", WHITE), "github": ("github", "#24292f", WHITE),
    "git": ("git", "#f03c2e", WHITE), "notion": ("notion", PAPER, INK), "todoist": ("todoist", "#e44332", WHITE),
    "linear": ("linear", "#5e6ad2", WHITE), "cs2": ("counterstrike", "#e8a33d", INK), "steam": ("steam", "#1b4a75", WHITE),
    "spotify": ("spotify", "#1ed760", INK), "obs": ("obsstudio", "#302e31", WHITE), "blender": ("blender", "#e87d0d", WHITE),
    "huggingface": ("huggingface", "#ffd21e", INK), "wikipedia": ("wikipedia", PAPER, INK), "youtube": ("youtube", "#ff0000", WHITE),
    "arxiv": ("arxiv", "#b31b1b", WHITE), "airbnb": ("airbnb", "#ff5a5f", WHITE), "trivago": ("trivago", PAPER, "#e32851"),
    "obsidian": ("obsidian", "#7c3aed", WHITE), "zotero": ("zotero", "#cc2936", WHITE), "unity": ("unity", "#2b2d31", WHITE),
    "godot": ("godotengine", "#478cbf", WHITE), "freecad": ("freecad", "#418fde", WHITE), "homeassistant": ("homeassistant", "#18bcf2", WHITE),
    "docker": ("docker", "#2f6df0", WHITE), "trello": ("trello", "#0052cc", WHITE), "gitlab": ("gitlab", "#fc6d26", WHITE),
    "brave": ("brave", "#fb542b", WHITE), "perplexity": ("perplexity", "#0f3b42", "#5fdbe8"), "elevenlabs": ("elevenlabs", PAPER, INK),
    "postgres": ("postgresql", "#4169e1", WHITE), "mongodb": ("mongodb", "#0f3d2e", "#5fd35a"), "supabase": ("supabase", "#12291f", "#3fcf8e"),
    "atlassian": ("jira", "#0052cc", WHITE), "miro": ("miro", "#ffd02f", "#050038"), "airtable": ("airtable", "#18bfff", WHITE),
    "webflow": ("webflow", "#146ef5", WHITE), "wix": ("wix", PAPER, INK), "neon": ("neon", "#10231b", "#34d59a"),
    "sentry": ("sentry", "#362d59", WHITE), "stripe": ("stripe", "#635bff", WHITE), "whatsapp": ("whatsapp", "#25d366", WHITE),
    "viber": ("viber", "#7360f2", WHITE), "zoom": ("zoom", "#0b5cff", WHITE), "googledocs": ("googledocs", "#4285f4", WHITE),
    "davinci": ("davinciresolve", "#233a51", WHITE), "roblox": ("roblox", PAPER, INK), "dota2": ("dota2", "#bf2e1a", WHITE),
    "netflix": ("netflix", "#141414", "#e50914"), "epicgames": ("epicgames", "#313131", WHITE), "vlc": ("vlcmediaplayer", "#ff8800", WHITE),
    "twitch": ("twitch", "#9146ff", WHITE), "tiktok": ("tiktok", "#0c0c0e", WHITE), "instagram": ("instagram", "linear-gradient(45deg,#feda75,#fa7e1e 28%,#d62976 60%,#4f5bd5)", WHITE),
}
# plugin: (iconify set, name, tile colour): logos with colours of their own
MANY = {
    "chrome": ("logos", "chrome", WHITE), "mail": ("logos", "google-gmail", WHITE), "calendar": ("logos", "google-calendar", WHITE),
    "figma": ("logos", "figma", "#1e1e1e"), "vscode": ("logos", "visual-studio-code", "#1b2733"), "slack": ("logos", "slack-icon", WHITE),
    "photoshop": ("logos", "adobe-photoshop", "#001e36"), "monday": ("logos", "monday-icon", WHITE), "posthog": ("logos", "posthog-icon", WHITE),
    "tavily": ("logos", "tavily", WHITE), "mslearn": ("logos", "microsoft-icon", WHITE), "googlemaps": ("logos", "google-maps", WHITE),
    "word": ("vscode-icons", "file-type-word", WHITE), "excel": ("vscode-icons", "file-type-excel", WHITE),
    "powerpoint": ("vscode-icons", "file-type-powerpoint", WHITE), "minecraft": ("vscode-icons", "file-type-minecraft", "#2f4a25"),
}


def own_ids(pid: str, body: str) -> str:
    """Gradients are found by id over the whole page, so each logo gets ids of its own."""
    for i in set(re.findall(r'\bid="([^"]+)"', body)):
        body = re.sub(rf'(\bid="|url\(#|href="#){re.escape(i)}(?=["\)])', rf"\g<1>pl-{pid}-{i}", body)
    return body


def rows(src: Path) -> dict[str, dict[str, str]]:
    out = {}
    for pid, (name, tile, ink) in ONE.items():
        svg = (src / "simple-icons" / "icons" / f"{name}.svg").read_text(encoding="utf-8")
        out[pid] = {"v": "0 0 24 24", "b": tile, "c": ink, "s": re.sub(r"^<svg[^>]*>(<title>.*?</title>)?|</svg>\s*$", "", svg)}
    sets = {n: json.loads((src / n / "icons.json").read_text(encoding="utf-8")) for n in {s for s, _, _ in MANY.values()}}
    for pid, (name, icon, tile) in MANY.items():
        i = sets[name]["icons"][icon]
        w, h = (i.get(k, sets[name].get(k, 16)) for k in ("width", "height"))
        out[pid] = {"v": f"0 0 {w} {h}", "b": tile, "s": own_ids(pid, i["body"])}
    return out


if __name__ == "__main__":
    made = rows(Path(sys.argv[1]))
    OUT.write_text(
        "// Made by scripts/plugins_logos.py. Do not edit by hand. v viewBox, b tile colour, c logo colour, s the drawing.\n"
        "// Sources: Simple Icons (CC0; Git logo CC BY 3.0 Jason Long, Godot logo CC BY 4.0 Andrea Calabró), SVG Logos (CC0), VSCode Icons (MIT, Roberto Huertas).\n"
        "// The logos are trademarks of their owners and only show which program a plugin works with.\nexport const BRANDS = {\n"
        + "".join(f" {json.dumps(k)}: {json.dumps(v, ensure_ascii=False)},\n" for k, v in sorted(made.items())) + "};\n", encoding="utf-8")
    print(len(made), "logos,", OUT.stat().st_size // 1024, "KB")
