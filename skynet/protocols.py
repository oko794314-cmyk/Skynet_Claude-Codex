"""Protocols: the person's own chains of actions. They run without AI, instantly and for free.

Also the quick commands (volume, pause, open a program) that need no model at all.
"""
from __future__ import annotations

import json
import re
import threading
from typing import Any, Callable

from . import config
from .tools import base
from .tools.base import FREE, ToolError, tool, section

section(__name__, "memory")

_lock = threading.Lock()
# The window keeps protocols as node scenarios («Команди»): then save_protocol stores them there, so the person sees and
# edits the same thing the agent made. (name, phrases, steps, say) -> message
SINK: Callable[[str, list[str], list[dict[str, Any]], str], str] | None = None
LISTING: Callable[[], str] | None = None

DEFAULT_PROTOCOLS: list[dict[str, Any]] = [
    {"name": "Навчання", "phrases": ["режим навчання", "протокол навчання", "навчання"],
     "say": "Режим навчання: Discord закрито, гучність 30%.",
     "steps": [{"tool": "close_app", "args": {"name": "discord"}},
               {"tool": "set_volume", "args": {"percent": 30}}]},
    {"name": "Гра", "phrases": ["ігровий режим", "режим гри", "протокол гра"],
     "say": "Ігровий режим: Steam відкрито, гучність 70%.",
     "steps": [{"tool": "open_app", "args": {"name": "steam"}},
               {"tool": "set_volume", "args": {"percent": 70}}]},
]


def _path():
    return config.home() / "protocols.json"


def load() -> list[dict[str, Any]]:
    p = _path()
    if not p.exists():
        return [dict(x) for x in DEFAULT_PROTOCOLS]
    try:
        return json.loads(p.read_text("utf-8"))
    except (OSError, ValueError):
        return [dict(x) for x in DEFAULT_PROTOCOLS]


def save_all(items: list[dict[str, Any]]) -> None:
    with _lock:
        _path().write_text(json.dumps(items, ensure_ascii=False, indent=1), "utf-8")


WAKE = re.compile(r"^(скайнет|skynet|скай)[\s,!.:-]*", re.I)


def clean(text: str) -> str:
    t = WAKE.sub("", text.strip()).lower()
    t = re.sub(r"[!?.,…]+$", "", t).strip()
    return " ".join(t.split())


def match(text: str, items: list[dict[str, Any]] | None = None) -> dict[str, Any] | None:
    """The person's protocol with this phrase. A ready-made example gives way to the window's mode of the same name."""
    from .tools import appctl

    t = clean(text)
    p = _match(t, items)
    return None if p in DEFAULT_PROTOCOLS and items is None and appctl.mode_command(text) else p


def _match(t: str, items: list[dict[str, Any]] | None) -> dict[str, Any] | None:
    for p in items if items is not None else load():
        names = [x.lower() for x in p.get("phrases", [])] + [p["name"].lower(),
                 "протокол " + p["name"].lower(), "режим " + p["name"].lower()]
        if t in names or re.sub(r"^(запусти|увімкни|включи|активуй|вмикай) (мені )?", "", t) in names:
            return p
    return None


# ---- Quick commands without a model -----------------------------------------

SPLIT = re.compile(r"\s*(?:,|;|\bі\b|\bй\b|\bта\b|\bа також\b|\bі ще\b)\s*")
MINIMIZE_ALL = {"згорни все", "згорни всі вікна", "згорни вікна", "згорни всі вкладки", "покажи робочий стіл",
                "сховай всі вікна", "сховай все", "робочий стіл"}
CAPABILITY_PHRASES = {"що ти вмієш", "що вмієш", "що ти можеш", "що ти не вмієш", "твої можливості", "можливості",
                      "що ти вмієш робити", "список можливостей", "допомога", "help", "що вмієш і не вмієш"}
RESTORE_ALL = {"поверни вікна", "розгорни все", "розгорни всі вікна", "поверни всі вікна"}


from .tools.daily import ASK_CITY  # noqa: E402  the one quick answer that is a question
from .tools import daily  # noqa: E402

BROWSER = r"(?:хром|chrome|гугл хром|google chrome|браузер|гугл|google)"


