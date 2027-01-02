"""One listener for three jobs, which can run together on the same sound:

  captions  subtitles over any program, translated if asked
  record    a call or a lecture: the speakers and the microphone apart, so it is known who spoke; then a summary
  dictate   what is said into the microphone is typed where the cursor is

Nothing listens unless one of them is on, and each one ends by itself when it is forgotten."""

from __future__ import annotations

import asyncio
import json
import logging
import os
import re
import sys
import time
from collections import deque
from pathlib import Path
from typing import Any, Callable

from ..control import CONTROL
from . import media, notes, recognizers
from .capture import Microphone, Source, Speakers
from .clean import Heard
from .library import Library
from .local import Local, LocalModel
from .mine import Lesson, Mine
from .phrases import bare, plain, whole
from .wake import Phrase, Take, Wake

log = logging.getLogger(__name__)

JOBS = ("captions", "record", "dictate")
DEFAULTS = {"engine": "pc", "translate": "", "place": "bottom", "size": "normal", "mic": True, "model": "",
            "only_me": True, "wake": False, "wake_phrase": "Скайнет, прокидайся", "voice_yes": True}
CHOICES = {"engine": tuple(recognizers.ENGINES), "translate": ("", *notes.LANGS), "place": ("bottom", "top"), "size": ("small", "normal", "big")}
FORGOTTEN_S = {"dictate": 60, "captions": 20 * 60, "record": 20 * 60}  # silence after which it ends by itself
HINT_S = 8  # nothing was heard since the start: say so
RECORD_MAX_S = 4 * 3600
NAMES = {"captions": "субтитри", "record": "запис", "dictate": "диктування"}


STRANGE = "Чую інший голос, тому не записую. Якщо це ти, познайом мене з голосом ще раз у Налаштуваннях"


def _bare(text: str) -> list[str]:
    return re.findall(r"\w+", text.casefold())


def echo(mine: str, theirs: list[str]) -> bool:
    """The microphone heard the speakers: most of the words were just played."""
    a, b = _bare(mine), set(w for t in theirs for w in _bare(t))
    return len(a) >= 3 and sum(w in b for w in a) / len(a) >= 0.75


def type_text(text: str) -> str:
    """Pastes into the window that is in front. Returns '' or why it did not.
    Not the agent's type_here: that one refuses when the person has changed the window, and here they do it on purpose."""
    from skynet.tools import windows as w
    from skynet.tools.screen import focused_is_password

    if not w.IS_WIN:
        return "диктувати у вікна можна лише на Windows"
    if w.is_sensitive(w.fg_title()) or focused_is_password():
        return "тут пароль або ключі: сюди не диктую"
    old = w._clip_get()
    if not w._clip_set(text):
        return "буфер обміну зайнятий, фраза не надрукувалась"
    try:
        w._combo(w.VKEYS["ctrl"], ord("V"))
        time.sleep(0.35)  # the program reads the clipboard a moment after Ctrl+V
    finally:
        if old is not None:
            w._clip_set(old)
    return ""


class Pipe:
    """One source of sound with its recognizer."""

    def __init__(self, who: str, source: Source, ear: recognizers.Recognizer) -> None:
        self.who, self.source, self.ear = who, source, ear
        self.task: asyncio.Task[None] | None = None
        self.line = 0       # number of the line that is being spoken
        self.guess = ""
        self.began = 0.0


def _strong() -> bool:
    """Whether the big model of speech may stay in memory while Skynet only waits for its phrase."""
    try:
        import psutil

        return psutil.virtual_memory().available > 5 * 2**30 and (os.cpu_count() or 1) >= 6
    except Exception:  # noqa: BLE001
        return False


