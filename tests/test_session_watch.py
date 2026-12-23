"""«Дозволяти до кінця сесії», «увімкни фільм» till it plays full screen, twins of tool names, hung web calls."""

from __future__ import annotations

import threading
import time
import asyncio
import time

from conftest import ScriptedLLM, call
from fastapi.testclient import TestClient

from skynet_core.agent import Agent, wants_watch
from skynet_core.server import create_app
from skynet_core.tools import ToolBox
from skynet_core.tools import base as base_mod
from skynet_core.tools.base import Tool
from skynet_core.web import Web, _junk_answer


def tool(name: str, risk: str = "write", result: str = "OK", **kw) -> Tool:
    async def fn(**args):
        return result

    return Tool(name, name, {"type": "object", "properties": {}}, fn, risk, **kw)


def test_session_approval_covers_ordinary_actions_only():
    box = ToolBox(autonomy="ask")
    for t in (tool("write_file"), tool("run_command", "exec"), tool("delete_history"), tool("clipboard_read"),
              tool("browser_click", "exec", sensitive_if=lambda a: "оплата" if a.get("pay") else None)):
        box.add(t)
    view = box.view(["write_file"])
    T = box.tools
    assert box._needs_confirm(T["write_file"], {})
    view.session_ok = True  # a view sets it for the whole agent
    assert box.session_ok
    assert not box._needs_confirm(T["write_file"], {})
    assert not box._needs_confirm(T["run_command"], {"command": "dir"})
    assert not box._needs_confirm(T["browser_click"], {"ref": 3})
    assert box._needs_confirm(T["run_command"], {"command": "format C:"})  # dangerous still asks
    assert box._needs_confirm(T["browser_click"], {"pay": True})          # money still asks
    assert box._needs_confirm(T["delete_history"], {})
    assert box._needs_confirm(T["clipboard_read"], {})


def test_window_button_allows_for_the_session(cfg, tmp_path):
    cfg.autonomy = "ask"
    cfg.data_dir = tmp_path / "data"
    cfg.data_dir.mkdir()
    llm = ScriptedLLM([call("write_file", path="a.txt", content="1"), call("write_file", path="b.txt", content="2"),
                       "Записав два файли.", '{"done": true, "problem": ""}'])
    with TestClient(create_app(cfg, llm=llm, token="", ui_dir=None)) as c:
        run = c.post("/runs", json={"model": "gemini/x", "messages": [{"role": "user", "content": "запиши два файли"}]}).json()
        # The test client hands over a stream only when it has ended, so the answer comes from another thread.
        def answer():
            for _ in range(200):
                if c.post(f"/runs/{run['id']}/approvals/a1", json={"approved": True, "remember": True}).json() == {"ok": True}:
                    return
                time.sleep(0.05)

        person = threading.Thread(target=answer)
        person.start()
        asked = [line for line in c.get(f"/runs/{run['id']}/events").text.splitlines() if line.startswith("data:") and '"always_confirm"' in line]
        person.join()
        assert '"always_confirm": false' in asked[0]  # the card offers «до кінця сесії»
        assert len(asked) == 1  # the second file needed no question
        assert (cfg.workspace / "b.txt").read_text(encoding="utf-8") == "2"
        assert c.get("/agent/permissions").json()["session"] is True
        assert c.delete("/agent/trusted").json()["session"] is False


async def test_view_runs_a_real_tool_it_does_not_offer_and_twins():
    box = ToolBox(autonomy="auto")
    box.add(tool("open_url", "exec", result="OK: відкрито"))
    box.add(tool("browser_video", "exec", result="OK: відео"))
    view = box.view(["browser_video"])
    assert await view.call("browser_open", {}) == "OK: відкрито"  # the model's name for open_url
    assert (await view.call("no_such_tool", {})).startswith("ПОМИЛКА: інструмента")


async def test_hung_web_call_gives_up(monkeypatch):
    async def hang(**_):
        await asyncio.sleep(30)

    monkeypatch.setitem(base_mod.TIMED, "fetch_page", 0.05)
    box = ToolBox(autonomy="auto")
    box.add(Tool("fetch_page", "x", {"type": "object", "properties": {}}, hang, "read"))
    out = await box.call("fetch_page", {})
    assert out.startswith("ПОМИЛКА: fetch_page не впорався")


async def test_perplexity_sign_up_page_is_not_an_answer():
    assert _junk_answer("Зареєструйтеся та повторіть свій запит.")
    assert not _junk_answer("Сахарин це серіал 2024 року. " * 10)
    w = Web(env={})

    async def fake(q):
        return "Зареєструйтеся та повторіть свій запит.", []

    w.browser_perplexity = fake
    assert (await w.ask_perplexity("що за серіал")).startswith("ПОМИЛКА: perplexity.ai")


def test_watch_words():
    assert wants_watch("запусти фільм Сахарин")
    assert wants_watch("увімкни серіал друзі 3 сезон")
    assert not wants_watch("знайди фільм у файлах на диску D")
    assert not wants_watch("що за фільм Інтерстеллар")


async def test_film_is_started_full_screen_after_the_model_stops_at_opened(cfg):
    cfg.fast = True
    seen = []
    box = ToolBox(autonomy="auto")
    box.add(tool("open_url", "exec", result="OK: відкрито uaserials.com/sakharyn", controls_pc=True))

    async def video(action="status", time="", query=""):
        seen.append(action)
        return "OK: відео 00:00:02 з 00:45:00, грає, на весь екран."

    box.add(Tool("browser_video", "v", {"type": "object", "properties": {}}, video, "exec", controls_pc=True))
    llm = ScriptedLLM([call("open_url", url="https://uaserials.com/sakharyn"), "Відкрито.", '{"done": true, "problem": ""}'])
    r = await Agent(llm, box, cfg, on_event=lambda k, d: None).run("запусти фільм Сахарин")
    assert seen == ["fullscreen"]
    assert r.answer.startswith("Увімкнув на весь екран") and r.verified
