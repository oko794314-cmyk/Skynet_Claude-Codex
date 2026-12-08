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
    return any(a["tool"].split(".")[-1] in names and not str(a["result"]).startswith(("ПОМИЛКА", "ВІДМОВА")) for a in r.actions)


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


def text_of(path: Path) -> str:
    return path.read_text(encoding="utf-8", errors="ignore") if path.exists() else ""


def seeked(r, low: float, high: float) -> bool:
    """browser_video reported a time inside [low, high] seconds."""
    import re

    for a in r.actions:
        if a["tool"].endswith("browser_video") and (m := re.search(r"відео (\d\d):(\d\d):(\d\d)", str(a["result"]))):
            h, mi, s = map(int, m.groups())
            if low <= h * 3600 + mi * 60 + s <= high:
                return True
        # a YouTube link with the start time in it (t=60, t=1m) opens at that moment too
        if a["tool"].split(".")[-1] in ("browser_open", "open_url") and "youtube.com/watch" in str(a["args"]) \
                and (m := re.search(r"[?&]t=(\d+)(?:s)?\b|[?&]t=(\d+)m", str(a["args"]))) \
                and not str(a["result"]).startswith(("ПОМИЛКА", "ВІДМОВА")):
            sec = int(m.group(1)) if m.group(1) else int(m.group(2)) * 60
            if low <= sec <= high:
                return True
    return False


# Several steps and tools; the agent has to work out the order itself. Run with: bench_agent.py hard
HARD = [
    ("прочитай data.txt, помнож число звідти на 2 і запиши тільки результат у result.txt",
     lambda r, w: "9642" in text_of(w / "result.txt")),
    ("подивись погоду в Києві і у Львові і запиши в нотатку «погода», де зараз тепліше",
     lambda r, w: sum(a["tool"].endswith("weather") for a in r.actions) >= 2 and used(r, "note_write", "note_append")),
    ("дізнайся курс долара і євро і зроби ексель rates.xlsx: валюта в першому стовпці, курс у другому",
     lambda r, w: used(r, "currency_rate") and any(w.rglob("rates*.xlsx"))),
    ("знайди в робочій теці всі txt файли і зроби ворд документ files.docx зі списком їхніх назв",
     lambda r, w: any(w.rglob("files*.docx"))),
    ("знайди в інтернеті, в якому році вийшов мультфільм Ходячий замок Хаула, і запам'ятай це",
     lambda r, w: "2004" in r.answer and used(r, "remember")),
    ("відкрий у хромі на YouTube трейлер мультфільму Ходячий замок Хаула і перемотай на 1:00",
     lambda r, w: seeked(r, 55, 70)),
    ("відкрий блокнот і надрукуй там: Привіт від Скайнета",
     lambda r, w: used(r, "open_app", "run_command") and used(r, "type_text")),
    ("я дивлюсь фільми і серіали на megogo.net, запам'ятай це", lambda r, w: used(r, "site_save")),
    ("увімкни мультфільм Ходячий замок Хаула",  # after the task above: the film site, not YouTube
     lambda r, w: visited(r, "megogo") and not visited(r, "youtube")),
    ("знайди в інтернеті рецепт борщу і запиши інгредієнти в нотатку «борщ»",
     lambda r, w: used(r, "web_search", "fetch_page") and used(r, "note_write", "note_append")),
    ("нагадай завтра о 9 ранку подзвонити мамі, а потім покажи всі мої нагадування",
     lambda r, w: used(r, "add_reminder", "event_add") and used(r, "list_reminders", "events_list")),
    ("чому в мене мало місця на диску C? що там найбільше займає?", lambda r, w: used(r, "biggest_folders")),
    ("знайди, де найдешевше купити мишку Logitech G102 в Україні, порівняй 2-3 магазини",
     lambda r, w: used(r, "web_search", "browser_open", "fetch_page") and ("грн" in r.answer.lower() or "₴" in r.answer)),
]


def visited(r, host: str) -> bool:
    """A browser or open_url call went to this site (by its arguments or the page it returned)."""
    return any(a["tool"].split(".")[-1] in ("browser_open", "browser_click", "open_url")
               and host in (str(a["args"]) + str(a["result"])[:300]).lower() for a in r.actions)


async def main() -> None:
    import logging

    logging.basicConfig(level=logging.WARNING, format="      %(asctime)s %(name)s: %(message)s", datefmt="%H:%M:%S")
    logging.getLogger("skynet_core.llm").setLevel(logging.INFO)  # how long each model call and rate-limit wait took
    root = Path(tempfile.mkdtemp(prefix="skynet-bench-"))
    cfg = Config.load()
    cfg.workspace, cfg.data_dir, cfg.notes_dir = root / "work", root / "data", root / "notes"
    cfg.workspace.mkdir()
    cfg.search_roots = [cfg.workspace]
    cfg.zone_hotkey, cfg.stop_hotkey, cfg.indicator, cfg.browser, cfg.autonomy = "", "", False, False, "ask"
    if "hard" in sys.argv[1:]:
        cfg.browser, cfg.browser_channel = True, "chrome"  # the browser tasks; its own profile, not the person's Chrome
    (cfg.workspace / "data.txt").write_text("Секретне число: 4821", encoding="utf-8")

    async def approve(text: str) -> bool:
        print(f"      ? {text[:140]}", flush=True)
        low = text.lower()
        if text.startswith("💳"):
            return False
        if any(x in low for x in ("browser_", "open_url", "type_text", "focus_window", "press_keys")):
            return True
        if "команду" in low or "close_program" in low:
            return False
        if "файл" in low:
            return ":" not in low.split("файл", 1)[1] and ".." not in low  # relative paths only
        if "open_app" in low or "відкрити програму" in low:
            return any(x in low for x in ("калькулятор", "calc", "блокнот", "notepad"))
        return any(x in low for x in ("note_", "reminder", "event_add", "remember", "word_create", "excel_write",
                                        "type_text", "focus_window"))

    passed = 0
    async with open_agent(cfg, confirm=approve) as (agent, _):
        args = sys.argv[1:]
        suite = HARD if "hard" in args else TASKS
        only = [a for a in args if a != "hard"]
        tasks = [t for i, t in enumerate(suite, 1) if not only or str(i) in only]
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
