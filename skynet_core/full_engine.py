"""The new agent core (package `skynet`, moved here from Skynet_full) behind the window's chat.

The window keeps talking to the same routes (POST /runs, SSE events, approvals, cancel); this module runs the
request through `skynet.agent.Agent` and turns its events into the window's Run events:

    text       -> message.delta          step / step_done -> tool.started / tool.finished
    approve    -> approval.requested     note / route     -> agent.status
    error      -> error                  stopped / end    -> run.status

Models: "local/qwen4-35b" is the local Qwen (llama.cpp on this PC, or the laptop through the token tunnel),
"gemini/<m>" goes through Google's SDK with explicit thinking levels, and the OpenAI-compatible providers of the
window (OpenRouter, Groq, ...) through the same OpenAI-style client. Anything else stays on the classic engine.
SKYNET_ENGINE=classic switches the new core off entirely.

Secrets: keys and the tunnel token live in %APPDATA%\\Skynet\\config.json and the core .env, never in the repo,
and the core masks them in everything that goes to a model.
"""

from __future__ import annotations

import asyncio
import logging
import os
from typing import Any, Callable

log = logging.getLogger(__name__)

QWEN_PROVIDER = "qwen"
QWEN_MODEL = "local/qwen4-35b"
SKY_MODEL = "sky/1.0"

# Window provider id -> OpenAI-compatible base URL (the key comes from the provider's env var).
OPENAI_BASES = {
    "openrouter": "https://openrouter.ai/api/v1",
    "groq": "https://api.groq.com/openai/v1",
    "cerebras": "https://api.cerebras.ai/v1",
    "mistral": "https://api.mistral.ai/v1",
    "deepseek": "https://api.deepseek.com/v1",
    "xai": "https://api.x.ai/v1",
    "together": "https://api.together.xyz/v1",
    "nvidia": "https://integrate.api.nvidia.com/v1",
    "openai": "https://api.openai.com/v1",
    "github": "https://models.github.ai/inference",
    "anthropic": "https://api.anthropic.com/v1",
    "cohere": "https://api.cohere.ai/compatibility/v1",
}

