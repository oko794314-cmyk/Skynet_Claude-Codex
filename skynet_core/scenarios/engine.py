"""Рушій сценаріїв: детермінований обхід графа вузлів БЕЗ моделі — безкоштовний, швидкий і передбачуваний.

Граф: вузли з портами виходу (`out`, `true`/`false`, `body`/`done`, `try`/`catch`/`done`, `yes`/`no`, `case:N`, `b1..bN`) і ребра
(from, port, to). Значення передаються шаблонами `{{ім'я.out}}`, `{{змінна}}`, `{{last}}`, `{{item}}`, `{{input.text}}`.
Інструменти викликаються через ToolExecutor (ті самі дозволи й журнал, що в агента) — рушій лише отримує функцію `call_tool`.
"""

from __future__ import annotations

import asyncio
import json
import re
import time
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from typing import Any

from .types import ToolResult

from . import nodes as N
from .nodes import NodeError, to_list, to_num, to_text

MAX_STEPS = 4000
MAX_LOOP = 1000
MAX_DEPTH = 5
MAX_WAIT_S = 3600.0


class StepFailed(Exception):
    def __init__(self, node: str, message: str) -> None:
        super().__init__(message)
        self.node = node
        self.message = message


class StopRun(Exception):
    def __init__(self, ok: bool, message: str) -> None:
        super().__init__(message)
        self.ok = ok
        self.message = message


class BreakLoop(Exception):
    pass


class ContinueLoop(Exception):
    pass


class RunCancelled(Exception):
    pass


@dataclass(slots=True)
class Env:
    """Усе зовнішнє, що потрібне рушію. У тестах підставляються підробки."""

    call_tool: Callable[[str, dict[str, Any], str], Awaitable[ToolResult]]
    notify: Callable[[str, str, str], None] = lambda kind, title, text: None
    http: Callable[[str, str, dict[str, str], str, float], Awaitable[tuple[int, str]]] | None = None
    now: Callable[[], datetime] = datetime.now
    sleep: Callable[[float], Awaitable[None]] = asyncio.sleep
    load: Callable[[str], dict[str, Any] | None] = lambda _name: None
    event: Callable[[str, dict[str, Any]], Awaitable[None]] | None = None
    cancelled: Callable[[], bool] = lambda: False
    confirm: Callable[[str], Awaitable[bool]] | None = None
    tool_schema: Callable[[str], dict[str, Any] | None] = lambda _name: None


@dataclass(slots=True)
class RunResult:
    ok: bool
    text: str = ""
    error: str = ""
    cancelled: bool = False
    nodes: dict[str, dict[str, Any]] = field(default_factory=dict)
    log: list[str] = field(default_factory=list)
    steps: int = 0
    ms: int = 0


@dataclass(slots=True)
class NodeResult:
    output: Any = None
    port: str = "out"
    ok: bool = True
    data: dict[str, Any] | None = None


_TOKEN = re.compile(r"\{\{\s*(.+?)\s*\}\}")


