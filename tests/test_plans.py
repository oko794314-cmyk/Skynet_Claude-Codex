from __future__ import annotations

import json
import sqlite3
from datetime import datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

import pytest

from skynet_core.control import CONTROL
from skynet_core.memory import Store
from skynet_core.plans import ClaudeRunner, Plans, plan_tools, wake_task_xml
from skynet_core.reminders import Reminders, Scheduler
from skynet_core.tools import ToolBox
from skynet_core.tools.base import SENSITIVE_PREFIX, UNATTENDED

KYIV = ZoneInfo("Europe/Kyiv")
NOW = datetime(2026, 12, 5, 13, 0, tzinfo=KYIV)


class Calls:
    """A fake for every external command; keeps what was run and answers by prefix."""

    def __init__(self, answers=None):
        self.log: list[tuple[list[str], str | None, str | None]] = []
        self.answers = answers or {}

    async def __call__(self, args, cwd=None, timeout=0, stdin=None):
        self.log.append((args, str(cwd) if cwd else None, stdin))
        for prefix, ans in self.answers.items():
            if " ".join(args).startswith(prefix) or prefix in " ".join(args):
                return ans(args) if callable(ans) else ans
        return 0, ""


@pytest.fixture
def env(tmp_path):
    store = Store(tmp_path / "s.db")
    rem = Reminders(store)
    calls = Calls()
    plans = Plans(store, rem, tmp_path, local_tz=KYIV, runner=ClaudeRunner(tmp_path, cmd=calls, claude="claude"),
                  net_check=lambda: True, system_cmd=calls, is_windows=True)
    return plans, rem, store, calls


# ---------------- events and reminders ----------------


def test_walk_at_1435_creates_one_reminder_at_1425_local_time(env):
    plans, rem, _, _ = env
    eid, note = plans.add_event("Прогулянка", "2026-12-05 14:35", remind_before=10, now=NOW)
    ev = plans.event(eid)
    assert (ev["start"], ev["tz"], ev["remind_before"]) == ("2026-12-05 14:35", "Europe/Kyiv", 10)
    rows = rem.active()
    assert len(rows) == 1 and rows[0]["due"] == "2026-12-05 14:25" and "Прогулянка" in rows[0]["text"] and "14:35" in rows[0]["text"]


def test_reschedule_replaces_the_old_time_without_a_duplicate(env):
    plans, rem, _, _ = env
    eid, _ = plans.add_event("Прогулянка", "2026-12-05 14:35", 10, now=NOW)
    msg, _ = plans.respond(eid, "reschedule", "2026-12-05 16:00", now=NOW)
    rows = rem.active()
    assert len(rows) == 1 and rows[0]["due"] == "2026-12-05 15:50" and "16:00" in rows[0]["text"]
    assert plans.event(eid)["start"] == "2026-12-05 16:00" and "старий час замінено" in msg
    plans.respond(eid, "reschedule", "2026-12-06 09:00", now=NOW)
    assert [r["due"] for r in rem.active()] == ["2026-12-06 08:50"]


def test_go_and_cancel(env):
    plans, rem, _, _ = env
    eid, _ = plans.add_event("Кава", "2026-12-05 15:00", 5, now=NOW)
    assert plans.respond(eid, "go")[0].startswith("OK") and plans.event(eid)["status"] == "confirmed" and len(rem.active()) == 1
    plans.respond(eid, "cancel")
    assert plans.event(eid)["status"] == "cancelled" and rem.active() == [] and plans.events() == []
    assert "немає" in plans.respond(eid, "go")[0]


def test_reminder_in_the_past_is_not_created(env):
    plans, rem, _, _ = env
    _, note = plans.add_event("Скоро", "2026-12-05 13:05", 10, now=NOW)
    assert "минув" in note and rem.active() == []


def test_other_time_zone_is_converted_to_pc_time(env):
    plans, rem, _, _ = env
    plans.add_event("Дзвінок у Нью-Йорку", "2026-12-05 09:00", 10, tz="America/New_York", now=NOW)
    assert rem.active()[0]["due"] == "2026-12-05 15:50"  # 09:00 EST = 16:00 Kyiv, minus 10 min


