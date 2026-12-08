"""Telegram bot: talk to Skynet from your phone, get reminders there.

1. Create a bot with @BotFather, put the token in .env as TELEGRAM_BOT_TOKEN.
2. Run telegram.bat and write /start to the bot: it replies with your user id.
3. Put the id in .env as TELEGRAM_ALLOWED_USERS and restart. Everyone else is ignored.

    python -m skynet_core.telegram
"""

from __future__ import annotations

import asyncio
import logging
import os
from typing import Any

import httpx

from .config import Config
from .session import make_scheduler, open_agent

log = logging.getLogger(__name__)
API = "https://api.telegram.org/bot{token}/{method}"
YES = {"так", "т", "yes", "y", "да", "+", "ок", "ok", "дозволяю"}


def allowed_users() -> set[int]:
    raw = os.environ.get("TELEGRAM_ALLOWED_USERS", "")
    return {int(x) for x in raw.replace(";", ",").split(",") if x.strip().lstrip("-").isdigit()}


async def send(client: httpx.AsyncClient, token: str, chat_id: int, text: str) -> None:
    for i in range(0, max(len(text), 1), 4000):  # Telegram limit is 4096 chars
        await client.post(API.format(token=token, method="sendMessage"),
                          json={"chat_id": chat_id, "text": text[i : i + 4000] or "…"})


def telegram_notifier(token: str | None = None, users: set[int] | None = None):
    """Notifier for reminders that sends to every allowed user. None if Telegram is not configured."""
    token = token or os.environ.get("TELEGRAM_BOT_TOKEN", "")
    users = users if users is not None else allowed_users()
    if not token or not users:
        return None

    async def notify(message: str) -> None:
        async with httpx.AsyncClient(timeout=20) as client:
            for uid in users:
                await send(client, token, uid, message)

    return notify


class Bot:
    def __init__(self, token: str, users: set[int], client: httpx.AsyncClient):
        self.token = token
        self.users = users
        self.client = client
        self.offset = 0
        self.inbox: asyncio.Queue[tuple[int, str]] = asyncio.Queue()
        self.waiting_answer: dict[int, asyncio.Future[str]] = {}
        self.current_chat: int | None = None

    async def call(self, method: str, **params: Any) -> Any:
        r = await self.client.post(API.format(token=self.token, method=method), json=params, timeout=70)
        data = r.json()
        if not data.get("ok"):
            raise RuntimeError(data.get("description", "Telegram error"))
        return data["result"]

    async def say(self, chat_id: int, text: str) -> None:
        await send(self.client, self.token, chat_id, text)

    async def poll(self) -> None:
        """Reads updates forever. Answers to permission questions go to the waiting future, the rest to inbox."""
        while True:
            try:
                updates = await self.call("getUpdates", offset=self.offset, timeout=50)
            except Exception as e:  # noqa: BLE001 - network hiccup: wait and retry
                log.warning("getUpdates failed: %s", e)
                await asyncio.sleep(5)
                continue
            for u in updates:
                self.offset = u["update_id"] + 1
                msg = u.get("message") or {}
                text = (msg.get("text") or "").strip()
                user = (msg.get("from") or {}).get("id")
                chat = (msg.get("chat") or {}).get("id")
                if not text or user is None:
                    continue
                if user not in self.users and self.claim(user, text):
                    await self.say(chat, "Готово: тепер я твій Скайнет. Пиши задачу, я виконаю її на твоєму ПК.")
                    continue
                if user not in self.users:
                    await self.say(chat, f"Я приватний асистент. Твій Telegram id: {user}\n"
                                         "Якщо це твій Скайнет, впиши його в .env як TELEGRAM_ALLOWED_USERS і перезапусти.")
                    continue
                fut = self.waiting_answer.pop(chat, None)
                if fut and not fut.done():
                    fut.set_result(text)
                else:
                    await self.inbox.put((chat, text))

    def claim(self, user: int, text: str) -> bool:
        """The window shows a one-time code; "/start <code>" from the person makes them the owner (saved to .env)."""
        code = os.environ.get("SKYNET_TELEGRAM_CLAIM_CODE", "").strip()
        if not code or text.strip() != f"/start {code}":
            return False
        self.users.add(user)
        os.environ["SKYNET_TELEGRAM_CLAIM_CODE"] = ""
        try:
            from .desktop_api import save_env

            save_env("TELEGRAM_ALLOWED_USERS", ",".join(str(u) for u in sorted(self.users)))
            save_env("SKYNET_TELEGRAM_CLAIM_CODE", None)
        except Exception:  # noqa: BLE001 - still works for this run
            log.exception("could not save the Telegram owner")
        return True

    async def confirm(self, description: str) -> bool:
        chat = self.current_chat
        if chat is None:
            return False
        fut: asyncio.Future[str] = asyncio.get_running_loop().create_future()
        self.waiting_answer[chat] = fut
        await self.say(chat, f"🔐 Потрібен дозвіл:\n{description}\n\nВідповідай «так» або «ні».")
        try:
            answer = await asyncio.wait_for(fut, timeout=300)
        except asyncio.TimeoutError:
            self.waiting_answer.pop(chat, None)
            await self.say(chat, "Час на відповідь минув, вважаю що ні.")
            return False
        return answer.strip().lower() in YES


