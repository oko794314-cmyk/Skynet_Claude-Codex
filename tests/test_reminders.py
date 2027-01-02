from __future__ import annotations

import asyncio
import json
from datetime import datetime

import httpx
import pytest
from conftest import ScriptedLLM, call

from skynet_core.memory import Store
from skynet_core.reminders import Reminders, Scheduler, next_due, parse_when
from skynet_core.session import make_scheduler, open_agent
from skynet_core.telegram import Bot

NOW = datetime(2026, 12, 1, 10, 0)  # Tuesday


def test_parse_when():
    assert parse_when("+30m", NOW) == datetime(2026, 12, 1, 10, 30)
    assert parse_when("+1h30m", NOW) == datetime(2026, 12, 1, 11, 30)
    assert parse_when("+2д", NOW) == datetime(2026, 12, 3, 10, 0)
    assert parse_when("09:00", NOW) == datetime(2026, 12, 2, 9, 0)   # already passed today -> tomorrow
    assert parse_when("15:45", NOW) == datetime(2026, 12, 1, 15, 45)
    assert parse_when("2026-12-24 18:00", NOW) == datetime(2026, 12, 24, 18, 0)
    assert parse_when("2026-12-24T18:00", NOW) == datetime(2026, 12, 24, 18, 0)
    with pytest.raises(ValueError):
        parse_when("колись", NOW)


def test_next_due():
    due = datetime(2026, 12, 1, 9, 0)
    assert next_due(due, "", NOW) is None
    assert next_due(due, "daily", NOW) == datetime(2026, 12, 2, 9, 0)
    assert next_due(due, "hourly", NOW) == datetime(2026, 12, 1, 11, 0)
    fri = datetime(2026, 12, 4, 9, 0)
    assert next_due(fri, "weekdays", datetime(2026, 12, 4, 9, 1)) == datetime(2026, 12, 7, 9, 0)
    assert next_due(due, "monthly", NOW) == datetime(2027, 1, 1, 9, 0)


async def test_claim_is_atomic_and_repeats(tmp_path):
    st = Store(tmp_path / "r.db")
    rem = Reminders(st)
    rid, _ = rem.add("вода", "2026-12-01 09:00", repeat="daily")
    rem.add("раз", "2026-12-01 09:30")
    rem.add("потім", "2026-12-05 09:30")
    fired = rem.claim_due(NOW)
    assert sorted(r["text"] for r in fired) == ["вода", "раз"]
    assert rem.claim_due(NOW) == []  # second Skynet sees nothing
    active = {r["text"]: r["due"] for r in rem.active()}
    assert active == {"вода": "2026-12-02 09:00", "потім": "2026-12-05 09:30"}
    assert rem.cancel(rid) and not rem.cancel(rid)


async def test_scheduler_notifies_and_runs_tasks(cfg, tmp_path):
    cfg.data_dir = tmp_path / "d"
    cfg.autonomy = "ask"
    asked: list[str] = []

    async def confirm(d):
        asked.append(d)
        return True

    llm = ScriptedLLM([
        # the person sets a scheduled task through chat
        json.dumps({"needs_tools": True, "steps": ["поставити задачу"]}),
        call("add_reminder", text="створи звіт", when="2026-12-01 09:00", run_task=True),
        "Поставив.", json.dumps({"done": True}),
        # at 09:00 the task runs with nobody around
        json.dumps({"needs_tools": True, "steps": ["записати звіт"]}),
        call("write_file", path="report.txt", content="звіт"),
        "Не вийшло: потрібен дозвіл.", json.dumps({"done": True}),
    ])
    got: list[str] = []

    async def sink(m):
        got.append(m)

    async with open_agent(cfg, llm=llm, confirm=confirm) as (agent, _):
        await agent.run("щодня о 9 створюй звіт")
        assert "[1]" in await agent.tools.call("list_reminders", {})
        sched = make_scheduler(agent, [sink])
        assert await sched.tick(NOW) == 1
    assert asked == []  # unattended task never prompts
    assert not (tmp_path / "report.txt").exists()
    assert "Задача за розкладом" in got[0] and "потрібен дозвіл" in got[0]


async def test_plain_reminder_and_broken_notifier(tmp_path):
    rem = Reminders(Store(tmp_path / "p.db"))
    rem.add("подзвонити мамі", "2026-12-01 09:00")
    got: list[str] = []

    async def broken(m):
        raise RuntimeError("offline")

    async def sink(m):
        got.append(m)

    assert await Scheduler(rem, [broken, sink]).tick(NOW) == 1
    assert got == ["⏰ Нагадування: подзвонити мамі"]


async def test_telegram_bot_filters_users_and_confirms():
    sent: list[dict] = []
    updates = [
        {"update_id": 1, "message": {"text": "привіт", "from": {"id": 666}, "chat": {"id": 666}}},
        {"update_id": 2, "message": {"text": "зроби щось", "from": {"id": 42}, "chat": {"id": 42}}},
    ]

    bot: Bot | None = None

    async def handler(request: httpx.Request) -> httpx.Response:
        method = request.url.path.rsplit("/", 1)[-1]
        body = json.loads(request.content or b"{}")
        if method == "getUpdates":
            await asyncio.sleep(0.01)  # real long polling waits; keep the loop cooperative
            if bot is not None and 42 in bot.waiting_answer and len(updates) == 2:
                updates.append({"update_id": 3, "message": {"text": "так", "from": {"id": 42}, "chat": {"id": 42}}})
            batch = [u for u in updates if u["update_id"] >= body.get("offset", 0)]
            return httpx.Response(200, json={"ok": True, "result": batch})
        sent.append(body)
        return httpx.Response(200, json={"ok": True, "result": {}})

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        bot = Bot("T", {42}, client)
        task = asyncio.create_task(bot.poll())
        chat, text = await asyncio.wait_for(bot.inbox.get(), 2)
        assert (chat, text) == (42, "зроби щось")
        assert "666" in sent[0]["text"]  # stranger gets their id, nothing else
        bot.current_chat = 42
        assert await asyncio.wait_for(bot.confirm("видалити файл"), 3) is True
        task.cancel()
