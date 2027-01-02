"""HTTP routes for the Tauri window (desktop/): providers, models and streamed runs.

The window's UI talks to these routes in the same shape as the older Skynet5 backend:
  GET /providers, PUT /providers/{id} {api_key}, DELETE /providers/{id}, GET /models,
  POST /runs, GET /runs/{id}/events (SSE), POST /runs/{id}/cancel, POST /runs/{id}/approvals/{call_id}.

Keys are stored where the rest of the core reads them: the core .env file (and the process environment).
"""

from __future__ import annotations

import asyncio
import itertools
import json
import os
import re
import sys
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, AsyncIterator, Callable

import httpx
from fastapi import APIRouter, HTTPException
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from .config import CORE_DIR
from .control import CONTROL, STOPPED_TEXT
from .desktop_media import add_media_routes
from .accounts.store import AccountError
from .providers import BY_ID, PROVIDERS, Provider, expand, has_key
from .tools.base import SENSITIVE_PREFIX

LOCAL_ENV = "SKYNET_UI_LOCAL_PROVIDERS"
QWEN = "qwen"  # the local Qwen4-35B (llama.cpp) of the new core, also through the laptop's token tunnel  # keyless providers the person switched on in the window (ollama, lmstudio)

NO_MODEL = "none"  # the window has no model yet: plain commands still work
AUTO_MODEL = "auto/free"  # «Авто»: the free tiers of the person's own keys as one model (skynet/auto.py)
AUTO = ("gemini", "groq", "openrouter")

OPENAI_STYLE = {
    "openai": "https://api.openai.com/v1/models",
    "groq": "https://api.groq.com/openai/v1/models",
    "mistral": "https://api.mistral.ai/v1/models",
    "cerebras": "https://api.cerebras.ai/v1/models",
    "deepseek": "https://api.deepseek.com/models",
    "xai": "https://api.x.ai/v1/models",
    "together": "https://api.together.xyz/v1/models",
    "nvidia": "https://integrate.api.nvidia.com/v1/models",
}


# Models that cannot hold a chat (speech, images, embeddings): hidden from the picker.
NOT_CHAT = re.compile(r"tts|embed|imagen|image-generation|veo|whisper|transcribe|audio|live|moderation|dall-e|rerank|aqa",
                      re.IGNORECASE)


class ConnectIn(BaseModel):
    api_key: str = Field(default="", max_length=400)
    base_url: str | None = Field(default=None, max_length=300)
    name: str | None = Field(default=None, max_length=60)


class MessageIn(BaseModel):
    role: str
    content: str = Field(default="", max_length=200_000)
    images: list[str] = Field(default_factory=list, max_length=12)  # names of attached pictures (/attachments/upload)


class NameIn(BaseModel):
    model: str = Field(max_length=200)
    text: str = Field(max_length=4000)
    answer: str = Field(default="", max_length=4000)


class RunIn(BaseModel):
    model: str = Field(min_length=1, max_length=200)
    messages: list[MessageIn] = Field(min_length=1)
    tools: bool = True
    effort: str | None = None


class ApprovalIn(BaseModel):
    approved: bool
    remember: bool = False


# ---------------- keys in .env ----------------

def env_file() -> Path:
    return Path(os.environ.get("SKYNET_ENV_FILE") or CORE_DIR / ".env")


def save_env(name: str, value: str | None) -> None:
    """Sets (or removes, when value is None) one variable in the process and in the core .env."""
    from dotenv import set_key, unset_key

    path = env_file()
    if value is None:
        os.environ.pop(name, None)
        if path.exists():
            unset_key(str(path), name)
    else:
        os.environ[name] = value
        path.touch(exist_ok=True)
        set_key(str(path), name, value, quote_mode="never")


def _local_on() -> set[str]:
    return {x.strip() for x in os.environ.get(LOCAL_ENV, "").split(",") if x.strip()}


def is_connected(p: Provider) -> bool:
    if p.id == "custom":
        return bool(os.environ.get("SKYNET_CUSTOM_BASE_URL"))
    if not p.key_env:
        return p.id in _local_on()
    return has_key(p)


# ---------------- model lists ----------------

class KeyRejected(Exception):
    pass


