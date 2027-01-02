"""One interface to every model, through LiteLLM (cloud APIs and local Ollama alike)."""

from __future__ import annotations

import asyncio
import json
import os
import re
import logging
import time
from dataclasses import dataclass, field
from typing import Any, Protocol

from . import usage
from .providers import call_kwargs, expand, missing_key

log = logging.getLogger(__name__)


@dataclass
class ToolCall:
    id: str
    name: str
    arguments: dict[str, Any]


@dataclass
class Reply:
    content: str = ""
    tool_calls: list[ToolCall] = field(default_factory=list)

    def as_message(self) -> dict[str, Any]:
        """The assistant message to append to history (OpenAI format)."""
        msg: dict[str, Any] = {"role": "assistant", "content": self.content or ""}
        if self.tool_calls:
            msg["tool_calls"] = [
                {
                    "id": tc.id,
                    "type": "function",
                    "function": {"name": tc.name, "arguments": json.dumps(tc.arguments, ensure_ascii=False)},
                }
                for tc in self.tool_calls
            ]
        return msg


class ChatModel(Protocol):
    async def chat(self, messages: list[dict[str, Any]], tools: list[dict[str, Any]] | None = None) -> Reply: ...


def _parse_args(raw: Any) -> dict[str, Any]:
    if isinstance(raw, dict):
        return raw
    if not raw:
        return {}
    try:
        val = json.loads(raw)
        return val if isinstance(val, dict) else {"value": val}
    except (json.JSONDecodeError, TypeError):
        return {"_raw": str(raw)}


def _is_vision_name(model: str) -> bool:
    return any(x in model.lower() for x in ("-vl", "vision", "moondream", "llava"))


def local_context() -> int:
    try:
        return max(2048, int(os.environ.get("SKYNET_NUM_CTX") or 8192))
    except ValueError:
        return 8192


MAX_RATE_WAIT = 65.0  # seconds; a longer wait means the daily quota is gone, so move on to the next model
QUOTA_PAUSE = 600.0  # seconds to skip a model whose quota ran out, so each call is not wasted on it first
# model -> monotonic time until which it is skipped while a later model in the chain can answer
COOLDOWN: dict[str, float] = {}
OVERLOAD_WAIT = 6.0  # seconds before retrying a model that answered "overloaded / high demand"


def call_timeout(model: str) -> float:
    """Seconds one model call may take before the next model in the chain is tried (a hung provider froze tasks)."""
    local = model.startswith(("ollama/", "ollama_chat/"))
    try:
        return float(os.environ.get("SKYNET_LLM_TIMEOUT_LOCAL" if local else "SKYNET_LLM_TIMEOUT") or (300 if local else 90))
    except ValueError:
        return 300.0 if local else 90.0


def preload() -> None:
    """Import LiteLLM ahead of the first task: the import takes seconds and used to freeze the first request."""
    try:
        import litellm  # noqa: F401
    except Exception:  # noqa: BLE001 - the first real call reports a broken install
        log.warning("litellm preload failed", exc_info=True)


def retry_after(text: str) -> float | None:
    """Seconds the provider asked to wait ("retry in 22.9s", "retryDelay": "22s"), if it said."""
    m = re.search(r"retry in ([\d.]+)\s*s", text, re.IGNORECASE) or re.search(r'retryDelay"?\s*:\s*"?([\d.]+)s', text)
    return float(m.group(1)) + 1 if m else None


def short_error(e: Exception) -> str:
    """One readable line: the provider's own "message" when the error carries JSON, else the first line."""
    text = str(e)
    m = re.search(r'"message"\s*:\s*"((?:[^"\\]|\\.)*)"', text)
    if m:
        msg = m.group(1).replace("\\n", " ").replace('\\"', '"')
        if "quota" in msg.lower() or "rate" in msg.lower():
            msg = "ліміт запитів провайдера вичерпано (безкоштовний тариф). " + msg
        return f"{type(e).__name__}: {msg}"[:400]
    return (text.strip().splitlines() or [type(e).__name__])[0][:300]


