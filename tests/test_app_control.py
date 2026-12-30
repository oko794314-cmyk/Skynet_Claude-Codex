"""The agent drives the app: modes by phrase, the plan in the briefing, and the feed that shows its steps everywhere."""
from __future__ import annotations

import asyncio
from datetime import date, datetime, timedelta

import pytest
from fastapi.testclient import TestClient

from skynet import protocols
from skynet.tools import appctl, base, dayplan, reminders
from skynet_core.dayplan import DayPlan, last_occurrence, occurs
from skynet_core.memory import Store
from skynet_core.scenarios.protocols import TEMPLATES, untouched
from skynet_core.server import create_app

MODES = [{"id": i, "name": n} for i, n in (("work", "Робота"), ("game", "Гра"), ("night", "Ніч"), ("study", "Навчання"), ("m1", "Малювання"))]


@pytest.fixture
def window():
    appctl.ACTIVITY.clear(); appctl.take()
    appctl.CONTEXT.clear()
    appctl.CONTEXT.update(tab="Чат", mode="", music="", modes=MODES)
    yield appctl
    appctl.CONTEXT.clear(); appctl.ACTIVITY.clear()


@pytest.fixture
def plan(tmp_path, window):
    dayplan.PLAN = DayPlan(Store(tmp_path / "m.db"))
    yield dayplan.PLAN
    dayplan.PLAN = None


@pytest.mark.parametrize("said, name", [
    ("включи режим гри", "Гра"), ("Скайнет, увімкни ігровий режим!", "Гра"), ("режим гри", "Гра"), ("йду грати", "Гра"),
    ("увімкни мені режим навчання", "Навчання"), ("нічний режим", "Ніч"), ("режим малювання", "Малювання"),
    ("включи робочий режим будь ласка", "Робота")])
def test_mode_phrases(window, said, name):
    assert appctl.mode_command(said) == {"action": "on", "name": name}
    assert protocols.match(said) is None  # the ready-made example gives way
    assert protocols.quick(said) == [("app_mode", {"action": "on", "name": name})]


@pytest.mark.parametrize("said", ["що таке режим гри", "збери ігровий режим: стім, гучність 40", "режим інкогніто", "гра",
                                  "запусти гру", "постав режим сну на ноутбуці через годину"])
def test_not_a_mode(window, said):
    assert appctl.mode_command(said) is None


def test_mode_off_and_without_a_window(window):
    window.CONTEXT["mode"] = "Гра"
    assert appctl.mode_command("вимкни режим гри") == {"action": "off"} == appctl.mode_command("вимкни режим")
    assert appctl.mode_command("вимкни нічний режим") is None  # another mode is on
    window.CONTEXT.clear()
    assert appctl.mode_command("режим гри") is None
    assert protocols.match("режим гри")["name"] == "Гра"


def test_only_a_changed_example_wins_over_the_mode():
    raw = {**TEMPLATES[1][0], "id": "x"}
    assert untouched(raw)
    assert not untouched({**raw, "triggers": {"phrases": ["режим гри"]}})
    nodes = [dict(n, params=dict(n["params"])) for n in raw["nodes"]]
    nodes[1]["params"]["percent"] = 20
    assert not untouched({**raw, "nodes": nodes})


def call(name, **args):
    t = base.REGISTRY[name]
    return t.func(**base.check_args(t, args))


def test_plan_goes_to_the_briefing(plan, window):
    out = call("day_plan", action="add", items=[{"title": "Зал", "time": "18:30", "day": "завтра"}, {"title": "Хліб", "day": "завтра"}])
    assert "додав 2" in out and "18:30 Зал" in out
    day = date.today() + timedelta(days=1)
    assert [i["title"] for i in plan.of(day)] == ["Зал", "Хліб"]
    assert appctl.ACTIVITY[-1]["kind"] == "plan.changed" and appctl.ACTIVITY[-1]["data"]["day"] == day.isoformat()
    assert "Вже були: 2" in call("day_plan", action="add", items=[{"title": "зал", "time": "18:30", "day": "завтра"}, {"title": "Хліб", "day": "завтра"}])
    call("day_plan", action="move", what="зал", time="19:00")
    assert plan.of(day)[0]["time"] == "19:00"
    call("day_plan", action="move", what="хліб", time="9")  # an untimed task gets an hour
    assert [i["time"] for i in plan.of(day)] == ["09:00", "19:00"]
    call("day_plan", action="remove", what="зал")
    assert "Зал" not in call("day_plan", action="list", day="завтра")


