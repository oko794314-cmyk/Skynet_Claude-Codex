from __future__ import annotations

import os
from pathlib import Path
from typing import Any

import pytest

os.environ["SKYNET_ACCOUNT_SERVER"] = ""  # accounts on this machine: tests never touch the real project from home.json

from skynet_core.config import Config
from skynet_core.llm import Reply, ToolCall


class ScriptedLLM:
    """Plays back canned replies in order and records what it was sent."""

    def __init__(self, replies: list[Reply | str]):
        self.replies = [Reply(content=r) if isinstance(r, str) else r for r in replies]
        self.calls: list[dict[str, Any]] = []

    async def chat(self, messages, tools=None) -> Reply:
        self.calls.append({"messages": [dict(m) for m in messages], "tools": tools})
        if not self.replies:
            raise AssertionError("ScriptedLLM ran out of replies")
        return self.replies.pop(0)


def call(name: str, **args: Any) -> Reply:
    return Reply(tool_calls=[ToolCall(id=f"c_{name}", name=name, arguments=args)])


@pytest.fixture(autouse=True)
def _idle_control():
    from skynet_core.control import CONTROL

    CONTROL.reset()
    yield
    CONTROL.reset()


@pytest.fixture(autouse=True)
def _no_voice_download(monkeypatch):
    from skynet_core import own_voice

    def refuse(*_a: Any) -> None:
        raise RuntimeError("tests do not fetch models")

    monkeypatch.setattr(own_voice, "download", refuse)


@pytest.fixture
def cfg(tmp_path: Path) -> Config:
    c = Config(workspace=tmp_path, autonomy="auto", mcp_config=tmp_path / "none.json", max_steps=8, max_retries=2,
               data_dir=None)
    return c


class FakeBackend:
    """A fake Windows desktop: one Notepad window, a foreground title, a lock flag and a focused field."""

    def __init__(self):
        self.log: list = []
        self.fg = "Без назви - Блокнот"
        self.locked = False
        self.password = False
        self.value: str | None = ""       # what the focused field shows (None: it does not say)
        self.type_into_field = True       # False: typed text does not reach the field
        self.wins = [{"title": "Без назви - Блокнот", "rect": [0, 0, 800, 600]}]

    def screenshot(self):
        from PIL import Image

        return Image.new("RGB", (2560, 1440), "navy")

    def screen_size(self):
        return 2560, 1440

    def click(self, x, y, button, clicks):
        self.log.append(("click", x, y, button, clicks))

    def move(self, x, y):
        self.log.append(("move", x, y))

    def scroll(self, amount):
        self.log.append(("scroll", amount))

    def hotkey(self, keys):
        self.log.append(("hotkey", keys))

    def type_text(self, text):
        self.log.append(("type", text))
        if self.type_into_field and self.value is not None:
            self.value += text

    def windows(self):
        return list(self.wins)

    def focus(self, title):
        for w in self.wins:
            if title.lower() in w["title"].lower():
                self.fg = w["title"]
                return w["title"]
        return None

    def elements(self, window):
        return [{"name": "Файл", "type": "MenuItem", "center": [20, 40]}]

    def click_element(self, name, control_type, window):
        self.log.append(("ui_click", name, control_type))
        return name

    def foreground_title(self):
        return self.fg

    def is_locked(self):
        return self.locked

    def focused_is_password(self):
        return self.password

    def focused_value(self):
        return self.value
