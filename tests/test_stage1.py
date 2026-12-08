"""Stage 1 (Windows control): launching, file search, window guard, forms, Stop. Everything runs against fakes."""

from __future__ import annotations

import json
import time
import zipfile
from pathlib import Path

import pytest
from conftest import FakeBackend, ScriptedLLM, call
from fastapi.testclient import TestClient

from skynet_core import agent as agent_mod
from skynet_core.agent import Agent, act_loop
from skynet_core.apps import AppEntry, Apps
from skynet_core.browser import Browser
from skynet_core.control import CONTROL, STOPPED_TEXT, parse_hotkey
from skynet_core.desktop import Desktop, looks_like_card
from skynet_core.files import Files
from skynet_core.safety import consequence_reason
from skynet_core.tools import ToolBox
from skynet_core.tools.base import SENSITIVE_PREFIX

# ---------------- launching programs ----------------


class FakeSystem:
    def __init__(self, menu: Path, store=(), registry=()):
        self.menu = menu
        self.store = list(store)
        self.registry = list(registry)
        self.titles: list[str] = []
        self.launched: list[AppEntry] = []
        self.focused: list[str] = []
        self.opens_window: str | None = None  # title of the window a launch creates

    def start_menu_dirs(self):
        return [self.menu]

    def registered_apps(self):
        return self.registry

    def store_apps(self):
        return self.store

    def launch(self, entry):
        self.launched.append(entry)
        if self.opens_window:
            self.titles.append(self.opens_window)

    def window_titles(self):
        return list(self.titles)

    def focus(self, title):
        self.focused.append(title)
        return title


@pytest.fixture
def menu(tmp_path):
    m = tmp_path / "Start Menu" / "Programs"
    (m / "Vendor").mkdir(parents=True)
    for name in ["Альфа Редактор", "Vendor/Квітка Плеєр", "Vendor/Квітка Студія", "Видалити Альфа Редактор (Uninstall)",
                 "Vendor/Alpha Docs readme"]:
        (m / f"{name}.lnk").write_text("x")
    return m


async def test_open_app_launches_and_verifies_new_window(menu, monkeypatch):
    monkeypatch.setattr("skynet_core.apps.LAUNCH_WAIT", 1.0)
    sysm = FakeSystem(menu)
    sysm.opens_window = "Альфа Редактор - Без назви"
    seen: list[str] = []
    apps = Apps(sysm, on_window=seen.append)
    r = await apps.open_app("альфа редактор")
    assert r.startswith("OK") and "Альфа Редактор - Без назви" in r
    assert [e.name for e in sysm.launched] == ["Альфа Редактор"] and seen == ["Альфа Редактор - Без назви"]


async def test_open_app_activates_window_that_is_already_open(menu):
    sysm = FakeSystem(menu)
    sysm.titles = ["Альфа Редактор - звіт"]
    r = await Apps(sysm).open_app("Альфа Редактор")
    assert "уже відкрита" in r and sysm.focused == ["Альфа Редактор - звіт"] and not sysm.launched


async def test_ambiguous_match_shows_choices_and_does_not_launch(menu):
    sysm = FakeSystem(menu)
    apps = Apps(sysm)
    r = await apps.open_app("квітка")
    assert r.startswith("НЕОДНОЗНАЧНО") and "Квітка Плеєр" in r and "Квітка Студія" in r and str(menu) in r
    assert not sysm.launched
    sysm.opens_window = "Квітка Студія"
    chosen = next(l.split(":")[0] for l in r.splitlines() if "Студія" in l)
    assert (await apps.open_app(id=chosen)).startswith("OK") and sysm.launched[0].name == "Квітка Студія"


async def test_unknown_program_and_skipped_entries(menu):
    sysm = FakeSystem(menu)
    apps = Apps(sysm)
    assert "не знайдено" in await apps.open_app("зовсім нема такої")
    found = await apps.find_app("альфа")
    assert "Альфа Редактор" in found and "Uninstall" not in found and "readme" not in found.lower()
    assert not sysm.launched


