"""What the core keeps for the person on this computer, in the shape the account stores it: tasks, facts, scenarios.

The window (`desktop/ui/v2/core/cloud-sync.js`) compares these lists with the account and writes changes back here.
Ids are local; the window remembers which account item each of them is.
"""

from __future__ import annotations

import json
import re
from datetime import date
from typing import Any, Callable

from fastapi import APIRouter, HTTPException

from ..dayplan import DayPlan
from ..scenarios.protocols import untouched
from ..scenarios.types import AppError

FROM_ACCOUNT = "account"  # author of a scenario that came from another device: it asks before risky steps until switched on
SCENARIO = ("name", "description", "nodes", "edges", "triggers")
TIME = r"([01]\d|2[0-3]):[0-5]\d"


def does(s: dict[str, Any]) -> str:
    """What a scenario does and when it starts, without its looks."""
    return json.dumps([[(n["id"], n["type"], n["params"]) for n in s["nodes"]],
                       sorted((e["from"], e["port"], e["to"]) for e in s["edges"]), s["triggers"]], sort_keys=True, ensure_ascii=False)


class LocalData:
    def __init__(self, get_agent: Callable[[], Any], scenarios: Any) -> None:
        self.get_agent, self.scenarios = get_agent, scenarios

    def store(self) -> Any:
        return getattr(self.get_agent(), "memory", None)

    # ids carry the moment of creation: when the memory file is replaced, new rows are not taken for the old ones
    def all(self) -> dict[str, dict[str, Any] | None]:
        """None: this kind cannot be read now, which is not the same as empty."""
        mem = self.store()
        out: dict[str, dict[str, Any] | None] = {"task": None, "fact": None, "scenario": {}}
        if mem is not None:
            out["task"] = {f"{t['id']}@{t['created']}": self.task(t) for t in DayPlan(mem).all() if not t["run_task"]}
            out["fact"] = {f"{f['id']}@{f['created']}": {"text": f["text"]} for f in mem.facts(5000)}
        out["scenario"] = {s["id"]: {k: s[k] for k in SCENARIO if k in s} for s in self.scenarios.list()
                           if not str(s.get("author", "")).startswith("plugin:") and not untouched(s)}
        return out

    @staticmethod
    def task(t: dict[str, Any]) -> dict[str, Any]:
        return {"title": t["title"], "notes": t["notes"], "day": t["day"], "time": t["time"], "repeat": t["repeat"],
                "done": t["done"], "days": t["done_days"]}

    def put(self, kind: str, lid: str, data: dict[str, Any] | None) -> str:
        """Adds (`lid` empty), changes or (`data` None) removes one thing. Returns its id, which may be a new one."""
        if kind == "scenario":
            return self.put_scenario(lid, data)
        mem = self.store()
        if mem is None:
            raise ValueError("Пам'ять вимкнена")
        return (self.put_task if kind == "task" else self.put_fact)(mem, lid.partition("@")[0], data)

    def put_fact(self, mem: Any, n: str, data: dict[str, Any] | None) -> str:
        if data is None:
            mem.delete_fact(int(n))
            return ""
        text = str(data["text"]).strip()[:500]
        if not text:
            raise ValueError("Порожній факт")
        if not n or not mem.update_fact(int(n), text):
            n = str(mem.add_fact(text))
        return f"{n}@{mem.query('SELECT created FROM facts WHERE id = ?', (int(n),))[0]['created']}"

    def put_task(self, mem: Any, pid: str, data: dict[str, Any] | None) -> str:
        plan = DayPlan(mem)
        old = plan.get(pid) if pid else None
        if data is None:
            if old:
                plan.remove(pid)
            return ""
        title, day, time, repeat = str(data["title"]).strip()[:500], str(data["day"]), str(data.get("time") or ""), str(data.get("repeat") or "")
        date.fromisoformat(day)
        if not title or (time and not re.fullmatch(TIME, time)):
            raise ValueError("Незрозуміла справа")
        if old is None or (old["day"], old["time"], old["repeat"], old["notes"]) != (day, time, repeat, str(data.get("notes") or "")):
            new, fresh = plan.add(title, day, time, repeat, str(data.get("notes") or "")[:4000])
            if old and new["id"] != pid:
                plan.remove(pid)
            pid = new["id"]
        plan.rename(pid, title)
        if repeat:
            have, want = set(plan.get(pid)["done_days"]), {date.fromisoformat(str(d)).isoformat() for d in list(data.get("days") or [])[-400:]}
            for d in have ^ want:
                plan.done(pid, d in want, d)
        if bool(data.get("done")) != plan.get(pid)["done"]:
            mem.execute(f"UPDATE {'reminders' if pid[0] == 'r' else 'ui_tasks'} SET done = ? WHERE id = ?", (int(bool(data.get("done"))), int(pid[1:])))
        return f"{pid}@{plan.get(pid)['created']}"

    def put_scenario(self, sid: str, data: dict[str, Any] | None) -> str:
        svc = self.scenarios
        old = next((s for s in svc.list() if s["id"] == sid), None) if sid else None
        if data is None:
            if old:
                svc.delete(sid)
            return ""
        raw = {k: data[k] for k in SCENARIO if k in data}
        raw["edges"] = [e for e in raw.get("edges") or [] if isinstance(e, dict)
                        and re.fullmatch(r"[\w-]{1,40}", str(e.get("id") or "x")) and re.fullmatch(r"[\w-]{1,20}", str(e.get("port") or "out"))]
        same = next((s for s in svc.list() if s["id"] != sid and s["name"].strip().lower() == str(raw.get("name", "")).strip().lower()), None)
        if same and untouched(same) and not old:  # the ready example of this computer gives way to the person's own version
            old, sid, same = same, same["id"], None
        if same:  # the ending comes from the content's own id, so every device arrives at the same name
            raw["name"] = f"{str(raw['name'])[:70]} · {str(data.get('key') or '')[-4:]}"
        from ..scenarios.service import clean_scenario

        new = clean_scenario({**raw, "enabled": False}, svc._known)
        kept = old is not None and does(old) == does(new)  # only moved or renamed: nothing to look over again
        new["enabled"] = bool(kept and old and old.get("enabled", True))
        return str(svc.save(new, sid or None, author=str(old.get("author", "user")) if kept and old else FROM_ACCOUNT)["id"])


def local_router(data: LocalData) -> APIRouter:
    router = APIRouter()

    @router.get("/account/local")
    async def listing() -> dict[str, Any]:
        return data.all()

    @router.post("/account/local")
    async def put(body: dict[str, Any]) -> dict[str, str]:
        kind, value = body.get("kind"), body.get("data")
        if kind not in ("task", "fact", "scenario") or not (value is None or isinstance(value, dict)):
            raise HTTPException(400, {"message": "Невідомий запис"})
        try:
            return {"id": data.put(kind, str(body.get("id") or ""), value)}
        except (AppError, ValueError, KeyError, TypeError) as exc:
            raise HTTPException(422, {"code": "unfit", "message": str(getattr(exc, "message", "") or exc)}) from exc

    return router