async def run_bot() -> None:
    cfg = Config.load()
    token = os.environ.get("TELEGRAM_BOT_TOKEN", "")
    if not token:
        raise SystemExit("Немає TELEGRAM_BOT_TOKEN у .env. Створи бота в @BotFather і впиши токен.")
    users = allowed_users()
    async with httpx.AsyncClient() as client:
        bot = Bot(token, users, client)
        me = await bot.call("getMe")
        print(f"Telegram-бот @{me['username']} працює. Дозволені користувачі: {users or 'ще нікого (напиши боту /start)'}")
        progress: list[str] = []

        def on_event(kind: str, data: Any) -> None:
            if kind == "plan":
                progress.append("План:\n" + "\n".join(f"{i}. {s}" for i, s in enumerate(data, 1)))
            elif kind == "tool_call":
                progress.append(f"→ {data['name']}")

        async with open_agent(cfg, confirm=bot.confirm, on_event=on_event, channel="telegram") as (agent, _mcp):
            notifier = telegram_notifier(token, users)
            scheduler = make_scheduler(agent, [notifier] if notifier else [])
            if scheduler:
                scheduler.start()
            poller = asyncio.create_task(bot.poll())
            try:
                while True:
                    chat, text = await bot.inbox.get()
                    if text in ("/start", "/help"):
                        await bot.say(chat, "Я Скайнет. Пиши задачу, я виконаю її на твоєму ПК.\n/reset очистити контекст\n/memory що я пам'ятаю")
                        continue
                    if text == "/reset":
                        agent.reset()
                        await bot.say(chat, "Контекст очищено. Факти й нагадування лишились.")
                        continue
                    if text == "/memory":
                        facts = agent.memory.facts(100) if agent.memory else []
                        await bot.say(chat, "\n".join(f"[{f['id']}] {f['text']}" for f in facts) or "Поки нічого.")
                        continue
                    bot.current_chat = chat
                    progress.clear()
                    await bot.call("sendChatAction", chat_id=chat, action="typing")
                    try:
                        result = await agent.run(text)
                        steps = "\n".join(progress[-12:])
                        await bot.say(chat, (steps + "\n\n" if steps else "") + result.answer)
                    except Exception as e:  # noqa: BLE001
                        await bot.say(chat, f"Помилка: {e}")
            finally:
                poller.cancel()
                if scheduler:
                    await scheduler.stop()


def main() -> None:
    logging.basicConfig(level=logging.WARNING)
    try:
        asyncio.run(run_bot())
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
