"""Сценарії: сховище, перевірка графа, тригери (фраза в чаті, розклад) і історія запусків.

Сценарій — граф вузлів, який виконується БЕЗ моделі (див. `scenario_engine`). Запускається вручну, фразою в чаті
або за розкладом (щодня, у певні дні тижня зі своїм часом для кожного дня, діапазон дат, кожні N хвилин, одноразово).
"""

from __future__ import annotations

import difflib
import re
import uuid
from collections.abc import Callable
from datetime import date, datetime, timedelta
from typing import Any, Protocol

from .types import AppError, NotFound
from .nodes import BUILTIN_TYPES

MAX_NODES = 300
MAX_EDGES = 800
MAX_PHRASES = 12
MAX_RULES = 20
HISTORY_KEEP = 10
_TIME = re.compile(r"^([01]?\d|2[0-3]):([0-5]\d)$")
_DATE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
_AT = re.compile(r"^\d{4}-\d{2}-\d{2}[T ]([01]\d|2[0-3]):[0-5]\d$")


class ListStore(Protocol):
    def load(self) -> list[dict[str, Any]]: ...
    def save(self, items: list[dict[str, Any]]) -> None: ...


# ------------------------------------------------------------------ розклад


def _days(raw: Any) -> list[int]:
    return sorted({int(x) for x in (raw or []) if isinstance(x, (int, str)) and str(x).isdigit() and 0 <= int(x) <= 6})


def _hhmm(v: Any) -> str:
    s = str(v or "").strip()
    m = _TIME.match(s)
    if not m:
        raise AppError(f"Час має вигляд HH:MM, а не «{s[:20]}»")
    return f"{int(m.group(1)):02d}:{m.group(2)}"


def _opt_date(v: Any) -> str:
    s = str(v or "").strip()
    if not s:
        return ""
    if not _DATE.match(s):
        raise AppError(f"Дата має вигляд РРРР-ММ-ДД, а не «{s[:20]}»")
    return s


def clean_rule(raw: Any) -> dict[str, Any]:
    if not isinstance(raw, dict):
        raise AppError("Правило розкладу має бути об'єктом")
    kind = raw.get("kind")
    base = {"from": _opt_date(raw.get("from")), "to": _opt_date(raw.get("to"))}
    if kind == "daily":
        return {"kind": "daily", "time": _hhmm(raw.get("time")), "weekdays": _days(raw.get("weekdays")), **base}
    if kind == "slots":
        slots = [{"weekdays": _days(s.get("weekdays")), "time": _hhmm(s.get("time"))} for s in (raw.get("slots") or [])[:14] if isinstance(s, dict)]
        if not slots:
            raise AppError("Додай хоча б один час")
        return {"kind": "slots", "slots": slots, **base}
    if kind == "interval":
        every = max(1, min(int(raw.get("every") or 30), 1440))
        return {"kind": "interval", "every": every, "unit": "hour" if raw.get("unit") == "hour" else "min", "start": _hhmm(raw.get("start") or "00:00"),
                "end": _hhmm(raw.get("end") or "23:59"), "weekdays": _days(raw.get("weekdays")), **base}
    if kind == "once":
        at = str(raw.get("at") or "").strip().replace(" ", "T")
        if not _AT.match(at):
            raise AppError("Одноразовий запуск: дата й час мають вигляд РРРР-ММ-ДДTГГ:ХХ")
        return {"kind": "once", "at": at[:16]}
    raise AppError("Невідомий тип правила розкладу")


def _in_range(rule: dict[str, Any], d: date) -> bool:
    lo, hi = rule.get("from") or "", rule.get("to") or ""
    return (not lo or d.isoformat() >= lo) and (not hi or d.isoformat() <= hi)


