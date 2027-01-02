"""Svat's 2026-12-08 wishes, stage 1: Perplexity search, protocols by phrase, plugins/MCP by command, honest list."""

from __future__ import annotations

import asyncio
import json
from types import SimpleNamespace

import httpx

from skynet_core.capabilities import answer_text, capabilities
from skynet_core.plugins import Plugins
from skynet_core.scenarios.protocols import build_protocol, match_protocol, protocol_tools
from skynet_core.scenarios.runner import JsonList
from skynet_core.scenarios.service import ScenarioService
from skynet_core.web import Web


def web(handler, env):
    return Web(lambda: httpx.AsyncClient(transport=httpx.MockTransport(handler)), env=env)


def test_search_goes_through_perplexity_when_key_is_set():
    seen = []

    def handler(req: httpx.Request) -> httpx.Response:
        seen.append(str(req.url))
        assert req.headers["authorization"] == "Bearer pplx-1"
        body = json.loads(req.content)
        assert body["query"] == "сеанси Гарфілд Київ"
        return httpx.Response(200, json={"results": [
            {"title": "Гарфілд у Multiplex", "url": "https://multiplex.ua/movie/garfield", "snippet": "10:00, 12:30"}]})

    out = asyncio.run(web(handler, {"PERPLEXITY_API_KEY": "pplx-1"}).web_search("сеанси Гарфілд Київ"))
    assert seen == ["https://api.perplexity.ai/search"]
    assert out.startswith("[Нижче вміст") and "[Пошук: Perplexity]" in out and "multiplex.ua" in out


def test_perplexity_out_of_credit_falls_back_to_duckduckgo():
    page = '<div class="result"><a class="result__a" href="https://example.com/a">Борщ</a></div>'

    def handler(req: httpx.Request) -> httpx.Response:
        if "perplexity" in req.url.host:
            return httpx.Response(401, json={"error": "no credit"})
        return httpx.Response(200, text=page)

    out = asyncio.run(web(handler, {"PERPLEXITY_API_KEY": "x"}).web_search("борщ"))
    assert "example.com/a" in out and "DuckDuckGo" in out


def test_ask_perplexity_answer_with_sources():
    def handler(req: httpx.Request) -> httpx.Response:
        assert req.url.path == "/chat/completions" and json.loads(req.content)["model"] == "sonar"
        return httpx.Response(200, json={"choices": [{"message": {"content": "Сеанси: 10:00, 12:30."}}],
                                         "citations": ["https://multiplex.ua/a"]})

    out = asyncio.run(web(handler, {"PERPLEXITY_API_KEY": "k"}).ask_perplexity("коли Гарфілд?"))
    assert "Сеанси: 10:00" in out and "[1] https://multiplex.ua/a" in out and out.startswith("[Нижче вміст")


def test_ask_perplexity_without_key_reads_the_site_in_skynet_chrome():
    w = web(lambda r: httpx.Response(500), {})

    async def in_chrome(q):
        return "Відповідь із сайту", ["https://src.ua"]

    w.browser_perplexity = in_chrome
    out = asyncio.run(w.ask_perplexity("питання"))
    assert "Відповідь із сайту" in out and "src.ua" in out
    w.browser_perplexity = None
    assert asyncio.run(w.ask_perplexity("питання")).startswith("ПОМИЛКА")


def service(tmp_path):
    return ScenarioService(JsonList(tmp_path / "s.json"), JsonList(tmp_path / "h.json"),
                           lambda: {"open_app", "open_url"})


def test_protocol_chain_and_phrase(tmp_path):
    svc = service(tmp_path)
    sc = svc.save(build_protocol("Робота", ["Telegram", "VS Code"], ["crm.example.com"]))
    types = [n["type"] for n in sc["nodes"]]
    assert types == ["start", "tool:open_app", "wait", "tool:open_app", "wait", "tool:open_url", "result"]
    assert sc["nodes"][5]["params"]["url"] == "https://crm.example.com"
    assert sc["triggers"]["phrases"] == ["протокол робота"]
    hit = svc.match_chat("Протокол робота")
    assert hit and hit[0]["name"] == "Робота"


def test_protocol_found_by_name_without_its_phrase(tmp_path):
    svc = service(tmp_path)
    raw = build_protocol("Протокол Гра", ["Steam"], phrases=["ігровий режим"])
    svc.save(raw)
    assert svc.match_chat("запусти протокол гра")[0]["name"] == "Протокол Гра"
    assert svc.match_chat("протокол гри")[0]["name"] == "Протокол Гра"  # close enough
    assert svc.match_chat("протокол космос") is None
    assert match_protocol(svc, "відкрий телеграм") is None


def test_protocol_tools(tmp_path):
    svc = service(tmp_path)
    tools = {t.name: t for t in protocol_tools(svc)}
    out = asyncio.run(tools["protocol_create"].fn(name="Ранок", apps=["Spotify"], sites=["mail.google.com"]))
    assert "створено" in out and "протокол ранок" in out
    assert "Ранок" in asyncio.run(tools["protocols_list"].fn())
    assert asyncio.run(tools["protocol_create"].fn(name="Порожній")).startswith("ПОМИЛКА")


def test_user_mcp_plugin_is_saved_and_listed(tmp_path):
    cfg = SimpleNamespace(extra_prompt="")
    p = Plugins(tmp_path, cfg)
    out = asyncio.run(p.mcp_add("my-files", "definitely-not-a-program-xyz", ["--root", "C:/"], name="Мої файли"))
    assert "ПОМИЛКА" in out and "definitely-not-a-program-xyz" in out  # missing program is reported, not hidden
    assert (tmp_path / "plugins" / "my-files" / "plugin.json").is_file()
    again = Plugins(tmp_path, cfg)  # survives a restart
    assert "my-files" in again.catalog and "Мої файли" in asyncio.run(again.plugins_list())
    names = {t.name: t for t in again.tools()}
    assert names["mcp_add"].risk == "sensitive" and "plugin_install" in names