async def test_reminder_survives_restart_and_fires_once(tmp_path):
    db = tmp_path / "s.db"
    s1 = Store(db)
    Plans(s1, Reminders(s1), tmp_path, local_tz=KYIV).add_event("Прогулянка", "2026-12-05 14:35", 10, now=NOW)
    s1.close()
    s2 = Store(db)  # a restart
    rem = Reminders(s2)
    got: list[str] = []

    async def note(m):
        got.append(m)

    sch = Scheduler(rem, [note], plans=Plans(s2, rem, tmp_path, local_tz=KYIV))
    assert await sch.tick(datetime(2026, 12, 5, 14, 26)) == 1
    assert await sch.tick(datetime(2026, 12, 5, 14, 27)) == 0 and await sch.tick(datetime(2026, 12, 6, 9, 0)) == 0
    assert len(got) == 1 and "Прогулянка" in got[0]


# ---------------- shutdown routine ----------------


async def test_silence_is_not_a_refusal_and_nothing_shuts_down(env):
    plans, _, store, calls = env
    eid, _ = plans.add_event("Прогулянка", "2026-12-05 14:35", 10, now=NOW)
    plans.enable_shutdown(eid, 10)
    await plans.tick(NOW + timedelta(days=2))  # the person never answered
    assert store.query("SELECT * FROM shutdowns") == [] and not [c for c in calls.log if c[0][0] == "shutdown"]


async def test_default_is_off_even_after_decline(env):
    plans, _, store, calls = env
    eid, _ = plans.add_event("Прогулянка", "2026-12-05 14:35", 10, now=NOW)
    msg, notes = plans.respond(eid, "decline", now=NOW)
    assert notes == [] and store.query("SELECT * FROM shutdowns") == []
    await plans.tick(NOW + timedelta(days=1))
    assert not [c for c in calls.log if c[0][0] == "shutdown"]


async def test_decline_with_routine_warns_waits_and_does_not_force(env):
    plans, _, store, calls = env
    eid, _ = plans.add_event("Прогулянка", "2026-12-05 14:35", 10, now=NOW)
    plans.enable_shutdown(eid, 10)
    msg, notes = plans.respond(eid, "decline", now=NOW)
    assert notes and "вимкнеться о 13:10" in notes[0] and "Збережи роботу" in notes[0] and "скасуй" in notes[0].lower()
    sent: list[str] = []

    async def notify(m):
        sent.append(m)

    await plans.tick(NOW + timedelta(minutes=5), notify)  # still inside the warning time
    assert not [c for c in calls.log if c[0][0] == "shutdown"]
    await plans.tick(NOW + timedelta(minutes=11), notify)
    cmd = next(c[0] for c in calls.log if c[0][0] == "shutdown")
    assert cmd[:2] == ["shutdown", "/s"] and "/f" not in cmd and "/t" in cmd  # a countdown, applications are not force-closed
    assert "скасувати" in sent[-1].lower()
    assert "OK" in await plans.cancel_shutdown() and [c[0] for c in calls.log][-1] == ["shutdown", "/a"]


async def test_cancel_shutdown_before_it_fires(env):
    plans, _, store, calls = env
    eid, _ = plans.add_event("Прогулянка", "2026-12-05 14:35", 10, now=NOW)
    plans.enable_shutdown(eid, 10)
    plans.respond(eid, "decline", now=NOW)
    assert "OK" in await plans.cancel_shutdown()
    await plans.tick(NOW + timedelta(hours=1))
    assert not [c for c in calls.log if c[0][0] == "shutdown"]


