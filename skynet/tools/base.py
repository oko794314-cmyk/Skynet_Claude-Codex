"""Tool registry.

A tool is a plain function with a short description, a JSON schema for its
arguments, a permission level and a time limit. The executor checks arguments
and permissions itself, never trusting the model.
"""
from __future__ import annotations

import asyncio
import inspect
import json
import re
import threading
from dataclasses import dataclass, field
from typing import Any, Awaitable, Callable

FREE = "free"        # read, search, open: never asks
SESSION = "session"  # changes the PC: asks once, "allow for this session" covers the rest
ALWAYS = "always"    # money, sending, deleting: asks every time


@dataclass
class Tool:
    name: str
    description: str
    params: dict[str, Any]
    required: list[str]
    func: Callable[..., Any]
    level: str = FREE
    heavy: bool = False   # a multi-step kind of task: switch to the task model
    timeout: float = 20.0
    category: str = ""    # catalog section, see skynet/catalog.py
    danger: Callable[[dict[str, Any]], str | None] | None = None  # the level for these arguments, or None

    def schema(self) -> dict[str, Any]:
        return {
            "name": self.name,
            "description": self.description,
            "parameters": {"type": "object", "properties": self.params, "required": self.required},
        }


@dataclass
class Context:
    """What a tool can use while running."""
    cfg: dict[str, Any]
    emit: Callable[[dict[str, Any]], Awaitable[None]] | None = None
    cancel: asyncio.Event = field(default_factory=asyncio.Event)
    extra: dict[str, Any] = field(default_factory=dict)


REGISTRY: dict[str, Tool] = {}
# the person's rule for the one in Settings covers the other too
SAME_RULE = {"volume_by": "set_volume", "brightness_by": "set_brightness"}


# Each module sets its catalog section once; a tool may still name its own.
_module_category: dict[str, str] = {}


def section(module: str, category: str) -> None:
    _module_category[module] = category


def tool(name: str, description: str, params: dict[str, Any] | None = None, required: list[str] | None = None,
         level: str = FREE, heavy: bool = False, timeout: float = 20.0, category: str = "",
         danger: Callable[[dict[str, Any]], str | None] | None = None):
    def deco(fn: Callable[..., Any]) -> Callable[..., Any]:
        cat = category or _module_category.get(fn.__module__, "")
        REGISTRY[name] = Tool(name, description, params or {}, required or [], fn, level, heavy, timeout, cat, danger)
        return fn
    return deco


_RANK = {FREE: 0, SESSION: 1, ALWAYS: 2}


def level_for(t: Tool, args: dict[str, Any]) -> str:
    """The level for these exact arguments: the tool's danger check decides when it has an answer
    (a plain reading command needs no question, deleting in the terminal always asks), else the tool's own level."""
    if t.danger is None:
        return t.level
    try:
        lv = t.danger(args)
    except Exception:  # noqa: BLE001  a broken check must fail safe
        return ALWAYS
    return lv if lv in _RANK else t.level


class ToolError(Exception):
    """A tool failed in a way the model should hear about in plain words."""


class Closed(ToolError):
    """The person closed this folder in Settings. A refusal, not a failure: no other way in may be looked for."""


# ---- Folders the person closed (Settings → Дозволи → Теки): one gate for the chat, the protocols and the scenarios ----
_PATH_ARGS = ("path", "folder", "source", "destination")
_NOT_PATHS = {"memory_search", "memory_read", "memory_write", "memory_list", "app_control"}  # names inside Skynet itself
_WHOLE = {"copy_path": ("source",), "move_path": ("source",), "delete_path": ("path",), "zip_files": ("paths",)}
_TYPES = {"type_text", "type_here", "browser_type", "clipboard"}
CLOSED_NOTE = ". Людина закрила її в Налаштуваннях → Дозволи. Не шукай обхід (термінал, екран, інша тека): скажи, що туди тобі не можна"


def access() -> Any:
    from skynet_core.access import ACCESS

    return ACCESS


def closed(path: Any) -> str | None:
    """Why the agent may not touch this path, or None."""
    return access().denied(path)


def need_open(path: Any) -> None:
    if why := closed(path):
        raise Closed(why + CLOSED_NOTE)