def test_honest_list_has_not_yet_items():
    agent = SimpleNamespace(tools=SimpleNamespace(tools={"web_search": 1, "fetch_page": 1, "ask_perplexity": 1,
                                                         "protocols_list": 1, "plugins_list": 1}), zone=None)
    cfg = SimpleNamespace(model="gemini/gemini-3.5-flash", fallback_models=[], vision_model="", autonomy="ask", desktop=True)
    caps = capabilities(agent, cfg)
    ids = {c["id"] for c in caps["can"]}
    assert {"web", "perplexity", "protocols", "plugins", "choices"} <= ids
    text = answer_text(caps)
    assert "Ще не вмію" in text and "клієнтів" in text and "оплату" in text


def test_ready_protocols_are_seeded_once_and_work_by_voice(tmp_path):
    svc = ScenarioService(JsonList(tmp_path / "s.json"), JsonList(tmp_path / "h.json"),
                          lambda: {"open_app", "open_url", "close_program", "set_volume"})
    marker = tmp_path / ".seeded"
    from skynet_core.scenarios.protocols import seed_protocols

    assert seed_protocols(svc, marker) == 3
    study = svc.match_chat("Скайнет, режим навчання")[0]
    types = [n["type"] for n in study["nodes"]]
    assert types[:3] == ["start", "tool:close_program", "tool:set_volume"] and study["nodes"][1]["params"]["name"] == "Discord.exe"
    assert "лофі" in study["nodes"][-1]["params"]["text"]
    svc.delete(study["id"])
    assert seed_protocols(svc, marker) == 0  # a deleted template does not come back
    # «створи протокол робота» fills the template instead of failing on the taken name
    tools = {t.name: t for t in protocol_tools(svc)}
    out = asyncio.run(tools["protocol_create"].fn(name="Робота", apps=["Telegram"]))
    assert "створено" in out and len([s for s in svc.list() if s["name"] == "Робота"]) == 1
    assert [n["type"] for n in svc.match_chat("протокол робота")[0]["nodes"]][1] == "tool:open_app"


def test_show_request_picks_the_film_site_not_windows_or_disk():
    from skynet_core.local import select_tools

    all_tools = {"open_app", "find_app", "list_windows", "focus_window", "look_at_screen", "find_video", "my_sites",
                 "browser_open", "browser_look", "browser_type", "browser_click", "browser_video", "web_search",
                 "read_file", "list_dir", "play_video_at", "find_scene"}
    picked = select_tools("запусти серіал Друзі 2 сезон 5 серія і перемотай на 12:30", all_tools)
    assert picked[0] == "my_sites" and "browser_video" in picked
    assert not {"open_app", "list_windows", "look_at_screen", "find_video"} & set(picked)
    local = select_tools("відкрий фільм з папки Завантаження", all_tools)
    assert "find_video" in local


def test_scenario_hotkeys_are_cleaned_and_unique(tmp_path):
    import pytest
    from skynet_core.scenarios.types import AppError

    svc = service(tmp_path)
    raw = build_protocol("Гра", ["Steam"])
    raw["triggers"]["hotkeys"] = ["Ctrl + Alt + 1", "alt+ctrl+1"]
    sc = svc.save(raw)
    assert sc["triggers"]["hotkeys"] == ["ctrl+alt+1"]
    other = build_protocol("Ранок", ["Spotify"])
    other["triggers"]["hotkeys"] = ["ctrl+alt+1"]
    with pytest.raises(AppError, match="уже запускає"):
        svc.save(other)
    other["triggers"]["hotkeys"] = ["ctrl+щ"]
    with pytest.raises(AppError, match="Гаряча клавіша"):
        svc.save(other)
    calls = []
    svc.on_change = lambda: calls.append(1)
    svc.set_enabled(sc["id"], False)
    assert calls == [1]


def test_hotkey_node_sets_the_trigger_and_starts_hotkey_runs(tmp_path):
    from skynet_core.scenarios.engine import Env, ScenarioEngine
    from skynet_core.scenarios.types import ToolResult

    svc = service(tmp_path)
    raw = {"name": "Гучно", "nodes": [
        {"id": "s", "type": "start", "params": {}}, {"id": "a", "type": "tool:open_url", "params": {"url": "https://a.ua"}},
        {"id": "h", "type": "hotkey", "params": {"keys": "Ctrl+Alt+F5"}}, {"id": "b", "type": "tool:open_app", "params": {"query": "Steam"}}],
        "edges": [{"from": "s", "to": "a"}, {"from": "h", "to": "b"}], "triggers": {}}
    sc = svc.save(raw)
    assert sc["triggers"]["hotkeys"] == ["ctrl+alt+f5"]
    calls = []

    async def call_tool(name, args, nid):
        calls.append(name)
        return ToolResult(True, "ok")

    async def noop(*a, **k):
        return None

    env = Env(call_tool=call_tool, http=None, sleep=noop, load=svc.get, event=noop, cancelled=lambda: False)
    asyncio.run(ScenarioEngine(env).run(sc, {"trigger": "hotkey"}))
    asyncio.run(ScenarioEngine(env).run(sc, {"trigger": "chat"}))
    assert calls == ["open_app", "open_url"]