class Ctx:
    def __init__(self, scenario: dict[str, Any], env: Env, inputs: dict[str, Any], depth: int) -> None:
        self.scenario = scenario
        self.env = env
        self.depth = depth
        self.nodes: dict[str, dict[str, Any]] = {n["id"]: n for n in scenario.get("nodes", [])}
        self.edges: dict[tuple[str, str], list[str]] = {}
        for e in scenario.get("edges", []):
            self.edges.setdefault((e["from"], e.get("port") or "out"), []).append(e["to"])
        self.alias: dict[str, str] = {}
        for nid, n in self.nodes.items():
            if n.get("name"):
                self.alias.setdefault(str(n["name"]).strip().lower(), nid)
            self.alias.setdefault(nid.lower(), nid)
        self.vars: dict[str, Any] = {}
        self.out: dict[str, dict[str, Any]] = {}
        self.last: Any = ""
        self.frames: list[dict[str, Any]] = []
        self.error = ""
        self.input = inputs
        self.final = ""
        self.log: list[str] = []
        self.steps = [0]  # спільний лічильник для дочірніх контекстів
        self.record: dict[str, dict[str, Any]] = {}

    def child(self) -> Ctx:
        c = Ctx.__new__(Ctx)
        c.__dict__.update(self.__dict__)
        c.frames = list(self.frames)
        return c

    def now(self) -> datetime:
        return self.env.now()

    # ---- шаблони ----
    def resolve(self, expr: str) -> Any:
        parts = [p.strip() for p in expr.split("|")]
        value = self._path(parts[0])
        for f in parts[1:]:
            value = _filter(value, f)
        return value

    def _path(self, path: str) -> Any:
        head = re.split(r"[.\[]", path, maxsplit=1)[0].strip()
        rest = path[len(head) :].lstrip(".")
        low = head.lower()
        frame = self.frames[-1] if self.frames else {}
        if low == "last":
            base: Any = self.last
        elif low in ("item", "index"):
            base = frame.get(low, "")
        elif low == "error":
            base = self.error
        elif low == "input":
            base = self.input
        elif low == "vars":
            base = self.vars
        elif low == "now":
            n = self.now()
            base = {"date": n.strftime("%Y-%m-%d"), "time": n.strftime("%H:%M"), "iso": n.isoformat(timespec="minutes"), "weekday": N.WEEKDAYS_UK[n.weekday()], "hour": n.hour, "minute": n.minute}
        elif head in self.vars:
            base = self.vars[head]
        elif low in self.alias:
            o = self.out.get(self.alias[low])
            if o is None:
                return ""
            if not rest:
                return o.get("out", "")
            base = o
        else:
            return ""
        return N._path_get(base, rest) if rest else base

    def render(self, v: Any) -> Any:
        if isinstance(v, str):
            m = _TOKEN.fullmatch(v.strip())
            if m and "{{" not in m.group(1):
                return self.resolve(m.group(1))
            return _TOKEN.sub(lambda mm: to_text(self.resolve(mm.group(1))), v)
        if isinstance(v, dict):
            return {k: self.render(x) for k, x in v.items()}
        if isinstance(v, list):
            return [self.render(x) for x in v]
        return v

    def tick(self) -> None:
        self.steps[0] += 1
        if self.steps[0] > MAX_STEPS:
            raise StepFailed("", f"Забагато кроків (>{MAX_STEPS}): схоже на нескінченний цикл")
        if self.env.cancelled():
            raise RunCancelled


def _filter(v: Any, f: str) -> Any:
    f = f.strip().lower()
    t = to_text(v)
    table: dict[str, Callable[[], Any]] = {
        "upper": lambda: t.upper(), "lower": lambda: t.lower(), "trim": lambda: t.strip(), "title": lambda: t.title(),
        "len": lambda: len(v) if isinstance(v, (list, dict)) else len(t), "json": lambda: json.dumps(v, ensure_ascii=False),
        "num": lambda: N._clean_num(to_num(v)), "int": lambda: int(to_num(v)),
        "first": lambda: (to_list(v) or [""])[0], "last": lambda: (to_list(v) or [""])[-1],
        "lines": lambda: to_list(t), "urlenc": lambda: N._url_code({"text": t, "mode": "encode"}, None),
    }
    return table.get(f, lambda: v)()


def _short(v: Any, n: int = 240) -> str:
    t = to_text(v).replace("\r", "")
    return t if len(t) <= n else t[: n - 1] + "…"