async def test_no_shutdown_when_state_is_not_safe(env):
    plans, _, store, calls = env
    eid, _ = plans.add_event("Прогулянка", "2026-12-05 14:35", 10, now=NOW)
    plans.enable_shutdown(eid, 10)
    plans.respond(eid, "decline", now=NOW)
    store.execute("INSERT INTO jobs(title, project, prompt, run_at, tz, status, created, beat) VALUES ('x','p','q','2026-12-05 12:00','Europe/Kyiv','running','now','2026-12-05 13:00:00')")
    sent: list[str] = []

    async def notify(m):
        sent.append(m)

    await plans.tick(NOW + timedelta(minutes=20), notify)
    assert not [c for c in calls.log if c[0][0] == "shutdown"] and "не вимкнено" in sent[0]
    # and the same when the agent is busy with something
    plans.respond(eid, "decline", now=NOW)
    CONTROL.begin_task()
    store.execute("UPDATE jobs SET status = 'done'")
    store.execute("INSERT INTO shutdowns(event_id, due) VALUES (?, ?)", (eid, "2026-12-05 13:00"))
    await plans.tick(NOW + timedelta(minutes=20), notify)
    assert not [c for c in calls.log if c[0][0] == "shutdown"]


def test_shutdown_routine_tool_always_asks_even_in_auto(env):
    import asyncio

    plans, *_ = env
    asked: list[str] = []

    async def no(t):
        asked.append(t)
        return False

    box = ToolBox("auto", confirm=no)
    for t in plan_tools(plans):
        box.add(t)
    eid, _ = plans.add_event("Прогулянка", "2026-12-05 14:35", 10, now=NOW)
    r = asyncio.run(box.call("shutdown_routine", {"event_id": eid}))
    assert r.startswith("ВІДМОВА") and asked[0].startswith(SENSITIVE_PREFIX) and not plans.shutdown_enabled(eid)


# ---------------- queued Claude Code jobs ----------------


def queue(plans, **kw):
    args = dict(title="Тести", project=str(plans.runner.work_dir), prompt="Знайди й виправ падіння тестів", when="2026-12-06 05:00", now=NOW)
    return plans.queue_job(**{**args, **kw})


async def test_job_runs_in_a_worktree_without_push_and_reports(env):
    plans, _, store, calls = env
    calls.answers = {
        "claude": (0, json.dumps({"result": "Виправив 2 тести", "is_error": False})),
        "git -C " + str(plans.runner.work_dir / "worktrees" / "job-1") + " status": (0, " M a.py\n"),
        "diff --stat": (0, " a.py | 2 +-\n 1 file changed"),
        "pytest": (0, "5 passed"),
    }
    jid, run_at = queue(plans, access="edit", test_command="python -m pytest -q")
    assert run_at == datetime(2026, 12, 6, 5, 0, tzinfo=KYIV)
    sent: list[str] = []

    async def notify(m):
        sent.append(m)

    await plans.tick(datetime(2026, 12, 6, 5, 1, tzinfo=KYIV), notify)
    await plans.wait_idle()
    job = store.query("SELECT * FROM jobs WHERE id = ?", (jid,))[0]
    assert job["status"] == "done" and "Виправив 2 тести" in job["result"] and "a.py" in job["result"] and "5 passed" in job["result"]
    assert "не запушено, не злито" in job["result"] and "skynet/job-1" in job["result"]
    flat = [" ".join(c[0]) for c in calls.log]
    assert any("worktree add -b skynet/job-1" in f for f in flat)
    assert not any(w in f for f in flat if not f.startswith("claude") for w in ("push", "merge", "gh ", "deploy"))  # nothing leaves the PC or lands on main
    claude = next(c for c in calls.log if c[0][0] == "claude")
    assert "--disallowedTools" in claude[0] and "git push" in claude[0][claude[0].index("--disallowedTools") + 1]
    assert claude[0][claude[0].index("--permission-mode") + 1] == "acceptEdits" and claude[2] == "Знайди й виправ падіння тестів"
    assert claude[1].endswith("job-1") and "✅" in sent[0]


async def test_read_access_job_cannot_edit(env):
    plans, _, store, calls = env
    calls.answers = {"claude": (0, json.dumps({"result": "огляд"}))}
    queue(plans, access="read")
    await plans.tick(datetime(2026, 12, 6, 5, 1, tzinfo=KYIV))
    await plans.wait_idle()
    args = next(c[0] for c in calls.log if c[0][0] == "claude")
    assert args[args.index("--permission-mode") + 1] == "plan" and "Edit" not in args[args.index("--allowedTools") + 1]


