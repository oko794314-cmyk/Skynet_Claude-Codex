"""The person's own small actions: open something, type a text, press keys, say something to the agent, a sound, a move
of the pet. One action is one step; a chain of steps is a scenario."""

from __future__ import annotations

import os
import re
import time
from pathlib import Path
from typing import Any

from ..control import MODS, NAMED_KEYS
from . import win
from .win import QuickError

KINDS = {"open": 400, "type": 4000, "keys": 60, "agent": 1000, "sound": 80, "pet": 20}  # kind -> longest value
EMPTY = {"open": "Напиши, що відкрити", "type": "Напиши текст", "keys": "Вибери комбінацію", "agent": "Напиши, що сказати агенту",
         "sound": "Вибери звук", "pet": "Вибери рух"}
MOVES = ("dance", "wave", "celebrate", "think", "sleep", "sit", "work",
         "palm", "fish", "dj", "snow", "flip", "float", "sneeze", "sweep")
SOUNDS = ("drum", "fanfare", "bell", "sad", "laser", "coin", "pop")
AUDIO = {".mp3": "audio/mpeg", ".wav": "audio/wav", ".ogg": "audio/ogg", ".m4a": "audio/mp4"}
COLORS = ("#f0b486", "#bba0dc", "#9fcf9b", "#8fc1e3", "#f29a9a", "#ead27a")
MAX, SOUND_BYTES = 24, 10_000_000
FILE = re.compile(r"file:[a-z0-9]{6,24}\.(mp3|wav|ogg|m4a)")
SITE = re.compile(r"(https?://\S+|(?!.*\\)[\w-]+(\.[\w-]+)*\.[a-zа-яіїє]{2,}(:\d+)?([/?#]\S*)?)", re.I)
APP_LINK = re.compile(r"(steam|spotify|discord|tg|viber|ms-settings|mailto|com\.epicgames\.launcher):\S+", re.I)
FILES = (".exe", ".lnk", ".bat", ".cmd", ".txt", ".pdf", ".docx", ".xlsx", ".pptx", ".zip", ".mp3", ".mp4", ".png", ".jpg")
_MOD_VK = {"ctrl": 0x11, "alt": 0x12, "shift": 0x10, "win": 0x5B}


def look(d: dict[str, Any], icon: str, color: str) -> dict[str, str]:
    """A picture and a colour that are safe to put into the page."""
    i, c = str(d.get("icon") or icon), str(d.get("color") or color).lower()
    return {"icon": i if re.fullmatch(r"[a-z0-9-]{1,30}", i) else icon, "color": c if re.fullmatch(r"#[0-9a-f]{6}", c) else color}


def keys_vk(spec: str) -> list[int]:
    """«ctrl+shift+m», «win», «enter» -> the keys to press, in order. ValueError if one of them is unknown."""
    out = []
    for p in str(spec).lower().replace(" ", "").split("+"):
        if p in MODS:
            out.append(_MOD_VK[p])
        elif p in NAMED_KEYS:
            out.append(NAMED_KEYS[p])
        elif len(p) == 1 and p.isascii() and p.isalnum():
            out.append(ord(p.upper()))
        elif re.fullmatch(r"f([1-9]|1\d|2[0-4])", p):
            out.append(0x6F + int(p[1:]))
        else:
            raise ValueError(f"Клавішу «{p}» натиснути не вмію")
    return out


def clean_one(d: Any, n: int = 0) -> dict[str, Any]:
    """ValueError with a sentence for the person."""
    if not isinstance(d, dict):
        raise ValueError("Незрозуміла дія")
    kind, mid = str(d.get("kind") or ""), str(d.get("id") or "")
    if kind not in KINDS or not re.fullmatch(r"[a-z0-9]{1,24}", mid):
        raise ValueError("Незрозуміла дія")
    value = str(d.get("value") or "")
    value = value if kind == "type" else " ".join(value.split())
    if not value.strip():
        raise ValueError(EMPTY[kind])
    if len(value) > KINDS[kind]:
        raise ValueError(f"Задовго, не більше {KINDS[kind]} символів")
    if kind == "keys":
        value = value.lower().replace(" ", "")
        keys_vk(value)
    elif kind == "pet" and value not in MOVES:
        raise ValueError("Такого руху пет не знає")
    elif kind == "sound" and value not in SOUNDS and not FILE.fullmatch(value):
        raise ValueError("Такого звуку немає")
    name = " ".join(str(d.get("name") or "").split())[:40] or "Без назви"
    return {"id": mid, "name": name, **look(d, "star", COLORS[n % len(COLORS)]), "kind": kind, "value": value,
            "menu": bool(d.get("menu", True)), "pet": bool(d.get("pet", False))}


