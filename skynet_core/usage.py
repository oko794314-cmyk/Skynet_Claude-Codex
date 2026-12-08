"""How many tokens the models really spent, per day and per model. Filled from every model answer, shown on the
account tab. Stored in <data_dir>/usage.json; nothing is recorded until configure() is called (so tests stay clean)."""

from __future__ import annotations

import json
import logging
import threading
from datetime import date
from pathlib import Path
from typing import Any

log = logging.getLogger(__name__)
_path: Path | None = None
_lock = threading.Lock()


def configure(data_dir: Path | None) -> None:
    global _path
    _path = Path(data_dir) / "usage.json" if data_dir else None


def load() -> dict[str, dict[str, list[int]]]:
    """{"2026-12-06": {"model": [input, output, requests]}}"""
    if _path is None or not _path.exists():
        return {}
    try:
        data = json.loads(_path.read_text(encoding="utf-8"))
        return data if isinstance(data, dict) else {}
    except (OSError, ValueError):
        return {}


def record(model: str, usage: Any, day: date | None = None) -> None:
    if _path is None or usage is None:
        return
    try:
        spent = (int(getattr(usage, "prompt_tokens", 0) or 0), int(getattr(usage, "completion_tokens", 0) or 0))
        with _lock:
            data = load()
            row = data.setdefault((day or date.today()).isoformat(), {}).setdefault(model, [0, 0, 0])
            row[0] += spent[0]
            row[1] += spent[1]
            row[2] += 1
            _path.parent.mkdir(parents=True, exist_ok=True)
            tmp = _path.with_suffix(".tmp")
            tmp.write_text(json.dumps(data), encoding="utf-8")
            tmp.replace(_path)
    except Exception as e:  # noqa: BLE001 - counting must never break an answer
        log.warning("usage not saved: %s", e)


def summary() -> dict[str, Any]:
    days, models = {}, {}
    for day, rows in load().items():
        total = [0, 0, 0]
        for model, row in rows.items():
            m = models.setdefault(model, [0, 0, 0])
            for i in range(3):
                total[i] += row[i]
                m[i] += row[i]
        days[day] = {"input": total[0], "output": total[1], "requests": total[2]}
    return {"days": days, "models": sorted(({"model": k, "input": v[0], "output": v[1], "requests": v[2]}
                                            for k, v in models.items()), key=lambda x: -(x["input"] + x["output"]))}
