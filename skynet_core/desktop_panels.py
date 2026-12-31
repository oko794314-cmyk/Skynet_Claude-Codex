"""Routes behind the panels of the Tauri window: day plan, action log, agent tools and permissions, app tiles,
links and file attachments. Shapes follow what desktop/ui expects (the older Skynet5 backend).

Tasks: a task with a time is a core reminder (Скайнет reminds about it and the agent sees it in list_reminders);
a task without a time is a plain to-do kept next to them. Both show up together in the window.
"""

from __future__ import annotations

import asyncio
import json
import mimetypes
import re
import secrets
import time
from datetime import date, datetime, timedelta
import os
from pathlib import Path
from typing import Any, Callable

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import Response
from pydantic import BaseModel, Field

from .config import AUTONOMY_LEVELS

RULES = ("allow", "ask_user", "deny")
RISK_TO_UI = {"read": "read_only", "write": "low", "exec": "high", "sensitive": "critical"}
# The window has three modes; the core has two levels that change anything (ask / auto).
MODE_TO_CORE = {"ask": "ask", "smart": "auto"}
MAX_UPLOAD = 50 * 1024 * 1024


from .accounts.server import qr_svg
from .recorder import Recorder, icon_png, press, replay, write
from . import tidy, warmth
from .access import ACCESS
from .dayplan import DayPlan
from .undo import UNDO
class VolumeIn(BaseModel):  # at module level: a model defined inside the router is read as a query parameter
    level: float | None = None
    muted: bool | None = None


class TaskIn(BaseModel):
    title: str = Field(min_length=1, max_length=300)
    date: str | None = None
    time: str | None = None
    notes: str = ""
    repeat: bool = False
    weekdays: list[int] = Field(default_factory=list)


class TaskPatch(BaseModel):
    done: bool | None = None
    day: str | None = None  # which day of a repeating task; today when left out
    title: str | None = None


class ModeIn(BaseModel):
    mode: str


class TrustIn(BaseModel):
    minutes: int = 30
    categories: list[str] = Field(default_factory=list)
    tools: list[str] = Field(default_factory=list)
    paths: list[str] = Field(default_factory=list)
    domains: list[str] = Field(default_factory=list)
    note: str = ""


TRUST_CATEGORIES = {"files", "browser", "windows", "input", "web", "media", "tasks", "memory"}


class RuleIn(BaseModel):
    decision: str | None = None


class UrlIn(BaseModel):
    url: str


def _rules_file(data_dir: Path | None) -> Path | None:
    return data_dir / "tool_rules.json" if data_dir else None


def load_rules(box: Any, data_dir: Path | None) -> None:
    f = _rules_file(data_dir)
    if f and f.is_file():
        try:
            box.rules.update({k: v for k, v in json.loads(f.read_text(encoding="utf-8")).items() if v in RULES})
        except (OSError, ValueError):
            pass


FOLDER_NAMES = {"Desktop": "Робочий стіл", "Documents": "Документи", "Downloads": "Завантаження", "Pictures": "Зображення",
                "Videos": "Відео", "Music": "Музика", "SkynetWorkspace": "Робоча тека Скайнета"}


class FoldersIn(BaseModel):
    paths: list[str] = []


class AccessIn(BaseModel):
    mode: str = "all"
    allowed: list[str] = []
    blocked: list[str] = []
    terminal: bool = False


PICTURES = {"image/jpeg", "image/png", "image/webp", "image/gif", "image/bmp"}
DOCUMENTS = {".xlsx", ".docx", ".pptx", ".pdf", ".txt", ".md", ".csv", ".jpg", ".jpeg", ".png", ".webp"}


class TableIn(BaseModel):
    title: str = Field(default="Таблиця", max_length=80)
    headers: list[str] = Field(min_length=1, max_length=40)
    rows: list[list[str]] = Field(max_length=5000)
    open: bool = True


