"""Window panels: day plan, action log, tool rules and permission mode, uploads."""

from __future__ import annotations

import json
from datetime import date

from conftest import ScriptedLLM, call
from fastapi.testclient import TestClient

from skynet_core.server import create_app


def make(cfg, tmp_path, llm=None):
    cfg.data_dir = tmp_path / "data"
    cfg.data_dir.mkdir()
    return TestClient(create_app(cfg, llm=llm or ScriptedLLM([]), token="", ui_dir=None))


def test_day_plan_mixes_timed_reminders_and_todos(cfg, tmp_path):
    today = date.today().isoformat()
    with make(cfg, tmp_path) as c:
        timed = c.post("/tasks", json={"title": "Дзвінок Олегу", "date": today, "time": "23:58"}).json()
        todo = c.post("/tasks", json={"title": "Купити хліб", "date": today}).json()
        assert timed["id"].startswith("r") and timed["schedule"]["time"] == "23:58"
        assert todo["id"].startswith("t") and todo["schedule"]["time"] is None
        agenda = c.get(f"/tasks/agenda?day={today}").json()
        assert [a["title"] for a in agenda] == ["Дзвінок Олегу", "Купити хліб"]
        assert agenda[0]["at"] == f"{today}T23:58"
        # the agent sees the timed task as an ordinary reminder
        r = c.app.state.agent.tools.tools
        assert c.patch(f"/tasks/{todo['id']}", json={"done": True}).json()["done"] is True
        assert [t["id"] for t in c.get("/tasks").json()] == [timed["id"]]
        assert any(t["id"] == todo["id"] for t in c.get("/tasks?done=true").json())
        assert c.delete(f"/tasks/{timed['id']}").status_code == 204
        assert c.get("/tasks").json() == []
        assert c.post("/tasks", json={"title": "x", "time": "25"}).status_code == 400
        assert "add_reminder" in r or "delegate" in r


def test_tool_rules_and_mode(cfg, tmp_path):
    cfg.autonomy = "auto"
    llm = ScriptedLLM([
        json.dumps({"needs_tools": True, "steps": ["запис"]}),
        call("write_file", path="a.txt", content="1"),
        "не можна",
        json.dumps({"done": True}),
    ])
    with make(cfg, tmp_path, llm) as c:
        tools = {t["name"]: t for t in c.get("/agent/tools").json()["tools"]}
        assert tools["write_file"]["risk"] == "low" and tools["read_file"]["risk"] == "read_only"
        assert c.put("/agent/tools/write_file/rule", json={"decision": "deny"}).json() == {"ok": True}
        assert json.loads((cfg.data_dir / "tool_rules.json").read_text(encoding="utf-8")) == {"write_file": "deny"}
        r = c.post("/chat", json={"message": "запиши a.txt", "allow_actions": True}).json()
        assert not (cfg.workspace / "a.txt").exists() and "заборонив" in r["actions"][0]["result"]
        assert c.get("/agent/permissions").json()["mode"] == "smart"
        assert c.put("/agent/permissions", json={"mode": "trusted"}).json() == {"mode": "trusted", "trusted": None, "core": "auto", "session": False}
        assert c.post("/agent/trusted", json={"minutes": 5, "categories": []}).status_code == 400
        assert c.get("/agent/journal").json()[-1]["tool"] == "write_file"


def test_upload_is_saved_in_workspace(cfg, tmp_path):
    with make(cfg, tmp_path) as c:
        item = c.post("/attachments/upload?name=..%2F..%2Fзвіт.txt", content="привіт".encode()).json()
        assert item["name"] == "звіт.txt" and (cfg.workspace / "uploads" / "звіт.txt").read_text(encoding="utf-8") == "привіт"
        assert c.get(f"/attachments/{item['id']}").content == "привіт".encode()
        assert c.post("/attachments/upload?name=звіт.txt", content=b"2").json()["name"] == "звіт_1.txt"


def test_trust_for_a_while(cfg, tmp_path):
    from skynet_core.tools.base import ToolBox

    cfg.autonomy = "ask"
    with make(cfg, tmp_path) as c:
        box = c.app.state.agent.all_tools if hasattr(c.app.state.agent, "all_tools") else c.app.state.agent.tools
        write, cmd = box.tools["write_file"], box.tools["run_command"]
        assert box._needs_confirm(write, {"path": "a.txt", "content": "1"})
        st = c.post("/agent/trusted", json={"minutes": 10, "categories": ["files"], "paths": [str(cfg.workspace)]}).json()
        assert st["mode"] == "trusted" and 590 < st["trusted"]["seconds_left"] <= 600
        assert not box._needs_confirm(write, {"path": str(cfg.workspace / "a.txt"), "content": "1"})
        assert box._needs_confirm(write, {"path": str(tmp_path.parent / "elsewhere.txt"), "content": "1"})  # outside the folder
        assert box._needs_confirm(cmd, {"command": "dir"})  # terminal commands always ask
        assert isinstance(box, ToolBox) and box.trust is not None
        box.trust["until"] = 0  # time is up
        assert box.trust is None and box._needs_confirm(write, {"path": str(cfg.workspace / "a.txt"), "content": "1"})
        c.post("/agent/trusted", json={"minutes": 10, "categories": ["files"]})
        assert c.delete("/agent/trusted").json()["trusted"] is None
        assert c.put("/agent/permissions", json={"mode": "ask"}).json()["mode"] == "ask"


