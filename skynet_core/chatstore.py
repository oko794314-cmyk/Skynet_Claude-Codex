"""Conversations of the window, kept in a local database so they survive a cleared or new browser profile.

Each chat is one row. On Windows the content is encrypted with DPAPI (only this Windows account can read it), so the
file holds no readable text. The window sends what changed and what was deleted; it never replaces the whole table.
"""

from __future__ import annotations

import json
import sqlite3
import sys
from contextlib import closing
from pathlib import Path
from typing import Any

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

MAX_CHAT = 4_000_000  # bytes of one conversation


def _dpapi(data: bytes, decrypt: bool) -> bytes:
    if sys.platform != "win32":
        return data
    import ctypes
    from ctypes import wintypes

    class Blob(ctypes.Structure):
        _fields_ = [("size", wintypes.DWORD), ("data", ctypes.POINTER(ctypes.c_char))]

    buf = ctypes.create_string_buffer(data, len(data))
    src, out = Blob(len(data), ctypes.cast(buf, ctypes.POINTER(ctypes.c_char))), Blob()
    fn = ctypes.windll.crypt32.CryptUnprotectData if decrypt else ctypes.windll.crypt32.CryptProtectData
    if not fn(ctypes.byref(src), None, None, None, None, 0, ctypes.byref(out)):
        raise OSError("DPAPI не спрацював")
    try:
        return ctypes.string_at(out.data, out.size)
    finally:
        ctypes.windll.kernel32.LocalFree(out.data)


class ChatStore:
    def __init__(self, path: Path):
        self.path = Path(path)
        self.path.parent.mkdir(parents=True, exist_ok=True)
        with closing(self._db()) as db, db:
            db.execute("CREATE TABLE IF NOT EXISTS chats (id TEXT PRIMARY KEY, at INTEGER NOT NULL, body BLOB NOT NULL)")
            db.execute("CREATE TABLE IF NOT EXISTS state (key TEXT PRIMARY KEY, value BLOB NOT NULL)")

    def _db(self) -> sqlite3.Connection:
        return sqlite3.connect(self.path, timeout=10)

    def all(self) -> list[dict[str, Any]]:
        out = []
        with closing(self._db()) as db:
            for (body,) in db.execute("SELECT body FROM chats ORDER BY at DESC"):
                try:
                    out.append(json.loads(_dpapi(bytes(body), True)))
                except (OSError, ValueError):
                    continue  # written by another Windows account: leave it, do not fail the rest
        return out

    def sync(self, changed: list[dict[str, Any]], deleted: list[str]) -> int:
        with closing(self._db()) as db, db:
            for chat in changed:
                key = str(chat.get("id") or "")
                raw = json.dumps(chat, ensure_ascii=False).encode(errors="replace")  # a title cut in the middle of an emoji
                if key and len(raw) <= MAX_CHAT:
                    db.execute("INSERT OR REPLACE INTO chats(id, at, body) VALUES (?, ?, ?)",
                               (key, int(chat.get("at") or 0), _dpapi(raw, False)))
            db.executemany("DELETE FROM chats WHERE id = ?", [(str(k),) for k in deleted])
            return db.execute("SELECT COUNT(*) FROM chats").fetchone()[0]


    # ---------------- the window's own settings (localStorage mirror) ----------------

    def state(self) -> dict[str, str]:
        out = {}
        with closing(self._db()) as db:
            for key, value in db.execute("SELECT key, value FROM state"):
                try:
                    out[key] = _dpapi(bytes(value), True).decode()
                except (OSError, ValueError):
                    continue
        return out

    def value(self, key: str) -> str:
        """One of them, "" when it is not there."""
        with closing(self._db()) as db:
            row = db.execute("SELECT value FROM state WHERE key = ?", (key,)).fetchone()
        try:
            return _dpapi(bytes(row[0]), True).decode() if row else ""
        except (OSError, ValueError):
            return ""

    def set_state(self, changed: dict[str, str], removed: list[str]) -> None:
        with closing(self._db()) as db, db:
            for key, value in changed.items():
                raw = value.encode()
                if len(raw) <= MAX_CHAT:
                    db.execute("INSERT OR REPLACE INTO state(key, value) VALUES (?, ?)", (key, _dpapi(raw, False)))
            db.executemany("DELETE FROM state WHERE key = ?", [(k,) for k in removed])


class StateIn(BaseModel):
    set: dict[str, str] = {}
    remove: list[str] = []


class SyncIn(BaseModel):
    changed: list[dict[str, Any]] = []
    deleted: list[str] = []


def chats_router(data_dir: Path | None) -> APIRouter:
    router = APIRouter()
    store = ChatStore(Path(data_dir) / "chats.db") if data_dir else None

    def need() -> ChatStore:
        if store is None:
            raise HTTPException(400, {"message": "Ніде зберігати розмови: не задана тека даних"})
        return store

    @router.get("/chats")
    def chats() -> list[dict[str, Any]]:
        return need().all()

    @router.put("/chats")
    def sync(body: SyncIn) -> dict[str, int]:
        return {"saved": need().sync(body.changed, body.deleted)}

    @router.get("/ui-state")
    def ui_state() -> dict[str, str]:
        return need().state()

    @router.put("/ui-state")
    def save_ui_state(body: StateIn) -> dict[str, bool]:
        need().set_state(body.set, body.remove)
        return {"ok": True}

    return router
