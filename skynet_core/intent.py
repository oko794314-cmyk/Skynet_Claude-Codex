"""Cheap, model-free guesses about what a message is, so that small talk never starts tools or the screen.

Small local models (qwen3:4b, a 2B vision model) are bad at deciding "is this a task?": a plain "привіт" in the
agent zone used to make the vision model describe the screen. These checks run before any model call."""

from __future__ import annotations

import re

_GREETING = re.compile(
    r"^(прив(іт|ет)(ик)?|хай|хеллоу|hello|hi|hey|йо|добр(ий|ого|ої)\s+(день|ранок|ранку|вечір|вечора|ночі|ніч)|"
    r"доброго\s+дня|здоров(енькі|о)?(\s+були)?|салют|вітаю|дякую|дякс|спасибі|спс|thanks?|thx|"
    r"бувай|па(-па)?|до\s+побачення|на\s+добраніч|добраніч|"
    r"як\s+(ти|справи|ся\s+маєш|життя)|що\s+нового|хто\s+ти|ти\s+хто|як\s+тебе\s+звати)"
    r"[\s!?.,)(:;\-]*(скайнет|skynet|друже|бро)?[\s!?.,)(:;\-]*$",
    re.IGNORECASE,
)

# words that mean "look at the picture" even in a short message
_SCREEN_WORDS = re.compile(
    r"екран|зон[аіуи]|бачиш|подивись|глянь|що\s+тут|що\s+там|тут|це|цьому|цій|на\s+фото|картинк|зображен|"
    r"переклад|перепиши|прочитай|текст|помилк|кнопк|вікн|screen|look|see|this|here",
    re.IGNORECASE,
)

_CAPABILITY_Q = re.compile(r"що\s+(ти\s+)?(вмієш|можеш|умієш)|твої\s+можливості|на\s+що\s+ти\s+здатн|what\s+can\s+you",
                           re.IGNORECASE)


def is_small_talk(text: str) -> bool:
    """A greeting, thanks, "ok", "how are you": answered as chat, with no tools and no screenshot."""
    t = (text or "").strip()
    if not t:
        return False
    if _SCREEN_WORDS.search(t):
        return False
    return bool(_GREETING.match(t))


def asks_capabilities(text: str) -> bool:
    return bool(_CAPABILITY_Q.search(text or ""))


def needs_the_picture(text: str) -> bool:
    """For the agent zone: everything except small talk and "what can you do" is a question about the area."""
    return not is_small_talk(text) and not asks_capabilities(text)
