"""Sky 1.0: Svat's own model, built from two Qwen models on his own machines.

    hands  small Qwen (Qwen3.5-4B, PC GTX 1650, llama.cpp :8081)   routine steps: click, type, read the result, answer
    brain  big Qwen (Qwen4-35B-A3B, the laptop)                    plans, failures, anything the hands get wrong

The agent asks `Pilot.choose` before every model call. The rules are plain code (no extra model call):
  - the first step of a screen or multi-step task is a plan: brain, thinking on;
  - right after a failed step (error, refused, «НЕ виконано»): brain, thinking on;
  - the hands answered with a tool that does not exist or wrong arguments: that answer is dropped and the brain
    does the same step;
  - the hands server is down or too slow: brain for the rest of the request;
  - everything else: hands, thinking off.
Each choice is reported as a note and lands in the trace (model name per call), so Skynet-50 shows how often the
small model was enough. Training data for a future LoRA on the hands comes from these runs (skynet/dataset.py).
"""
from __future__ import annotations

import time
from typing import Any

from .tools import base

FAILED = ("помилка", "НЕ виконано", "людина не дозволила", "немає інструмента")
# Words that mean «several steps»: plan first.
MULTI = ("і потім", ", потім", "а потім", "після цього", "спочатку", "по черзі", "кожн", "всі ", "усі ", "знайди і",
         " і запиши", " і збережи", " і відправ", " і скажи", " і порахуй", " і закрий", " і надрукуй", " і натисни")


def last_failed(history: list[dict[str, Any]]) -> bool:
    """Did any result of the newest tool step fail?"""
    for m in reversed(history):
        if m["role"] == "user":
            return False
        if m["role"] == "tool":
            return any(isinstance(r.get("output"), str) and r["output"].startswith(FAILED) for r in m["results"])
    return False


def first_step(history: list[dict[str, Any]]) -> bool:
    """No model answer yet for the newest request (a dropped or failed call does not count)."""
    return bool(history) and history[-1]["role"] == "user"


def is_plan_step(text: str, groups: set[str]) -> bool:
    low = (text or "").lower()
    return "mouse" in groups or any(w in low for w in MULTI) or len(low) > 160


def bad_calls(calls: list[dict[str, Any]], allowed: set[str]) -> str:
    """Why a set of tool calls cannot run as written ("" when they can): unknown tool or wrong arguments."""
    for c in calls:
        t = base.REGISTRY.get(c.get("name", ""))
        if t is None or c.get("name") not in allowed:
            return f"немає інструмента {c.get('name')}"
        try:
            base.check_args(t, dict(c.get("args") or {}))
        except base.ToolError as e:
            return f"{c['name']}: {str(e)[:80]}"
    return ""


HANDS_RETRY_S = 300  # after the small model failed to answer, ask it again only after 5 minutes
_hands_down_at = 0.0


class Pilot:
    def __init__(self, cfg: dict[str, Any]):
        self.hands = "hands/" + str(cfg.get("sky_hands_model") or "qwen3.5-4b")
        self.brain = "local/" + str(cfg.get("sky_brain_model") or "qwen4-35b")
        self.think = cfg.get("local_screen_thinking") or "medium"
        self.hands_ok = time.monotonic() - _hands_down_at > HANDS_RETRY_S or not _hands_down_at
        self.retry_on_brain = ""  # set when the hands' last answer was dropped
        self.counts = {"hands": 0, "brain": 0}

    def choose(self, step: int, text: str, groups: set[str], history: list[dict[str, Any]]) -> tuple[str, str | None, str]:
        """(model, thinking level, why) for the next model call."""
        thinking: str | None = self.think
        if self.retry_on_brain:
            why, self.retry_on_brain = self.retry_on_brain, ""
        elif first_step(history) and is_plan_step(text, groups):
            why = "план"
        elif last_failed(history):
            why = "крок не вдався"
        elif not self.hands_ok:
            why, thinking = "руки недоступні", None
        else:
            self.counts["hands"] += 1
            return self.hands, None, ""
        self.counts["brain"] += 1
        return self.brain, thinking, why

    def reject(self, turn: Any, allowed: set[str]) -> str:
        """Checks the hands' answer. Returns why it is dropped ("" = keep it); the brain then does the step."""
        if not turn.calls and not (turn.text or "").strip():
            why = "руки дали порожню відповідь"
        else:
            why = bad_calls(turn.calls, allowed)
        if why:
            self.retry_on_brain = why
        return why

    def hands_down(self, err: str) -> None:
        global _hands_down_at
        self.hands_ok = False
        _hands_down_at = time.monotonic()
