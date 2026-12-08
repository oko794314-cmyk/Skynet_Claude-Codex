"""Runs scenarios in this core and serves the window's editor ("Команди").

A run is the same kind of Run as a chat answer (desktop_api.Run): its events (node statuses, approval cards, the
final text) stream to the window through /runs/{id}/events. Tool steps go through the agent's ToolBox, so the same
rules hold: a scenario the person built runs ordinary actions without asking again, while money, sending,
terminal commands and deletions still ask on a card; a scheduled run cannot ask, so such steps stop it.
"""

from __future__ import annotations

import asyncio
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

from ..tools.base import PREAPPROVED, UNATTENDED, tool_category
from .engine import Env, RunResult, ScenarioEngine
from .nodes import CATEGORIES, NODES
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
        self.service.on_change = self.sync_hotkeys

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
        return set(self.box().tools)

    def catalog(self) -> dict[str, Any]:
        tools = [{"type": f"tool:{t.name}", "label": t.name, "category": "tool:" + (tool_category(t) or t.source or "general"),
                  "icon": "tool", "desc": t.description[:260], "risk": RISK_TO_UI.get(t.risk, "high"),
                  "always_confirm": t.risk == "sensitive" or t.sensitive_if is not None, "schema": t.parameters, "ports": ["out"]}
                 for t in self.box().tools.values() if t.name not in HIDDEN_TOOLS]
        return {"categories": CATEGORIES, "nodes": NODES, "tools": tools, "tool_categories": sorted({t["category"] for t in tools})}

    # ---- running ----

    def _env(self, scenario: dict[str, Any], run: Any, interactive: bool) -> Env:
        author = str(scenario.get("author", "user"))
        user_made = author == "user" or author.startswith("plugin:")  # the person installed the plugin
        box = self.box()

        async def call_tool(name: str, args: dict[str, Any], nid: str) -> ToolResult:
            if name not in box.tools:
                return ToolResult(False, f"Інструмента «{name}» немає")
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

        async def event(kind: str, payload: dict[str, Any]) -> None:
            run.emit(kind, payload)

        async def sleep(sec: float) -> None:
            end = asyncio.get_running_loop().time() + sec
            while (left := end - asyncio.get_running_loop().time()) > 0:
                if run.status != "running":
                    return
                await asyncio.sleep(min(left, 0.5))

        def schema(name: str) -> dict[str, Any] | None:
            t = box.tools.get(name)
            return t.parameters if t is not None else None

        return Env(call_tool=call_tool, http=http_call if user_made else None, sleep=sleep, load=self.service.get,
                   event=event, cancelled=lambda: run.status != "running", confirm=confirm if interactive else None,
                   tool_schema=schema)

    def _summary(self, scenario: dict[str, Any], res: RunResult) -> str:
        if res.cancelled:
            return f"Сценарій «{scenario['name']}» скасовано."
        if not res.ok:
            return f"Сценарій «{scenario['name']}» зупинився: {res.error}"
        return res.text or f"Сценарій «{scenario['name']}» виконано ({res.steps} кроків, {res.ms} мс)."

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
        run = Run(id=f"sc{next(self._ids)}", model=f"сценарій: {scenario['name']}")
        self.state["runs"][run.id] = run
        sid = str(scenario.get("id") or run.id)

        async def go() -> None:
            self._active.add(sid)
            text = ""
            try:
                async with self.lock:  # one thing drives the PC at a time, the agent or a scenario
                    self.state["run"] = run if interactive else None
                    try:
                        res = await asyncio.wait_for(ScenarioEngine(self._env(scenario, run, interactive)).run(scenario, inputs), MAX_RUN_S)
                    finally:
                        self.state["run"] = None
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
                for fut in run.approvals.values():
                    if not fut.done():
                        fut.set_result(False)
                run.emit("run.status", {"status": run.status})

        run.task = asyncio.create_task(go())
        return run

    def is_running(self, sid: str) -> bool:
        return sid in self._active

    def chat_hook(self, text: str) -> Any:
        """A chat message that matches a scenario's phrase starts that scenario instead of the model."""
        hit = self.service.match_chat(text)
        if hit is None:
            return None
        scenario, inputs = hit
        return self.start(dict(scenario), inputs, "chat")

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
        guard(lambda: svc.require(sid))
        return _public(guard(lambda: svc.save(body, sid)))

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
