"""The alarm clock of this computer. The list is kept here and rung from here, not from the window: a page that nobody has
clicked yet may not make a sound, and the window may be closed to the tray.

The alarm is meant to wake somebody: it ignores quiet hours, turns the computer's sound up little by little and puts it
back afterwards. Nobody answered for five minutes: silence, and once more in ten, three times in all. A sleeping computer
is asked to wake up (Windows may refuse that on a battery); one that is switched off cannot ring, and says so later.
"""
from __future__ import annotations

import asyncio
import json
import logging
import re
import sys
import time
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any, Callable

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

log = logging.getLogger(__name__)
SOUNDS = Path(__file__).resolve().parent.parent / "desktop" / "ui" / "v2" / "sounds"
MOST = 20
LATE = 15 * 60  # the computer woke a little after the hour: still ring
RING, AGAIN, TIMES = 5 * 60, 10 * 60, 3
SOFT, LOUD, GROW = .35, .85, 45  # share of the full volume, and the seconds from one to the other
TIME = re.compile(r"([01]\d|2[0-3]):[0-5]\d")


def when(at: str, days: list[int], now: float) -> float:
    """The next moment of this alarm after `now`. No days: the nearest such hour."""
    t = datetime.fromtimestamp(now)
    first = t.replace(hour=int(at[:2]), minute=int(at[3:]), second=0, microsecond=0)
    for n in range(8):
        d = first + timedelta(days=n)
        if d.timestamp() > now and (not days or d.weekday() in days):
            return d.timestamp()
    return (first + timedelta(days=7)).timestamp()


class Speaker:
    """The sound itself. Without Windows it stays silent and says so."""

    def __init__(self) -> None:
        self.able = sys.platform == "win32"

    def play(self, name: str, loop: bool = False) -> bool:
        if not self.able:
            return False
        import winsound

        try:
            winsound.PlaySound(str(SOUNDS / name), winsound.SND_FILENAME | winsound.SND_ASYNC | winsound.SND_NODEFAULT
                               | (winsound.SND_LOOP if loop else 0))
            return True
        except RuntimeError as e:  # no sound device at all
            log.warning("cannot play %s: %s", name, e)
            return False

    def stop(self) -> None:
        if self.able:
            import winsound

            winsound.PlaySound(None, 0)

    def level(self) -> dict[str, Any] | None:
        from .system_tools import volume_get

        try:
            return volume_get() if self.able else None
        except Exception:  # noqa: BLE001 - no device: nothing to turn up
            return None

    def turn(self, level: float, muted: bool) -> None:
        from .system_tools import volume_put

        try:
            volume_put(level, muted)
        except Exception as e:  # noqa: BLE001
            log.warning("cannot change the volume: %s", e)


class Waker:
    """Asks Windows to wake the computer for the next alarm."""

    def __init__(self) -> None:
        self.at, self.handle = 0.0, None

    def set(self, at: float) -> None:
        if sys.platform != "win32" or at == self.at:
            return
        import ctypes
        from ctypes import wintypes

        self.at = at
        k = ctypes.WinDLL("kernel32", use_last_error=True)
        k.CreateWaitableTimerW.restype = wintypes.HANDLE
        k.CreateWaitableTimerW.argtypes = [ctypes.c_void_p, wintypes.BOOL, wintypes.LPCWSTR]
        k.CancelWaitableTimer.argtypes = [wintypes.HANDLE]
        k.SetWaitableTimer.argtypes = [wintypes.HANDLE, ctypes.POINTER(ctypes.c_longlong), wintypes.LONG, ctypes.c_void_p,
                                       ctypes.c_void_p, wintypes.BOOL]
        self.handle = self.handle or k.CreateWaitableTimerW(None, True, None)
        if not self.handle:
            return
        if not at:
            k.CancelWaitableTimer(self.handle)
            return
        due = ctypes.c_longlong(int((at - 20 + 11644473600) * 10_000_000))  # 20 seconds earlier: it wakes up slowly
        k.SetWaitableTimer(self.handle, ctypes.byref(due), 0, None, None, True)

    @staticmethod
    def hold() -> None:
        """While it rings the computer neither sleeps nor turns the screen off. Said again and again, so nothing is left behind."""
        if sys.platform == "win32":
            import ctypes

            ctypes.windll.kernel32.SetThreadExecutionState(1 | 2)