LABELS = {
    "open_app": ("Відкриваю програму", "app"), "close_app": ("Закриваю програму", "app"),
    "window": ("Вікно", "window"), "list_windows": ("Дивлюсь вікна", "window"),
    "type_text": ("Друкую текст", "keyboard"), "type_here": ("Друкую текст", "keyboard"),
    "press_keys": ("Натискаю клавіші", "keyboard"), "screenshot": ("Дивлюсь на екран", "eye"),
    "show_on_screen": ("Показую на екрані", "eye"), "recall_place": ("Згадую, де це було", "eye"), "ui_elements": ("Читаю кнопки вікна", "eye"), "огляд": ("Перевіряю екран", "eye"),
    "click": ("Клікаю", "mouse"), "click_element": ("Клікаю", "mouse"), "click_sequence": ("Клікаю по черзі", "mouse"),
    "hover": ("Наводжу мишку", "mouse"), "drag": ("Перетягую", "mouse"), "scroll": ("Прокручую", "mouse"),
    "wait": ("Чекаю", "clock"), "find_files": ("Шукаю файли", "search"), "list_folder": ("Дивлюсь теку", "folder"),
    "open_path": ("Відкриваю", "file"), "read_file": ("Читаю файл", "doc"), "write_file": ("Записую файл", "doc"),
    "copy_path": ("Копіюю", "file"), "move_path": ("Переміщую", "file"), "delete_path": ("Видаляю в Кошик", "x"),
    "make_folder": ("Створюю теку", "folder"), "zip_files": ("Пакую в zip", "file"), "unzip_file": ("Розпаковую", "file"),
    "disk_space": ("Дивлюсь диски", "desktop"), "largest_files": ("Шукаю великі файли", "search"),
    "download_file": ("Завантажую файл", "globe"), "file_info": ("Дивлюсь файл", "file"),
    "web_search": ("Шукаю в інтернеті", "globe"), "fetch_page": ("Читаю сторінку", "globe"),
    "browser_open": ("Відкриваю сайт", "browser"), "browser_read": ("Читаю сайт", "browser"),
    "browser_click": ("Натискаю на сайті", "browser"), "browser_type": ("Пишу на сайті", "browser"),
    "browser_key": ("Клавіша в браузері", "browser"), "open_url": ("Відкриваю сайт", "browser"),
    "play_film": ("Вмикаю фільм", "play"), "play_youtube": ("Вмикаю YouTube", "play"),
    "video_fullscreen": ("На весь екран", "play"), "exit_fullscreen": ("Виходжу з повного екрана", "play"),
    "media_key": ("Медіа-клавіша", "music"), "set_volume": ("Гучність", "volume"), "volume_by": ("Гучність", "volume"), "brightness_by": ("Яскравість", "eye"), "audio_devices": ("Пристрої звуку", "volume"),
    "make_presentation": ("Роблю презентацію", "doc"), "make_spreadsheet": ("Роблю таблицю", "doc"),
    "make_document": ("Роблю документ", "doc"), "edit_spreadsheet": ("Змінюю таблицю", "doc"),
    "alarm": ("Будильник", "bell"), "set_reminder": ("Ставлю нагадування", "bell"), "list_reminders": ("Нагадування", "bell"),
    "cancel_reminder": ("Скасовую нагадування", "bell"), "notify": ("Сповіщення", "bell"), "note": ("Нотатки", "doc"),
    "system_info": ("Дивлюсь стан ПК", "desktop"), "processes": ("Дивлюсь процеси", "desktop"),
    "kill_process": ("Завершую програму", "x"), "power": ("Живлення ПК", "desktop"), "network_info": ("Мережа", "globe"),
    "run_command": ("Команда в терміналі", "terminal"), "clipboard": ("Буфер обміну", "doc"), "lock_pc": ("Блокую ПК", "desktop"),
    "set_brightness": ("Яскравість", "desktop"), "open_settings": ("Налаштування Windows", "desktop"),
    "find_places": ("Шукаю на карті", "search"), "play_soundcloud": ("Вмикаю SoundCloud", "play"),
    "wait_for_user": ("Потрібен ти: увійди чи зареєструйся", "shield"), "video_seek": ("Перемотую відео", "play"),
    "plan": ("План", "plan"), "find_leads": ("Шукаю клієнтів на картах", "search"),
    "message_draft": ("Набираю повідомлення", "keyboard"), "message_send": ("Надсилаю повідомлення", "keyboard"),
    "message_batch": ("Розсилка", "keyboard"), "check_messages": ("Переглядаю повідомлення", "eye"),
    "app_control": ("Керую SkyNet", "app"), "app_mode": ("Режим SkyNet", "app"), "app_settings": ("Налаштування SkyNet", "app"), "briefing": ("Збираю брифінг", "plan"), "day_plan": ("План дня", "plan"),
    "music": ("Музика", "music"), "playlist": ("Плейлисти", "music"), "watch_video": ("Дивлюсь відео", "play"), "weather": ("Погода", "globe"), "currency_rate": ("Курс НБУ", "globe"),
    "google": ("Відкриваю пошук", "globe"),
    "listen": ("Слухаю комп'ютер", "volume"), "summarize_media": ("Слухаю запис", "volume"), "recall_recording": ("Шукаю в записах", "memory"),
    "show_picture": ("Показую в чаті", "eye"), "show_links": ("Перевіряю посилання", "globe"),
    "calculate": ("Рахую", "tool"), "choose": ("Пропоную на вибір", "brain"), "my_taste": ("Згадую, що ти любиш", "memory"), "my_games": ("Дивлюсь твої ігри", "play"), "pay": ("Оплата", "card"), "remember": ("Запам'ятовую", "memory"), "forget": ("Забуваю", "memory"),
    "memory_search": ("Згадую", "memory"), "memory_read": ("Читаю пам'ять", "memory"),
    "memory_write": ("Записую в пам'ять", "memory"), "memory_list": ("Пам'ять", "memory"),
    "save_protocol": ("Зберігаю протокол", "plan"), "list_protocols": ("Протоколи", "plan"),
    "save_screenshot": ("Зберігаю скрін", "eye"), "capabilities": ("Що я вмію", "brain"), "more_tools": ("Беру інструменти", "tool"),
}
CRITICAL = {"delete_path", "power"}


def enabled() -> bool:
    return (os.environ.get("SKYNET_ENGINE") or "full").strip().lower() != "classic"


def available() -> tuple[bool, str]:
    """The new core needs its own packages (google-genai, psutil...). Missing ones are named, not hidden."""
    try:
        import skynet.agent  # noqa: F401
    except Exception as e:  # noqa: BLE001
        return False, f"{type(e).__name__}: {e}"
    return True, ""