def test_custom_tools_from_the_workshop(cfg, tmp_path):
    with make(cfg, tmp_path) as c:
        ws = c.app.state.agent.workshop
        r = ws.draft("add", "Додає два числа", {"type": "object", "properties": {"a": {"type": "integer"}, "b": {"type": "integer"}}},
                     "сума", "def run(a, b):\n    return a + b\n", "from tool import run\n\ndef test_add():\n    assert run(1, 2) == 3\n")
        assert "add" in r or "OK" in r
        lst = c.get("/agent/custom-tools").json()
        assert lst[0]["name"] == "add" and "не активна" in lst[0]["description"]
        detail = c.get("/agent/custom-tools/add").json()
        assert "return a + b" in detail["code"] and detail["spec"]["description"] == "Додає два числа"
        assert c.delete("/agent/custom-tools/add").status_code == 204
        assert c.get("/agent/custom-tools").json() == [] and not (ws.root / "add").exists()


def test_telegram_connect_with_claim_code(cfg, tmp_path, monkeypatch):
    from skynet_core import desktop_messengers as dm

    monkeypatch.setenv("SKYNET_ENV_FILE", str(tmp_path / ".env"))
    monkeypatch.delenv("TELEGRAM_BOT_TOKEN", raising=False)
    monkeypatch.delenv("TELEGRAM_ALLOWED_USERS", raising=False)

    async def fake_name(token):
        if token.startswith("bad"):
            raise ValueError("Telegram не прийняв токен")
        return "skynet_test_bot"

    started = []
    monkeypatch.setattr(dm, "bot_name", fake_name)
    monkeypatch.setattr(dm.TelegramProcess, "start", lambda self: started.append(1))
    monkeypatch.setattr(dm.TelegramProcess, "running", lambda self: bool(started))
    with make(cfg, tmp_path) as c:
        assert c.get("/integrations/telegram").json()["connected"] is False
        assert c.put("/integrations/telegram", json={"token": "bad-token-123"}).status_code == 400
        st = c.put("/integrations/telegram", json={"token": "123456:ABCDEF-good"}).json()
        assert st["connected"] and st["bot"].startswith("skynet_test_bot — напиши боту: /start ")
        env = (tmp_path / ".env").read_text(encoding="utf-8")
        assert "TELEGRAM_BOT_TOKEN=123456:ABCDEF-good" in env and "SKYNET_TELEGRAM_CLAIM_CODE=" in env
        assert c.delete("/integrations/telegram").json() == {"connected": False}
        assert "TELEGRAM_BOT_TOKEN" not in (tmp_path / ".env").read_text(encoding="utf-8")


def test_telegram_claim_code(monkeypatch, tmp_path):
    from skynet_core.telegram import Bot

    monkeypatch.setenv("SKYNET_ENV_FILE", str(tmp_path / ".env"))
    monkeypatch.setenv("SKYNET_TELEGRAM_CLAIM_CODE", "4821")
    bot = Bot("t", set(), None)
    assert not bot.claim(77, "/start 1111") and not bot.claim(77, "/start")
    assert bot.claim(77, "/start 4821") and bot.users == {77}
    assert not bot.claim(88, "/start 4821")  # the code works once
    assert "TELEGRAM_ALLOWED_USERS=77" in (tmp_path / ".env").read_text(encoding="utf-8")


def test_chat_pictures_come_only_from_uploads(cfg, tmp_path):
    with make(cfg, tmp_path) as c:
        png = b"\x89PNG\r\n\x1a\n" + b"0" * 20
        kept = c.post("/attachments/upload?name=screen.png", content=png).json()
        name = kept["path"].replace("\\", "/").split("/")[-1]
        r = c.get("/attachments/picture", params={"name": name})
        assert r.content == png and r.headers["content-type"] == "image/png"
        note = c.post("/attachments/upload?name=a.txt", content=b"text").json()["path"].replace("\\", "/").split("/")[-1]
        (tmp_path / "secret.png").write_bytes(png)
        for bad in (note, "none.png", str(tmp_path / "secret.png"), "../secret.png", "..", ""):
            assert c.get("/attachments/picture", params={"name": bad}).status_code == 404, bad


def test_table_of_an_answer_becomes_excel_without_formulas(cfg, tmp_path, monkeypatch):
    from openpyxl import load_workbook

    from skynet.tools import office

    opened = []
    monkeypatch.setattr(office, "_out", lambda title, ext, cfg: tmp_path / f"{title}.{ext}")
    monkeypatch.setattr(office, "_open", lambda p, on: opened.append((p.name, on)))
    with make(cfg, tmp_path) as c:
        r = c.post("/chat/table", json={"title": "Ціни", "headers": ["Що", "Ціна"], "rows": [["=HYPERLINK(1)", "5"], ["Сир"]]}).json()
        cells = [x for row in load_workbook(r["path"]).active.iter_rows() for x in row]
        assert r["name"] == "Ціни.xlsx" and "Сир" in [x.value for x in cells]
        assert not [x for x in cells if x.data_type == "f"]

        (tmp_path / "run.bat").write_text("x")
        assert c.post("/chat/open-file", json={"path": r["path"]}).json() == {"ok": True}
        for bad in (str(tmp_path / "run.bat"), str(tmp_path / "none.xlsx"), "a.xlsx", ""):
            assert c.post("/chat/open-file", json={"path": bad}).status_code == 404, bad
        assert opened == [("Ціни.xlsx", True), ("Ціни.xlsx", True)]