def gate(name: str, args: dict[str, Any]) -> str | None:
    """Why this call goes where the person said no, or None. Asked before the permission card and again before the run."""
    a = access()
    from .. import config, winenv
    from . import files

    if a.active:
        a.own = [config.documents_dir(), config.home() / "pictures"]

    def full(v: Any) -> Any:  # «Завантаження» and «~/Downloads» become the real folder; links and «screen» stay
        if not isinstance(v, str) or not v.strip() or re.match(r"\s*(\w{2,}://|file:|data:)", v, re.I):
            return v
        return str(files._expand(v))

    real = dict(args)
    if name not in _NOT_PATHS:
        real.update({k: full(args[k]) for k in _PATH_ARGS if k in args})
        if isinstance(args.get("paths"), list):
            real["paths"] = [full(v) for v in args["paths"]]
    else:
        real = {k: v for k, v in args.items() if k not in _PATH_ARGS}
    why = a.check_call(name, real)
    if not why and a.active:
        if name == "download_file" and not args.get("folder"):
            why = a.denied(winenv.folder("Downloads"))
        elif name == "save_screenshot":
            why = a.denied(winenv.folder("Pictures") / "Skynet")
        elif name == "note":
            why = a.denied(config.documents_dir())
        elif name in _TYPES:
            why = a.typed(str(args.get("text") or ""))
        for k in _WHOLE.get(name, ()):
            for v in real.get(k) if isinstance(real.get(k), list) else [real.get(k)]:
                why = why or (a.covers(v) if v else None)
    return why + CLOSED_NOTE if why else None


# ---- Signals for the window's overlay (agent cursor, clicks, highlights). The host sets SIGNAL; nothing else changes.
SIGNAL: Callable[[dict[str, Any]], None] | None = None


def signal(event: dict[str, Any]) -> None:
    """Tells the window's overlay what is happening on the screen. Never fails a tool."""
    fn = SIGNAL
    if fn is not None:
        try:
            fn(event)
        except Exception:  # noqa: BLE001
            pass


# ---- Stop: one flag every long tool checks, set by the Stop button, the hotkey or the mouse corner ----
STOP = threading.Event()


class Stopped(ToolError):
    """The person pressed Stop: the task ends at once."""


def check_stop() -> None:
    """Long tools call this between steps (each click, key, page wait), so Stop works inside a tool too."""
    if STOP.is_set():
        raise Stopped("зупинено людиною (Стоп)")


def sleep(seconds: float) -> None:
    """time.sleep that wakes up on Stop."""
    if STOP.wait(max(0.0, seconds)):
        raise Stopped("зупинено людиною (Стоп)")


# ---- Secrets never reach the model or the log -----------------------------------------
_CARD = re.compile(r"(?<!\d)(?:\d[ -]?){12,18}\d(?!\d)")
_SECRET_KV = re.compile(r"(?i)\b(парол\w*|password|passwd|pwd|pin|пін|cvv|cvc|код\s+підтвердження|otp|token|api[_ -]?key|секрет\w*|secret)"
                        r"(\s*[:=]\s*)(\S{3,})")
# «"local_key": "…"», «GROQ_API_KEY=…», «gateway_token: …»: any name ending in key/token/secret/password
_SECRET_NAMED = re.compile(r"""(?i)(["']?\b[\w.-]*(?:(?<!hot)key|token|secret|passw\w*)["']?\s*[:=]\s*["']?)([^\s"',}]{8,})""")
_KEYLIKE = re.compile(r"\b(?:sk|pk|rk|ghp|gho|xox[abp]|AIza)[-_A-Za-z0-9]{16,}\b")


def _luhn(digits: str) -> bool:
    total, alt = 0, False
    for ch in reversed(digits):
        d = int(ch)
        if alt:
            d *= 2
            if d > 9:
                d -= 9
        total += d
        alt = not alt
    return total % 10 == 0


def redact(text: str) -> str:
    """Masks card numbers (Luhn-valid), «пароль: …»-style values and API keys in any text."""
    if not isinstance(text, str) or not text:
        return text

    def card(m: re.Match) -> str:
        digits = re.sub(r"\D", "", m.group(0))
        return "[картка ****" + digits[-4:] + "]" if 13 <= len(digits) <= 19 and _luhn(digits) else m.group(0)

    text = _CARD.sub(card, text)
    text = _SECRET_KV.sub(lambda m: m.group(1) + m.group(2) + "[приховано]", text)
    text = _SECRET_NAMED.sub(lambda m: m.group(1) + "[приховано]", text)
    return _KEYLIKE.sub("[ключ приховано]", text)


def redact_any(v: Any) -> Any:
    if isinstance(v, str):
        return redact(v)
    if isinstance(v, dict):
        return {k: (v[k] if k == "image" else redact_any(v[k])) for k in v}
    if isinstance(v, list):
        return [redact_any(x) for x in v]
    return v