def route(model: str) -> dict[str, Any] | None:
    """Settings for the new core for a window model id, or None when the classic engine must answer."""
    if not enabled() or "/" not in model:
        return None
    prov, name = model.split("/", 1)
    if prov in ("local", "sky", "skynet"):  # sky/1.0: Svat's own model (small Qwen hands + big Qwen brain)
        return {"chat_model": model, "task_model": model}
    if prov == "auto":  # the person's own free keys together (skynet/auto.py)
        return auto_settings()
    if prov == "gemini":
        out: dict[str, Any] = {"chat_model": name, "task_model": name}
        if os.environ.get("GEMINI_API_KEY"):
            out["gemini_key"] = os.environ["GEMINI_API_KEY"]  # the key from the window wins over an old Lab key
        return out
    if prov == "custom" and os.environ.get("SKYNET_CUSTOM_BASE_URL"):
        base, key = os.environ["SKYNET_CUSTOM_BASE_URL"], os.environ.get("SKYNET_CUSTOM_API_KEY", "")
    elif prov in OPENAI_BASES:
        from .providers import BY_ID

        p = BY_ID.get(prov)
        key = os.environ.get(p.key_env, "") if p and p.key_env else ""
        base = OPENAI_BASES[prov]
    elif prov in ("ollama", "lmstudio"):
        base = (os.environ.get("OLLAMA_API_BASE", "http://127.0.0.1:11434").rstrip("/") + "/v1" if prov == "ollama"
                else os.environ.get("LM_STUDIO_API_BASE", "http://localhost:1234/v1"))
        key = ""
    else:
        return None
    pid = "w" + "".join(ch for ch in prov if ch.isalnum())  # its own slot in the core's provider table
    from skynet import llm

    llm.PROVIDERS[pid] = (f"{pid}_key", f"{pid}_base")
    full = f"{pid}/{name}"
    return {"chat_model": full, "task_model": full, f"{pid}_key": key, f"{pid}_base": base}


def auto_settings() -> dict[str, Any]:
    from skynet import auto

    from .desktop_api import AUTO

    out: dict[str, Any] = {"gemini_key": ""}
    for pid in AUTO:
        out.update(route(f"{pid}/x") or {})
    return {**out, "chat_model": auto.LIGHT, "task_model": auto.WORK}


def label(tool: str) -> tuple[str, str]:
    from skynet import plugs

    if title := plugs.label(tool):
        return title, "tool"
    return LABELS.get(tool, (tool.replace("_", " "), "tool"))


def short_args(args: Any) -> dict[str, Any]:
    if not isinstance(args, dict):
        return {}
    return {str(k): (v[:300] + "…" if isinstance(v, str) and len(v) > 300 else v) for k, v in list(args.items())[:8]}


def full_args(args: Any) -> dict[str, Any]:
    """For the approval card: what is sent is shown whole, and a batch as one readable list."""
    if isinstance(args, dict) and isinstance(args.get("messages"), list):
        rows = [f"{i}. {m.get('to', '?')}: {m.get('text', '')}" for i, m in enumerate(args["messages"], 1) if isinstance(m, dict)]
        return {"месенджер": args.get("app", ""), f"повідомлень {len(rows)}": "\n\n".join(rows)}
    if not isinstance(args, dict):
        return {}
    return {str(k): (v[:4000] if isinstance(v, str) else v) for k, v in list(args.items())[:12]}


