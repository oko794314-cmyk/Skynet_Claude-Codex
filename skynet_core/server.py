"""Local HTTP API for the future desktop UI (Tauri) and other clients. Listens on 127.0.0.1 only.

    python -m skynet_core.server        ->  http://127.0.0.1:8770/docs
"""

from __future__ import annotations

import asyncio
import json
import os
import secrets
import sys
import threading
import time
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel

from . import firstrun, usage
from . import __version__, updates
from .accounts.client import CALLBACK as GOOGLE_CALLBACK, AccountClient, account_router
from .accounts.far import Desk, by_hand, let_go, screen_glance, screen_jpeg, screen_reel
from .accounts.store import AccountError
from .free import Free
from .accounts.local_data import LocalData, local_router
from .chatstore import ChatStore, chats_router
from .config import CORE_DIR, Config
from .control import CONTROL
from .desktop_api import AUTO_MODEL
from .eyes import ChatEyes, EyesError
from .llm import ChatModel
from .session import open_agent
from .tools.base import SENSITIVE_PREFIX
from .zone import is_local_model, normalize_region

PORT = 8770
UI_DIR = CORE_DIR / "desktop" / "ui"  # the Tauri window's pages; served at /ui so the window and API share one origin


class ChatIn(BaseModel):
    message: str
    # In "ask" mode, actions that need a yes run only when the client sends allow_actions=true.
    allow_actions: bool = False
    # Payments, bookings and messages to other people need this separate yes as well.
    allow_sensitive: bool = False


class ZoneIn(BaseModel):
    left: int
    top: int
    width: int
    height: int
    question: str = ""
    # A cloud model gets the fragment only when the client says the person saw where it goes (GET /zone/destination).
    allow_cloud: bool = False


class ZoneReadIn(ZoneIn):
    to: str = "uk"  # the language to translate into


class ZoneLiveIn(ZoneIn):
    interval: float = 0.8  # seconds between looks at the rectangle (a look happens only when it changed)


class ChatOut(BaseModel):
    answer: str
    plan: list[str]
    actions: list[dict[str, Any]]
    attempts: int
    verified: bool
    denied: list[str]  # actions that were blocked waiting for permission