class Ears:
    def __init__(self, data_dir: Path | None = None, local: Any = None, sources: Callable[[str], Source] | None = None,
                 make: Callable[..., recognizers.Recognizer] = recognizers.make, typer: Callable[[str], str] = type_text,
                 clock: Callable[[], float] = time.monotonic) -> None:
        folder = Path(data_dir) if data_dir else Path.home() / "Skynet"
        self.library = Library(folder / "records")
        self._file = folder / "ears.json"
        self.local = local or LocalModel(Path(os.environ.get("SKYNET_MODELS_DIR") or folder / "models"))
        self.local.on_part = self._tell
        self.mine = Mine(folder, self.local.folder.parent if local is None else folder / "models")
        self.deaf = sys.platform != "win32" and sources is None  # the speakers cannot be heard, so not cleaned out either
        self.phrase = Phrase(folder)     # recorded by the person; without it the written one counts
        self.waking: Wake | None = None
        self.wake_error = ""
        self.strong = _strong()
        self.window = 0  # how many times the window listens now
        self._wake_task: asyncio.Task[None] | None = None
        self._make, self._type, self.clock = make, typer, clock
        self._source = sources or (lambda who: Microphone() if who == "me" else Speakers())
        self.on: set[str] = set()
        self._want: set[str] = set()    # asked to start, waiting for the previous one to end
        self._ending: set[str] = set()  # off for the person, the last words are still being read
        self._heard = self._hinted = self._waited = False
        self.pipes: dict[str, Pipe] = {}
        self.record: dict[str, Any] | None = None
        self.record_from = 0.0
        self.error = ""
        self.heard_at = 0.0
        self.job: dict[str, Any] | None = None   # a file being turned into words
        self._listeners: list[Callable[[dict[str, Any]], None]] = []
        self._lock = asyncio.Lock()
        self._typing = asyncio.Lock()
        self._n = 0
        self._said: deque[tuple[float, str]] = deque(maxlen=12)  # what the speakers said lately
        self._context: deque[str] = deque(maxlen=3)
        self._tasks: set[asyncio.Task[Any]] = set()
        self._watch: asyncio.Task[None] | None = None
        self._filejob: asyncio.Task[Any] | None = None
        self.set = {**DEFAULTS, **self._load()}

    # ---- choices ----

    def _load(self) -> dict[str, Any]:
        try:
            data = json.loads(self._file.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return {}
        return {k: v for k, v in data.items() if k in DEFAULTS and v in CHOICES.get(k, (v,))} if isinstance(data, dict) else {}

    async def choose(self, **new: Any) -> None:
        for k, v in new.items():
            if k not in DEFAULTS or v not in CHOICES.get(k, (v,)) or not isinstance(v, type(DEFAULTS[k])):
                raise ValueError(f"немає такого вибору: {k}")
        if "wake_phrase" in new:
            new["wake_phrase"] = " ".join(new["wake_phrase"].split())[:40]
            if "скайнет" not in bare(new["wake_phrase"]):
                raise ValueError("у фразі має бути слово «Скайнет»: його я чую, поки все інше спить")
        again = "engine" in new and new["engine"] != self.set["engine"]
        self.set.update(new)
        self._file.parent.mkdir(parents=True, exist_ok=True)
        self._file.write_text(json.dumps(self.set, ensure_ascii=False), encoding="utf-8")
        if again and self.on:
            async with self._lock:
                for who in list(self.pipes):
                    await self._close(who)
                await self._sync()
        if "wake" in new:
            self.watch_for_phrase()
        self._tell()

    def state(self) -> dict[str, Any]:
        rec = None
        if self.record and "record" in self.on:
            rec = {"id": self.record["id"], "title": self.record["title"], "seconds": round(self.clock() - self.record_from)}
        return {"on": sorted(self.on), "record": rec, "error": self.error, "set": dict(self.set), "job": self.job,
                "model": {"here": self.local.here(), "part": self.local.part},
                "me": self.mine.known, "clean": self._cleans(),
                "wake": {"ready": bool(self.waking and self.waking.ready), "error": self.wake_error, "own": self.phrase.text,
                         "recorded": self.phrase.recorded},
                "engines": [{"id": k, "name": v, "missing": recognizers.missing(k)} for k, v in recognizers.ENGINES.items()]}

    # ---- news ----

    def subscribe(self, fn: Callable[[dict[str, Any]], None]) -> None:
        self._listeners.append(fn)

    def unsubscribe(self, fn: Callable[[dict[str, Any]], None]) -> None:
        if fn in self._listeners:
            self._listeners.remove(fn)

    def _emit(self, ev: dict[str, Any]) -> None:
        for fn in list(self._listeners):
            try:
                fn(ev)
            except Exception:  # noqa: BLE001
                log.exception("ears listener failed")

    def _tell(self) -> None:
        st = self.state()
        self._emit({"type": "state", **st})
        try:  # the island: a recording must be seen from every tab
            from skynet.tools import appctl

            appctl.tell("ears", {"on": st["on"], "record": st["record"], "error": self.error})
        except Exception:  # noqa: BLE001
            log.debug("window not told", exc_info=True)

    def _overlay(self, **ev: Any) -> None:
        CONTROL.signal({"type": "captions", "place": self.set["place"], "size": self.set["size"], **ev})

    # ---- on and off ----

    async def start(self, job: str, title: str = "") -> None:
        """Raises RuntimeError with a text for the person."""
        if job not in JOBS:
            raise ValueError(job)
        why = recognizers.missing(self.set["engine"])
        if why:
            raise RuntimeError(why)
        self._want.add(job)
        async with self._lock:
            if job in self.on or job not in self._want:  # Stop was pressed while this waited
                self._want.discard(job)
                return
            self._want.discard(job)
            self.error = ""
            self.heard_at = self.clock()
            self._heard = self._hinted = False
            self.on.add(job)
            if job == "record":
                self.record = self.library.create("call", title or "Запис")
                self.record_from = self.clock()
            try:
                await self._sync()
            except Exception:
                self.on.discard(job)
                if job == "record" and self.record:
                    self.library.delete(self.record["id"])
                    self.record = None
                raise
            if self._watch is None or self._watch.done():
                self._watch = asyncio.create_task(self._look_after())
            if job == "record":
                self._overlay(state="rec", on=True)
            else:
                self._overlay(state="on", text=self._waiting() or self._hello())
        self._tell()

    async def stop(self, job: str) -> dict[str, Any] | None:
        """Returns the finished recording when `job` is record.
        The person sees it off at once; the last words are finished after that."""
        self._want.discard(job)
        if job not in self.on:
            return None
        done, ended = None, self.clock()
        self.on.discard(job)
        self._ending.add(job)
        if job == "record":
            self._overlay(state="rec", on=False)
        if not self.on & {"captions", "dictate"}:
            self._overlay(state="off")
        self._tell()
        try:
            async with self._lock:
                still = self._wanted(self.on)
                for who in [w for w in self.pipes if w not in still]:
                    await self._close(who, last=job != "captions")
                if job == "record" and self.record:
                    for p in self.pipes.values():  # subtitles go on: take the half-said phrase into the recording
                        if p.guess:
                            self._keep(p.who, p.guess, p.began)
                    rec, self.record = self.record, None
                    if self.library.lines(rec["id"]):
                        done = self.library.change(rec["id"], state="heard", seconds=round(ended - self.record_from))
                    else:
                        self.library.delete(rec["id"])
                        if not self.error:
                            self.error = "Запис порожній: я не почув жодного слова"
                            self._overlay(state="note", text=self.error)
        finally:
            self._ending.discard(job)
        self._tell()
        return done

    async def toggle(self, job: str) -> None:
        """A hotkey: nobody reads an exception there, so the reason is shown over the screen."""
        try:
            if job in self.on or job in self._want:
                rec = await self.stop(job)
                if rec:
                    self.sum_up_later(rec["id"])
            else:
                await self.start(job)
        except RuntimeError as e:
            self._overlay(state="note", text=str(e))

    async def close(self) -> None:
        if self._filejob:
            self._filejob.cancel()
        for job in list(self.on):
            await self.stop(job)
        for t in [*self._tasks, self._watch]:
            if t:
                t.cancel()
        if self._wake_task:
            self._wake_task.cancel()
            await asyncio.gather(self._wake_task, return_exceptions=True)
        self.mine.close()
        await self.local.close()

    # ---- only the person ----

    def _cleans(self) -> bool:
        return bool(self.set["only_me"]) and not self.deaf

    def _lost(self, text: str) -> None:
        self.deaf = True  # until the next start: the window goes back to the browser's own echo cancelling
        self._tell()

    def _cleaned(self, ear: Any) -> Any:
        if not self._cleans():
            return ear
        self._go(self._voices())
        return Heard(ear, self._source("far"), self._lost, self.mine.alike)

    async def _voices(self) -> None:
        """The model that tells voices apart, for everybody: by it Skynet knows its own words in the microphone."""
        try:
            await self.mine.get()
        except RuntimeError as e:
            log.warning("voice check: %s", e)

    async def _portrait(self) -> Any:
        """The check of the voice, None when the person has not shown their voice or does not want it."""
        if not (self.set["only_me"] and self.mine.known):
            return None
        try:
            await self.mine.get()
        except RuntimeError as e:  # better to hear everybody than nobody
            log.warning("voice check: %s", e)
            return None
        return self.mine.passes

    async def mic(self, strange: Callable[[], None] = lambda: None) -> recognizers.Recognizer:
        """For the microphone in the window: the sound comes from there, only the words are ours."""
        why = recognizers.missing(self.set["engine"])
        if why:
            raise RuntimeError(why)
        mine = await self._portrait()
        ear = self._make(self.set["engine"], self.local, "uk", True, **({"mine": mine} if mine else {}))
        ear.strange = strange  # type: ignore[attr-defined]
        ear.plain, ear.whole = plain, whole  # type: ignore[attr-defined]
        if self.waking:
            self._go_on(ear, self.waking)
        return self._cleaned(ear)

    def _go_on(self, ear: Any, wake: Wake) -> None:
        """What was said right after the phrase, while the window was opening its microphone, comes first."""
        feed, begun = ear.feed, False

        def whole(pcm: bytes) -> None:
            nonlocal begun
            if not begun:
                begun = True
                if before := wake.after():
                    feed(before)
            feed(pcm)

        ear.feed = whole

    async def yes(self) -> recognizers.Recognizer:
        """Listens for a spoken permission. Only with a known voice: otherwise any video could give it."""
        if not self.set["voice_yes"]:
            raise RuntimeError("усний дозвіл вимкнено в Налаштуваннях")
        if not self.mine.known:
            raise RuntimeError("спершу познайом мене зі своїм голосом у Налаштуваннях → Голос і звук")
        await self.mine.get()
        return self._cleaned(Local(self.local, "uk", True, None, lambda x: self.mine.passes(x, strict=True)))

    async def lesson(self) -> Any:
        """Learns the person's voice."""
        await self.local.detector()
        await self.mine.get()
        return self._cleaned(Lesson(self.mine, self.local.voices))

    def forget_me(self) -> None:
        self.mine.forget()
        self.watch_for_phrase()
        self._tell()

    # ---- the phrase that wakes ----

    async def take_phrase(self) -> Any:
        """The person says the phrase, and it is remembered. At once, on any computer: no model is waited for."""
        self._go(self.mine.soon())  # if it comes in time, the phrase will wake only this voice
        return self._cleaned(Take(self.phrase, self.local, self.mine))

    async def phrase_taken(self) -> None:
        await self.choose(wake=True)

    def forget_phrase(self) -> None:
        self.phrase.forget()
        self.watch_for_phrase()
        self._tell()

    def watch_for_phrase(self) -> None:
        """Starts or stops waiting for the phrase, as it is set."""
        if self._wake_task:
            self._wake_task.cancel()
            self._wake_task = None
        self.waking, self.wake_error = None, ""
        self.local.held = bool(self.set["wake"]) and (self.strong or not self.phrase.takes)
        if self.set["wake"]:
            self._wake_task = asyncio.create_task(self._wait_for_phrase())

    async def _wait_for_phrase(self) -> None:
        loop, wait = asyncio.get_running_loop(), 3.0
        while True:
            broke = asyncio.Event()
            why = ""

            def fail(text: str, broke: asyncio.Event = broke) -> None:
                nonlocal why
                why = text
                loop.call_soon_threadsafe(broke.set)

            own = self.phrase
            if not own.recorded and self.mine.portrait is not None:
                own = Phrase.written(self.set["wake_phrase"], self.mine.portrait)
            wake = Wake(self.local.folder.parent, self.local, self.mine, lambda: self.set["wake_phrase"], self._woke,
                        lambda: self.window > 0 or "dictate" in self.on, self.mine._over, own, self.strong)
            self._go(self.mine.soon())
            ear, source = self._cleaned(wake), self._source("me")
            jobs = [asyncio.create_task(ear.run(None)), asyncio.create_task(broke.wait())]
            try:
                if not self.local.here():  # it will be needed at the first word
                    self._go(self.prepare())
                while not wake.ready and not jobs[0].done():
                    await asyncio.sleep(0.1)
                if not jobs[0].done():
                    source.start(lambda pcm, ear=ear: loop.call_soon_threadsafe(ear.feed, pcm), fail)
                    self.waking, self.wake_error, wait = wake, "", 3.0
                    self._tell()
                    await asyncio.wait(jobs, return_when=asyncio.FIRST_COMPLETED)
                if jobs[0].done():
                    jobs[0].result()
            except asyncio.CancelledError:
                raise
            except Exception as e:  # noqa: BLE001 - it must keep waiting whatever happens
                log.warning("wake phrase: %s: %s", type(e).__name__, e)
                why = str(e) if isinstance(e, RuntimeError) else "не вдалося слухати фразу"
            finally:
                self.waking = None
                for j in jobs:
                    j.cancel()
                await asyncio.gather(*jobs, return_exceptions=True)
                await asyncio.to_thread(source.stop)
            self.wake_error = why[:1].upper() + why[1:]
            self._tell()
            await asyncio.sleep(wait)
            wait = min(60.0, wait * 2)

    def _woke(self, rest: str, command: bool = False) -> None:
        self._emit({"type": "wake", "text": rest, "command": command})

    def talk(self) -> None:
        """The hotkey: the window starts or ends a spoken conversation, whatever program is in front."""
        self._emit({"type": "talk"})

    async def prepare(self) -> None:
        """Fetches the local model in advance, so that the first word does not wait for it."""
        try:
            await self.local.get()
            self.error = ""
        except RuntimeError as e:
            self.error = str(e)[:1].upper() + str(e)[1:]
        self._tell()

    def _hello(self) -> str:
        return "Говори, я друкую" if "dictate" in self.on else "Слухаю…"

    def _waiting(self) -> str:
        """Why there are no words yet, '' when the recognizer already listens."""
        if all(getattr(p.ear, "ready", True) for p in self.pipes.values()):
            return ""
        if self.local.here():
            return "Готую модель мови…"
        return f"Завантажую модель мови, це один раз: {round((self.local.part or 0) * 100)}%"

    def _wanted(self, on: set[str]) -> set[str]:
        out = set()
        if on & {"captions", "record"}:
            out.add("them")
        if "dictate" in on or ("record" in on and self.set["mic"]):
            out.add("me")
        return out

    async def _sync(self) -> None:
        for who in self._wanted(self.on) - set(self.pipes):
            self._open(who, await self._portrait() if who == "me" else None)

    def _open(self, who: str, mine: Any = None) -> None:
        only_typing = who == "me" and "record" not in self.on
        ear = self._make(self.set["engine"], self.local, "uk" if only_typing else "", only_typing, **({"mine": mine} if mine and only_typing else {}))
        if who == "me":
            if only_typing:
                ear.strange = lambda: self._overlay(state="note", text=STRANGE)
            ear = self._cleaned(ear)
        pipe = Pipe(who, self._source(who), ear)
        loop = asyncio.get_running_loop()

        def sink(pcm: bytes) -> None:
            loop.call_soon_threadsafe(hear, pcm)

        def hear(pcm: bytes) -> None:
            if self.pipes.get(who) is pipe:
                if recognizers.rms(pcm) > recognizers.LOUD / 4:  # a whisper is not silence
                    self.heard_at, self._heard = self.clock(), True
                if self.local.part is None or getattr(ear, "ready", True) or "record" in self.on:
                    ear.feed(pcm)  # subtitles do not need what was said minutes ago, before the model came

        async def run() -> None:
            try:
                await pipe.ear.run(lambda text, final: self._say(pipe, text, final))
            except asyncio.CancelledError:
                raise
            except Exception as e:  # noqa: BLE001
                self._broken(who, str(e) if isinstance(e, RuntimeError) else f"розпізнавання зупинилось: {type(e).__name__}")

        self.pipes[who] = pipe
        pipe.task = asyncio.create_task(run())
        pipe.source.start(sink, lambda text: loop.call_soon_threadsafe(self._broken, who, text))

    async def _close(self, who: str, last: bool = True) -> None:
        """last=False: nobody needs the words that are still being read."""
        pipe = self.pipes.get(who)
        if pipe is None:
            return
        await asyncio.to_thread(pipe.source.stop)
        pipe.ear.finish()
        if self.local.part is not None and not getattr(pipe.ear, "ready", True):
            last = False  # the model is still on its way
        if pipe.task:
            if last:
                await asyncio.wait([pipe.task], timeout=20 if self.set["engine"] != "google" else 5)
            pipe.task.cancel()
        if last and pipe.guess:
            self._say(pipe, pipe.guess, True)
        self.pipes.pop(who, None)

    def _broken(self, who: str, text: str) -> None:
        """The microphone is not there: a recording goes on without it. No sound or no recognizer: all of it ends."""
        log.warning("ears: %s: %s", who, text)
        self.error = text[:1].upper() + text[1:]
        self._overlay(state="note", text=self.error)
        victims = [j for j in self.on if who in self._wanted({j})]
        if who == "me" and "them" in self.pipes:
            victims = [j for j in victims if j == "dictate"]

        async def end() -> None:
            async with self._lock:
                await self._close(who)
            for j in victims:
                rec = await self.stop(j)
                if rec:
                    self.sum_up_later(rec["id"])
            self._tell()

        self._go(end())

    def _go(self, work: Any) -> asyncio.Task[Any]:
        t = asyncio.create_task(work)
        self._tasks.add(t)
        t.add_done_callback(self._tasks.discard)
        return t

    async def _look_after(self) -> None:
        while self.on:
            await asyncio.sleep(1)
            self._explain()
            quiet = self.clock() - self.heard_at
            for job in list(self.on):
                late = job == "record" and self.clock() - self.record_from > RECORD_MAX_S
                if quiet > FORGOTTEN_S[job] or late:
                    rec = await self.stop(job)
                    if rec:
                        self.sum_up_later(rec["id"])
                    if job != "dictate":
                        self.error = "Запис зупинено: минуло 4 години" if late else f"Довго було тихо, тож {NAMES[job]} вимкнено"
                        self._tell()

    def _explain(self) -> None:
        """Nothing on the screen looks like a broken program: say what it is waiting for."""
        why = self._waiting()
        if why:
            self.heard_at, self._waited = self.clock(), True  # waiting for the model is not silence
            self._overlay(state="on", text=why)
        elif self._waited:
            self._waited = False
            self._overlay(state="on", text=self._hello())
        elif self.on and not self._heard and not self._hinted and self.clock() - self.heard_at > HINT_S:
            self._hinted = True
            self._overlay(state="note", text="Не чую тебе. Перевір мікрофон у Windows" if self.on == {"dictate"} else
                          "Поки тихо: на комп'ютері нічого не звучить")

    # ---- words ----

    def _keep(self, who: str, text: str, began: float) -> None:
        if self.record:
            at = max(0.0, began - self.record_from)
            self.library.add(self.record["id"], {"at": round(at, 1), "who": who, "text": text})

    def _say(self, pipe: Pipe, text: str, final: bool) -> None:
        now = self.clock()
        if not pipe.line:
            if not text:
                return
            self._n += 1
            pipe.line, pipe.began = self._n, now
        line, began, who = pipe.line, pipe.began, pipe.who
        pipe.guess = "" if final else text
        if final or not text:
            pipe.line = 0
        if final and who == "them":
            self._said.append((now, text))
        if who == "me" and "them" in self.pipes and final:
            theirs = [t for at, t in self._said if now - at < 12] + [self.pipes["them"].guess]
            if echo(text, theirs):
                self._emit({"type": "line", "id": line, "who": who, "text": "", "final": True})
                return
        shown = (who == "them" and "captions" in self.on) or (who == "me" and "dictate" in self.on)
        self._emit({"type": "line", "id": line, "who": who, "text": text, "final": final, "at": round(max(0, began - self.record_from), 1) if self.record else 0})
        if shown:
            self._overlay(state="line", id=line, who=who, text=text, final=final)
        if not final:
            return
        self._keep(who, text, began)
        if who == "me" and "dictate" in self.on | self._ending:
            self._go(self._put(text))
        if shown and who == "them" and self.set["translate"] and not notes.already(text, self.set["translate"]):
            self._go(self._translate(line, text, list(self._context)))
        if who == "them":
            self._context.append(text)

    async def _put(self, text: str) -> None:
        async with self._typing:  # phrases go in the order they were said
            why = await asyncio.to_thread(self._type, text + " ")
        if why:
            self._overlay(state="note", text=why[:1].upper() + why[1:])

    async def _translate(self, line: int, text: str, before: list[str]) -> None:
        try:
            out = await notes.translate(self.set["model"], text, self.set["translate"], before)
        except Exception as e:  # noqa: BLE001 - the original stays on the screen
            log.warning("no translation: %s", e)
            return
        if out and "captions" in self.on:
            self._overlay(state="line", id=line, who="them", text=text, tr=out, final=True)
            self._emit({"type": "tr", "id": line, "text": out})

    # ---- summaries and files ----

    async def sum_up(self, rid: str, wish: str = "") -> dict[str, Any]:
        """The recording with its summary. A failure is kept in the recording, the words are never lost."""
        rec = self.library.change(rid, state="thinking", error="")
        self._emit({"type": "record", "record": rec})
        try:
            s = await notes.summary(self.set["model"], self.library.text(rid), wish)
            title = s["title"] if rec["title"] in ("", "Запис") and s["title"] else rec["title"]
            rec = self.library.change(rid, state="ready", summary=s, title=title)
        except asyncio.CancelledError:
            self.library.change(rid, state="heard")
            raise
        except KeyError:  # deleted meanwhile
            return rec
        except Exception as e:  # noqa: BLE001
            log.warning("no summary: %s", e)
            rec = self.library.change(rid, state="heard", error=f"Підсумок не вийшов: {str(e)[:200]}")
        self._emit({"type": "record", "record": rec})
        return rec

    def sum_up_later(self, rid: str) -> None:
        self._go(self.sum_up(rid))

    async def take(self, source: str, title: str = "", wish: str = "") -> dict[str, Any]:
        """A file or a link: words, then a summary. One at a time."""
        link = media.is_link(source)
        if self.job:
            raise RuntimeError("я ще розбираю попередній файл")
        why = recognizers.missing(self.set["engine"])
        if why:
            raise RuntimeError(why)
        self.job = {"title": title or (source if link else Path(source).name), "part": 0.0}
        self._tell()

        def step(part: float) -> None:
            if self.job:
                self.job["part"] = round(part, 3)
                self._emit({"type": "job", "job": dict(self.job)})

        try:
            self._filejob = asyncio.create_task(media.transcribe(source, self.set["engine"], self.local, step))
            try:
                lines, found = await self._filejob
            except asyncio.CancelledError:
                me = asyncio.current_task()
                if me and me.cancelling():  # the whole task is being stopped, not only the file
                    self._filejob.cancel()
                    raise
                raise RuntimeError("розбір файлу зупинено") from None
            rec = self.library.create("link" if link else "file", title or found or "Відео", source if link else title or Path(source).name)
            for x in lines:
                self.library.add(rec["id"], x)
            self.library.change(rec["id"], state="heard", seconds=round(lines[-1]["at"]))
        finally:
            self.job = self._filejob = None
            self._tell()
        return await self.sum_up(rec["id"], wish)

    def cancel_file(self) -> None:
        if self._filejob:
            self._filejob.cancel()