def test_nothing_is_written_when_one_item_is_wrong(plan):
    with pytest.raises(base.ToolError):
        call("day_plan", action="add", items=[{"title": "А", "time": "10:00"}, {"title": "Б", "time": "27:00"}])
    assert plan.all() == []


def test_weekly_timetable_and_ticks_per_day(plan):
    call("day_plan", action="add", items=[{"title": "Англійська", "time": "17:00", "day": "пн, ср, пт", "weekly": True}])
    for n in range(14):
        d = date.today() + timedelta(days=n)
        assert bool(plan.of(d)) == (d.weekday() in (0, 2, 4)), d
    d = next(date.today() + timedelta(days=n) for n in range(7) if (date.today() + timedelta(days=n)).weekday() == 0)
    plan.done(plan.of(d)[0]["id"], True, d.isoformat())
    assert plan.of(d)[0]["done"] and not plan.of(d + timedelta(days=7))[0]["done"]


def test_reminders_live_in_the_plan_and_ring_once(plan):
    out = call("set_reminder", text="вода", when="через 10 хвилин")
    assert "нагадаю" in out and "вода" in call("list_reminders")
    item = plan.all()[0]
    assert reminders.take_due(datetime.now()) == []
    fired = reminders.take_due(item["due"] + timedelta(minutes=1))
    assert [f["text"] for f in fired] == ["вода"] and not fired[0]["missed"]
    assert reminders.take_due(item["due"] + timedelta(hours=1)) == []  # not twice
    assert plan.all()[0]["done"] is False  # only the person ticks it
    call("day_plan", action="move", what="вода", day="завтра")
    assert len(reminders.take_due(item["due"] + timedelta(days=1, minutes=1))) == 1  # moved: rings again


def test_daily_rings_each_day_and_old_rows_stay_silent(tmp_path):
    s = Store(tmp_path / "m.db")
    from skynet_core.reminders import Reminders

    r = Reminders(s)
    r.add("старе", "2026-01-05 09:00")
    r.add("зарядка", "2026-01-05 08:00", "daily")
    s.execute("UPDATE reminders SET created = '2026-01-01 00:00'")
    p = DayPlan(s, now=datetime(2026, 1, 10, 12))  # the first start of this version
    assert p.take_due(datetime(2026, 1, 10, 13)) == []
    due = p.take_due(datetime(2026, 1, 11, 9))
    assert [(d["text"], d["missed"]) for d in due] == [("зарядка", True)]


def test_old_file_moves_once(plan, tmp_path, monkeypatch):
    monkeypatch.setattr(reminders, "_path", lambda: tmp_path / "reminders.json")
    when = datetime.now() + timedelta(hours=3)
    reminders._save([{"id": "a", "text": "подзвонити", "due": when.isoformat(timespec="seconds"), "repeat": "weekly",
                      "created": datetime.now().isoformat(timespec="seconds")}, {"id": "b"}])
    assert reminders.move_to_plan() == 1 and reminders.move_to_plan() == 0
    assert (plan.all()[0]["title"], plan.all()[0]["repeat"]) == ("подзвонити", "weekly")


def test_occurrences():
    due = datetime(2026, 1, 31, 9, 0)  # Saturday
    assert occurs(due, "monthly", date(2026, 2, 28)) and not occurs(due, "monthly", date(2026, 2, 27))
    assert last_occurrence(due, "weekdays", datetime(2026, 2, 2, 8)) == due
    assert last_occurrence(due, "hourly", datetime(2026, 1, 31, 11, 30)) == datetime(2026, 1, 31, 11, 0)
    assert last_occurrence(due, "", datetime(2026, 1, 30)) is None


