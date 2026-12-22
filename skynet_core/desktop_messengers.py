"""'Месенджери' in the window: connect a Telegram bot and run it next to the core.

The bot is the core's own Telegram bot (telegram.py): it talks only to its owner, and every action that needs
permission is asked in the chat. The owner is set with a one-time code shown in the window ("/start 1234"),
so a stranger who finds the bot cannot take it over.
"""

from __future__ import annotations

import os
import secrets
import subprocess
import sys
import tempfile
from pathlib import Path
from typing import Any, Callable

import httpx
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from .config import CORE_DIR


class TokenIn(BaseModel):
    token: str = Field(min_length=10, max_length=200)


class TelegramProcess:
    def __init__(self) -> None:
        self.proc: subprocess.Popen[bytes] | None = None
        self.bot = ""

    def running(self) -> bool:
        return self.proc is not None and self.proc.poll() is None

    def start(self) -> None:
        self.stop()
        log = open(Path(tempfile.gettempdir()) / "skynet-telegram.log", "ab")  # noqa: SIM115 - lives with the process
        flags = 0x08000000 if sys.platform == "win32" else 0  # CREATE_NO_WINDOW
        self.proc = subprocess.Popen([sys.executable, "-m", "skynet_core.telegram"], cwd=str(CORE_DIR), env=dict(os.environ),
                                     stdin=subprocess.DEVNULL, stdout=log, stderr=log, creationflags=flags)

    def stop(self) -> None:
        if self.proc is not None and self.proc.poll() is None:
            self.proc.terminate()
            try:
                self.proc.wait(5)
            except subprocess.TimeoutExpired:
                self.proc.kill()
        self.proc = None


async def bot_name(token: str) -> str:
    async with httpx.AsyncClient(timeout=15) as c:
        r = await c.get(f"https://api.telegram.org/bot{token}/getMe")
    data = r.json() if r.headers.get("content-type", "").startswith("application/json") else {}
    if not data.get("ok"):
        raise ValueError("Telegram не прийняв токен: перевір, що скопіював його з @BotFather повністю")
    return str(data["result"].get("username", ""))


def messenger_router(save_env: Callable[[str, str | None], None]) -> tuple[APIRouter, TelegramProcess]:
    router = APIRouter()
    tg = TelegramProcess()

    def status() -> dict[str, Any]:
        connected = bool(os.environ.get("TELEGRAM_BOT_TOKEN")) and tg.running()
        bot = tg.bot
        code = os.environ.get("SKYNET_TELEGRAM_CLAIM_CODE", "")
        if connected and code and not os.environ.get("TELEGRAM_ALLOWED_USERS"):
            bot = f"{bot} — напиши боту: /start {code}"
        return {"connected": connected, "bot": bot}

    @router.get("/integrations/telegram")
    async def telegram_status() -> dict[str, Any]:
        if not tg.running() and os.environ.get("TELEGRAM_BOT_TOKEN") and not tg.bot:
            try:  # token saved earlier: bring the bot back with the core
                tg.bot = await bot_name(os.environ["TELEGRAM_BOT_TOKEN"])
                tg.start()
            except Exception:  # noqa: BLE001 - offline or the token was revoked
                pass
        return status()

    @router.put("/integrations/telegram")
    async def telegram_connect(body: TokenIn) -> dict[str, Any]:
        token = body.token.strip()
        try:
            name = await bot_name(token)
        except ValueError as e:
            raise HTTPException(400, {"message": str(e)}) from None
        except httpx.HTTPError:
            raise HTTPException(400, {"message": "Немає зв'язку з Telegram"}) from None
        save_env("TELEGRAM_BOT_TOKEN", token)
        if not os.environ.get("TELEGRAM_ALLOWED_USERS"):
            save_env("SKYNET_TELEGRAM_CLAIM_CODE", f"{secrets.randbelow(9000) + 1000}")
        tg.bot = name
        tg.start()
        return status()

    @router.delete("/integrations/telegram")
    async def telegram_disconnect() -> dict[str, Any]:
        tg.stop()
        tg.bot = ""
        save_env("TELEGRAM_BOT_TOKEN", None)
        save_env("SKYNET_TELEGRAM_CLAIM_CODE", None)
        return {"connected": False}

    @router.get("/integrations/discord")
    async def discord_status() -> dict[str, Any]:
        return {"connected": False, "bot": ""}

    @router.put("/integrations/discord")
    async def discord_connect() -> None:
        raise HTTPException(400, {"message": "Discord у цьому ядрі ще не підключається; Telegram уже працює"})

    @router.get("/integrations/github")
    async def github_status() -> dict[str, Any]:
        return {"connected": False, "login": ""}

    @router.put("/integrations/github")
    async def github_connect() -> None:
        raise HTTPException(400, {"message": "GitHub у цьому ядрі ще не підключається"})

    @router.get("/inbox")
    async def inbox() -> list[Any]:
        return []  # chats go through the bot itself; the window's inbox widget stays empty for now

    return router, tg