class LiteLLMModel:
    """Calls the main model, then each fallback in order if it errors."""

    def __init__(self, model: str, fallbacks: list[str] | None = None, temperature: float = 0.2,
                 max_tokens: int | None = None, extra: dict[str, Any] | None = None):
        self.max_tokens = max_tokens
        self.extra = extra or {}  # small local vision models can loop forever without a cap
        self.model = expand(model)
        self.fallbacks = [expand(m) for m in fallbacks or []]
        self.temperature = temperature

    async def chat(self, messages: list[dict[str, Any]], tools: list[dict[str, Any]] | None = None) -> Reply:
        import litellm  # imported lazily: it is slow to import

        litellm.drop_params = True  # ignore params a provider does not support
        litellm.suppress_debug_info = True
        errors: list[str] = []
        chain = [self.model, *self.fallbacks]
        for i, model in enumerate(chain):
            if COOLDOWN.get(model, 0) > time.monotonic() and i < len(chain) - 1:
                errors.append(f"{model}: ліміт вичерпано, пропускаю на кілька хвилин")
                continue
            if key := missing_key(model):
                errors.append(f"{model}: немає ключа {key} у .env")
                continue
            started = time.monotonic()
            try:
                kwargs: dict[str, Any] = {**call_kwargs(model), "messages": messages, "temperature": self.temperature}
                if tools:
                    kwargs["tools"] = tools
                if self.max_tokens:
                    kwargs["max_tokens"] = self.max_tokens
                if model.startswith(("ollama/", "ollama_chat/")) and not _is_vision_name(model):
                    # Ollama's default window (4096) silently cuts off instructions and tools: the model then "forgets"
                    kwargs["num_ctx"] = local_context()
                if self.extra and model.startswith(("ollama/", "ollama_chat/")):
                    kwargs.update(self.extra)
                limit = call_timeout(model)
                kwargs["timeout"] = limit

                async def complete() -> Any:
                    return await asyncio.wait_for(litellm.acompletion(**kwargs), limit + 5)

                try:
                    resp = await complete()
                except litellm.RateLimitError as e:
                    # free tiers allow only a few requests a minute; wait as long as the provider asks, once
                    wait = retry_after(str(e))
                    if wait is None or wait > MAX_RATE_WAIT:
                        COOLDOWN[model] = time.monotonic() + min(wait or QUOTA_PAUSE, 3600.0)
                        raise
                    log.info("model %s rate-limited, waiting %.0f s", model, wait)
                    await asyncio.sleep(wait)
                    resp = await complete()
                except litellm.ServiceUnavailableError:
                    # "high demand" spikes on free models pass in seconds: one short retry before the next model
                    await asyncio.sleep(OVERLOAD_WAIT)
                    resp = await complete()
                COOLDOWN.pop(model, None)
                log.info("model %s answered in %.1f s", model, time.monotonic() - started)
                usage.record(model, getattr(resp, "usage", None))
                msg = resp.choices[0].message
                calls = [
                    ToolCall(id=tc.id or f"call_{i}", name=tc.function.name, arguments=_parse_args(tc.function.arguments))
                    for i, tc in enumerate(getattr(msg, "tool_calls", None) or [])
                ]
                return Reply(content=msg.content or "", tool_calls=calls)
            except asyncio.TimeoutError:
                log.warning("model %s timed out", model)
                errors.append(f"{model}: не відповіла за {call_timeout(model):.0f} с")
            except Exception as e:  # noqa: BLE001 - any provider error moves on to the next model
                first_line = short_error(e)
                log.warning("model %s failed: %s", model, first_line)
                errors.append(f"{model}: {first_line}")
        raise RuntimeError("Жодна модель не відповіла:\n" + "\n".join(errors))