def test_days_in_words():
    wed = date(2026, 12, 23)
    assert dayplan.parse_days("пт", today=wed) == [(date(2026, 12, 25), "")]
    assert dayplan.parse_days("в понеділок і середу", True, wed) == [(date(2026, 12, 28), "weekly"), (wed, "weekly")]
    assert dayplan.parse_days("1.02", today=wed) == [(date(2027, 2, 1), "")]
    assert dayplan.parse_days("будні", today=date(2026, 12, 26)) == [(date(2026, 12, 28), "weekdays")]
    with pytest.raises(base.ToolError):
        dayplan.parse_days("колись", today=wed)


async def test_feed_wakes_at_once_and_from_a_thread(window):
    first = await appctl.feed(-1, 5)
    assert first["activity"] == []
    waiting = asyncio.create_task(appctl.feed(first["seq"], 5))
    await asyncio.sleep(0.05)
    await asyncio.to_thread(appctl.tell, "plan.changed", {"text": "x"})
    got = await asyncio.wait_for(waiting, 1)
    assert [a["kind"] for a in got["activity"]] == ["plan.changed"]
    waiting = asyncio.create_task(appctl.feed(got["seq"], 5))
    asked = asyncio.create_task(appctl.ask_window("app.state", {}))
    cmd = (await asyncio.wait_for(waiting, 1))["commands"][0]
    appctl.done(cmd["id"], {"ok": True, "message": "є"})
    assert await asked == "є"


async def test_a_reopened_window_sees_only_running_tasks(window):
    for run, end in (("run1", True), ("run2", False)):
        appctl.note_activity(run, "run.started", {"title": run})
        if end:
            appctl.note_activity(run, "run.status", {"status": "completed"})
    assert [a["run"] for a in (await appctl.feed(-1, 5))["activity"]] == ["run2"]
    assert [a["run"] for a in (await appctl.feed(10**9, 5))["activity"]] == ["run2"]  # the core was restarted


def test_window_link_needs_the_token(cfg, window):
    with TestClient(create_app(cfg, token="s3cret")) as c:
        for method, path in (("get", "/ui/feed?after=-1"), ("post", "/ui/context"), ("get", "/ui/commands")):
            assert getattr(c, method)(path).status_code == 401
        h = {"Authorization": "Bearer s3cret"}
        assert c.post("/ui/context", headers=h, json={"tab": "Режими", "mode": "Гра", "modes": MODES}).json() == {"ok": True}
        assert "«Режими», режим «Гра»" in appctl.window_note()
        assert c.get("/ui/feed?after=-1", headers=h).json()["commands"] == []


def test_scenario_made_by_the_agent_reaches_the_window_started_by_the_exe(monkeypatch):
    from skynet import winenv

    monkeypatch.delenv("SKYNET_CORE_DIR", raising=False)
    monkeypatch.setattr(winenv, "IS_WIN", True)
    assert not winenv.in_window()
    monkeypatch.setenv("SKYNET_EXIT_ON_STDIN_EOF", "1")  # what desktop/src-tauri sets for its core
    assert winenv.in_window() and not winenv.isolated()


# ---- Skynet speaks first ----

from skynet import initiative  # noqa: E402

CTX = {"tab": "Головна", "mode": "", "music": "", "modes": MODES, "proactive": True}


@pytest.fixture
def quiet_home(tmp_path, monkeypatch, plan):
    monkeypatch.setenv("SKYNET_HOME", str(tmp_path / "h"))
    initiative.OFFERED.clear()
    return plan


WED = datetime(2026, 12, 23, 19, 5)  # a Wednesday


def played(days, hour=19, minute=0):
    for back in days:
        initiative.note("mode:Гра", (WED - timedelta(days=back)).replace(hour=hour, minute=minute))