async def fetch_models(p: Provider, key: str, base_url: str = "") -> list[str]:
    """Model names the provider offers for this key. Raises KeyRejected on 401/403, other errors as is."""
    async with httpx.AsyncClient(timeout=15) as http:
        async def get(url: str, **kw: Any) -> Any:
            r = await http.get(url, **kw)
            if r.status_code in (401, 403):
                raise KeyRejected(f"{p.title}: ключ не підходить ({r.status_code})")
            r.raise_for_status()
            return r.json()

        bearer = {"Authorization": f"Bearer {key}"}
        if p.id == "ollama":
            base = os.environ.get("OLLAMA_API_BASE", "http://127.0.0.1:11434").rstrip("/")
            return [m["name"] for m in (await get(f"{base}/api/tags")).get("models", [])]
        if p.id == "lmstudio":
            base = os.environ.get("LM_STUDIO_API_BASE", "http://localhost:1234/v1").rstrip("/")
            return [m["id"] for m in (await get(f"{base}/models")).get("data", [])]
        if p.id == "gemini":
            data = await get("https://generativelanguage.googleapis.com/v1beta/models", params={"key": key, "pageSize": 200})
            return [m["name"].split("/", 1)[-1] for m in data.get("models", [])
                    if "generateContent" in m.get("supportedGenerationMethods", [])]
        if p.id == "openrouter":
            await get("https://openrouter.ai/api/v1/key", headers=bearer)  # checks the key itself
            return [m["id"] for m in (await get("https://openrouter.ai/api/v1/models")).get("data", [])]
        if p.id == "anthropic":
            data = await get("https://api.anthropic.com/v1/models", params={"limit": 100},
                             headers={"x-api-key": key, "anthropic-version": "2023-06-01"})
            return [m["id"] for m in data.get("data", [])]
        if p.id == "github":
            data = await get("https://models.github.ai/catalog/models", headers=bearer)
            return [m["id"] for m in data] if isinstance(data, list) else []
        if p.id == "cohere":
            data = await get("https://api.cohere.com/v1/models", params={"endpoint": "chat"}, headers=bearer)
            return [m["name"] for m in data.get("models", [])]
        if p.id == "custom":
            base = (base_url or os.environ.get("SKYNET_CUSTOM_BASE_URL", "")).rstrip("/")
            data = await get(f"{base}/models", headers=bearer if key else {})
            return [m["id"] for m in data.get("data", [])]
        if url := OPENAI_STYLE.get(p.id):
            return [m["id"] for m in (await get(url, headers=bearer)).get("data", [])]
    return [p.default_model]


SHOWN = {"run.started", "run.status", "agent.status", "tool.started", "tool.finished", "approval.requested",
         "approval.resolved", "scenario.node", "error"}


ACTION_WORDS = {"on": "увімкнути", "off": "вимкнути", "list": "переглянути", "save": "зберегти", "add": "додати", "done": "готово", "undo": "повернути",
                "move": "перенести", "remove": "прибрати", "clear": "очистити", "play": "увімкнути", "pause": "пауза", "next": "далі", "prev": "назад",
                "now": "що грає", "state": "що відкрито", "open_tab": "відкрити", "color": "колір", "scene": "фон", "timer": "таймер", "quiet": "тиша",
                "run_scenario": "сценарій", "setting": "налаштування", "note_write": "нотатка", "note_read": "нотатка", "note_list": "нотатки"}


def step_detail(args: dict[str, Any]) -> str:
    """What the step works on, in the person's words: values only, long ones cut."""
    vals = [ACTION_WORDS.get(v, "") if k == "action" else v for k, v in args.items() if isinstance(v, (str, int, float))]
    if isinstance(args.get("items"), list):  # a plan: what is being put into it
        vals += [i.get("title", "") for i in args["items"] if isinstance(i, dict)]
    return ", ".join(str(v)[:200] for v in vals if v not in ("", True, False))[:300]


def tell_window(run: str, kind: str, data: Any) -> None:
    """The same step the chat shows, shortened, for the island: visible whatever tab is open."""
    if kind not in SHOWN or not isinstance(data, dict):
        return
    from skynet.tools import appctl

    keep = {k: data[k] for k in ("title", "label", "icon", "ok", "status", "id", "message", "always_confirm", "steps", "name", "tool", "type", "at", "total", "quiet") if k in data}
    args = data.get("args")
    if isinstance(args, dict) and args:
        keep["detail"] = step_detail(args)
    if kind == "tool.finished":
        keep["summary"] = str(data.get("summary", ""))[:160]
    appctl.note_activity(run, kind, keep)


