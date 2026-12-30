"""Catalogue of model providers. Any LiteLLM model string works; these are shortcuts with sane defaults.

Names of default models change often: if one stops working, pick another on the provider's site
and set it with  /model provider/model-name  or SKYNET_MODEL in .env.
"""

from __future__ import annotations

import os
from dataclasses import dataclass
from typing import Any


@dataclass(frozen=True)
class Provider:
    id: str            # shortcut used in /model <id>
    title: str
    prefix: str        # LiteLLM prefix: "<prefix>/<model>"
    default_model: str
    key_env: str = ""  # env var with the API key; "" means no key needed
    free: bool = False
    url: str = ""      # where to get a key / download
    note: str = ""


PROVIDERS: list[Provider] = [
    Provider("gemini", "Google Gemini", "gemini", "gemini-3.5-flash", "GEMINI_API_KEY", True,
             "https://aistudio.google.com/apikey", "найбільший ліміт. Поза ЄС Google може вчити моделі на розмовах"),
    Provider("openrouter", "OpenRouter (сотні моделей)", "openrouter", "google/gemini-3.5-flash", "OPENROUTER_API_KEY", True,
             "https://openrouter.ai/keys", "безкоштовно 50 запитів на день"),
    Provider("cerebras", "Cerebras (дуже швидко)", "cerebras", "gpt-oss-120b", "CEREBRAS_API_KEY", False,
             "https://cloud.cerebras.ai", "пробні $5 на 30 днів, потрібна картка"),
    Provider("groq", "Groq (дуже швидко)", "groq", "openai/gpt-oss-120b", "GROQ_API_KEY", True,
             "https://console.groq.com/keys", "дуже швидко, 100 запитів на день на кожну модель"),
    Provider("mistral", "Mistral", "mistral", "mistral-large-latest", "MISTRAL_API_KEY", False,
             "https://console.mistral.ai/api-keys", "ключ працює лише з платним планом"),
    Provider("github", "GitHub Models", "github", "gpt-4o-mini", "GITHUB_API_KEY", True,
             "https://github.com/settings/tokens", "звичайний GitHub-токен"),
    Provider("nvidia", "NVIDIA NIM", "nvidia_nim", "meta/llama-3.3-70b-instruct", "NVIDIA_NIM_API_KEY", True,
             "https://build.nvidia.com"),
    Provider("deepseek", "DeepSeek", "deepseek", "deepseek-chat", "DEEPSEEK_API_KEY", False,
             "https://platform.deepseek.com/api_keys", "дуже дешево"),
    Provider("anthropic", "Anthropic Claude", "anthropic", "claude-sonnet-5-5", "ANTHROPIC_API_KEY", False,
             "https://console.anthropic.com/settings/keys"),
    Provider("openai", "OpenAI", "openai", "gpt-4.1-mini", "OPENAI_API_KEY", False,
             "https://platform.openai.com/api-keys"),
    Provider("perplexity", "Perplexity (пошук з джерелами)", "perplexity", "sonar", "PERPLEXITY_API_KEY", False,
             "https://www.perplexity.ai/account/api/keys",
             "цей ключ також перемикає пошук Скайнета на Perplexity (web_search і ask_perplexity)"),
    Provider("xai", "xAI Grok", "xai", "grok-4", "XAI_API_KEY", False, "https://console.x.ai"),
    Provider("together", "Together AI", "together_ai", "meta-llama/Llama-3.3-70B-Instruct-Turbo", "TOGETHERAI_API_KEY", False,
             "https://api.together.ai/settings/api-keys"),
    Provider("cohere", "Cohere", "cohere_chat", "command-a-03-2025", "COHERE_API_KEY", True,
             "https://dashboard.cohere.com/api-keys", "пробний ключ безкоштовний"),
    Provider("ollama", "Ollama (локально)", "ollama_chat", "qwen3:4b", "", True,
             "https://ollama.com/download", "для 4 ГБ відеокарти: qwen3:4b, llama3.2:3b"),
    Provider("lmstudio", "LM Studio (локально)", "lm_studio", "local-model", "", True,
             "https://lmstudio.ai", "запусти сервер у LM Studio; адреса в LM_STUDIO_API_BASE"),
    Provider("custom", "Будь-який OpenAI-сумісний", "custom", "model", "SKYNET_CUSTOM_API_KEY", False, "",
             "адреса в SKYNET_CUSTOM_BASE_URL"),
]

BY_ID = {p.id: p for p in PROVIDERS}
BY_PREFIX = {p.prefix: p for p in PROVIDERS}


def provider_of(model: str) -> Provider | None:
    return BY_PREFIX.get(model.split("/", 1)[0])


def expand(model: str) -> str:
    """'groq' -> 'groq/openai/gpt-oss-120b'; full model strings pass through unchanged."""
    p = BY_ID.get(model.strip().lower())
    return f"{p.prefix}/{p.default_model}" if p else model.strip()


def has_key(p: Provider) -> bool:
    return not p.key_env or bool(os.environ.get(p.key_env)) or (p.id == "custom" and bool(os.environ.get("SKYNET_CUSTOM_BASE_URL")))


def missing_key(model: str) -> str | None:
    """Name of the env var that must be set for this model, or None if it is ready to try."""
    p = provider_of(model)
    if p is None or not p.key_env or p.id == "custom":
        return None
    return None if os.environ.get(p.key_env) else p.key_env


def call_kwargs(model: str) -> dict[str, Any]:
    """LiteLLM arguments for a model string, handling the generic OpenAI-compatible 'custom/' prefix."""
    if model.startswith("custom/"):
        base = os.environ.get("SKYNET_CUSTOM_BASE_URL", "")
        if not base:
            raise ValueError("для custom/ моделі вкажи SKYNET_CUSTOM_BASE_URL у .env")
        return {"model": "openai/" + model.split("/", 1)[1], "api_base": base,
                "api_key": os.environ.get("SKYNET_CUSTOM_API_KEY") or "none"}
    if model.startswith("openrouter/"):
        return {"model": model, "extra_headers": {"X-Title": "Skynet"}}
    return {"model": model}
