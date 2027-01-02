"""Short things the person says to Skynet itself: the phrase that wakes it, and a spoken yes or no."""

from __future__ import annotations

import logging
import re
from difflib import SequenceMatcher

log = logging.getLogger(__name__)

LATIN = str.maketrans("abcdefghiklmnoprstuvwyzj", "абцдефгхіклмнопрстувуизй")
YES = {"дозволяю", "підтверджую", "погоджуюсь", "погоджуюся", "дозволено", "підтверджено", "роби", "згоден", "згодна"}
NO = {"ні", "нє", "не", "скасуй", "скасувати", "відміна", "відмінити", "заборони", "забороняю", "стоп", "відхили"}
AROUND = {"так", "я", "це", "скайнет", "давай", "ок", "окей", "добре", "тобі", "ну", "і", "й", "все", "дякую", "друже", "треба", "можна", "звісно", "да"}


def bare(text: str) -> list[str]:
    """Words in Ukrainian letters: the recognizer sometimes writes them in Latin («Skynet», «Tak»)."""
    t = re.sub(r"[’ʼ`']", "", text.lower())
    t = re.sub(r"\bhey\b", "гей", re.sub(r"\bsky\s?net\w*", "скайнет", t))
    return [w.translate(LATIN) for w in re.findall(r"[^\W_]+", t)]


def wakes(said: str, phrase: str, need: float = 0.0) -> str | None:
    """None when the phrase is not there; otherwise what was said after it, '' for nothing.
    «Скай не прокидайся» is what the recognizer hears in a quick «Скайнет, прокидайся», so letters are compared, not words."""
    want, words = "".join(bare(phrase)), bare(said)
    best, at = 0.0, 0
    for i in range(min(3, len(words))):
        for j in range(i + 1, min(len(words), i + 7) + 1):
            r = SequenceMatcher(None, "".join(words[i:j]), want, autojunk=False).ratio()
            if r > best:
                best, at = r, j
    if best < (need or (0.8 if len(want) > 9 else 0.86)):
        return None
    left = re.findall(r"[^\W_]+[’ʼ'\w]*[.,!?…]*", said)
    return " ".join(left[-(len(words) - at):]) if len(words) > at else ""


def verdict(said: str) -> str:
    """'yes', 'no' or ''. A plain «так» is said all the time and to anybody, so a yes needs the word itself: «дозволяю».
    A longer speech that only has the word inside is not an answer."""
    words = bare(said)
    if not words or len(words) > 7:
        return ""
    if words[0] in NO or any(w in NO for w in words) and all(w in NO | YES | AROUND for w in words):
        return "no"
    return "yes" if any(w in YES for w in words) and all(w in YES | AROUND for w in words) else ""


# Said often and heard badly («Зробити хіше», «Відкрой ютуб»). What each of them means is known to skynet.protocols.quick.
OFTEN = ("згорни всі вікна", "згорни все", "розгорни вікна", "зроби тихіше", "зроби гучніше", "тихіше", "гучніше", "вимкни звук", "пауза",
         "постав на паузу", "наступний трек", "попередній трек", "продовж музику", "вимкни музику", "зроби скріншот", "відкрий ютуб",
         "відкрий телеграм", "відкрий діскорд", "відкрий браузер", "відкрий калькулятор")


def whole(text: str) -> bool:
    """A plain command that is complete as it stands. «Гучність сорок» may go on («…п'ять»), and so may «згорни все»."""
    from skynet.protocols import quick

    said = plain(text)
    steps = quick(said) if said else None
    return bool(steps) and len(steps) == 1 and (steps[0][0] in ("save_screenshot", "media_key") or steps[0][0] == "music" and steps[0][1].get("action") != "play")


def plain(text: str) -> str:
    """The command when this is a plain one that needs no thinking, '' otherwise. A badly heard one comes back mended."""
    from skynet.protocols import quick

    words = bare(text)
    if not words or len(words) > 12:
        return ""
    if words[0] == "скайнет":  # the name before it changes nothing
        text = re.sub(r"^\W*\w+(?:\s*net\b)?\W*", "", text, count=1, flags=re.IGNORECASE)
        words = words[1:]
    try:
        if quick(text):
            return text
        heard = "".join(words)
        near = sorted(((SequenceMatcher(None, heard, "".join(bare(x)), autojunk=False).ratio(), x) for x in OFTEN), reverse=True)
        if len(heard) >= 7 and near[0][0] >= 0.85 and near[0][0] - near[1][0] >= 0.06 and quick(near[0][1]):
            return near[0][1][:1].upper() + near[0][1][1:]
    except Exception as e:  # noqa: BLE001 - then it is an ordinary request
        log.warning("plain command: %s: %s", type(e).__name__, e)
    return ""
