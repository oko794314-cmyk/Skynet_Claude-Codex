"""The new core (skynet package) behind the window's chat, the local Qwen provider and the secret guards."""
from __future__ import annotations

import asyncio
import os
import tempfile

import httpx
import pytest

os.environ.setdefault("SKYNET_HOME", tempfile.mkdtemp())

from skynet import agent as _agent  # noqa: E402,F401  registers every tool in its usual order
from skynet import config, llm, protocols  # noqa: E402
from skynet.tools import base, files  # noqa: E402

from skynet_core import full_engine  # noqa: E402
from skynet_core.desktop_api import MessageIn, Run  # noqa: E402


class FakeModel:
    def __init__(self, script):
        self.script = list(script)
        self.calls = []

    async def stream(self, model, thinking, system, history, tools):
        self.calls.append({"model": model, "system": system, "history": [dict(m) for m in history]})
        step = self.script.pop(0)
        turn = llm.Turn(model=model)
        if isinstance(step, str):
            turn.text = step
            yield {"type": "text", "text": step}
        else:
            turn.calls = [{"id": "c1", "name": step[0], "args": step[1]}]
        yield {"type": "done", "turn": turn}


@base.tool("engine_session_test", "test", {"x": {"type": "string"}}, ["x"], level=base.SESSION, category="internal")
def engine_session_test(x: str) -> str:
    return "changed " + x


@pytest.fixture
def engine(monkeypatch, tmp_path):
    monkeypatch.setenv("SKYNET_HOME", str(tmp_path))
    base.STOP.clear()
    eng = full_engine.Engine()
    return eng


def events(run: Run) -> list[tuple[str, dict]]:
    return [(k, d) for _, k, d in run.events]


# ---- routing -------------------------------------------------------------------

def test_route_picks_the_new_core(monkeypatch):
    monkeypatch.delenv("SKYNET_ENGINE", raising=False)
    monkeypatch.setenv("GEMINI_API_KEY", "AIza-window-key")
    monkeypatch.setenv("GROQ_API_KEY", "gsk_x")
    assert full_engine.route("local/qwen4-35b") == {"chat_model": "local/qwen4-35b", "task_model": "local/qwen4-35b"}
    g = full_engine.route("gemini/gemini-3.5-flash")
    assert g["chat_model"] == "gemini-3.5-flash" and g["gemini_key"] == "AIza-window-key"
    q = full_engine.route("groq/llama-3.3-70b-versatile")
    assert q["chat_model"] == "wgroq/llama-3.3-70b-versatile" and q["wgroq_key"] == "gsk_x"
    assert llm.split_model(q["chat_model"]) == ("wgroq", "llama-3.3-70b-versatile")
    assert full_engine.route("unknownprov/x") is None
    monkeypatch.setenv("SKYNET_ENGINE", "classic")
    assert full_engine.route("local/qwen4-35b") is None


# ---- a run through the engine ----------------------------------------------------

async def test_run_streams_text_and_steps(engine):
    engine.agent.model_factory = lambda cfg: FakeModel([("calculate", {"expression": "2+2"}), "Буде 4."])
    run = Run(id="r1", model="local/qwen4-35b")
    engine.follow_chat([MessageIn(role="user", content="скільки 2+2")])
    await engine.execute(run, "скільки 2+2", {"chat_model": "local/qwen4-35b", "task_model": "local/qwen4-35b"})
    ev = events(run)
    kinds = [k for k, _ in ev]
    assert "tool.started" in kinds and "tool.finished" in kinds
    started = next(d for k, d in ev if k == "tool.started")
    assert started["label"] == "Рахую"
    assert "".join(d["text"] for k, d in ev if k == "message.delta") == "Буде 4."
    assert ev[-1] == ("run.status", {"status": "completed"}) and run.status == "completed"


async def test_approval_card_and_session(engine):
    engine.agent.model_factory = lambda cfg: FakeModel([("engine_session_test", {"x": "a"}),
                                                        ("engine_session_test", {"x": "b"}), "Готово."])
    run = Run(id="r2", model="local/qwen4-35b")
    engine.follow_chat([MessageIn(role="user", content="зроби двічі")])
    task = asyncio.create_task(engine.execute(run, "зроби двічі", {"chat_model": "local/qwen4-35b", "autonomy": "ask"}))
    for _ in range(100):
        await asyncio.sleep(0.01)
        if any(k == "approval.requested" for k, _ in events(run)):
            break
    card = next(d for k, d in events(run) if k == "approval.requested")
    assert card["always_confirm"] is False and card["args"] == {"x": "a"}
    run.approvals[card["id"]].set_result(True)
    run.on_answer(card["id"], True, True)  # «Дозволяти до кінця сесії»
    await asyncio.wait_for(task, 5)
    assert sum(1 for k, _ in events(run) if k == "approval.requested") == 1  # the second one did not ask
    assert run.status == "completed"


