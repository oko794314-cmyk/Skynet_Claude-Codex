"""Training data for Sky 1.0 (own-model plan, stage 3): whole episodes of the own Qwen models, saved as they happen.

An episode = one request: the system prompt, the tools offered, every model turn (which Qwen, thinking on/off, its
tool calls), every tool result and the screenshots the model saw. It is written only when every model call of the
request ran on Svat's own machines (local/…, hands/…, sky/1.0): answers of Gemini, OpenAI, Claude and other cloud
models are never saved, because their terms forbid training a competing model on them.

Where: <Skynet home>/dataset/episodes/YYYY-MM-DD/<id>/episode.json + step-N.jpg (SKYNET_DATASET_DIR overrides).
Config "dataset": "bench" (default, only Skynet-50 runs, which are checked by code), "all" (normal use too), "off".
A saved episode is not training data yet: scripts/dataset_check.py keeps only those a code check passed and that
pass every format and safety check, and writes the training file.
"""
from __future__ import annotations

import json
import os
import uuid
from datetime import datetime
from pathlib import Path
from typing import Any

from . import config, llm
from .tools import base

VERSION = 1


def folder() -> Path:
    p = Path(os.environ["SKYNET_DATASET_DIR"]) if os.environ.get("SKYNET_DATASET_DIR") else config.home() / "dataset"
    p.mkdir(parents=True, exist_ok=True)
    return p


class Recorder:
    def __init__(self, cfg: dict[str, Any], tag: str = ""):
        mode = str(cfg.get("dataset", "bench"))
        self.on = mode == "all" or (mode == "bench" and tag.startswith("bench"))
        self.tag = tag
        self.system = ""
        self.tools: dict[str, dict[str, Any]] = {}
        self.messages: list[dict[str, Any]] = []
        self.images: list[bytes] = []
        self.models: list[str] = []

    def user(self, text: str) -> None:
        if self.on:
            self.messages.append({"role": "user", "text": base.redact(text)})

    def assistant(self, turn: Any, model: str, system: str, tools: list[dict[str, Any]], thinking: str | None,
                  why: str = "") -> None:
        if not self.on:
            return
        self.models.append(model)
        self.system = system
        for t in tools:
            self.tools.setdefault(t["name"], t)
        self.messages.append({"role": "assistant", "model": model, "thinking": thinking or "", "why": why,
                              "text": base.redact(turn.text or ""),
                              "calls": [{"id": c["id"], "name": c["name"], "args": base.redact_any(c["args"])}
                                        for c in turn.calls],
                              "tools": [t["name"] for t in tools]})

    def tool(self, results: list[dict[str, Any]]) -> None:
        if not self.on:
            return
        out = []
        for r in results:
            item = {"id": r["id"], "name": r["name"], "output": base.redact_any(r.get("output"))}
            if r.get("image"):
                self.images.append(r["image"])
                item["image"] = f"step-{len(self.images)}.jpg"
            out.append(item)
        self.messages.append({"role": "tool", "results": out})

    def own_only(self) -> bool:
        return bool(self.models) and all(llm.is_own(m) for m in self.models)

    def save(self, answer: str, finished: bool) -> Path | None:
        """Writes the episode; None when recording is off or any call went to a cloud model."""
        if not self.on or not self.own_only():
            return None
        d = folder() / "episodes" / f"{datetime.now():%Y-%m-%d}" / f"{datetime.now():%H%M%S}-{uuid.uuid4().hex[:6]}"
        try:
            d.mkdir(parents=True, exist_ok=True)
            for i, img in enumerate(self.images, 1):
                (d / f"step-{i}.jpg").write_bytes(img)
            ep = {"v": VERSION, "time": datetime.now().isoformat(timespec="seconds"), "tag": self.tag,
                  "models": sorted(set(self.models)), "finished": finished, "answer": base.redact(answer or ""),
                  "system": base.redact(self.system), "tools": list(self.tools.values()), "messages": self.messages,
                  "check": None}
            (d / "episode.json").write_text(json.dumps(ep, ensure_ascii=False, indent=1, default=str), "utf-8")
        except OSError:
            return None
        return d


def verdict(path: Path | None, ok: bool, **info: Any) -> None:
    """Result of a code check (Skynet-50) for a saved episode: only checked successes become training data."""
    if not path:
        return
    f = Path(path) / "episode.json"
    try:
        ep = json.loads(f.read_text("utf-8"))
        ep["check"] = {"ok": bool(ok), "by": "code", **info}
        f.write_text(json.dumps(ep, ensure_ascii=False, indent=1, default=str), "utf-8")
    except (OSError, ValueError):
        pass