@dataclass
class Run:
    id: str
    model: str
    status: str = "running"
    events: list[tuple[int, str, Any]] = field(default_factory=list)
    changed: asyncio.Event = field(default_factory=asyncio.Event)
    approvals: dict[str, asyncio.Future[bool]] = field(default_factory=dict)
    sensitive: set[str] = field(default_factory=set)  # approvals for money/sending: never "до кінця сесії"
    task: asyncio.Task[Any] | None = None
    engine: str = "classic"  # "full": the new core (skynet package) answers this run
    on_answer: Callable[[str, bool, bool], None] | None = None  # the new core takes approvals itself
    on_cancel: Callable[[], None] | None = None
    title: str = ""  # what the person asked, for the island on every tab
    quiet: bool = False  # a scenario whose steps the person does not want in the island; its questions still come

    def emit(self, kind: str, data: Any) -> None:
        if not self.events:
            tell_window(self.id, "run.started", {"title": self.title[:120], "quiet": self.quiet})
        self.events.append((len(self.events) + 1, kind, data))
        self.changed.set()
        tell_window(self.id, kind, data)

    def out(self) -> dict[str, Any]:
        return {"id": self.id, "model": self.model, "status": self.status, "engine": self.engine}


TOOL_ICONS = {"find_app": "search", "open_app": "app", "find_files": "search", "open_file": "file", "type_text": "keyboard",
              "web_search": "globe", "fetch_page": "globe", "delegate": "users"}


