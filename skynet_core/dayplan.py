"""The person's day plan: one store for the window («Ранок») and for the agent.

Timed items are rows of `reminders`, untimed ones are rows of `ui_tasks`; ids are `r12` / `t7`, as in the window.
A repeating item is ticked per day, and every occurrence is announced once, even across restarts."""
from __future__ import annotations

import threading
from datetime import date, datetime, timedelta
from typing import Any

from .memory import Store
from .reminders import FMT, REPEATS, SCHEMA as REMINDERS_SCHEMA

SCHEMA = """
CREATE TABLE IF NOT EXISTS ui_tasks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    day TEXT NOT NULL,
    notes TEXT NOT NULL DEFAULT '',
    done INTEGER NOT NULL DEFAULT 0,
    created TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS plan_done (id INTEGER NOT NULL, day TEXT NOT NULL, PRIMARY KEY (id, day));
CREATE TABLE IF NOT EXISTS plan_fired (id INTEGER NOT NULL, at TEXT NOT NULL, PRIMARY KEY (id, at));
"""
_lock = threading.Lock()


def occurs(due: datetime, repeat: str, day: date) -> bool:
    """Does an item that starts at `due` fall on this day?"""
    if day <= due.date() or not repeat:
        return day == due.date()
    if repeat == "weekdays":
        return day.weekday() < 5
    if repeat == "weekly":
        return day.weekday() == due.weekday()
    if repeat == "monthly":
        return day.day == min(due.day, 28)
    return True  # daily, hourly


