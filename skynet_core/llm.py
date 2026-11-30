"""One interface to every model, through LiteLLM (cloud APIs and local Ollama alike)."""

from __future__ import annotations

import json
import logging
from dataclasses import dataclass, field
from typing import Any, Protocol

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


class LiteLLMModel:
    """Calls the main model, then each fallback in order if it errors."""

    def __init__(self, model: str, fallbacks: list[str] | None = None, temperature: float = 0.2):
        self.model = expand(model)
        self.fallbacks = [expand(m) for m in fallbacks or []]
        self.temperature = temperature

    async def chat(self, messages: list[dict[str, Any]], tools: list[dict[str, Any]] | None = None) -> Reply:
        import litellm  # imported lazily: it is slow to import

        litellm.drop_params = True  # ignore params a provider does not support
        litellm.suppress_debug_info = True
        errors: list[str] = []
        for model in [self.model, *self.fallbacks]:
            if key := missing_key(model):
                errors.append(f"{model}: немає ключа {key} у .env")
                continue
            try:
                kwargs: dict[str, Any] = {**call_kwargs(model), "messages": messages, "temperature": self.temperature}
                if tools:
                    kwargs["tools"] = tools
                resp = await litellm.acompletion(**kwargs)
                msg = resp.choices[0].message
                calls = [
                    ToolCall(id=tc.id or f"call_{i}", name=tc.function.name, arguments=_parse_args(tc.function.arguments))
                    for i, tc in enumerate(getattr(msg, "tool_calls", None) or [])
                ]
                return Reply(content=msg.content or "", tool_calls=calls)
            except Exception as e:  # noqa: BLE001 - any provider error moves on to the next model
                first_line = (str(e).strip().splitlines() or [type(e).__name__])[0][:300]
                log.warning("model %s failed: %s", model, first_line)
                errors.append(f"{model}: {first_line}")
        raise RuntimeError("Жодна модель не відповіла:\n" + "\n".join(errors))