def desktop_router(get_agent: Callable[[], Any], lock: asyncio.Lock, run_state: dict[str, Any]) -> APIRouter:
    """run_state["run"] is the run that is in progress; the server's confirm() asks it for approvals."""
    router = APIRouter()
    runs: dict[str, Run] = {}
    run_state["runs"] = runs  # scenario runs (scenarios/routes.py) live in the same list, so the window streams them alike
    models_cache: dict[str, list[str]] = {}
    ids = itertools.count(1)

    def provider(pid: str) -> Provider:
        p = BY_ID.get(pid)
        if p is None:
            raise HTTPException(404, {"message": f"Невідомий провайдер «{pid}»"})
        return p

    @router.get("/providers")
    async def providers_list() -> list[dict[str, Any]]:
        out = [{"id": p.id, "name": p.title, "connected": is_connected(p), "key_required": bool(p.key_env) and p.id != "custom",
                "base_url": p.url, "free": p.free, "note": p.note, "auto": p.id in AUTO}
               for p in PROVIDERS if p.id != "custom"]  # the window has its own "＋ Свій провайдер" entry
        qwen = qwen_entry()
        free = run_state.get("free")
        return ([await free.entry()] if free and free.address else []) + ([qwen] if qwen else []) + out

    @router.put("/providers/{pid}")
    async def providers_connect(pid: str, body: ConnectIn) -> dict[str, Any]:
        if pid == QWEN:
            return await qwen_connect(body)
        if pid not in BY_ID and body.base_url:  # "＋ Свій провайдер" in the window: any OpenAI-compatible API
            pid = "custom"
        p = provider(pid)
        key = body.api_key.strip()
        if p.key_env and p.id != "custom" and not key:
            raise HTTPException(400, {"message": "Введи ключ"})
        try:
            names = await fetch_models(p, key, body.base_url or "")
        except KeyRejected as e:
            raise HTTPException(400, {"message": str(e)}) from None
        except Exception as e:  # noqa: BLE001
            raise HTTPException(400, {"message": f"{p.title} не відповідає: {type(e).__name__}: {str(e)[:200]}"}) from None
        if p.id == "custom":
            save_env("SKYNET_CUSTOM_BASE_URL", (body.base_url or os.environ.get("SKYNET_CUSTOM_BASE_URL", "")).rstrip("/"))
            save_env("SKYNET_CUSTOM_API_KEY", key or None)
        elif p.key_env:
            save_env(p.key_env, key)
        else:
            save_env(LOCAL_ENV, ",".join(sorted(_local_on() | {p.id})))
        models_cache[p.id] = names
        return {"id": p.id, "connected": True, "models": len(names)}

    @router.delete("/providers/{pid}")
    async def providers_disconnect(pid: str) -> dict[str, Any]:
        if pid == QWEN:
            rest = _local_on() - {QWEN}
            save_env(LOCAL_ENV, ",".join(sorted(rest)) if rest else None)
            try:
                from . import full_engine

                full_engine.qwen_forget_remote()  # a tunnel token does not stay behind
            except Exception:  # noqa: BLE001
                pass
            return {"id": QWEN, "connected": False}
        p = provider(pid)
        if p.id == "custom":
            save_env("SKYNET_CUSTOM_BASE_URL", None)
            save_env("SKYNET_CUSTOM_API_KEY", None)
        elif p.key_env:
            save_env(p.key_env, None)
        else:
            rest = _local_on() - {p.id}
            save_env(LOCAL_ENV, ",".join(sorted(rest)) if rest else None)
        models_cache.pop(p.id, None)
        return {"id": p.id, "connected": False}

    @router.get("/models")
    async def models(refresh: bool = False) -> list[dict[str, Any]]:
        out: list[dict[str, Any]] = []
        free = run_state.get("free")
        ours = [free.model()] if free and free.address else []  # last: the person's own models come first
        if QWEN in _local_on() and qwen_entry():
            out.append(qwen_model())
            out.append(sky_model())  # the own model; without the small Qwen on this PC it is the big Qwen alone
            if os.environ.get("SKYNET_UI_QWEN_ONLY", "1") != "0":
                return out + ours  # our own provider is the only one offered; others stay connected but hidden (SKYNET_UI_QWEN_ONLY=0 shows them)
        for p in PROVIDERS:
            if not is_connected(p):
                continue
            if refresh or p.id not in models_cache:
                try:
                    key = os.environ.get(p.key_env, "") if p.key_env else ""
                    models_cache[p.id] = await fetch_models(p, key)
                except Exception:  # noqa: BLE001 - offline: offer the default model
                    models_cache[p.id] = [p.default_model]
            names = [n for n in models_cache[p.id] if not NOT_CHAT.search(n)] or [p.default_model]
            # the window picks the first model of a provider by default: put the core's tested default first
            names.sort(key=lambda n: (n != p.default_model, n))
            for n in names:
                out.append({"id": f"{p.prefix}/{n}", "provider": p.id, "name": n, "context_window": 0, "reasoning": False,
                            "reasoning_levels": [], "tool_calling": True, "vision": False})
        on = {m["provider"] for m in out}
        if on & set(AUTO):  # the free tiers together; first only for a person who has nothing but them
            both = {"id": AUTO_MODEL, "provider": "auto", "name": "Авто, безкоштовно", "context_window": 0, "reasoning": False,
                    "reasoning_levels": [], "tool_calling": True, "vision": True}
            out = [both, *out] if on <= set(AUTO) and on != {"openrouter"} else [*out, both]
        return out + ours

    # ---------------- runs ----------------

    def on_event(run: Run) -> Callable[[str, Any], None]:
        def handle(kind: str, data: Any) -> None:
            if kind == "tool_call":
                name = str(data.get("name", ""))
                run.emit("tool.started", {"label": name, "icon": TOOL_ICONS.get(name.split(":")[-1].strip(), "tool"),
                                          "args": _short_args(data.get("args"))})
            elif kind == "tool_result":
                name, result = str(data.get("name", "")), str(data.get("result", ""))
                bad = result.startswith(("ПОМИЛКА", "ВІДМОВА", "ПАУЗА", "ЗУПИНЕНО"))
                run.emit("tool.finished", {"label": name, "icon": TOOL_ICONS.get(name.split(":")[-1].strip(), "tool"),
                                           "ok": not bad, "summary": result[:1500], "args": {}})
            elif kind == "plan":
                run.emit("agent.status", {"label": "Планую", "icon": "list", "steps": [str(x)[:200] for x in (data or [])][:12]})
            elif kind == "retry":
                run.emit("agent.status", {"label": "Ще одна спроба", "icon": "refresh"})
            elif kind == "check":  # the checker's verdict (shown in Skynet Lab)
                run.emit("agent.check", {"done": bool((data or {}).get("done")), "problem": str((data or {}).get("problem", ""))[:500]})
            elif kind == "delegate":
                run.emit("agent.status", {"label": f"Субагент {data.get('agent', '')}", "icon": "list",
                                          "task": str(data.get("task", ""))[:500]})
        return handle

    async def execute(run: Run, task: str, persona: str = "") -> None:
        agent = get_agent()
        async with lock:  # one task at a time: the agent owns the PC
            llm = agent.llm
            old_model = getattr(llm, "model", None)
            old_handler = agent.on_event
            old_hint = agent.cfg.language_hint
            run_state["run"] = run
            try:
                if persona:  # "Поведінка" from the window's settings: how the agent should talk
                    agent.cfg.language_hint = f"{old_hint}\nЯк спілкуватись (налаштування користувача): {persona[:2000]}"
                if old_model is not None:
                    llm.model = expand(run.model)  # shared with subagents, so they use the chosen model too
                agent.on_event = on_event(run)
                run.emit("agent.status", {"label": "Думаю", "icon": "spark"})
                result = await agent.run(task)
                # STOPPED_TEXT is an order for the model, never something to show the person
                answer = "Зупинено" if result.answer == STOPPED_TEXT else result.answer
                run.emit("message.delta", {"text": answer})
                run.emit("message.completed", {"text": answer, "finish_reason": "stop"})
                run.status = "completed"
            except asyncio.CancelledError:
                run.status = "cancelled"
            except Exception as e:  # noqa: BLE001
                run.emit("error", {"message": f"{type(e).__name__}: {str(e)[:500]}"})
                run.status = "failed"
            finally:
                run_state["run"] = None
                agent.on_event = old_handler
                agent.cfg.language_hint = old_hint
                if old_model is not None:
                    llm.model = old_model
                for fut in run.approvals.values():
                    if not fut.done():
                        fut.set_result(False)
                run.emit("run.status", {"status": run.status})

    @router.post("/runs", status_code=202)
    async def start_run(body: RunIn) -> dict[str, Any]:
        user = next((m for m in reversed(body.messages) if m.role == "user" and m.content.strip()), None)
        if user is None:
            raise HTTPException(400, {"message": "Немає повідомлення користувача"})
        hit = run_state.get("scenario_hook") and run_state["scenario_hook"](user.content)
        if hit is not None and hit:
            return (await hit).out()  # a scenario's chat phrase: it runs without the model
        given: dict[str, Any] = {}
        plain = instant_steps(user) if run_state.get("new_core", True) else None  # needs no model: nothing about models may hold it
        if not plain and body.model == AUTO_MODEL and (free := run_state.get("free")) and free.address:
            try:  # Skynet Free stands behind the person's own keys; without it the others still work
                mine = await asyncio.wait_for(free.settings(), 6)
                given = {k: v for k, v in mine.items() if k.startswith("skynet_")}
            except (AccountError, asyncio.TimeoutError, httpx.HTTPError):
                pass
        if body.model == "skynet/free":
            free = run_state.get("free")
            if not (free and free.address):
                raise HTTPException(400, {"message": "Безкоштовна модель ще не працює. Додай свій ключ у Налаштуваннях → Моделі"})
            try:
                given = await free.settings()
            except AccountError as exc:
                raise HTTPException(400, {"message": exc.message}) from None
        if body.model == NO_MODEL and without_model(user)[0] is None:
            raise HTTPException(400, {"message": "Не підключено жодної моделі. Додай ключ у Налаштуваннях → Моделі"})
        run = Run(id=f"run{next(ids)}", model=body.model, title=" ".join(user.content.split()))
        runs[run.id] = run
        persona = "\n".join(m.content for m in body.messages if m.role == "system" and m.content.strip())
        engine, overrides = without_model(user) if body.model == NO_MODEL else new_core(body.model) if run_state.get("new_core", True) else (None, {})
        if engine is not None:
            run.engine = "full"
            overrides.update(given, persona=persona[:2000])
            dialog = [m for m in body.messages if m.role in ("user", "assistant")]
            at_once = plain and engine.may_beside(plain) and not engine.choosing(user.content)
            run.task = asyncio.create_task(execute_plain(engine, run, dialog, user, overrides, plain) if at_once else execute_full(engine, run, dialog, user, overrides))
        else:
            run.task = asyncio.create_task(execute(run, user.content, persona))
        return run.out()

    # the phone starts and answers the same runs as the window (accounts/far.py)
    run_state["desk"] = {"start": lambda model, messages: start_run(RunIn(model=model, messages=[MessageIn(**m) for m in messages])),
                         "models": lambda: models(), "cancel": lambda rid: cancel(rid),
                         "answer": lambda rid, call, yes: approve(rid, call, ApprovalIn(approved=yes))}

    def instant_steps(m: MessageIn) -> list[Any] | None:
        if m.images:
            return None
        try:
            from skynet import protocols

            return protocols.instant(m.content, alone=not lock.locked())
        except Exception:  # noqa: BLE001 - then it is an ordinary request
            return None

    async def execute_plain(engine: Any, run: Run, dialog: list[MessageIn], task: MessageIn, overrides: dict[str, Any], steps: list[Any]) -> None:
        """«скріншот», «тихіше», «згорни всі вікна»: done now, without a model, and not after a long task that still runs."""
        try:
            pictures_here()
            if lock.locked():
                await engine.beside(run, steps, task.content)
                return
            async with lock:
                done = await engine.beside(run, steps, task.content, dialog, model=run.model != NO_MODEL)
            if not done:
                await execute_full(engine, run, dialog, task, overrides)
        except asyncio.CancelledError:
            if run.status == "running":
                run.status = "cancelled"
                run.emit("run.status", {"status": run.status})
        except Exception as e:  # noqa: BLE001 - said, not swallowed: the chat would wait for ever
            run.emit("error", {"message": f"{type(e).__name__}: {str(e)[:500]}"})
            run.status = "failed"
            run.emit("run.status", {"status": run.status})

    def pictures_here() -> None:
        from skynet import pictures

        pictures.FOLDER = get_agent().cfg.workspace / "uploads"

    async def execute_full(engine: Any, run: Run, dialog: list[MessageIn], task: MessageIn, overrides: dict[str, Any]) -> None:
        try:
            async with lock:  # one task at a time: the agent owns the PC
                pictures_here()
                engine.follow_chat(dialog)
                run_state["run"] = run
                try:
                    await engine.execute(run, task.content, overrides, task.images)
                finally:
                    run_state["run"] = None
        except asyncio.CancelledError:  # Stop while still waiting for the previous task: the chat must not hang
            if run.status == "running":
                run.status = "cancelled"
                run.emit("run.status", {"status": run.status})

    def get_run(run_id: str) -> Run:
        if run_id not in runs:
            raise HTTPException(404, {"message": "Такого запуску немає"})
        return runs[run_id]

    @router.get("/runs/{run_id}")
    async def run_info(run_id: str) -> dict[str, Any]:
        return get_run(run_id).out()

    @router.post("/runs/{run_id}/cancel")
    async def cancel(run_id: str) -> dict[str, Any]:
        run = get_run(run_id)
        CONTROL.stop()  # the Stop switch: no new actions even if the model call cannot be interrupted at once
        if run.on_cancel:
            run.on_cancel()
        if run.task and not run.task.done():
            run.task.cancel()
        return run.out()

    @router.post("/runs/{run_id}/approvals/{call_id}")
    async def approve(run_id: str, call_id: str, body: ApprovalIn) -> dict[str, Any]:
        run = get_run(run_id)
        fut = run.approvals.get(call_id)
        if fut is None:
            raise HTTPException(404, {"message": "Запит на дозвіл уже закрито"})
        if run.on_answer is not None:  # the new core: it decides about «до кінця сесії» itself
            if not fut.done():
                fut.set_result(body.approved)
                run.on_answer(call_id, body.approved, body.remember and call_id not in run.sensitive)
            return {"ok": True}
        if not fut.done():
            if body.approved and body.remember and call_id not in run.sensitive:
                a = get_agent(); (getattr(a, "all_tools", None) or a.tools).session_ok = True  # "Дозволяти до кінця сесії": no more questions for ordinary actions
            fut.set_result(body.approved)
        return {"ok": True}

    @router.get("/runs/{run_id}/events")
    async def events(run_id: str, after: int = 0) -> StreamingResponse:
        run = get_run(run_id)

        async def stream() -> AsyncIterator[str]:
            seen = after
            while True:
                # clear first, then read: an event emitted while we were sending sets the flag again, so it is not
                # lost (clearing after the read used to hold new events back for the 15 s ping)
                run.changed.clear()
                for seq, kind, data in run.events[seen:]:
                    seen = seq
                    yield f"id: {seq}\nevent: {kind}\ndata: {json.dumps(data, ensure_ascii=False)}\n\n"
                if run.status != "running" and seen >= len(run.events):
                    return
                if seen < len(run.events):
                    continue
                try:
                    await asyncio.wait_for(run.changed.wait(), 15)
                except asyncio.TimeoutError:
                    yield ": ping\n\n"

        return StreamingResponse(stream(), media_type="text/event-stream",
                                 headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})

    # Panels of the old design that this core does not have yet: empty answers instead of 404s they poll for.
    async def empty_list() -> list[Any]:
        return []

    router.add_api_route("/notifications", empty_list, methods=["GET"])

    # What the agent asks the window to do (theme, tab, notes): the window polls, does it and reports back.
    from skynet.tools import appctl

    @router.get("/ui/commands")
    async def ui_commands() -> list[dict[str, Any]]:
        return appctl.take()

    @router.post("/ui/commands/{cid}/result")
    async def ui_result(cid: str, body: dict[str, Any]) -> dict[str, bool]:
        return {"ok": appctl.done(cid, body)}

    @router.get("/ui/feed")
    async def ui_feed(after: int = -1, wait: float = 25) -> dict[str, Any]:
        """One long request instead of a timer: it works in a hidden window too, where timers sleep."""
        return await appctl.feed(after, min(max(wait, 0), 50))

    @router.post("/ui/context")
    async def ui_context(body: dict[str, Any]) -> dict[str, bool]:
        modes = [{"id": str(m.get("id", ""))[:30], "name": str(m.get("name", ""))[:30]}
                 for m in (body.get("modes") or [])[:40] if isinstance(m, dict)]
        from skynet import initiative

        before = dict(appctl.CONTEXT)
        appctl.CONTEXT.clear()
        appctl.CONTEXT.update({k: str(body.get(k) or "")[:120] for k in ("tab", "mode", "music", "city")}, music_self=body.get("musicSelf") is True, music_tab=body.get("musicTab") is True, modes=modes, talk=bool(body.get("talk")),
                              proactive=body.get("proactive") is True, warns=body.get("warns") is True, learn=body.get("learn") is not False)
        await asyncio.to_thread(initiative.saw_window, before, dict(appctl.CONTEXT))
        return {"ok": True}

    @router.post("/ui/suggest/{oid:path}")
    async def ui_suggest(oid: str, body: dict[str, Any]) -> dict[str, str]:
        """The person's answer to something Skynet offered by itself (skynet/initiative.py)."""
        from skynet import initiative
        from skynet.tools import dayplan
        from skynet.tools.base import ToolError

        try:
            return {"message": await initiative.answered(oid, body.get("yes") is True, dayplan.PLAN)}
        except ToolError as e:
            raise fail(409, "failed", str(e)) from None

    @router.get("/music/link")
    async def music_link() -> dict[str, Any]:
        """Is the person's own browser connected (extension/), for the Music tab."""
        from skynet import webbridge

        return webbridge.state()

    @router.post("/music/play")
    async def music_play(body: dict[str, Any]) -> dict[str, str]:
        from skynet.tools import music
        from skynet.tools.base import ToolError

        try:
            return {"message": await music.play(str(body.get("query") or "")[:300])}
        except ToolError as e:
            raise HTTPException(400, {"message": str(e)}) from None

    @router.post("/chat/name")
    async def chat_name(body: NameIn) -> dict[str, str]:
        """What a conversation is about, in a few words. The window keeps its own name when this fails."""
        from . import chatname

        try:
            given, free = {}, run_state.get("free")
            if free and free.address and body.model in ("skynet/free", AUTO_MODEL):
                try:
                    given = await asyncio.wait_for(free.settings(), 6)
                except Exception:  # noqa: BLE001
                    if body.model != AUTO_MODEL:  # the person's own free keys still work without it
                        raise
                if body.model == AUTO_MODEL:
                    given = {k: v for k, v in given.items() if k.startswith("skynet_")}
            return {"name": await chatname.make(body.model, body.text, body.answer, given)}
        except Exception as e:  # noqa: BLE001 - no key, no network, a limit: the chat itself is not touched
            raise HTTPException(502, {"message": f"Назву не придумав: {type(e).__name__}"}) from None

    @router.post("/music/folder", status_code=204)
    async def music_folder() -> None:
        """Opens the extension's folder: the person drags it into the browser."""
        from skynet import webbridge

        if sys.platform == "win32":
            os.startfile(webbridge.FOLDER)

    add_media_routes(router)
    from .player_api import add_player_routes

    add_player_routes(router)

    return router


