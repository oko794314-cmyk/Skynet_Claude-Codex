"""A task the agent has just done, as a command that repeats it without a model.

Only steps that mean the same thing tomorrow are taken: open, play, set, make, move, write into a chat. A task that hangs
on what was on the screen, or on words the model wrote for that one time, is not offered at all: a replay of it would do
something else than the person expects."""

from __future__ import annotations

import re
from collections import OrderedDict
from typing import Any
from urllib.parse import urlsplit

# steps that repeat exactly
REPEAT = {"open_app", "close_app", "open_url", "window", "press_keys", "set_volume", "volume_by", "brightness_by", "media_key", "music", "play_youtube", "play_film",
          "video_fullscreen", "exit_fullscreen", "set_brightness", "open_settings", "lock_pc", "power", "open_path", "make_folder",
          "copy_path", "move_path", "zip_files", "unzip_file", "app_mode", "app_settings", "set_reminder", "notify", "wait",
          "message_send", "save_screenshot", "clipboard", "listen"}
# looking around on the way to the goal: the replay does not need it
LOOK = {"show_picture", "show_links", "ui_elements", "screenshot", "огляд", "list_windows", "find_files", "list_folder", "file_info", "read_file", "system_info",
        "processes", "network_info", "disk_space", "largest_files", "audio_devices", "list_reminders", "list_protocols", "plan", "more_tools",
        "capabilities", "memory_search", "memory_read", "memory_list", "my_taste", "remember", "memory_write", "note", "calculate", "recall_place",
        "show_on_screen", "briefing", "browser_read", "message_draft"}
KEPT = 40
SEARCH = re.compile(r"[/.]search\b|[?&](q|query|search_query|text)=", re.I)


def is_search(step: tuple[str, dict[str, Any]]) -> bool:
    """A page of search results: a look for the thing, not the thing itself."""
    return step[0] == "open_url" and bool(SEARCH.search(str(step[1].get("url", ""))))


def short(step: tuple[str, dict[str, Any]]) -> str:
    """«відкрити Discord», «гучність 30%», «Пакую в zip»."""
    from skynet import modes

    from ..full_engine import label

    if step[0] == "open_app":
        return f"відкрити {step[1].get('name', '')}"[:80]
    if step[0] == "open_url":
        url = str(step[1].get("url", ""))
        return f"відкрити {urlsplit(url if '//' in url else '//' + url).netloc.removeprefix('www.') or url}"[:80]
    if step[0] == "music":  # the player was asked; whether a sound came is not known here
        return f"увімкнути {step[1].get('query') or 'музику'}"[:80] if step[1].get("action", "play") == "play" else "музика"
    said = modes.say(step)
    return (label(step[0])[0] if said == step[0] else said)[:80]


class Recipes:
    def __init__(self) -> None:
        self._all: OrderedDict[str, dict[str, Any]] = OrderedDict()

    def learn(self, run: str, asked: str, did: list[tuple[str, dict[str, Any], bool]]) -> dict[str, Any] | None:
        """After a finished task: {"steps": how many it took, "keep": what the command will do} or None."""
        from skynet.tools import base

        done = [(name, args) for name, args, ok in did if ok]
        keep = [(n, a) for n, a in done if n in REPEAT and not (n == "wait" and set(a) - {"seconds"} and "window" not in a)
                and not (n == "clipboard" and a.get("action") != "set")]
        if any(not is_search(s) and s[0] not in ("wait", "notify") for s in keep):
            keep = [s for s in keep if not is_search(s)]
        if not any(n not in ("wait", "notify") for n, _ in keep):
            return None
        if any(n not in REPEAT | LOOK for n, _ in done):
            return None  # a click by place, a found page, a written text: not the same next time
        if any(n == "press_keys" and not a.get("window") for n, a in keep):
            return None  # keys for whatever window happens to be in front
        if any(base.redact_any(a) != a for _, a in keep):
            return None  # a password or a key does not go into a saved command
        self._all[run] = {"asked": " ".join(asked.split()), "steps": keep}
        while len(self._all) > KEPT:
            self._all.popitem(last=False)
        return {"steps": len(done), "keep": [short(s) for s in keep]}

    def get(self, run: str) -> dict[str, Any] | None:
        return self._all.get(run)


RECIPES = Recipes()
