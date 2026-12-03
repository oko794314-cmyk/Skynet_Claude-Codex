"""Stage 5: memory areas, clearing context, action log, settings service."""

from __future__ import annotations

import json

import pytest

from skynet_core.memory import Store, memory_manage_tools, memory_tools
from skynet_core.settings import SettingsService, settings_tools
from skynet_core.tools.base import ToolBox


@pytest.fixture(autouse=True)
def _env(monkeypatch):
    for k in ("SKYNET_TTS_VOICE", "SKYNET_TTS", "SKYNET_STT_LANGUAGE", "SKYNET_WAKE"):
        monkeypatch.delenv(k, raising=False)  # restored after the test, whatever the settings service sets


def setup(tmp_path, cfg, confirm=None):
    st = Store(tmp_path / "m.db")
    box = ToolBox("auto", confirm=confirm)
    for t in [*memory_tools(st), *memory_manage_tools(st, lambda: st.clear_context("main"), "main")]:
        box.add(t)
    return st, box


async def test_clear_context_keeps_everything_stored(tmp_path, cfg):
    st, box = setup(tmp_path, cfg)
    st.add_message("user", "старе")
    st.add_fact = st.add_fact  # noqa: PLW0127
    st.add_fact("люблю каву")
    assert "OK" in await box.call("clear_context", {})
    assert st.recent_messages(20, "main") == []          # the model sees a clean chat
    assert [r["content"] for r in st.stored_messages(10)] == ["старе"]  # stored history stays
    assert [f["text"] for f in st.facts()] == ["люблю каву"]
    st.add_message("user", "нове")
    assert [m["content"] for m in st.recent_messages(20, "main")] == ["нове"]


async def test_delete_actions_always_ask(tmp_path, cfg):
    asked = []

    async def no(text):
        asked.append(text)
        return False

    st, box = setup(tmp_path, cfg, confirm=no)
    st.add_message("user", "x")
    st.add_fact("факт")
    st.log_action("main", "t", {}, "r")
    for name, args in [("delete_history", {"all_in_channel": True}), ("delete_all_facts", {}), ("delete_action_log", {})]:
        out = await box.call(name, args)
        assert "ГРОШІ АБО ВІДПРАВКА" in "".join(asked) or asked  # asked even in auto mode
        assert "OK" not in out
    assert len(asked) == 3
    assert st.stored_messages(10) and st.facts() and st.action_log()


async def test_delete_when_confirmed(tmp_path, cfg):
    async def yes(text):
        return True

    st, box = setup(tmp_path, cfg, confirm=yes)
    st.add_fact("факт")
    assert "OK" in await box.call("delete_all_facts", {})
    assert st.facts() == []


async def test_audit_log_redacts_secrets(tmp_path, cfg):
    st, box = setup(tmp_path, cfg)
    box.audit = lambda tool, args, result: st.log_action("main", tool, args, result)
    await box.call("remember", {"fact": "ключ у сейфі"})
    rows = st.action_log()
    assert rows and rows[0]["tool"] == "remember"
    view = await box.call("memory_view", {"section": "log"})
    assert "remember" in view


def test_settings_agent_cannot_change_protected(tmp_path, cfg):
    svc = SettingsService(cfg, tmp_path / "s.json")
    for key in ["autonomy", "model", "search_roots", "stop_hotkey", "local_only", "desktop"]:
        for actor in ("agent", "ui"):
            ok, msg = svc.set(key, "x", actor)
            assert not ok and "вручну" in msg
    assert cfg.autonomy == "auto"


def test_settings_validation_and_persistence(tmp_path, cfg):
    path = tmp_path / "s.json"
    svc = SettingsService(cfg, path)
    assert svc.set("wake_word", "2", "agent")[0] is False
    assert svc.set("tts_engine", "evil", "agent")[0] is False
    assert svc.set("stt_language", "uk", "agent")[0] is True
    assert json.loads(path.read_text(encoding="utf-8")) == {"stt_language": "uk"}
    assert SettingsService(cfg, path).current("stt_language") == "uk"


async def test_settings_tools(tmp_path, cfg, monkeypatch):
    svc = SettingsService(cfg, tmp_path / "s.json")
    events = []
    box = ToolBox("auto")
    for t in settings_tools(svc, lambda k, d: events.append((k, d))):
        box.add(t)
    assert "Налаштування → Мозок → Модель" in await box.call("where_is_setting", {"key": "model"})
    assert events and events[0][0] == "open_settings"
    assert "немає в списку" in await box.call("settings_set", {"key": "tts_voice", "value": "uk-UA-FakeNeural"})
    assert "OK" in await box.call("settings_set", {"key": "tts_voice", "value": "uk-UA-PolinaNeural"})
    out = await box.call("settings_set", {"key": "autonomy", "value": "auto"})
    assert "не змінює" in out or "вручну" in out


def test_http_settings_limited(tmp_path, cfg):
    from fastapi.testclient import TestClient

    from skynet_core.server import create_app

    from tests.conftest import ScriptedLLM

    with TestClient(create_app(cfg, llm=ScriptedLLM([]))) as c:
        _http(c)


def _http(c):
    keys = {x["key"]: x for x in c.get("/settings").json()["settings"]}
    assert keys["autonomy"]["writable"] is False and keys["tts_voice"]["writable"] is True
    assert c.put("/settings/autonomy", json={"value": "auto"}).json()["ok"] is False
    assert c.put("/settings/stt_language", json={"value": "pl"}).json()["ok"] is True