async def test_model_error_fails_the_run(engine):
    class Broken:
        async def stream(self, *a):
            raise llm.ModelError("ключ не підходить")
            yield  # pragma: no cover

    engine.agent.model_factory = lambda cfg: Broken()
    run = Run(id="r3", model="gemini/x")
    await engine.execute(run, "привіт", {"chat_model": "x"})
    assert run.status == "failed"
    assert any(k == "error" and "ключ" in d["message"] for k, d in events(run))


def test_follow_chat_resets_for_another_chat(engine):
    engine.follow_chat([MessageIn(role="user", content="перший чат")])
    engine.agent.history = [{"role": "user", "text": "перший чат"}, {"role": "assistant", "text": "ок", "calls": []}]
    engine.follow_chat([MessageIn(role="user", content="перший чат"), MessageIn(role="assistant", content="ок"),
                        MessageIn(role="user", content="далі")])
    assert len(engine.agent.history) == 2  # same chat: the agent keeps its own history (with tool steps)
    engine.follow_chat([MessageIn(role="user", content="інша тема"), MessageIn(role="assistant", content="так"),
                        MessageIn(role="user", content="продовжуй")])
    assert engine.agent.history == [{"role": "user", "text": "інша тема"},
                                    {"role": "assistant", "text": "так", "calls": [], "provider": "window"}]


async def test_persona_goes_into_the_prompt(engine):
    fake = FakeModel(["Привіт!"])
    engine.agent.model_factory = lambda cfg: fake
    run = Run(id="r4", model="local/qwen4-35b")
    await engine.execute(run, "привіт", {"chat_model": "local/qwen4-35b", "persona": "Звертайся на «ти», жартуй"})
    assert "жартуй" in fake.calls[0]["system"]


# ---- the local Qwen, also through the token tunnel ---------------------------------

def test_is_remote():
    assert not llm.is_remote("http://127.0.0.1:8080/v1")
    assert not llm.is_remote("http://localhost:8080/v1")
    assert llm.is_remote("https://abc.trycloudflare.com/v1")


async def test_remote_qwen_is_never_started_and_sends_token(monkeypatch):
    seen = {}

    def handler(request: httpx.Request) -> httpx.Response:
        seen["auth"] = request.headers.get("authorization")
        body = ('data: {"skynet": {"state": "queue", "ahead": 1}}\n\n'
                'data: {"skynet": {"state": "started"}}\n\n'
                'data: {"choices": [{"delta": {"content": "Привіт"}}]}\n\n'
                "data: [DONE]\n\n")
        return httpx.Response(200, text=body, headers={"content-type": "text/event-stream"})

    real = httpx.AsyncClient
    monkeypatch.setattr(httpx, "AsyncClient", lambda **kw: real(transport=httpx.MockTransport(handler), **kw))

    async def no_start(*a, **k):
        raise AssertionError("a tunnel must not start anything on this PC")

    monkeypatch.setattr(llm, "start_local", no_start)
    m = llm.OpenAICompat("local", "tok123", "https://abc.trycloudflare.com/v1", 30, start="x.bat")
    evs = [e async for e in m.stream("qwen4-35b", None, "sys", [{"role": "user", "text": "hi"}], [])]
    assert seen["auth"] == "Bearer tok123"
    assert evs[0] == {"type": "retry", "reason": "Qwen зайнятий, у черзі: перед тобою 1"}
    assert evs[-1]["turn"].text == "Привіт"


async def test_gateway_error_event_is_an_error(monkeypatch):
    def handler(request):
        return httpx.Response(200, text='data: {"error": {"message": "модель не запустилась на ноуті"}}\n\n',
                              headers={"content-type": "text/event-stream"})

    real = httpx.AsyncClient
    monkeypatch.setattr(httpx, "AsyncClient", lambda **kw: real(transport=httpx.MockTransport(handler), **kw))
    m = llm.OpenAICompat("local", "t", "https://abc.trycloudflare.com/v1", 30)
    with pytest.raises(llm.ModelError, match="не запустилась"):
        async for _ in m.stream("qwen4-35b", None, "sys", [{"role": "user", "text": "hi"}], []):
            pass


async def test_qwen_check_reports_wrong_token(monkeypatch):
    real = httpx.AsyncClient
    monkeypatch.setattr(httpx, "AsyncClient",
                        lambda **kw: real(transport=httpx.MockTransport(lambda r: httpx.Response(401, json={})), **kw))
    ok, text = await full_engine.qwen_check("https://abc.trycloudflare.com/v1", "bad")
    assert not ok and text == "Неправильний API-ключ"