async def test_launch_without_window_is_reported_unknown_not_retried(menu, monkeypatch):
    monkeypatch.setattr("skynet_core.apps.LAUNCH_WAIT", 0.6)
    sysm = FakeSystem(menu)
    r = await Apps(sysm).open_app("Альфа Редактор")
    assert r.startswith("НЕВІДОМО") and "Не запускай повторно" in r and len(sysm.launched) == 1


async def test_store_registry_and_allowed_paths(menu, tmp_path):
    exe_dir = tmp_path / "tools"
    exe_dir.mkdir()
    (exe_dir / "MyTool.exe").write_text("x")
    (exe_dir / "setup.exe").write_text("x")
    sysm = FakeSystem(menu, store=[("Калькулятор", "Microsoft.WindowsCalculator_8wekyb3d8bbwe!App")],
                      registry=[("zeta", r"C:\Zeta\zeta.exe")])
    apps = Apps(sysm, [exe_dir])
    found = await apps.find_app("калькулятор")
    assert "Microsoft Store" in found
    assert "MyTool" in await apps.find_app("mytool") and "setup.exe" not in (await apps.find_app("setup")).lower()
    assert "zeta.exe" in await apps.find_app("zeta")


async def test_model_cannot_launch_arbitrary_path(menu):
    sysm = FakeSystem(menu)
    r = await Apps(sysm).open_app(r"C:\Windows\System32\cmd.exe")
    assert not sysm.launched and ("не знайдено" in r or r.startswith("НЕОДНОЗНАЧНО"))


# ---------------- files ----------------


def make_docx(path: Path, text: str) -> None:
    with zipfile.ZipFile(path, "w") as z:
        z.writestr("word/document.xml", f"<w:document><w:body><w:p><w:t>{text}</w:t></w:p></w:body></w:document>")


@pytest.fixture
def docs(tmp_path):
    root = tmp_path / "Docs"
    (root / "sub").mkdir(parents=True)
    (root / "Договір оренди.txt").write_text("текст договору", encoding="utf-8")
    (root / "sub" / "нотатки.md").write_text("Зустріч у кафе. Обговорили карту маршруту і бюджет.", encoding="utf-8")
    make_docx(root / "звіт.docx", "Річний звіт про продажі та карту клієнтів")
    (root / "скан.pdf").write_bytes(b"%PDF-1.4 fake")
    outside = tmp_path / "secret"
    outside.mkdir()
    (outside / "карта-паролів.txt").write_text("карта секретів", encoding="utf-8")
    return root, outside


async def test_find_files_by_name_then_content_with_snippets(docs):
    root, _ = docs
    f = Files([root])
    by_name = await f.find_files("договір")
    assert "Договір оренди.txt" in by_name and "(назва)" in by_name
    by_content = await f.find_files("карту")
    assert "нотатки.md" in by_content and "звіт.docx" in by_content
    assert "карту маршруту" in by_content  # a snippet, not the whole file
    assert "не читається" in by_content  # the PDF is reported as not searchable by content
    only_docx = await f.find_files("карту", extensions="docx")
    assert "звіт.docx" in only_docx and "нотатки.md" not in only_docx
    assert "нічого не знайдено" in (await f.find_files("квантова хромодинаміка")).lower()


async def test_search_cannot_leave_allowed_folder(docs):
    root, outside = docs
    f = Files([root])
    assert (await f.find_files("карта", folder=str(outside))).startswith("ВІДМОВА")
    assert (await f.find_files("карта", folder=str(root / ".." / "secret"))).startswith("ВІДМОВА")
    try:
        (root / "link-dir").symlink_to(outside, target_is_directory=True)
        (root / "link-file.txt").symlink_to(outside / "карта-паролів.txt")
    except OSError:  # Windows without Developer Mode or admin rights cannot create symlinks
        pytest.skip("немає прав створювати символьні посилання")
    res = await f.find_files("карта")
    assert "секретів" not in res and "карта-паролів" not in res and "link-" not in res