def clean(items: Any) -> list[dict[str, Any]]:
    if not isinstance(items, list) or len(items) > MAX:
        raise ValueError(f"Не більше {MAX} своїх дій")
    out = [clean_one(d, i) for i, d in enumerate(items)]
    if len({d["id"] for d in out}) != len(out):
        raise ValueError("Дві однакові дії")
    return out


# ---- doing it ----

def target(value: str) -> tuple[str, str]:
    """What «Відкрити» means: ("link", address), ("path", file or folder) or ("app", name)."""
    v = os.path.expandvars(value.strip().strip('"'))
    from skynet.tools import files

    if APP_LINK.fullmatch(v):
        return "link", v
    if re.match(r"([a-z]:[\\/]|\\\\|~|/)", v, re.I) or v.lower() in files.SHORTCUTS:
        return "path", v
    if SITE.fullmatch(v) and not v.lower().endswith(FILES):
        return "link", v if "://" in v else f"https://{v}"
    return "app", v


def open_it(value: str) -> None:
    from skynet import winenv
    from skynet.tools import base, files, pc

    how, what = target(value)
    try:
        if how == "link":  # a button of the person's own opens it in the person's own browser
            winenv.shell_open(what)
        elif how == "path":
            files.open_path(what)
        else:
            pc.open_app(what)
    except base.ToolError as e:
        raise QuickError(str(e)[:1].upper() + str(e)[1:]) from None
    except OSError:
        raise QuickError(f"Не вийшло відкрити «{value[:60]}»") from None


def press_keys(spec: str) -> None:
    if not win.IS_WIN:
        raise QuickError("Натискати клавіші можна лише в Windows")
    win._release()  # the fingers may still be on the button's own Ctrl+Alt
    win._keys(*keys_vk(spec))


def type_text(value: str) -> None:
    if not win.IS_WIN:
        raise QuickError("Друкувати можна лише в Windows")
    if not win.paste(win.front()["hwnd"], lambda: win.put_text(value)):
        raise QuickError("Сюди вставити не вийшло. Текст у буфері: Ctrl+V")


def do(d: dict[str, Any]) -> None:
    from skynet.tools import appctl

    kind, value = d["kind"], d["value"]
    if kind == "open":
        open_it(value)
    elif kind == "keys":
        press_keys(value)
    elif kind == "type":
        type_text(value)
    elif kind == "agent":
        appctl.tell("quick.say", {"text": value})
    elif kind == "sound":
        appctl.tell("quick.sound", {"sound": value})
    if kind == "pet" or d["pet"]:
        appctl.tell("quick.pet", {"move": value if kind == "pet" else "celebrate"})


# ---- the person's own sounds ----

def save_sound(folder: Path, name: str, data: bytes) -> str:
    ext = Path(name).suffix.lower()
    if ext not in AUDIO:
        raise QuickError("Підійде mp3, wav, ogg або m4a")
    if not data or len(data) > SOUND_BYTES:
        raise QuickError("Файл має бути до 10 МБ")
    folder.mkdir(parents=True, exist_ok=True)
    made = f"{time.time_ns():x}{ext}"
    (folder / made).write_bytes(data)
    return f"file:{made}"


def sound_file(folder: Path, name: str) -> Path:
    p = folder / name
    if not FILE.fullmatch(f"file:{name}") or not p.is_file():
        raise QuickError("Цього звуку вже немає")
    return p


def tidy(folder: Path, items: list[dict[str, Any]]) -> None:
    """Sound files no action uses any more. A fresh one may belong to an action that is still being filled in."""
    used = {d["value"][5:] for d in items if d["kind"] == "sound" and d["value"].startswith("file:")}
    for p in folder.glob("*") if folder.is_dir() else []:
        if p.name not in used and time.time() - p.stat().st_mtime > 3600:
            p.unlink(missing_ok=True)
