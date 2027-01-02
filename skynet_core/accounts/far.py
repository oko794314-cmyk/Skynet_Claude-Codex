"""The computer obeys the person's phone: takes a task, shows its screen, asks for a permission, all as a chat.

It works over the account on Firebase and only while the person has allowed it on this computer. In the base (`far/<this device>`):
`on` is the pulse, `ask/0…9` are the words of the phone, `say/0…19` the answers, one for each task and rewritten as it goes,
`pic` is the latest screen, `tip` says which answer has changed. Everything except the pulse and the tip is sealed with the account key,
so neither Google nor a stranger can read the screen or give an order. Old and repeated orders are thrown away.
"""

from __future__ import annotations

import asyncio
import ctypes
import json
import logging
import secrets
import sys
import time
from collections.abc import Awaitable, Callable
from typing import Any

import httpx

from .e2e import Keys, b64
from .fire import NOW, Denied, Fire, table, tariff
from .store import AccountError
from .wire import Wire, able

log = logging.getLogger("skynet.far")
FRESH = 15 * 60  # an order older than this is not obeyed: the person has long forgotten it
PULSE = 60
KEPT = 20  # answers in the base
PIC_EVERY = 4.0
LIVE = 40  # seconds the live picture goes on after the phone last said that somebody is looking
FRAME = 1.0  # the shortest time between two live pictures
SOON = 12  # a click older than this is thrown away: the screen has changed since the finger touched it
QUICK = 0.35  # …and right after the person has moved the mouse or typed
MAX_TEXT, MAX_PIC = 30_000, 900_000  # as in the rules


class Desk:
    """What the computer can do for the phone. The server fills it in; tests give their own."""

    def __init__(self, start: Callable[[str, list[dict[str, str]]], Awaitable[Any]], cancel: Callable[[str], Awaitable[Any]],
                 answer: Callable[[str, str, bool], Awaitable[Any]], shot: Callable[[], bytes], glance: Callable[[], bytes] | None = None,
                 hand: Callable[[Any], Any] | None = None, reel: Callable[[], Callable[[], Any]] | None = None,
                 let_go: Callable[[], None] | None = None) -> None:
        self.start, self.cancel, self.answer, self.shot = start, cancel, answer, shot
        self.glance = glance or shot  # a lighter picture for looking live
        self.hand = hand or (lambda acts: "Цей комп'ютер не вміє слухати мишку з телефона")
        self.reel, self.let_go = reel, let_go or (lambda: None)  # the screen as video