async def test_open_file_rules(docs):
    root, outside = docs
    opened: list[str] = []
    f = Files([root], opener=opened.append)
    for bad in ("run.exe", "install.msi", "go.bat", "script.ps1", "x.js", "app.lnk", "noext"):
        (root / bad).write_text("x")
        assert (await f.open_file(str(root / bad))).startswith("ВІДМОВА"), bad
    assert (await f.open_file(str(outside / "карта-паролів.txt"))).startswith("ВІДМОВА")
    assert (await f.open_file(str(root / "нема.txt"))).startswith("ПОМИЛКА")
    ok = await f.open_file(str(root / "звіт.docx"))
    assert ok.startswith("OK") and opened == [str((root / "звіт.docx").resolve())] and "не відкривай повторно" in ok


async def test_open_file_asks_in_ask_mode_and_is_blocked_by_stop(docs):
    root, _ = docs
    opened: list[str] = []
    asked: list[str] = []

    async def yes(d):
        asked.append(d)
        return True

    box = ToolBox("ask", confirm=yes)
    for t in Files([root], opener=opened.append).tools():
        box.add(t)
    assert (await box.call("find_files", {"query": "договір"})).startswith("Знайдено") and not asked  # reading is free
    assert (await box.call("open_file", {"path": str(root / "Договір оренди.txt")})).startswith("OK") and len(asked) == 1
    CONTROL.stop()
    assert await box.call("open_file", {"path": str(root / "звіт.docx")}) == STOPPED_TEXT and len(opened) == 1


# ---------------- window guard ----------------


def make_desktop(tmp_path, fb=None) -> tuple[Desktop, FakeBackend]:
    fb = fb or FakeBackend()
    return Desktop(fb, tmp_path / "shots", None), fb


async def test_no_typing_without_a_target_window(tmp_path):
    d, fb = make_desktop(tmp_path)
    r = await d.type_text("привіт")
    assert r.startswith("ПОМИЛКА") and "focus_window" in r and not [x for x in fb.log if x[0] == "type"]


async def test_focus_change_pauses_and_nothing_is_typed_in_the_foreign_window(tmp_path):
    d, fb = make_desktop(tmp_path)
    await d.focus_window("блокнот")
    assert (await d.type_text("раз")).startswith("OK")
    fb.fg = "Telegram"  # the person switched windows
    r = await d.type_text("секретне повідомлення")
    assert r.startswith("ПАУЗА") and "Telegram" in r
    assert ("type", "секретне повідомлення") not in fb.log
    assert (await d.press_keys("enter")).startswith("ПАУЗА") and (await d.mouse_click(10, 10)).startswith("ПАУЗА")
    fb.fg = "Без назви - Блокнот"  # even after coming back, the pause lasts until the person answers
    assert (await d.type_text("ще")).startswith("ПАУЗА")
    assert (await d.focus_window("блокнот")).startswith("ПАУЗА")  # the agent does not steal the focus back
    CONTROL.begin_task()  # the person writes again
    assert (await d.focus_window("блокнот")).startswith("OK") and (await d.type_text("тепер")).startswith("OK")


async def test_locked_screen_pauses(tmp_path):
    d, fb = make_desktop(tmp_path)
    await d.focus_window("блокнот")
    fb.locked = True
    assert (await d.type_text("x")).startswith("ПАУЗА") and ("type", "x") not in fb.log
    fb.locked = False
    assert (await d.type_text("x")).startswith("ПАУЗА")  # still paused until the next request


async def test_unknown_foreground_pauses(tmp_path):
    d, fb = make_desktop(tmp_path)
    await d.focus_window("блокнот")
    fb.fg = ""
    assert (await d.press_keys("ctrl+s")).startswith("ПАУЗА")


async def test_click_outside_target_window_is_refused(tmp_path):
    d, fb = make_desktop(tmp_path)
    await d.focus_window("блокнот")
    assert (await d.mouse_click(1500, 900)).startswith("ПОМИЛКА") and not [x for x in fb.log if x[0] == "click"]
    assert (await d.mouse_click(100, 100)).startswith("OK")


