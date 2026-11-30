"""Long-term memory in one SQLite file: facts about the person and the conversation between launches."""

from __future__ import annotations

import json
import sqlite3
import threading
from datetime import datetime
from pathlib import Path
from typing import Any

from .tools.base import Tool

SCHEMA = """
CREATE TABLE IF NOT EXISTS facts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    text TEXT NOT NULL,
    created TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    channel TEXT NOT NULL DEFAULT 'main',
    role TEXT NOT NULL,
    content TEXT NOT NULL,
    created TEXT NOT NULL
);
"""


def _now() -> str:
    return datetime.now().isoformat(timespec="seconds")


class Store:
    """Thread-safe SQLite store. Other modules (reminders) add their own tables to the same file."""

    def __init__(self, path: Path):
        self.path = Path(path)
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self.db = sqlite3.connect(self.path, check_same_thread=False)
        self.db.row_factory = sqlite3.Row
        self.lock = threading.Lock()
        self.executescript(SCHEMA)

    def executescript(self, sql: str) -> None:
        with self.lock:
            self.db.executescript(sql)
            self.db.commit()

    def execute(self, sql: str, params: tuple[Any, ...] = ()) -> sqlite3.Cursor:
        with self.lock:
            cur = self.db.execute(sql, params)
            self.db.commit()
            return cur

    def query(self, sql: str, params: tuple[Any, ...] = ()) -> list[sqlite3.Row]:
        with self.lock:
            return self.db.execute(sql, params).fetchall()

    def close(self) -> None:
        with self.lock:
            self.db.close()

    # ---------- facts ----------

    def add_fact(self, text: str) -> int:
        text = text.strip()
        # SQLite lower() ignores Cyrillic, so compare in Python
        for row in self.query("SELECT id, text FROM facts"):
            if row["text"].casefold() == text.casefold():
                return int(row["id"])
        return int(self.execute("INSERT INTO facts(text, created) VALUES (?, ?)", (text, _now())).lastrowid)

    def facts(self, limit: int = 50) -> list[sqlite3.Row]:
        rows = self.query("SELECT id, text, created FROM facts ORDER BY id DESC LIMIT ?", (limit,))
        return list(reversed(rows))

    def search_facts(self, query: str, limit: int = 20) -> list[sqlite3.Row]:
        words = [w for w in query.lower().split() if len(w) > 2] or [query.lower()]
        rows = self.query("SELECT id, text, created FROM facts")
        scored = [(sum(w[:5] in r["text"].lower() for w in words), r) for r in rows]  # crude stem match
        return [r for s, r in sorted(scored, key=lambda x: (-x[0], -x[1]["id"])) if s > 0][:limit]

    def delete_fact(self, fact_id: int) -> bool:
        return self.execute("DELETE FROM facts WHERE id = ?", (fact_id,)).rowcount > 0

    # ---------- conversation ----------

    def add_message(self, role: str, content: str, channel: str = "main") -> None:
        self.execute("INSERT INTO messages(channel, role, content, created) VALUES (?, ?, ?, ?)",
                     (channel, role, content, _now()))

    def recent_messages(self, limit: int = 20, channel: str = "main") -> list[dict[str, str]]:
        rows = self.query("SELECT role, content FROM messages WHERE channel = ? ORDER BY id DESC LIMIT ?", (channel, limit))
        return [{"role": r["role"], "content": r["content"]} for r in reversed(rows)]

    def clear_messages(self, channel: str = "main") -> None:
        self.execute("DELETE FROM messages WHERE channel = ?", (channel,))

    # ---------- for prompts ----------

    def facts_prompt(self) -> str:
        facts = self.facts(40)
        if not facts:
            return ""
        return "Що ти знаєш про користувача (з пам'яті):\n" + "\n".join(f"- [{f['id']}] {f['text']}" for f in facts)


def memory_tools(store: Store) -> list[Tool]:
    async def remember(fact: str) -> str:
        fid = store.add_fact(fact)
        return f"OK: запам'ятав [{fid}] {fact}"

    async def recall(query: str) -> str:
        rows = store.search_facts(query)
        return "\n".join(f"[{r['id']}] {r['text']} ({r['created'][:10]})" for r in rows) or "У пам'яті нічого схожого."

    async def forget(fact_id: int) -> str:
        return "OK: забув." if store.delete_fact(int(fact_id)) else f"Факту [{fact_id}] немає."

    # memory is Skynet's own notebook, so these never ask for permission (risk "read")
    return [
        Tool("remember", "Запам'ятати назавжди факт про користувача чи його справи (ім'я, вподобання, домовленості, шляхи до проєктів).",
             {"type": "object", "properties": {"fact": {"type": "string", "description": "один короткий факт"}}, "required": ["fact"]},
             remember, "read", "memory"),
        Tool("recall", "Пошукати в довгій пам'яті факти за словами.",
             {"type": "object", "properties": {"query": {"type": "string"}}, "required": ["query"]},
             recall, "read", "memory"),
        Tool("forget", "Видалити факт з пам'яті за номером.",
             {"type": "object", "properties": {"fact_id": {"type": "integer"}}, "required": ["fact_id"]},
             forget, "read", "memory"),
    ]


def export_json(store: Store) -> str:
    return json.dumps([dict(r) for r in store.facts(10_000)], ensure_ascii=False, indent=2)
