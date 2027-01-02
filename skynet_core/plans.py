"""Plans: events with one reminder, queued Claude Code jobs and the optional "decline -> shut down" routine.

Everything is stored in the same SQLite file as reminders, so it survives a restart. Rules:
- an event has exactly one reminder row; rescheduling moves that row, it never adds a second one;
- a queued job carries time, time zone, access level, status and what to do on a miss; it is claimed atomically,
  so it runs at most once, and a job that is late by more than its grace is marked "missed" instead of running;
- a Claude Code job works in its own git worktree, never pushes, merges or deploys, and reports status, changes and tests;
- the shutdown routine is off until the person turns it on, fires only on an explicit "decline" (silence is not a
  refusal), warns first, never forces applications closed and is skipped when the state is not safe.
"""

from __future__ import annotations

import asyncio
import json
import logging
import os
import re
import shutil
import socket
import uuid
import subprocess
import sys
from dataclasses import dataclass
from datetime import datetime, timedelta, tzinfo
from pathlib import Path
from typing import Any, Awaitable, Callable
from zoneinfo import ZoneInfo

from .control import CONTROL
from .memory import Store
from .reminders import FMT, Reminders, parse_when
from .tools.base import Tool
from .datadir import data_dir as data_home

log = logging.getLogger(__name__)

SCHEMA = """
CREATE TABLE IF NOT EXISTS events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    start TEXT NOT NULL,            -- local time in `tz`, 'YYYY-MM-DD HH:MM'
    tz TEXT NOT NULL,
    remind_before INTEGER NOT NULL DEFAULT 10,
    status TEXT NOT NULL DEFAULT 'planned',   -- planned | confirmed | cancelled | declined
    reminder_id INTEGER,
    created TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS jobs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    project TEXT NOT NULL,
    prompt TEXT NOT NULL,
    access TEXT NOT NULL DEFAULT 'read',      -- read | edit
    test_command TEXT NOT NULL DEFAULT '',
    run_at TEXT NOT NULL,           -- local time in `tz`
    tz TEXT NOT NULL,
    grace_minutes INTEGER NOT NULL DEFAULT 120,
    status TEXT NOT NULL DEFAULT 'queued',    -- queued | running | done | failed | missed | interrupted | cancelled
    owner TEXT NOT NULL DEFAULT '',  -- which running Skynet took the job
    beat TEXT NOT NULL DEFAULT '',   -- its last heartbeat; a running job with an old one is considered dead
    result TEXT NOT NULL DEFAULT '',
    created TEXT NOT NULL,
    finished TEXT
);
CREATE TABLE IF NOT EXISTS shutdowns (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    event_id INTEGER,
    due TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending'    -- pending | executing | cancelled | skipped
);
CREATE TABLE IF NOT EXISTS plan_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
"""

ACCESS = {
    "read": ("plan", "Read,Grep,Glob"),
    "edit": ("acceptEdits", "Read,Grep,Glob,Edit,Write,Bash(git status:*),Bash(git diff:*),Bash(git log:*)"),
}
# Whatever the job says, these never run: nothing leaves the PC and nothing lands on the main branch.
NEVER = "Bash(git push:*),Bash(git merge:*),Bash(git rebase:*),Bash(gh:*),Bash(curl:*),Bash(rm:*),Bash(del:*)"
POLICY = ("Якщо о цей час Скайнет не запущений або ПК вимкнений, задача НЕ виконається і стане «пропущена» "
          "(із сну ПК можна розбудити задачею Планувальника Windows, див. register_wake; з вимкненого не можна). "
          "Без мережі задача чекає до кінця вікна допуску, потім стає «пропущена». Один запуск, без повторів.")

STALE_SECONDS = 180

Notify = Callable[[str], Awaitable[None]]
Cmd = Callable[[list[str], "Path | None", int, "str | None"], Awaitable[tuple[int, str]]]


async def run_cmd(args: list[str], cwd: Path | None = None, timeout: int = 300, stdin: str | None = None) -> tuple[int, str]:
    proc = await asyncio.create_subprocess_exec(
        *args, cwd=str(cwd) if cwd else None, stdin=asyncio.subprocess.PIPE if stdin is not None else asyncio.subprocess.DEVNULL,
        stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.STDOUT)
    try:
        out, _ = await asyncio.wait_for(proc.communicate(stdin.encode() if stdin is not None else None), timeout=timeout)
    except asyncio.TimeoutError:
        proc.kill()
        await proc.wait()
        return 124, f"перервано за {timeout} с"
    return proc.returncode or 0, out.decode("utf-8", errors="replace")