def test_habit_is_counted_not_guessed(quiet_home):
    played([1, 2])
    assert initiative.habit(WED, CTX) is None  # twice is not a habit
    played([5])
    assert initiative.habit(WED, CTX) == ("mode:Гра", 3)
    assert initiative.habit(WED.replace(hour=12), CTX) is None
    assert initiative.habit(WED, {**CTX, "mode": "Робота"}) is None
    assert initiative.habit(WED - timedelta(days=4), CTX) is None  # a Saturday is another kind of day
    assert initiative.habit(WED, {**CTX, "modes": []}) is None  # the mode is gone
    played([0], hour=18)
    assert initiative.habit(WED, CTX) is None  # already today


async def test_offers_once_and_stops_after_two_refusals(quiet_home):
    played([1, 2, 5, 6])
    day = WED.replace(hour=9)
    first = initiative.next_offer(day, CTX, quiet_home)
    assert first["id"] == "brief" and "вільний" in first["text"] and "chat" in first["act"]
    assert initiative.next_offer(day, CTX, quiet_home) is None
    offer = initiative.next_offer(WED, CTX, quiet_home)
    assert "Гра" in offer["text"] and offer["act"] == {"do": "mode.on", "args": {"name": "Гра"}}
    assert initiative.next_offer(WED, CTX, quiet_home) is None
    await initiative.answered(offer["id"], False, quiet_home, WED)
    again = WED + timedelta(days=1)
    initiative.next_offer(again, CTX, quiet_home)  # that day's brief
    offer = initiative.next_offer(again, CTX, quiet_home)
    await initiative.answered(offer["id"], False, quiet_home, again)
    assert initiative.habit(again + timedelta(days=4), CTX) is None  # refused twice


async def test_evening_leftovers_move_only_after_yes(quiet_home):
    p, today = quiet_home, WED.date().isoformat()
    p.add("Звіт", today, "12:00"); p.add("Молоко", today); p.add("Зал", today, "18:00", "daily")
    night = WED.replace(hour=21, minute=30)
    offer = initiative.next_offer(night, CTX, p)
    assert offer["id"] == "evening" and "2 справи" in offer["text"]
    assert len(p.of(WED.date())) == 3
    await initiative.answered("evening", True, p, night)
    assert [i["title"] for i in p.of(WED.date())] == ["Зал"]
    assert {i["title"] for i in p.of(WED.date() + timedelta(days=1))} == {"Звіт", "Молоко", "Зал"}


def test_silent_when_asked_or_busy(quiet_home):
    now = WED.replace(hour=9)
    assert initiative.next_offer(now, {**CTX, "proactive": False}, quiet_home) is None
    assert initiative.next_offer(now, {**CTX, "mode": "Кіно"}, quiet_home) is None
    quiet_home.add("Дзвінок", WED.date().isoformat(), "09:15")
    assert initiative.next_offer(now, {**CTX, "mode": "Кіно", "warns": True}, quiet_home) is None  # the window warns by itself
    assert "Через 10 хвилин: Дзвінок" in initiative.next_offer(now, {**CTX, "mode": "Кіно"}, quiet_home)["text"]


def test_undo_phrase_only_right_after_a_change(window, monkeypatch):
    assert protocols.quick("поверни як було") is None
    monkeypatch.setattr(appctl, "CHANGED_AT", appctl.time.monotonic())
    assert protocols.quick("поверни як було") == [("app_settings", {"action": "undo"})]


async def test_brief_names_what_is_late_and_what_clashes(plan):
    today = date.today()
    now = datetime.combine(today, datetime.min.time()).replace(hour=12)
    for title, at in (("Лист", "09:00"), ("Зйомка", "15:00"), ("Стоматолог", "15:00")):
        plan.add(title, today.isoformat(), at)
    plan.add("Монтаж", (today + timedelta(days=1)).isoformat(), "10:00")
    out = await dayplan.brief({}, now)
    assert "не відмічено: 09:00 Лист" in out and "Накладка: дві справи о 15:00" in out and "Завтра 1 справа, перша: 10:00 Монтаж" in out


