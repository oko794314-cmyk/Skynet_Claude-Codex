"""Reminders and scheduled tasks, stored in the same SQLite file as memory.

A reminder either just notifies ("попити води о 15:00") or runs a task through the agent
("щодня о 9:00 перевір пошту і зроби підсумок").
"""

from __future__ import annotations

import asyncio
import logging
import os
import re
import sys
from datetime import datetime, timedelta
from typing import Any, Awaitable, Callable

from .memory import Store
from .tools.base import Tool

log = logging.getLogger(__name__)

SCHEMA = """
CREATE TABLE IF NOT EXISTS reminders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    text TEXT NOT NULL,
    due TEXT NOT NULL,
    repeat TEXT NOT NULL DEFAULT '',
    run_task INTEGER NOT NULL DEFAULT 0,
    done INTEGER NOT NULL DEFAULT 0,
    created TEXT NOT NULL
);
"""

REPEATS = ("", "hourly", "daily", "weekdays", "weekly", "monthly")
FMT = "%Y-%m-%d %H:%M"

Notifier = Callable[[str], Awaitable[None]]
TaskRunner = Callable[[str], Awaitable[str]]


def parse_when(when: str, now: datetime | None = None) -> datetime:
    """'2026-12-01 09:00', '09:00' (next such time), '+30m', '+2h', '+1d', '+1h30m'."""
    now = now or datetime.now()
    w = when.strip().lower()
    if w.startswith("+"):
        units = {"s": "seconds", "m": "minutes", "h": "hours", "d": "days", "w": "weeks",
                 "с": "seconds", "х": "minutes", "г": "hours", "д": "days"}
        parts = re.findall(r"(\d+)\s*([a-zа-я])", w[1:])
        if not parts:
            raise ValueError(f"не розумію '{when}'")
        delta = timedelta()
        for n, u in parts:
            if u not in units:
                raise ValueError(f"невідома одиниця '{u}' у '{when}'")
            delta += timedelta(**{units[u]: int(n)})
        return now + delta
    if re.fullmatch(r"\d{1,2}:\d{2}", w):
        h, m = map(int, w.split(":"))
        at = now.replace(hour=h, minute=m, second=0, microsecond=0)
        return at if at > now else at + timedelta(days=1)
    for fmt in (FMT, "%Y-%m-%dt%H:%M", "%Y-%m-%d %H:%M:%S", "%Y-%m-%dt%H:%M:%S", "%d.%m.%Y %H:%M", "%Y-%m-%d"):
        try:
            return datetime.strptime(w, fmt)
        except ValueError:
            continue
    raise ValueError(f"не розумію час '{when}'. Формат: 'YYYY-MM-DD HH:MM', 'HH:MM' або '+30m'")


def next_due(due: datetime, repeat: str, now: datetime) -> datetime | None:
    if not repeat:
        return None
    step = {"hourly": timedelta(hours=1), "daily": timedelta(days=1), "weekly": timedelta(weeks=1)}.get(repeat)
    nxt = due
    while nxt <= now:
        if step:
            nxt += step
        elif repeat == "weekdays":
            nxt += timedelta(days=1)
            while nxt.weekday() >= 5:
                nxt += timedelta(days=1)
        elif repeat == "monthly":
            month = nxt.month % 12 + 1
            year = nxt.year + (nxt.month == 12)
            day = min(nxt.day, 28)
            nxt = nxt.replace(year=year, month=month, day=day)
        else:
            return None
    return nxt


class Reminders:
    def __init__(self, store: Store):
        self.store = store
        store.executescript(SCHEMA)

    def add(self, text: str, when: str, repeat: str = "", run_task: bool = False) -> tuple[int, datetime]:
        repeat = (repeat or "").strip().lower()
        if repeat not in REPEATS:
            raise ValueError(f"repeat має бути одним з: {', '.join(r or '\"\"' for r in REPEATS)}")
        due = parse_when(when)
        rid = self.store.execute(
            "INSERT INTO reminders(text, due, repeat, run_task, created) VALUES (?, ?, ?, ?, ?)",
            (text.strip(), due.strftime(FMT), repeat, int(run_task), datetime.now().strftime(FMT)),
        ).lastrowid
        return int(rid), due

    def reschedule(self, rid: int, due: datetime, text: str | None = None) -> bool:
        """Moves an existing reminder to a new time (and optionally a new text). Replaces, never duplicates."""
        if text is None:
            cur = self.store.execute("UPDATE reminders SET due = ?, done = 0 WHERE id = ?", (due.strftime(FMT), rid))
        else:
            cur = self.store.execute("UPDATE reminders SET due = ?, text = ?, done = 0 WHERE id = ?",
                                     (due.strftime(FMT), text, rid))
        return cur.rowcount > 0

    def active(self) -> list:
        return self.store.query("SELECT * FROM reminders WHERE done = 0 ORDER BY due")

    def cancel(self, rid: int) -> bool:
        return self.store.execute("UPDATE reminders SET done = 1 WHERE id = ? AND done = 0", (rid,)).rowcount > 0

    def claim_due(self, now: datetime | None = None) -> list:
        """Takes reminders that are due and moves them on. Atomic, so two running Skynets never fire one twice."""
        now = now or datetime.now()
        fired = []
        for r in self.store.query("SELECT * FROM reminders WHERE done = 0 AND due <= ?", (now.strftime(FMT),)):
            nxt = next_due(datetime.strptime(r["due"], FMT), r["repeat"], now)
            if nxt:
                cur = self.store.execute("UPDATE reminders SET due = ? WHERE id = ? AND due = ? AND done = 0",
                                         (nxt.strftime(FMT), r["id"], r["due"]))
            else:
                cur = self.store.execute("UPDATE reminders SET done = 1 WHERE id = ? AND due = ? AND done = 0",
                                         (r["id"], r["due"]))
            if cur.rowcount:
                fired.append(r)
        return fired


