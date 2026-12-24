"""Saved recordings: the words, their times and the summary. Two small files for each, in <data>/records:
<id>.json what it is and its summary, <id>.jsonl one line per phrase, written at once so a crash loses nothing."""

from __future__ import annotations

import json
import re
import time
from datetime import datetime
from pathlib import Path
from typing import Any

ID = re.compile(r"^r\d{8}-\d{6}(-\d+)?$")
WHO = {"me": "Я", "them": "Вони"}


def clock(sec: float) -> str:
    s = max(0, int(sec))
    return f"{s // 3600}:{s % 3600 // 60:02}:{s % 60:02}" if s >= 3600 else f"{s // 60}:{s % 60:02}"


class Library:
    def __init__(self, folder: Path) -> None:
        self.folder = folder

    def _meta(self, rid: str) -> Path:
        if not ID.match(rid):
            raise KeyError(rid)
        return self.folder / f"{rid}.json"

    def create(self, kind: str, title: str, source: str = "") -> dict[str, Any]:
        self.folder.mkdir(parents=True, exist_ok=True)
        base = rid = datetime.now().strftime("r%Y%m%d-%H%M%S")
        n = 1
        while self._meta(rid).exists():
            n += 1
            rid = f"{base}-{n}"
        rec = {"id": rid, "kind": kind, "title": title[:120], "source": source[:300], "at": int(time.time() * 1000), "seconds": 0,
               "state": "live", "error": "", "summary": None}
        self._save(rec)
        return rec

    def _save(self, rec: dict[str, Any]) -> None:
        path = self._meta(rec["id"])
        tmp = path.with_suffix(".tmp")
        tmp.write_text(json.dumps(rec, ensure_ascii=False), encoding="utf-8")
        tmp.replace(path)

    def get(self, rid: str) -> dict[str, Any]:
        path = self._meta(rid)
        if not path.is_file():
            raise KeyError(rid)
        return json.loads(path.read_text(encoding="utf-8"))

    def change(self, rid: str, **new: Any) -> dict[str, Any]:
        rec = {**self.get(rid), **new}
        self._save(rec)
        return rec

    def add(self, rid: str, line: dict[str, Any]) -> None:
        with self._meta(rid).with_suffix(".jsonl").open("a", encoding="utf-8") as f:
            f.write(json.dumps(line, ensure_ascii=False) + "\n")

    def lines(self, rid: str) -> list[dict[str, Any]]:
        path = self._meta(rid).with_suffix(".jsonl")
        out = []
        for row in path.read_text(encoding="utf-8").splitlines() if path.is_file() else []:
            try:
                out.append(json.loads(row))
            except ValueError:  # the last line of a recording cut by a power failure
                continue
        return sorted(out, key=lambda x: x.get("at", 0))

    def list(self) -> list[dict[str, Any]]:
        out = []
        for p in self.folder.glob("r*.json") if self.folder.is_dir() else []:
            try:
                out.append(json.loads(p.read_text(encoding="utf-8")))
            except (OSError, ValueError):
                continue
        return sorted(out, key=lambda r: -r.get("at", 0))

    def delete(self, rid: str) -> None:
        meta = self._meta(rid)
        meta.with_suffix(".jsonl").unlink(missing_ok=True)
        meta.unlink(missing_ok=True)

    def text(self, rid: str) -> str:
        """The transcript as people read it: time, who, words."""
        rows = []
        for x in self.lines(rid):
            who = WHO.get(x.get("who", ""), x.get("who", ""))
            rows.append(f"[{clock(x.get('at', 0))}] {who + ': ' if who else ''}{x['text']}")
        return "\n".join(rows)

    def find(self, words: str, limit: int = 3) -> list[dict[str, Any]]:
        """Recordings that mention these words, the best first; no words: the newest."""
        want = {w[:5] for w in re.findall(r"\w{3,}", words.casefold())}
        rows = self.list()
        if not want:
            return rows[:limit]
        scored = []
        for r in rows:
            text = (r["title"] + " " + json.dumps(r.get("summary") or "", ensure_ascii=False) + " " + self.text(r["id"])).casefold()
            hit = sum(w in text for w in want)
            if hit:
                scored.append((hit / len(want), r["at"], r))
        return [r for *_, r in sorted(scored, key=lambda x: (-x[0], -x[1]))[:limit]]
