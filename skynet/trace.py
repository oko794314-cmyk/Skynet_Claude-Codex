"""Where the time of each request goes: one JSON line per request in <home>/traces/YYYY-MM-DD.jsonl.

Stage 0 of the own-model plan: measure before changing anything. Recorded passively from the events the agent already
emits, so normal use is measured too. Per request: route, every model call (wall time, first token, tokens, and from
llama-server: prompt tokens actually computed vs taken from cache, prefill ms, decode ms, images sent), every tool step
(ms), every auto-look (settle ms + capture ms). No screenshots, no tool results, no keys; the request text is cut and
passed through the secret filter. Turn off with "trace": false in config.json. Read with scripts/trace_report.py.
"""
from __future__ import annotations

import json
import re
import time
from datetime import datetime
from pathlib import Path
from typing import Any, Awaitable, Callable

from . import config

# what was asked of these says why they failed, and is no more than the request itself
SHOWN = {"window", "music", "playlist", "open_app", "set_volume", "volume_by", "media_key"}
Emit = Callable[[dict[str, Any]], Awaitable[None]]


def folder() -> Path:
    import os

    p = Path(os.environ["SKYNET_TRACE_DIR"]) if os.environ.get("SKYNET_TRACE_DIR") else config.home() / "traces"
    p.mkdir(parents=True, exist_ok=True)
    return p


class Trace:
    def __init__(self, text: str, tag: str = ""):
        from .tools import base

        self.rec: dict[str, Any] = {"t": datetime.now().isoformat(timespec="seconds"),
                                    "text": base.redact(text)[:120], "route": "модель", "model": [], "steps": [],
                                    "looks": []}
        if tag:
            self.rec["tag"] = tag
        self.args: dict[str, str] = {}
        self.t0 = time.perf_counter()

    def wrap(self, emit: Emit) -> Emit:
        async def out(ev: dict[str, Any]) -> None:
            try:
                self.see(ev)
            except Exception:  # noqa: BLE001  measuring never breaks a task
                pass
            await emit(ev)
        return out

    def see(self, ev: dict[str, Any]) -> None:
        k = ev.get("type")
        r = self.rec
        if k == "route":
            r["route"] = ev.get("how", "")
        elif k == "model_done":
            m = {"model": ev.get("model"), "ms": ev.get("ms"), "first_ms": ev.get("first_ms"),
                 "calls": ev.get("calls") or []}
            m.update(ev.get("usage") or {})
            for k2 in ("thinking", "why", "dropped"):  # Sky 1.0: which Qwen and why; local thinking on/off
                if ev.get(k2):
                    m[k2] = ev[k2]
            r["model"].append(m)
        elif k == "step" and ev.get("tool") in SHOWN:
            self.args[str(ev.get("id"))] = self.short(json.dumps(ev.get("args") or {}, ensure_ascii=False))
        elif k == "step_done":
            if ev.get("tool") == "огляд":
                r["looks"].append({k2: ev.get(k2) for k2 in ("ms", "settle_ms", "capture_ms", "mode", "ok")})
            else:
                step = {"tool": ev.get("tool"), "ok": ev.get("ok"), "ms": ev.get("ms"), "wait_ms": ev.get("wait_ms", 0)}
                if not ev.get("ok"):  # why it failed: without this a broken tool could not be explained afterwards
                    step["why"] = self.short(ev.get("result"))
                if str(ev.get("id")) in self.args:
                    step["args"] = self.args.pop(str(ev.get("id")))
                r["steps"].append(step)
        elif k == "model_failed":
            r.setdefault("failed", []).append({"model": ev.get("model"), "ms": ev.get("ms"), "why": self.short(ev.get("why"))})
        elif k in ("error", "stopped"):
            r["end"] = k

    @staticmethod
    def short(text: Any) -> str:
        from .tools import base

        return re.sub(r"https?://\S+|«[^»]*»", "…", base.redact(str(text or "")))[:160]  # the reason, not the person's words

    def finish(self, answer: str = "", finished: bool = True) -> dict[str, Any]:
        r = self.rec
        r["ms"] = int((time.perf_counter() - self.t0) * 1000)
        r.setdefault("end", "ok" if finished else "unfinished")
        r["answer_len"] = len(answer or "")
        m = r["model"]
        r["sum"] = {
            "model_ms": sum(x.get("ms") or 0 for x in m),
            "prefill_ms": int(sum(x.get("prompt_ms") or 0 for x in m)),
            "decode_ms": int(sum(x.get("predicted_ms") or 0 for x in m)),
            "tools_ms": sum((s.get("ms") or 0) - (s.get("wait_ms") or 0) for s in r["steps"]),
            "approve_ms": sum(s.get("wait_ms") or 0 for s in r["steps"]),
            "look_ms": sum(x.get("ms") or 0 for x in r["looks"]),
            "model_calls": len(m),
            "images": sum(x.get("images") or 0 for x in m),
        }
        return r

    def save(self, cfg: dict[str, Any] | None = None) -> None:
        if cfg is not None and cfg.get("trace") is False:
            return
        try:
            with (folder() / f"{datetime.now():%Y-%m-%d}.jsonl").open("a", encoding="utf-8") as f:
                f.write(json.dumps(self.rec, ensure_ascii=False) + "\n")
        except OSError:
            pass


def read(days: int = 7, tag: str | None = None) -> list[dict[str, Any]]:
    """Records of the last `days` days (oldest first); tag filters bench runs from normal use."""
    files = sorted(folder().glob("*.jsonl"))[-days:]
    out = []
    for f in files:
        for line in f.read_text("utf-8", errors="ignore").splitlines():
            try:
                rec = json.loads(line)
            except ValueError:
                continue
            if tag is None or rec.get("tag", "") == tag:
                out.append(rec)
    return out
