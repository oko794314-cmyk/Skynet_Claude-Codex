"""What the quick window shows and does. A hotkey takes the payload first (the selection, the files), then asks the
window to appear, because the window itself takes the focus away from the program the person works in."""

from __future__ import annotations

import json
import logging
import threading
from pathlib import Path
from typing import Any, Callable

from ..control import CONTROL, register_hotkey
from . import binds, convert, text, win
from .binds import ACTIONS
from .clips import Clips
from .win import QuickError

log = logging.getLogger(__name__)
MODES = ("text", "files", "clips", "ask", "ring")
DEFAULTS: dict[str, Any] = {
    "binds": binds.defaults(),
    "history": True,      # write down what is copied
    "keep": False,        # ...and keep it after a restart
    "ring": [],           # up to 8 slots: "do:pause" or "sc:<scenario id>"; empty: a sensible set
    "hold": 170,          # ms: a side button pressed shorter than this stays an ordinary click
    "games": False,       # mouse buttons also work over a full-screen window
    "size": "normal",     # of the ring: small | normal | big
}
HOTKEY_ID = 61
EARS = ("captions", "dictate", "record", "talk")
RISKY = {"run_command", "kill_process", "power", "delete_path", "message_send", "message_batch"}


class Quick:
    def __init__(self, data_dir: Path | None, scenarios: Callable[[], list[dict[str, Any]]], run_scenario: Callable[[str], None],
                 model: Callable[[], str] = lambda: "", ears: Callable[[str], None] = lambda job: None,
                 running: Callable[[], set[str]] = set, stop_key: str = "") -> None:
        self.path = data_dir / "quick.json" if data_dir else None
        self.scenarios, self.run_scenario, self.model = scenarios, run_scenario, model
        self.ears, self.running, self.stop_key = ears, running, stop_key  # ears: starts or stops listening; running: what listens now
        self.set = self._load()
        self.clips = Clips(data_dir / "clips.bin" if data_dir else None)
        self.now: dict[str, Any] = {"mode": "", "hwnd": 0}
        self.job: dict[str, Any] | None = None
        self._keys: dict[str, tuple[str, Callable[[], None] | None]] = {}  # hotkey -> what it does, how to take it away
        self._paused: threading.Timer | None = None
        self._opening = threading.Lock()
        self._binding = threading.Lock()
        self._stop = threading.Event()
        self._cancel = threading.Event()
        self._live = False

    # ---- settings ----

    def _load(self) -> dict[str, Any]:
        out = json.loads(json.dumps(DEFAULTS))
        try:
            saved = json.loads(self.path.read_text(encoding="utf-8")) if self.path and self.path.is_file() else {}
            for k, v in saved.items():
                if k in out and type(v) is type(out[k]):
                    out[k] = v
            if saved and "binds" not in saved:
                out["binds"] = binds.from_old(saved)
            out["binds"] = binds.clean(out["binds"], self.stop_key)
        except (OSError, ValueError, AttributeError):
            log.warning("quick.json is unreadable, the usual settings are used")
            out["binds"] = binds.defaults()
        return out

    def settings(self) -> dict[str, Any]:
        busy = {on for on, (_, remove) in self._keys.items() if remove is None and win.IS_WIN}
        return {**self.set, "binds": [{**b, "busy": b["on"] in busy} for b in self.set["binds"]], "mouse": self._mouse(), "usual": binds.defaults(),
                "do": [{"id": k, "name": n, "icon": i, "long": long} for k, (n, i, long) in ACTIONS.items()],
                "slots": self.ring(), "windows": win.IS_WIN}

    def _mouse(self) -> str:
        return binds.for_mouse([] if self._paused else self.set["binds"], self.set["hold"], self.set["games"])

    def change(self, new: dict[str, Any]) -> dict[str, Any]:
        s = json.loads(json.dumps(self.set))
        for k, v in new.items():
            if k == "binds":
                try:
                    s[k] = binds.clean(v, self.stop_key)
                except ValueError as e:
                    raise QuickError(str(e)[:1].upper() + str(e)[1:]) from None
            elif k in ("history", "keep", "games"):
                s[k] = bool(v)
            elif k == "hold" and v in (110, 170, 280):
                s[k] = v
            elif k == "size" and v in ("small", "normal", "big"):
                s[k] = v
            elif k == "ring" and isinstance(v, list):
                s[k] = [str(x)[:60] for x in v if str(x).startswith(("do:", "sc:"))][:8]
            else:
                raise QuickError("Невідоме налаштування")
        old, self.set = self.set, s
        if self.path:
            self.path.parent.mkdir(parents=True, exist_ok=True)
            tmp = self.path.with_suffix(".tmp")
            tmp.write_text(json.dumps(s, ensure_ascii=False, indent=1), encoding="utf-8")
            tmp.replace(self.path)
        if s["keep"] != old["keep"] or s["history"] != old["history"]:
            self.clips.remember(s["keep"] and s["history"])
        if any(s[k] != old[k] for k in ("binds", "hold", "games")):
            if self._paused:
                self.pause(False)  # the new button was just pressed: from now on it works
            else:
                self._listen()
        return self.settings()

    def pause(self, on: bool) -> None:
        """While the person presses the button they want to give to an action, the old ones must stay quiet."""
        if self._paused:
            self._paused.cancel()
            self._paused = None
        if on:
            self._paused = threading.Timer(30, self.pause, (False,))  # the window may have been closed meanwhile
            self._paused.daemon = True
            self._paused.start()
        self._listen()

    # ---- life ----

    def start(self) -> None:
        self._live = True
        self._listen()
        self.clips.remember(self.set["keep"] and self.set["history"])
        if win.IS_WIN:
            threading.Thread(target=self._watch_clipboard, name="skynet-clips", daemon=True).start()

    def stop(self) -> None:
        self._live = False
        self._stop.set()
        self._cancel.set()
        if self._paused:
            self._paused.cancel()
            self._paused = None
        self._listen()

    def _listen(self) -> None:
        """Registers what is new, takes away what is gone, tells the shell about the mouse."""
        with self._binding:
            self._listen_now()

    def _listen_now(self) -> None:
        quiet = self._paused is not None or not self._live
        want = {} if quiet else {b["on"]: b["do"] for b in self.set["binds"] if not b["on"].startswith("mouse:")}
        for on in [on for on, (do, remove) in self._keys.items() if want.get(on) != do or remove is None]:
            remove = self._keys.pop(on)[1]
            if remove:
                remove()
        for i, (on, do) in enumerate(want.items()):
            if on not in self._keys:
                self._keys[on] = (do, register_hotkey(on, lambda do=do: self._pressed(do), HOTKEY_ID + i))
        if self._live:
            CONTROL.signal({"type": "quick-mouse", "map": self._mouse()})

    def _watch_clipboard(self) -> None:
        win.start_watching()
        while not self._stop.wait(0.35):
            if not self.set["history"]:
                win.start_watching()
                continue
            try:
                got = win.copied()
                if got:
                    self.clips.add(got)
            except Exception:  # noqa: BLE001 - one odd copy must not end the history
                log.exception("clipboard history")

    # ---- opening ----

    def open(self, mode: str) -> dict[str, Any]:
        """Runs on the hotkey's own thread: takes what the mode needs from the program in front and shows the window."""
        if mode not in MODES:
            raise QuickError("Такої дії немає")
        if not self._opening.acquire(blocking=False):
            return self.now  # the same key pressed again while the first press is still copying
        try:
            now: dict[str, Any] = {"mode": mode, "hwnd": 0, "app": "", "text": "", "files": [], "error": ""}
            try:
                front = win.front()
                now.update(hwnd=front["hwnd"], app=front["app"])
                if mode in ("text", "files"):
                    got = win.grab()
                    if mode == "text":
                        now["text"] = got["text"]
                    else:
                        now["files"] = got["files"]
            except QuickError as e:
                now["error"] = str(e)
            except Exception:  # noqa: BLE001 - the card says so instead of silence
                log.exception("quick %s", mode)
                now["error"] = "Не вийшло прочитати виділене. Спробуй ще раз"
            self.now = now
            CONTROL.signal({"type": "quick-open", "mode": mode})
            return now
        finally:
            self._opening.release()

    def payload(self, mode: str) -> dict[str, Any]:
        """What the window draws. The ring opens from the mouse, without `open` before it."""
        if mode == "ring":
            front = win.front()
            if self.now["mode"] != "ring":
                self.now = {"mode": "ring", "hwnd": front["hwnd"], "app": front["app"]}
            return {"mode": mode, "slots": self.ring(), "size": self.set["size"]}
        n = self.now
        out = {"mode": mode, "app": n.get("app", ""), "error": n.get("error", "") if n.get("mode") == mode else ""}
        if mode == "text":
            out |= {"text": n.get("text", ""), "do": [{"id": k, "name": v[0]} for k, v in text.DO.items()]}
        elif mode == "files":
            files = n.get("files", [])
            job = self.job if self.job and self.job["state"] == "running" else None
            out |= {"files": [{"name": Path(f.replace("\\", "/")).name, "kind": convert.kind(f)} for f in files],
                    "do": convert.choices(files), "job": job}
        elif mode == "clips":
            out |= {"items": self.clips.find(), "history": self.set["history"]}
        return out

    # ---- putting a result back ----

    def paste_text(self, words: str) -> bool:
        return self._paste(lambda: win.put_text(words))

    def paste_clip(self, cid: int, plain: bool) -> bool:
        x = self.clips.get(cid)
        if x is None:
            raise QuickError("Цього вже немає в історії")
        if x["kind"] == "text":
            return self.paste_text(x["text"])
        if x["kind"] == "files":
            return self.paste_text("\n".join(x["files"])) if plain else self._paste(lambda: win.put_files(x["files"]))
        return self._paste(lambda: win.put_image(x["png"]))

    def _paste(self, fill: Callable[[], None]) -> bool:
        return win.paste(self.now.get("hwnd", 0), fill)

    # ---- files ----

    def convert(self, do: str) -> dict[str, Any]:
        files = self.now.get("files") or []
        if self.job and self.job["state"] == "running":
            raise QuickError("Я ще роблю попередні файли")
        if do not in {c["id"] for c in convert.choices(files)}:
            raise QuickError("Для цих файлів такої дії немає")
        self._cancel.clear()
        job = self.job = {"state": "running", "do": do, "error": "", "made": [],
                          "files": [{"name": Path(f).name, "share": 0.0, "out": "", "err": ""} for f in files]}

        def step(i: int, share: float, out: str, err: str) -> None:
            job["files"][i].update(share=round(share, 3), out=Path(out).name if out else "", err=err)

        def work() -> None:
            try:
                job["made"] = convert.run(files, do, step, self._cancel.is_set)
                job["state"] = "done"
            except convert.Stopped:
                job["state"] = "stopped"
            except QuickError as e:
                job.update(state="done", error=str(e)[:1].upper() + str(e)[1:])
            except Exception as e:  # noqa: BLE001
                log.exception("convert")
                job.update(state="done", error=f"Не вийшло: {type(e).__name__}")
            n = len(job["made"])
            if job["state"] == "done":
                self._tell(f"Готово, нових файлів: {n}" if n else job["error"] or "Жоден файл не перетворився")

        threading.Thread(target=work, name="skynet-convert", daemon=True).start()
        return job

    def cancel(self) -> None:
        self._cancel.set()

    def show(self) -> None:
        if self.job and self.job["made"]:
            win.show_file(self.job["made"][0])

    @staticmethod
    def _tell(words: str) -> None:
        from skynet.tools import appctl

        appctl.tell("quick.note", {"text": words})

    # ---- the ring ----

    def ring(self) -> list[dict[str, Any]]:
        """Slots as the ring draws them: {"id", "name", "icon", "risky"}."""
        saved = {f"sc:{s['id']}": s for s in self.scenarios()}
        want = [x for x in self.set["ring"] if x in saved or x[3:] in ACTIONS]
        if not want:
            mine = [s for s in saved.values() if s.get("enabled", True)]
            game = next((s for s in mine if "гр" in s["name"].lower() or "game" in s["name"].lower()), mine[0] if mine else None)
            want = [*(f"do:{x}" for x in binds.RING), f"sc:{game['id']}" if game else "do:photo"]
        on, keys = self.running(), {}
        for b in self.set["binds"]:
            if not b["on"].startswith("mouse:"):
                keys.setdefault(b["do"], b["on"])
        out = []
        for x in want:
            if x in saved:
                s = saved[x]
                out.append({"id": x, "name": s["name"], "icon": "workflow", "long": s["name"], "key": keys.get(x, ""), "risky": self._risky(s), "live": False})
            else:
                name, icon, long = ACTIONS[x[3:]]
                out.append({"id": x, "name": name, "icon": icon, "long": long, "key": keys.get(x[3:], ""), "risky": False, "live": x[3:] in on})
        return out

    @staticmethod
    def _risky(s: dict[str, Any]) -> bool:
        return any(n["type"].removeprefix("tool:") in RISKY for n in s.get("nodes", []))

    def press(self, slot: str) -> dict[str, Any]:
        """Does what the slot of the ring says. Blocking; the window calls it after it has hidden itself."""
        what = slot.removeprefix("do:")
        if what in ("ask", "clips", "text", "files", "dictate") and win.IS_WIN:
            win.back_to(self.now.get("hwnd", 0), 0.6)
        return self.act(what)

    def fire(self, on: str) -> dict[str, Any]:
        """A mouse button the shell has caught."""
        do = next((b["do"] for b in self.set["binds"] if b["on"] == on), "")
        if do:
            self._pressed(do)
        return {"ok": bool(do)}

    def _pressed(self, do: str) -> None:
        """From a key or a button: nobody reads an exception there, so the reason is shown over the screen."""
        try:
            self.act(do)
        except QuickError as e:
            CONTROL.signal({"type": "captions", "state": "note", "text": str(e)})

    def act(self, what: str) -> dict[str, Any]:
        from skynet.tools import base

        if what.startswith("sc:"):
            if not any(str(s["id"]) == what[3:] for s in self.scenarios()):
                raise QuickError("Цього сценарію вже немає")
            self.run_scenario(what[3:])
        elif what in MODES:
            self.open(what)
        elif what in EARS:
            self.ears(what)
        elif what == "zone":
            CONTROL.signal({"type": "zone-open"})
        elif what == "app":
            CONTROL.signal({"type": "app-toggle"})
        elif what == "stop":
            CONTROL.stop()
        elif what == "chat":
            from skynet.tools import appctl

            CONTROL.signal({"type": "app-show"})
            appctl.tell("quick.chat", {})
        elif what in ("desk", "pause", "next", "silent", "photo", "lock"):
            import skynet.agent  # noqa: F401 - registers the tools

            name, args = {"desk": ("window", {"action": "minimize_all"}), "pause": ("media_key", {"action": "play_pause"}),
                          "next": ("media_key", {"action": "next"}), "silent": ("media_key", {"action": "mute"}),
                          "photo": ("save_screenshot", {}), "lock": ("lock_pc", {})}[what]
            try:
                said = base.REGISTRY[name].func(**args)
            except base.ToolError as e:
                raise QuickError(str(e)[:1].upper() + str(e)[1:]) from None
            if what == "photo":
                self._tell(str(said)[:1].upper() + str(said)[1:])
        else:
            raise QuickError("Такої дії немає")
        return {"ok": True}