async def test_qwen_check_shows_the_providers_reason(monkeypatch):
    real = httpx.AsyncClient
    body = {"error": {"message": "цей API-ключ відкликано", "type": "invalid_api_key"}}
    monkeypatch.setattr(httpx, "AsyncClient",
                        lambda **kw: real(transport=httpx.MockTransport(lambda r: httpx.Response(401, json=body)), **kw))
    ok, text = await full_engine.qwen_check("https://laptop.example.ts.net/v1", "sk-skynet-old")
    assert not ok and text == "Цей API-ключ відкликано"


def test_qwen_token_is_saved_only_in_app_data(monkeypatch, tmp_path):
    monkeypatch.setitem(config.DEFAULTS, "local_key_file", "")  # this PC may have a real llama key file
    monkeypatch.setenv("SKYNET_HOME", str(tmp_path))
    full_engine.qwen_save("https://abc.trycloudflare.com/v1/", "secret-token-123")
    assert config.load()["local_base"] == "https://abc.trycloudflare.com/v1"
    assert config.public(config.load())["local_key"] == "…-123"
    full_engine.qwen_forget_remote()
    assert config.load()["local_base"] == config.DEFAULTS["local_base"] and config.load()["local_key"] == ""


async def test_remote_qwen_skips_laptop_care():
    from skynet import health

    async def emit(ev):
        raise AssertionError("no notes for a remote Qwen")

    assert await health.before_local({"local_base": "https://abc.trycloudflare.com/v1"}, emit) is None


# ---- secrets and permissions found in the tool review ---------------------------------

def test_secret_files_are_not_read(tmp_path, monkeypatch):
    monkeypatch.setenv("SKYNET_HOME", str(tmp_path / "home"))
    for name in (".env", "gateway-token.txt", "llama-key.txt", "id_rsa"):
        p = tmp_path / name
        p.write_text("x=1", "utf-8")
        with pytest.raises(base.ToolError, match="не читаю"):
            files.read_file(str(p))
    cfgf = config.home() / "config.json"
    cfgf.write_text("{}", "utf-8")
    with pytest.raises(base.ToolError):
        files.read_file(str(cfgf))
    ok = tmp_path / "notes.txt"
    ok.write_text("привіт", "utf-8")
    assert "привіт" in files.read_file(str(ok))


def test_named_secrets_are_masked():
    out = base.redact('{"local_key": "abcdEFGH1234", "stop_hotkey": "ctrl+alt+s"}\nGROQ_API_KEY=gsk_live_abcdefgh')
    assert "abcdEFGH1234" not in out and "gsk_live_abcdefgh" not in out
    assert "ctrl+alt+s" in out


def test_closing_a_window_asks_once():
    t = base.REGISTRY["window"]
    assert base.level_for(t, {"action": "close", "name": "Блокнот"}) == base.SESSION
    assert base.level_for(t, {"action": "minimize_all"}) == base.FREE


def test_save_protocol_asks_and_checks_arguments(monkeypatch, tmp_path):
    monkeypatch.setenv("SKYNET_HOME", str(tmp_path))
    t = base.REGISTRY["save_protocol"]
    assert t.level == base.SESSION
    with pytest.raises(base.ToolError, match="set_volume"):
        protocols.save_protocol("x", [{"tool": "set_volume", "args": {}}])
    assert "збережено" in protocols.save_protocol("Тихо", [{"tool": "set_volume", "args": {"percent": "20"}}], ["тихо"])
    saved = next(p for p in protocols.load() if p["name"] == "Тихо")
    assert saved["steps"][0]["args"] == {"percent": 20}


# ---- showing things on the screen ------------------------------------------------------