class Alarms:
    def __init__(self, folder: Path | None, tell: Callable[[str, dict[str, Any]], None], speaker: Any = None,
                 now: Callable[[], float] = time.time) -> None:
        self.file = folder / "alarms.json" if folder else None
        self.tell, self.speaker, self.now, self.waker = tell, speaker or Speaker(), now, Waker()
        self.list: list[dict[str, Any]] = []
        self.again: dict[str, Any] | None = None  # rings once more: {id, time, title, at, tries}
        self.ringing: dict[str, Any] | None = None
        self.missed = ""
        self.job: asyncio.Task[None] | None = None
        self.bell: asyncio.Task[None] | None = None
        self._load()

    # ---- the list
    def _load(self) -> None:
        try:
            raw = json.loads(self.file.read_text("utf-8")) if self.file else {}
            self.list = [self._clean(a) | {"at": float(a.get("at") or 0)} for a in raw.get("list", [])][:MOST]
            again = raw.get("again")
            self.again = again if isinstance(again, dict) and isinstance(again.get("at"), (int, float)) else None
        except FileNotFoundError:
            pass
        except (OSError, ValueError, TypeError, AttributeError) as e:
            log.warning("alarms are unreadable: %s", e)

    def _save(self) -> None:
        if self.file:
            self.file.parent.mkdir(parents=True, exist_ok=True)
            tmp = self.file.with_suffix(".tmp")
            tmp.write_text(json.dumps({"list": self.list, "again": self.again}, ensure_ascii=False), "utf-8")
            tmp.replace(self.file)
        self.waker.set(self._soonest())

    def _soonest(self) -> float:
        return min([a["at"] for a in self.list if a["on"]] + ([self.again["at"]] if self.again else []), default=0.0)

    @staticmethod
    def _clean(a: dict[str, Any]) -> dict[str, Any]:
        if not TIME.fullmatch(str(a.get("time", ""))):
            raise ValueError("Не зрозумів час")
        return {"id": int(a["id"]), "time": a["time"], "days": sorted({int(d) for d in a.get("days") or [] if 0 <= int(d) < 7}),
                "title": str(a.get("title") or "").strip()[:60], "on": bool(a.get("on", True))}

    def set(self, rows: list[dict[str, Any]]) -> dict[str, Any]:
        if len(rows) > MOST:
            raise ValueError("Забагато будильників, прибери зайві")
        old, now, out = {a["id"]: a for a in self.list}, self.now(), []
        for a in map(self._clean, rows):
            was = old.get(a["id"])
            same = was and was["on"] and all(was[k] == a[k] for k in ("time", "days"))
            out.append(a | {"at": was["at"] if same else when(a["time"], a["days"], now) if a["on"] else 0})
        self.list = out
        if self.again and not any(a["id"] == self.again["id"] for a in out):
            self.again = None
        self._save()
        self.tell("alarm.changed", {})
        return self.view()

    def view(self) -> dict[str, Any]:
        return {"list": [{k: v for k, v in a.items() if k != "at"} | {"next": int(a["at"] * 1000) if a["on"] else 0} for a in self.list],
                "later": int(self.again["at"] * 1000) if self.again else 0, "ringing": self.ringing, "missed": self.missed,
                "quiet": False, "full": True}

    # ---- the clock
    def start(self) -> None:
        self.waker.set(self._soonest())
        self.job = asyncio.create_task(self._clock())

    async def stop(self) -> None:
        for t in (self.job, self.bell):
            if t:
                t.cancel()
        await asyncio.gather(*(t for t in (self.job, self.bell) if t), return_exceptions=True)

    async def _clock(self) -> None:
        while True:
            try:
                self.tick()
            except Exception:  # noqa: BLE001 - one bad alarm must not stop the clock
                log.exception("alarm tick failed")
            await asyncio.sleep(1)

    def tick(self) -> None:
        now, due, changed = self.now(), [], False
        for a in self.list:
            if not a["on"]:
                continue
            if a["at"] <= now:
                changed = True
                if now - a["at"] <= LATE:
                    due.append({k: a[k] for k in ("id", "time", "title")} | {"tries": 1})
                else:
                    self.missed = a["time"]
                a["at"] = when(a["time"], a["days"], now) if a["days"] else 0
                a["on"] = bool(a["days"])
            elif f"{datetime.fromtimestamp(a['at']):%H:%M}" != a["time"]:  # another time zone, or summer time
                at = when(a["time"], a["days"], now)
                changed, a["at"] = changed or at != a["at"], at
        if self.again and self.again["at"] <= now:
            it, self.again, changed = self.again, None, True
            if now - it["at"] <= LATE:
                due.append({k: it[k] for k in ("id", "time", "title", "tries")})
            else:
                self.missed = it["time"]
        if changed:
            self._save()
        if due:
            self.ring(due[0])
        elif changed:
            self.tell("alarm.changed", {})

    # ---- ringing
    def ring(self, it: dict[str, Any]) -> None:
        if self.ringing:
            return
        self.ringing, self.again, self.missed = it, None, ""
        self.tell("alarm.ring", it)
        self.bell = asyncio.create_task(self._ring(it))

    async def _ring(self, it: dict[str, Any]) -> None:
        s, was = self.speaker, await asyncio.to_thread(self.speaker.level)
        begun, mine = time.monotonic(), None
        try:
            if was:
                mine = max(SOFT, 0 if was["muted"] else was["level"])
                await asyncio.to_thread(s.turn, mine, False)
            s.play("alarm.wav", True)  # from this very thread, the one that stops it: it returns at once
            top = max(LOUD, mine or 0)
            low = mine or 0
            while (gone := time.monotonic() - begun) < RING:
                self.waker.hold()
                await asyncio.sleep(1)
                if mine is None:
                    continue
                cur = await asyncio.to_thread(s.level)
                if not cur or cur["muted"] or abs(cur["level"] - mine) > .03:
                    mine = was = None  # the person turned it themselves: leave it so
                    continue
                want = min(top, low + (top - low) * (gone + 1) / GROW)
                if want > mine:
                    mine = want
                    await asyncio.to_thread(s.turn, mine, False)
            if it["tries"] < TIMES:
                self._later(it, it["tries"] + 1)
            self.ringing = None
            self._save()
            self.tell("alarm.stop", {"later": bool(self.again)})
        finally:
            s.stop()
            if was:
                await asyncio.shield(asyncio.to_thread(s.turn, was["level"], was["muted"]))

    def _later(self, it: dict[str, Any], tries: int) -> None:
        self.again = {k: it[k] for k in ("id", "time", "title")} | {"at": self.now() + AGAIN, "tries": tries}

    async def do(self, action: str) -> dict[str, Any]:
        it = self.ringing
        if action in ("stop", "later") and it:
            self.ringing = None
            if self.bell:
                self.bell.cancel()
                await asyncio.gather(self.bell, return_exceptions=True)
            if action == "later" and it["id"]:
                self._later(it, 1)
            self._save()
            self.tell("alarm.stop", {"later": bool(self.again)})
        elif action == "enough":
            self.again = None
            self._save()
        elif action == "seen":
            self.missed = ""
        elif action == "test" and not it:
            self.ring({"id": 0, "time": f"{datetime.fromtimestamp(self.now()):%H:%M}", "title": "", "tries": TIMES})
        return self.view()

    def chime(self) -> bool:
        """The other sound: a reminder, a timer. It never takes the place of the alarm."""
        return self.ringing is None and self.speaker.play("notify.wav")

    # ---- for the agent
    def put(self, at: str, days: list[int] | None = None, title: str | None = None) -> dict[str, Any]:
        """The same hour again changes that alarm, it does not make a second one."""
        rows = [dict(a) for a in self.list]
        it = next((a for a in rows if a["time"] == at), None)
        if it is None:
            it = {"id": next(n for n in range(1, MOST + 2) if all(a["id"] != n for a in rows)), "time": at, "days": [], "title": ""}
            rows.append(it)
        it.update({"on": True} | ({"days": days} if days is not None else {}) | ({"title": title} if title is not None else {}))
        self.set(rows)
        return next(a for a in self.list if a["id"] == it["id"])

    def off(self, at: str) -> list[str]:
        """Turns off the alarms of this hour, or all of them."""
        hit = [a["time"] for a in self.list if a["on"] and at in ("", a["time"])]
        self.again = None
        self.set([dict(a) | {"on": a["on"] and a["time"] not in hit} for a in self.list])
        return hit


class Row(BaseModel):
    id: int = Field(ge=1, le=999)
    time: str = Field(max_length=5)
    days: list[int] = Field(default=[], max_length=7)
    title: str = Field(default="", max_length=60)
    on: bool = True


class ListIn(BaseModel):
    rows: list[Row] = Field(alias="list", max_length=50)


class DoIn(BaseModel):
    action: str = Field(pattern="^(stop|later|enough|seen|test)$")


def alarm_router(alarms: Alarms) -> APIRouter:
    router = APIRouter()

    @router.get("/alarms")
    async def show() -> dict[str, Any]:
        return alarms.view()

    @router.put("/alarms")
    async def put(body: ListIn) -> dict[str, Any]:
        try:
            return alarms.set([a.model_dump() for a in body.rows])
        except ValueError as e:
            raise HTTPException(400, {"message": str(e)}) from None

    @router.post("/alarms/do")
    async def do(body: DoIn) -> dict[str, Any]:
        return await alarms.do(body.action)

    @router.post("/alarms/chime")
    async def chime() -> dict[str, Any]:
        return {"ok": alarms.chime()}

    return router
