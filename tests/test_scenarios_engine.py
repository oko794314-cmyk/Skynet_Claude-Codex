"""Scenario engine tests, ported from the Skynet5 backend together with the engine."""


from __future__ import annotations

import asyncio
import time
from datetime import datetime
from pathlib import Path
from typing import Any

import pytest

from skynet_core.scenarios.types import AppError
from skynet_core.scenarios.engine import Env, ScenarioEngine
from skynet_core.scenarios.nodes import NODES, NodeError, safe_eval
from skynet_core.scenarios.service import ScenarioService, clean_rule, clean_scenario, next_fires, phrase_match, rule_fires
from skynet_core.scenarios.types import ToolResult



def node(id_: str, type_: str, **params: Any) -> dict[str, Any]:
    return {"id": id_, "type": type_, "x": 0, "y": 0, "params": params}


def edge(a: str, b: str, port: str = "out") -> dict[str, Any]:
    return {"id": f"{a}-{port}-{b}", "from": a, "port": port, "to": b}


class Fake:
    """Підроблене оточення: інструменти пишуть у журнал, сон миттєвий."""

    def __init__(self, fail: set[str] | None = None) -> None:
        self.calls: list[tuple[str, dict[str, Any]]] = []
        self.notes: list[tuple[str, str, str]] = []
        self.slept: list[float] = []
        self.fail = fail or set()
        self.cancel = False
        self.answer = True

    def env(self, **extra: Any) -> Env:
        async def call_tool(name: str, args: dict[str, Any], nid: str) -> ToolResult:
            self.calls.append((name, args))
            if name in self.fail:
                return ToolResult(False, "не вийшло")
            return ToolResult(True, f"ok:{args.get('text', name)}")

        async def sleep(s: float) -> None:
            self.slept.append(s)

        async def confirm(q: str) -> bool:
            return self.answer

        return Env(call_tool=call_tool, notify=lambda k, t, x: self.notes.append((k, t, x)), sleep=sleep, cancelled=lambda: self.cancel, confirm=confirm,
                   now=lambda: datetime(2026, 11, 12, 9, 30), **extra)


def run(scn: dict[str, Any], fake: Fake | None = None, **inputs: Any):  # type: ignore[no-untyped-def]
    fake = fake or Fake()
    res = asyncio.run(ScenarioEngine(fake.env()).run(scn, inputs))
    return res, fake


def test_catalog_is_big_and_ids_unique() -> None:
    types = [n["type"] for n in NODES]
    assert len(types) >= 55 and len(types) == len(set(types))


def test_linear_tools_and_templating() -> None:
    scn = {"nodes": [node("n1", "start"), {**node("n2", "tool:say", text="привіт, {{input.rest}}"), "name": "greet"}, node("n3", "result", text="[{{greet.out}}] {{last}}")],
           "edges": [edge("n1", "n2"), edge("n2", "n3")]}
    res, fake = run(scn, rest="Світ")
    assert res.ok and res.text == "[ok:привіт, Світ] ok:привіт, Світ" and fake.calls == [("say", {"text": "привіт, Світ"})]


def test_if_branches_and_numbers() -> None:
    def build(value: str) -> dict[str, Any]:
        return {"nodes": [node("a", "start"), node("s", "set_var", name="x", value=value), node("i", "if", left="{{x}}", op=">", right="10"),
                          node("t", "result", text="велике"), node("f", "result", text="мале")],
                "edges": [edge("a", "s"), edge("s", "i"), edge("i", "t", "true"), edge("i", "f", "false")]}

    assert run(build("42"))[0].text == "велике"
    assert run(build("3"))[0].text == "мале"


def test_loop_counter_and_break() -> None:
    scn = {"nodes": [node("a", "start"), node("l", "loop", count=10), node("c", "counter", name="n"), node("if", "if", left="{{n}}", op=">=", right="3"),
                     node("b", "break"), node("r", "result", text="n={{n}}")],
           "edges": [edge("a", "l"), edge("l", "c", "body"), edge("c", "if"), edge("if", "b", "true"), edge("l", "r", "done")]}
    res, _ = run(scn)
    assert res.ok and res.text == "n=3"