class Engine:
    """One agent for the window: its history follows the window's open chat."""

    def __init__(self) -> None:
        from skynet.agent import Agent

        self._helper = Agent

        self.agent = Agent()
        self.chat_key = ""  # first user message of the chat this history belongs to
        self.turns = 0
        self.started = False

    # ---- background parts of the core: warm-up, reminders, the Stop hotkey ----

    def start(self, loop: asyncio.AbstractEventLoop) -> list[asyncio.Task[Any]]:
        if self.started:
            return []
        self.started = True
        tasks: list[asyncio.Task[Any]] = []
        try:
            from skynet.tools import pc, reminders, screen, sysinfo

            screen.dpi_aware()
            from skynet.tools import base as tool_base

            from .control import CONTROL

            tool_base.SIGNAL = CONTROL.signal  # the agent's cursor, clicks and highlights reach the window's overlay
            from skynet import initiative, webbridge
            from skynet.tools import music

            from .desktop_media import now_playing

            music.NOW = now_playing
            tasks.append(asyncio.create_task(webbridge.run()))  # the person's own browser, through the extension
            tasks.append(asyncio.create_task(initiative.loop()))
            from skynet import player

            tasks.append(asyncio.create_task(player.loop()))  # which game is on, for its playlist
            from skynet import config as settings, llm as models

            tasks.append(asyncio.create_task(models.warm(settings.load())))  # the first answer does not pay for imports and handshakes
            loop.run_in_executor(None, pc.warm)  # the first «відкрий …», «тихіше» or «скріншот» is instant too

            async def fire(r: dict[str, Any]) -> None:
                title = "⏰ Нагадування" + (" (пропущене, поки Скайнет був закритий)" if r.get("missed") else "")
                await asyncio.to_thread(sysinfo.toast, title, r["text"])

            tasks.append(asyncio.create_task(reminders.loop(fire)))
        except Exception:  # noqa: BLE001 - the chat works without the extras
            log.exception("new core: background start failed")
        try:
            from skynet import config, health

            hotkey = config.load().get("stop_hotkey") or ""
            if hotkey:
                health.start_hotkey(hotkey, lambda: loop.call_soon_threadsafe(self.stop))
        except Exception:  # noqa: BLE001
            log.warning("new core: Stop hotkey not registered", exc_info=True)
        self.agent.load_checkpoint()
        return tasks

    def stop(self) -> None:
        """Stop button, Stop hotkey, mouse corner: tools stop between steps, questions are answered «no»."""
        from skynet.tools import base

        base.STOP.set()
        for aid in list(self.agent.pending):
            self.agent.answer(aid, "no")

    # ---- the window's chat -> the agent's history ----

    def follow_chat(self, messages: list[Any]) -> None:
        """The window sends its whole chat each time. A different chat (or a new one) starts a fresh history,
        seeded with the window's last text turns so the model knows what was said."""
        from skynet import pictures

        users = [m for m in messages if m.role == "user" and m.content.strip()]
        key = users[0].content.strip()[:300] if users else ""
        if key == self.chat_key and len(users) >= self.turns:
            self.turns = len(users)
            return
        self.agent.reset()
        self.agent.session_allowed = False
        hist: list[dict[str, Any]] = []
        for m in messages[:-1][-12:]:
            text = (m.content or "").strip()
            if not text or m.role not in ("user", "assistant"):
                continue
            if m.role == "user":
                hist.append({"role": "user", "text": text, "from": list(getattr(m, "images", []) or [])})
            elif hist and hist[-1]["role"] == "user":
                hist.append({"role": "assistant", "text": text, "calls": [], "provider": "window"})
        if hist and hist[-1]["role"] == "user":
            hist.pop()  # an unanswered message would leave two user turns in a row
        room = 4  # a chat opened again: its newest photos are seen again, so «а що там ще?» works
        for h in reversed(hist):
            names = h.pop("from", [])
            if names and room > 0 and (seen := pictures.for_model(names[-room:])):
                h["images"] = seen
                room -= len(seen)
                self.agent.photos = self.agent.photos or seen
        self.agent.history = hist
        self.chat_key, self.turns = key, len(users)

    @staticmethod
    def may_beside(steps: list[tuple[str, dict[str, Any]]]) -> bool:
        """A tool the person wants to be asked about waits its turn: there is one place for the question."""
        from skynet.tools.base import SAME_RULE

        return PERSON is None or not any(PERSON.rules.get(SAME_RULE.get(n, n)) in ("ask_user", "deny") for n, _ in steps)

    def choosing(self, text: str) -> bool:
        """The person may be answering the options shown last time: that is for the chat's agent."""
        from skynet.tools import choice

        offer = self.agent.choice
        return bool(offer) and choice.picked(text, offer["options"]) is not None

    async def beside(self, run: Any, steps: list[tuple[str, dict[str, Any]]], text: str = "", dialog: list[Any] | None = None, model: bool = False) -> bool:
        """Plain commands at once, with a helper of their own: a running task's chat, marks and Stop stay as they are.
        dialog: the chat, when no task runs; then it remembers the command. model: one can be asked when the command fails.
        False: nothing was done and the chat's agent should find another way."""
        import time

        from skynet import config, protocols, titles, trace, vault
        from skynet.tools import base, pc

        cfg = config.load()
        tr = trace.Trace(text or run.title)
        helper = self._helper()
        if dialog is not None:
            base.STOP.clear()  # an earlier Stop was about an earlier task
        if PERSON is not None:
            helper.rules = PERSON.rules
        helper._deadline = time.monotonic() + 30
        helper.did = []
        names: dict[str, str] = {}

        async def emit(ev: dict[str, Any]) -> None:
            name = str(ev.get("tool", ""))
            lab, icon = label(name)
            if ev.get("type") == "step":
                names[str(ev.get("id"))] = name
                run.emit("tool.started", {"label": lab, "icon": icon, "args": short_args(base.redact_any(ev.get("args") or {}))})
            elif ev.get("type") == "step_done":
                run.emit("tool.finished", {"label": lab, "icon": icon, "ok": bool(ev.get("ok")), "summary": str(ev.get("result", ""))[:1500],
                                           "args": {}, "ms": ev.get("ms"), "status": ev.get("status")})
            elif ev.get("type") == "card":
                run.emit("card", ev["card"])

        seen = tr.wrap(emit)
        await seen({"type": "route", "how": "миттєва команда"})
        ctx = base.Context(cfg=cfg, emit=seen)
        outs = []
        for name, args in steps:
            mark = pc.LAST_STEP.set(True)
            try:
                out = str(await helper.call_tool(name, args, ctx, seen, trusted=True))
            finally:
                pc.LAST_STEP.reset(mark)
            if model and dialog is not None and not outs and name in ANOTHER_WAY and out.startswith("помилка"):
                return False
            outs.append(protocols.told(name, out))
        answer = "; ".join(dict.fromkeys(outs))
        answer = answer[:1].upper() + answer[1:]
        run.emit("message.delta", {"text": answer})
        run.emit("message.completed", {"text": answer, "finish_reason": "stop"})
        if dialog is not None and sum(m.role == "user" for m in dialog) <= 1:
            run.emit("chat.title", {"title": titles.fallback(text)})
        run.status = "completed"
        run.emit("run.status", {"status": run.status})
        tr.finish(answer)

        def write_down() -> None:  # the disk may be slow (OneDrive), and nobody waits for it
            tr.save(cfg)
            if text:
                vault.log_task(text, answer, [n for n, _ in steps], cfg)

        asyncio.get_running_loop().run_in_executor(None, _quietly, write_down)
        if dialog is not None:  # «а тепер поверни»: the chat's agent knows what was done
            self.follow_chat(dialog)
            self.agent.history += [{"role": "user", "text": text}, {"role": "assistant", "text": answer, "calls": [], "provider": "quick"}]
        return True

    async def execute(self, run: Any, text: str, overrides: dict[str, Any], images: list[str] | None = None) -> None:
        """Runs one request; `run` is desktop_api.Run (emit, approvals, status). images: names of the attached photos."""
        from skynet import pictures, plugs
        from skynet.tools import base

        failed = {"err": ""}
        levels: dict[str, str] = {}
        tools_by_step: dict[str, tuple[str, dict[str, Any]]] = {}

        def on_answer(call_id: str, approved: bool, remember: bool) -> None:
            decision = "no"
            if approved:
                decision = "session" if remember and levels.get(call_id) == base.SESSION else "once"
            self.agent.answer(call_id, decision)
            run.emit("approval.resolved", {"id": call_id})

        run.on_answer = on_answer
        run.on_cancel = self.stop

        naming = None
        from skynet import llm as skynet_llm

        if self.agent.model_factory is skynet_llm.Router and self.turns <= 1:  # a new chat gets a name next to the answer
            from skynet import config, titles

            cfg = {**config.load(), **{k: v for k, v in overrides.items() if v is not None}}
            naming = asyncio.create_task(titles.make(skynet_llm.Router(cfg), cfg["chat_model"], text))

        async def emit(ev: dict[str, Any]) -> None:
            kind = ev.get("type")
            if kind == "text":
                run.emit("message.delta", {"text": ev.get("text", "")})
            elif kind == "step":
                name = str(ev.get("tool", ""))
                lab, icon = label(name)
                args = short_args(base.redact_any(ev.get("args") or {}))
                tools_by_step[str(ev.get("id"))] = (name, args)
                run.emit("tool.started", {"label": lab, "icon": icon, "args": args})
            elif kind == "step_done":
                name, args = tools_by_step.pop(str(ev.get("id")), (str(ev.get("tool", "")), {}))
                lab, icon = label(name)
                run.emit("tool.finished", {"label": lab, "icon": icon, "ok": bool(ev.get("ok")),
                                           "summary": str(ev.get("result", ""))[:1500], "args": args,
                                           "ms": ev.get("ms"), "status": ev.get("status")})
            elif kind == "approve":
                aid, name, level = str(ev["id"]), str(ev.get("tool", "")), str(ev.get("level", ""))
                levels[aid] = level
                lab, icon = label(name)
                shown = base.redact_any(ev.get("args") or {})
                run.approvals[aid] = asyncio.get_running_loop().create_future()  # the route looks it up
                if level == base.ALWAYS:
                    run.sensitive.add(aid)
                run.emit("approval.requested", {
                    "id": aid, "tool": name, "label": lab, "icon": "card" if level == base.ALWAYS else icon,
                    "risk": "critical" if name in CRITICAL else ("high" if level == base.ALWAYS else "low"),
                    "args": full_args(shown) if (own := plugs.card(name, shown)) is None else own, "always_confirm": level == base.ALWAYS})
            elif kind == "approve_done":  # the page let through: the «зроби це» card closes by itself
                aid = str(ev.get("id"))
                fut = run.approvals.get(aid)
                if fut and not fut.done():
                    fut.set_result(True)
                run.emit("approval.resolved", {"id": aid})
            elif kind == "plan":
                plan = ev.get("plan") or []
                cur = next((i for i, x in enumerate(plan) if x["state"] == "todo"), None)
                lab = f"Крок {cur + 1}/{len(plan)}: {plan[cur]['text']}" if cur is not None else "План виконано"
                run.emit("agent.status", {"label": lab[:160], "icon": "plan", "steps": [x["text"] for x in plan],
                                          "plan": plan})  # plan: [{text, state: todo|done|dropped}]
            elif kind == "card":
                run.emit("card", ev["card"])
            elif kind == "choice":
                run.emit("choice", {"question": ev["question"], "options": ev["options"]})
            elif kind in ("note", "route"):
                lab = ev.get("text") or (f"Протокол «{ev.get('name')}»" if ev.get("name") else str(ev.get("how", "")))
                if lab:
                    run.emit("agent.status", {"label": str(lab)[:160], "icon": "plan" if kind == "route" else "brain"})
            elif kind == "model":
                failed["model"] = "1"
                run.emit("agent.status", {"label": "Думаю", "icon": "brain", "model": ev.get("model")})
            elif kind == "stopped":
                failed["stopped"] = "1"
            elif kind == "error":
                failed["err"] = str(ev.get("text", "Модель не відповіла"))
                run.emit("error", {"message": failed["err"][:500]})

        if PERSON is not None:  # what the person chose in Settings applies to this run
            self.agent.rules = PERSON.rules
            overrides = {"autonomy": "ask" if PERSON.autonomy == "ask" else "auto", **overrides}
        run.emit("agent.status", {"label": "Думаю", "icon": "brain"})
        try:
            photos = await asyncio.to_thread(pictures.for_model, images) if images else []
            if len(photos) < len(images or []):
                run.emit("agent.status", {"label": "Не всі фото вдалось відкрити", "icon": "eye"})
                text += f"\n[Фото, які не відкрились: {len(images or []) - len(photos)}. Скажи про це]"
            await self.agent.handle(text, emit, overrides, photos)
            run.status = "cancelled" if failed.get("stopped") else "failed" if failed["err"] else "completed"
            if run.status == "completed":
                run.emit("message.completed", {"text": getattr(self.agent, "answer_text", ""), "finish_reason": "stop"})
                if failed.get("model"):  # done with a model: the same steps can be kept as a command that needs none
                    from .quick.recipe import RECIPES

                    recipe = RECIPES.learn(run.id, text, getattr(self.agent, "did", []))
                    if recipe:
                        run.emit("recipe", recipe)
                if naming is not None:  # the name may be ready already; a slow one does not keep the chat busy
                    try:
                        title = await asyncio.wait_for(naming, 0.6 if failed.get("model") else 0.01)
                    except asyncio.TimeoutError:
                        title = titles.fallback(text)
                    run.emit("chat.title", {"title": title})
        except asyncio.CancelledError:
            run.status = "cancelled"
        except Exception as e:  # noqa: BLE001
            run.emit("error", {"message": f"{type(e).__name__}: {str(e)[:500]}"})
            run.status = "failed"
        finally:
            if naming is not None and not naming.done():
                naming.cancel()
            run.on_answer = None
            run.on_cancel = None
            for aid, fut in run.approvals.items():
                if not fut.done():
                    fut.set_result(False)
                    self.agent.answer(aid, "no")
            run.emit("run.status", {"status": run.status})