def _chain(t: str) -> list[tuple[str, dict[str, Any]]] | None:
    """«відкрий хром і знайди X», «запусти discord, постав гучність 40 і згорни все»: every part must be understood."""
    from . import modes

    m = (re.fullmatch(rf"(?:відкрий|запусти|зайди в) {BROWSER}(?:,| і| й| та)+ ?(?:там )?(?:знайди|пошукай|загугли)(?: там| мені)? (.{{2,200}})", t)
         or re.fullmatch(rf"(?:загугли|погугли|(?:знайди|пошукай) (?:в|у) {BROWSER}[іуе]?) (.{{2,200}})", t))
    if m:
        ask = m.group(1)
        fact = daily.quick(ask) or daily.quick("курс " + ask)
        return [("google", {"query": ask}), *([fact[0]] if fact else [])]
    parts, unknown = modes.clauses(t)
    if unknown or not parts or len(parts) > 8:
        return None
    return parts


KEEP_ME = re.compile(r",? ?(?:а |але )?(?:себе не (?:згортай|чіпай)|не згортай (?:себе|скайнет)|(?:окрім|крім|кроме) (?:себе|тебе|скайнет\w*|skynet))")


KEEP_THESE = re.compile(r"(?:згорни|сховай|прибери)(?: мені)? (?:все|усе|(?:всі |усі )?(?:вікна|вкладки|програми))(?: на екрані)?,? ?(?:окрім|крім|кроме|але не|тільки не|а|лиш[еи]?) (.{2,120})")
COUNT = re.compile(r"\b(якихось|цих|тих|отих|двох|трьох|чотирьох|\d+)\b")


def _keep_these(t: str) -> list[tuple[str, dict[str, Any]]] | None:
    """«згорни все, крім хрому, діскорда і себе»: one call that already knows what stays."""
    m = KEEP_THESE.fullmatch(t)
    if not m or COUNT.search(m[1]) or re.search(r"\b(потім|далі|відкрий|запусти|постав|включи|увімкни)\b", m[1]):
        return None
    names = [re.sub(r"^(?:вікна |програми |самого |самої )|(?: лиши| залиш\w*| не чіпай| не згортай)$", "", n).strip()
             for n in re.split(r",|\bі\b|\bта\b|\bй\b", m[1])]
    return [("window", {"action": "minimize_all", "name": ", ".join("skynet" if n in ("себе", "тебе", "скайнет", "скайнета") else n for n in names if n)})]


BRIEF = re.compile(r"(?:дай |зроби |покажи |розкажи )?(?:мій |мені |ранковий )*(?:брифінг|бриф)|(?:розкажи|покажи)(?: мені)? (?:про )?мій день|"
                   r"(?:що|які)(?: там)? (?:в|у) мене (?:сьогодні|на сьогодні)|(?:що|які)(?: в мене| у мене)? (?:плани )?на сьогодні")


TOMORROW = re.compile(r"(?:що|які)(?: там)?(?: в мене| у мене)?(?: плани| справи)?(?: на)? завтра(?: в мене| у мене)?|план на завтра")
SIT_DOWN = re.compile(r"(?:я )?(?:сідаю|сів|сіла|йду|іду|починаю) (вчитис[ья]|працювати|грати)(?: на (пів ?години|годину|(\d{1,3}) (хв\w*|год\w*)))?")


def _sit_down(t: str) -> list[tuple[str, dict[str, Any]]] | None:
    """«я сідаю вчитися на годину»: the mode and the timer, nothing else."""
    from .tools import appctl

    m = SIT_DOWN.fullmatch(t)
    mode = m and appctl.find_mode({"в": "навчання", "п": "робота", "г": "гра"}[m[1][0]])
    if not mode:
        return None
    n = 0 if not m[2] else 30 if m[2].startswith("пів") else 60 if m[2] == "годину" else int(m[3]) * (60 if m[4].startswith("год") else 1)
    return [("app_mode", {"action": "on", "name": mode["name"]}), *([("app_control", {"action": "timer", "value": str(n)})] if 0 < n <= 600 else [])]


SONG = r"(?:музику|музон|пісню|трек|плеєр)"
SPAN = r"(?:(\d{1,3}|пів|одну|дві|півтори) ?)?(секунд\w*|сек|хвилин\w*|хв|годин\w*|год|півгодини)"


