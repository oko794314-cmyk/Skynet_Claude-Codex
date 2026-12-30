"""Runs scenarios in this core and serves the window's editor ("Команди").

A run is the same kind of Run as a chat answer (desktop_api.Run): its events (node statuses, approval cards, the
final text) stream to the window through /runs/{id}/events. Tool steps go through the agent's ToolBox, so the same
rules hold: a scenario the person built runs ordinary actions without asking again, while money, sending,
terminal commands and deletions still ask on a card; a scheduled run cannot ask, so such steps stop it.
"""

from __future__ import annotations

import asyncio
import re
import sys
import itertools
import json
from datetime import datetime
from pathlib import Path
from typing import Any, Callable

import httpx
from fastapi import APIRouter, HTTPException
from fastapi.responses import Response
from pydantic import BaseModel, Field

from ..control import CONTROL
from ..tools.base import PREAPPROVED, UNATTENDED, tool_category
from .engine import Env, RunResult, ScenarioEngine
from .nodes import CATEGORIES, NODES
from .protocols import untouched
from .service import ScenarioService, clean_rule, clean_scenario, next_fires
from .types import AppError, ToolResult

HIDDEN_TOOLS = {"delegate"}
MAX_RUN_S = 3600.0
RISK_TO_UI = {"read": "read_only", "write": "low", "exec": "high", "sensitive": "critical"}
BAD = ("ПОМИЛКА", "ВІДМОВА", "ЗУПИНЕНО", "ПАУЗА")


class JsonList:
    """A list of dicts kept in one JSON file (scenarios, run history)."""

    def __init__(self, path: Path | None) -> None:
        self.path = path

    def load(self) -> list[dict[str, Any]]:
        if self.path is None or not self.path.is_file():
            return []
        try:
            data = json.loads(self.path.read_text(encoding="utf-8"))
            return data if isinstance(data, list) else []
        except (OSError, ValueError):
            return []

    def save(self, items: list[dict[str, Any]]) -> None:
        if self.path is None:
            return
        self.path.parent.mkdir(parents=True, exist_ok=True)
        tmp = self.path.with_suffix(".tmp")
        tmp.write_text(json.dumps(items, ensure_ascii=False, indent=1), encoding="utf-8")
        tmp.replace(self.path)


async def http_call(method: str, url: str, headers: dict[str, str], body: str, timeout: float) -> tuple[int, str]:
    async with httpx.AsyncClient(timeout=timeout, follow_redirects=True) as c:
        r = await c.request(method.upper(), url, headers=headers, content=body.encode() if body else None)
        return r.status_code, r.text[:200_000]


