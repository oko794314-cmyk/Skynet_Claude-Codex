"""The last things the person copied. They live in memory; on disk only when the person turned that on, encrypted for
this Windows account. What a password manager copies never gets here (win.copied)."""

from __future__ import annotations

import base64
import io
import itertools
import json
import threading
import time
from pathlib import Path
from typing import Any

MAX_ITEMS, MAX_CHARS, MAX_PICTURES = 200, 200_000, 20


class Clips:
    def __init__(self, path: Path | None = None) -> None:
        self.path, self.keep = path, False
        self._items: list[dict[str, Any]] = []  # newest first
        self._ids = itertools.count(1)
        self._lock = threading.Lock()

    # ---- kept on disk ----

    def remember(self, on: bool) -> None:
        """Turned on: read what was saved and go on saving. Turned off: the file goes away."""
        if on and not self.keep:
            self._load()
        self.keep = on
        if on:
            self._save()
        elif self.path is not None:
            self.path.unlink(missing_ok=True)

    def _load(self) -> None:
        from ..chatstore import _dpapi

        if self.path is None or not self.path.is_file():
            return
        try:
            old = json.loads(_dpapi(self.path.read_bytes(), True))
        except (OSError, ValueError):
            return  # another Windows account wrote it
        with self._lock:
            have = {x.get("text") for x in self._items}
            self._items += [{**x, "id": next(self._ids)} for x in old if x.get("text") not in have]

    def _save(self) -> None:
        from ..chatstore import _dpapi

        if not self.keep or self.path is None:
            return
        with self._lock:
            words = [{k: x[k] for k in ("kind", "text", "app", "at", "pin")} for x in self._items if x["kind"] == "text"]
        self.path.parent.mkdir(parents=True, exist_ok=True)
        tmp = self.path.with_suffix(".tmp")
        tmp.write_bytes(_dpapi(json.dumps(words, ensure_ascii=False).encode(errors="replace"), False))
        tmp.replace(self.path)

    # ---- the list ----

    def add(self, got: dict[str, Any]) -> dict[str, Any] | None:
        from skynet.tools import base

        item: dict[str, Any] = {"kind": got["kind"], "app": str(got.get("app") or ""), "at": time.time(), "pin": False}
        if got["kind"] == "text":
            text = got["text"]
            if not text.strip() or len(text) > MAX_CHARS or base.redact(text) != text:
                return None  # empty, a whole book, or it looks like a key, a password or a card number
            item["text"] = text
        elif got["kind"] == "files":
            item["files"] = list(got["files"])
        else:
            item["png"] = got["png"]
        with self._lock:
            what = item.get("text"), item.get("files"), item.get("png")
            for x in self._items:
                if (x.get("text"), x.get("files"), x.get("png")) == what:  # copied again: it moves to the top
                    self._items.remove(x)
                    x["at"] = item["at"]
                    item = x
                    break
            else:
                item["id"] = next(self._ids)
            self._items.insert(0, item)
            self._trim()
        self._save()
        return item

    def _trim(self) -> None:
        free = [x for x in self._items if not x["pin"]]
        pictures = [x for x in free if x["kind"] == "image"][MAX_PICTURES:]
        for x in [*free[MAX_ITEMS:], *pictures]:
            if x in self._items:
                self._items.remove(x)

    def get(self, cid: int) -> dict[str, Any] | None:
        with self._lock:
            return next((x for x in self._items if x["id"] == cid), None)

    def find(self, words: str = "", limit: int = 60) -> list[dict[str, Any]]:
        q = words.strip().casefold()
        with self._lock:
            hits = [x for x in self._items if not q or q in self._name(x).casefold() or q in x.get("text", "").casefold()]
        hits.sort(key=lambda x: not x["pin"])  # pinned ones first, the rest stays in order
        return [self._public(x) for x in hits[:limit]]

    def pin(self, cid: int, on: bool) -> bool:
        x = self.get(cid)
        if x:
            x["pin"] = on
            self._save()
        return bool(x)

    def forget(self, cid: int | None = None) -> None:
        """One item, or everything that is not pinned."""
        with self._lock:
            self._items = [x for x in self._items if (x["pin"] if cid is None else x["id"] != cid)]
        self._save()

    @staticmethod
    def _name(x: dict[str, Any]) -> str:
        if x["kind"] == "files":
            names = [Path(p.replace("\\", "/")).name for p in x["files"]]
            return ", ".join(names[:3]) + (f" і ще {len(names) - 3}" if len(names) > 3 else "")
        return "Знімок екрана" if x["kind"] == "image" else " ".join(x["text"][:300].split())

    def _public(self, x: dict[str, Any]) -> dict[str, Any]:
        out = {"id": x["id"], "kind": x["kind"], "name": self._name(x)[:160], "app": x["app"], "at": int(x["at"] * 1000), "pin": x["pin"]}
        if x["kind"] == "image":
            if "thumb" not in x:
                from PIL import Image

                im, buf = Image.open(io.BytesIO(x["png"])), io.BytesIO()
                im.thumbnail((160, 96))
                im.convert("RGB").save(buf, "JPEG", quality=80)
                x["thumb"] = "data:image/jpeg;base64," + base64.b64encode(buf.getvalue()).decode()
            out["thumb"] = x["thumb"]
        return out