# when one of these fails, a model may still find the way: another name of the program, another window
ANOTHER_WAY = {"open_app", "close_app", "window", "open_path"}


def _quietly(fn: Callable[[], None]) -> None:
    try:
        fn()
    except Exception:  # noqa: BLE001 - the journal never breaks a command
        log.warning("plain command: not written down", exc_info=True)


_engine: Engine | None = None
PERSON: Any = None  # the core's tool box: per-tool rules and the «ask / smart» mode (set by server.py)


def get() -> Engine | None:
    """The shared engine, or None when the new core cannot load (then the classic engine answers)."""
    global _engine
    if _engine is None:
        ok, why = available()
        if not ok:
            log.warning("new core unavailable, classic engine answers: %s", why)
            return None
        _engine = Engine()
    return _engine


# ---- the local Qwen as a provider of the window ----

def qwen_settings() -> dict[str, Any]:
    from skynet import config

    cfg = config.load()
    return {"base": str(cfg.get("local_base") or ""), "key": str(cfg.get("local_key") or ""),
            "start": str(cfg.get("local_start") or "")}


async def qwen_check(base: str, key: str) -> tuple[bool, str]:
    """Is Qwen there at this address with this token? (ok, message for the window)."""
    import httpx

    from skynet import llm

    root = base.rstrip("/").removesuffix("/v1")
    try:
        async with httpx.AsyncClient(timeout=8) as http:
            r = await http.get(f"{root}/health", headers={"Authorization": f"Bearer {key}"} if key else {})
    except httpx.HTTPError as e:
        if llm.is_remote(base):
            return False, f"Тунель не відповідає ({type(e).__name__}). Перевір адресу і що на ноуті увімкнено «вмикай телефон»"
        s = qwen_settings()
        if s["start"] and os.path.exists(s["start"]):
            return True, "Qwen зараз вимкнений: увімкнеться сам з першим повідомленням (до 1 хв)"
        return False, "Qwen не відповідає на цьому ПК: запусти Qwen ON (C:\\AI\\qwen-start.bat)"
    if r.status_code == 401:
        if not llm.is_remote(base):
            return False, "llama-server просить ключ: його немає в C:\\AI\\llama-key.txt"
        return False, upper_first(gateway_error(r, "Неправильний API-ключ"))
    if r.status_code == 429:
        return False, upper_first(gateway_error(r, "Провайдер тимчасово заблокував запити (забагато спроб). Зачекай 15 хв"))
    if r.status_code != 200:
        return False, f"Qwen відповів {r.status_code}"
    try:
        state = (r.json() or {}).get("model")
    except ValueError:
        state = None
    return True, "Qwen спить: прокинеться з першим повідомленням" if state == "sleeping" else "Qwen на зв'язку"


def upper_first(s: str) -> str:
    return s[:1].upper() + s[1:]


def gateway_error(r: Any, default: str) -> str:
    """The provider's own reason ({"error": "…"} or {"error": {"message": "…"}}): wrong / revoked key, a limit."""
    try:
        err = (r.json() or {}).get("error")
    except ValueError:
        return default
    msg = err.get("message") if isinstance(err, dict) else err
    return str(msg)[:200] if msg else default


def qwen_save(base: str | None, key: str | None) -> None:
    """Address and token go only to %APPDATA%\\Skynet\\config.json on this PC."""
    from skynet import config

    changes: dict[str, Any] = {}
    if base:
        changes["local_base"] = base.rstrip("/")
    if key is not None:
        changes["local_key"] = key
    if changes:
        config.save(changes)


def qwen_forget_remote() -> None:
    """«Відключити»: a tunnel address and its token are removed; the local setup stays as it was."""
    from skynet import config, llm

    if llm.is_remote(qwen_settings()["base"]):
        config.save({"local_base": config.DEFAULTS["local_base"], "local_key": ""})


ApproveHook = Callable[[str, bool, bool], None]