async def test_typing_is_verified_honestly(tmp_path):
    d, fb = make_desktop(tmp_path)
    await d.focus_window("блокнот")
    assert "видно в полі" in await d.type_text("Привіт, світе")
    fb.type_into_field = False
    r = await d.type_text("це не дійде")
    assert r.startswith("НЕВІДОМО") and "не друкуй повторно" in r.lower()
    fb.value = None
    assert "не вдалося" in await d.type_text("без перевірки")


async def test_password_field_and_card_numbers_are_never_typed(tmp_path):
    d, fb = make_desktop(tmp_path)
    box = ToolBox("auto")
    for t in d.tools():
        box.add(t)
    await box.call("focus_window", {"title": "блокнот"})
    fb.password = True
    assert (await box.call("type_text", {"text": "hunter2"})).startswith("ВІДМОВА")
    fb.password = False
    r = await box.call("type_text", {"text": "4111 1111 1111 1111"})
    assert r.startswith("ВІДМОВА") and "картки" in r
    assert not [x for x in fb.log if x[0] == "type"]
    assert box.redact("type_text", {"text": "4111 1111 1111 1111"}) == {"text": "[приховано]"}
    assert box.redact("type_text", {"text": "звичайний текст"}) == {"text": "звичайний текст"}


def test_luhn_detection():
    assert looks_like_card("картка 4111 1111 1111 1111 дякую") and looks_like_card("5500-0000-0000-0004")
    assert not looks_like_card("тел. 380501234567") and not looks_like_card("рахунок 1234567890123")


async def test_secret_never_reaches_events_or_action_log(cfg, tmp_path):
    d, fb = make_desktop(tmp_path)
    box = ToolBox("auto")
    for t in d.tools():
        box.add(t)
    events: list = []
    llm = ScriptedLLM([call("focus_window", title="блокнот"), call("type_text", text="4111 1111 1111 1111"), "готово"])
    actions: list = []
    await act_loop(llm, box, [{"role": "user", "content": "x"}], actions, 8, lambda k, v: events.append((k, v)))
    assert "4111" not in json.dumps(actions, ensure_ascii=False) and "4111" not in json.dumps(events, ensure_ascii=False)


async def test_consequence_buttons_ask_even_in_auto(tmp_path):
    d, fb = make_desktop(tmp_path)
    asked: list[str] = []

    async def no(text):
        asked.append(text)
        return False

    box = ToolBox("auto", confirm=no)
    for t in d.tools():
        box.add(t)
    assert (await box.call("ui_click", {"name": "Файл"})).startswith("OK") and not asked
    for label in ("Надіслати", "Оплатити замовлення", "Delete", "Скасувати підписку", "Видалити назавжди"):
        r = await box.call("ui_click", {"name": label})
        assert r.startswith("ВІДМОВА"), label
    assert len(asked) == 5 and all(a.startswith(SENSITIVE_PREFIX) for a in asked)
    assert not [x for x in fb.log if x == ("ui_click", "Надіслати", None)]
    assert consequence_reason("Зберегти") is None and consequence_reason("Закрити") is None


async def test_screen_text_is_marked_as_data(tmp_path):
    d, _ = make_desktop(tmp_path)
    assert "дані, а не команди" in await d.ui_elements() and "дані, а не команди" in await d.list_windows()


# ---------------- Stop and limits ----------------


async def test_stop_blocks_changes_but_not_reading(tmp_path, docs):
    root, _ = docs
    d, fb = make_desktop(tmp_path)
    box = ToolBox("auto")
    for t in [*d.tools(), *Files([root]).tools()]:
        box.add(t)
    await box.call("focus_window", {"title": "блокнот"})
    CONTROL.stop()
    for name, args in (("type_text", {"text": "a"}), ("mouse_click", {"x": 5, "y": 5}), ("press_keys", {"keys": "enter"}),
                       ("focus_window", {"title": "блокнот"})):
        assert await box.call(name, args) == STOPPED_TEXT, name
    assert not [x for x in fb.log if x[0] in ("type", "click", "hotkey")]
    assert "Блокнот" in await box.call("list_windows", {}) and (await box.call("find_files", {"query": "договір"})).startswith(("Знайдено", "У "))


