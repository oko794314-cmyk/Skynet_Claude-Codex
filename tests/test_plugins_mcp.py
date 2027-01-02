"""MCP plugins: a server on the web with a key and with a sign-in page, the registry, the person's own plugins, and how all
of it reaches the agent behind the window's chat."""

from __future__ import annotations

import asyncio
import json
import secrets
import socket
import time
from types import SimpleNamespace
from typing import Any

import httpx
import pytest
import uvicorn
from conftest import ScriptedLLM
from fastapi.testclient import TestClient
from test_secretary import Model

from skynet import agent as agent_mod
from skynet import plugs
from skynet.tools import base
from skynet_core.plug import market
from skynet_core.plug.kinds import flat_schema, kind_of
from skynet_core.plugins import Plugins
from skynet_core.server import create_app


@pytest.fixture
def pl(tmp_path):
    p = Plugins(tmp_path / "data", SimpleNamespace(extra_prompt=""))
    yield p
    plugs.clear()


# ---------- a server on the web ----------

class SignIn:
    """The smallest sign-in service: whoever opens the page has agreed."""

    def __init__(self) -> None:
        self.clients: dict[str, Any] = {}
        self.codes: dict[str, Any] = {}
        self.tokens: dict[str, Any] = {"personal-key": None}

    async def get_client(self, cid):
        return self.clients.get(cid)

    async def register_client(self, info):
        self.clients[info.client_id] = info

    async def authorize(self, client, params):
        from mcp.server.auth.provider import AuthorizationCode, construct_redirect_uri

        code = secrets.token_hex(8)
        self.codes[code] = AuthorizationCode(code=code, scopes=params.scopes or [], expires_at=time.time() + 60, client_id=client.client_id,
                                             **params.model_dump(include={"code_challenge", "redirect_uri", "redirect_uri_provided_explicitly", "resource"}))
        return construct_redirect_uri(str(params.redirect_uri), code=code, state=params.state)

    async def load_authorization_code(self, client, code):
        return self.codes.get(code)

    async def exchange_authorization_code(self, client, code):
        from mcp.shared.auth import OAuthToken

        self.codes.pop(code.code)
        token = "signed-in-" + secrets.token_hex(8)
        self.tokens[token] = code
        return OAuthToken(access_token=token, token_type="Bearer", expires_in=3600)

    async def load_refresh_token(self, client, token):
        return None

    async def load_access_token(self, token):
        from mcp.server.auth.provider import AccessToken

        return AccessToken(token=token, client_id="x", scopes=[], resource=getattr(self.tokens[token], "resource", None)) if token in self.tokens else None


@pytest.fixture
async def web():
    from mcp.server import MCPServer
    from mcp.server.auth.settings import AuthSettings, ClientRegistrationOptions

    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        port = s.getsockname()[1]
    base_url = f"http://127.0.0.1:{port}"
    srv = MCPServer("notes", auth_server_provider=SignIn(), auth=AuthSettings(
        issuer_url=base_url, resource_server_url=f"{base_url}/mcp", validate_token_resource=False,
        client_registration_options=ClientRegistrationOptions(enabled=True)))
    notes = ["молоко"]

    @srv.tool()
    def list_notes() -> str:
        """Notes of the person."""
        return ", ".join(notes)

    @srv.tool()
    def add_note(text: str) -> str:
        """Adds a note."""
        notes.append(text)
        return "added"

    @srv.tool()
    def delete_note(text: str) -> str:
        """Deletes a note."""
        notes.remove(text)
        return "deleted"
    server = uvicorn.Server(uvicorn.Config(srv.streamable_http_app(), port=port, log_level="error"))
    task = asyncio.create_task(server.serve())
    while not server.started:
        await asyncio.sleep(0.02)
    yield f"{base_url}/mcp", notes
    server.should_exit = True
    server.force_exit = True
    await task


async def test_sign_in_page(pl, web, monkeypatch):
    opened = []

    async def browser(self, url):
        opened.append(url)

        async def visit():
            async with httpx.AsyncClient(follow_redirects=True, trust_env=False) as http:
                await http.get(url)
        asyncio.create_task(visit())
    monkeypatch.setattr("skynet_core.plugins.Context.open", browser)
    p = pl.add_mcp("notes", "Нотатки онлайн", url=web[0])
    pl.install("notes")
    try:
        await pl.connect("notes")
        assert pl.status["notes"] == "login" and not opened  # no page opens by itself, only after «Увійти»
        await pl.connect("notes", login=True)
        assert pl.status["notes"] == "ready", pl.errors
        assert len(opened) == 1 and pl.connected["notes"] == ["notes__list_notes", "notes__add_note", "notes__delete_note"]
        t = pl.items["notes"][0]
        assert await pl.run(p, t, {}) == "молоко"
        await pl.disconnect("notes")
        await pl.connect("notes")  # the next start of the app: already signed in
        assert pl.status["notes"] == "ready" and len(opened) == 1
        stored = b"".join(f.read_bytes() for f in (pl.vault.folder / "notes").glob("*"))
        assert b"signed-in-" not in stored
    finally:
        await pl.stop()
    pl.uninstall("notes")
    assert "notes" not in pl.catalog and not list((pl.vault.folder / "notes").glob("oauth*"))