def test_foreach_collects_items() -> None:
    scn = {"nodes": [node("a", "start"), node("f", "foreach", items="x\ny\nz"), node("t", "tool:say", text="{{index}}={{item}}"), node("r", "result", text="готово")],
           "edges": [edge("a", "f"), edge("f", "t", "body"), edge("f", "r", "done")]}
    res, fake = run(scn)
    assert [c[1]["text"] for c in fake.calls] == ["0=x", "1=y", "2=z"] and res.text == "готово"


def test_while_is_bounded() -> None:
    scn = {"nodes": [node("a", "start"), node("w", "while", left="1", op="==", right="1"), node("c", "counter", name="k")], "edges": [edge("a", "w"), edge("w", "c", "body")]}
    res, _ = run(scn)
    assert res.ok and res.nodes["c"]["runs"] == 1000  # безкінечний цикл обмежено 1000 колами
    nested = {"nodes": [node("a", "start"), node("l1", "loop", count=1000), node("l2", "loop", count=1000), node("c", "counter", name="k")],
              "edges": [edge("a", "l1"), edge("l1", "l2", "body"), edge("l2", "c", "body")]}
    res2, _ = run(nested)
    assert not res2.ok and "Забагато кроків" in res2.error  # вкладені цикли впираються в загальний ліміт кроків


def test_error_stops_unless_try_or_continue() -> None:
    chain = [node("a", "start"), node("t", "tool:bad"), node("r", "result", text="далі")]
    res, _ = run({"nodes": chain, "edges": [edge("a", "t"), edge("t", "r")]}, Fake({"bad"}))
    assert not res.ok and "не вийшло" in res.error and res.nodes["t"]["status"] == "error"
    cont = [node("a", "start"), {**node("t", "tool:bad", onError="continue")}, node("r", "result", text="далі")]
    assert run({"nodes": cont, "edges": [edge("a", "t"), edge("t", "r")]}, Fake({"bad"}))[0].text == "далі"
    tr = [node("a", "start"), node("y", "try"), node("t", "tool:bad"), node("c", "result", text="впало: {{error}}"), node("d", "template", text="після")]
    res, _ = run({"nodes": tr, "edges": [edge("a", "y"), edge("y", "t", "try"), edge("y", "c", "catch"), edge("y", "d", "done")]}, Fake({"bad"}))
    assert res.ok and res.text.startswith("впало: ") and "не вийшло" in res.text and "d" in res.nodes


def test_parallel_runs_all_branches_then_done() -> None:
    scn = {"nodes": [node("a", "start"), node("p", "parallel", branches=2), node("x", "tool:say", text="1"), node("y", "tool:say", text="2"), node("r", "result", text="разом")],
           "edges": [edge("a", "p"), edge("p", "x", "b1"), edge("p", "y", "b2"), edge("p", "r", "done")]}
    res, fake = run(scn)
    assert res.ok and sorted(c[1]["text"] for c in fake.calls) == ["1", "2"] and res.text == "разом"


def test_wait_and_confirm_and_stop() -> None:
    scn = {"nodes": [node("a", "start"), node("w", "wait", seconds=7), node("q", "confirm", question="Йти?"), node("y", "result", text="так"), node("n", "stop", ok=False, message="відмова")],
           "edges": [edge("a", "w"), edge("w", "q"), edge("q", "y", "yes"), edge("q", "n", "no")]}
    res, fake = run(scn)
    assert res.text == "так" and fake.slept == [7.0]
    fake2 = Fake()
    fake2.answer = False
    res2, _ = run(scn, fake2)
    assert not res2.ok and res2.error == "відмова"


def test_cancel_and_step_limit() -> None:
    fake = Fake()
    fake.cancel = True
    res, _ = run({"nodes": [node("a", "start"), node("t", "tool:say")], "edges": [edge("a", "t")]}, fake)
    assert res.cancelled and not res.ok