class ScenarioRunner:
    def __init__(self, get_agent: Callable[[], Any], run_state: dict[str, Any], lock: asyncio.Lock, data_dir: Path | None) -> None:
        self.get_agent, self.state, self.lock = get_agent, run_state, lock
        base = data_dir / "scenarios" if data_dir else None
        self.service = ScenarioService(JsonList(base / "scenarios.json" if base else None),
                                       JsonList(base / "history.json" if base else None), self.tool_names)
        self._active: set[str] = set()
        self._ids = itertools.count(1)
        self._hotkeys: dict[str, tuple[str, Callable[[], None]]] = {}  # spec -> (scenario id, remove)
        self._hk_ids = itertools.count(100)  # ids 1 and 2 are Stop and the agent zone
        self.loop: asyncio.AbstractEventLoop | None = None
        self.progress: dict[str, dict[str, Any]] = {}  # running scenario id -> its step: {name, type, at, total}
        self._runs: dict[str, Any] = {}
        self.silent: Callable[[str], bool] = lambda sid: False  # the person does not want its steps in the island
        self.service.on_change = self.sync_hotkeys
        self._core: Any = None

    def core(self) -> Any:
        """The chat agent's own tools (corebox.py), only inside the app on the person's PC; None in tests and elsewhere."""
        from skynet import winenv

        if not winenv.in_window():
            return None
        if self._core is None:
            from .corebox import CoreBox

            self._core = CoreBox()
        return self._core

    def tools(self) -> dict[str, Any]:
        """Every tool a node can be, by name."""
        mine, core = dict(self.box().tools), self.core()
        if core is not None:
            mine.update({n: t for n, t in core.tools.items() if n not in mine or n in core.first})
        return mine

    # ---- global hotkeys of scenarios (Windows) ----

    def sync_hotkeys(self) -> dict[str, str]:
        """Registers the hotkeys of enabled scenarios and removes the rest. Returns spec -> "ok" | "busy"."""
        from ..control import register_hotkey

        want = {hk: s["id"] for s in self.service.list() if s.get("enabled", True)
                for hk in s.get("triggers", {}).get("hotkeys", [])}
        for spec in [k for k, (sid, _) in self._hotkeys.items() if want.get(k) != sid]:
            self._hotkeys.pop(spec)[1]()
        status: dict[str, str] = {}
        for spec, sid in want.items():
            if spec in self._hotkeys:
                status[spec] = "ok"
                continue
            remove = register_hotkey(spec, lambda sid=sid: self._fire_hotkey(sid), next(self._hk_ids))
            if remove is not None:
                self._hotkeys[spec] = (sid, remove)
            status[spec] = "ok" if remove is not None else "busy"
        self.hotkey_status = status
        return status

    def _fire_hotkey(self, sid: str) -> None:
        """Called on the hotkey's own thread: starts the scenario on the server's loop."""
        if self.loop is None or sid in self._active:
            return
        sc = self.service.get(sid)
        if sc is None or not sc.get("enabled", True):
            return
        asyncio.run_coroutine_threadsafe(self.start(dict(sc), {"trigger": "hotkey"}, "hotkey"), self.loop)

    # ---- catalogue for the editor ----

    def box(self) -> Any:
        a = self.get_agent()
        return getattr(a, "all_tools", None) or a.tools

    def tool_names(self) -> set[str]:
        return set(self.tools())

    def catalog(self) -> dict[str, Any]:
        tools = [{"type": f"tool:{t.name}", "label": t.name, "category": "tool:" + (tool_category(t) or t.source or "general"),
                  "icon": "tool", "desc": t.description[:260], "risk": RISK_TO_UI.get(t.risk, "high"),
                  "always_confirm": t.risk == "sensitive" or t.sensitive_if is not None, "schema": t.parameters, "ports": ["out"]}
                 for t in self.tools().values() if t.name not in HIDDEN_TOOLS]
        return {"categories": CATEGORIES, "nodes": NODES, "tools": tools, "tool_categories": sorted({t["category"] for t in tools})}

    # ---- running ----

    def _env(self, scenario: dict[str, Any], run: Any, interactive: bool) -> Env:
        author = str(scenario.get("author", "user"))
        user_made = author == "user" or author.startswith("plugin:")  # the person installed the plugin
        box, core, tools = self.box(), self.core(), self.tools()

        async def call_tool(name: str, args: dict[str, Any], nid: str) -> ToolResult:
            if name not in tools:
                return ToolResult(False, f"Інструмента «{name}» немає")
            if core is not None and tools[name] is core.tools.get(name):
                return await core.call(name, args, user_made=user_made, ask=confirm if interactive else None)
            pre = PREAPPROVED.set(user_made)
            unattended = UNATTENDED.set(not interactive)
            try:
                text = await box.call(name, args)
            finally:
                PREAPPROVED.reset(pre)
                UNATTENDED.reset(unattended)
            return ToolResult(not text.startswith(BAD), text)

        async def confirm(question: str) -> bool:
            from ..desktop_api import ask_in_window

            return await ask_in_window(run, question)

        steps = {n["id"]: n for n in scenario.get("nodes", []) if n["type"] not in ("start", "hotkey", "comment")}
        seen: set[str] = set()

        async def event(kind: str, payload: dict[str, Any]) -> None:
            n = steps.get(str(payload.get("node"))) if kind == "scenario.node" else None
            if n is not None and payload.get("status") == "running":  # «step 2 of 5», for the island and the quick menu
                seen.add(n["id"])
                now = {"name": str(n.get("name") or ""), "type": str(n["type"]), "at": len(seen), "total": len(steps)}
                self.progress[str(scenario.get("id") or run.id)] = now
                payload = {**payload, **now}
            run.emit(kind, payload)

        async def sleep(sec: float) -> None:
            end = asyncio.get_running_loop().time() + sec
            while (left := end - asyncio.get_running_loop().time()) > 0:
                if run.status != "running":
                    return
                await asyncio.sleep(min(left, 0.5))

        def notify(_kind: str, title: str, text: str) -> None:
            from skynet.tools import appctl

            appctl.tell("act", {"kind": "notify", "value": text or title})

        def schema(name: str) -> dict[str, Any] | None:
            t = tools.get(name)
            return t.parameters if t is not None else None

        return Env(call_tool=call_tool, notify=notify, http=http_call if user_made else None, sleep=sleep, load=self.service.get,
                   event=event, cancelled=lambda: run.status != "running", confirm=confirm if interactive else None,
                   tool_schema=schema)

    def _summary(self, scenario: dict[str, Any], res: RunResult) -> str:
        if res.cancelled:
            return f"Сценарій «{scenario['name']}» скасовано."
        if not res.ok:
            return f"Сценарій «{scenario['name']}» зупинився: {res.error}"
        failed = [f"{n.get('name') or n['type']} ({r['error'][:120]})" for n in scenario.get("nodes", [])
                  if (r := res.nodes.get(n["id"])) and r.get("status") == "error"]
        text = res.text or f"Сценарій «{scenario['name']}» виконано ({res.steps} кроків, {res.ms} мс)."
        return text + ("\nНе вдалося: " + "; ".join(failed) if failed else "")

    def _record(self, scenario: dict[str, Any], run_id: str, trigger: str, res: RunResult, text: str) -> None:
        sid = scenario.get("id")
        if not sid or self.service.get(str(sid)) is None:
            return  # a draft from the editor, not saved yet
        self.service.record(str(sid), {"run": run_id, "at": datetime.now().isoformat(timespec="seconds"), "trigger": trigger,
                                       "ok": res.ok, "error": res.error, "ms": res.ms, "steps": res.steps, "text": text[:500],
                                       "log": res.log[-30:], "nodes": dict(list(res.nodes.items())[:300])})

    async def start(self, scenario: dict[str, Any], inputs: dict[str, Any] | None = None, trigger: str = "manual",
                    interactive: bool = True) -> Any:
        from ..desktop_api import Run

        inputs = {"text": "", "rest": "", "trigger": trigger, **(inputs or {})}
        run = Run(id=f"sc{next(self._ids)}", model=f"сценарій: {scenario['name']}", title=f"Сценарій «{scenario['name']}»",
                  quiet=self.silent(str(scenario.get("id") or "")))
        self.state["runs"][run.id] = run
        sid = str(scenario.get("id") or run.id)
        core = self.core()
        if core is not None:  # «Стоп» also stops a step that is already typing or clicking
            def stop() -> None:
                core.base.STOP.set()
                if run.task is not None:
                    run.task.cancel()

            run.on_cancel = stop

        async def go() -> None:
            self._active.add(sid)
            self._runs[sid] = run
            self.progress[sid] = {"name": "", "type": "", "at": 0, "total": 0}
            text = ""
            try:
                async with self.lock:  # one thing drives the PC at a time, the agent or a scenario
                    self.state["run"] = run if interactive else None
                    if interactive:
                        CONTROL.begin_task()  # the person started it: an old Stop must not refuse every step
                    if core is not None:
                        core.base.STOP.clear()
                    try:
                        res = await asyncio.wait_for(ScenarioEngine(self._env(scenario, run, interactive)).run(scenario, inputs), MAX_RUN_S)
                    finally:
                        self.state["run"] = None
                        if interactive:
                            CONTROL.end_task()
                text = self._summary(scenario, res)
                self._record(scenario, run.id, trigger, res, text)
                run.emit("message.delta", {"text": text})
                run.emit("message.completed", {"text": text, "finish_reason": "stop"})
                run.status = "completed" if res.ok else "failed"
                if not res.ok and not res.cancelled:
                    run.emit("error", {"message": text})
            except asyncio.CancelledError:
                run.status = "cancelled"
            except Exception as e:  # noqa: BLE001
                run.status = "failed"
                run.emit("error", {"message": f"{type(e).__name__}: {str(e)[:300]}"})
            finally:
                self._active.discard(sid)
                self._runs.pop(sid, None)
                self.progress.pop(sid, None)
                for fut in run.approvals.values():
                    if not fut.done():
                        fut.set_result(False)
                run.emit("run.status", {"status": run.status})

        run.task = asyncio.create_task(go())
        return run

    def is_running(self, sid: str) -> bool:
        return sid in self._active

    def stop(self, sid: str) -> bool:
        """The same as «Стоп» in the window, from any thread. Another task that drives the PC meanwhile goes on."""
        run, loop = self._runs.get(sid), self.loop
        if run is None or loop is None:
            return False

        def now() -> None:
            if self.state.get("run") is run:
                CONTROL.stop()
                if run.on_cancel:
                    run.on_cancel()
            if run.task is not None:
                run.task.cancel()

        loop.call_soon_threadsafe(now)
        return True

    def chat_hook(self, text: str) -> Any:
        """A chat message that matches a scenario's phrase starts that scenario instead of the model. «збери ігровий
        режим: Discord, гучність 40, Steam» builds the scenario first (also without the model) and runs it."""
        if self.core() is not None:
            made = self.make_mode(text)
            if made is not None:
                return self.start(made, {"text": text, "trigger": "chat"}, "chat")
        hit = self.service.match_chat(text)
        if hit is None:  # «запусти мені ігровий режим»: the same phrase after a verb
            short = re.sub(r"^\s*(скайнет|skynet)[\s,!.:]*", "", text, flags=re.I)
            short = re.sub(r"^\s*(запусти|увімкни|включи|вмикай|активуй|постав)\s+(мені\s+|нам\s+|мій\s+)?", "", short, flags=re.I)
            short = re.sub(r"[\s,]*(будь ласка|пліз|плз)?[\s.!?]*$", "", short, flags=re.I)
            if short != text and re.search(r"режим|протокол|сценарі", short, re.I):
                hit = self.service.match_chat(short)
        if hit is None:
            return None
        scenario, inputs = hit
        from skynet.tools import appctl

        if untouched(scenario) and appctl.mode_command(text):
            return None  # «режим гри» is the window's own mode; the shipped example does not stand in its way
        return self.start(dict(scenario), inputs, "chat")

    # ---- modes said in words ----

    def save_steps(self, name: str, steps: list[tuple[str, dict[str, Any]]], phrases: list[str], say: str,
                   exact: bool = False) -> tuple[dict[str, Any], bool]:
        """(saved scenario, was there one with this name). The phrase now belongs to this scenario only."""
        from .corebox import to_nodes

        want = [p.strip().lower() for p in phrases if p.strip()]
        same = next((s for s in self.service.list() if s["name"].strip().lower() == name.strip().lower()), None)
        for s in self.service.list():
            old = s.get("triggers", {}).get("phrases", [])
            left = [p for p in old if p.strip().lower() not in want]
            if (same is None or s["id"] != same["id"]) and left != old:
                self.service.save({**s, "triggers": {**s["triggers"], "phrases": left}}, s["id"], str(s.get("author", "user")))
        raw = {"name": name, "description": "Зібрано зі слів у чаті, працює без ШІ", "triggers": {"phrases": want, "schedule": [], "exact": exact},
               **to_nodes(steps, say)}
        if same is not None:
            raw["triggers"] = {**same.get("triggers", {}), "phrases": list(dict.fromkeys([*want, *same["triggers"].get("phrases", [])]))}
        saved = self.service.save(raw, same["id"] if same else None, "user")
        from skynet.tools import appctl

        appctl.tell("scenarios.changed", {"text": f"{'Оновив' if same else 'Новий'} сценарій «{name}»"})
        return saved, same is not None

    def make_mode(self, text: str) -> dict[str, Any] | None:
        from skynet import modes

        m = modes.parse_mode(text)
        if m is None:
            return None
        did = ", ".join(modes.say(s) for s in m["steps"])
        phrase = m["name"].lower()
        try:
            saved, again = self.save_steps(m["name"], m["steps"], [phrase], f"{m['name']}: {did}.")
        except AppError:
            return None  # the model will sort it out
        note = f"{'Оновив' if again else 'Зібрав'} і запустив «{m['name']}»: {did}."
        if m["unknown"]:
            note += " Не знайшов на ПК або не зрозумів: " + ", ".join(m["unknown"]) + "."
        note += f" Далі кажи «{phrase}», працює без ШІ; змінити можна в «Командах»."
        run = json.loads(json.dumps(saved))
        run["nodes"][-1]["params"]["text"] = note  # this once; later runs answer shortly
        return run

    def share_with_agent(self) -> None:
        """What the agent saves with save_protocol appears in «Команди» as nodes, and it sees those made by hand."""
        if self.core() is None:
            return
        from skynet import protocols

        def sink(name: str, phrases: list[str], steps: list[dict[str, Any]], say: str) -> str:
            low = name.lower()
            said = phrases or [low if re.search("режим|протокол|сценарі", low) else f"протокол {low}"]
            try:
                _, again = self.save_steps(name, [(s["tool"], s.get("args") or {}) for s in steps], said, say or f"«{name}» виконано.")
            except AppError as e:
                raise protocols.ToolError(e.message) from None
            return f"сценарій «{name}» {'оновлено' if again else 'збережено'} у «Командах», {len(steps)} дій, запуск: «{said[0]}»"

        def listing() -> str:
            return "\n".join(f"{s['name']}: фрази {', '.join(s['triggers'].get('phrases', [])) or 'немає'}; "
                             + ", ".join(n.get("name") or n["type"].removeprefix("tool:") for n in s["nodes"][1:]) for s in self.service.list()) or "немає"

        protocols.SINK, protocols.LISTING = sink, listing

    async def tick(self) -> int:
        started = 0
        for sc, _key in self.service.due(datetime.now()):
            if str(sc["id"]) in self._active:
                continue
            await self.start(dict(sc), {"trigger": "schedule"}, "schedule", interactive=False)
            started += 1
        return started