class Scheduler:
    """Background loop: every `interval` seconds fires due reminders through every notifier."""

    def __init__(self, reminders: Reminders, notifiers: list[Notifier], run_task: TaskRunner | None = None,
                 interval: float = 15, plans: "Any" = None):
        self.plans = plans  # plans.Plans: events, queued jobs, shutdown routine; ticked together with reminders
        self.reminders = reminders
        self.notifiers = notifiers
        self.run_task = run_task
        self.interval = interval
        self._task: asyncio.Task | None = None

    async def tick(self, now: datetime | None = None) -> int:
        fired = self.reminders.claim_due(now)
        for r in fired:
            text = r["text"]
            if r["run_task"] and self.run_task:
                try:
                    result = await self.run_task(text)
                    message = f"⏰ Задача за розкладом: {text}\n\n{result}"
                except Exception as e:  # noqa: BLE001
                    message = f"⏰ Задача за розкладом не вдалася: {text}\n{e}"
            else:
                message = f"⏰ Нагадування: {text}"
            await self.notify(message)
        if self.plans is not None:
            await self.plans.tick(now, self.notify)
        return len(fired)

    async def notify(self, message: str) -> None:
        for n in self.notifiers:
            try:
                await n(message)
            except Exception as e:  # noqa: BLE001 - one broken channel must not block others
                log.warning("notifier failed: %s", e)

    async def _loop(self) -> None:
        while True:
            try:
                await self.tick()
            except Exception as e:  # noqa: BLE001
                log.warning("scheduler tick failed: %s", e)
            await asyncio.sleep(self.interval)

    def start(self) -> None:
        if self._task is None:
            self._task = asyncio.create_task(self._loop())

    async def stop(self) -> None:
        if self._task:
            self._task.cancel()
            try:
                await self._task
            except asyncio.CancelledError:
                pass
            self._task = None


TOAST_PS = r"""
[Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime] > $null
$t = [Windows.UI.Notifications.ToastNotificationManager]::GetTemplateContent([Windows.UI.Notifications.ToastTemplateType]::ToastText02)
$x = $t.GetElementsByTagName('text')
$x.Item(0).AppendChild($t.CreateTextNode('Скайнет')) > $null
$x.Item(1).AppendChild($t.CreateTextNode($env:SKYNET_TOAST)) > $null
$n = [Windows.UI.Notifications.ToastNotification]::new($t)
[Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier('{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\WindowsPowerShell\v1.0\powershell.exe').Show($n)
"""


async def windows_toast(message: str) -> None:
    """Native Windows 10/11 notification, no extra packages."""
    if sys.platform != "win32" or os.environ.get("SKYNET_TOAST", "1") == "0":
        return
    proc = await asyncio.create_subprocess_exec(
        "powershell.exe", "-NoProfile", "-NonInteractive", "-Command", TOAST_PS,
        env={**os.environ, "SKYNET_TOAST": message[:250]},
        stdout=asyncio.subprocess.DEVNULL, stderr=asyncio.subprocess.DEVNULL,
    )
    await proc.wait()


def reminder_tools(rem: Reminders) -> list[Tool]:
    async def add_reminder(text: str, when: str, repeat: str = "", run_task: bool = False) -> str:
        rid, due = rem.add(text, when, repeat, run_task)
        kind = "задача" if run_task else "нагадування"
        rep = f", повтор: {repeat}" if repeat else ""
        return f"OK: {kind} [{rid}] на {due.strftime(FMT)}{rep}: {text}"

    async def list_reminders() -> str:
        rows = rem.active()
        return "\n".join(
            f"[{r['id']}] {r['due']} {('↻' + r['repeat']) if r['repeat'] else ''} {'(задача) ' if r['run_task'] else ''}{r['text']}"
            for r in rows
        ) or "Активних нагадувань немає."

    async def cancel_reminder(reminder_id: int) -> str:
        return "OK: скасовано." if rem.cancel(int(reminder_id)) else f"Нагадування [{reminder_id}] немає або вже виконане."

    return [
        Tool("add_reminder",
             "Поставити нагадування або задачу за розкладом. when: 'YYYY-MM-DD HH:MM' (місцевий час), 'HH:MM' або відносно '+30m', '+2h', '+1d'. "
             "repeat: '', hourly, daily, weekdays, weekly, monthly. run_task=true: у потрібний час Скайнет сам виконає текст як задачу.",
             {"type": "object", "properties": {
                 "text": {"type": "string"}, "when": {"type": "string"},
                 "repeat": {"type": "string", "enum": list(REPEATS), "default": ""},
                 "run_task": {"type": "boolean", "default": False},
             }, "required": ["text", "when"]},
             add_reminder, "read", "reminders"),
        Tool("list_reminders", "Показати активні нагадування і задачі за розкладом.",
             {"type": "object", "properties": {}}, list_reminders, "read", "reminders"),
        Tool("cancel_reminder", "Скасувати нагадування за номером.",
             {"type": "object", "properties": {"reminder_id": {"type": "integer"}}, "required": ["reminder_id"]},
             cancel_reminder, "read", "reminders"),
    ]