def _short_args(args: Any) -> dict[str, Any]:
    """Arguments for the window's step list: already redacted by the agent, long text cut."""
    if not isinstance(args, dict):
        return {}
    return {str(k): (v[:300] + "…" if isinstance(v, str) and len(v) > 300 else v) for k, v in list(args.items())[:8]}


async def ask_in_window(run: Run, description: str) -> bool:
    """Shows an approval card in the window and waits for the person's answer."""
    call_id = f"a{len(run.approvals) + 1}"
    fut: asyncio.Future[bool] = asyncio.get_running_loop().create_future()
    run.approvals[call_id] = fut
    sensitive = description.startswith(SENSITIVE_PREFIX)
    if sensitive:
        run.sensitive.add(call_id)
    run.emit("approval.requested", {"id": call_id, "tool": "action", "label": description.removeprefix(SENSITIVE_PREFIX),
                                    "icon": "card" if sensitive else "shield", "risk": "high" if sensitive else "medium",
                                    "args": {}, "always_confirm": sensitive})
    try:
        return await fut
    finally:
        run.emit("approval.resolved", {"id": call_id})


# ---------------- the new core (skynet package) ----------------

def without_model(m: MessageIn) -> tuple[Any, dict[str, Any]]:
    """The engine for a request that needs no model at all («згорни всі вікна», «звук на 30»), else (None, {})."""
    from . import full_engine

    engine = full_engine.get() if full_engine.enabled() and not m.images else None
    if engine is None:
        return None, {}
    from skynet import clock, protocols

    return (engine, {}) if protocols.quick(m.content) or protocols.match(m.content) or clock.answer(m.content) else (None, {})


