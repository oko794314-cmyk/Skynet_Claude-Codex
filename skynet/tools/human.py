"""The one thing Skynet cannot do itself (sign in, register, a captcha): it waits for the person in the same run and
goes on by itself as soon as the page lets it through."""
from __future__ import annotations

from .base import FREE, Context, ToolError, section, tool

section(__name__, "web")


@tool("wait_for_user", "Вхід, реєстрація, капча, QR, код з SMS: попросити людину й ЧЕКАТИ в цьому ж завданні. Пройде в браузері "
      "Скайнета, продовжиш сам. what: що саме зробити.",
      {"what": {"type": "string", "maxLength": 300}}, ["what"], level=FREE, timeout=900)
async def wait_for_user(ctx: Context, what: str) -> str:
    from . import browser

    ask = ctx.extra.get("human")
    if ask is None:
        raise ToolError("тут нема кого чекати: скажи людині, що зробити, і закінчи")
    start = await browser.open_blocker()
    start = "" if start == "?" else start  # nothing open to watch: only the person's «готово»

    async def passed() -> bool:
        return bool(start) and await browser.open_blocker() == ""

    how = await ask(what, passed)
    if how == "no":
        raise ToolError("людина це пропустила або не відповіла: знайди інший шлях без цього або чесно скажи")
    seen = "сторінка пропустила далі" if how == "auto" else "людина каже, що зробила"
    return f"{seen}. Подивись на стан (browser_read) і продовжуй завдання з того ж місця."