def has_network() -> bool:
    try:
        socket.create_connection(("api.anthropic.com", 443), timeout=3).close()
        return True
    except OSError:
        return False


def system_local_tz() -> tzinfo:
    return datetime.now().astimezone().tzinfo or ZoneInfo("UTC")


def _clip(text: str, n: int = 1500) -> str:
    return text if len(text) <= n else text[:n] + "\n…[обрізано]"


@dataclass
class JobOutcome:
    status: str
    text: str


class ClaudeRunner:
    """Runs one job with the Claude Code CLI in print mode, inside a separate git worktree."""

    def __init__(self, work_dir: Path, cmd: Cmd = run_cmd, claude: str | None = None, timeout: int = 3600):
        self.work_dir = Path(work_dir)
        self.cmd = cmd
        self.claude = claude or shutil.which("claude") or "claude"
        self.timeout = timeout

    async def run(self, job: Any) -> JobOutcome:
        project = Path(job["project"])
        if not project.is_dir():
            return JobOutcome("failed", f"Проєкту {project} не існує.")
        code, _ = await self.cmd(["git", "-C", str(project), "rev-parse", "--is-inside-work-tree"], None, 30, None)
        is_git = code == 0
        if job["access"] == "edit" and not is_git:
            return JobOutcome("failed", "Редагування дозволено лише в git-репозиторії (зміни ізолюються в окремому worktree).")
        cwd = project
        branch = ""
        if is_git:
            branch = f"skynet/job-{job['id']}"
            cwd = self.work_dir / "worktrees" / f"job-{job['id']}"
            cwd.parent.mkdir(parents=True, exist_ok=True)
            code, out = await self.cmd(["git", "-C", str(project), "worktree", "add", "-b", branch, str(cwd)], None, 60, None)
            if code != 0:
                return JobOutcome("failed", f"Не вдалося створити worktree: {_clip(out, 400)}")
        mode, allowed = ACCESS[job["access"]]
        if job["test_command"]:
            allowed += f",Bash({job['test_command'].split()[0]}:*)"
        args = [self.claude, "-p", "--output-format", "json", "--permission-mode", mode, "--allowedTools", allowed,
                "--disallowedTools", NEVER, "--no-session-persistence"]
        code, out = await self.cmd(args, cwd, self.timeout, job["prompt"])
        answer = out.strip()
        try:
            data = json.loads(out)
            answer = str(data.get("result", answer))
            if data.get("is_error"):
                code = code or 1
        except (json.JSONDecodeError, AttributeError):
            pass
        lines = [f"Claude Code завершився з кодом {code}.", "Відповідь:", _clip(answer)]
        status = "done" if code == 0 else "failed"
        if is_git:
            _, st = await self.cmd(["git", "-C", str(cwd), "status", "--short"], None, 30, None)
            if st.strip():
                ident = ["-c", "user.name=Skynet", "-c", "user.email=skynet@localhost"]
                await self.cmd(["git", "-C", str(cwd), "add", "-A"], None, 30, None)
                await self.cmd(["git", "-C", str(cwd), *ident, "commit", "-q", "-m", f"Skynet job {job['id']}: {job['title']}"], None, 60, None)
            _, stat = await self.cmd(["git", "-C", str(cwd), "diff", "--stat", "HEAD~1", "HEAD"] if st.strip()
                                     else ["git", "-C", str(cwd), "status", "--short"], None, 30, None)
            lines.append(f"Зміни (гілка {branch}, worktree {cwd}; не запушено, не злито):\n{_clip(stat.strip() or '(змін немає)', 800)}")
        if job["test_command"]:
            tcode, tout = await self.cmd(job["test_command"].split(), cwd, 900, None)
            lines.append(f"Тести `{job['test_command']}`: код {tcode}\n{_clip(tout.strip(), 800)}")
            if tcode != 0:
                status = "failed"
        return JobOutcome(status, "\n".join(lines))