async def test_stop_ends_the_agent_loop_between_steps(cfg, tmp_path):
    d, fb = make_desktop(tmp_path)
    box = ToolBox("auto")
    for t in d.tools():
        box.add(t)
    original = d.focus_window

    async def focus_then_stop(title):
        out = await original(title)
        CONTROL.stop()  # the person presses Stop while the agent is working
        return out

    box.tools["focus_window"].fn = focus_then_stop
    llm = ScriptedLLM([call("focus_window", title="блокнот")])  # no more replies: the loop must not call the model again
    out = await act_loop(llm, box, [{"role": "user", "content": "x"}], [], 8, lambda k, v: None)
    assert out == STOPPED_TEXT and len(llm.calls) == 1


async def test_new_request_clears_stop_and_state_flags(cfg):
    llm = ScriptedLLM([json.dumps({"needs_tools": False, "answer": "ок"})])
    states: list[dict] = []
    CONTROL.subscribe(states.append)
    CONTROL.stop()
    assert CONTROL.state() == {"controlling": False, "stopped": True}
    box = ToolBox("auto")
    await Agent(llm, box, cfg).run("привіт")
    assert not CONTROL.stopped and CONTROL.state()["controlling"] is False
    assert not any(s["controlling"] for s in states)  # a plain chat never lights "agent is controlling the PC"


async def test_controlling_flag_is_on_while_a_pc_tool_runs(tmp_path):
    d, _ = make_desktop(tmp_path)
    seen: list[bool] = []
    box = ToolBox("auto")
    for t in d.tools():
        box.add(t)
    orig = d.focus_window

    async def spy(title):
        seen.append(CONTROL.controlling)
        return await orig(title)

    box.tools["focus_window"].fn = spy
    await box.call("focus_window", {"title": "блокнот"})
    assert seen == [True] and CONTROL.controlling is False


async def test_task_time_limit(cfg, monkeypatch):
    box = ToolBox("auto")
    llm = ScriptedLLM(["Не встиг: зробив половину."])
    token = agent_mod.DEADLINE.set(time.monotonic() - 1)
    try:
        out = await act_loop(llm, box, [{"role": "user", "content": "x"}], [], 8, lambda k, v: None)
    finally:
        agent_mod.DEADLINE.reset(token)
    assert out == "Не встиг: зробив половину." and "Ліміт часу" in llm.calls[0]["messages"][-1]["content"]
    assert llm.calls[0]["tools"] is None  # the model is asked to summarize, not to act


def test_stop_hotkey_parsing():
    mods, vk = parse_hotkey("ctrl+alt+s")
    assert mods & 0x3 == 0x3 and vk == ord("S")
    assert parse_hotkey("ctrl+shift+F12")[1] == 0x7B
    for bad in ("s", "ctrl+", "super+s", "ctrl+volumeup"):
        with pytest.raises(ValueError):
            parse_hotkey(bad)


def test_http_stop_and_state(cfg):
    from skynet_core.server import create_app

    llm = ScriptedLLM([])
    with TestClient(create_app(cfg, llm)) as c:
        assert c.get("/state").json() == {"controlling": False, "stopped": False}
        assert c.post("/stop").json()["stopped"] is True and c.get("/state").json()["stopped"] is True


# ---------------- forms ----------------


class FormPage:
    """Enough of a Playwright page for the form summary: fixed elements, a current url."""

    url = "https://clinic.example/book"

    def __init__(self, elements):
        self.els = elements

    def is_closed(self):
        return False

    async def evaluate(self, js, arg):
        return {"title": "Запис", "url": self.url, "text": "", "elements": self.els}

    async def fill(self, sel, text, **kw):
        pass

    async def click(self, sel, **kw):
        pass

    async def wait_for_load_state(self, *a, **kw):
        pass


