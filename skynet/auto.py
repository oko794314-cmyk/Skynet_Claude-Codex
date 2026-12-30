"""«Авто»: one model made of the free tiers of the services whose OWN keys the person has connected.

It picks a service that fits the request (a picture, a long talk, a light question or real work), and when that one says
"limit" it goes on to the next. One key per service, never several accounts: going round a service's own limit breaks its
terms. Checked 2026-12-30: Gemini, Groq and OpenRouter give free API requests on a personal key. Not here: Mistral (its
free plan no longer includes the API), NVIDIA (tests only), Cerebras ($5 trial with a card). Skynet Free comes last, so
that the shared part of the day is spent only when the person's own limits are used up.
"""
from __future__ import annotations

import asyncio
import re
import time
from typing import Any, AsyncIterator

from . import llm
from .tools.base import STOP

LIGHT, WORK = "auto/free", "auto/work"  # what the window calls it, and what the agent switches to for a longer task
ANY = 10**9
# model: (key in the settings, name for the person, pictures at most, tokens of a request at most)
MODELS: dict[str, tuple[str, str, int, int]] = {
    "gemini-3.5-flash-lite": ("gemini_key", "Gemini", 99, ANY),
    "gemini-3.8-flash": ("gemini_key", "Gemini", 99, ANY),
    "gemini-4-hydrogen": ("gemini_key", "Gemini", 99, ANY),
    "gemini-3.1-flash-lite": ("gemini_key", "Gemini", 99, ANY),
    "wgroq/qwen/qwen3.8-27b": ("wgroq_key", "Groq", 3, 6000),  # Groq counts 8000 tokens a minute, the answer too
    "wgroq/openai/gpt-oss-120b": ("wgroq_key", "Groq", 0, 6000),
    "wopenrouter/openrouter/free": ("wopenrouter_key", "OpenRouter", 99, 60_000),  # its own router of free models
    "skynet/free": ("skynet_key", "Skynet Free", 99, 11_000),
}
ORDER = {
    "free": ["gemini-3.5-flash-lite", "wgroq/qwen/qwen3.8-27b", "gemini-3.1-flash-lite", "wgroq/openai/gpt-oss-120b",
             "gemini-3.8-flash", "gemini-4-hydrogen", "wopenrouter/openrouter/free", "skynet/free"],
    "work": ["gemini-3.8-flash", "gemini-4-hydrogen", "gemini-3.5-flash-lite", "wgroq/qwen/qwen3.8-27b",
             "wgroq/openai/gpt-oss-120b", "gemini-3.1-flash-lite", "wopenrouter/openrouter/free", "skynet/free"],
}
RESTS = (60, 600, 3600)  # a limit a minute passes soon; one that comes back again and again is the limit of the day
WAIT = 65  # when everything rests, a limit this close is waited for instead of giving up in the middle of a task

_rest: dict[tuple[str, str], tuple[float, int]] = {}  # (model, key): until when, how many times in a row


def _failed(who: tuple[str, str], said: str) -> None:
    if "зв'язку" in said:
        return  # the network, not the service
    if re.search(r"429|ліміт|50[0-4]|не відповіла", said):
        times = _rest.get(who, (0, 0))[1]
        _rest[who] = (time.monotonic() + RESTS[min(times, len(RESTS) - 1)], times + 1)
    elif re.search(r"не підходить|немає моделі|40[1-4]", said):
        _rest[who] = (time.monotonic() + RESTS[-1], len(RESTS))


def _pictures(history: list[dict[str, Any]]) -> int:
    return sum(len(m.get("images") or []) + sum(1 for r in m.get("results", []) if r.get("image")) for m in history)


def _blind(history: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """The same talk for a model without eyes. It is told so, to not invent what was in the picture."""
    out = []
    for m in history:
        if m.get("images"):
            m = {**m, "text": f"{m['text']}\n[Тут було фото, але ти його не бачиш. Скажи про це]", "images": []}
        if any(r.get("image") for r in m.get("results", [])):
            m = {**m, "results": [{k: v for k, v in r.items() if k != "image"} for r in m["results"]]}
        out.append(m)
    return out


async def stream(router: Any, kind: str, thinking: str | None, system: str, history: list[dict[str, Any]],
                 tools: list[dict[str, Any]]) -> AsyncIterator[dict[str, Any]]:
    cfg = router.cfg
    mine = [m for m in ORDER.get(kind, ORDER["free"]) if cfg.get(MODELS[m][0])]
    if not mine:
        raise llm.ModelError("«Авто» ще нема з чого вибирати. Додай безкоштовний ключ у Налаштуваннях → Моделі")
    pictures, size = _pictures(history), llm.estimate_tokens(system, history, tools)
    seeing = [m for m in mine if MODELS[m][2] >= pictures]
    # with a picture the models without eyes come last, not never: half an answer is better than none
    order = seeing + [m for m in mine if m not in seeing]
    waited, last = False, ""
    while True:
        for model in order:
            key_field, title, eyes, room = MODELS[model]
            who = (model, str(cfg[key_field]))
            if _rest.get(who, (0, 0))[0] > time.monotonic():
                continue
            talk = history if eyes >= pictures else _blind(history)
            provider, name = llm.split_model(model)
            api = router._for(provider)
            api.tries = 0  # the next service is a better second try than the same one
            if size > room:
                if provider != "skynet" or not (talk := await llm.compact_history(api, name, system, talk, tools, room) or []):
                    last = last or f"{title}: розмова завелика для безкоштовного тарифу"
                    continue
            spoke = False
            try:
                async for ev in api.stream(name, thinking, system, talk, tools):
                    if ev["type"] == "text":
                        spoke = True
                    elif ev["type"] == "done":
                        _rest.pop(who, None)
                        ev["turn"].model, ev["turn"].raw = model, None  # the next step may go to another service
                    yield ev
                return
            except llm.ModelError as e:
                if spoke or STOP.is_set():
                    raise
                last = f"{title}: {str(e)[:160]}"
                _failed(who, str(e))
                yield {"type": "retry", "reason": f"{title} зараз не може, пробую далі"}
        until = [t for m in mine if (t := _rest.get((m, str(cfg[MODELS[m][0]])), (0, 0))[0]) > time.monotonic()]
        left = min(until) - time.monotonic() if until else 0
        if len(until) < len(mine) or left > WAIT or waited:
            break
        waited = True
        yield {"type": "retry", "reason": f"Ліміт на хвилину, чекаю {int(left) + 1} с"}
        while left > 0 and not STOP.is_set():
            await asyncio.sleep(min(left, 0.5))
            left = min(until) - time.monotonic()
        if STOP.is_set():
            break
    if until and len(until) == len(mine):
        raise llm.ModelError(f"Усі безкоштовні ліміти поки вичерпані, найближчий звільниться за {max(1, round(left / 60))} хв. "
                             "Ще один ключ у Налаштуваннях → Моделі дасть більше запитів")
    raise llm.ModelError(last or "Безкоштовні моделі не відповіли")