def _item(name, kind="кнопка", l=10, t=10, r=110, b=40):
    return {"name": name, "kind": kind, "x": (l + r) // 2, "y": (t + b) // 2, "value": "", "l": l, "r": r, "t": t, "b": b}


def test_element_matching_is_forgiving():
    from skynet.tools import screen

    items = [_item("Зберегти як…"), _item("Форматування"), _item("Формат файлу", "текст"), _item("Save"), _item("Закрити")]
    assert screen.match_elements(items, "форматування")[0] == 1
    assert screen.match_elements(items, "кнопка форматування")[0] == 1       # shared stem, extra words
    assert screen.match_elements(items, "зберегти")[0] == 0
    assert screen.match_elements(items, "save")[0] == 3
    assert screen.match_elements(items, "щось неіснуюче") == []
    assert screen.match_elements(items, "формат")[0] == 1                      # a button before a caption


def test_click_by_name_looks_again_when_the_list_is_stale(monkeypatch):
    from skynet.tools import screen

    screen._state["elements"] = [_item("Старе")]
    seen = []

    def fake_ui(window=""):
        screen._state["elements"] = [_item("Нове"), _item("Зберегти", l=200, r=300)]
        seen.append(1)
        return ""

    monkeypatch.setattr(screen, "_ui_elements", fake_ui)
    i, items = screen.element_by_name("зберегти")
    assert items[i]["name"] == "Зберегти" and seen == [1]
    with pytest.raises(base.ToolError, match="немає елемента"):
        screen.element_by_name("нема такого")


def test_risky_name_asks_even_before_the_first_look(monkeypatch):
    from skynet.tools import screen

    screen._state["elements"] = []
    t = base.REGISTRY["click_element"]
    assert base.level_for(t, {"name": "Оплатити"}) == base.ALWAYS
    assert base.level_for(t, {"name": "Зберегти"}) == base.SESSION


def test_signals_reach_the_overlay_hook(monkeypatch):
    got = []
    monkeypatch.setattr(base, "SIGNAL", got.append)
    base.signal({"type": "highlight", "l": 1, "t": 2, "r": 3, "b": 4})
    assert got == [{"type": "highlight", "l": 1, "t": 2, "r": 3, "b": 4}]
    monkeypatch.setattr(base, "SIGNAL", lambda e: 1 / 0)
    base.signal({"type": "x"})  # a broken overlay never breaks a tool


def test_show_on_screen_is_a_free_core_tool():
    from skynet import agent as a

    t = base.REGISTRY["show_on_screen"]
    assert t.level == base.FREE and a.group_of("show_on_screen") == "core"


def test_show_on_screen_targets_any_box_and_steps(monkeypatch):
    from skynet.tools import screen

    monkeypatch.setitem(screen._state, "size", (1000, 500))
    monkeypatch.setitem(screen._state, "scale", 2.0)
    monkeypatch.setitem(screen._state, "left", 100)
    monkeypatch.setitem(screen._state, "top", 50)
    monkeypatch.setitem(screen._state, "coord", "px")
    item, desc = screen._target({"box": [300, 200, 100, 120], "note": "тут"}, "")
    assert (item["l"], item["t"], item["r"], item["b"]) == (300, 290, 700, 450) and item["note"] == "тут" and desc == "область"
    import pytest
    with pytest.raises(screen.ToolError):
        screen._target({"box": [1, 2, 3]}, "")
    with pytest.raises(screen.ToolError):
        screen._target({}, "")
    monkeypatch.setitem(screen._state, "elements", [{"kind": "кнопка", "name": "OK", "l": 1, "t": 2, "r": 3, "b": 4, "x": 2, "y": 3}])
    item, _ = screen._target({"n": 1}, "")
    assert (item["l"], item["b"]) == (1, 4)


def test_preview_click_outlines_and_always_asks(monkeypatch):
    from skynet.tools import base, screen

    seen = []
    monkeypatch.setattr(base, "SIGNAL", seen.append)
    monkeypatch.setitem(screen._state, "elements", [{"kind": "кнопка", "name": "Зберегти файл", "l": 5, "t": 6, "r": 50, "b": 30, "x": 9, "y": 9}])
    assert screen._danger_element({"name": "Зберегти файл", "preview": True}) == base.ALWAYS
    assert seen and seen[0]["items"][0]["note"] == "натисну тут?" and seen[0]["items"][0]["l"] == 5
    assert screen._danger_element({"name": "Зберегти файл"}) is None  # without preview a harmless click stays free


def test_places_are_remembered_and_lessons_use_show_steps(monkeypatch, tmp_path):
    monkeypatch.setenv("SKYNET_HOME", str(tmp_path))
    from skynet import protocols
    from skynet.tools import screen

    screen._places.clear()
    screen.remember_place({"name": "Формат", "kind": "кнопка", "l": 1, "t": 2, "r": 3, "b": 4}, "показав")
    assert screen._places[-1]["name"] == "Формат" and screen._places[-1]["what"] == "показав"
    # a mini-lesson is a protocol made of show_on_screen steps: it can be replayed by phrase
    out = protocols.save_protocol("Урок формат", [{"tool": "show_on_screen", "args": {"box": [1, 2, 3, 4], "note": "тут"}}], ["покажи формат"])
    assert "збережено" in out


async def test_a_plain_command_does_not_wait_for_a_long_task(engine, monkeypatch):
    from skynet.tools import base

    async def fake(t, args, ctx):
        return f"зроблено {t.name}"

    monkeypatch.setattr(base, "run", fake)
    async with engine.agent.busy:  # the long task
        run = Run(id="r9", model="local/qwen4-35b", title="t")
        await asyncio.wait_for(engine.beside(run, [("window", {"action": "minimize_all"})]), 2)
    assert run.status == "completed" and any(k == "message.completed" and d["text"] == "Зроблено window" for k, d in events(run))