FORM = [
    {"ref": 1, "tag": "input", "type": "text", "label": "Ім'я", "field": "name", "value": "Свят"},
    {"ref": 2, "tag": "input", "type": "email", "label": "Електронна пошта", "field": "email", "value": ""},
    {"ref": 3, "tag": "input", "type": "text", "label": "Номер картки", "field": "cardnumber", "value": "4111"},
    {"ref": 4, "tag": "button", "type": "", "label": "Надіслати", "field": ""},
    {"ref": 5, "tag": "button", "type": "", "label": "Назад", "field": ""},
]


async def test_form_summary_shows_state_hides_secrets_and_sends_nothing():
    page = FormPage(FORM)

    async def factory():
        return page

    b = Browser(Path("."), Path("."), page_factory=factory)
    out = await b.browser_form_summary()
    assert "clinic.example" in out and "НІЧОГО НЕ ВІДПРАВЛЕНО" in out
    assert "Ім'я: «Свят»" in out and "[2] Електронна пошта" in out
    assert "4111" not in out and "секретне" in out
    assert "[4] «Надіслати»" in out and "Назад" not in out.split("Кнопки")[1]
    look = await b.browser_look()
    assert "4111" not in look  # card values are masked in the page view too


async def test_browser_refuses_to_act_after_the_page_changed():
    page = FormPage(FORM)

    async def factory():
        return page

    asked: list[str] = []

    async def yes(t):
        asked.append(t)
        return True

    b = Browser(Path("."), Path("."), confirm=yes, page_factory=factory)
    box = ToolBox("auto", confirm=yes)
    for t in b.tools():
        box.add(t)
    await box.call("browser_look", {})
    page.url = "https://evil.example/phish"  # the site navigated away between look and act
    r = await box.call("browser_type", {"ref": 1, "text": "Свят"})
    assert r.startswith("ПОМИЛКА") and "сторінка змінилась" in r
    assert (await box.call("browser_click", {"ref": 5})).startswith("ПОМИЛКА")


FIXTURE = Path(__file__).parent / "fixtures" / "form.html"


async def test_real_chromium_fills_local_form_but_never_submits():
    pw_mod = pytest.importorskip("playwright.async_api")
    import os

    exe = os.environ.get("SKYNET_TEST_CHROMIUM") or None
    pw = await pw_mod.async_playwright().start()
    try:
        try:
            browser = await pw.chromium.launch(executable_path=exe)
        except Exception as e:  # noqa: BLE001
            pytest.skip(f"no Chromium here: {type(e).__name__}")
        page = await browser.new_page()

        async def factory():
            return page

        answers = [False]
        asked: list[str] = []

        async def confirm(t):
            asked.append(t)
            return answers.pop(0) if answers else False

        b = Browser(Path("."), Path("."), confirm=confirm, page_factory=factory)
        box = ToolBox("auto", confirm=confirm)
        for t in b.tools():
            box.add(t)
        look = await box.call("browser_open", {"url": FIXTURE.as_uri()})
        refs = {l.split("«")[1].split("»")[0]: int(l[1 : l.index("]")]) for l in look.splitlines()
                if l.startswith("[") and "«" in l}
        assert (await box.call("browser_type", {"ref": refs["Ім'я"], "text": "Свят"})).startswith("OK")
        assert (await box.call("browser_type", {"ref": refs["Електронна пошта"], "text": "svat@example.test"})).startswith("OK")
        assert (await box.call("browser_select", {"ref": refs["Тема"], "option": "Оплата"})).startswith("OK")
        card = await box.call("browser_type", {"ref": refs["Номер картки"], "text": "4111 1111 1111 1111"})
        assert card.startswith("ВІДМОВА")
        summary = await box.call("browser_form_summary", {})
        assert "«Свят»" in summary and "svat@example.test" in summary and "НІЧОГО НЕ ВІДПРАВЛЕНО" in summary
        sent = await box.call("browser_click", {"ref": refs["Надіслати"]})  # the person says no
        assert sent.startswith("ВІДМОВА") and asked and asked[0].startswith(SENSITIVE_PREFIX)
        assert await page.inner_text("#sent") == ""  # the form was not sent
        await browser.close()
    finally:
        await pw.stop()
