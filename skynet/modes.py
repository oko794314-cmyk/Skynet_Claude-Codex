"""Modes from plain words, without a model: «збери мені ігровий режим: запусти Discord, гучність 40, яскравість 80, Steam».

`clauses` turns a chain of commands into tool calls; `parse_mode` finds the mode's name and its steps."""
from __future__ import annotations

import re
from typing import Any

Step = tuple[str, dict[str, Any]]

OPEN = r"(?:відкрий|запусти|відкрити|запустити|включи|увімкни|вмикай|открой|врубай)"
MAKE = r"(?:збери|зібери|склади|створи|зроби|налаштуй|запам'ятай|собери|создай|зроби так,? щоб)"
SPLIT = re.compile(r"\s*(?:,|;|\n|\.\s|\bпотім\b|\bдалі\b|\bпісля цього\b|\bа також\b|\bі ще\b|\bта ще\b|\bі\b|\bй\b|\bта\b|\bплюс\b)\s*")
SITE = re.compile(r"(?:https?://)?[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:com|ua|net|org|io|tv|gg|app|dev|ai|me)(?:/\S*)?")
POLITE = re.compile(r"\b(будь ласка|будь-ласка|пожалуйста|плиз|плз|мені|нам|для мене|давай|швиденько|швидко|можеш|ще щось|щось ще|і так далі|отаку гру|якусь гру)\b")
DEFAULT_VOLUME, DEFAULT_BRIGHTNESS = 60, 80
STEP_WORDS = r"запусти|відкрий|увімкни|включи|закрий|вимкни|постав|вистав|гучність|звук|яскравість|згорни|пауза|зачекай|зроби"


# «вимкни комп через годину» is not a program to close
NOT_A_PROGRAM = re.compile(r"(?:комп|пк\b|ноут|світло|таймер|будильник|інтернет|вай|wi-?fi|блютуз|bluetooth|режим|музик|пісн|плеєр|екран|вікн|окн|це\b|цю\b|цей\b|поточн)", re.I)


def tidy(text: str) -> str:
    t = text.lower().replace("’", "'").replace("ʼ", "'").replace("`", "'")
    t = re.sub(r"\s*,?\s*\b(?:будь[ -]ласка|пожалуйста|плиз|плз)\b\s*,?", " ", t)  # «включи, будь ласка, музику» is one clause
    return " ".join(POLITE.sub(" ", t).split()).strip(" .,!?—-")


def _percent(t: str, guess: bool = False) -> int | None:
    m = re.search(r"(\d{1,3})\s*(?:%|відсот\w*|процент\w*)?$", t)
    if m:
        return max(0, min(100, int(m.group(1))))
    if re.search(r"максим|повн|найбільш", t):
        return 100
    if re.search(r"половин|середн", t):
        return 50
    if re.search(r"мінім|тихо|тихіше" if guess else r"мінім", t):
        return 15
    return None


def _app(name: str) -> bool:
    from .tools import pc

    n = pc.spoken_to_app(name)
    if n in pc.BUILTIN:
        return True
    hit = pc.find_app(name)
    if not hit:
        return False
    # a fuzzy or «contains» hit on a long phrase is a guess: only a close name counts here
    low = name.lower()
    return len(low) >= 2 and (hit[0] in (low, n) or n in hit[0] or hit[0] in low or low.translate(pc._TRANSLIT) in hit[0]
                              or len(low.split()) <= 2)


SOUNDCLOUD = re.compile(r"(?:(?:на|в|у|з|із) )?(?:саунд ?клауд\w*|sound ?cloud\w*)")
YOUTUBE = re.compile(r"(?:(?:на|в|у|з|із) )?(?:ютуб\w*|youtube)")
NOT_PLAIN = re.compile(r"\b(не|але|окрім|крім|через|потім|коли|спотіфай\w*|spotify|deezer|apple|мегого|netflix|яндекс)\b")


def _music(t: str, query: str) -> Step | None:
    """The service the person named is the service; anything more than a plain wish goes to the model."""
    tube = bool(YOUTUBE.search(t))
    query = " ".join(YOUTUBE.sub(" ", SOUNDCLOUD.sub(" ", query)).split()).strip(" ,")
    query = "" if re.fullmatch(r"(?:якусь|якийсь|щось|там|музику|пісню|трек)(?: (?:там|музику|пісню|трек))*", query) else query
    if NOT_PLAIN.search(t) or len(query) > 60:
        return None
    return ("play_youtube", {"query": query or "музика для настрою мікс"}) if tube else \
        ("music", {"action": "play", **({"query": query} if query else {})})


