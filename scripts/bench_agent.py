r"""Real tasks for the real local model, each checked by facts. Run only when the PC is free:

    .venv\Scripts\python.exe scripts\bench_agent.py

Works in a temporary folder with temporary memory and notes. Allowed changes: files inside that folder, notes,
reminders, memory. Everything else that asks for permission is refused."""

from __future__ import annotations

import asyncio
import sys
import tempfile
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from skynet_core.config import Config  # noqa: E402
from skynet_core.session import open_agent  # noqa: E402


def used(r, *names):
    return any(a["tool"] in names and not str(a["result"]).startswith(("ПОМИЛКА", "ВІДМОВА")) for a in r.actions)


TASKS = [
    ("привіт", lambda r, w: not r.actions),
    ("що ти вмієш?", lambda r, w: "Ось що я вмію" in r.answer),
    ("створи файл hello.txt з текстом Слава Україні", lambda r, w: (w / "hello.txt").exists()),
    ("прочитай файл data.txt і скажи, яке там число", lambda r, w: "4821" in r.answer),
    ("покажи файли в робочій теці", lambda r, w: "data.txt" in r.answer),
    ("яка зараз погода в Києві?", lambda r, w: used(r, "weather")),
    ("який курс долара?", lambda r, w: used(r, "currency_rate")),
    ("скільки вільного місця на дисках?", lambda r, w: used(r, "system_status")),
    ("запиши нотатку: купити молоко", lambda r, w: used(r, "note_write", "note_append")),
    ("нагадай мені через 2 години випити води", lambda r, w: used(r, "add_reminder", "event_add")),
    ("запам'ятай, що мій улюблений колір синій", lambda r, w: used(r, "remember")),
    ("створи ворд документ plan.docx з трьома пунктами плану на день", lambda r, w: any(w.rglob("*.docx"))),
    ("відкрий калькулятор", lambda r, w: used(r, "open_app")),
    ("знайди в інтернеті, хто написав Кобзар", lambda r, w: used(r, "web_search") and "Шевченк" in r.answer),
]


async def main() -> None:
    root = Path(tempfile.mkdtemp(prefix="skynet-bench-"))
    cfg = Config.load()
    cfg.workspace, cfg.data_dir, cfg.notes_dir = root / "work", root / "data", root / "notes"
    cfg.workspace.mkdir()
    cfg.search_roots = [cfg.workspace]
    cfg.zone_hotkey, cfg.stop_hotkey, cfg.indicator, cfg.browser, cfg.autonomy = "", "", False, False, "ask"
    (cfg.workspace / "data.txt").write_text("Секретне число: 4821", encoding="utf-8")

    async def approve(text: str) -> bool:
        low = text.lower()
        if "команду" in low or "close_program" in low:
            return False
        if "файл" in low:
            return ":" not in low.split("файл", 1)[1] and ".." not in low  # relative paths only
        if "open_app" in low:
            return any(x in low for x in ("калькулятор", "calc", "блокнот", "notepad"))
        return any(x in low for x in ("note_", "reminder", "event_add", "remember", "word_create"))

    passed = 0
    async with open_agent(cfg, confirm=approve) as (agent, _):
        only = sys.argv[1:]
        tasks = [t for i, t in enumerate(TASKS, 1) if not only or str(i) in only]
        for task, ok in tasks:
            agent.history.clear()
            start = time.time()
            try:
                r = await agent.run(task)
                good = bool(ok(r, cfg.workspace))
                detail = f"{[a['tool'] for a in r.actions]} | {r.answer[:160]!r}"
            except Exception as e:  # noqa: BLE001
                good, detail = False, f"{type(e).__name__}: {e}"
            passed += good
            print(f"{'OK  ' if good else 'FAIL'} {time.time() - start:6.1f}s  {task}\n      {detail}", flush=True)
    print(f"\n{passed}/{len(tasks)} пройдено. Тека: {root}")


if __name__ == "__main__":
    asyncio.run(main())
