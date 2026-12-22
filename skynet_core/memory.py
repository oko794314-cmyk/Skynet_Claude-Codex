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
CREATE TABLE IF NOT EXISTS action_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ts TEXT NOT NULL,
    channel TEXT NOT NULL DEFAULT 'main',
    tool TEXT NOT NULL,
    args TEXT NOT NULL,
    result TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS context_marks (
    channel TEXT PRIMARY KEY,
    start_id INTEGER NOT NULL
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

    def update_fact(self, fact_id: int, text: str) -> bool:
        return self.execute("UPDATE facts SET text = ? WHERE id = ?", (text.strip(), fact_id)).rowcount > 0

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

    def _context_start(self, channel: str) -> int:
        rows = self.query("SELECT start_id FROM context_marks WHERE channel = ?", (channel,))
        return int(rows[0]["start_id"]) if rows else 0

    def recent_messages(self, limit: int = 20, channel: str = "main") -> list[dict[str, str]]:
        """The current chat only: messages after the last "clear context". Older ones stay stored but are not sent to the model."""
        rows = self.query("SELECT role, content FROM messages WHERE channel = ? AND id > ? ORDER BY id DESC LIMIT ?",
                          (channel, self._context_start(channel), limit))
        return [{"role": r["role"], "content": r["content"]} for r in reversed(rows)]

    def clear_context(self, channel: str = "main") -> None:
        """Starts a clean conversation. Stored history, facts, reminders and settings are untouched."""
        last = self.query("SELECT COALESCE(MAX(id), 0) AS m FROM messages")[0]["m"]
        self.execute("INSERT INTO context_marks(channel, start_id) VALUES (?, ?) "
                     "ON CONFLICT(channel) DO UPDATE SET start_id = excluded.start_id", (channel, int(last)))

    def clear_messages(self, channel: str = "main") -> None:
        """Deletes the stored conversation of a channel for good (a separate action from clearing context)."""
        self.execute("DELETE FROM messages WHERE channel = ?", (channel,))

    def stored_messages(self, limit: int = 30, channel: str | None = None) -> list[sqlite3.Row]:
        if channel:
            return self.query("SELECT id, channel, role, content, created FROM messages WHERE channel = ? ORDER BY id DESC LIMIT ?", (channel, limit))
        return self.query("SELECT id, channel, role, content, created FROM messages ORDER BY id DESC LIMIT ?", (limit,))

    def delete_messages(self, ids: list[int]) -> int:
        n = 0
        for i in ids:
            n += self.execute("DELETE FROM messages WHERE id = ?", (int(i),)).rowcount
        return n

    # ---------- action log ----------

    def log_action(self, channel: str, tool: str, args: Any, result: str) -> None:
        self.execute("INSERT INTO action_log(ts, channel, tool, args, result) VALUES (?, ?, ?, ?, ?)",
                     (_now(), channel, tool, json.dumps(args, ensure_ascii=False, default=str)[:600], result[:300]))

    def action_log(self, limit: int = 30) -> list[sqlite3.Row]:
        return self.query("SELECT * FROM action_log ORDER BY id DESC LIMIT ?", (limit,))

    def delete_action_log(self, ids: list[int] | None = None) -> int:
        if ids is None:
            return self.execute("DELETE FROM action_log").rowcount
        return sum(self.execute("DELETE FROM action_log WHERE id = ?", (int(i),)).rowcount for i in ids)

    def delete_all_facts(self) -> int:
        return self.execute("DELETE FROM facts").rowcount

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


def memory_manage_tools(store: Store, clear_chat, channel: str) -> list[Tool]:
    """Look at everything Skynet stores and delete it selectively. Four separate places, four separate actions:
    the current chat (clear_context), long-term facts, stored history and the action log. Schedules and
    settings are never touched by any of these."""
    from datetime import datetime as _dt

    async def clear_context() -> str:
        clear_chat()
        return ("OK: новий чистий чат. Попередні повідомлення й старе резюме більше не передаються моделі. "
                "Факти, нагадування, налаштування й збережена історія лишились.")

    async def memory_view(section: str = "all", limit: int = 20) -> str:
        n = max(1, min(int(limit), 100))
        out: list[str] = []
        if section in ("all", "chat"):
            msgs = store.recent_messages(n, channel)
            out.append(f"ПОТОЧНИЙ ЧАТ ({len(msgs)} повідомлень, їх бачить модель):\n" + ("\n".join(f"  {m['role']}: {m['content'][:120]}" for m in msgs) or "  (порожній)"))
        if section in ("all", "facts"):
            facts = store.facts(n)
            out.append("ДОВГОТРИВАЛІ ФАКТИ:\n" + ("\n".join(f"  [{f['id']}] {f['text']}" for f in facts) or "  (немає)"))
        if section in ("all", "history"):
            rows = store.stored_messages(n)
            out.append("ЗБЕРЕЖЕНА ІСТОРІЯ (усі розмови, не передається моделі після очищення контексту):\n"
                       + ("\n".join(f"  [{r['id']}] {r['created'][:16]} {r['channel']}/{r['role']}: {r['content'][:100]}" for r in rows) or "  (порожньо)"))
        if section in ("all", "log"):
            rows = store.action_log(n)
            out.append("ЖУРНАЛ ДІЙ:\n" + ("\n".join(f"  [{r['id']}] {r['ts'][:16]} {r['tool']} {r['args'][:80]} -> {r['result'][:80]}" for r in rows) or "  (порожньо)"))
        if section in ("all", "schedule"):
            try:
                rem = store.query("SELECT id, due, text FROM reminders WHERE done = 0 ORDER BY due LIMIT ?", (n,))
                ev = store.query("SELECT id, start, title FROM events WHERE status IN ('planned','confirmed') ORDER BY start LIMIT ?", (n,))
                jobs = store.query("SELECT id, run_at, title, status FROM jobs ORDER BY id DESC LIMIT ?", (n,))
            except Exception:  # noqa: BLE001 - tables appear when reminders/plans are in use
                rem = ev = jobs = []
            out.append("ГРАФІК (його «очистити контекст» не чіпає):\n" + (
                "\n".join([*(f"  нагадування [{r['id']}] {r['due']} {r['text'][:60]}" for r in rem),
                           *(f"  подія №{r['id']} {r['start']} {r['title']}" for r in ev),
                           *(f"  задача №{r['id']} {r['run_at']} [{r['status']}] {r['title']}" for r in jobs)]) or "  (порожньо)"))
        return "\n\n".join(out) or "section: all, chat, facts, history, log або schedule"

    async def delete_history(ids: list[int] | None = None, all_in_channel: bool = False) -> str:
        if ids:
            return f"OK: видалено {store.delete_messages([int(i) for i in ids])} повідомлень з історії."
        if all_in_channel:
            store.clear_messages(channel)
            return f"OK: усю збережену історію каналу «{channel}» видалено."
        return "Вкажи ids повідомлень (див. memory_view history) або all_in_channel=true."

    async def delete_all_facts() -> str:
        return f"OK: видалено {store.delete_all_facts()} фактів з довготривалої пам'яті."

    async def delete_action_log(ids: list[int] | None = None) -> str:
        return f"OK: видалено {store.delete_action_log([int(i) for i in ids] if ids else None)} записів журналу."

    always = lambda args: "видалення збережених даних; вони не відновлюються"  # noqa: E731
    section = {"type": "string", "enum": ["all", "chat", "facts", "history", "log", "schedule"]}
    return [
        Tool("clear_context", "«Очисти контекст»: почати чистий чат. Нічого не видаляє зі збереженого (факти, історія, нагадування, налаштування).",
             {"type": "object", "properties": {}}, clear_context, "read", "memory"),
        Tool("memory_view", "Показати, що Скайнет зберігає: поточний чат, довготривалі факти, збережену історію, журнал дій, графік.",
             {"type": "object", "properties": {"section": section, "limit": {"type": "integer"}}}, memory_view, "read", "memory"),
        Tool("delete_history", "ВИДАЛИТИ збережену історію розмов: вибіркові повідомлення за ids або весь канал. Завжди питає дозволу.",
             {"type": "object", "properties": {"ids": {"type": "array", "items": {"type": "integer"}}, "all_in_channel": {"type": "boolean"}}},
             delete_history, "write", "memory", sensitive_if=always),
        Tool("delete_all_facts", "ВИДАЛИТИ всю довготривалу пам'ять (усі факти). Один факт видаляє forget. Завжди питає дозволу.",
             {"type": "object", "properties": {}}, delete_all_facts, "write", "memory", sensitive_if=always),
        Tool("delete_action_log", "ВИДАЛИТИ записи журналу дій: за ids або весь журнал. Завжди питає дозволу.",
             {"type": "object", "properties": {"ids": {"type": "array", "items": {"type": "integer"}}}},
             delete_action_log, "write", "memory", sensitive_if=always),
    ]