def _everyday(t: str) -> list[tuple[str, dict[str, Any]]] | None:
    """Everyday commands said in one way only: done at once, a model would add seconds and nothing else."""
    if re.fullmatch(rf"(?:зупини|спини|вимкни|виключи|постав|стоп) (?:{SONG}(?: на паузу)?|на паузу)|на паузу", t):
        return [("music", {"action": "pause"})]
    if re.fullmatch(rf"(?:продовж|віднови) {SONG}", t):
        return [("music", {"action": "play"})]
    if re.fullmatch(rf"(?:(?:включи|увімкни|постав|перемкни|давай) )?(?:на )?(?:наступн\w+|інш\w+|далі) {SONG}|перемкни {SONG}", t):
        return [("music", {"action": "next"})]
    if re.fullmatch(r"(?:яка|що за)(?: це| зараз)* (?:пісня|трек|музика)(?: грає| зараз)*|що (?:зараз )?грає", t):
        return [("music", {"action": "now"})]
    m = re.fullmatch(r"(?:відкрий|покажи) (?:мені )?(?:теку |папку )?(завантаження|документи|робочий стіл|зображення|картинки|музика|відео)", t)
    if m and t != "покажи робочий стіл" and (m[1] not in ("музика", "відео") or re.search("теку|папку", t)):
        from .tools.files import SHORTCUTS

        return [("open_path", {"path": m[1]})] if m[1] in SHORTCUTS else None
    m = re.fullmatch(r"(?:(?:постав|заведи|увімкни|включи)(?: мені)? будильник|розбуди(?: мене)?)(?: на| о| об)? (\d{1,2})(?:[:. ](\d{2}))?"
                     r"(?: ?(?:ранку|годин[іу]))?(?: (щодня|(?:в|у|по) будн\w+|(?:в|у|на|по) вихідн\w+))?", t)
    if m and int(m[1]) < 24 and int(m[2] or 0) < 60:
        days = "" if not m[3] else "щодня" if m[3] == "щодня" else "будні" if "будн" in m[3] else "вихідні"
        return [("alarm", {"action": "set", "time": f"{int(m[1]):02}:{m[2] or '00'}", **({"days": days} if days else {})})]
    m = re.fullmatch(r"(?:вимкни|прибери|скасуй|виключи) (?:(?:всі|усі) будильники|будильник(?: на (\d{1,2})[:. ](\d{2}))?)", t)
    if m:
        return [("alarm", {"action": "off", **({"time": f"{int(m[1]):02}:{m[2]}"} if m[1] else {})})]
    if re.fullmatch(r"(?:покажи |які )(?:мої |в мене |у мене )?будильники", t):
        return [("alarm", {"action": "list"})]
    m = re.fullmatch(rf"(?:постав |запусти |увімкни |включи |засічи )?таймер (?:на )?{SPAN}", t)
    if m:
        return _remind("Таймер", m[1], m[2])
    m = re.fullmatch(rf"(?:нагадай|нагадати)(?: мені)? через {SPAN},? (?:про |що (?:треба |потрібно )?)?(.{{3,120}})", t) \
        or re.fullmatch(rf"(?:нагадай|нагадати)(?: мені)? (?P<what>.{{3,120}}?) через {SPAN}", t)
    if m:
        g = m.groupdict()
        what, n, unit = (g["what"], m[2], m[3]) if g else (m[3], m[1], m[2])
        return None if re.search(r"\bчерез\b|\bі\b.*\b(?:відкрий|увімкни|запусти)", what) else _remind(what, n, unit)
    m = re.fullmatch(r"(?:скільки буде|порахуй|скільки це) ([\d\s.,+*/x×:()%^-]+(?:від [\d\s.,]+)?)", t)
    if m and re.search(r"\d.*(?:[+*/x×:%^-]|від).*\d", m[1]):
        return [("calculate", {"expression": re.sub(r"[x×]", "*", m[1]).replace(":", "/").strip()})]
    m = re.fullmatch(r"(?:включи|увімкни|вруби|постав|заграй) (?:мені )?(.{3,30})", t)
    if m:  # someone the person listens to, by name alone
        from . import about
        from .tools.dayplan import _alike

        hit = next((a for a in about.taste("music", 20) if a.casefold() == m[1] or " " not in m[1] and " " not in a and _alike(m[1], a.casefold())), "")
        if hit and hit.casefold() not in {x.casefold() for k in ("film", "game", "video") for x in about.taste(k, 20)}:
            return [("music", {"action": "play", "query": hit})]
    return None


def _remind(what: str, n: str | None, unit: str) -> list[tuple[str, dict[str, Any]]] | None:
    minutes = unit.startswith(("хв", "год", "пів"))
    if not minutes:
        return None  # seconds: the plan counts in minutes
    if unit == "півгодини":
        when = "через 30 хвилин"
    elif n in ("пів", "півтори"):
        if not unit.startswith("год"):
            return None
        when = "через 30 хвилин" if n == "пів" else "через 90 хвилин"
    else:
        count = {"одну": 1, "дві": 2, None: 1}.get(n) or int(n)  # type: ignore[arg-type]
        when = f"через {count * 60 if unit.startswith('год') else count} хвилин"
    return [("set_reminder", {"text": what[:1].upper() + what[1:], "when": when})]