def new_core(model: str) -> tuple[Any, dict[str, Any]]:
    """(engine, settings) when the new core answers this model, else (None, {})."""
    try:
        from . import full_engine

        overrides = full_engine.route(model)
        if overrides is None:
            return None, {}
        engine = full_engine.get()
        return (engine, overrides) if engine is not None else (None, {})
    except Exception:  # noqa: BLE001 - a broken new core must not take the chat down
        import logging

        logging.getLogger(__name__).exception("new core failed to start; classic engine answers")
        return None, {}


def qwen_entry() -> dict[str, Any] | None:
    """The Qwen row of the window's provider list (only when the new core can load)."""
    try:
        from . import full_engine

        if not full_engine.enabled() or not full_engine.available()[0]:
            return None
        from skynet import llm

        base = full_engine.qwen_settings()["base"]
    except Exception:  # noqa: BLE001
        return None
    where = "через тунель" if llm.is_remote(base) else "на цьому ПК"
    return {"id": QWEN, "name": f"Qwen4 35B (локально, {where})", "connected": QWEN in _local_on(), "key_required": False,
            "base_url": base, "free": True, "note": "llama.cpp на ноуті; через інтернет потрібен API-ключ провайдера"}


def sky_model() -> dict[str, Any]:
    """Sky 1.0: small Qwen «hands» on this PC for routine steps, the big Qwen for plans and failures."""
    from . import full_engine

    return {"id": full_engine.SKY_MODEL, "provider": QWEN, "name": "Sky 1.0", "context_window": 16384,
            "reasoning": False, "reasoning_levels": [], "tool_calling": True, "vision": True}