async def test_edit_needs_a_git_repo(env):
    plans, _, store, calls = env
    calls.answers = {"rev-parse": (128, "not a git repository")}
    jid, _ = queue(plans, access="edit")
    await plans.tick(datetime(2026, 12, 6, 5, 1, tzinfo=KYIV))
    await plans.wait_idle()
    row = store.query("SELECT * FROM jobs WHERE id = ?", (jid,))[0]
    assert row["status"] == "failed" and "git-репозиторії" in row["result"] and not [c for c in calls.log if c[0][0] == "claude"]


async def test_missed_job_does_not_run_after_a_long_off_period(env):
    plans, _, store, calls = env
    jid, _ = queue(plans, grace_minutes=120)
    sent: list[str] = []

    async def notify(m):
        sent.append(m)

    for hours in (30, 31, 32):  # the PC was off, then ticks arrive again and again
        await plans.tick(datetime(2026, 12, 6, 5, 0, tzinfo=KYIV) + timedelta(hours=hours), notify)
    row = store.query("SELECT * FROM jobs")[0]
    assert row["status"] == "missed" and "Повторно не запускається" in row["result"]
    assert not [c for c in calls.log if c[0][0] == "claude"] and len(sent) == 1


async def test_job_runs_at_most_once_even_with_two_skynets(tmp_path):
    store = Store(tmp_path / "s.db")
    calls = Calls({"claude": (0, json.dumps({"result": "ok"}))})
    mk = lambda: Plans(store, Reminders(store), tmp_path, local_tz=KYIV, runner=ClaudeRunner(tmp_path, cmd=calls, claude="claude"), net_check=lambda: True)  # noqa: E731
    a, b = mk(), mk()  # e.g. skynet.bat and telegram.bat both running
    queue(a)
    at = datetime(2026, 12, 6, 5, 1, tzinfo=KYIV)
    await a.tick(at)
    await b.tick(at)
    await a.wait_idle()
    await b.wait_idle()
    assert len([c for c in calls.log if c[0][0] == "claude"]) == 1


async def test_no_network_waits_inside_the_grace_window_then_is_missed(env):
    plans, _, store, calls = env
    plans.net_check = lambda: False
    queue(plans, grace_minutes=60)
    await plans.tick(datetime(2026, 12, 6, 5, 10, tzinfo=KYIV))
    assert store.query("SELECT status FROM jobs")[0]["status"] == "queued" and not calls.log
    await plans.tick(datetime(2026, 12, 6, 6, 30, tzinfo=KYIV))
    assert store.query("SELECT status FROM jobs")[0]["status"] == "missed"
    plans.net_check = lambda: True
    queue(plans, grace_minutes=60)
    await plans.tick(datetime(2026, 12, 6, 5, 10, tzinfo=KYIV))  # network is back inside the window: it runs
    await plans.wait_idle()
    assert store.query("SELECT status FROM jobs ORDER BY id DESC")[0]["status"] == "done"


def test_dead_owner_job_is_interrupted_not_rerun_but_a_live_one_is_left_alone(tmp_path):
    store = Store(tmp_path / "s.db")
    p = Plans(store, Reminders(store), tmp_path, local_tz=KYIV)
    old = (datetime.now() - timedelta(hours=1)).strftime("%Y-%m-%d %H:%M:%S")
    fresh = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    for beat in (old, fresh):
        store.execute("INSERT INTO jobs(title, project, prompt, run_at, tz, status, owner, beat, created) VALUES ('t','p','q','2026-12-06 05:00','Europe/Kyiv','running','x',?,'n')", (beat,))
    Plans(store, Reminders(store), tmp_path, local_tz=KYIV)  # a Skynet starts
    assert [r["status"] for r in store.query("SELECT status FROM jobs ORDER BY id")] == ["interrupted", "running"]