def wake_task_xml(job_id: int, when: datetime, python: str, workdir: str) -> str:
    """Windows Task Scheduler definition that wakes the PC from sleep for a job. Not for a fully shut down PC."""
    return f"""<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.4" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
  <Triggers><TimeTrigger><StartBoundary>{when.strftime('%Y-%m-%dT%H:%M:%S')}</StartBoundary><Enabled>true</Enabled></TimeTrigger></Triggers>
  <Settings><WakeToRun>true</WakeToRun><StartWhenAvailable>false</StartWhenAvailable><ExecutionTimeLimit>PT4H</ExecutionTimeLimit>
    <DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries><StopIfGoingOnBatteries>false</StopIfGoingOnBatteries></Settings>
  <Actions Context="Author"><Exec><Command>{python}</Command><Arguments>-m skynet_core.plans run-due</Arguments>
    <WorkingDirectory>{workdir}</WorkingDirectory></Exec></Actions>
</Task>"""


class Plans:
    def __init__(self, store: Store, reminders: Reminders, work_dir: Path, local_tz: tzinfo | None = None,
                 runner: ClaudeRunner | None = None, net_check: Callable[[], bool] = has_network,
                 system_cmd: Cmd = run_cmd, is_windows: bool | None = None):
        self.store = store
        self.reminders = reminders
        self.local_tz = local_tz or system_local_tz()
        self.runner = runner or ClaudeRunner(work_dir)
        self.net_check = net_check
        self.system_cmd = system_cmd
        self.is_windows = sys.platform == "win32" if is_windows is None else is_windows
        self._tasks: set[asyncio.Task] = set()
        self.owner = uuid.uuid4().hex
        store.executescript(SCHEMA)
        # a job whose owner stopped beating (the program died) is not run again: it is marked and left to the person.
        # Jobs of another Skynet that is still running keep a fresh heartbeat and are left alone.
        stale = (datetime.now() - timedelta(seconds=STALE_SECONDS)).strftime("%Y-%m-%d %H:%M:%S")
        store.execute("UPDATE jobs SET status = 'interrupted', result = 'Програму зупинено під час виконання; повторно не запускається.' "
                      "WHERE status = 'running' AND beat < ?", (stale,))

    # ---------- time ----------

    def _tz(self, name: str) -> tzinfo:
        if not name:
            return self.local_tz
        try:
            return ZoneInfo(name)
        except Exception:  # noqa: BLE001 - e.g. a fixed offset such as "UTC+02:00": that is the PC's own zone
            return self.local_tz

    def _tzname(self, name: str) -> str:
        return name or getattr(self.local_tz, "key", None) or str(self.local_tz)

    def parse_local(self, when: str, tz: tzinfo, now: datetime | None = None) -> datetime:
        base = (now or datetime.now(tz)).astimezone(tz).replace(tzinfo=None)
        return parse_when(when, base).replace(tzinfo=tz)

    def _aware(self, start: str, tzname: str) -> datetime:
        return datetime.strptime(start, FMT).replace(tzinfo=self._tz(tzname))

    def _as_reminder_time(self, dt: datetime) -> datetime:
        return dt.astimezone(self.local_tz).replace(tzinfo=None)  # reminders are stored in the system's local time

    # ---------- events ----------

    def add_event(self, title: str, when: str, remind_before: int = 10, tz: str = "", now: datetime | None = None) -> tuple[int, str]:
        zone = self._tz(tz)
        start = self.parse_local(when, zone, now)
        eid = int(self.store.execute(
            "INSERT INTO events(title, start, tz, remind_before, created) VALUES (?, ?, ?, ?, ?)",
            (title.strip(), start.strftime(FMT), self._tzname(tz), int(remind_before), datetime.now().strftime(FMT))).lastrowid)
        note = self._sync_reminder(eid, now)
        return eid, note

    def _reminder_text(self, ev: Any) -> str:
        start = self._aware(ev["start"], ev["tz"])
        return (f"Через {ev['remind_before']} хв: {ev['title']} (о {start.strftime('%H:%M')}). "
                f"Відповідь: «піду», «перенеси на …» або «скасувати» (подія №{ev['id']})")

    def _sync_reminder(self, eid: int, now: datetime | None = None) -> str:
        """Creates the event's single reminder, or moves the existing one."""
        ev = self.store.query("SELECT * FROM events WHERE id = ?", (eid,))[0]
        due = self._as_reminder_time(self._aware(ev["start"], ev["tz"]) - timedelta(minutes=ev["remind_before"]))
        current = (now or datetime.now(self.local_tz)).astimezone(self.local_tz).replace(tzinfo=None)
        if due <= current:
            if ev["reminder_id"]:
                self.reminders.cancel(ev["reminder_id"])
            return "нагадування не створено: його час уже минув"
        text = self._reminder_text(ev)
        if ev["reminder_id"]:
            self.reminders.reschedule(ev["reminder_id"], due, text)
        else:
            rid, _ = self.reminders.add(text, due.strftime(FMT))
            self.store.execute("UPDATE events SET reminder_id = ? WHERE id = ?", (rid, eid))
        return f"нагадування на {due.strftime(FMT)} (місцевий час ПК)"

    def event(self, eid: int) -> Any | None:
        rows = self.store.query("SELECT * FROM events WHERE id = ?", (int(eid),))
        return rows[0] if rows else None

    def events(self) -> list:
        return self.store.query("SELECT * FROM events WHERE status IN ('planned', 'confirmed') ORDER BY start")

    def respond(self, eid: int, action: str, new_when: str = "", now: datetime | None = None) -> tuple[str, list[str]]:
        """action: go | reschedule | cancel | decline. Returns (message, notifications to send)."""
        ev = self.event(eid)
        if ev is None or ev["status"] in ("cancelled", "declined"):
            return f"Події №{eid} немає або її вже скасовано.", []
        if action == "go":
            self.store.execute("UPDATE events SET status = 'confirmed' WHERE id = ?", (eid,))
            return f"OK: «{ev['title']}» підтверджено.", []
        if action == "reschedule":
            if not new_when:
                return "ПОМИЛКА: вкажи новий час (new_when).", []
            zone = self._tz(ev["tz"])
            start = self.parse_local(new_when, zone, now)
            self.store.execute("UPDATE events SET start = ?, status = 'planned' WHERE id = ?", (start.strftime(FMT), eid))
            note = self._sync_reminder(eid, now)
            return f"OK: «{ev['title']}» перенесено на {start.strftime(FMT)}; старий час замінено, {note}.", []
        if action in ("cancel", "decline"):
            self.store.execute("UPDATE events SET status = ? WHERE id = ?", ("declined" if action == "decline" else "cancelled", eid))
            if ev["reminder_id"]:
                self.reminders.cancel(ev["reminder_id"])
            msgs: list[str] = []
            text = f"OK: «{ev['title']}» скасовано."
            if action == "decline" and self.shutdown_enabled(eid):
                grace = int(self.setting(f"shutdown_grace_{eid}", "10"))
                due = (now or datetime.now(self.local_tz)).astimezone(self.local_tz).replace(tzinfo=None) + timedelta(minutes=grace)
                self.store.execute("INSERT INTO shutdowns(event_id, due) VALUES (?, ?)", (eid, due.strftime(FMT)))
                m = (f"⚠️ Ти відмовився від «{ev['title']}», тож ПК вимкнеться о {due.strftime('%H:%M')} (за {grace} хв). "
                     "Збережи роботу. Скасувати: «скасуй вимкнення».")
                text += " " + m
                msgs.append(m)
            return text, msgs
        return "ПОМИЛКА: дія має бути go, reschedule, cancel або decline.", []

    # ---------- settings and shutdown routine ----------

    def setting(self, key: str, default: str = "") -> str:
        rows = self.store.query("SELECT value FROM plan_settings WHERE key = ?", (key,))
        return rows[0]["value"] if rows else default

    def set_setting(self, key: str, value: str) -> None:
        self.store.execute("INSERT INTO plan_settings(key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", (key, value))

    def shutdown_enabled(self, eid: int) -> bool:
        return self.setting(f"shutdown_event_{eid}") == "1"

    def enable_shutdown(self, eid: int, grace_minutes: int = 10, enabled: bool = True) -> str:
        if self.event(eid) is None:
            return f"Події №{eid} немає."
        grace = max(5, min(int(grace_minutes), 120))
        self.set_setting(f"shutdown_event_{eid}", "1" if enabled else "0")
        self.set_setting(f"shutdown_grace_{eid}", str(grace))
        return (f"OK: рутину вимкнення {'увімкнено' if enabled else 'вимкнено'} для події №{eid}. Спрацює лише після явної "
                f"відмови («скасувати»/«не піду»), а не мовчання; попередить за {grace} хв, програми не закриває примусово.")

    def safe_to_shut_down(self) -> tuple[bool, str]:
        if self.store.query("SELECT 1 FROM jobs WHERE status = 'running'"):
            return False, "зараз виконується фонова задача"
        if CONTROL.busy:
            return False, "агент зараз працює над задачею"
        return True, ""

    async def cancel_shutdown(self) -> str:
        rows = self.store.query("SELECT * FROM shutdowns WHERE status IN ('pending', 'executing')")
        if not rows:
            return "Запланованого вимкнення немає."
        for r in rows:
            if r["status"] == "executing" and self.is_windows:
                await self.system_cmd(["shutdown", "/a"], None, 30, None)
        self.store.execute("UPDATE shutdowns SET status = 'cancelled' WHERE status IN ('pending', 'executing')")
        return "OK: вимкнення скасовано."

    # ---------- jobs ----------

    def queue_job(self, title: str, project: str, prompt: str, when: str, access: str = "read", test_command: str = "",
                  tz: str = "", grace_minutes: int = 120, now: datetime | None = None) -> tuple[int, datetime]:
        if access not in ACCESS:
            raise ValueError("access: read або edit")
        zone = self._tz(tz)
        run_at = self.parse_local(when, zone, now)
        jid = int(self.store.execute(
            "INSERT INTO jobs(title, project, prompt, access, test_command, run_at, tz, grace_minutes, created) VALUES (?,?,?,?,?,?,?,?,?)",
            (title.strip(), project, prompt, access, test_command.strip(), run_at.strftime(FMT), self._tzname(tz),
             int(grace_minutes), datetime.now().strftime(FMT))).lastrowid)
        return jid, run_at

    def jobs(self, limit: int = 20) -> list:
        return self.store.query("SELECT * FROM jobs ORDER BY id DESC LIMIT ?", (limit,))

    def cancel_job(self, jid: int) -> bool:
        return self.store.execute("UPDATE jobs SET status = 'cancelled' WHERE id = ? AND status = 'queued'", (int(jid),)).rowcount > 0

    def _finish(self, jid: int, status: str, text: str) -> None:
        self.store.execute("UPDATE jobs SET status = ?, result = ?, finished = ? WHERE id = ?",
                           (status, text, datetime.now().strftime(FMT), jid))

    async def tick(self, now: datetime | None = None, notify: Notify | None = None) -> None:
        notify = notify or _no_notify
        current = (now or datetime.now(self.local_tz)).astimezone(self.local_tz)
        for job in self.store.query("SELECT * FROM jobs WHERE status = 'queued'"):
            run_at = self._aware(job["run_at"], job["tz"])
            if run_at > current:
                continue
            if current > run_at + timedelta(minutes=job["grace_minutes"]):
                if self.store.execute("UPDATE jobs SET status = 'missed', result = ?, finished = ? WHERE id = ? AND status = 'queued'",
                                      (f"Не виконано: час {job['run_at']} минув більш ніж на {job['grace_minutes']} хв "
                                       "(ПК був вимкнений, спав, без мережі або Скайнет не працював). Повторно не запускається.",
                                       current.strftime(FMT), job["id"])).rowcount:
                    await notify(f"⏰ Задачу «{job['title']}» пропущено: ПК чи Скайнет не працювали о {job['run_at']}.")
                continue
            if not self.net_check():
                continue  # no network: wait inside the grace window, then it becomes "missed"
            if self.store.execute("UPDATE jobs SET status = 'running', owner = ?, beat = ? WHERE id = ? AND status = 'queued'",
                                  (self.owner, _stamp(), job["id"])).rowcount:
                t = asyncio.create_task(self._run_job(job["id"], notify))
                self._tasks.add(t)
                t.add_done_callback(self._tasks.discard)
        self.heartbeat()
        for sd in self.store.query("SELECT * FROM shutdowns WHERE status = 'pending'"):
            if datetime.strptime(sd["due"], FMT) > current.replace(tzinfo=None):
                continue
            ok, why = self.safe_to_shut_down()
            if not self.store.execute("UPDATE shutdowns SET status = ? WHERE id = ? AND status = 'pending'",
                                      ("executing" if ok else "skipped", sd["id"])).rowcount:
                continue
            if not ok:
                await notify(f"ПК не вимкнено: {why}. Безпечно перевірити стан не вдалося, тому нічого не роблю.")
            elif not self.is_windows:
                self.store.execute("UPDATE shutdowns SET status = 'skipped' WHERE id = ?", (sd["id"],))
                await notify("Вимкнення ПК підтримується лише на Windows.")
            else:
                await self.system_cmd(["shutdown", "/s", "/t", "60", "/c", "Скайнет: ПК вимкнеться через хвилину (ти відмовився від події). Скасувати: shutdown /a"], None, 30, None)
                await notify("🔌 ПК вимкнеться через 60 с. Скасувати: «скасуй вимкнення» або `shutdown /a`.")

    def heartbeat(self) -> None:
        self.store.execute("UPDATE jobs SET beat = ? WHERE status = 'running' AND owner = ?", (_stamp(), self.owner))

    async def _run_job(self, jid: int, notify: Notify) -> None:
        job = self.store.query("SELECT * FROM jobs WHERE id = ?", (jid,))[0]
        try:
            out = await self.runner.run(job)
        except Exception as e:  # noqa: BLE001
            out = JobOutcome("failed", f"Помилка запуску: {type(e).__name__}: {e}")
        self._finish(jid, out.status, out.text)
        await notify(f"{'✅' if out.status == 'done' else '❌'} Задача «{job['title']}» (№{jid}): {out.status}\n{out.text}")

    async def wait_idle(self) -> None:
        while self._tasks:
            self.heartbeat()
            await asyncio.wait(list(self._tasks), timeout=30)

    async def register_wake(self, jid: int, python: str | None = None, workdir: str | None = None) -> str:
        if not self.is_windows:
            return "Пробудження з сну доступне лише на Windows."
        rows = self.store.query("SELECT * FROM jobs WHERE id = ?", (jid,))
        if not rows:
            return f"Задачі №{jid} немає."
        run_at = self._aware(rows[0]["run_at"], rows[0]["tz"]).astimezone(self.local_tz).replace(tzinfo=None)
        xml = wake_task_xml(jid, run_at, python or sys.executable, workdir or os.getcwd())
        path = Path(os.environ.get("TEMP", ".")) / f"skynet-job-{jid}.xml"
        path.write_text(xml, encoding="utf-16")
        code, out = await self.system_cmd(["schtasks", "/Create", "/TN", f"SkynetJob{jid}", "/XML", str(path), "/F"], None, 60, None)
        return (f"OK: Планувальник Windows розбудить ПК зі сну о {run_at.strftime(FMT)} (з повністю вимкненого не розбудить)."
                if code == 0 else f"ПОМИЛКА schtasks: {_clip(out, 300)}")


