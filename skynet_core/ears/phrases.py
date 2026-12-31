"""Short things the person says to Skynet itself: the phrase that wakes it, and a spoken yes or no."""

from __future__ import annotations

import re
from difflib import SequenceMatcher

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
