from __future__ import annotations

from pathlib import Path
from typing import Any

import pytest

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


@pytest.fixture
def cfg(tmp_path: Path) -> Config:
    c = Config(workspace=tmp_path, autonomy="auto", mcp_config=tmp_path / "none.json", max_steps=8, max_retries=2,
               data_dir=None)
    return c