def step(clause: str, verb: str = "", guess: bool = False) -> Step | None:
    """One clause as a tool call. `verb`: the previous clause's verb, for «запусти Discord, Steam і Chrome».
    `guess`: a mode without a number gets a sensible one, a plain command does not."""
    t = tidy(clause)
    t = re.sub(r"^(?:і|й|та|а|ще|потім|там) ", "", t)
    if not t:
        return None
    if re.search(r"\b(?:по)?(?:голосніш|гучніш|громче|тихіш|тише|яскравіш|темніш|більш|менш|вищ|нижч|плюс|мінус|додай|збав|збільш|зменш|підніми|опусти)|[+−-]\d", t):
        from . import said  # «тихіше на 10» is a change, not the level 10

        got = said.intent(t)
        if got and len(got) == 1 and got[0][0] in ("set_volume", "set_brightness", "volume_by", "brightness_by"):
            return got[0]
        if got is None and not guess and re.search(r"звук|гучн|громк|яскрав|яркост", t):
            return None
    if re.match(r"(?:постав |вистав |зроби |встанови |поставити )?(?:гучність|гучности|звук|громкость)\b", t):
        p = _percent(t, guess)
        return ("set_volume", {"percent": DEFAULT_VOLUME if p is None else p}) if p is not None or guess else None
    if re.match(r"(?:постав |вистав |зроби |встанови )?(?:яскравість|яркость)\b", t):
        p = _percent(t, guess)
        return ("set_brightness", {"percent": DEFAULT_BRIGHTNESS if p is None else p}) if p is not None or guess else None
    if re.fullmatch(r"(?:вимкни|без) звук\w*|mute", t):
        return "media_key", {"action": "mute"}
    if re.fullmatch(r"(?:згорни|сховай) (?:все|всі вікна|вікна|інші вікна|всі інші вікна)|покажи робочий стіл", t):
        return "window", {"action": "minimize_all"}
    m = re.fullmatch(r"(?:пауза|зачекай|почекай)(?: на)? (\d{1,3})(?: ?с\w*)?", t)
    if m:
        return "wait", {"seconds": int(m.group(1))}
    m = re.fullmatch(r"(?:закрий|вимкни|закрити|убий) (?:програму |гру )?(.{2,40})", t)
    if m and not NOT_A_PROGRAM.match(m.group(1)) and not re.search(r"звук|вкладк|мікрофон|запис|трансляц|сторінк|\b(?:крім|окрім|всі|усі|все|усе)\b", t):
        return "close_app", {"name": m.group(1)}
    m = re.fullmatch(rf"{OPEN} (?:музику|пісню|ютуб|youtube|трек) ?(.{{0,80}})", t)
    if m and (m.group(1) or "музик" in t):
        return _music(t, m.group(1))
    if SOUNDCLOUD.search(t) and re.match(OPEN, t):
        return _music(t, re.sub(rf"^{OPEN} ?(?:музику|пісню|трек)? ?", "", t))
    m = re.fullmatch(rf"({OPEN})? ?(?:сайт |програму |гру |мій |мою )?(.{{2,60}})", t)
    if m and (m.group(1) or verb == "open" or guess):
        name = m.group(2)
        if SITE.fullmatch(name):
            return "open_url", {"url": name if "://" in name else "https://" + name}
        if name in ("ютуб", "youtube") and not _app(name):
            return "open_url", {"url": "https://www.youtube.com"}
        if _app(name):
            return "open_app", {"name": name}
    return None


def clauses(text: str, guess: bool = False) -> tuple[list[Step], list[str]]:
    """(steps, clauses nobody understood)."""
    steps, unknown, verb = [], [], ""
    for c in [c for c in SPLIT.split(text) if c and tidy(c)]:
        s = step(c, verb, guess)
        if s is None:
            unknown.append(c.strip())
            continue
        verb = "open" if s[0] in ("open_app", "open_url") else ""
        steps.append(s)
    return steps, unknown


def _commas(text: str) -> str:
    """«запусти стім гучність 40 яскравість 80» said in one breath, without commas."""
    setters = "".join(f"(?<!{w})" for w in ("вистав", "постав", "зроби", "встанови"))
    return re.sub(rf"{setters}\s+(?=(?:{STEP_WORDS})\b)", ", ", text, flags=re.I)


def parse_mode(text: str) -> dict[str, Any] | None:
    """{"name", "steps", "unknown"} when the person describes a mode, else None."""
    t = re.sub(r"^\s*(скайнет|skynet|скай)[\s,!.:-]*", "", " ".join(text.split()), flags=re.I)
    t = POLITE.sub(lambda m: m.group(0) if m.group(0).lower().endswith("гру") else " ", t)
    t = re.sub(r"\s+([,.:;])", r"\1", " ".join(t.split())).replace("’", "'").replace("ʼ", "'")
    m = re.match(rf"{MAKE}\s+((?:[^\s,:]+\s+)?(?:режим|протокол|сценарій)(?:\s+(?!{STEP_WORDS}|з\b|де\b|щоб\b|який\b)[^\s,:.—-]+)?)"
                 rf"\s*(?::|,|\.|—|-|\bз\b|\bде\b|\bщоб\b|\bякий\b)?\s*(.+)$", t, re.I)
    if not m:
        return None
    name = m.group(1).strip()
    steps, unknown = clauses(_commas(m.group(2)), guess=True)
    if not steps:
        return None
    return {"name": name[:1].upper() + name[1:], "steps": steps, "unknown": unknown}


def say(s: Step) -> str:
    n, a = s
    return {"set_volume": lambda: f"гучність {a['percent']}%", "set_brightness": lambda: f"яскравість {a['percent']}%",
            "open_app": lambda: a["name"], "close_app": lambda: f"закрити {a['name']}", "open_url": lambda: a["url"].split("://")[-1],
            "play_youtube": lambda: "музика", "play_soundcloud": lambda: "музика на SoundCloud", "music": lambda: "музика фоном", "window": lambda: "згорнути вікна" if a.get("action") == "minimize_all" else f"вікно {a.get('name', '')}".strip(),
            "wait": lambda: f"пауза {a['seconds']} с" if "seconds" in a else "зачекати",
            "volume_by": lambda: f"гучність {a['by']:+}%", "brightness_by": lambda: f"яскравість {a['by']:+}%",
            "media_key": lambda: "без звуку"}.get(n, lambda: n)()