MAX_TEXT = 100_000  # no argument string longer than this, whatever the schema says
MAX_OUTPUT = 12_000  # a tool's text answer is cut here: it is paid for on every later call


def _coerce(spec: dict[str, Any], v: Any, name: str) -> Any:
    typ = spec.get("type")
    try:
        if typ == "integer":
            if isinstance(v, bool):
                raise ValueError
            if isinstance(v, str):
                v = v.strip().rstrip("%").replace(",", ".")
            f = float(v)
            if f != int(f):
                f = round(f)
            v = int(f)
        elif typ == "number":
            if isinstance(v, bool):
                raise ValueError
            v = float(str(v).strip().rstrip("%").replace(",", ".")) if isinstance(v, str) else float(v)
        elif typ == "boolean":
            if isinstance(v, str):
                low = v.strip().lower()
                if low in ("1", "true", "yes", "так", "y", "on"):
                    v = True
                elif low in ("0", "false", "no", "ні", "n", "off", ""):
                    v = False
                else:
                    raise ValueError
            else:
                v = bool(v)
        elif typ == "string":
            if isinstance(v, (dict, list)):
                v = json.dumps(v, ensure_ascii=False)
            elif not isinstance(v, str):
                v = str(v)
            if len(v) > int(spec.get("maxLength", MAX_TEXT)):
                raise ToolError(f"{name}: задовгий текст (макс {spec.get('maxLength', MAX_TEXT)} символів)")
        elif typ == "array":
            if isinstance(v, str):
                s = v.strip()
                v = json.loads(s) if s.startswith("[") else [x.strip() for x in s.split(",") if x.strip()]
            if isinstance(v, tuple):
                v = list(v)
            if not isinstance(v, list):
                v = [v]
            if "maxItems" in spec and len(v) > int(spec["maxItems"]):
                raise ToolError(f"{name}: забагато елементів (макс {spec['maxItems']})")
            item = spec.get("items")
            if item:
                v = [_coerce(item, x, f"{name}[{i}]") for i, x in enumerate(v)]
        elif typ == "object":
            if isinstance(v, str):
                v = json.loads(v) if v.strip() else {}
            if not isinstance(v, dict):
                raise ValueError
    except ToolError:
        raise
    except (TypeError, ValueError, OverflowError):
        raise ToolError(f"аргумент {name} має бути {typ}") from None
    if typ in ("integer", "number"):  # out-of-range numbers are clamped: «гучність 150» means 100
        if "minimum" in spec and v < spec["minimum"]:
            v = type(v)(spec["minimum"])
        if "maximum" in spec and v > spec["maximum"]:
            v = type(v)(spec["maximum"])
    if "enum" in spec and v not in spec["enum"]:
        low = {str(e).lower(): e for e in spec["enum"]}
        key = str(v).strip().lower()
        if key in low:
            v = low[key]
        else:
            raise ToolError(f"{name} має бути одним із: {', '.join(map(str, spec['enum']))}")
    return v


def check_args(t: Tool, args: dict[str, Any] | None) -> dict[str, Any]:
    """Coerce and check arguments against the tool's schema. Unknown arguments are dropped."""
    if not isinstance(args, dict):
        args = {}
    missing = [r for r in t.required if args.get(r) is None or (isinstance(args.get(r), str) and not args[r].strip())]
    if missing:
        raise ToolError(f"не вистачає аргументів: {', '.join(missing)}")
    clean: dict[str, Any] = {}
    for k, v in args.items():
        spec = t.params.get(k)
        if spec is None or k == "ctx":
            continue
        if v is None:
            continue  # a model sending null means "not given"
        clean[k] = _coerce(spec, v, k)
    return clean


def cap(out: Any) -> Any:
    if isinstance(out, str) and len(out) > MAX_OUTPUT:
        return out[:MAX_OUTPUT] + f"\n…(обрізано, всього {len(out)} символів)"
    return out


async def run(t: Tool, args: dict[str, Any], ctx: Context) -> Any:
    """Run a tool with its time limit. Sync tools run in a worker thread."""
    clean = check_args(t, args)
    if why := gate(t.name, clean):
        raise Closed(why)
    takes_ctx = "ctx" in inspect.signature(t.func).parameters
    if takes_ctx:
        clean["ctx"] = ctx
    if inspect.iscoroutinefunction(t.func):
        coro = t.func(**clean)
    else:
        coro = asyncio.to_thread(t.func, **clean)
    try:
        return redact_any(cap(await asyncio.wait_for(coro, t.timeout)))
    except asyncio.TimeoutError:
        raise ToolError(f"не встиг за {int(t.timeout)} с") from None