def test_queue_tool_always_asks_and_is_refused_unattended(env, tmp_path):
    import asyncio

    plans, *_ = env
    asked: list[str] = []

    async def yes(t):
        asked.append(t)
        return True

    box = ToolBox("auto", confirm=yes)
    for t in plan_tools(plans):
        box.add(t)
    args = {"title": "Ніч", "project": str(tmp_path), "task": "огляд", "when": "2026-12-06 05:00", "access": "edit", "test_command": "pytest -q"}
    out = asyncio.run(box.call("queue_claude_task", args))
    assert out.startswith("OK") and asked[0].startswith(SENSITIVE_PREFIX) and "pytest -q" in asked[0] and "без push, merge і деплою" in out
    assert "вимкнений" in out and "пропущена" in out  # the PC states are explained up front
    token = UNATTENDED.set(True)
    try:
        assert asyncio.run(box.call("queue_claude_task", args)).startswith("ВІДМОВА")
    finally:
        UNATTENDED.reset(token)
    assert len(asked) == 1 and len(plans.jobs()) == 1


def test_wake_task_definition_wakes_from_sleep(env):
    xml = wake_task_xml(7, datetime(2026, 12, 6, 5, 0), r"C:\Py\python.exe", r"C:\skynet")
    assert "<WakeToRun>true</WakeToRun>" in xml and "2026-12-06T05:00:00" in xml and "skynet_core.plans run-due" in xml
    assert "<StartWhenAvailable>false" in xml  # a missed start must not run later by itself


async def test_register_wake_uses_schtasks(env):
    plans, _, _, calls = env
    jid, _ = queue(plans)
    out = await plans.register_wake(jid, python="python", workdir=".")
    sc = next(c[0] for c in calls.log if c[0][0] == "schtasks")
    assert sc[:3] == ["schtasks", "/Create", "/TN"] and sc[3] == f"SkynetJob{jid}" and out.startswith("OK") and "з повністю вимкненого не розбудить" in out


@pytest.mark.skipif(__import__("sys").platform == "win32" or not __import__("shutil").which("git"), reason="needs git and a POSIX shell")
async def test_real_git_worktree_with_a_stub_claude(tmp_path):
    import os
    import stat
    import subprocess

    repo = tmp_path / "proj"
    repo.mkdir()
    env = {**os.environ, "GIT_AUTHOR_NAME": "t", "GIT_AUTHOR_EMAIL": "t@t", "GIT_COMMITTER_NAME": "t", "GIT_COMMITTER_EMAIL": "t@t"}
    run = lambda *a: subprocess.run(["git", "-C", str(repo), *a], check=True, capture_output=True, text=True, env=env)  # noqa: E731
    run("init", "-q", "-b", "main")
    (repo / "a.txt").write_text("one")
    run("add", "-A")
    run("commit", "-q", "-m", "init")
    stub = tmp_path / "claude"
    stub.write_text('#!/bin/sh\ncat > /dev/null\necho changed > made-by-agent.txt\necho \'{"result": "готово", "is_error": false}\'\n')
    stub.chmod(stub.stat().st_mode | stat.S_IEXEC)
    store = Store(tmp_path / "s.db")
    plans = Plans(store, Reminders(store), tmp_path, local_tz=KYIV, runner=ClaudeRunner(tmp_path, claude=str(stub)), net_check=lambda: True)
    jid, _ = plans.queue_job("Реальний", str(repo), "зроби щось", "2026-12-06 05:00", access="edit", now=NOW)
    await plans.tick(datetime(2026, 12, 6, 5, 1, tzinfo=KYIV))
    await plans.wait_idle()
    row = store.query("SELECT * FROM jobs")[0]
    assert row["status"] == "done", row["result"]
    wt = tmp_path / "worktrees" / f"job-{jid}"
    assert (wt / "made-by-agent.txt").exists() and not (repo / "made-by-agent.txt").exists()  # the main checkout is untouched
    assert run("rev-parse", "--abbrev-ref", "HEAD").stdout.strip() == "main"
    assert f"skynet/job-{jid}" in run("branch", "--list").stdout and "made-by-agent.txt" in row["result"]
    assert run("log", "--oneline", "main").stdout.count("\n") == 1  # nothing merged into main