def rule_fires(rule: dict[str, Any], now: datetime, idx: int = 0) -> str | None:
    """Ключ запуску, якщо правило спрацьовує саме цієї хвилини (ключ — для дедуплікації), інакше None."""
    hhmm, day, wd = now.strftime("%H:%M"), now.date(), now.weekday()
    kind = rule.get("kind")
    if kind == "once":
        return f"{idx}:{rule['at']}" if rule.get("at", "")[:16] == now.strftime("%Y-%m-%dT%H:%M") else None
    if not _in_range(rule, day):
        return None
    if kind == "daily":
        if rule["time"] == hhmm and (not rule.get("weekdays") or wd in rule["weekdays"]):
            return f"{idx}:{day}:{hhmm}"
    elif kind == "slots":
        for j, s in enumerate(rule["slots"]):
            if s["time"] == hhmm and (not s["weekdays"] or wd in s["weekdays"]):
                return f"{idx}.{j}:{day}:{hhmm}"
    elif kind == "interval":
        if rule.get("weekdays") and wd not in rule["weekdays"]:
            return None
        h, m = (int(x) for x in rule["start"].split(":"))
        eh, em = (int(x) for x in rule["end"].split(":"))
        cur, a, b = now.hour * 60 + now.minute, h * 60 + m, eh * 60 + em
        step = rule["every"] * (60 if rule.get("unit") == "hour" else 1)
        if a <= cur <= b and (cur - a) % step == 0:
            return f"{idx}:{day}:{hhmm}"
    return None


def next_fires(rules: list[dict[str, Any]], start: datetime, n: int = 5, days: int = 45) -> list[str]:
    """Найближчі запуски (для підказки в редакторі)."""
    out: list[str] = []
    t = start.replace(second=0, microsecond=0) + timedelta(minutes=1)
    end = t + timedelta(days=days)
    while t < end and len(out) < n:
        if any(rule_fires(r, t, i) for i, r in enumerate(rules)):
            out.append(t.strftime("%Y-%m-%d %H:%M"))
        t += timedelta(minutes=1)
    return out


# ------------------------------------------------------------------ фрази


def normalize(text: str) -> str:
    t = text.lower().replace("ё", "е").replace("ґ", "г").replace("ʼ", "'").replace("’", "'")
    t = re.sub(r"[^\w\s']", " ", t, flags=re.UNICODE)
    return re.sub(r"\s+", " ", t).strip()


def _rest_original(text: str, plen: int) -> str:
    """Залишок повідомлення після перших `plen` слів, з оригінальним регістром і розділовими знаками."""
    tokens, seen = text.split(), 0
    for i, tok in enumerate(tokens):
        if normalize(tok):
            seen += 1
            if seen == plen:
                return " ".join(tokens[i + 1 :]).strip(" ,.;:!?—-")
    return ""


def uses_input(scenario: dict[str, Any]) -> bool:
    """Does the scenario read what was said after its phrase ({{input.rest}} / {{input.text}})?"""
    import json as _json

    return "input." in _json.dumps(scenario.get("nodes", []), ensure_ascii=False)


def phrase_match(text: str, phrase: str) -> tuple[bool, str]:
    """(збіг, залишок тексту після фрази). Збіг: фраза на початку повідомлення або майже ідентична йому."""
    t, p = normalize(text), normalize(phrase)
    if not p or not t:
        return False, ""
    plen = len(p.split())
    if t == p:
        return True, ""
    if t.startswith(p + " "):
        return True, _rest_original(text, plen)
    words = t.split()
    head = " ".join(words[:plen])
    if len(words) <= plen + 1 and difflib.SequenceMatcher(None, t, p).ratio() >= 0.88:
        return True, ""
    if head and difflib.SequenceMatcher(None, head, p).ratio() >= 0.9:
        return True, _rest_original(text, plen)
    return False, ""


# ------------------------------------------------------------------ перевірка графа