class RunIn(BaseModel):
    text: str = Field(default="", max_length=4000)


class DraftRunIn(BaseModel):
    scenario: dict[str, Any]
    text: str = Field(default="", max_length=4000)


class EnabledIn(BaseModel):
    enabled: bool


class PreviewIn(BaseModel):
    rules: list[dict[str, Any]] = Field(default_factory=list, max_length=20)


def _public(s: dict[str, Any]) -> dict[str, Any]:
    return {k: v for k, v in s.items() if k != "fired"}


def scenario_router(runner: ScenarioRunner) -> APIRouter:
    router = APIRouter()
    svc = runner.service

    def guard(fn: Callable[[], Any]) -> Any:
        try:
            return fn()
        except AppError as e:
            raise HTTPException(e.status, {"message": e.message}) from None

    @router.get("/scenarios/hotkeys")
    async def hotkeys() -> dict[str, Any]:
        """Which scenario hotkeys work: "ok", or "busy" (another program holds it, or not Windows)."""
        return {"status": getattr(runner, "hotkey_status", {}), "windows": sys.platform == "win32"}

    @router.get("/scenarios/nodes")
    async def nodes() -> dict[str, Any]:
        return runner.catalog()

    @router.get("/scenarios")
    async def listing() -> list[dict[str, Any]]:
        return [_public(s) | {"running": runner.is_running(s["id"])} for s in svc.list()]

    @router.post("/scenarios")
    async def create(body: dict[str, Any]) -> dict[str, Any]:
        return _public(guard(lambda: svc.save(body)))

    @router.put("/scenarios/{sid}")
    async def save(sid: str, body: dict[str, Any]) -> dict[str, Any]:
        old = guard(lambda: svc.require(sid))
        unseen = old.get("author") == "account" and not body.get("enabled", True)  # renamed, but not switched on yet
        return _public(guard(lambda: svc.save(body, old["id"], author="account" if unseen else "user")))

    @router.patch("/scenarios/{sid}")
    async def enable(sid: str, body: EnabledIn) -> dict[str, Any]:
        return _public(guard(lambda: svc.set_enabled(svc.require(sid)["id"], body.enabled)))

    @router.delete("/scenarios/{sid}", status_code=204)
    async def delete(sid: str) -> Response:
        guard(lambda: svc.delete(sid))
        return Response(status_code=204)

    @router.post("/scenarios/{sid}/run")
    async def run(sid: str, body: RunIn) -> dict[str, str]:
        sc = guard(lambda: svc.require(sid))
        if runner.is_running(sc["id"]):
            raise HTTPException(400, {"message": "Цей сценарій уже виконується"})
        r = await runner.start(dict(sc), {"text": body.text, "rest": body.text}, "manual")
        return {"run_id": r.id}

    @router.post("/scenario-drafts/run")
    async def run_draft(body: DraftRunIn) -> dict[str, str]:
        data = guard(lambda: clean_scenario(body.scenario, runner.tool_names))
        r = await runner.start({"id": "", **data, "author": "user"}, {"text": body.text, "rest": body.text}, "manual")
        return {"run_id": r.id}

    @router.get("/scenarios/{sid}/history")
    async def history(sid: str) -> list[dict[str, Any]]:
        return svc.history(guard(lambda: svc.require(sid))["id"])

    @router.post("/scenario-schedule/preview")
    async def preview(body: PreviewIn) -> dict[str, list[str]]:
        return {"next": guard(lambda: next_fires([clean_rule(r) for r in body.rules], datetime.now(), 6))}

    return router