def create_app(cfg: Config | None = None, llm: ChatModel | None = None, token: str | None = None,
               ui_dir: Path | None = UI_DIR) -> FastAPI:
    cfg = cfg or Config.load()
    # new_core: the chat goes through the new agent core (skynet package); tests that inject a model keep the classic one
    state: dict[str, Any] = {"allow": False, "sensitive": False, "denied": [], "run": None, "new_core": llm is None}
    lock = asyncio.Lock()
    token = token if token is not None else os.environ.get("SKYNET_API_TOKEN", "")

    async def confirm(description: str) -> bool:
        if state["run"] is not None:  # a run from the window: the person answers on an approval card
            from .desktop_api import ask_in_window

            return await ask_in_window(state["run"], description)
        ok = state["sensitive"] if description.startswith(SENSITIVE_PREFIX) else state["allow"]
        if not ok:
            state["denied"].append(description)
        return ok

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        async with open_agent(cfg, confirm=confirm, llm=llm, channel="api") as (agent, _):
            app.state.agent = agent
            if llm is None:
                from .llm import preload

                asyncio.get_running_loop().run_in_executor(None, preload)  # the first task does not wait for imports
            from .desktop_panels import load_rules

            load_rules(getattr(agent, "all_tools", None) or agent.tools, cfg.data_dir)
            from . import full_engine

            full_engine.PERSON = getattr(agent, "all_tools", None) or agent.tools
            from skynet import memory as facts_file
            from skynet.tools import dayplan as plan_tools

            if agent.memory is not None:  # the agent plans in the same list the window shows
                from .dayplan import DayPlan

                plan_tools.PLAN = DayPlan(agent.memory)
                facts_file.use(agent.memory, move=llm is None)
                if llm is None:
                    from skynet.tools import reminders as agent_reminders

                    agent_reminders.move_to_plan()
            if agent.zone is not None:
                async def for_run(model: str) -> dict[str, Any]:  # Skynet Free lives on a ticket for one run
                    free = state["free"]
                    if model not in ("skynet/free", AUTO_MODEL) or not free.address:
                        return {}
                    try:
                        mine = await asyncio.wait_for(free.settings(), 6)
                    except Exception as e:  # noqa: BLE001
                        if model == AUTO_MODEL:  # the person's own keys still work
                            return {}
                        raise EyesError(str(getattr(e, "message", "")) or "Безкоштовна модель не відповідає. Спробуй пізніше") from None
                    return mine if model == "skynet/free" else {k: v for k, v in mine.items() if k.startswith("skynet_")}

                agent.zone.look_with(ChatEyes(chat_model, state["desk"]["models"], for_run))
            agent.plugins.scenarios = scenarios.service  # plugins add their commands to "Команди"
            from .scenarios.protocols import protocol_tools, reseed_missing, seed_protocols

            full = getattr(agent, "all_tools", None)
            for tool in protocol_tools(scenarios.service):  # "створи протокол робота: телеграм, vs code"
                agent.tools.add(tool)
                if full is not None and full is not agent.tools:
                    full.add(tool)  # local mode and subagents see them too
            if cfg.data_dir is not None:
                marker = cfg.data_dir / "scenarios" / ".protocols_seeded"
                if not seed_protocols(scenarios.service, marker) and scenarios.core() is not None:
                    reseed_missing(scenarios.service, marker)
            scenarios.share_with_agent()
            scenarios.loop = asyncio.get_running_loop()
            scenarios.sync_hotkeys()  # «Ctrl+Alt+1» starts a scenario even when the window is hidden
            agent.plugins.box = getattr(agent, "all_tools", None) or agent.tools
            agent.plugins.chat = llm is None  # tests with a scripted model use the classic engine only
            agent.plugins.share()
            await agent.plugins.start_enabled()  # they connect in the background

            async def scenario_clock() -> None:  # scenarios with a schedule start on their minute
                while True:
                    await asyncio.sleep(15)
                    try:
                        await scenarios.tick()
                    except Exception:  # noqa: BLE001 - a broken scenario must not stop the clock
                        import logging

                        logging.getLogger(__name__).exception("scenario tick failed")

            clock = asyncio.create_task(scenario_clock())
            from skynet.tools import alarm as alarm_tool

            alarm_tool.ALARMS = alarms
            alarms.start()
            from .updates import installed

            news = asyncio.create_task(app.state.updates.keep_looking()) if llm is None and installed() else None
            from skynet.tools import ears as ears_tools

            ears_tools.EARS = ears
            loop = asyncio.get_running_loop()

            def listen(job: str) -> None:  # called on a hotkey's thread
                if job == "talk":
                    loop.call_soon_threadsafe(ears.talk)
                else:
                    asyncio.run_coroutine_threadsafe(ears.toggle(job), loop)

            quick.ears = listen
            ears.watch_for_phrase()
            accounts.far.start()  # only if the person allowed the phone to run this computer
            events_watch = None
            if llm is None:
                await asyncio.to_thread(quick.start)
                if sys.platform == "win32":
                    events_watch = asyncio.create_task(watch.run())
            core_bg: list[asyncio.Task[Any]] = []
            if llm is None:  # the new core behind the chat: reminders, Stop hotkey, program list warm-up
                try:
                    from . import full_engine

                    eng = full_engine.get() if full_engine.enabled() else None
                    core_bg = eng.start(asyncio.get_running_loop()) if eng else []
                except Exception:  # noqa: BLE001 - the classic engine still answers
                    import logging

                    logging.getLogger(__name__).exception("new core background start failed")
            try:
                yield
            finally:
                plan_tools.PLAN = None
                ears_tools.EARS = None
                alarm_tool.ALARMS = None
                await alarms.stop()
                quick.stop()
                await asyncio.to_thread(isle.stop)
                if events_watch:
                    events_watch.cancel()
                await ears.close()
                await own_voice.close()
                facts_file.STORE = None
                for t in core_bg:
                    t.cancel()
                clock.cancel()
                if news:
                    news.cancel()
                await agent.plugins.stop()
                await accounts.far.stop()
                accounts.stop()  # closes the public address of the account server
                app.state.telegram.stop()  # the bot lives and dies with the core started by the window

    app = FastAPI(title="Skynet core", version=__version__, lifespan=lifespan)

    if token:  # started by the window: every API call must carry its launch token; the pages under /ui do not
        @app.middleware("http")
        async def require_token(request: Request, call_next: Any) -> Any:
            path = request.url.path  # /ui/commands, feed and context are the agent's link with the window, not pages: they need the token
            # Google's sign-in returns through the ordinary browser, which has no launch token; it is checked by `state`
            if (path.startswith("/ui/") and not path.startswith(("/ui/commands", "/ui/feed", "/ui/context"))) or path == GOOGLE_CALLBACK or request.method == "OPTIONS" \
                    or path.startswith(("/player/file/", "/player/cover/")):  # opened by <audio> and <img>: the address itself is signed
                return await call_next(request)
            scheme, _, value = request.headers.get("authorization", "").partition(" ")
            if scheme.lower() != "bearer" or not secrets.compare_digest(value, token):
                return JSONResponse({"error": {"code": "unauthorized", "message": "Невірний токен"}}, status_code=401)
            return await call_next(request)

    from fastapi import HTTPException

    @app.exception_handler(HTTPException)
    async def http_error(_: Request, exc: HTTPException) -> JSONResponse:
        # the window reads {"error": {"message": ...}}
        detail = exc.detail if isinstance(exc.detail, dict) else {"message": str(exc.detail)}
        return JSONResponse({"error": detail, "detail": detail}, status_code=exc.status_code)

    from .desktop_api import desktop_router

    app.include_router(desktop_router(lambda: app.state.agent, lock, state))
    from .desktop_api import save_env
    from .desktop_panels import panels_router

    app.include_router(panels_router(lambda: app.state.agent, save_env))
    from .desktop_voice import voice_router

    from .own_voice import OwnVoice

    from .alarms import Alarms, alarm_router

    alarms = Alarms(cfg.data_dir, lambda kind, data: appctl.tell(kind, data))
    app.state.alarms = alarms
    app.include_router(alarm_router(alarms))
    updates.add(app, Path(cfg.data_dir or Path.home() / "Skynet") / "update")

    own_voice = OwnVoice(Path(os.environ.get("SKYNET_MODELS_DIR") or Path(cfg.data_dir or Path.home() / "Skynet") / "models"))
    voice = voice_router(lambda: app.state.agent, save_env, token, own_voice)
    app.include_router(voice)
    from .ears.engine import Ears
    from .ears.routes import ears_router

    ears = Ears(cfg.data_dir)
    voice.recognizer.own = ears.local
    app.state.ears = ears
    app.include_router(ears_router(ears, token))
    from .desktop_messengers import messenger_router

    messengers, telegram = messenger_router(save_env)
    app.include_router(messengers)
    app.state.telegram = telegram
    from .scenarios.runner import ScenarioRunner, scenario_router

    scenarios = ScenarioRunner(lambda: app.state.agent, state, lock, cfg.data_dir)
    state["scenario_hook"] = scenarios.chat_hook
    app.include_router(scenario_router(scenarios))
    from .quick.events import Watch
    from .quick.routes import quick_router
    from .quick.service import Quick

    def chat_model() -> str:  # the model picked in the chat rewrites the selected text too
        if cfg.data_dir is None:
            return ""
        try:
            return str(json.loads(ChatStore(cfg.data_dir / "chats.db").value("v2.model") or '""'))
        except ValueError:
            return ""

    from skynet.tools import appctl

    quick = Quick(cfg.data_dir, scenarios.service.list, lambda sid: appctl.tell("quick.run", {"id": sid}), chat_model,
                  running=lambda: set(ears.on), stop_key=cfg.stop_hotkey, flow_state=lambda: dict(scenarios.progress), stop_flow=scenarios.stop)
    scenarios.silent = lambda sid: not quick.flow(sid)["show"]
    app.state.quick = quick
    app.include_router(quick_router(quick, scenarios))
    from .isle.routes import Isle, isle_router

    isle = Isle(quick, Path(cfg.data_dir or Path.home() / "Skynet"))
    app.include_router(isle_router(isle, chat_model))

    async def by_event(sc: dict[str, Any], rule: dict[str, Any]) -> None:
        if not scenarios.is_running(sc["id"]):  # nobody asked for it just now: a step that needs a yes is refused
            await scenarios.start(dict(sc), {"trigger": "event", "event": rule["on"]}, "event", interactive=False)

    watch = Watch(scenarios.service.list, by_event, lambda text: appctl.tell("quick.note", {"text": text}))
    from .plugins import plugin_router

    app.include_router(plugin_router(lambda: app.state.agent.plugins))
    accounts = AccountClient(cfg.data_dir)
    app.state.accounts = accounts
    state["free"] = Free(accounts)
    app.include_router(account_router(accounts))

    async def from_phone(text: str, past: list[dict[str, str]]) -> Any:
        """A task from the person's phone goes the same way as from the chat, with the model and the manner chosen there."""
        def kept(key: str) -> str:
            try:
                return str(json.loads(ChatStore(Path(cfg.data_dir) / "chats.db").value(key) or '""')) if cfg.data_dir else ""
            except ValueError:
                return ""

        model = kept("v2.model") or next((m["id"] for m in await state["desk"]["models"]()), "")
        if not model:
            raise AccountError(400, "model", "На комп'ютері не підключено жодної моделі. Додай ключ у Налаштуваннях, Моделі")
        manner = [{"role": "system", "content": p}] if (p := kept("v2.persona")) else []
        run = await state["desk"]["start"](model, [*manner, *past, {"role": "user", "content": text}])
        return state["runs"][run["id"]]

    accounts.far.desk = Desk(from_phone, state["desk"]["cancel"], state["desk"]["answer"], screen_jpeg, screen_glance, by_hand, screen_reel, let_go)
    app.include_router(local_router(LocalData(lambda: app.state.agent, scenarios.service)))
    if cfg.data_dir:
        firstrun.take(ChatStore(Path(cfg.data_dir) / "chats.db"), firstrun.chosen_file())
    app.include_router(chats_router(cfg.data_dir))
    if ui_dir is not None and ui_dir.is_dir():
        from fastapi.staticfiles import StaticFiles

        class FreshFiles(StaticFiles):  # без цього вікно після оновлення могло показувати старі скрипти з кешу
            async def get_response(self, path: str, scope: Any) -> Any:
                response = await super().get_response(path, scope)
                response.headers["Cache-Control"] = "no-cache"
                return response

        app.mount("/ui", FreshFiles(directory=ui_dir, html=True), name="ui")

        @app.middleware("http")
        async def fresh_pages(request: Request, call_next: Any) -> Any:
            response = await call_next(request)
            if request.url.path.startswith("/ui/"):
                response.headers["Cache-Control"] = "no-cache"  # the window must not keep yesterday's design
            return response

    @app.get("/health")
    async def health() -> dict[str, Any]:
        agent = app.state.agent
        from . import full_engine

        return {"ok": True, "version": __version__, "model": cfg.model, "autonomy": agent.tools.autonomy,
                "tools": list(agent.tools.tools),
                "engine": "full" if full_engine.enabled() and full_engine._engine is not None else "classic"}

    @app.post("/chat", response_model=ChatOut)
    async def chat(body: ChatIn) -> ChatOut:
        async with lock:  # one task at a time: the agent owns the PC
            state["allow"], state["sensitive"], state["denied"] = body.allow_actions, body.allow_sensitive, []
            r = await app.state.agent.run(body.message)
            return ChatOut(answer=r.answer, plan=r.plan, actions=r.actions, attempts=r.attempts,
                           verified=r.verified, denied=list(state["denied"]))

    @app.post("/stop")
    async def stop_agent() -> dict[str, Any]:
        """Stop button: no new actions until the next request. Works while /chat is still running."""
        CONTROL.stop()
        return CONTROL.state()

    @app.get("/state")
    async def control_state() -> dict[str, Any]:
        """For the UI bar "Агент керує ПК": {"controlling": bool, "stopped": bool}."""
        return CONTROL.state()

    async def zone_now() -> Any:
        """The zone with the model that is chosen in the chat this minute."""
        service = app.state.agent.zone
        return await service.refresh() if service else None

    def may_look(service: Any, body: ZoneIn) -> Any:
        """The rectangle, or the words that say why it cannot be looked at."""
        if service is None:
            return "Зона агента недоступна (керування ПК вимкнено або немає mss/pillow)."
        if service.blocked:
            return f"Не надіслано: {service.destination()}."
        if not is_local_model(service.model_name) and not body.allow_cloud:
            return f"Потрібне підтвердження: {service.destination()}. Повтори з allow_cloud=true."
        return normalize_region(body.left, body.top, body.left + body.width, body.top + body.height, service.grabber.bounds())

    def not_seen(e: Exception) -> dict[str, Any]:
        return {"ok": False, "answer": str(e) if isinstance(e, EyesError) else f"Не вийшло: {type(e).__name__}: {str(e)[:160]}"}

    @app.get("/zone/destination")
    async def zone_destination() -> dict[str, Any]:
        zone = await zone_now()
        if zone is None:
            return {"available": False}
        return {"available": True, "destination": zone.destination(), "local": is_local_model(zone.model_name),
                "blocked": zone.blocked, "model": zone.model_name}

    @app.post("/zone")
    async def zone(body: ZoneIn) -> dict[str, Any]:
        service = await zone_now()
        from .intent import needs_the_picture

        if service is not None and not needs_the_picture(body.question):
            return {"ok": True, "chat": True, "answer": await service.talk(body.question)}
        region = may_look(service, body)
        if isinstance(region, str):
            return {"ok": False, "answer": region}
        try:
            return {"ok": True, "answer": await service.ask(region, body.question)}
        except Exception as e:  # noqa: BLE001 - no key, no network, a model without eyes
            return not_seen(e)

    @app.post("/zone/photo")
    async def zone_photo(body: ZoneIn) -> dict[str, Any]:
        """The area as a photo in the chat's folder: the window sends it with the question to the same agent as in the chat."""
        service = await zone_now()
        region = may_look(service, body)
        if isinstance(region, str):
            return {"ok": False, "answer": region}
        from skynet import pictures

        pictures.FOLDER = app.state.agent.cfg.workspace / "uploads"
        try:
            name = await asyncio.to_thread(service.photo, region)
        except Exception as e:  # noqa: BLE001 - a locked screen, a full disk
            return not_seen(e)
        path = pictures.folder() / name
        return {"ok": True, "name": name, "path": str(path), "size": path.stat().st_size}

    @app.post("/zone/text")
    async def zone_text(body: ZoneIn) -> dict[str, Any]:
        service = await zone_now()
        region = may_look(service, body)
        if isinstance(region, str):
            return {"ok": False, "answer": region}
        try:
            text = await service.read(region)
        except Exception as e:  # noqa: BLE001
            return not_seen(e)
        if not text:
            return {"ok": False, "answer": "Тексту тут не видно"}
        from .isle.shot import copy_text

        try:
            await asyncio.to_thread(copy_text, text)
        except Exception:  # noqa: BLE001 - another program holds the clipboard: the text is still shown
            return {"ok": True, "text": text, "copied": False}
        return {"ok": True, "text": text, "copied": True}

    @app.post("/zone/translate")
    async def zone_translate(body: ZoneReadIn) -> dict[str, Any]:
        """The text of the area translated in place: where each piece stands (0..1 of the area) and what it says."""
        service = await zone_now()
        region = may_look(service, body)
        if isinstance(region, str):
            return {"ok": False, "answer": region}
        try:
            items = await service.translate(region, body.to)
        except Exception as e:  # noqa: BLE001
            return not_seen(e)
        return {"ok": True, "items": items, "answer": "" if items else "Тексту тут не видно."}

    usage.configure(cfg.data_dir)

    @app.get("/account/usage")
    async def account_usage() -> dict[str, Any]:
        return usage.summary()

    @app.get("/capabilities")
    async def capabilities_get() -> dict[str, Any]:
        """What Skynet can and cannot do on this PC, and which model does what (for the window's overview)."""
        from .capabilities import capabilities

        return capabilities(app.state.agent, app.state.agent.cfg)

    @app.post("/zone/live")
    async def zone_live_start(body: ZoneLiveIn) -> dict[str, Any]:
        """Keep watching the rectangle; answers arrive on GET /zone/live/events (and on /desktop/signals)."""
        service = await zone_now()
        from .intent import needs_the_picture

        if service is not None and not needs_the_picture(body.question):  # "привіт" is a chat line, not a reason to watch the screen
            return {"ok": True, "chat": True, "running": False, "answer": await service.talk(body.question)}
        region = may_look(service, body)
        if isinstance(region, str):
            return {"ok": False, "answer": region}
        await service.start_live(region, body.question, body.interval)
        return {"ok": True, **service.live_state()}

    @app.post("/zone/live/stop")
    async def zone_live_stop() -> dict[str, Any]:
        service = app.state.agent.zone
        return {"ok": True, "stopped": bool(service and await service.stop_live())}

    @app.get("/zone/live")
    async def zone_live_state() -> dict[str, Any]:
        service = app.state.agent.zone
        return service.live_state() if service else {"running": False}

    @app.get("/zone/live/events")
    async def zone_live_events(request: Request) -> Any:
        import asyncio

        from fastapi.responses import StreamingResponse

        service = app.state.agent.zone
        q: asyncio.Queue[dict[str, Any]] = asyncio.Queue(maxsize=100)
        loop = asyncio.get_running_loop()

        def listener(ev: dict[str, Any]) -> None:
            loop.call_soon_threadsafe(lambda: q.full() or q.put_nowait(ev))

        if service is not None:
            service.subscribe(listener)

        async def stream() -> Any:
            try:
                yield f"data: {json.dumps({'type': 'zone-live', 'state': 'hello', **(service.live_state() if service else {})}, ensure_ascii=False)}\n\n"
                while not await request.is_disconnected():
                    try:
                        ev = await asyncio.wait_for(q.get(), 15)
                    except asyncio.TimeoutError:
                        yield ": ping\n\n"
                        continue
                    yield f"data: {json.dumps(ev, ensure_ascii=False)}\n\n"
            finally:
                if service is not None:
                    service.unsubscribe(listener)

        return StreamingResponse(stream(), media_type="text/event-stream", headers={"Cache-Control": "no-store"})

    @app.get("/settings")
    async def settings_get() -> dict[str, Any]:
        from .settings import SPECS

        svc = app.state.agent.settings
        return {"settings": [{"key": x.key, "label": x.label, "value": svc.current(x.key), "writable": x.writable,
                              "where": x.where, "section": x.ui_section} for x in SPECS]}

    @app.put("/settings/{key}")
    async def settings_put(key: str, body: dict[str, Any]) -> dict[str, Any]:
        ok, text = app.state.agent.settings.set(key, str(body.get("value", "")), actor="ui")  # protected keys are refused
        return {"ok": ok, "message": text}

    @app.post("/reset")
    async def reset() -> dict[str, bool]:
        app.state.agent.reset()
        return {"ok": True}

    return app


