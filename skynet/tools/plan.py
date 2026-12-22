"""The plan of the running task: written down by the model, shown in the window, checked by the loop before «готово»."""
from __future__ import annotations

from typing import Any

from .base import FREE, Context, ToolError, tool, section

section(__name__, "memory")


@tool("plan", "План задачі з 3+ кроків: steps на початку, далі done=[номери зробленого], drop=[номери, що неможливі].",
      {"steps": {"type": "array", "items": {"type": "string"}, "maxItems": 20},
       "done": {"type": "array", "items": {"type": "integer"}}, "drop": {"type": "array", "items": {"type": "integer"}}},
      [], level=FREE, timeout=5)
async def plan(ctx: Context, steps: list | None = None, done: list | None = None, drop: list | None = None) -> str:
    p: list[dict[str, Any]] = ctx.extra.setdefault("plan", [])
    if steps:
        old = {x["text"]: x["state"] for x in p}
        p[:] = [{"text": s.strip()[:160], "state": old.get(s.strip()[:160], "todo")} for s in steps if s.strip()]
    if not p:
        raise ToolError("плану ще немає: дай steps")
    for nums, state in ((done, "done"), (drop, "dropped")):
        for n in nums or []:
            if not 1 <= n <= len(p):
                raise ToolError(f"у плані {len(p)} кроків, номера {n} немає")
            p[n - 1]["state"] = state
    if ctx.emit:
        await ctx.emit({"type": "plan", "plan": [dict(x) for x in p]})
    mark = {"done": "✓", "dropped": "✗", "todo": "○"}
    return "\n".join(f"{i}. {mark[x['state']]} {x['text']}" for i, x in enumerate(p, 1))


def unfinished(p: list[dict[str, Any]]) -> list[str]:
    return [f"{i}. {x['text']}" for i, x in enumerate(p, 1) if x["state"] == "todo"]
