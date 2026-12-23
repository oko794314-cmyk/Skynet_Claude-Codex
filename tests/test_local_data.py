"""Tasks, facts and scenarios of the core on their way to and from the account."""

from __future__ import annotations

from types import SimpleNamespace

import pytest

from skynet_core.accounts.local_data import LocalData
from skynet_core.dayplan import DayPlan
from skynet_core.memory import Store
from skynet_core.reminders import Reminders
from skynet_core.scenarios.protocols import seed_protocols
from skynet_core.scenarios.runner import JsonList
from skynet_core.scenarios.service import ScenarioService
from skynet_core.scenarios.types import AppError

DAY = "2099-05-04"


def computer(path):
    mem = Store(path / "m.db")
    svc = ScenarioService(JsonList(None), JsonList(None), lambda: {"open_app", "volume"})
    return LocalData(lambda: SimpleNamespace(memory=mem), svc), mem, svc


@pytest.fixture
def pc(tmp_path):
    return computer(tmp_path)


def flow(name="Вечір", app="Steam", **extra):
    return {"name": name, "nodes": [{"id": "a", "type": "start"}, {"id": "b", "type": "tool:open_app", "params": {"name": app}}],
            "edges": [{"id": "e", "from": "a", "to": "b"}], "triggers": {"phrases": ["вечір"]}, **extra}


def test_task_travels_whole(pc, tmp_path):
    data, mem, _ = pc
    plan = DayPlan(mem)
    one, _ = plan.add("Есе", DAY, "19:00")
    rep, _ = plan.add("Зарядка", "2026-01-05", "08:00", "daily")
    plan.done(rep["id"], True, "2026-01-06")
    plan.done(plan.add("Купити чай", DAY)[0]["id"])
    Reminders(mem).add("перевір пошту", "+1d", run_task=True)  # work for the agent: two computers must not both do it
    tasks = data.all()["task"]
    assert [t["title"] for t in tasks.values()] == ["Зарядка", "Есе", "Купити чай"]
    (tmp_path / "2").mkdir()
    other = computer(tmp_path / "2")[0]
    ids = [other.put("task", "", t) for t in tasks.values()]
    assert list(other.all()["task"].values()) == list(tasks.values())
    moved = {**tasks[f"{one['id']}@{one['created']}"], "time": "", "title": "Есе 2"}  # with a time it lives in another table
    new = other.put("task", ids[1], moved)
    assert new != ids[1] and moved in other.all()["task"].values() and len(other.all()["task"]) == 3
    other.put("task", new, None)
    assert len(other.all()["task"]) == 2


def test_repeating_task_loses_a_tick(pc):
    data, _, _ = pc
    base = {"title": "Зарядка", "day": "2026-01-05", "time": "08:00", "repeat": "daily", "done": False, "days": ["2026-01-06", "2026-01-07"]}
    lid = data.put("task", "", base)
    assert data.put("task", lid, {**base, "days": ["2026-01-07"]}) == lid
    assert data.all()["task"][lid]["days"] == ["2026-01-07"]


def test_same_fact_is_one_fact(pc):
    data, _, _ = pc
    a = data.put("fact", "", {"text": "Чай без цукру"})
    assert data.put("fact", "", {"text": "чай без цукру"}) == a
    assert data.put("fact", a, {"text": "Чай з медом"}) == a and data.all()["fact"][a]["text"] == "Чай з медом"
    data.put("fact", a, None)
    assert data.all()["fact"] == {}


def test_scenario_from_another_device_waits_for_the_person(pc):
    data, _, svc = pc
    sid = data.put("scenario", "", flow())
    s = svc.require(sid)
    assert s["enabled"] is False and s["author"] == "account" and svc.match_chat("вечір") is None
    svc.set_enabled(sid, True)
    assert svc.require(sid)["author"] == "user" and svc.match_chat("вечір")
    moved = flow(name="Вечір вдома")
    moved["nodes"][1]["x"] = 300
    data.put("scenario", sid, moved)  # only its looks changed
    assert svc.require(sid)["enabled"] is True and svc.require(sid)["name"] == "Вечір вдома"
    data.put("scenario", sid, flow(name="Вечір вдома", app="cmd"))  # does something else now
    assert svc.require(sid)["enabled"] is False and svc.require(sid)["author"] == "account"


def test_scenario_names_and_examples(pc):
    data, _, svc = pc
    svc.save(flow())
    sid = data.put("scenario", "", {**flow(app="Discord"), "key": "abcd1234"})
    assert svc.require(sid)["name"] == "Вечір · 1234"
    seed_protocols(svc)
    assert all("ротокол" not in str(s) for s in data.all()["scenario"].values())  # ready examples stay where they are
    ready = next(s for s in svc.list() if s["name"] == "Робота")
    assert data.put("scenario", "", flow(name="Робота")) == ready["id"]


def test_bad_things_are_refused(pc):
    data, _, svc = pc
    with pytest.raises(AppError):
        data.put("scenario", "", flow() | {"nodes": [{"id": "a", "type": "tool:format_disk"}]})
    sid = data.put("scenario", "", flow() | {"edges": [{"id": "\"><img>", "from": "a", "to": "b"}]})
    assert svc.require(sid)["edges"] == []
    for bad in ({"title": "x", "day": "завтра"}, {"title": "", "day": DAY}, {"title": "x", "day": DAY, "time": "<b>"}, {"title": "x", "day": DAY, "repeat": "daily"}):
        with pytest.raises(ValueError):
            data.put("task", "", bad)


def test_memory_switched_off_is_not_empty():
    data = LocalData(lambda: SimpleNamespace(memory=None), ScenarioService(JsonList(None), JsonList(None)))
    assert data.all() == {"task": None, "fact": None, "scenario": {}}