def clean_scenario(raw: dict[str, Any], known_tools: Callable[[], set[str]] | None = None) -> dict[str, Any]:
    if not isinstance(raw, dict):
        raise AppError("Сценарій має бути об'єктом")
    name = str(raw.get("name") or "").strip()[:80]
    if not name:
        raise AppError("Дай сценарію назву")
    nodes_in, edges_in = raw.get("nodes") or [], raw.get("edges") or []
    if len(nodes_in) > MAX_NODES or len(edges_in) > MAX_EDGES:
        raise AppError(f"Забагато вузлів (максимум {MAX_NODES}) або зв'язків (максимум {MAX_EDGES})")
    tools = known_tools() if known_tools else None
    nodes: list[dict[str, Any]] = []
    ids: set[str] = set()
    for n in nodes_in:
        if not isinstance(n, dict):
            raise AppError("Некоректний вузол")
        nid, typ = str(n.get("id") or "")[:40], str(n.get("type") or "")
        if not re.fullmatch(r"[A-Za-z0-9_-]{1,40}", nid) or nid in ids:
            raise AppError(f"Некоректний або повторний id вузла «{nid}»")
        if typ not in BUILTIN_TYPES and not (typ.startswith("tool:") and (tools is None or typ[5:] in tools)):
            raise AppError(f"Невідомий тип вузла «{typ[:40]}»")
        params = n.get("params") if isinstance(n.get("params"), dict) else {}
        if len(repr(params)) > 20000:
            raise AppError("Занадто великі параметри вузла")
        ids.add(nid)
        nodes.append({"id": nid, "type": typ, "name": str(n.get("name") or "")[:40], "x": float(n.get("x") or 0), "y": float(n.get("y") or 0), "params": params})
    edges: list[dict[str, Any]] = []
    for e in edges_in:
        if not isinstance(e, dict) or e.get("from") not in ids or e.get("to") not in ids:
            continue  # ребро до видаленого вузла мовчки відкидаємо
        edges.append({"id": str(e.get("id") or uuid.uuid4().hex[:8])[:40], "from": e["from"], "port": str(e.get("port") or "out")[:20], "to": e["to"]})
    trig = raw.get("triggers") if isinstance(raw.get("triggers"), dict) else {}
    phrases = [str(p).strip()[:100] for p in (trig.get("phrases") or []) if str(p).strip()][:MAX_PHRASES]
    rules = [clean_rule(r) for r in (trig.get("schedule") or [])[:MAX_RULES]]
    from ..control import normalize_hotkey
    from ..quick.events import clean_event

    try:
        events = [clean_event(e) for e in (trig.get("events") or [])[:MAX_RULES]]
    except ValueError as e:
        raise AppError(str(e)) from None
    hotkeys: list[str] = []
    from_nodes = [str((n.get("params") or {}).get("keys") or "") for n in nodes if n["type"] == "hotkey"]
    for h in [*(trig.get("hotkeys") or []), *[x for x in from_nodes if x.strip()]][:5]:
        try:
            k = normalize_hotkey(str(h))
        except ValueError as e:
            raise AppError(f"Гаряча клавіша «{str(h)[:30]}»: {e}") from None
        if k not in hotkeys:
            hotkeys.append(k)
    return {"name": name, "description": str(raw.get("description") or "")[:300], "enabled": bool(raw.get("enabled", True)), "nodes": nodes, "edges": edges,
            "triggers": {"phrases": phrases, "schedule": rules, "hotkeys": hotkeys, "events": events, "exact": bool(trig.get("exact"))}, "view": raw.get("view") if isinstance(raw.get("view"), dict) else {}}