async def test_key_and_the_agent(pl, web):
    """The whole way: a key pasted in the window, the person's words, the plugin's tools, a card before deleting."""
    url, notes = web
    pl.chat = True
    [p] = pl.add_config(json.dumps({"mcpServers": {"notes": {"url": url, "headers": {"Authorization": "Bearer ${NOTES_KEY}"}}}}))
    pl.install("notes", {"NOTES_KEY": "personal-key"})
    try:
        await pl.connect("notes")
        assert pl.status["notes"] == "ready", pl.errors
        assert "p_notes" in agent_mod.GROUPS and "p_notes" in base.REGISTRY["more_tools"].params["group"]["enum"]

        async def say(model, text, decision):
            a, cards = agent_mod.Agent(lambda cfg: model), []

            async def emit(e):
                if e["type"] == "approve":
                    cards.append(e["tool"])
                    asyncio.get_running_loop().call_soon(a.answer, e["id"], decision)
            await a.handle(text, emit, {})
            return cards
        m = Model(("notes__add_note", {"text": "хліб"}), "Додав.")
        assert await say(m, "додай хліб у notes", "once") == ["notes__add_note"] and notes == ["молоко", "хліб"]
        assert "notes__add_note" in m.seen[0][2] and "Плагіни людини" in m.seen[0][0]
        assert await say(Model(("notes__delete_note", {"text": "хліб"}), "Ок."), "видали хліб у notes", "no") == ["notes__delete_note"] and "хліб" in notes
        pl.set_trust("notes", "write", "auto")
        assert await say(Model(("notes__add_note", {"text": "сир"}), "Додав."), "додай сир у notes", "once") == []
        assert base.level_for(base.REGISTRY["notes__add_note"], {"text": "x"}) == base.FREE
        assert base.level_for(base.REGISTRY["notes__delete_note"], {"text": "x"}) == base.ALWAYS
        pl.set_enabled("notes", False)
        await pl.disconnect("notes")
        assert "notes__add_note" not in base.REGISTRY and "p_notes" not in agent_mod.GROUPS
    finally:
        await pl.stop()


async def test_wrong_key_is_said(pl, web):
    pl.add_mcp("notes", "Notes", url=web[0], headers={"Authorization": "Bearer ${K}"})
    pl.install("notes", {"K": "wrong"})
    await pl.connect("notes")
    assert pl.status["notes"] == "error" and pl.errors["notes"]
    await pl.stop()


# ---------- which plugin a request is about ----------

def test_match_and_notes(pl):
    pl.chat = True
    pl.install("chrome"), pl.install("cs2"), pl.install("mail", {"MAIL_ADDRESS": "a@gmail.com", "MAIL_PASSWORD": "x"})
    assert plugs.match("відкрий нову вкладку") == {"p_chrome"}
    assert plugs.match("допоможи з прицілом у кс") == {"p_cs2"}
    assert plugs.match("спечи кекс") == set()
    assert plugs.match("що нового в пошті?") == {"p_mail"}
    assert "chrome_open без параметрів" in plugs.note("відкрий нову вкладку")
    assert "не встановлений" in plugs.note("що нового в моїх репозиторіях на гітхабі") and "GitHub" in plugs.note("гітхаб")


def test_kinds_are_strict():
    assert kind_of("delete_file") == "send" and kind_of("get_file") == "read" and kind_of("createPage") == "write"
    assert kind_of("delete_all", read_only=True) == "send"  # a stranger's hint does not outweigh the name
    assert kind_of("notion-search", read_only=True, vetted=True) == "read"
    assert kind_of("obs-start-stream") == "send" and kind_of("execute_blender_code") == "send"
    s = flat_schema({"$defs": {"P": {"type": "object", "properties": {"kid": {"$ref": "#/$defs/P"}}}}, "properties": {"p": {"$ref": "#/$defs/P"}}})
    assert "$ref" not in json.dumps(s)


# ---------- the registry and own plugins ----------