def quick(text: str) -> list[tuple[str, dict[str, Any]]] | None:
    """A plain command that needs no thinking: a list of (tool, args), or None. First the exact phrases, then the same
    wish in other words (said.py), alone or as a chain where every part must be understood."""
    from . import modes, said

    if (steps := _exact(text)) is not None:
        return steps
    if (steps := said.intent(text)) is not None:
        return steps
    tidy = said.plain(text)
    if tidy != clean(text) and (steps := _exact(tidy)) is not None:
        return steps
    parts = [c for c in modes.SPLIT.split(tidy) if c.strip()]
    if not 1 < len(parts) <= 6:
        return None
    out: list[tuple[str, dict[str, Any]]] = []
    for c in parts:
        if not said.words(c):
            continue
        got = said.intent(c) or _exact(said.plain(c))
        if got is None or c.strip().startswith(("не ", "але ")):
            return None
        out += got
    return out or None


# done at once even while another task runs: they touch nothing that task has made, and never ask or choose
INSTANT = {"window", "set_volume", "volume_by", "set_brightness", "brightness_by", "media_key", "lock_pc", "open_app", "save_screenshot", "exit_fullscreen"}


# and these only when nothing else runs: a task may need the program or the page that they change
ALONE = INSTANT | {"close_app", "open_path", "open_settings", "calculate"}


def instant(text: str, alone: bool = False) -> list[tuple[str, dict[str, Any]]] | None:
    """The steps of a command that is done at once, without a model and without the chat's agent, or None.
    alone: no task runs now."""
    if match(text):
        return None
    steps = quick(text)
    ok = steps and all(n in (ALONE if alone else INSTANT) or n == "music" and a.get("action") != "play" for n, a in steps)
    return steps if ok else None


FAILED = ("помилка", "НЕ виконано", "немає інструмента", "людина заборонила", "людина не дозволила")


def told(name: str, out: str) -> str:
    """A tool's result as the person reads and hears it: done, with what proves it, or not done and why."""
    if out.startswith(FAILED):
        why = re.sub(r"^(?:помилка|НЕ виконано):\s*", "", out).split(base.CLOSED_NOTE)[0]
        return f"не вийшло: {why}"
    if name == "save_screenshot":
        return "скріншот готовий: Картинки, тека Skynet"
    if name == "open_app":
        if "НЕ спереду" in out:
            return re.sub(r"\s*\(вікно.*", "", out, flags=re.S) + ", але вікно лишилось позаду інших"
        return re.sub(r"\s*\(вікно[^)]*\)", "", out)
    return out[:200]


def _exact(text: str) -> list[tuple[str, dict[str, Any]]] | None:
    from . import modes, said
    from .tools import appctl

    mode = appctl.mode_command(text)
    if mode:
        return [("app_mode", mode)]
    if appctl.undo_command(text):
        return [("app_settings", {"action": "undo"})]
    if BRIEF.fullmatch(" ".join(clean(text).split())):
        return [("briefing", {})]
    plain = " ".join(clean(text).split())
    if TOMORROW.fullmatch(plain):
        return [("day_plan", {"action": "list", "day": "завтра"})]
    if sit := _sit_down(plain):
        return sit
    t = modes.tidy(clean(text))
    if keep := _keep_these(t):
        return keep
    bare = " ".join(KEEP_ME.sub(" ", t).split()).strip(" ,")
    if bare != t:  # «згорни все, себе не згортай»: the same command, Skynet's own windows stay
        steps = _exact(bare) or said.intent(bare)
        if not steps or not any(n == "window" and a.get("action") == "minimize_all" for n, a in steps):
            return None
        return [(n, {**a, "name": "skynet"} if n == "window" else a) for n, a in steps]
    fact = daily.quick(t)
    if fact:
        return fact
    if t in CAPABILITY_PHRASES:
        return [("capabilities", {})]
    m = re.fullmatch(r"(?:постав |зроби |встанови )?(?:гучність|звук)(?: на)? (\d{1,3})(?: ?%| відсотків)?", t)
    if m:
        return [("set_volume", {"percent": int(m.group(1))})]
    if t in ("пауза", "стоп музика", "pause"):  # the key itself flips: «пауза» in silence would start the music
        return [("music", {"action": "pause"})]
    if t in ("продовж", "грай", "play"):
        return [("media_key", {"action": "play"})]
    if t in ("наступний трек", "наступна пісня", "далі трек", "next"):
        return [("media_key", {"action": "next"})]
    if t in ("попередній трек", "попередня пісня"):
        return [("media_key", {"action": "previous"})]
    if t in ("вимкни звук", "без звуку", "mute"):
        return [("media_key", {"action": "mute"})]
    if t in ("вийди з повного екрана", "вийди з повноекранного", "згорни відео"):
        return [("exit_fullscreen", {})]
    if plain_step := _everyday(t):
        return plain_step
    m = re.fullmatch(r"(?:постав |зроби |встанови )?яскравість(?: екрана)?(?: на)? (\d{1,3})(?: ?%| відсотків)?", t)
    if m:
        return [("set_brightness", {"percent": int(m.group(1))})]
    if re.fullmatch(r"заблокуй (?:комп|пк|комп'ютер|компʼютер|екран|комп’ютер)", t):
        return [("lock_pc", {})]
    if t in ("зроби скрін", "зроби скріншот", "скрін", "скріншот", "сфоткай екран"):
        return [("save_screenshot", {})]
    m = re.fullmatch(r"(?:відкрий )?налаштування (.{2,30})", t)
    if m:
        from .tools.system import SETTINGS

        if m.group(1) in SETTINGS:
            return [("open_settings", {"page": m.group(1)})]
    if t in MINIMIZE_ALL:
        return [("window", {"action": "minimize_all"})]
    if t in RESTORE_ALL:
        return [("window", {"action": "restore_all"})]
    m = re.fullmatch(r"(?:відкрий|запусти|відкрити|запустити) (?:програми |програму )?(.{2,120})", t)
    if m:
        from .tools.pc import known

        names = [n for n in SPLIT.split(m.group(1)) if n]
        if names and len(names) <= 6 and all(known(n) for n in names):
            return [("open_app", {"name": n}) for n in names]
    return _chain(t)