def test_sub_scenario() -> None:
    sub = {"name": "sub", "nodes": [node("a", "start"), node("r", "result", text="із підсценарію: {{input.text}}")], "edges": [edge("a", "r")]}
    scn = {"nodes": [node("a", "start"), node("s", "run_scenario", name="sub", input="X"), node("r", "result", text="{{last}}!")], "edges": [edge("a", "s"), edge("s", "r")]}
    fake = Fake()
    res = asyncio.run(ScenarioEngine(fake.env(load=lambda n: sub if n == "sub" else None)).run(scn, {}))
    assert res.text == "із підсценарію: X!"


def test_data_nodes() -> None:
    nodes = [node("a", "start"), node("m", "math", expr="2 + 3 * 4"), node("t", "template", text="{{m}} / {{m | upper}}"),
             node("l", "list_create", lines="b\na\nb"), node("u", "list_unique", items="{{l}}"), node("s", "list_sort", items="{{u}}"),
             node("j", "json_get", source='{"a":{"b":[1,{"c":"ok"}]}}', path="a.b[1].c"), node("r", "result", text="{{t}}|{{s}}|{{j}}")]
    res, _ = run({"nodes": nodes, "edges": [edge("a", "m"), edge("m", "t"), edge("t", "l"), edge("l", "u"), edge("u", "s"), edge("s", "j"), edge("j", "r")]})
    assert res.ok and res.text == "14 / 14|[\"a\", \"b\"]|ok"
    assert safe_eval("max(2, 7) % 4 + round(1.6)") == 5
    with pytest.raises(NodeError):
        safe_eval("__import__('os').system('x')")


def test_notify_goes_to_env() -> None:
    res, fake = run({"nodes": [node("a", "start"), node("n", "notify", title="Т", text="Є {{input.trigger}}", kind="done")], "edges": [edge("a", "n")]}, trigger="schedule")
    assert fake.notes == [("done", "Т", "Є schedule")] and res.ok


# ---------------------------------------------------------------- фрази


def test_task_for_the_agent_only_from_the_persons_own_scenario() -> None:
    from skynet.tools import appctl

    scn = {"nodes": [node("a", "start"), node("n", "act:ask", value="знайди кіно")], "edges": [edge("a", "n")]}
    appctl.ACTIVITY.clear()
    res, _ = run({**scn, "author": "agent"})
    assert not res.ok and not appctl.ACTIVITY
    res, _ = run({**scn, "author": "user"})
    assert res.ok and "знайди кіно" in str(list(appctl.ACTIVITY))


def test_late_hour_and_weekday_blocks() -> None:
    def goes(**params: Any) -> bool:
        _, fake = run({"nodes": [node("a", "start"), node("i", "if", **params), node("y", "tool:yes"), node("n", "tool:no")],
                       "edges": [edge("a", "i"), edge("i", "y", "true"), edge("i", "n", "false")]})
        return fake.calls[0][0] == "yes"

    # now is Thursday, 9:30
    assert goes(left="{{now.time}}", op=">=", right="09:00") and not goes(left="{{now.time}}", op=">=", right="22:00")
    assert goes(left="{{now.time}}", op="<", right="22:00")
    assert goes(left="{{now.weekday}}", op="regex", right="середа|четвер") and not goes(left="{{now.weekday}}", op="regex", right="субота|неділя")


def test_phrase_matching_is_forgiving() -> None:
    assert phrase_match("Запусти ранкову рутину!", "запусти ранкову рутину")[0]
    assert phrase_match("запусти ранкову рутину будь ласка", "запусти ранкову рутину") == (True, "будь ласка")
    assert phrase_match("запусти ранкову рутіну", "запусти ранкову рутину")[0]
    assert not phrase_match("відкрий хром", "запусти ранкову рутину")[0]
    assert not phrase_match("що таке запусти ранкову рутину", "запусти ранкову рутину")[0]


class Mem:
    def __init__(self) -> None:
        self.items: list[dict[str, Any]] = []

    def load(self) -> list[dict[str, Any]]:
        return [dict(i) for i in self.items]

    def save(self, items: list[dict[str, Any]]) -> None:
        self.items = [dict(i) for i in items]


def service(store: Mem | None = None, now: datetime | None = None) -> ScenarioService:
    return ScenarioService(store or Mem(), Mem(), now=lambda: now or datetime(2026, 11, 12, 9, 30))


