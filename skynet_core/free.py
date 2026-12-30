"""Skynet Free: the model every account has without a key and without choosing one (server: deploy/free).

The device proves the account and the hardware once, gets a ticket for some hours, and the ticket is the API key.
No provider key is in the program. The address comes with the program (`free` in accounts/home.json); while it is empty,
nothing about Skynet Free is shown.
"""

from __future__ import annotations

import asyncio
import time
from typing import Any

from .accounts.fire import HARDWARE, home_config
from .accounts.store import AccountError

ID = "skynet"
MODEL = "skynet/free"
NAME = "Skynet Free"


class Free:
    def __init__(self, accounts: Any) -> None:
        self.accounts = accounts  # accounts.client.AccountClient
        self.held: tuple[str, str, float] = ("", "", 0.0)  # account, ticket, until

    @property
    def address(self) -> str:
        return str(home_config().get("free", "")).rstrip("/")

    async def ask(self) -> dict[str, Any]:
        fire = await self.accounts.firebase()
        if fire is None or fire.url != home_config().get("url") or not fire.state.get("acc"):
            raise AccountError(400, "signin", "Безкоштовна модель працює з акаунтом Скайнета. Увійди в акаунт")
        acc = fire.state["acc"]
        proof = await asyncio.to_thread(HARDWARE.prove, f"skynet|free|{acc}|", round(fire.now() * 1000))
        r = await fire._send("POST", f"{self.address}/ticket", json={"acc": acc, "token": await fire.token(fire.state), "hw": proof})
        try:
            data = r.json()
            if r.status_code == 200:
                self.held = (acc, data["ticket"], time.time() + 11 * 3600)  # an hour less than the server gives
                return data
            said = data["error"]
            raise AccountError(400, str(said["code"]), str(said["message"]))
        except (ValueError, KeyError, TypeError):
            raise AccountError(502, "offline", "Безкоштовна модель не відповідає. Спробуй пізніше") from None

    async def settings(self) -> dict[str, Any]:
        """What the agent needs for one run. Another account signed in means another ticket."""
        fire = await self.accounts.firebase()
        acc, ticket, until = self.held
        if not ticket or until < time.time() or fire is None or fire.state.get("acc") != acc:
            ticket = (await self.ask())["ticket"]
        return {"skynet_key": ticket, "skynet_base": f"{self.address}/v1", "chat_model": MODEL, "task_model": MODEL}

    def model(self) -> dict[str, Any]:
        return {"id": MODEL, "provider": ID, "name": NAME, "context_window": 24000, "reasoning": False,
                "reasoning_levels": [], "tool_calling": True, "vision": True}

    async def entry(self) -> dict[str, Any]:
        """The row in Settings: how much of today's share is left, or what is missing."""
        try:
            left = (await asyncio.wait_for(self.ask(), 8))["left"]
            on, note = True, f"для кожного акаунта, лишилось {left}% на сьогодні" if left else "частку на сьогодні використано, нова о 00:00 UTC"
        except AccountError as exc:
            on, note = False, exc.message
        except asyncio.TimeoutError:
            on, note = False, "Безкоштовна модель не відповідає. Спробуй пізніше"
        return {"id": ID, "name": NAME, "connected": on, "key_required": False, "base_url": "", "free": True, "builtin": True, "note": note}