def qwen_model() -> dict[str, Any]:
    from . import full_engine

    return {"id": full_engine.QWEN_MODEL, "provider": QWEN, "name": "qwen4-35b", "context_window": 16384,
            "reasoning": False, "reasoning_levels": [], "tool_calling": True, "vision": True}


async def qwen_connect(body: ConnectIn) -> dict[str, Any]:
    """«Перевірити» for Qwen: address (empty = this PC) and the tunnel token, saved only on this PC."""
    from . import full_engine

    if not full_engine.enabled() or not full_engine.available()[0]:
        raise HTTPException(400, {"message": "Нове ядро не встановлено: запусти setup.bat ще раз"})
    from skynet import config, llm

    base = (body.base_url or "").strip().rstrip("/") or config.DEFAULTS["local_base"]
    if not re.match(r"^https?://[^\s/]+", base):
        raise HTTPException(400, {"message": "Адреса має бути на кшталт http://127.0.0.1:8080/v1"})
    if not base.endswith("/v1"):
        base += "/v1"
    key = body.api_key.strip()
    if llm.is_remote(base) and not key:
        key = full_engine.qwen_settings()["key"] if llm.is_remote(full_engine.qwen_settings()["base"]) else ""
        if not key:
            raise HTTPException(400, {"message": "Потрібен API-ключ: на ноуті ярлик «Skynet - новий ключ» (або keys.py new pc-home)"})
    if not llm.is_remote(base) and not key:
        key = config.read_key_file(config.load().get("local_key_file") or "")
    ok, text = await full_engine.qwen_check(base, key)
    if not ok:
        raise HTTPException(400, {"message": text})
    full_engine.qwen_save(base, key if llm.is_remote(base) else (body.api_key.strip() or ""))
    save_env(LOCAL_ENV, ",".join(sorted(_local_on() | {QWEN})))
    return {"id": QWEN, "connected": True, "models": 1, "note": text}