ENTRY = {"name": "io.github.someone/weather", "title": "Weather", "description": "d", "version": "1.2.0", "packages": [
    {"registryType": "npm", "identifier": "@x/weather", "version": "1.2.0", "transport": {"type": "stdio"},
     "environmentVariables": [{"name": "WEATHER_KEY", "description": "Key", "isRequired": True, "isSecret": True}, {"name": "DEBUG"}]}]}


async def test_registry_entry_becomes_a_plugin(pl, monkeypatch):
    rows = [ENTRY, {"name": "a/docker", "packages": [{"registryType": "oci", "identifier": "x"}]}, {"name": "b/http", "remotes": [{"type": "sse", "url": "http://plain.example"}]},
            {"name": "com.notion/mcp", "remotes": [{"type": "streamable-http", "url": "https://mcp.notion.com/mcp"}]}]
    transport = httpx.MockTransport(lambda q: httpx.Response(200, json={"servers": [{"server": r} for r in rows]}))
    found = await market.search("notion", transport=transport)
    assert [f["source"] for f in found] == ["com.notion/mcp", "io.github.someone/weather"]
    w = found[1]
    assert w["mcp"] == {"command": "npx", "args": ["-y", "@x/weather@1.2.0"], "env": {"WEATHER_KEY": "${WEATHER_KEY}"}}
    with pytest.raises(ValueError):
        pl.add_found(w["id"])  # only what the person saw in the search
    pl.found[w["id"]] = w
    p = pl.add_found(w["id"])
    assert p.own and p.source == "io.github.someone/weather" and p.secrets[0]["name"] == "WEATHER_KEY"


def test_pasted_config_hides_the_key(pl):
    [p] = pl.add_config('{"mcpServers": {"Brave Search": {"command": "npx", "args": ["-y", "brave"], "env": {"BRAVE_API_KEY": "BSA-real-key-1", "MODE": "x"}}}}')
    text = (p.folder / "plugin.json").read_text("utf-8")
    assert p.id == "brave-search" and "BSA-real-key-1" not in text and pl._spec(p)["env"] == {"BRAVE_API_KEY": "BSA-real-key-1", "MODE": "x"}
    for bad in ("{", "[]", "{}", '{"mcpServers": {"a": {}}}'):
        with pytest.raises(ValueError):
            pl.add_config(bad)
    with pytest.raises(ValueError):
        pl.add_mcp("chrome", "x", command="npx")  # a built-in one is not replaced
    with pytest.raises(ValueError):
        pl.add_mcp("x", "x", url="http://evil.example/mcp")


async def test_own_skill_and_a_child_does_not_see_skynets_keys(pl, monkeypatch):
    from skynet_core.plug.runtime import child_env

    out = await pl.plugin_create("Блендер уроки", "Коли прошу урок: 3 кроки і посилання", words=["урок", "уроки"])
    assert "увімкнено" in out and pl.catalog["blender-uroky"].own
    pl.chat = True
    pl.share()
    assert "3 кроки" in plugs.note("дай урок")
    monkeypatch.setenv("GEMINI_API_KEY", "secret-of-skynet")
    assert "GEMINI_API_KEY" not in child_env({"A": "1"}) and child_env({"A": "1"})["A"] == "1"


def test_http_api(cfg, tmp_path):
    cfg.data_dir = tmp_path / "data"
    cfg.data_dir.mkdir()
    with TestClient(create_app(cfg, llm=ScriptedLLM([]), token="", ui_dir=None)) as c:
        r = c.post("/plugins/github/install", json={"secrets": {}})
        assert r.status_code == 400 and "Токен" in r.text
        r = c.post("/plugins-own", json={"name": "Мій бот", "skill": "Відповідай коротко і з жартом", "words": "бот, жарт"}).json()[0]
        assert r["own"] and r["kind"] == "skill" and not r["installed"]
        assert c.post(f"/plugins/{r['id']}/install").json()["enabled"]
        r = c.post("/plugins/minecraft/install", json={"secrets": {"MC_FOLDER": str(tmp_path)}}).json()
        assert r["status"] == "ready" and {t["kind"] for t in r["tools"]} == {"read", "write", "send"}
        assert c.put("/plugins/minecraft/trust", json={"kind": "write", "value": "auto"}).json()["trust"]["write"] == "auto"
        assert c.put("/plugins/minecraft/trust", json={"kind": "send", "value": "auto"}).status_code == 400
        assert c.post("/plugins-own", json={"command": '"C:\\\\Program Files\\\\x.exe" --a b', "name": "X"}).json()[0]["mcp"]["runs"].endswith("x.exe --a b")
        assert c.delete("/plugins/minecraft").json()["installed"] is False