class ScenarioService:
    def __init__(self, store: ListStore, history: ListStore, known_tools: Callable[[], set[str]] | None = None, now: Callable[[], datetime] = datetime.now) -> None:
        self._store, self._history, self._known, self._now = store, history, known_tools, now
        self._items: list[dict[str, Any]] = store.load()
        for s in self._items:  # an older window left its own draft id («new…») on what it saved, and then could not delete it
            if str(s.get("id", "")).startswith("new"):
                s["id"] = "s" + uuid.uuid4().hex[:8]
                store.save(self._items)
        self._runs: list[dict[str, Any]] = history.load()
        self.on_change: Callable[[], None] | None = None  # the runner re-registers hotkeys after every change

    def _changed(self) -> None:
        self._store.save(self._items)
        if self.on_change is not None:
            try:
                self.on_change()
            except Exception:  # noqa: BLE001 - a hotkey problem must not lose the saved scenario
                pass

    def list(self) -> list[dict[str, Any]]:
        return [dict(s) for s in self._items]

    def get(self, ref: str) -> dict[str, Any] | None:
        r = ref.strip().lower()
        for s in self._items:
            if s["id"].lower() == r or s["name"].strip().lower() == r:
                return s
        for s in self._items:
            if r and r in s["name"].strip().lower():
                return s
        return None

    def require(self, ref: str) -> dict[str, Any]:
        s = self.get(ref)
        if s is None:
            raise NotFound("Сценарію немає", id=ref)
        return s

    def save(self, raw: dict[str, Any], sid: str | None = None, author: str = "user") -> dict[str, Any]:
        data = clean_scenario(raw, self._known)
        now = self._now().isoformat(timespec="seconds")
        if sid is None and raw.get("id"):
            sid = str(raw["id"])
            if sid.startswith(("new", "ex")):  # the window's own mark for «not saved yet»
                sid = None
        existing = next((s for s in self._items if s["id"] == sid), None) if sid else None
        for hk in data["triggers"]["hotkeys"]:
            other = next((s for s in self._items if s["id"] != sid and hk in s.get("triggers", {}).get("hotkeys", [])), None)
            if other is not None:
                raise AppError(f"Клавіша {hk} уже запускає «{other['name']}»")
        if existing is not None:
            existing.update(data, updated=now)
            existing["author"] = author  # правка в редакторі = користувач переглянув сценарій; агент існуючі не змінює (він лише створює нові)
            item = existing
        else:
            if any(s["name"].strip().lower() == data["name"].strip().lower() for s in self._items):
                raise AppError(f"Сценарій «{data['name']}» уже є — обери іншу назву")
            item = {"id": sid or "s" + uuid.uuid4().hex[:8], **data, "author": author, "created": now, "updated": now, "fired": []}
            self._items.append(item)
        self._changed()
        return item

    def delete(self, sid: str) -> None:
        s = self.require(sid)
        self._items.remove(s)
        self._runs = [r for r in self._runs if r.get("scenario") != s["id"]]
        self._changed()
        self._history.save(self._runs)

    def set_enabled(self, sid: str, enabled: bool) -> dict[str, Any]:
        s = self.require(sid)
        s["enabled"] = enabled
        if enabled and s.get("author") == "account":  # came from another device; switching it on means the person looked at it
            s["author"] = "user"
        self._changed()
        return s

    # ---- тригери ----
    def match_chat(self, text: str) -> tuple[dict[str, Any], dict[str, Any]] | None:
        """Сценарій, чия фраза-тригер збігається з повідомленням користувача (раніше, ніж воно піде моделі)."""
        text = re.sub(r"^\s*(скайнет|skynet)[\s,!.:]*", "", text, flags=re.IGNORECASE) or text  # «Скайнет, протокол гра»
        best: tuple[int, dict[str, Any], str] | None = None
        for s in self._items:
            if not s.get("enabled", True):
                continue
            for ph in s.get("triggers", {}).get("phrases", []):
                ok, rest = phrase_match(text, ph)
                if s["triggers"].get("exact") and normalize(text) != normalize(ph):
                    continue  # «гучність 80» is not «гучність 30»: steps kept from a done task fit only its own words
                if ok and rest and str(s.get("author", "")).startswith("plugin:") and not uses_input(s):
                    continue  # "відкрий ворд і напиши лист": a plugin's command would drop the rest, so the agent takes it
                if ok and (best is None or len(ph) > best[0]):
                    best = (len(ph), s, rest)
        if best is None:
            from .protocols import match_protocol

            return match_protocol(self, text)  # «протокол робота» finds the protocol by its name
        return best[1], {"text": text, "rest": best[2], "trigger": "chat"}

    def due(self, now: datetime | None = None) -> list[tuple[dict[str, Any], str]]:
        """Сценарії, що за розкладом мають запуститись цієї хвилини. Ключ запам'ятовується: повторно (і після перезапуску) не спрацює."""
        now = now or self._now()
        out: list[tuple[dict[str, Any], str]] = []
        changed = False
        for s in self._items:
            if not s.get("enabled", True):
                continue
            fired: list[str] = s.setdefault("fired", [])
            for i, rule in enumerate(s.get("triggers", {}).get("schedule", [])):
                key = rule_fires(rule, now, i)
                if key and key not in fired:
                    fired.append(key)
                    del fired[:-40]
                    out.append((s, key))
                    changed = True
        if changed:
            self._store.save(self._items)
        return out

    # ---- історія ----
    def record(self, sid: str, entry: dict[str, Any]) -> None:
        self._runs.append({"scenario": sid, **entry})
        mine = [r for r in self._runs if r.get("scenario") == sid]
        for old in mine[:-HISTORY_KEEP]:
            self._runs.remove(old)
        self._history.save(self._runs)
        s = next((x for x in self._items if x["id"] == sid), None)
        if s is not None:
            s["last_run"] = {k: entry.get(k) for k in ("at", "ok", "trigger", "error", "ms")}
            self._store.save(self._items)

    def history(self, sid: str) -> list[dict[str, Any]]:
        return [r for r in reversed(self._runs) if r.get("scenario") == sid]
