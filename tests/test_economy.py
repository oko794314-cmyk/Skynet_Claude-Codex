"""Economy: wallet, transfers, promo codes, market, Skynet Defense, operator endpoints."""

from __future__ import annotations

import pytest
from conftest import ScriptedLLM
from fastapi.testclient import TestClient

from skynet_core.server import create_app


@pytest.fixture
def c(cfg, tmp_path, monkeypatch):
    monkeypatch.setenv("SKYNET_ADMIN_KEY", "adm")
    cfg.data_dir = tmp_path / "data"
    cfg.data_dir.mkdir()
    with TestClient(create_app(cfg, llm=ScriptedLLM([]), token="tok", ui_dir=None)) as cl:
        cl.headers["Authorization"] = "Bearer tok"
        yield cl


def admin(c, method, path, **kw):
    return c.request(method, path, headers={"X-Admin-Key": "adm", "Authorization": ""}, **kw)


def test_wallet_earn_charge_and_cap(c):
    assert c.get("/wallet").json()["balance"] == 0
    assert c.post("/wallet/charge", json={"amount": 5}).status_code == 402
    assert c.post("/wallet/earn", json={"kind": "daily", "ref": "d1"}).json()["earned"] == 10
    assert c.post("/wallet/earn", json={"kind": "daily", "ref": "d1"}).json()["earned"] == 0
    assert c.post("/wallet/charge", json={"amount": 4, "label": "x"}).json()["balance"] == 6
    assert c.get("/wallet/ledger").json()[0]["amount"] == -4


def test_promo_once_and_operator_only(c):
    assert c.post("/promo/redeem", json={"code": "NOPE"}).status_code == 404
    assert admin(c, "POST", "/admin/promo", json={"code": "hi", "kind": "tokens", "value": 50}).status_code == 200
    assert admin(c, "POST", "/admin/promo", json={"code": "pro7", "kind": "pro_days", "value": 7}).status_code == 200
    assert c.post("/promo/redeem", json={"code": "hi"}).json()["balance"] == 50
    assert c.post("/promo/redeem", json={"code": "hi"}).status_code == 409
    assert c.post("/promo/redeem", json={"code": "pro7"}).json()["plan"] == "pro"
    assert c.post("/admin/promo", json={}).status_code == 403  # core token alone is not the operator
    assert c.get("/admin/ledger").status_code == 403


def test_transfer_flags_and_annul(c):
    acc = admin(c, "POST", "/admin/accounts", json={"username": "Друг"}).json()
    admin(c, "POST", "/admin/grant", json={"account": "local", "tokens": 1000})
    assert c.post("/wallet/transfer", json={"card": "1234", "amount": 5}).status_code == 404
    mine = c.get("/wallet").json()["card"]
    assert c.post("/wallet/transfer", json={"card": mine, "amount": 5}).status_code == 400
    r = c.post("/wallet/transfer", json={"card": acc["card"], "amount": 600}).json()
    assert "half_balance" in r["flags"] or "new_account" in r["flags"]
    flagged = admin(c, "GET", "/admin/ledger?suspicious=true").json()
    assert flagged and all(x["flags"] for x in flagged)
    # the new account uses its own key, only on economy paths
    h = {"Authorization": "Bearer " + acc["api_key"]}
    assert c.get("/wallet", headers=h).json()["balance"] == 600
    assert c.get("/tasks", headers=h).status_code == 401
    admin(c, "POST", "/admin/annul", json={"account": acc["id"]})
    assert c.get("/wallet", headers=h).status_code == 403
    assert c.post("/wallet/transfer", json={"card": acc["card"], "amount": 5}).status_code == 403


def test_market_and_inventory(c):
    admin(c, "POST", "/admin/grant", json={"account": "local", "tokens": 400})
    assert c.post("/market/buy", json={"kind": "egg"}).json()["balance"] == 280
    assert c.post("/market/buy", json={"kind": "seed"}).json()["balance"] == 220
    inv = c.get("/inventory").json()
    assert {i["kind"] for i in inv} == {"egg", "seed"}
    assert c.post("/market/tracks", json={"url": "nonsense"}).status_code == 400
    t = c.post("/market/tracks", json={"url": "https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC?si=x", "price": 20}).json()
    assert t["spotify_id"] == "4uLU6hMCjMI75M1A2tKUQC"
    assert c.post("/market/buy", json={"kind": "track", "item": str(t["id"])}).json()["balance"] == 200
    assert c.post("/market/buy", json={"kind": "track", "item": str(t["id"])}).status_code == 409
    assert c.get("/market").json()["tracks"][0]["owned"] is True


def test_defense_flow(c):
    s = c.post("/defense/start", json={}).json()
    assert s["qr"].startswith("<svg") and len(s["code"]) == 6
    assert c.get(f"/defense/status/{s['id']}").json()["status"] == "pending"
    assert c.post("/defense/approve", json={"id": s["id"]}).status_code == 409  # not scanned yet
    assert c.post("/defense/scan", json={"payload": "junk"}).status_code == 400
    assert c.post("/defense/scan", json={"payload": s["payload"]}).status_code == 200
    assert c.post("/defense/approve", json={"id": s["id"], "approve": True}).json()["status"] == "approved"
    assert c.get(f"/defense/status/{s['id']}").json()["status"] == "approved"
    assert c.put("/defense/config", json={"enabled": True}).json()["enabled"] is True