async def run(p: dict[str, Any], ctx: base.Context) -> list[tuple[str, str]]:
    """Run each step; a failed step is reported and the chain goes on."""
    results: list[tuple[str, str]] = []
    for step in p.get("steps", []):
        t = base.REGISTRY.get(step.get("tool", ""))
        if t is None:
            results.append((step.get("tool", "?"), "немає такої дії"))
            continue
        if base.level_for(t, dict(step.get("args", {}))) == base.ALWAYS:
            results.append((t.name, "пропущено: потребує окремого дозволу"))
            continue
        try:
            out = await base.run(t, dict(step.get("args", {})), ctx)
            results.append((t.name, str(out)[:200]))
        except Exception as e:  # noqa: BLE001
            results.append((t.name, f"помилка: {e}"))
    return results


STEPS_SCHEMA = {"type": "array", "items": {"type": "object", "properties": {
    "tool": {"type": "string", "description": "назва дії, напр. open_app, set_volume, close_app, open_url, play_youtube"},
    "args": {"type": "object", "description": "аргументи дії, напр. {\"name\": \"telegram\"}"},
}, "required": ["tool"]}}


@tool("save_protocol", "Створити або змінити протокол (ланцюжок дій, що потім працює без ШІ за фразою).",
      {"name": {"type": "string"}, "phrases": {"type": "array", "items": {"type": "string"}},
       "steps": STEPS_SCHEMA, "say": {"type": "string", "description": "що сказати після запуску"}},
      ["name", "steps"], level=base.SESSION, timeout=5)
def save_protocol(name: str, steps: list, phrases: list | None = None, say: str = "") -> str:
    # SESSION, not FREE: a protocol later runs by phrase without questions (only 🔴 steps still ask),
    # so the person sees what is being saved at least once.
    steps = [s for s in steps if isinstance(s, dict)]
    if not steps:
        raise ToolError("протокол без дій")
    bad = [s.get("tool") for s in steps if s.get("tool") not in base.REGISTRY]
    if bad:
        raise ToolError("невідомі дії: " + ", ".join(map(str, bad)))
    for s in steps:  # wrong arguments fail now, while the model can fix them, not later when the phrase is said
        try:
            s["args"] = base.check_args(base.REGISTRY[s["tool"]], s.get("args") or {})
        except ToolError as e:
            raise ToolError(f"дія {s['tool']}: {e}") from None
    if SINK is not None:
        return SINK(name, [x.lower() for x in (phrases or [])], steps, say)
    items = [p for p in load() if p["name"].lower() != name.lower()]
    items.append({"name": name, "phrases": [x.lower() for x in (phrases or [])], "steps": steps, "say": say})
    save_all(items)
    return f"протокол «{name}» збережено, {len(steps)} дій"


@tool("list_protocols", "Показати протоколи людини.", {}, [], timeout=5)
def list_protocols() -> str:
    if LISTING is not None:
        return LISTING()
    return "\n".join(f"{p['name']}: " + ", ".join(s["tool"] for s in p.get("steps", [])) for p in load()) or "немає"