def _exit_when_parent_closes() -> None:
    """The window keeps our stdin open; when it closes (even if it crashes), the core exits too."""
    def watch() -> None:
        try:
            _wait_for_stdin_eof()
        finally:
            from .accounts.share import stop_all

            stop_all()
            os._exit(0)

    threading.Thread(target=watch, name="skynet-parent-watch", daemon=True).start()


def _wait_for_stdin_eof() -> None:
    if sys.platform != "win32":
        while sys.stdin.buffer.read(1024):
            pass
        return
    # On Windows a read that waits on the pipe holds its handle, and anything else that asks about stdin waits too:
    # loading numpy's libraries does, so the core hung on start. Look into the pipe now and then instead of waiting in it.
    import ctypes
    import msvcrt
    from ctypes import wintypes

    fd = sys.stdin.fileno()
    pipe = wintypes.HANDLE(msvcrt.get_osfhandle(fd))
    peek = ctypes.windll.kernel32.PeekNamedPipe
    waiting = wintypes.DWORD()
    while peek(pipe, None, 0, None, ctypes.byref(waiting), None):  # fails once the other end is closed
        if waiting.value:
            os.read(fd, waiting.value)
        else:
            time.sleep(0.5)


def main() -> None:
    import uvicorn

    if os.environ.get("SKYNET_EXIT_ON_STDIN_EOF") == "1":
        _exit_when_parent_closes()
    port = int(os.environ.get("SKYNET_API_PORT") or PORT)
    uvicorn.run(create_app(), host="127.0.0.1", port=port)


if __name__ == "__main__":
    main()
