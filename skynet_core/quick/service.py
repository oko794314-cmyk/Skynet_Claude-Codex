"""What the quick window shows and does. A hotkey takes the payload first (the selection, the files), then asks the
window to appear, because the window itself takes the focus away from the program the person works in."""

from __future__ import annotations

import json
import logging
import threading
from pathlib import Path
from typing import Any, Callable

from ..control import CONTROL, normalize_hotkey, register_hotkey
from . import convert, text, win
from .clips import Clips
from .win import QuickError

log = logging.getLogger(__name__)
MODES = ("text", "files", "clips", "ask", "ring")
DEFAULTS: dict[str, Any] = {
    "keys": {"text": "ctrl+alt+w", "files": "ctrl+alt+x", "clips": "ctrl+alt+v", "ask": "ctrl+alt+space", "ring": "ctrl+alt+q"},
    "off": [],            # modes the person switched off
    "history": True,      # write down what is copied
    "keep": False,        # ...and keep it after a restart
    "button": "forward",  # the side button of the mouse that opens the ring: back | forward | off
    "ring": [],           # up to 8 slots: "do:pause" or "sc:<scenario id>"; empty: a sensible set
}
HOTKEY_ID = 61
DO = {"desk": ("Стіл", "monitor"), "chat": ("Чат", "message-square"), "ask": ("Спитати", "sparkles"), "pause": ("Пауза", "pause"),
      "next": ("Далі", "skip-forward"), "silent": ("Тиша", "volume-x"), "photo": ("Фото", "camera"), "clips": ("Копії", "copy"),
      "text": ("Текст", "type"), "zone": ("Зона", "scan"), "lock": ("Замок", "lock")}
RISKY = {"run_command", "kill_process", "power", "delete_path", "message_send", "message_batch"}


class Quick:
    def __init__(self, data_dir: Path | None, scenarios: Callable[[], list[dict[str, Any]]], run_scenario: Callable[[str], None],
                 model: Callable[[], str] = lambda: "") -> None:
        self.path = data_dir / "quick.json" if data_dir else None
        self.scenarios, self.run_scenario, self.model = scenarios, run_scenario, model
        self.set = self._load()
        self.clips = Clips(data_dir / "clips.bin" if data_dir else None)
        self.now: dict[str, Any] = {"mode": "", "hwnd": 0}
        self.job: dict[str, Any] | None = None
        self.busy_keys: list[str] = []
        self._removers: list[Callable[[], None]] = []
        self._opening = threading.Lock()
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
                    out[k] = {**out[k], **v} if isinstance(v, dict) else v
        except (OSError, ValueError, AttributeError):
            log.warning("quick.json is unreadable, the usual settings are used")
        return out

    def settings(self) -> dict[str, Any]:
        return {**self.set, "busy": self.busy_keys, "do": [{"id": f"do:{k}", "name": n, "icon": i} for k, (n, i) in DO.items()],
                "slots": self.ring(), "windows": win.IS_WIN}

    def change(self, new: dict[str, Any]) -> dict[str, Any]:
        s = json.loads(json.dumps(self.set))
        for k, v in new.items():
            if k == "keys" and isinstance(v, dict):
                for mode, spec in v.items():
                    if mode not in MODES:
                        raise QuickError("Такої дії немає")
                    try:
                        s["keys"][mode] = normalize_hotkey(str(spec))
                    except ValueError as e:
                        raise QuickError(str(e)[:1].upper() + str(e)[1:]) from None
                if len(set(s["keys"].values())) < len(s["keys"]):
                    raise QuickError("Ця комбінація вже зайнята іншою дією")
            elif k == "off" and isinstance(v, list):
                s["off"] = [m for m in MODES if m in v]
            elif k in ("history", "keep"):
                s[k] = bool(v)
            elif k == "button" and v in ("back", "forward", "off"):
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
        if self._live and (s["keys"] != old["keys"] or s["off"] != old["off"]):
            self._hotkeys()
        if s["button"] != old["button"]:
            CONTROL.signal({"type": "quick-button", "button": s["button"]})
        return self.settings()

    # ---- life ----

    def start(self) -> None:
        self._live = True
        self._hotkeys()
        self.clips.remember(self.set["keep"] and self.set["history"])
        if win.IS_WIN:
            threading.Thread(target=self._watch_clipboard, name="skynet-clips", daemon=True).start()

    def stop(self) -> None:
        self._live = False
        self._stop.set()
        self._cancel.set()
        for r in self._removers:
            r()
        self._removers = []

    def _hotkeys(self) -> None:
        for r in self._removers:
            r()
        self._removers, self.busy_keys = [], []
        for i, mode in enumerate(MODES):
            if mode in self.set["off"]:
                continue
            remove = register_hotkey(self.set["keys"][mode], lambda m=mode: self.open(m), HOTKEY_ID + i)
            if remove:
                self._removers.append(remove)
            elif win.IS_WIN:
                self.busy_keys.append(mode)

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
            return {"mode": mode, "slots": self.ring()}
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
        want = [x for x in self.set["ring"] if x in saved or x[3:] in DO]
        if not want:
            mine = [s for s in saved.values() if s.get("enabled", True)]
            game = next((s for s in mine if "гр" in s["name"].lower() or "game" in s["name"].lower()), mine[0] if mine else None)
            want = ["do:desk", "do:chat", *([f"sc:{game['id']}"] if game else ["do:ask"]), "do:silent", "do:pause", "do:photo"]
        out = []
        for x in want:
            if x in saved:
                s = saved[x]
                out.append({"id": x, "name": s["name"], "icon": "workflow", "risky": self._risky(s)})
            else:
                out.append({"id": x, "name": DO[x[3:]][0], "icon": DO[x[3:]][1], "risky": False})
        return out

    @staticmethod
    def _risky(s: dict[str, Any]) -> bool:
        return any(n["type"].removeprefix("tool:") in RISKY for n in s.get("nodes", []))

    def press(self, slot: str) -> dict[str, Any]:
        """Does what the slot says. Blocking; the window calls it after it has hidden itself."""
        from skynet.tools import base

        if slot.startswith("sc:"):
            if not any(str(s["id"]) == slot[3:] for s in self.scenarios()):
                raise QuickError("Цього сценарію вже немає")
            self.run_scenario(slot[3:])
            return {"ok": True}
        what = slot.removeprefix("do:")
        if what in ("ask", "clips", "text"):
            if win.IS_WIN:
                win.back_to(self.now.get("hwnd", 0), 0.6)
            self.open(what)
        elif what == "zone":
            CONTROL.signal({"type": "zone-open"})
        elif what == "chat":
            from skynet.tools import appctl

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
