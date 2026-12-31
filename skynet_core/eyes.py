"""One look at a picture by the model that is chosen in the chat: the text of an area, its translation, the live watch.
A question about the screen does not come here, it goes to the chat's own agent (desktop/ui/zone.js)."""

from __future__ import annotations

import base64
from typing import Any, Awaitable, Callable

from .ears import notes
from .llm import Reply


class EyesError(Exception):
    """Said to the person as it is."""


class ChatEyes:
    """A ChatModel over the model of the chat. The choice is read before every look, so a change applies at once."""

    def __init__(self, chosen: Callable[[], str], listed: Callable[[], Awaitable[list[dict[str, Any]]]],
                 extra: Callable[[str], Awaitable[dict[str, Any]]]) -> None:
        self.chosen, self.listed, self.extra = chosen, listed, extra
        self.name = ""

    async def refresh(self) -> str:
        self.name = self.chosen() or next((m["id"] for m in await self.listed()), "")  # the same default as the window's
        return self.name

    async def chat(self, messages: list[dict[str, Any]], tools: list[dict[str, Any]] | None = None) -> Reply:
        from skynet import llm

        name = await self.refresh()
        if not name:
            raise EyesError("Не підключено жодної моделі. Додай ключ у Налаштуваннях → Моделі")
        text, images = "", []
        for part in messages[-1]["content"]:
            if part["type"] == "text":
                text += part["text"]
            else:
                images.append(base64.b64decode(part["image_url"]["url"].split(",", 1)[1]))
        cfg = {**notes.settings(name), **await self.extra(name)}
        try:
            return Reply(content=await notes.ask(cfg, "Ти уважно дивишся на картинку й робиш рівно те, про що просять.", text, images=images))
        except llm.ModelError as e:
            if llm.rejects_images(str(e)):
                raise EyesError(f"Модель {name.split('/')[-1]} не бачить картинок. Обери в чаті іншу, наприклад Gemini") from None
            raise EyesError(f"Модель не відповіла: {str(e)[:160]}") from None
        except RuntimeError as e:
            raise EyesError(str(e)[:1].upper() + str(e)[1:]) from None
