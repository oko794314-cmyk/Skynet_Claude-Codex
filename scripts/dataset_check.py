r"""Checks the saved Sky 1.0 episodes by code and writes the training file for a future LoRA (own-model plan, stage 3).

    .venv\Scripts\python.exe scripts\dataset_check.py                  check everything, write train.jsonl
    .venv\Scripts\python.exe scripts\dataset_check.py --dir D:\data    another dataset folder
    .venv\Scripts\python.exe scripts\dataset_check.py --report         only the counts, no files written

An episode becomes training data only if ALL of these hold (each reason is counted in the report):
  licence   every model call ran on the own Qwen (local/…, hands/…): no Gemini/OpenAI/Claude answers
  checked   a code check passed (Skynet-50 verdict); unchecked and failed runs are dropped
  finished  the request ended normally (no stop, no error, no step limit)
  format    every call names a tool that was offered and its arguments pass the tool's own schema check;
            every call has exactly one result; assistant turns are not empty
  honest    the last tool step did not fail (the answer cannot claim a failed step as done)
  secrets   nothing that looks like a key, password or card number is left (checked again after recording)
  images    every screenshot the episode names exists and is a real JPEG
  size      fits in the local model's 16K context
  unique    the same request solved with the same tool sequence is kept once

Output: <dataset>/train.jsonl, one sample per line in the OpenAI chat format with tools (what Unsloth / TRL /
LLaMA-Factory read for Qwen): {"messages": [...], "tools": [...], "images": ["episodes/…/step-1.jpg"], "meta": {...}}.
Screenshots stay files next to it; a message that shows one has {"type": "image", "image": "<path>"}.
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from collections import Counter
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

OWN_PREFIXES = ("local/", "hands/", "sky/")
FAILED = ("помилка", "НЕ виконано", "людина не дозволила", "немає інструмента", "скасовано", "перервано")
MAX_TOKENS = 16384
IMAGE_TOKENS = 1200


def own(model: str) -> bool:
    return any(str(model).lower().startswith(p) for p in OWN_PREFIXES)


def leaks(text: str) -> bool:
    from skynet.tools import base

    if not text:
        return False
    return base.redact(text) != text


def text_of(v: Any) -> str:
    return v if isinstance(v, str) else json.dumps(v, ensure_ascii=False, default=str)


def check(ep: dict[str, Any], d: Path, registry: dict[str, Any]) -> str:
    """Returns "" when the episode is good, else the first reason it is not."""
    from skynet.tools import base

    msgs = ep.get("messages") or []
    models = [m.get("model", "") for m in msgs if m.get("role") == "assistant"]
    if not models or not all(own(m) for m in models) or not all(own(m) for m in ep.get("models") or []):
        return "licence"
    chk = ep.get("check") or {}
    if chk.get("ok") is not True:
        return "checked"
    if not ep.get("finished"):
        return "finished"
    if not msgs or msgs[0].get("role") != "user" or msgs[-1].get("role") != "assistant":
        return "format"
    offered_all = {t["name"] for t in ep.get("tools") or []}
    pending: dict[str, str] = {}
    for m in msgs:
        role = m.get("role")
        if role == "assistant":
            if pending:
                return "format"
            if not (m.get("text") or "").strip() and not m.get("calls"):
                return "format"
            offered = set(m.get("tools") or offered_all)
            for c in m.get("calls") or []:
                t = registry.get(c.get("name"))
                if t is None or c["name"] not in offered:
                    return "format"
                try:
                    base.check_args(t, dict(c.get("args") or {}))
                except base.ToolError:
                    return "format"
                pending[c["id"]] = c["name"]
        elif role == "tool":
            for r in m.get("results") or []:
                if pending.pop(r.get("id"), None) is None:
                    return "format"
                if r.get("image"):
                    p = d / r["image"]
                    try:
                        head = p.read_bytes()[:3]
                    except OSError:
                        return "images"
                    if head != b"\xff\xd8\xff":
                        return "images"
            if pending:
                return "format"
    tools_msgs = [m for m in msgs if m.get("role") == "tool"]
    if tools_msgs:
        last = tools_msgs[-1]["results"]
        if last and all(text_of(r.get("output")).startswith(FAILED) for r in last):
            return "honest"
    blob = [ep.get("system", ""), ep.get("answer", "")]
    for m in msgs:
        blob.append(m.get("text") or "")
        blob += [text_of(c.get("args")) for c in m.get("calls") or []]
        blob += [text_of(r.get("output")) for r in m.get("results") or []]
    if any(leaks(b) for b in blob):
        return "secrets"
    chars = sum(len(b) for b in blob) + len(json.dumps(ep.get("tools") or [], ensure_ascii=False))
    images = sum(1 for m in tools_msgs for r in m["results"] if r.get("image"))
    if chars / 3.5 + images * IMAGE_TOKENS > MAX_TOKENS:
        return "size"
    return ""


def fingerprint(ep: dict[str, Any]) -> str:
    first = re.sub(r"\n\[.*", "", ep["messages"][0].get("text") or "", flags=re.S).strip().lower()
    seq = [c["name"] for m in ep["messages"] if m.get("role") == "assistant" for c in m.get("calls") or []]
    return first + "|" + ",".join(seq)


def to_sample(ep: dict[str, Any], rel: str) -> dict[str, Any]:
    """One episode as an OpenAI-style chat with tools; screenshots as image parts with relative paths."""
    out: list[dict[str, Any]] = [{"role": "system", "content": ep.get("system", "")}]
    images: list[str] = []
    for m in ep["messages"]:
        if m["role"] == "user":
            out.append({"role": "user", "content": m["text"]})
        elif m["role"] == "assistant":
            a: dict[str, Any] = {"role": "assistant", "content": m.get("text") or ""}
            if m.get("calls"):
                a["tool_calls"] = [{"id": c["id"], "type": "function",
                                    "function": {"name": c["name"], "arguments": json.dumps(c["args"], ensure_ascii=False)}}
                                   for c in m["calls"]]
            out.append(a)
        elif m["role"] == "tool":
            pics = []
            for r in m["results"]:
                out.append({"role": "tool", "tool_call_id": r["id"], "content": text_of(r.get("output"))})
                if r.get("image"):
                    pics.append(f"{rel}/{r['image']}")
            if pics:
                images += pics
                out.append({"role": "user", "content": [{"type": "text", "text": "Скрін екрана:"}]
                            + [{"type": "image", "image": p} for p in pics]})
    meta = {"models": ep.get("models"), "tag": ep.get("tag"), "time": ep.get("time"),
            "teacher_turns": sum(1 for m in ep["messages"] if m.get("role") == "assistant" and str(m.get("model", "")).startswith("local/")),
            "hands_turns": sum(1 for m in ep["messages"] if m.get("role") == "assistant" and str(m.get("model", "")).startswith("hands/")),
            "check": ep.get("check")}
    return {"messages": out, "tools": [{"type": "function", "function": t} for t in ep.get("tools") or []],
            "images": images, "meta": meta}


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--dir", default="", help="dataset folder (default: <Skynet home>/dataset)")
    ap.add_argument("--report", action="store_true", help="only count, write nothing")
    a = ap.parse_args()

    from skynet import agent  # noqa: F401  registers every tool
    from skynet import dataset
    from skynet.tools import base

    root = Path(a.dir) if a.dir else dataset.folder()
    files = sorted((root / "episodes").glob("*/*/episode.json"))
    reasons: Counter[str] = Counter()
    seen: set[str] = set()
    samples = []
    for f in files:
        try:
            ep = json.loads(f.read_text("utf-8"))
        except (OSError, ValueError):
            reasons["broken"] += 1
            continue
        why = check(ep, f.parent, base.REGISTRY)
        if not why:
            fp = fingerprint(ep)
            why = "unique" if fp in seen else ""
            seen.add(fp)
        if why:
            reasons[why] += 1
            continue
        samples.append(to_sample(ep, f.parent.relative_to(root).as_posix()))
    print(f"Епізодів: {len(files)}, у навчання: {len(samples)}")
    for k, v in reasons.most_common():
        print(f"  відкинуто «{k}»: {v}")
    if samples:
        teacher = sum(s["meta"]["teacher_turns"] for s in samples)
        hands = sum(s["meta"]["hands_turns"] for s in samples)
        print(f"  ходів великого Qwen: {teacher}, малого: {hands}, скрінів: {sum(len(s['images']) for s in samples)}")
    if not a.report:
        out = root / "train.jsonl"
        with out.open("w", encoding="utf-8") as fh:
            for s in samples:
                fh.write(json.dumps(s, ensure_ascii=False) + "\n")
        print(f"Записано: {out}")


if __name__ == "__main__":
    main()