def simple(name: str = "Ранок", **trig: Any) -> dict[str, Any]:
    return {"name": name, "nodes": [node("n1", "start")], "edges": [], "triggers": trig}


def test_chat_match_prefers_longer_phrase_and_skips_disabled() -> None:
    svc = service()
    svc.save(simple("A", phrases=["запусти"]))
    svc.save(simple("B", phrases=["запусти звіт"]))
    off = svc.save(simple("C", phrases=["запусти звіт тижня"]))
    svc.set_enabled(off["id"], False)
    hit = svc.match_chat("запусти звіт тижня")
    assert hit is not None and hit[0]["name"] == "B" and hit[1]["rest"] == "тижня"


# ---------------------------------------------------------------- розклад


def at(h: int, m: int, day: int = 12) -> datetime:  # 12.11.2026 — четвер
    return datetime(2026, 11, day, h, m)


def test_weekday_specific_times() -> None:
    rule = clean_rule({"kind": "slots", "slots": [{"weekdays": [0, 4], "time": "08:00"}, {"weekdays": [1, 2, 3], "time": "10:30"}]})
    assert rule_fires(rule, at(10, 30))  # четвер
    assert not rule_fires(rule, at(8, 0))  # четвер о 8:00 — ні
    assert rule_fires(rule, at(8, 0, day=13))  # п'ятниця о 8:00
    assert not rule_fires(rule, at(10, 30, day=13))
    assert rule_fires(rule, at(8, 0, day=16))  # понеділок


def test_daily_range_interval_once() -> None:
    daily = clean_rule({"kind": "daily", "time": "8:05", "from": "2026-11-10", "to": "2026-11-12"})
    assert rule_fires(daily, at(8, 5)) and not rule_fires(daily, at(8, 5, day=13)) and not rule_fires(daily, at(8, 5, day=9))
    interval = clean_rule({"kind": "interval", "every": 30, "start": "09:00", "end": "11:00", "weekdays": [3]})
    assert [h for h in range(24) for m in (0, 30) if rule_fires(interval, at(h, m))] == [9, 9, 10, 10, 11]
    once = clean_rule({"kind": "once", "at": "2026-11-12T08:30"})
    assert rule_fires(once, at(8, 30)) and not rule_fires(once, at(8, 31))


def test_next_fires_preview() -> None:
    rules = [clean_rule({"kind": "daily", "time": "07:00", "weekdays": [0, 4]})]
    got = next_fires(rules, datetime(2026, 11, 12, 9, 0), 3)
    assert got == ["2026-11-13 07:00", "2026-11-16 07:00", "2026-11-20 07:00"]


def test_due_fires_once_and_survives_restart() -> None:
    store = Mem()
    svc = service(store)
    svc.save(simple("Ранок", schedule=[{"kind": "daily", "time": "09:30"}]))
    assert len(svc.due(at(9, 30))) == 1
    assert svc.due(at(9, 30)) == []  # ця ж хвилина — вдруге ні
    restarted = service(store)
    assert restarted.due(at(9, 30)) == []  # і після перезапуску
    assert len(restarted.due(at(9, 30, day=13))) == 1 and restarted.due(at(9, 30)) == []  # наступного дня спрацьовує знову


def test_validation() -> None:
    with pytest.raises(AppError):
        clean_scenario({"name": "x", "nodes": [node("a", "no_such_type")]})
    with pytest.raises(AppError):
        clean_scenario({"name": "", "nodes": []})
    with pytest.raises(AppError):
        clean_rule({"kind": "daily", "time": "25:00"})
    ok = clean_scenario({"name": "x", "nodes": [node("a", "start")], "edges": [edge("a", "ghost")]})
    assert ok["edges"] == []  # ребро до неіснуючого вузла відкинуто
    assert clean_scenario({"name": "t", "nodes": [node("a", "tool:file_write")]}, lambda: {"file_write"})["nodes"][0]["type"] == "tool:file_write"
    with pytest.raises(AppError):
        clean_scenario({"name": "t", "nodes": [node("a", "tool:ghost")]}, lambda: {"file_write"})


# ---------------------------------------------------------------- HTTP