def panels_router(get_agent: Callable[[], Any], save_env: Callable[[str, str | None], None]) -> APIRouter:
    router = APIRouter()
    uploads: dict[str, dict[str, Any]] = {}

    def plan() -> Any:
        """The same store the agent writes to (dayplan.DayPlan), or None when memory is off."""
        s = get_agent().memory
        if s is None:
            return None
        if held.get("store") is not s:
            held.update(store=s, plan=DayPlan(s))
        return held["plan"]

    held: dict[str, Any] = {}

    def need_plan() -> Any:
        p = plan()
        if p is None:
            raise HTTPException(400, {"message": "Пам'ять вимкнена: задачі не зберігаються"})
        return p

    # ---------------- tasks ----------------

    def task_json(i: dict[str, Any]) -> dict[str, Any]:
        rep = i["repeat"]
        weekdays = [0, 1, 2, 3, 4] if rep == "weekdays" else [i["due"].weekday()] if rep == "weekly" else []
        return {"id": i["id"], "title": i["title"], "notes": i["notes"], "done": i["done"], "created_at": i["created"], "fired": [],
                "done_days": i["done_days"],
                "schedule": {"start": i["day"], "end": None, "weekdays": weekdays, "time": i["time"] or None, "once": rep == "",
                             "repeat": rep},
                "automations": [{"tool": "agent", "args": {}, "offset_min": 0, "label": "задача для агента"}] if i["run_task"] else []}

    @router.get("/tasks")
    async def list_tasks(done: bool = False) -> list[dict[str, Any]]:
        p = plan()
        return [task_json(i) for i in p.all(include_done=done)] if p else []

    @router.get("/tasks/agenda")
    async def agenda(day: str | None = None) -> list[dict[str, Any]]:
        d, p = date.fromisoformat(day) if day else date.today(), plan()
        return [{"at": f"{d}T{i['time']}" if i["time"] else None, **task_json(i)} for i in p.of(d)] if p else []

    @router.post("/tasks", status_code=201)
    async def add_task(body: TaskIn) -> dict[str, Any]:
        day = body.date or date.today().isoformat()
        try:
            date.fromisoformat(day)
        except ValueError:
            raise HTTPException(400, {"message": "Дата у форматі РРРР-ММ-ДД"}) from None
        if body.time and not re.fullmatch(r"([01]?\d|2[0-3]):[0-5]\d", body.time):
            raise HTTPException(400, {"message": "Час у форматі ГГ:ХХ"})
        repeat = ("weekdays" if sorted(body.weekdays) == [0, 1, 2, 3, 4] else "weekly" if body.weekdays
                  else "daily") if body.repeat and body.time else ""
        return task_json(need_plan().add(body.title, day, (body.time or "").zfill(5) if body.time else "", repeat, body.notes)[0])

    def known(task_id: str) -> Any:
        p = need_plan()
        if p.get(task_id) is None:
            raise HTTPException(404, {"message": "Такої задачі немає"})
        return p

    @router.patch("/tasks/{task_id}")
    async def patch_task(task_id: str, body: TaskPatch) -> dict[str, Any]:
        p = known(task_id)
        if body.done is not None:
            p.done(task_id, body.done, body.day or "")
        if body.title:
            p.rename(task_id, body.title)
        return task_json(p.get(task_id))

    @router.delete("/tasks/{task_id}", status_code=204)
    async def delete_task(task_id: str) -> Response:
        if re.fullmatch(r"[rt]\d+", task_id):
            need_plan().remove(task_id)
        return Response(status_code=204)

    # ---------------- action log ----------------

    @router.get("/agent/journal")
    async def journal(limit: int = 50) -> list[dict[str, Any]]:
        s = get_agent().memory
        if s is None:
            return []
        rows = list(reversed(s.action_log(min(max(limit, 1), 200))))  # the window wants oldest first
        out = []
        for r in rows:
            res = str(r["result"] or "")
            outcome = ("ok" if not res.startswith(("ПОМИЛКА", "ВІДМОВА", "ПАУЗА", "ЗУПИНЕНО"))
                       else res.split(":", 1)[0].lower())
            verified = True if res.startswith("OK") and "видно" in res else None
            res, _, key = res.partition(" ⟲")
            out.append({"at": r["ts"], "tool": r["tool"], "outcome": outcome, "verified": verified,
                        "summary": res[:300], "channel": r["channel"], "undo": key if UNDO.available(key) else None})
        return out

    @router.post("/agent/journal/undo/{key}")
    async def undo_action(key: str) -> dict[str, Any]:
        try:
            return {"path": await asyncio.to_thread(UNDO.restore, key)}
        except (ValueError, OSError) as e:
            raise HTTPException(409, {"message": str(e)}) from None

    # ---------------- tools and permissions ----------------

    def full_box() -> Any:
        a = get_agent()
        return getattr(a, "all_tools", None) or a.tools

    def chat_tools() -> dict[str, Any] | None:
        from . import full_engine

        if not full_engine.enabled() or not full_engine.available()[0]:
            return None
        from skynet.tools import base

        full_engine.get()  # importing the engine fills the registry
        return dict(base.REGISTRY)

    @router.get("/agent/tools")
    async def tools() -> dict[str, Any]:
        box = full_box()
        out = []
        for t in box.tools.values():
            # what really happens now: the person's own rule, otherwise what the current mode does
            effective = box.rules.get(t.name) or (
                "allow" if t.risk == "read" else "ask_user" if t.risk == "sensitive" or box.autonomy == "ask" else "allow")
            out.append({"name": t.name, "description": t.description, "risk": RISK_TO_UI.get(t.risk, "high"),
                        "source": t.source, "label": t.name, "icon": "tool", "rule": effective,
                        "category": t.source, "always_confirm": t.risk == "sensitive" or t.sensitive_if is not None})
        # the chat has its own engine with more tools: say what will really happen there, and list those too
        by_name = {t["name"]: t for t in out}
        for t in (chat_tools() or {}).values():
            usual = "allow" if t.level == "free" or (t.level == "session" and box.autonomy != "ask") else "ask_user"
            row = by_name.get(t.name)
            if row is None:
                row = by_name[t.name] = {"name": t.name, "description": t.description, "label": t.name, "icon": "tool",
                                         "risk": "high" if t.level == "always" else "low", "source": "builtin", "category": "builtin"}
                out.append(row)
            row["rule"] = box.rules.get(t.name) or usual
            row["always_confirm"] = t.level == "always"
            row["chat"] = True
        return {"tools": out, "problems": []}

    @router.put("/agent/tools/{name}/rule")
    async def set_rule(name: str, body: RuleIn) -> dict[str, bool]:
        box = full_box()
        if name not in box.tools and name not in (chat_tools() or {}):
            raise HTTPException(404, {"message": "Такого інструмента немає"})
        if body.decision and body.decision not in RULES:
            raise HTTPException(400, {"message": "Правило: allow, ask_user або deny"})
        if body.decision:
            box.rules[name] = body.decision
        else:
            box.rules.pop(name, None)
        f = _rules_file(get_agent().cfg.data_dir)
        if f:
            f.parent.mkdir(parents=True, exist_ok=True)
            f.write_text(json.dumps(box.rules, ensure_ascii=False, indent=1), encoding="utf-8")
        return {"ok": True}

    view = {"mode": None}  # "trusted" is a window mode on top of ask/auto; it is not saved between launches

    def perm_state() -> dict[str, Any]:
        box = full_box()
        auto = box.autonomy
        t = box.trust
        mode = "trusted" if t is not None or view["mode"] == "trusted" else ("smart" if auto == "auto" else "ask")
        trusted = None
        if t is not None:
            trusted = {"categories": sorted(t["categories"]), "tools": list(t.get("tools", [])), "paths": list(t.get("paths", [])),
                       "domains": list(t.get("domains", [])), "note": t.get("note", ""), "until": t["until"],
                       "seconds_left": int(t["until"] - time.time())}
        return {"mode": mode, "trusted": trusted, "core": auto, "session": box.session_ok}

    @router.get("/agent/permissions")
    async def permissions() -> dict[str, Any]:
        return perm_state()

    @router.put("/agent/permissions")
    async def set_permissions(body: ModeIn) -> dict[str, Any]:
        # Only the person changes this (the window is the person; the agent's settings tool refuses it).
        if body.mode == "trusted":  # shows the trust form; nothing is trusted until POST /agent/trusted
            view["mode"] = "trusted"
            return perm_state()
        core = MODE_TO_CORE.get(body.mode)
        if core is None:
            raise HTTPException(400, {"message": "Режим: ask, smart або trusted"})
        assert core in AUTONOMY_LEVELS
        view["mode"] = None
        full_box().trust = None
        full_box().session_ok = False
        get_agent().tools.autonomy = core
        save_env("SKYNET_AUTONOMY", core)
        return perm_state()

    @router.post("/agent/trusted")
    async def trusted(body: TrustIn) -> dict[str, Any]:
        cats = [c for c in body.categories if c in TRUST_CATEGORIES]
        if not cats and not body.tools:
            raise HTTPException(400, {"message": "Обери хоча б одну категорію для режиму довіри"})
        minutes = max(1, min(int(body.minutes or 30), 8 * 60))
        full_box().trust = {"until": time.time() + minutes * 60, "categories": set(cats), "tools": list(body.tools),
                            "paths": [p for p in body.paths if p], "domains": [d for d in body.domains if d], "note": body.note}
        view["mode"] = "trusted"
        return perm_state()

    # ---------------- folders the agent may search and open (Settings → Доступ) ----------------

    def folder_candidates() -> list[Path]:
        home = Path.home()
        names = ["Desktop", "Documents", "Downloads", "Pictures", "Videos", "Music"]
        out = [home / n for n in names if (home / n).is_dir()]
        ws = getattr(get_agent().cfg, "workspace", None)
        if ws is not None:
            out.append(Path(ws))
        return out

    def folders_state() -> dict[str, Any]:
        files = getattr(get_agent(), "files", None)
        on = [Path(r) for r in (files.roots if files is not None else [])]
        seen: dict[str, dict[str, Any]] = {}
        for p in [*folder_candidates(), *on]:
            try:
                rp = p.expanduser().resolve()
            except OSError:
                continue
            seen.setdefault(str(rp).lower(), {"path": str(rp), "name": FOLDER_NAMES.get(rp.name, rp.name),
                                              "on": any(rp == r for r in on)})
        return {"folders": list(seen.values()), "available": files is not None}

    @router.get("/agent/folders")
    async def folders() -> dict[str, Any]:
        return folders_state()

    @router.put("/agent/folders")
    async def set_folders(body: FoldersIn) -> dict[str, Any]:
        agent = get_agent()
        files = getattr(agent, "files", None)
        if files is None:
            raise HTTPException(400, {"message": "Пошук файлів вимкнено в цій збірці"})
        roots: list[Path] = []
        for raw in body.paths[:30]:
            p = Path(str(raw)).expanduser()
            if not p.is_dir():
                raise HTTPException(400, {"message": f"Теки {p} немає"})
            roots.append(p.resolve())
        if not roots:
            raise HTTPException(400, {"message": "Залиш хоча б одну теку"})
        files.roots = roots  # find_files, open_file and video search see it at once
        office = getattr(agent, "office", None)
        if office is not None:
            office.roots = [*roots, Path(agent.cfg.workspace).expanduser().resolve()]
        agent.cfg.search_roots = roots
        save_env("SKYNET_SEARCH_ROOTS", ";".join(map(str, roots)))
        return folders_state()

    # ---------------- where the agent may go at all (Settings → Дозволи → Теки) ----------------

    @router.get("/agent/access")
    async def access() -> dict[str, Any]:
        home = Path.home()
        common = [str((home / n).resolve()) for n in ("Desktop", "Documents", "Downloads", "Pictures", "Music", "Videos") if (home / n).is_dir()]
        return {**ACCESS.state(), "common": common}

    @router.put("/agent/access")
    async def set_access(body: AccessIn) -> dict[str, Any]:
        for raw in [*body.allowed, *body.blocked]:
            p = Path(str(raw)).expanduser()
            if str(raw) in (*ACCESS.allowed, *ACCESS.blocked):
                continue  # already in the list: a folder deleted since must not stop every other change
            if str(raw).startswith(("\\\\", "//")) or not p.is_dir():
                raise HTTPException(400, {"message": f"Теки {raw} немає на цьому комп'ютері"})
        ACCESS.save(body.model_dump())
        return ACCESS.state()

    @router.get("/agent/access/dirs")
    async def access_dirs(path: str = "") -> dict[str, Any]:
        """Subfolders for the folder picker: names only, never files."""
        home = Path.home()
        base = Path(path).expanduser() if path else home
        if not base.is_dir():
            raise HTTPException(400, {"message": "Такої теки немає"})
        base = base.resolve()
        try:
            names = sorted((e.name for e in os.scandir(base) if e.is_dir() and not e.name.startswith((".", "$"))),
                           key=str.lower)[:300]
        except OSError:
            names = []
        drives = [f"{c}:\\" for c in "CDEFGH" if Path(f"{c}:\\").is_dir()]
        parent = str(base.parent) if base.parent != base else ""
        return {"path": str(base), "parent": parent, "dirs": names, "drives": drives}

    # ---------------- what the agent remembers about the person (Settings → Агент → Пам'ять) ----------------

    def facts_store() -> Any:
        mem = getattr(get_agent(), "memory", None)
        if mem is None:
            raise HTTPException(400, {"message": "Пам'ять вимкнена"})
        return mem

    @router.get("/agent/memory")
    async def memory_facts() -> list[dict[str, Any]]:
        return [{"id": r["id"], "text": r["text"]} for r in facts_store().facts(200)]

    @router.post("/agent/memory")
    async def memory_add(body: dict[str, str]) -> dict[str, Any]:
        text = str(body.get("text", "")).strip()[:500]
        if not text:
            raise HTTPException(400, {"message": "Порожній запис"})
        return {"id": facts_store().add_fact(text)}

    @router.put("/agent/memory/{fact_id}")
    async def memory_edit(fact_id: int, body: dict[str, str]) -> dict[str, Any]:
        text = str(body.get("text", "")).strip()[:500]
        if not text or not facts_store().update_fact(fact_id, text):
            raise HTTPException(400, {"message": "Не вдалося змінити запис"})
        return {"ok": True}

    @router.delete("/agent/memory/{fact_id}")
    async def memory_forget(fact_id: int) -> dict[str, Any]:
        if not facts_store().delete_fact(fact_id):
            raise HTTPException(404, {"message": "Такого факту немає"})
        return {"ok": True}

    @router.delete("/agent/trusted")
    async def untrust() -> dict[str, Any]:
        full_box().trust = None
        full_box().session_ok = False
        return perm_state()

    # ---------------- the agent's own tools (workshop) ----------------

    def workshop() -> Any:
        ws = getattr(get_agent(), "workshop", None)
        if ws is None:
            raise HTTPException(400, {"message": "Майстерня інструментів вимкнена (немає теки даних)"})
        return ws

    @router.get("/agent/custom-tools")
    async def custom_tools() -> list[dict[str, Any]]:
        ws = getattr(get_agent(), "workshop", None)
        if ws is None:
            return []
        out = []
        for name, entry in ws._load().items():
            versions = sorted(int(v) for v in entry.get("versions", {}))
            ver = int(entry.get("active") or (versions[-1] if versions else 1))
            try:
                spec = json.loads((ws.folder(name, ver) / "spec.json").read_text(encoding="utf-8"))
            except (OSError, ValueError):
                spec = {}
            state = f"активна v{entry['active']}" if entry.get("active") else "чернетка, не активна"
            out.append({"name": name, "kind": "python", "version": ver, "risk": "high",
                        "description": f"{spec.get('description', '')} ({state})"})
        return out

    @router.get("/agent/custom-tools/{name}")
    async def custom_tool(name: str) -> dict[str, Any]:
        ws = workshop()
        entry = ws._load().get(name)
        if entry is None:
            raise HTTPException(404, {"message": "Такого інструмента немає"})
        versions = sorted(int(v) for v in entry.get("versions", {}))
        ver = int(entry.get("active") or (versions[-1] if versions else 1))
        d = ws.folder(name, ver)
        read = lambda f: (d / f).read_text(encoding="utf-8") if (d / f).is_file() else ""  # noqa: E731
        return {"name": name, "version": ver, "active": entry.get("active"), "versions": entry.get("versions", {}),
                "spec": json.loads(read("spec.json") or "{}"), "code": read("tool.py"), "test": read("test_tool.py")}

    @router.delete("/agent/custom-tools/{name}", status_code=204)
    async def custom_delete(name: str) -> Response:
        import shutil

        ws = workshop()
        reg = ws._load()
        if name not in reg:
            raise HTTPException(404, {"message": "Такого інструмента немає"})
        del reg[name]
        ws._save(reg)
        folder = (ws.root / name).resolve()
        if ws.root.resolve() in folder.parents:  # never outside the workshop folder
            shutil.rmtree(folder, ignore_errors=True)
        box = full_box()
        box.tools.pop(f"custom_{name}", None)
        return Response(status_code=204)

    # ---------------- app tiles and links ----------------

    @router.get("/system/apps")
    async def apps_list() -> list[dict[str, Any]]:
        import asyncio

        apps = getattr(get_agent(), "apps", None)
        if apps is None:
            return []
        cat = await asyncio.to_thread(apps.catalog)
        return [{"id": f"{e.kind}:{e.name}", "name": e.name, "kind": e.kind} for e in cat]

    # ---------------- «Покажи раз»: record what the person does, repeat it on their command ----------------

    recorder = Recorder()
    icons: dict[str, bytes] = {}

    @router.get("/system/record")
    def record_state() -> dict[str, Any]:
        return recorder.state()

    @router.post("/system/record/start")
    def record_start() -> dict[str, Any]:
        try:
            recorder.start()
        except RuntimeError as e:
            raise HTTPException(400, {"message": str(e)}) from None
        return recorder.state()

    @router.post("/system/record/stop")
    def record_stop() -> dict[str, Any]:
        return {"steps": recorder.stop()}

    @router.post("/system/keys", status_code=204)
    def press_keys(body: dict[str, str]) -> Response:
        try:
            press(body.get("keys", ""))
        except (ValueError, RuntimeError) as e:
            raise HTTPException(400, {"message": str(e)}) from None
        return Response(status_code=204)

    @router.post("/system/type", status_code=204)
    def type_text(body: dict[str, str]) -> Response:
        try:
            write(body.get("text", ""), body.get("app", ""))
        except (ValueError, RuntimeError) as e:
            raise HTTPException(400, {"message": str(e)}) from None
        return Response(status_code=204)

    @router.post("/system/replay", status_code=204)
    def replay_mouse(body: dict[str, Any]) -> Response:
        try:
            replay(body)
        except (ValueError, KeyError, TypeError, RuntimeError) as e:
            raise HTTPException(400, {"message": str(e)}) from None
        return Response(status_code=204)

    @router.get("/system/app-icon")
    async def app_icon(name: str) -> Response:
        import asyncio

        apps = getattr(get_agent(), "apps", None)
        key = name.split(":", 1)[-1].casefold()
        if apps is not None and key not in icons:
            cat = await asyncio.to_thread(apps.catalog)
            hit = next((e for e in cat if e.name.casefold() == key), None) or next((e for e in cat if key in e.name.casefold()), None)
            icons[key] = await asyncio.to_thread(icon_png, hit.target) if hit and hit.kind != "store" else b""
        if not icons.get(key):
            raise HTTPException(404, {"message": "Значка немає"})
        return Response(icons[key], media_type="image/png")

    @router.get("/system/qr")
    def qr(text: str) -> dict[str, str]:
        return {"svg": qr_svg(text[:300])}

    # ---------------- tidy desktop: a button press by the person, undone by another ----------------

    def tidy_record() -> Path:
        return Path(get_agent().cfg.data_dir) / "tidy.json"

    @router.get("/system/tidy")
    def tidy_state() -> dict[str, Any]:
        root = tidy.desktop_dir()
        return {"root": str(root), "plan": tidy.plan(root), "done": tidy.last(tidy_record())}

    @router.post("/system/tidy")
    def tidy_apply() -> dict[str, Any]:
        return tidy.apply(tidy.desktop_dir(), tidy_record(), ACCESS.denied)

    @router.post("/system/tidy/undo")
    def tidy_undo() -> dict[str, Any]:
        return tidy.undo(tidy_record(), ACCESS.denied)

    @router.post("/system/tidy/open")
    def tidy_open(body: dict[str, str]) -> dict[str, bool]:
        name = body.get("folder", "")
        folder = tidy.desktop_dir() / name if name in tidy.GROUPS else tidy.desktop_dir()
        if not folder.is_dir() or not hasattr(os, "startfile"):
            raise HTTPException(400, {"message": "Теки немає"})
        os.startfile(folder)  # noqa: S606 - a fixed folder on the desktop
        return {"ok": True}

    @router.get("/system/downloads/latest")
    def downloads_latest() -> dict[str, Any]:
        """The newest finished file in Downloads, so the window can say a download is done."""
        root = Path.home() / "Downloads"
        if not root.is_dir() or ACCESS.denied(root):
            return {"name": "", "at": 0}
        best = ("", 0.0)
        for p in root.iterdir():
            try:
                if p.suffix.lower() in {".crdownload", ".part", ".tmp", ".partial", ".download"} or p.name.startswith((".", "~$")) or not p.is_file():
                    continue
                made = max(p.stat().st_mtime, p.stat().st_ctime)
                if made > best[1]:
                    best = (p.name, made)
            except OSError:
                continue
        return {"name": best[0], "at": best[1]}

    @router.post("/system/apps/custom")
    async def apps_add(body: dict[str, str]) -> dict[str, str]:
        apps = getattr(get_agent(), "apps", None)
        if apps is None:
            raise HTTPException(400, {"message": "Запуск програм недоступний (керування ПК вимкнено)"})
        try:
            return {"name": apps.add_custom(body.get("path", ""))}
        except (ValueError, OSError) as e:
            raise HTTPException(400, {"message": str(e)}) from None

    @router.post("/system/apps/{app_id:path}/launch", status_code=204)
    async def apps_launch(app_id: str) -> Response:
        apps = getattr(get_agent(), "apps", None)
        if apps is None:
            raise HTTPException(400, {"message": "Запуск програм недоступний (керування ПК вимкнено)"})
        name = app_id.split(":", 1)[-1]
        r = await apps.open_app(query=name)
        if not r.startswith("OK"):
            raise HTTPException(400, {"message": r.split("\n", 1)[0][:300]})
        return Response(status_code=204)

    @router.post("/system/open-url", status_code=204)
    async def open_link(body: UrlIn) -> Response:
        from .system_tools import open_url

        r = await open_url(body.url)
        if not r.startswith("OK"):
            raise HTTPException(400, {"message": r})
        return Response(status_code=204)

    # ---------------- PC status, volume, updates ----------------

    stats_box: dict[str, Any] = {}

    @router.get("/system/stats")
    async def stats() -> dict[str, Any]:
        import sys

        if sys.platform != "win32":
            raise HTTPException(400, {"message": "Стан системи є лише на Windows"})
        from .win_stats import WindowsStats

        ws = stats_box.setdefault("w", WindowsStats())
        return await ws.snapshot()

    @router.get("/system/volume")
    async def volume() -> dict[str, Any]:
        import asyncio

        from .system_tools import volume_get

        try:
            return await asyncio.to_thread(volume_get)
        except Exception as e:  # noqa: BLE001
            raise HTTPException(400, {"message": f"Гучність недоступна: {type(e).__name__}"}) from None

    @router.put("/system/volume")
    async def set_volume(body: VolumeIn) -> dict[str, Any]:
        import asyncio

        from .system_tools import volume_put

        try:
            return await asyncio.to_thread(volume_put, body.level, body.muted)
        except Exception as e:  # noqa: BLE001
            raise HTTPException(400, {"message": f"Гучність недоступна: {type(e).__name__}"}) from None

    @router.get("/system/warmth")
    async def warmth_state() -> dict[str, Any]:
        return warmth.get()

    @router.put("/system/warmth")
    async def warmth_set(body: dict[str, int]) -> dict[str, Any]:
        if not warmth.put(body.get("percent", 0)):
            raise HTTPException(400, {"message": "Цей екран не дає змінити тепло кольорів"})
        return warmth.get()

    @router.get("/system/update")
    async def update() -> dict[str, Any]:
        return {"available": False, "current": None, "latest": None, "note": "Нова версія ставиться свіжим встановлювачем"}

    # ---------------- overlay: agent cursor and "agent is controlling the PC" glow ----------------

    @router.get("/desktop/signals")
    async def signals(request: Request) -> Any:
        import asyncio

        from fastapi.responses import StreamingResponse

        from .control import CONTROL

        q: asyncio.Queue[dict[str, Any]] = asyncio.Queue(maxsize=200)
        loop = asyncio.get_running_loop()

        def listener(st: dict[str, Any]) -> None:
            ev = st.get("signal") or ({"type": "active"} if st.get("controlling") else None)
            if ev is not None:
                loop.call_soon_threadsafe(lambda: q.full() or q.put_nowait(ev))

        CONTROL.subscribe(listener)

        async def stream() -> Any:
            try:
                yield ": ok\n\n"
                while not await request.is_disconnected():
                    try:
                        ev = await asyncio.wait_for(q.get(), 15)
                    except asyncio.TimeoutError:
                        yield ": ping\n\n"
                        continue
                    yield f"data: {json.dumps(ev)}\n\n"
            finally:
                CONTROL.unsubscribe(listener)

        return StreamingResponse(stream(), media_type="text/event-stream", headers={"Cache-Control": "no-store"})

    # ---------------- account: which paid services are connected ----------------

    @router.get("/account/services")
    async def account_services() -> list[dict[str, Any]]:
        import os

        from .providers import PROVIDERS

        rows = []
        for p in PROVIDERS:
            if not p.key_env or p.id == "custom":
                continue
            on = bool(os.environ.get(p.key_env))
            rows.append({"id": p.id, "name": p.title, "connected": on, "plan": "безкоштовний тариф" if (on and p.free) else None,
                         "detail": "Ключ підключено. Баланс через ключ API не показується." if on else None,
                         "renews": None, "balance": None, "error": None})
        return rows

    # ---------------- file attachments ----------------

    def upload_dir() -> Path:
        cfg = get_agent().cfg
        return (cfg.workspace / "uploads")

    @router.post("/attachments/upload")
    async def upload(request: Request, name: str = "file") -> dict[str, Any]:
        data = await request.body()
        if len(data) > MAX_UPLOAD:
            raise HTTPException(400, {"message": "Файл завеликий (максимум 50 МБ)"})
        base = re.sub(r'[\\/:*?"<>|\x00-\x1f]+', "_", Path(name).name).strip(". ") or "file"
        folder = upload_dir()
        folder.mkdir(parents=True, exist_ok=True)
        target, n = folder / base, 1
        while target.exists():  # never overwrite an earlier upload with the same name
            target = folder / f"{Path(base).stem}_{n}{Path(base).suffix}"
            n += 1
        target.write_bytes(data)
        fid = secrets.token_hex(8)
        mime = mimetypes.guess_type(target.name)[0] or "application/octet-stream"
        kind = "image" if mime.startswith("image/") else "file"
        item = {"id": fid, "name": target.name, "path": str(target), "mime": mime, "kind": kind, "size": len(data)}
        uploads[fid] = item
        return item

    @router.get("/attachments/picture")
    def picture(name: str) -> Response:
        """A photo of the chat by its file name, also after a restart; nothing outside the uploads folder."""
        root = upload_dir().resolve()
        p = (root / Path(name.replace("\\", "/")).name).resolve()
        mime = mimetypes.guess_type(p.name)[0] or ""
        if p.parent != root or not p.is_file() or mime not in PICTURES:
            raise HTTPException(404, {"message": "Фото вже немає на цьому комп'ютері"})
        return Response(p.read_bytes(), media_type=mime, headers={"Cache-Control": "private, max-age=86400", "X-Content-Type-Options": "nosniff"})

    @router.post("/chat/table")
    def table(body: TableIn) -> dict[str, Any]:
        """A table of an answer as an Excel file, by the person's own button."""
        from skynet import config
        from skynet.tools import office

        n = len(body.headers)
        rows = [(r + [""] * n)[:n] for r in body.rows]
        # the text is from a model or a site: a cell may not become a formula
        safe = [[" " + c if c[:1] in ("=", "@", "\t") else c for c in r] for r in [body.headers, *rows]]
        p = office.build_spreadsheet(body.title, safe[0], safe[1:], office._out(body.title, "xlsx", config.load()))
        office._open(p, body.open)
        return {"name": p.name, "path": str(p), "size": p.stat().st_size}

    @router.post("/chat/open-file")
    def open_file(body: dict[str, str]) -> dict[str, bool]:
        """«Відкрити» on a file card: documents only, never a program or a script."""
        p = Path(body.get("path", ""))
        if p.suffix.lower() not in DOCUMENTS or not p.is_absolute() or not p.is_file() or ACCESS.denied(p):
            raise HTTPException(404, {"message": "Файлу вже немає на місці"})
        from skynet.tools import office

        office._open(p, True)
        return {"ok": True}

    @router.get("/attachments/{fid}")
    async def attachment(fid: str) -> Response:
        item = uploads.get(fid)
        if item is None or not Path(item["path"]).is_file():
            raise HTTPException(404, {"message": "Файл не знайдено"})
        return Response(Path(item["path"]).read_bytes(), media_type=item["mime"],
                        headers={"Content-Disposition": "inline", "Cache-Control": "no-store"})

    return router
