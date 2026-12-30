"""Skynet Free on the computer: a ticket for the account, then the agent talks through deploy/free/worker.js with a made-up model."""

from __future__ import annotations

import shutil
import subprocess
import time
from pathlib import Path

import httpx
import pytest
from fastapi.testclient import TestClient
from test_desktop_api import sse
from test_pay import Chip

from skynet_core import free as mod
from skynet_core.accounts.hardware import Hardware
from skynet_core.server import create_app

HOME = "https://home.test"


class Fire:
    """An account that is signed in, without Google."""
    url = HOME

    def __init__(self, token: str = "good", acc: str = "account1") -> None:
        self.state, self.word = {"acc": acc}, token

    def now(self) -> float:
        return time.time()

    async def token(self, who: dict) -> str:
        return self.word

    async def _send(self, method: str, url: str, **kw) -> httpx.Response:
        async with httpx.AsyncClient(trust_env=False) as http:
            return await http.request(method, url, **kw)

    def quiet(self) -> None: ...


@pytest.fixture
def server():
    if not shutil.which("node"):
        pytest.skip("needs Node")
    desk = subprocess.Popen(["node", str(Path(__file__).parents[1] / "deploy/free/desk.mjs")], stdout=subprocess.PIPE, text=True)
    yield desk.stdout.readline().strip()
    desk.kill()


def window(cfg, monkeypatch, address: str, fire: Fire | None) -> TestClient:
    monkeypatch.setattr(mod, "home_config", lambda: {"url": HOME, "free": address})
    monkeypatch.setattr(mod, "HARDWARE", Hardware([("tpm", Chip)]))
    monkeypatch.delenv("SKYNET_ENGINE", raising=False)
    monkeypatch.setenv("NO_PROXY", "127.0.0.1")
    for key in ("GEMINI_API_KEY", "GROQ_API_KEY", "SKYNET_UI_LOCAL_PROVIDERS"):
        monkeypatch.delenv(key, raising=False)
    app = create_app(cfg, token="")

    async def firebase() -> Fire | None:
        return fire
    monkeypatch.setattr(app.state.accounts, "firebase", firebase)
    return TestClient(app)


def row(client: TestClient) -> dict | None:
    return next((p for p in client.get("/providers").json() if p["id"] == "skynet"), None)


def test_a_new_account_talks_without_any_key(cfg, monkeypatch, tmp_path, server) -> None:
    monkeypatch.setenv("SKYNET_HOME", str(tmp_path))
    with window(cfg, monkeypatch, server, Fire()) as client:
        assert row(client) == {"id": "skynet", "name": "Skynet Free", "connected": True, "key_required": False, "base_url": "", "free": True,
                               "builtin": True, "note": "для кожного акаунта, лишилось 100% на сьогодні"}
        assert [m["id"] for m in client.get("/models").json()] == ["skynet/free"]
        run = client.post("/runs", json={"model": "skynet/free", "messages": [{"role": "user", "content": "привіт"}]}).json()
        said = sse(client.get(f"/runs/{run['id']}/events").text)
    assert said[-1] == ("run.status", {"status": "completed"}), said
    assert "Чую: привіт" in "".join(d["text"] for k, d in said if k == "message.delta")


def test_without_an_account_it_says_so(cfg, monkeypatch, server) -> None:
    ask = {"model": "skynet/free", "messages": [{"role": "user", "content": "привіт"}]}
    for fire in (None, Fire(token="bad")):
        with window(cfg, monkeypatch, server, fire) as client:
            assert row(client)["connected"] is False and "акаунт" in row(client)["note"]
            r = client.post("/runs", json=ask)
            assert r.status_code == 400 and "акаунт" in r.json()["detail"]["message"]


def test_hidden_until_the_server_exists(cfg, monkeypatch) -> None:
    with window(cfg, monkeypatch, "", Fire()) as client:
        assert row(client) is None and client.get("/models").json() == []
        assert client.post("/runs", json={"model": "skynet/free", "messages": [{"role": "user", "content": "привіт"}]}).status_code == 400