class ScenarioEngine:
    def __init__(self, env: Env) -> None:
        self.env = env

    async def run(self, scenario: dict[str, Any], inputs: dict[str, Any] | None = None, depth: int = 0) -> RunResult:
        started = time.monotonic()
        ctx = Ctx(scenario, self.env, dict(inputs or {}), depth)
        res = RunResult(ok=True)
        try:
            hk = [nid for nid, n in ctx.nodes.items() if n.get("type") == "hotkey"]
            starts = [nid for nid, n in ctx.nodes.items() if n.get("type") == "start"]
            if hk and (ctx.input.get("trigger") == "hotkey" or not starts):
                starts = hk  # the hotkey node is where a hotkey run begins
            if not starts:  # без «Старту» беремо вузли без вхідних ребер
                targets = {t for ids in ctx.edges.values() for t in ids}
                starts = [nid for nid in ctx.nodes if nid not in targets and ctx.nodes[nid].get("type") != "comment"][:1]
            if not starts:
                raise StepFailed("", "У сценарії немає жодного вузла")
            await self._chain(starts[:1], ctx)
        except StopRun as s:
            res.ok, res.error = s.ok, ("" if s.ok else s.message)
            if s.message:
                ctx.final = ctx.final or s.message
        except StepFailed as f:
            res.ok, res.error = False, f.message
        except RunCancelled:
            res.ok, res.cancelled, res.error = False, True, "Скасовано"
        except (BreakLoop, ContinueLoop):
            pass
        res.text = ctx.final
        res.nodes, res.log, res.steps = ctx.record, ctx.log, ctx.steps[0]
        res.ms = int((time.monotonic() - started) * 1000)
        return res

    # ---- обхід ----
    def _next(self, ctx: Ctx, nid: str, port: str) -> list[str]:
        return ctx.edges.get((nid, port), [])

    async def _chain(self, ids: list[str], ctx: Ctx) -> None:
        for first in ids:
            cur: str | None = first
            while cur is not None:
                res = await self._step(cur, ctx)
                nxt = self._next(ctx, cur, res.port)
                if not nxt:
                    break
                if len(nxt) > 1:
                    for t in nxt:
                        await self._chain([t], ctx)
                    break
                cur = nxt[0]

    async def _emit(self, payload: dict[str, Any]) -> None:
        if self.env.event is not None:
            await self.env.event("scenario.node", payload)

    async def _step(self, nid: str, ctx: Ctx) -> NodeResult:
        node = ctx.nodes.get(nid)
        if node is None:
            raise StepFailed(nid, f"Вузла {nid} немає")
        ctx.tick()
        t0 = time.monotonic()
        await self._emit({"node": nid, "status": "running"})
        try:
            params = ctx.render(node.get("params") or {})
            res = await self._dispatch(str(node.get("type")), node, params, ctx)
        except (StopRun, BreakLoop, ContinueLoop):
            await self._emit({"node": nid, "status": "ok"})
            raise
        except (RunCancelled, StepFailed):
            raise
        except asyncio.CancelledError:
            raise
        except Exception as exc:  # noqa: BLE001  # помилка вузла — це результат, а не падіння рушія
            msg = str(exc) if isinstance(exc, NodeError) else f"{type(exc).__name__}: {exc}"
            ms = int((time.monotonic() - t0) * 1000)
            ctx.record[nid] = {"status": "error", "error": msg, "ms": ms}
            await self._emit({"node": nid, "status": "error", "error": msg, "ms": ms})
            if (node.get("params") or {}).get("onError") == "continue":
                return self._store(ctx, nid, node, NodeResult("", "out", False, {"error": msg}), t0, failed=msg)
            raise StepFailed(nid, f"«{node.get('name') or node.get('type')}»: {msg}") from exc
        stored = self._store(ctx, nid, node, res, t0)
        await self._emit({"node": nid, "status": "ok", "out": ctx.record[nid]["out"], "ms": ctx.record[nid]["ms"]})
        return stored

    def _store(self, ctx: Ctx, nid: str, node: dict[str, Any], res: NodeResult, t0: float, failed: str = "") -> NodeResult:
        ms = int((time.monotonic() - t0) * 1000)
        entry = {"out": res.output if res.output is not None else ctx.out.get(nid, {}).get("out", ""), "ok": res.ok, **(res.data or {})}
        ctx.out[nid] = entry
        if res.output is not None:
            ctx.last = res.output
        ctx.record[nid] = {"status": "error" if failed else "ok", "out": _short(entry["out"]), "ms": ms, "error": failed, "runs": ctx.record.get(nid, {}).get("runs", 0) + 1}
        return res

    async def _body(self, port_ids: list[str], ctx: Ctx, frame: dict[str, Any]) -> bool:
        """Одна ітерація циклу. False — вийти з циклу (break)."""
        ctx.frames.append(frame)
        try:
            await self._chain(port_ids, ctx)
        except ContinueLoop:
            pass
        except BreakLoop:
            return False
        finally:
            ctx.frames.pop()
        return True

    # ---- вузли ----
    async def _dispatch(self, t: str, node: dict[str, Any], p: dict[str, Any], ctx: Ctx) -> NodeResult:
        nid = str(node["id"])
        if t.startswith("tool:"):
            return await self._tool(t[5:], p, nid, ctx)
        if t.startswith("act:"):
            return await self._act(t[4:], p, ctx)
        if t in ("start", "hotkey", "comment", "merge"):
            return NodeResult(None)
        if t == "result":
            ctx.final = to_text(p.get("text"))
            return NodeResult(ctx.final)
        if t == "if":
            return NodeResult(None, "true" if N.compare(p.get("left"), to_text(p.get("op")), p.get("right")) else "false")
        if t == "switch":
            val = to_text(p.get("value")).strip().lower()
            for i, c in enumerate(x.strip().lower() for x in to_text(p.get("cases")).splitlines() if x.strip()):
                if c == val:
                    return NodeResult(None, f"case:{i}")
            return NodeResult(None, "default")
        if t == "loop":
            n = min(int(to_num(p.get("count") or 0)), MAX_LOOP)
            for i in range(n):
                if not await self._body(self._next(ctx, nid, "body"), ctx, {"index": i, "item": i}):
                    break
            return NodeResult(None, "done")
        if t == "foreach":
            for i, item in enumerate(to_list(p.get("items"))[:MAX_LOOP]):
                if not await self._body(self._next(ctx, nid, "body"), ctx, {"index": i, "item": item}):
                    break
            return NodeResult(None, "done")
        if t == "while":
            i = 0
            while i < MAX_LOOP:
                cond = ctx.render(ctx.nodes[nid].get("params") or {})  # умова перераховується на кожному колі
                if not N.compare(cond.get("left"), to_text(cond.get("op")), cond.get("right")):
                    break
                ctx.tick()
                if not await self._body(self._next(ctx, nid, "body"), ctx, {"index": i, "item": i}):
                    break
                i += 1
            return NodeResult(None, "done")
        if t == "break":
            raise BreakLoop
        if t == "continue":
            raise ContinueLoop
        if t == "wait":
            await self.env.sleep(max(0.0, min(to_num(p.get("seconds") or 0), MAX_WAIT_S)))
            return NodeResult(None)
        if t == "wait_until":
            m = re.fullmatch(r"(\d{1,2}):(\d{2})", to_text(p.get("time")).strip())
            if not m:
                raise NodeError("Час має вигляд HH:MM")
            now = ctx.now()
            target = now.replace(hour=int(m.group(1)), minute=int(m.group(2)), second=0, microsecond=0)
            if target <= now:
                target += timedelta(days=1)
            await self.env.sleep(min((target - now).total_seconds(), 86400.0))
            return NodeResult(None)
        if t == "try":
            try:
                await self._chain(self._next(ctx, nid, "try"), ctx)
            except StepFailed as f:
                ctx.error = f.message
                await self._chain(self._next(ctx, nid, "catch"), ctx)
                ctx.error = ""
            return NodeResult(None, "done")
        if t == "parallel":
            n = max(1, min(int(to_num(p.get("branches") or 2)), 8))
            jobs = [asyncio.ensure_future(self._chain(self._next(ctx, nid, f"b{i}"), ctx.child())) for i in range(1, n + 1)]
            try:
                await asyncio.gather(*jobs)
            except BaseException:
                for j in jobs:
                    j.cancel()
                raise
            return NodeResult(None, "done")
        if t == "run_scenario":
            if ctx.depth >= MAX_DEPTH:
                raise NodeError("Забагато вкладених сценаріїв")
            sub = self.env.load(to_text(p.get("name")))
            if sub is None:
                raise NodeError(f"Сценарію «{to_text(p.get('name'))}» немає")
            r = await self.run(sub, {"text": to_text(p.get("input")), "trigger": "scenario"}, ctx.depth + 1)
            if not r.ok:
                raise NodeError(r.error or "Вкладений сценарій завершився помилкою")
            return NodeResult(r.text or "", "out", True, {"steps": r.steps})
        if t == "stop":
            raise StopRun(N.truthy(p.get("ok", True)), to_text(p.get("message")))
        if t == "confirm":
            if self.env.confirm is None:
                raise NodeError("Запитання доступне лише коли сценарій запущено вручну або з чату")
            yes = await self.env.confirm(to_text(p.get("question")))
            return NodeResult("так" if yes else "ні", "yes" if yes else "no")
        if t == "set_var":
            name = to_text(p.get("name")).strip()
            if not name:
                raise NodeError("Вкажи назву змінної")
            ctx.vars[name] = p.get("value")
            return NodeResult(p.get("value"))
        if t == "get_var":
            return NodeResult(ctx.vars.get(to_text(p.get("name")).strip(), ""))
        if t == "counter":
            name = to_text(p.get("name")).strip() or "n"
            ctx.vars[name] = N._clean_num(to_num(ctx.vars.get(name, 0)) + to_num(p.get("step") or 1))
            return NodeResult(ctx.vars[name])
        if t == "http_request":
            if self.env.http is None:
                raise NodeError("HTTP-запити недоступні")
            url = to_text(p.get("url")).strip()
            if not url.lower().startswith(("http://", "https://")):
                raise NodeError("Адреса має починатися з http:// або https://")
            headers: dict[str, str] = {}
            if to_text(p.get("headers")).strip():
                try:
                    headers = {str(k): str(v) for k, v in json.loads(to_text(p.get("headers"))).items()}
                except (ValueError, AttributeError) as exc:
                    raise NodeError("Заголовки мають бути JSON-об'єктом") from exc
            status, body = await self.env.http(to_text(p.get("method")) or "GET", url, headers, to_text(p.get("body")), min(to_num(p.get("timeout") or 20), 120))
            if status >= 400:
                raise NodeError(f"Сервер відповів {status}: {body[:120]}")
            return NodeResult(body, "out", True, {"status": status})
        if t == "notify":
            self.env.notify(to_text(p.get("kind")) or "info", to_text(p.get("title")) or "Сценарій", to_text(p.get("text")))
            return NodeResult(to_text(p.get("text")))
        if t == "log":
            ctx.log.append(to_text(p.get("text"))[:500])
            return NodeResult(None)
        fn = N.PURE.get(t)
        if fn is not None:
            try:
                return NodeResult(fn(p, ctx))
            except NodeError:
                raise
            except (ValueError, TypeError, KeyError, IndexError) as exc:
                raise NodeError(f"{exc}") from exc
        raise NodeError(f"Невідомий тип вузла «{t}»")

    async def _act(self, kind: str, p: dict[str, Any], ctx: Ctx) -> NodeResult:
        """What the window does (volume, a program from «Головна») is sent to it; the mouse and keys are pressed here."""
        value = p.get("value")
        if kind in ("click", "drag", "keys", "type", "ask") and ctx.scenario.get("author") != "user":
            # the agent must not write itself clicks that skip its questions, nor tasks in the person's name
            raise NodeError("Мишку, клавіші й завдання агенту виконує лише сценарій, який записав або зберіг ти сам")
        if kind in ("click", "drag", "keys", "type"):
            from .. import recorder

            try:
                if kind == "keys":
                    await asyncio.to_thread(recorder.press, to_text(value), to_text(p.get("app")), float(p.get("hold") or 0), int(p.get("times") or 1))
                elif kind == "type":
                    await asyncio.to_thread(recorder.write, to_text(value), to_text(p.get("app")))
                else:
                    await asyncio.to_thread(recorder.replay, json.loads(to_text(value)))
            except (ValueError, KeyError, TypeError, RuntimeError) as e:
                raise NodeError(str(e)) from None
        else:
            from skynet.tools import appctl

            appctl.tell("act", {"kind": kind, "value": value})
        return NodeResult(None)

    async def _tool(self, name: str, p: dict[str, Any], nid: str, ctx: Ctx) -> NodeResult:
        args = {k: v for k, v in p.items() if k != "onError" and v != "" and v is not None}
        schema = (self.env.tool_schema(name) or {}).get("properties", {})
        for k, v in list(args.items()):  # рядок із шаблону → потрібний тип параметра інструмента
            kind = (schema.get(k) or {}).get("type")
            if isinstance(v, str):
                if kind in ("integer", "number"):
                    try:
                        args[k] = int(to_num(v)) if kind == "integer" else to_num(v)
                    except NodeError:
                        pass
                elif kind == "boolean":
                    args[k] = N.truthy(v)
                elif kind in ("array", "object") and v.strip()[:1] in "[{":
                    try:
                        args[k] = json.loads(v)
                    except ValueError:
                        pass
        r = await self.env.call_tool(name, args, nid)
        if not r.ok:
            raise NodeError(r.content[:300] or "Інструмент завершився помилкою")
        return NodeResult(r.content, "out", True, {"data": r.data, "verified": ((r.data or {}).get("verify") or {}).get("ok") if r.data else None})
