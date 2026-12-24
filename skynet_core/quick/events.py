"""Scenarios that start by themselves when something happens on the PC: a program opened or closed, headphones, the
charger, the battery, Wi-Fi, the person went away or came back.

The PC is looked at every few seconds, and only at what some switched-on scenario waits for. What was already so when
Skynet started is not an event."""

from __future__ import annotations

import asyncio
import logging
import time
from dataclasses import dataclass, field, replace
from typing import Any, Awaitable, Callable

from . import win

log = logging.getLogger(__name__)

# kind -> what it needs besides itself
KINDS = {"app_open": "app", "app_close": "app", "headphones_on": "", "headphones_off": "", "charger_on": "", "charger_off": "",
         "battery": "percent", "wifi_on": "name", "wifi_off": "name", "idle": "minutes", "back": "minutes"}
LOOK_S, SLOW_S = 2.0, 12.0  # sound devices and the network change rarely and cost more to ask about
GAP_S = 60  # one scenario, one event: not more often than once a minute
BURST, BURST_S = 6, 900  # more than this in a quarter of an hour means something is flapping: pause


@dataclass(frozen=True)
class State:
    apps: frozenset[str] | None = None
    phones: bool | None = None
    charger: bool | None = None
    battery: int | None = None
    wifi: str | None = None
    idle: float | None = None


def clean_event(raw: Any) -> dict[str, Any]:
    """One rule as it is stored; ValueError with a sentence for the person."""
    if not isinstance(raw, dict) or raw.get("on") not in KINDS:
        raise ValueError("Невідома подія")
    kind, need = raw["on"], KINDS[raw["on"]]
    out: dict[str, Any] = {"on": kind}
    if need == "app":
        app = str(raw.get("app") or "").strip()[:60]
        if not app:
            raise ValueError("Напиши, яка програма")
        out["app"] = app
    elif need == "name":
        out["name"] = str(raw.get("name") or "").strip()[:60]  # empty: any network
    elif need:
        low, high, usual = (1, 99, 20) if need == "percent" else (1, 600, 10)
        try:
            out["value"] = max(low, min(high, int(raw.get("value") or usual)))
        except (TypeError, ValueError):
            raise ValueError("Тут має бути число") from None
    return out


def is_app(asked: str, exe: str) -> bool:
    """«CS2», «Телеграм», «VS Code» against the running program's name."""
    from skynet.tools import pc

    exe = exe.replace(" ", "")
    names = {n.replace(" ", "").removesuffix(".exe") for n in pc._proc_names(asked)} | {asked.lower().replace(" ", "").removesuffix(".exe")}
    return any(exe == n or (len(n) >= 4 and exe.startswith(n)) for n in names if n)


def happened(rule: dict[str, Any], was: State, now: State) -> bool:
    kind = rule["on"]
    if kind in ("app_open", "app_close"):
        if was.apps is None or now.apps is None:
            return False
        before, after = (any(is_app(rule["app"], a) for a in s) for s in (was.apps, now.apps))
        return after and not before if kind == "app_open" else before and not after
    if kind in ("headphones_on", "headphones_off"):
        return None not in (was.phones, now.phones) and was.phones != now.phones and now.phones == (kind == "headphones_on")
    if kind in ("charger_on", "charger_off"):
        return None not in (was.charger, now.charger) and was.charger != now.charger and now.charger == (kind == "charger_on")
    if kind == "battery":
        return None not in (was.battery, now.battery) and not now.charger and was.battery > rule["value"] >= now.battery  # type: ignore[operator]
    if kind in ("wifi_on", "wifi_off"):
        if was.wifi is None or now.wifi is None or was.wifi == now.wifi:
            return False
        name = rule.get("name", "").casefold()
        there = now.wifi if kind == "wifi_on" else was.wifi
        return bool(there) and (not name or there.casefold() == name)
    if was.idle is None or now.idle is None:
        return False
    limit = rule["value"] * 60
    return was.idle < limit <= now.idle if kind == "idle" else was.idle >= limit > now.idle


def look(need: set[str], old: State, slow: bool) -> State:
    """Asks Windows only about what is needed; a question that fails leaves the old answer."""
    def ask(what: str, fn: Callable[[], Any], before: Any) -> Any:
        try:
            return fn()
        except Exception as e:  # noqa: BLE001 - a missing sound driver must not stop the rest
            if what not in _failed:
                _failed.add(what)
                log.warning("cannot watch %s: %s", what, e)
            return before

    new = State()
    if need & {"app_open", "app_close"}:
        new = replace(new, apps=ask("programs", lambda: frozenset(win.running()), old.apps))
    if need & {"charger_on", "charger_off", "battery"}:
        plug, percent = ask("power", win.power, (old.charger, old.battery))
        new = replace(new, charger=plug, battery=percent)
    if need & {"idle", "back"}:
        new = replace(new, idle=ask("idle", win.idle_seconds, old.idle))
    if need & {"headphones_on", "headphones_off"}:
        new = replace(new, phones=ask("sound", win.headphones, old.phones) if slow or old.phones is None else old.phones)
    if need & {"wifi_on", "wifi_off"}:
        new = replace(new, wifi=ask("network", win.wifi, old.wifi) if slow or old.wifi is None else old.wifi)
    return new


_failed: set[str] = set()


@dataclass
class Watch:
    """start(scenario) runs it; scenarios() lists them with their triggers; note(text) tells the person."""

    scenarios: Callable[[], list[dict[str, Any]]]
    start: Callable[[dict[str, Any], dict[str, Any]], Awaitable[None]]
    note: Callable[[str], None] = lambda _: None
    clock: Callable[[], float] = time.monotonic
    state: State = field(default_factory=State)
    fired: dict[tuple[str, str], list[float]] = field(default_factory=dict)

    def rules(self) -> list[tuple[dict[str, Any], dict[str, Any]]]:
        return [(s, r) for s in self.scenarios() if s.get("enabled", True) for r in s.get("triggers", {}).get("events", [])]

    async def feed(self, now: State) -> int:
        """The next state of the PC. Starts what it brings."""
        was, self.state = self.state, now
        n = 0
        for sc, rule in self.rules():
            if not happened(rule, was, now) or not self._may(sc, rule):
                continue
            try:
                await self.start(sc, rule)
                n += 1
            except Exception:  # noqa: BLE001 - one broken scenario must not stop the watch
                log.exception("scenario %s did not start", sc.get("name"))
        return n

    def _may(self, sc: dict[str, Any], rule: dict[str, Any]) -> bool:
        key, t = (str(sc["id"]), repr(sorted(rule.items()))), self.clock()
        times = [x for x in self.fired.get(key, []) if t - x < BURST_S]
        if times and t - times[-1] < GAP_S:
            return False
        if len(times) >= BURST:
            if len(times) == BURST:
                self.note(f"«{sc['name']}» запускався забагато разів поспіль, роблю паузу на 15 хв")
                times.append(t)  # said once
                self.fired[key] = times
            return False
        self.fired[key] = [*times, t]
        return True

    async def run(self) -> None:
        turn = 0
        while True:
            need = {r["on"] for _, r in self.rules()}
            if need:
                slow = turn % int(SLOW_S / LOOK_S) == 0
                await self.feed(await asyncio.to_thread(look, need, self.state, slow))
            else:
                self.state = State()
            turn += 1
            await asyncio.sleep(LOOK_S)