def _stamp() -> str:
    return datetime.now().strftime("%Y-%m-%d %H:%M:%S")


async def _no_notify(_msg: str) -> None:
    return None


# ---------------- tools ----------------


def plan_tools(plans: Plans) -> list[Tool]:
    s = {"type": "string"}

    def obj(props: dict[str, Any], req: list[str]) -> dict[str, Any]:
        return {"type": "object", "properties": props, "required": req}

    async def event_add(title: str, when: str, remind_before: int = 10, tz: str = "") -> str:
        eid, note = plans.add_event(title, when, remind_before, tz)
        ev = plans.event(eid)
        return f"OK: подію №{eid} «{title}» на {ev['start']} ({ev['tz']}) збережено; {note}."

    async def events_list() -> str:
        rows = plans.events()
        return "\n".join(f"№{r['id']} {r['start']} ({r['tz']}) {r['title']} [{r['status']}]" for r in rows) or "Подій немає."

    async def event_respond(event_id: int, action: str, new_when: str = "") -> str:
        return plans.respond(int(event_id), action, new_when)[0]

    async def shutdown_routine(event_id: int, grace_minutes: int = 10, enabled: bool = True) -> str:
        return plans.enable_shutdown(int(event_id), grace_minutes, bool(enabled))

    async def cancel_shutdown() -> str:
        return await plans.cancel_shutdown()

    async def queue_claude_task(title: str, project: str, task: str, when: str, access: str = "read", test_command: str = "",
                                tz: str = "", wake: bool = False) -> str:
        if not Path(project).expanduser().is_dir():
            return f"ПОМИЛКА: проєкту {project} не існує."
        jid, run_at = plans.queue_job(title, str(Path(project).expanduser()), task, when, access, test_command, tz)
        extra = ""
        if wake:
            extra = " " + await plans.register_wake(jid)
        return (f"OK: задачу №{jid} «{title}» поставлено на {run_at.strftime(FMT)} ({plans._tzname(tz)}), доступ: {access}, "
                f"без push, merge і деплою, зміни в окремому worktree.{extra}\n{POLICY}")

    async def list_jobs() -> str:
        rows = plans.jobs()
        return "\n".join(f"№{r['id']} {r['run_at']} [{r['status']}] {r['title']} ({r['access']}, {r['project']})" for r in rows) or "Черга порожня."

    async def job_result(job_id: int) -> str:
        rows = plans.store.query("SELECT * FROM jobs WHERE id = ?", (int(job_id),))
        if not rows:
            return f"Задачі №{job_id} немає."
        r = rows[0]
        return f"№{r['id']} «{r['title']}» [{r['status']}]\n{r['result'] or '(результату ще немає)'}"

    async def cancel_job(job_id: int) -> str:
        return "OK: скасовано." if plans.cancel_job(int(job_id)) else "Задачі немає або вона вже виконується чи завершена."

    def queue_warning(args: dict[str, Any]) -> str | None:
        return (f"поставити в чергу автономний запуск Claude Code у «{args.get('project')}» о {args.get('when')} "
                f"(доступ: {args.get('access', 'read')}; тести: {args.get('test_command') or 'немає'})")

    def shutdown_warning(args: dict[str, Any]) -> str | None:
        return "рутина вимкнення ПК після відмови від події" if args.get("enabled", True) else None

    return [
        Tool("event_add", "Записати подію з одним нагадуванням. Напр. «прогулянка о 14:35, нагадай за 10 хв» → when='14:35', remind_before=10. "
             "Час місцевий, tz (IANA, напр. Europe/Kyiv) необов'язковий.",
             obj({"title": s, "when": s, "remind_before": {"type": "integer"}, "tz": s}, ["title", "when"]), event_add, "read", "plans"),
        Tool("events_list", "Список запланованих подій.", obj({}, []), events_list, "read", "plans"),
        Tool("event_respond", "Відповідь на подію: go («піду»), reschedule (new_when; замінює старий час і нагадування, дубля не буде), "
             "cancel або decline (явна відмова).", obj({"event_id": {"type": "integer"}, "action": {"type": "string",
             "enum": ["go", "reschedule", "cancel", "decline"]}, "new_when": s}, ["event_id", "action"]), event_respond, "read", "plans"),
        Tool("shutdown_routine", "Увімкнути чи вимкнути добровільну рутину «якщо відмовлюся від події, вимкни ПК». Вимкнена за замовчуванням; "
             "лише після явної відмови; попереджає; програми не закриває примусово.",
             obj({"event_id": {"type": "integer"}, "grace_minutes": {"type": "integer"}, "enabled": {"type": "boolean"}}, ["event_id"]),
             shutdown_routine, "write", "plans", sensitive_if=shutdown_warning),
        Tool("cancel_shutdown", "Скасувати заплановане вимкнення ПК.", obj({}, []), cancel_shutdown, "read", "plans"),
        Tool("queue_claude_task", "Поставити в чергу автономне завдання для Claude Code (проєкт, текст, час; доступ read або edit; "
             "необов'язкова команда тестів). Без push/merge/deploy, зміни в окремому worktree. Завжди питає дозволу.",
             obj({"title": s, "project": s, "task": s, "when": s, "access": {"type": "string", "enum": ["read", "edit"]},
                  "test_command": s, "tz": s, "wake": {"type": "boolean", "description": "розбудити ПК зі сну (Windows)"}},
                 ["title", "project", "task", "when"]), queue_claude_task, "write", "plans", sensitive_if=queue_warning),
        Tool("list_jobs", "Черга задач для Claude Code і їхні статуси.", obj({}, []), list_jobs, "read", "plans"),
        Tool("job_result", "Результат задачі: статус, зміни, тести.", obj({"job_id": {"type": "integer"}}, ["job_id"]), job_result, "read", "plans"),
        Tool("cancel_job", "Скасувати задачу, що ще чекає в черзі.", obj({"job_id": {"type": "integer"}}, ["job_id"]), cancel_job, "read", "plans"),
    ]


# ---------------- run-due entry point (used by the Windows wake task) ----------------


async def _run_due() -> None:
    from .config import Config
    from .reminders import windows_toast

    cfg = Config.load()
    store = Store((cfg.data_dir or data_home()) / "skynet.db")
    plans = Plans(store, Reminders(store), cfg.data_dir or data_home())
    await plans.tick(notify=windows_toast)
    await plans.wait_idle()
    store.close()


def main() -> None:
    if sys.argv[1:] == ["run-due"]:
        asyncio.run(_run_due())
    else:
        print("usage: python -m skynet_core.plans run-due")


if __name__ == "__main__":
    main()
