"""A short name for a new chat («Кав'ярні у Львові»), asked from the model next to the first answer, so it costs no waiting."""
from __future__ import annotations

import asyncio
from typing import Any

PROMPT = ("Придумай коротку назву чату українською за першим повідомленням людини: 2-4 слова про суть, без лапок і крапки, "
          "не переписуй повідомлення. Відповідай лише назвою.")


def fallback(text: str) -> str:
    words = [w.strip(".,!?:;«»\"'") for w in text.split()]
    words = [w for w in words if w and w.lower() not in ("скайнет", "привіт", "будь", "ласка", "мені", "а", "і", "ну")]
    name = " ".join(words[:4])[:40]
    return name[:1].upper() + name[1:] if name else "Нова розмова"


async def make(model: Any, name: str, text: str, timeout: float = 8) -> str:
    try:
        async with asyncio.timeout(timeout):
            async for ev in model.stream(name, "minimal", PROMPT, [{"role": "user", "text": text[:600]}], []):
                if ev["type"] == "done":
                    title = " ".join(ev["turn"].text.split()).strip(" .\"'«»*#")
                    if 0 < len(title) <= 48:
                        return title
    except Exception:  # noqa: BLE001 - a name is never worth an error
        pass
    return fallback(text)