def test_own_day_is_not_searched_on_the_internet():
    from skynet.runguard import needs_fresh

    assert not needs_fresh("Склади мені план на сьогодні: спитай, що важливо")
    assert not needs_fresh("які справи на сьогодні")
    assert needs_fresh("курс долара на сьогодні") and needs_fresh("яка погода, склади план на сьогодні")


def test_sitting_down_is_a_mode_and_a_timer(window):
    assert protocols.quick("я сідаю вчитися на годину") == [("app_mode", {"action": "on", "name": "Навчання"}), ("app_control", {"action": "timer", "value": "60"})]
    assert protocols.quick("що в мене завтра?") == [("day_plan", {"action": "list", "day": "завтра"})]
    appctl.CONTEXT["modes"] = MODES[:1]
    assert protocols._sit_down("я сідаю вчитися") is None  # no such mode in this window


def test_programs_are_closed_only_when_asked():
    from skynet.runguard import may_close

    assert not may_close("close_app", "я сідаю вчитися на годину")
    assert may_close("close_app", "закрий діскорд") and may_close("kill_process", "хром завис") and may_close("open_app", "я сідаю вчитися")


def test_plan_item_is_found_in_any_case(plan):
    day = (date.today() + timedelta(days=1)).isoformat()
    for title in ("Стоматолог", "Зйомка в студії", "Залік"):
        plan.add(title, day, "10:30")
    assert dayplan.find("стоматолога")["title"] == "Стоматолог"
    assert dayplan.find("зйомку")["title"] == "Зйомка в студії"
    with pytest.raises(base.ToolError, match="Є: .*Залік"):
        dayplan.find("лікар")


# ---- the agent's own chat and talk ----

async def test_talk_and_chats_go_to_the_window(window, monkeypatch):
    sent = []

    async def ask(kind, args, wait=8.0):
        sent.append((kind, args))
        return "ok"
    monkeypatch.setattr(appctl, "ask_window", ask)
    await appctl.app_control("talk_end")
    await appctl.app_control("chat_new")
    await appctl.app_control("chat_rename", value=" Подорож ")
    with pytest.raises(base.ToolError):
        await appctl.app_control("chat_open")
    assert sent == [("app.talk", {"on": False}), ("chat.new", {"name": ""}), ("chat.rename", {"name": "Подорож"})]


def test_model_knows_it_is_a_talk(window):
    assert "talk_end" not in appctl.window_note()
    window.CONTEXT["talk"] = True
    assert "talk_end" in appctl.window_note()


def test_goodbye_ends_the_talk():
    """The real function of the window, run by Node."""
    import json
    import re
    import shutil
    import subprocess
    from pathlib import Path

    if not shutil.which("node"):
        pytest.skip("no node")
    src = (Path(__file__).parent.parent / "desktop/ui/v2/tabs/chat.js").read_text("utf-8")
    fn = re.search(r"export function farewell\(text\) \{.*?\n\}", src, re.S)[0].removeprefix("export ")
    want = {"Пока.": "bye", "пока": "bye", "Поки!": "bye", "Ну все, дякую, пока": "bye", "Скайнет, бувай": "bye", "Па-па": "bye", "до зустрічі": "bye",
            "на добраніч, скайнет": "bye", "окей, до завтра": "bye", "заверши розмову": "end", "закінчуй розмову": "end", "вимкни голосовий чат": "end", "Стоп": "end",
            "закрий голосовий чат": "end", "все, досить": "end",
            "поки що ні": "", "пока не треба": "", "дякую": "", "добре": "", "закрий хром": "", "поки я їм, увімкни музику": "", "скажи Саші бувай": "", "вимкни музику": "", "": ""}
    js = f"{fn}\nconsole.log(JSON.stringify({json.dumps(list(want))}.map(farewell)))"
    out = subprocess.run(["node", "-e", js], capture_output=True, text=True, encoding="utf-8", timeout=20)
    assert dict(zip(want, json.loads(out.stdout))) == want