def last_occurrence(due: datetime, repeat: str, now: datetime) -> datetime | None:
    """The latest moment not after `now` when this item was due."""
    if due > now:
        return None
    if repeat == "hourly":
        return due + timedelta(hours=int((now - due).total_seconds() // 3600))
    day = now.date()
    while day >= due.date():
        at = datetime.combine(day, due.time())
        if at <= now and occurs(due, repeat, day):
            return at
        day -= timedelta(days=1)
    return None


class DayPlan:
    def __init__(self, store: Store, now: datetime | None = None) -> None:
        self.store = store
        fresh = not store.query("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'plan_fired'")
        store.executescript(REMINDERS_SCHEMA + SCHEMA)
        if fresh:  # what was due before this version must not ring all at once on the first start
            self.take_due(now)

    # ---- reading ----

    def _timed(self, r: Any) -> dict[str, Any]:
        due = datetime.strptime(r["due"], FMT)
        return {"id": f"r{r['id']}", "title": r["text"], "due": due, "day": due.date().isoformat(), "time": due.strftime("%H:%M"),
                "repeat": r["repeat"], "done": bool(r["done"]), "created": r["created"], "run_task": bool(r["run_task"]), "notes": "",
                "done_days": [x["day"] for x in self.store.query("SELECT day FROM plan_done WHERE id = ? ORDER BY day", (r["id"],))]
                if r["repeat"] else []}

    @staticmethod
    def _todo(t: Any) -> dict[str, Any]:
        return {"id": f"t{t['id']}", "title": t["title"], "due": None, "day": t["day"], "time": "", "repeat": "",
                "done": bool(t["done"]), "created": t["created"], "run_task": False, "notes": t["notes"], "done_days": []}

    def all(self, include_done: bool = True, days: int = 31) -> list[dict[str, Any]]:
        cut = (date.today() - timedelta(days=days)).isoformat()
        where = ("WHERE done = 0 OR {} >= ?", (cut,)) if include_done else ("WHERE done = 0", ())
        timed = self.store.query(f"SELECT * FROM reminders {where[0].format('due')} ORDER BY due", where[1])
        todo = self.store.query(f"SELECT * FROM ui_tasks {where[0].format('day')} ORDER BY day, id", where[1])
        return [*map(self._timed, timed), *map(self._todo, todo)]

    def of(self, day: date) -> list[dict[str, Any]]:
        """The items of one day, by time; `done` is about that day."""
        key, out = day.isoformat(), []
        for i in self.all():
            if i["day"] == key or (i["due"] and occurs(i["due"], i["repeat"], day)):
                out.append({**i, "done": i["done"] or key in i["done_days"]})
        return sorted(out, key=lambda x: (x["time"] or "99", x["title"]))

    def get(self, pid: str) -> dict[str, Any] | None:
        kind, n = pid[:1], pid[1:]
        if kind not in ("r", "t") or not n.isdigit():
            return None
        rows = self.store.query(f"SELECT * FROM {'reminders' if kind == 'r' else 'ui_tasks'} WHERE id = ?", (int(n),))
        return None if not rows else self._timed(rows[0]) if kind == "r" else self._todo(rows[0])

    # ---- changing ----

    def add(self, title: str, day: str, time: str = "", repeat: str = "", notes: str = "",
            created: str = "") -> tuple[dict[str, Any], bool]:
        """(item, is it new). The same thing at the same time is not added twice."""
        title, created = title.strip(), created or datetime.now().strftime(FMT)
        if repeat not in REPEATS:
            raise ValueError(f"невідомий повтор «{repeat}»")
        if repeat and not time:
            raise ValueError("справі, що повторюється, потрібен час")
        date.fromisoformat(day)
        with _lock:
            if time:
                due = datetime.strptime(f"{day} {time}", FMT).strftime(FMT)
                same = self.store.query("SELECT id, text FROM reminders WHERE done = 0 AND due = ? AND repeat = ?", (due, repeat))
            else:
                same = self.store.query("SELECT id, title AS text FROM ui_tasks WHERE done = 0 AND day = ?", (day,))
            kind = "r" if time else "t"
            for row in same:
                if row["text"].casefold() == title.casefold():
                    return self.get(f"{kind}{row['id']}"), False  # type: ignore[return-value]
            if time:
                n = self.store.execute("INSERT INTO reminders(text, due, repeat, run_task, created) VALUES (?, ?, ?, 0, ?)",
                                       (title, due, repeat, created)).lastrowid
            else:
                n = self.store.execute("INSERT INTO ui_tasks(title, day, notes, created) VALUES (?, ?, ?, ?)",
                                       (title, day, notes, created)).lastrowid
        return self.get(f"{kind}{n}"), True  # type: ignore[return-value]

    def done(self, pid: str, done: bool = True, day: str = "") -> None:
        """A repeating item is done for one day only; it comes back on the next."""
        item = self.get(pid)
        if item is None:
            return
        n = int(pid[1:])
        if item["repeat"]:
            day = day or date.today().isoformat()
            self.store.execute("INSERT OR IGNORE INTO plan_done(id, day) VALUES (?, ?)" if done
                               else "DELETE FROM plan_done WHERE id = ? AND day = ?", (n, day))
            if not done:
                self.store.execute("UPDATE reminders SET done = 0 WHERE id = ?", (n,))
        else:
            self.store.execute(f"UPDATE {'reminders' if pid[0] == 'r' else 'ui_tasks'} SET done = ? WHERE id = ?", (int(done), n))

    def rename(self, pid: str, title: str) -> None:
        self.store.execute("UPDATE reminders SET text = ? WHERE id = ?" if pid[0] == "r"
                           else "UPDATE ui_tasks SET title = ? WHERE id = ?", (title.strip(), int(pid[1:])))

    def move(self, pid: str, day: str, time: str) -> dict[str, Any]:
        """To another day or hour. An untimed item that gets a time becomes a timed one."""
        item = self.get(pid)
        if item is None:
            raise ValueError("такої справи немає")
        if pid[0] == "r" and time:
            self.store.execute("UPDATE reminders SET due = ?, done = 0 WHERE id = ?", (f"{day} {time}", int(pid[1:])))
            self.store.execute("DELETE FROM plan_fired WHERE id = ?", (int(pid[1:]),))
            return self.get(pid)  # type: ignore[return-value]
        if pid[0] == "t" and not time:
            self.store.execute("UPDATE ui_tasks SET day = ?, done = 0 WHERE id = ?", (day, int(pid[1:])))
            return self.get(pid)  # type: ignore[return-value]
        new, _ = self.add(item["title"], day, time, item["repeat"], item["notes"])
        self.remove(pid)
        return new

    def remove(self, pid: str) -> bool:
        n = int(pid[1:])
        if pid[0] == "t":
            return self.store.execute("DELETE FROM ui_tasks WHERE id = ?", (n,)).rowcount > 0
        self.store.execute("DELETE FROM plan_done WHERE id = ?", (n,))
        self.store.execute("DELETE FROM plan_fired WHERE id = ?", (n,))
        return self.store.execute("DELETE FROM reminders WHERE id = ?", (n,)).rowcount > 0

    # ---- announcing ----

    def take_due(self, now: datetime | None = None) -> list[dict[str, Any]]:
        """Items whose moment has come and that were not announced yet. Nothing is ticked: the person does that."""
        now, out = now or datetime.now(), []
        for r in self.store.query("SELECT * FROM reminders WHERE done = 0 AND due <= ?", (now.strftime(FMT),)):
            item = self._timed(r)
            at = last_occurrence(item["due"], item["repeat"], now)
            if at is None or at.strftime(FMT) < item["created"]:  # written down after its time: nothing to announce
                continue
            new = self.store.execute("INSERT OR IGNORE INTO plan_fired(id, at) VALUES (?, ?)", (r["id"], at.strftime(FMT))).rowcount
            if new and at.date().isoformat() not in item["done_days"]:
                out.append({"id": item["id"], "text": item["title"], "due": at.isoformat(timespec="seconds"),
                            "missed": (now - at).total_seconds() > 120})
        return out