def screen_jpeg(width: int = 1280, qualities: tuple[int, ...] = (58, 40, 25)) -> bytes:
    """The screen as the agent sees it: windows with keys, passwords and money are blacked out."""
    from skynet.tools import screen

    img = screen.look(width)[0]
    for quality in qualities:
        raw = screen.jpeg(img, quality)
        if len(raw) < 450_000:
            return raw
    return screen.jpeg(img.resize((img.width // 2, img.height // 2)), 40)


def screen_glance() -> bytes:
    """For the live picture: about a third of the weight, the text of the windows can still be read."""
    return screen_jpeg(1100, (38, 25))


def screen_reel() -> Callable[[], Any]:
    from skynet.tools.screen import Reel

    return Reel().next


def by_hand(acts: Any) -> Any:
    from skynet.tools import by_hand

    return by_hand.copied() if acts == [{"k": "copied"}] else by_hand.act(acts)


def let_go() -> None:
    from skynet.tools import by_hand

    by_hand.let_go()


def stay_awake(yes: bool) -> None:
    """A sleeping computer does not hear the phone. On a battery it may sleep as usual."""
    if sys.platform != "win32":
        return
    power = (ctypes.c_ubyte * 12)()
    plugged = ctypes.windll.kernel32.GetSystemPowerStatus(ctypes.byref(power)) and power[0] == 1
    ctypes.windll.kernel32.SetThreadExecutionState(0x80000000 | (1 if yes and plugged else 0))


class Far:
    def __init__(self, client: Any, desk: Desk | None = None) -> None:
        self.client, self.desk = client, desk
        self.job: asyncio.Task[None] | None = None  # the line to the phone
        self.work: asyncio.Task[None] | None = None  # the task being done
        self.watch: asyncio.Task[None] | None = None  # the live picture, while somebody looks
        self.watch_until, self.watch_last = 0.0, b""
        self.touched, self.note = asyncio.Event(), ""  # the person's hand moved something; what to tell them about it
        self.quick_until = 0.0
        self.wire: Wire | None = None  # the straight line, when the networks let it through
        self.reply: dict[str, str] | None = None  # this computer's half of it, until the phone has come
        self.replied = False
        self.wiring: asyncio.Task[None] | None = None
        self.chores: set[asyncio.Task[Any]] = set()
        self.run: Any = None
        self.now: dict[str, Any] | None = None  # the answer being written
        self.past: list[dict[str, str]] = []
        self.seen: dict[str, float] = {}
        self.change = self.slot = 0
        self.pic_at = 0.0
        self.saying: asyncio.Lock = asyncio.Lock()
        self.fire: Fire | None = None

    # --- the switch -----------------------------------------------------
    @property
    def on(self) -> bool:
        return bool(self.client.state.get("far"))

    async def status(self) -> dict[str, Any]:
        fire = await self.client.firebase()
        return {"on": self.on, "can": bool(fire and self.client.state["token"])}

    async def switch(self, on: bool) -> dict[str, Any]:
        if on and not (await self.status())["can"]:
            raise AccountError(400, "far", "Спершу увійди в акаунт у хмарі: через нього телефон знайде цей комп'ютер")
        if on:
            fire = await self.client.firebase()
            if tariff(await fire.mine("GET", "info"), fire.now())[0] == "Про":
                raise AccountError(403, "plan", "У тарифі «Про» керування з телефона немає")
        self.client.state["far"] = on
        self.client.save()
        if on:
            self.start()
        else:
            fire = self.fire
            await self.stop()
            if fire and fire.state.get("acc"):
                try:
                    await fire.mine("DELETE", self._at(fire, ""))
                except (AccountError, Denied):
                    pass  # the pulse has stopped, the phone will see that
        return await self.status()

    def start(self) -> None:
        if self.desk and self.on and (self.job is None or self.job.done()):
            self.job = asyncio.get_running_loop().create_task(self._live())

    async def stop(self) -> None:
        tasks = [t for t in (self.work, self.job, self.watch, self.wiring) if t and not t.done()]
        if self.run is not None:
            await self._cancel()
        for t in tasks:
            t.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)
        await self._unwire()
        self.job = self.work = self.watch = self.wiring = self.run = self.now = self.fire = None
        stay_awake(False)

    # --- the line -------------------------------------------------------
    @staticmethod
    def _at(fire: Fire, path: str) -> str:
        return f"far/{fire.state['uid']}" + (f"/{path}" if path else "")

    async def _live(self) -> None:
        rest = 2.0
        while True:
            began = time.monotonic()
            try:
                fire = await self.client.firebase() if self.client.state["token"] else None
                if fire and fire.state.get("acc"):
                    self.fire = fire
                    await self._line(fire)
            except (httpx.HTTPError, ValueError, AccountError, Denied) as exc:
                log.info("the line to the phone: %s", type(exc).__name__)
            except Exception:  # noqa: BLE001 - one bad moment must not leave the person without the computer
                log.exception("the line to the phone broke")
            rest = 2.0 if time.monotonic() - began > 60 else min(rest * 2, 60)
            await asyncio.sleep(rest)

    async def _line(self, fire: Fire) -> None:
        await fire.mine("PUT", self._at(fire, "on"), NOW)
        if self.now is None:
            await self._tidy(fire)
        pulse = asyncio.create_task(self._pulse(fire))
        try:
            params = {**fire.db_query, "auth": await fire.token(fire.state)}
            async with fire._http().stream("GET", f"{fire.db_url}/a/{fire.state['acc']}/{self._at(fire, 'ask')}.json", params=params,
                                           headers={"Accept": "text/event-stream"}, timeout=httpx.Timeout(40, read=75)) as r:
                if r.status_code != 200:
                    raise httpx.ReadError("no line")
                kind = ""
                async for line in r.aiter_lines():
                    if line.startswith("event:"):
                        kind = line[6:].strip()
                    elif line.startswith("data:"):
                        if kind in ("cancel", "auth_revoked"):
                            return
                        if kind in ("put", "patch"):
                            msg = json.loads(line[5:])
                            path = msg["path"].strip("/")
                            for n, text in ({path: msg["data"]} if path else table(msg["data"])).items():
                                if isinstance(text, str):
                                    await self._take(fire, n, text)
        finally:
            pulse.cancel()

    async def _pulse(self, fire: Fire) -> None:
        while True:
            stay_awake(True)
            await asyncio.sleep(PULSE)
            try:
                await fire.mine("PUT", self._at(fire, "on"), NOW)
            except (AccountError, Denied):
                pass

    async def _tidy(self, fire: Fire) -> None:
        """After a start: go on with the numbers, and close the task that the last switch-off has cut."""
        tip = await fire.mine("GET", self._at(fire, "tip")) or 0
        self.change, self.slot = divmod(int(tip), 100)
        for n, text in table(await fire.mine("GET", self._at(fire, "say"))).items():
            try:
                old = fire.keys.open(text, self._at(fire, "say"), pack=True)
            except Exception:  # noqa: BLE001 - a damaged answer is simply old
                continue
            if old.get("status") == "work":
                old.update(status="failed", error="Комп'ютер вимкнувся посеред справи")
                old.pop("approval", None)
                await self._write(fire, int(n), old)

    async def _take(self, fire: Fire, n: str, text: str) -> None:
        cleared = asyncio.create_task(self._clear(fire, n))
        self.chores.add(cleared)
        cleared.add_done_callback(self.chores.discard)
        try:
            ask = fire.keys.open(text, self._at(fire, "ask"), pack=True)
            at, mid = float(ask["at"]), str(ask["id"])
        except Exception:  # noqa: BLE001 - not from a device of this account
            log.warning("words that this account did not write")
            return
        now = fire.now()
        self.seen = {k: t for k, t in self.seen.items() if t > now - 2 * FRESH}
        if mid in self.seen or abs(now - at) > FRESH:
            return
        self.seen[mid] = now
        if ask.get("do") != "hand":
            await cleared  # a click does not wait for the place to become free
        elif abs(now - at) > SOON:
            self.tell("Зв'язок повільний, цей дотик запізнився. Повтори")
            return
        await self.obey(ask)

    async def _clear(self, fire: Fire, n: str) -> None:
        try:
            await fire.mine("DELETE", self._at(fire, f"ask/{n}"))
        except (AccountError, Denied):
            log.info("the order stays in its place")

    def tell(self, note: str) -> None:
        """The next picture comes at once, with these words if there are any."""
        self.note = note or self.note
        self.quick_until = time.monotonic() + 3
        self.touched.set()
        self._look()

    async def _wire(self, ask: str, sdp: str) -> None:
        """Answers the phone that wants a straight line. Its half waits inside the next picture."""
        await self._unwire()
        if not await asyncio.to_thread(able):
            return
        wire = self.wire = Wire(self.desk.reel(), self.desk.hand, self.desk.let_go)  # type: ignore[union-attr,misc]
        try:
            answer = await wire.answer(sdp)
        except Exception:  # noqa: BLE001 - the pictures go on
            log.info("no straight line", exc_info=True)
            await self._unwire()
            return
        if self.wire is not wire:
            await wire.close()
            return
        self.reply, self.replied = {"to": ask, "sdp": answer}, False
        self._look()
        self.touched.set()

    async def _unwire(self) -> None:
        wire, self.wire, self.reply = self.wire, None, None
        if wire is not None:
            await wire.close()

    def _look(self) -> None:
        self.watch_until = max(self.watch_until, time.monotonic() + LIVE)
        if self.watch is None or self.watch.done():
            self.watch = asyncio.create_task(self._watch())

    # --- orders ---------------------------------------------------------
    async def obey(self, ask: dict[str, Any]) -> None:
        do, busy = ask.get("do"), self.work is not None and not self.work.done()
        if do == "stop":
            await self._cancel()
        elif do == "live":
            if ask.get("fresh"):
                self.watch_last = b""  # somebody has just opened the picture: it comes even if nothing moves
            if ask.get("on") is False:
                self.watch_until = 0.0
                self.touched.set()
                await self._unwire()
            else:
                self._look()
        elif do == "wire":
            if isinstance(ask.get("sdp"), str) and self.desk and self.desk.reel and (self.wiring is None or self.wiring.done()):
                self.wiring = asyncio.create_task(self._wire(str(ask["id"]), ask["sdp"]))
        elif do == "hand":
            acts = ask.get("acts")
            note = await asyncio.to_thread(self.desk.hand, acts)  # type: ignore[union-attr]
            if isinstance(note, dict):
                note = note.get("note", "")  # a copied text goes only by the straight line
            if note or any(a.get("k") != "move" for a in acts):
                self.tell(note)
        elif do == "answer":
            now = self.now or {}
            waiting = now.get("approval") or {}
            if self.run is not None and waiting.get("id") == ask.get("call") and now.get("id") == ask.get("task") \
                    and (ask.get("yes") is not True or waiting.get("tool") != "pay"):  # money moves only at the computer itself
                await self.desk.answer(self.run.id, waiting["id"], ask.get("yes") is True)  # type: ignore[union-attr]
        elif do in ("task", "screen"):
            text = str(ask.get("text") or "").strip()[:2000]
            say = {"id": str(ask["id"])[:40], "at": round(self.fire.now() if self.fire else time.time()), "ask": text, "do": do, "steps": [], "text": "", "status": "work"}
            self.slot = (self.slot + 1) % KEPT
            if do == "screen":
                pic = await self._pic(say["id"])
                await self._say(self.slot, {**say, **pic, "status": "failed" if pic.get("error") else "done"})
            elif busy or not text:
                await self._say(self.slot, {**say, "status": "failed", "error": "Ще роблю попереднє. Зупини його або зачекай"})
            else:
                self.now = say
                self.work = asyncio.create_task(self._do(self.slot, say))

    async def _cancel(self) -> None:
        if self.run is not None:
            await self.desk.cancel(self.run.id)  # type: ignore[union-attr]

    async def _do(self, slot: int, say: dict[str, Any]) -> None:
        dirty = asyncio.Event()
        dirty.set()

        async def tell() -> None:  # the phone hears about once a second, however fast the agent is
            while True:
                await dirty.wait()
                dirty.clear()
                await self._say(slot, say)
                await asyncio.sleep(0.8)

        async def look() -> None:
            say.update(await self._pic(say["id"]))
            dirty.set()

        telling = asyncio.create_task(tell())
        looking: asyncio.Task[None] | None = None
        try:
            self.run = run = await self.desk.start(say["ask"], self.past[-8:])  # type: ignore[union-attr]
            seen = 0
            while True:
                run.changed.clear()
                fresh = run.events[seen:]
                seen += len(fresh)
                for _, kind, d in fresh:
                    shows = self._hear(say, kind, d)
                    dirty.set()
                    if shows and (looking is None or looking.done()) and (kind == "approval.requested" or time.monotonic() - self.pic_at > PIC_EVERY):
                        looking = asyncio.create_task(look())
                if run.status != "running" and seen >= len(run.events):
                    break
                if seen >= len(run.events):
                    try:
                        await asyncio.wait_for(run.changed.wait(), 15)
                    except asyncio.TimeoutError:
                        pass
            say["status"] = {"completed": "done", "cancelled": "stopped"}.get(run.status, "failed")
        except asyncio.CancelledError:
            say["status"] = "stopped"
            raise
        except Exception as exc:  # noqa: BLE001 - the person must hear why nothing happens
            detail = getattr(exc, "detail", None)
            say.update(status="failed", error=str(detail.get("message") if isinstance(detail, dict) else exc)[:500])
        finally:
            self.run = None
            telling.cancel()
            if looking and not looking.done():
                looking.cancel()
            say.pop("approval", None)
        if say.get("error"):
            say["status"] = "failed"
        if say["steps"]:
            say.update({k: v for k, v in (await self._pic(say["id"])).items() if k != "error"})
        self.past = [*self.past, {"role": "user", "content": say["ask"]}, *([{"role": "assistant", "content": say["text"]}] if say["text"] else [])][-8:]
        await self._say(slot, say)
        self.now = None

    @staticmethod
    def _hear(say: dict[str, Any], kind: str, d: dict[str, Any]) -> bool:
        """Writes one event of the agent into the answer. True: something could have changed on the screen."""
        if kind == "message.delta":
            say["text"] = (say["text"] + d["text"])[:6000]
        elif kind == "message.completed":
            say["text"] = d["text"][:6000]
        elif kind == "tool.started":
            say["steps"] = [*say["steps"], {"label": str(d["label"])[:120]}][-30:]
        elif kind == "tool.finished":
            step = next((s for s in reversed(say["steps"]) if s["label"] == str(d["label"])[:120] and "ok" not in s), None)
            if step:
                step["ok"] = bool(d["ok"])
            return True
        elif kind == "approval.requested":
            args = d.get("args") or {}
            text = args if isinstance(args, str) else "\n".join(f"{k}: {v if isinstance(v, str) else json.dumps(v, ensure_ascii=False)}" for k, v in args.items())
            say["approval"] = {"id": d["id"], "label": str(d["label"])[:300], "args": text[:1500], "tool": d.get("tool", ""), "always": bool(d.get("always_confirm"))}
            return True
        elif kind == "approval.resolved":
            if (say.get("approval") or {}).get("id") == d["id"]:
                say.pop("approval")
        elif kind == "choice":
            say["choice"] = {"question": str(d["question"])[:300], "options": [str(o.get("label", "") if isinstance(o, dict) else o)[:120] for o in d["options"][:6]]}
        elif kind == "agent.status":
            say["doing"] = str(d.get("label", ""))[:160]
        elif kind == "error":
            say["error"] = str(d["message"])[:500]
        return False

    # --- the answers ----------------------------------------------------
    async def _pic(self, task: str) -> dict[str, Any]:
        fire = self.fire
        if fire is None:
            return {}
        self.pic_at = time.monotonic()
        try:
            raw = await asyncio.to_thread(self.desk.shot)  # type: ignore[union-attr]
        except Exception:  # noqa: BLE001 - a locked screen or a question of Windows itself
            log.info("no picture of the screen", exc_info=True)
            return {"error": "Екран зараз не показати: він заблокований або вимкнений"}
        name = secrets.token_hex(6)
        text = await asyncio.to_thread(fire.keys.seal, {"id": name, "task": task, "jpeg": b64(raw)}, self._at(fire, "pic"), True)
        if len(text) > MAX_PIC:
            return {"error": "Знімок екрана завеликий"}
        try:
            await fire.mine("PUT", self._at(fire, "pic"), text)
        except (AccountError, Denied):
            return {}
        return {"pic": name}

    async def _watch(self) -> None:
        """Picture after picture while the phone looks. A screen where nothing moves is not sent again, and a touch brings the next one sooner."""
        self.watch_last, fails = b"", 0
        while time.monotonic() < self.watch_until and (fire := self.fire) is not None and fails < 8:
            began = time.monotonic()
            self.touched.clear()
            note, self.note = self.note, ""
            if self.wire is not None and self.wire.open:  # the video goes straight, the base rests
                self.reply, self.watch_last = None, b""
                if note:
                    self.wire.say({"note": note})
                await self._rest(FRAME)
                continue
            reply, news = self.reply, self.reply is not None and not self.replied
            try:
                try:
                    raw = await asyncio.to_thread(self.desk.glance)  # type: ignore[union-attr]
                except Exception:  # noqa: BLE001 - a locked screen: it may be opened again while the person looks
                    log.info("no live picture", exc_info=True)
                    raw = b"dark"
                if raw != self.watch_last or note or news:
                    pic = {"id": secrets.token_hex(6), "task": (self.now or {}).get("id", ""), "live": True, "at": round(fire.now()),
                           **({"dark": True} if raw == b"dark" else {"jpeg": b64(raw)}), **({"note": note} if note else {}), **({"wire": reply} if reply else {})}
                    text = await asyncio.to_thread(fire.keys.seal, pic, self._at(fire, "pic"), True)
                    if len(text) <= MAX_PIC:
                        await fire.mine("PUT", self._at(fire, "pic"), text)
                    self.watch_last = raw
                    self.replied = self.replied or news and self.reply is reply
                fails = 0
            except (AccountError, Denied):
                fails += 1
            await asyncio.sleep(max(.05, QUICK - (time.monotonic() - began)))
            if time.monotonic() > self.quick_until or fails:
                await self._rest(max(.05, FRAME - (time.monotonic() - began)) * (1 + fails))
        await self._unwire()  # the phone no longer says over the account that it looks

    async def _rest(self, seconds: float) -> None:
        try:
            await asyncio.wait_for(self.touched.wait(), seconds)
        except asyncio.TimeoutError:
            pass

    async def _say(self, slot: int, say: dict[str, Any]) -> None:
        if self.fire is None:
            return
        for wait in (1, 3, 8, 0):
            try:
                return await self._write(self.fire, slot, dict(say))
            except AccountError as exc:
                if exc.code != "offline" or not wait:
                    log.info("the phone did not get the answer: %s", exc.code)
                    return
                await asyncio.sleep(wait)
            except Denied:
                return

    async def _write(self, fire: Fire, slot: int, say: dict[str, Any]) -> None:
        keys: Keys = fire.keys
        text = keys.seal(say, self._at(fire, "say"), True)
        if len(text) > MAX_TEXT:
            text = keys.seal({**say, "text": say["text"][:2000], "steps": say["steps"][-8:]}, self._at(fire, "say"), True)
        async with self.saying:
            self.change += 1
            await fire.mine("PUT", self._at(fire, f"say/{slot}"), text)
            await fire.mine("PUT", self._at(fire, "tip"), self.change * 100 + slot)
