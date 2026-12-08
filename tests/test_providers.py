from __future__ import annotations

import asyncio

import litellm
import pytest

from skynet_core.llm import LiteLLMModel
from skynet_core.providers import BY_ID, PROVIDERS, call_kwargs, expand, missing_key


def test_every_provider_prefix_is_known_to_litellm():
    known = {str(getattr(p, "value", p)) for p in litellm.provider_list}
    for p in PROVIDERS:
        if p.id != "custom":
            assert p.prefix in known, p.id


def test_expand_and_keys(monkeypatch):
    assert expand("groq") == "groq/llama-3.3-70b-versatile"
    assert expand("openrouter") == "openrouter/google/gemini-3.5-flash"
    assert expand("cerebras/qwen-3-32b") == "cerebras/qwen-3-32b"
    monkeypatch.delenv("CEREBRAS_API_KEY", raising=False)
    assert missing_key("cerebras/x") == "CEREBRAS_API_KEY"
    monkeypatch.setenv("CEREBRAS_API_KEY", "k")
    assert missing_key("cerebras/x") is None
    assert missing_key("ollama_chat/qwen3:4b") is None
    assert {"openrouter", "cerebras", "groq", "deepseek", "mistral", "anthropic", "openai", "custom"} <= set(BY_ID)


def test_custom_openai_compatible(monkeypatch):
    monkeypatch.delenv("SKYNET_CUSTOM_BASE_URL", raising=False)
    with pytest.raises(ValueError):
        call_kwargs("custom/my-model")
    monkeypatch.setenv("SKYNET_CUSTOM_BASE_URL", "http://localhost:8000/v1")
    kw = call_kwargs("custom/my-model")
    assert kw["model"] == "openai/my-model" and kw["api_base"] == "http://localhost:8000/v1"


def test_skips_models_without_key_and_falls_back(monkeypatch):
    monkeypatch.delenv("GROQ_API_KEY", raising=False)
    seen: list[str] = []

    async def fake(**kw):
        seen.append(kw["model"])
        return _resp("ок")

    monkeypatch.setattr(litellm, "acompletion", fake)
    m = LiteLLMModel("groq", ["ollama"])
    r = asyncio.run(m.chat([{"role": "user", "content": "hi"}]))
    assert r.content == "ок" and seen == ["ollama_chat/qwen3:4b"]


def test_all_failing_reports_each(monkeypatch):
    monkeypatch.delenv("GROQ_API_KEY", raising=False)
    monkeypatch.delenv("DEEPSEEK_API_KEY", raising=False)
    with pytest.raises(RuntimeError) as e:
        asyncio.run(LiteLLMModel("groq", ["deepseek"]).chat([{"role": "user", "content": "hi"}]))
    assert "GROQ_API_KEY" in str(e.value) and "DEEPSEEK_API_KEY" in str(e.value)


def _resp(text: str):
    return litellm.ModelResponse(choices=[{"message": {"role": "assistant", "content": text}}])


def test_model_with_spent_quota_is_skipped_for_a_while(monkeypatch):
    from skynet_core import llm

    monkeypatch.setenv("GEMINI_API_KEY", "x")
    monkeypatch.setattr(llm, "COOLDOWN", {})
    seen: list[str] = []

    async def fake(**kw):
        seen.append(kw["model"])
        if kw["model"] == "gemini/main":
            raise litellm.RateLimitError("quota exceeded for the day", llm_provider="gemini", model="main")
        return _resp("ок")

    monkeypatch.setattr(litellm, "acompletion", fake)
    m = LiteLLMModel("gemini/main", ["gemini/lite"])
    for _ in range(3):
        assert asyncio.run(m.chat([{"role": "user", "content": "hi"}])).content == "ок"
    assert seen == ["gemini/main", "gemini/lite", "gemini/lite", "gemini/lite"]
