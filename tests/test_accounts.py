"""Accounts, the three-device limit, Skynet Defense, and what a stolen base shows."""

from __future__ import annotations

import base64
import sqlite3
import sys
import time

import httpx
import jwt
import pytest
from fastapi.testclient import TestClient

from skynet_core.accounts import server as server_mod
from skynet_core.accounts import store as store_mod
from skynet_core.accounts.client import AccountClient
from skynet_core.accounts.store import AccountError, Accounts
from skynet_core.server import create_app
from tests.conftest import ScriptedLLM

MAIL, PASS = "svat@example.com", "гори ліс річка 7"
PIXEL = "data:image/png;base64,iVBORw0KGgo="


@pytest.fixture(autouse=True)
def quick(monkeypatch):
    monkeypatch.setitem(store_mod.hash_password.__globals__["SCRYPT"], "n", 2**10)
    for name in ("SKYNET_SMTP_HOST", "SKYNET_SMTP_USER", "SKYNET_GOOGLE_CLIENT_ID", "SKYNET_ACCOUNTS_KEY"):
        monkeypatch.delenv(name, raising=False)


@pytest.fixture
def clock(monkeypatch):
    class Clock:
        t = 1_800_000_000.0

    monkeypatch.setattr(Accounts, "now", staticmethod(lambda: Clock.t))
    return Clock


@pytest.fixture
def base(tmp_path, clock):
    return Accounts(tmp_path / "acc")


def start(base, email=MAIL):
    r = base.register(email, PASS, "Svat", {"name": "ПК", "kind": "pc"})
    return r, r["me"]["id"], r["me"]["devices"][0]["id"]


def let_in(base, account, pending):
    ask = [r for r in base.defense(account)["requests"] if r["id"] == pending["id"]][0]
    assert pending["number"] in ask["choices"]
    base.decide(account, pending["id"], True, pending["number"])
    return base.wait(pending["id"], pending["secret"])


def add(base, account, name):
    return let_in(base, account, base.claim(base.invite(account)["code"], {"name": name, "kind": "phone"}))


def refused(why, fn, /, *args, **kwargs):
    with pytest.raises(AccountError) as e:
        fn(*args, **kwargs)
    assert e.value.code == why
    return e.value


def test_base_holds_nothing_readable(base, tmp_path):
    r, account, _ = start(base)
    base.set_profile(account, {"name": "Таємне Імя", "avatar": PIXEL})
    base.push(account, [{"kind": "chat", "id": "c1", "data": {"t": "мій секретний чат"}, "updated": 1}])
    code = base.invite(account)["code"]
    raw = b"".join(p.read_bytes() for p in (tmp_path / "acc").glob("accounts.db*"))
    for secret in (MAIL, "svat", PASS, "Svat", "Таємне", "секретний", PIXEL, "ПК", r["token"], r["known"], code, code.replace("-", ""),
                   *r["recovery"], *(c.replace("-", "") for c in r["recovery"]), base.defense(account)["code"]):
        assert secret.encode() not in raw, secret
    assert base.me(account, "")["email"] == MAIL


def test_without_the_key_the_base_does_not_open(base, tmp_path):
    start(base)
    (tmp_path / "acc" / "accounts.key").unlink()
    with pytest.raises(RuntimeError):
        Accounts(tmp_path / "acc")


def test_weak_password_and_double_registration(base):
    for bad in ("short", "1234567890", "aaaaaaaaaaaa", "qwerty12345"):
        refused("password", base.register, MAIL, bad, "", None)
    refused("email", base.register, "no-at-sign", PASS, "", None)
    start(base)
    refused("exists", base.register, " SVAT@example.com ", PASS, "", None)


def test_password_alone_does_not_let_a_stranger_in(base):
    _, account, _ = start(base)
    out = base.login(MAIL, PASS, {"name": "Чужий"})
    assert out["pending"] and "token" not in out
    assert base.wait(out["id"], out["secret"])["status"] == "pending"
    base.decide(account, out["id"], False, None)
    assert base.wait(out["id"], out["secret"])["status"] == "denied"
    assert len(base.devices(account)) == 1


def test_wrong_number_denies(base):
    _, account, _ = start(base)
    out = base.login(MAIL, PASS, None)
    wrong = next(n for n in base.defense(account)["requests"][0]["choices"] if n != out["number"])
    assert base.decide(account, out["id"], True, wrong)["wrong_number"]
    refused("login", base.decide, account, out["id"], True, out["number"])
    assert base.wait(out["id"], out["secret"])["status"] == "denied"


def test_approval_gives_one_session_once(base):
    _, account, _ = start(base)
    out = base.login(MAIL, PASS, {"name": "Ноут", "kind": "laptop"})
    refused("login", base.wait, out["id"], "guess")
    got = let_in(base, account, out)
    assert base.session(got["token"])[0] == account
    again = base.wait(out["id"], out["secret"])
    assert again["status"] == "done" and "token" not in again


def test_requests_expire(base, clock):
    _, account, _ = start(base)
    out = base.login(MAIL, PASS, None)
    base.decide(account, out["id"], True, out["number"])
    clock.t += store_mod.LOGIN_TTL + 1
    assert base.wait(out["id"], out["secret"])["status"] == "expired"


def test_defense_code_works_once_and_expires(base, clock):
    _, account, _ = start(base)
    code = base.defense(account)["code"]
    assert "token" in base.login(MAIL, PASS, None, code=code.lower())
    refused("bad_code", base.login, MAIL, PASS, None, code=code)
    clock.t += 30
    fresh = base.defense(account)["code"]
    clock.t += 90
    refused("bad_code", base.login, MAIL, PASS, None, code=fresh)


def test_defense_code_cannot_be_guessed_forever(base):
    start(base)
    for _ in range(8):
        refused("bad_code", base.login, MAIL, PASS, None, code="ZZZZZ")
    refused("slow_down", base.login, MAIL, PASS, None, code="ZZZZZ")


def test_password_guessing_stops(base, clock):
    start(base)
    for _ in range(8):
        refused("wrong", base.login, MAIL, "не той пароль", None, ip="1.1.1.1")
    refused("slow_down", base.login, MAIL, PASS, None, ip="1.1.1.1")
    assert base.login(MAIL, PASS, None, ip="2.2.2.2")["pending"]  # the owner elsewhere is not locked out
    clock.t += 901
    assert base.login(MAIL, PASS, None, ip="1.1.1.1")["pending"]


def test_three_devices_and_not_one_more(base):
    _, account, first = start(base)
    add(base, account, "Телефон")
    waiting = base.login(MAIL, PASS, {"name": "Четвертий"})
    late = base.claim(base.invite(account)["code"], {"name": "Третій"})
    base.decide(account, waiting["id"], True, waiting["number"])
    let_in(base, account, late)
    refused("device_limit", base.wait, waiting["id"], waiting["secret"])  # approved earlier, but the place is taken now
    refused("device_limit", base.invite, account)
    code = base.defense(account)["code"]
    err = refused("device_limit", base.login, MAIL, PASS, None, code=code)
    assert len(err.extra["devices"]) == 3
    got = base.login(MAIL, PASS, {"name": "Новий"}, code=code, replace=first)  # the code was not spent on the refusal
    names = {d["name"] for d in got["me"]["devices"]}
    assert len(names) == 3 and "Новий" in names and "ПК" not in names


def test_removing_a_device_needs_the_password_and_ends_its_session(base):
    r, account, first = start(base)
    phone = add(base, account, "Телефон")
    pid = next(d["id"] for d in base.devices(account) if d["name"] == "Телефон")
    refused("wrong", base.remove_device, account, pid, "не той")
    other = base.register("else@example.com", PASS, "", None)["me"]["id"]
    refused("device", base.remove_device, other, pid, PASS)
    base.remove_device(account, pid, PASS)
    refused("signed_out", base.session, phone["token"])
    assert base.login(MAIL, PASS, None, known=phone["known"]).get("pending")  # no longer a known device
    assert base.session(r["token"]) == (account, first)


def test_logout_and_coming_back(base):
    r, account, device = start(base)
    base.logout(account, device)
    assert base.login(MAIL, PASS, None) == {"need_recovery": True}
    back = base.login(MAIL, PASS, {"name": "ПК"}, known=r["known"])
    assert "token" in back and back["known"] != r["known"]


def test_recovery_code_is_single_use_and_resets_the_password(base):
    r, account, device = start(base)
    refused("bad_code", base.reset, MAIL, "AAAAA-AAAAA", "нова довга фраза", None)
    out = base.reset(MAIL, r["recovery"][0], "нова довга фраза", {"name": "Новий"})
    refused("signed_out", base.session, r["token"])
    assert [d["name"] for d in base.devices(account)] == ["Новий"]
    refused("bad_code", base.reset, MAIL, r["recovery"][0], "ще одна фраза", None)
    refused("wrong", base.login, MAIL, PASS, None)
    assert out["me"]["recovery_left"] == store_mod.RECOVERY_CODES - 1


def test_password_change_signs_the_others_out(base):
    r, account, device = start(base)
    phone = add(base, account, "Телефон")
    base.change_password(account, device, PASS, "нова довга фраза")
    refused("signed_out", base.session, phone["token"])
    assert base.session(r["token"])[0] == account


def test_qr_code_is_one_time(base, clock):
    _, account, _ = start(base)
    code = base.invite(account)["code"]
    base.claim(code, None)
    refused("invite", base.claim, code, None)
    old, new = base.invite(account)["code"], base.invite(account)["code"]
    refused("invite", base.claim, old, None)
    clock.t += store_mod.INVITE_TTL + 1
    refused("invite", base.claim, new, None)


def test_profile_accepts_only_pictures_and_gradients(base):
    _, account, _ = start(base)
    for bad in ({"avatar": "https://evil/x.png"}, {"avatar": 'data:image/svg+xml;base64,AAAA'}, {"avatar": PIXEL + '"onerror='},
                {"banner": {"kind": "gradient", "value": "linear-gradient(red,url(https://evil))"}}):
        refused("picture", base.set_profile, account, bad)
    p = base.set_profile(account, {"banner": {"kind": "image", "value": PIXEL, "x": "nope", "zoom": 9999}})
    assert p["banner"]["x"] == 50 and p["banner"]["zoom"] == 300 and p["name"] == "Svat"
    assert "banner" not in base.set_profile(account, {"banner": None})


def test_private_part_opens_with_the_password_only(base):
    _, account, _ = start(base)
    assert base.unlock(account, PASS) == {"ok": True}
    refused("wrong", base.unlock, account, "не той пароль 7")
    for _ in range(5):
        with pytest.raises(AccountError):
            base.unlock(account, "не той пароль 7")
    refused("slow_down", base.unlock, account, PASS)


def test_plan_ends_by_itself(base, clock):
    _, account, _ = start(base)
    assert base.me(account, "")["plan"] == {"title": "Безкоштовний", "until": None, "active": False}
    base.set_plan(MAIL, "Pro", clock.t + 100)
    assert base.me(account, "")["plan"]["title"] == "Pro"
    clock.t += 101
    assert base.me(account, "")["plan"]["title"] == "Безкоштовний"


def test_sync_newest_wins_and_accounts_are_separate(base):
    _, account, _ = start(base)
    other = base.register("else@example.com", PASS, "", None)["me"]["id"]
    base.push(account, [{"kind": "chat", "id": "a", "data": {"t": 2}, "updated": 20}])
    assert base.push(account, [{"kind": "chat", "id": "a", "data": {"t": 1}, "updated": 10}])["saved"] == []
    got = base.pull(account, 0)
    assert got["items"][0]["data"] == {"t": 2} and not got["more"]
    assert base.pull(account, got["rev"])["items"] == [] and base.pull(other, 0)["items"] == []
    base.push(account, [{"kind": "chat", "id": "a", "data": None, "updated": 30}])
    assert base.pull(account, got["rev"])["items"][0]["data"] is None
    refused("item", base.push, account, [{"kind": "evil", "id": "a", "data": 1}])


def test_sync_by_revision_does_not_trust_clocks(base):
    _, account, _ = start(base)
    first = base.push(account, [{"kind": "note", "id": "n", "data": {"text": "1"}, "updated": base.now(), "base": 0}])
    seen = first["revs"]["note/n"]
    assert base.defense(account)["rev"] == seen and base.pull(account, 0)["items"][0]["rev"] == seen
    # the second device has a clock that is an hour late: its newer edit must still be taken
    second = base.push(account, [{"kind": "note", "id": "n", "data": {"text": "2"}, "updated": base.now() - 3600, "base": seen}])
    assert second["stale"] == [] and second["revs"]["note/n"] > seen
    # and an edit made on top of the old copy is given back instead of silently winning or vanishing
    late = base.push(account, [{"kind": "note", "id": "n", "data": {"text": "3"}, "updated": base.now(), "base": seen}])
    assert late["stale"] == ["note/n"] and late["saved"] == []
    assert base.pull(account, 0)["items"][0]["data"] == {"text": "2"}


def test_frozen_and_deleted_accounts(base):
    r, account, _ = start(base)
    base.freeze(MAIL, True)
    refused("frozen", base.session, r["token"])
    refused("frozen", base.login, MAIL, PASS, None)
    base.freeze(MAIL, False)
    base.delete(account, PASS)
    refused("signed_out", base.session, r["token"])
    assert base.one("select count(*) n from devices")["n"] == 0 and base.one("select count(*) n from events")["n"] == 0


# --- HTTP ----------------------------------------------------------------


def web(base, url="https://acc.example"):
    return TestClient(server_mod.create_accounts_app(base, lambda: url), base_url="https://acc.example")


def test_phone_page_gets_a_cookie_it_cannot_read(base):
    r, account, _ = start(base)
    api, pc = web(base), {"Authorization": "Bearer " + r["token"]}
    inv = api.post("/v1/invite", headers=pc).json()
    assert inv["url"] == "https://acc.example/d#" + inv["code"] and inv["qr"].startswith("<svg")
    page = api.get("/d")
    assert "frame-ancestors 'none'" in page.headers["content-security-policy"]
    w, page_hdr = api.post("/v1/claim", json={"code": inv["code"], "device": {"name": "Pixel", "kind": "phone"}}).json(), {"X-Skynet-Web": "1"}
    api.post("/v1/defense/" + w["id"], headers=pc, json={"ok": True, "number": w["number"]})
    got = api.post("/v1/wait", headers=page_hdr, json={"id": w["id"], "secret": w["secret"]})
    cookie = got.headers["set-cookie"].lower()
    assert "token" not in got.json() and "httponly" in cookie and "secure" in cookie and "samesite=strict" in cookie
    assert api.get("/v1/me", headers=page_hdr).status_code == 200
    assert api.get("/v1/me").status_code == 401  # another site can send the cookie but not the header


def test_every_private_call_needs_a_session(base):
    api = web(base)
    for method, path in (("GET", "me"), ("PATCH", "me"), ("POST", "delete"), ("POST", "logout"), ("POST", "password"), ("POST", "recovery"),
                         ("POST", "devices/x/remove"), ("GET", "defense"), ("POST", "defense/x"), ("POST", "invite"), ("DELETE", "invite"),
                         ("GET", "events"), ("GET", "sync"), ("POST", "sync")):
        body = {"password": "x", "old": "x", "new": "x", "ok": True, "items": []}
        assert api.request(method, "/v1/" + path, json=body).status_code == 401, path


def test_errors_do_not_repeat_the_password(base):
    r = web(base).post("/v1/login", json={"password": "дуже таємно"})
    assert r.status_code == 422 and "таємно" not in r.text


def test_mail_code_when_the_server_can_send(base, monkeypatch):
    monkeypatch.setenv("SKYNET_SMTP_HOST", "smtp.example")
    monkeypatch.setenv("SKYNET_SMTP_USER", "bot@example.com")
    sent = {}
    monkeypatch.setattr(server_mod, "send_mail", lambda to, subject, text: sent.update({to: subject.split()[0]}))
    api = web(base)
    assert api.post("/v1/mail-code", json={"email": MAIL}).json() == {"ok": True}
    bad = api.post("/v1/register", json={"email": MAIL, "password": PASS, "mail_code": "000000" if sent[MAIL] != "000000" else "111111"})
    assert bad.json()["error"]["code"] == "mail_code"
    assert api.post("/v1/register", json={"email": MAIL, "password": PASS, "mail_code": sent[MAIL]}).json()["me"]["email_ok"] is True


def google_answer(**claims):
    data = {"aud": "cid", "iss": "https://accounts.google.com", "exp": time.time() + 60, "nonce": "n", "email_verified": True,
            "sub": "42", "email": "g@example.com", "name": "Svat", **claims}
    token = jwt.encode(data, "x" * 32, algorithm="HS256")
    return httpx.Client(transport=httpx.MockTransport(lambda _: httpx.Response(200, json={"id_token": token})))


def test_google_identity_is_checked(base, monkeypatch):
    monkeypatch.setenv("SKYNET_GOOGLE_CLIENT_ID", "cid")
    body = server_mod.GoogleIn(code="c", verifier="v", redirect="http://127.0.0.1:1/x", nonce="n")
    for bad in ({"aud": "other"}, {"nonce": "old"}, {"iss": "https://evil"}, {"exp": 1}, {"email_verified": False}):
        refused("google", server_mod.google_person, body, google_answer(**bad))
    person = server_mod.google_person(body, google_answer())
    first = base.google(person, None)
    assert first["need_password"]
    refused("password", base.google_finish, first["ticket"], "short", "", None)  # the ticket survives a weak password
    made = base.google_finish(first["ticket"], PASS, "Svat", {"name": "ПК"})
    assert made["me"]["google"] and made["me"]["email_ok"]
    assert base.google(person, {"name": "Ноут"})["pending"]  # Google does not go around Defense
    start(base)
    refused("exists", base.google, {**person, "sub": "43", "email": MAIL}, None)


# --- through the core ----------------------------------------------------


@pytest.fixture
def core(cfg, tmp_path):
    cfg.data_dir = tmp_path / "home"
    with TestClient(create_app(cfg, ScriptedLLM([]), token="tok", ui_dir=None), headers={"Authorization": "Bearer tok"}) as c:
        yield c


def test_window_never_gets_the_session_key(core, tmp_path, cfg):
    assert core.get("/account/session").json()["signed_in"] is False
    r = core.post("/account/v1/register", json={"email": MAIL, "password": PASS, "name": "Svat"})
    assert r.status_code == 200 and "token" not in r.json() and "known" not in r.json() and len(r.json()["recovery"]) == 8
    s = core.get("/account/session").json()
    assert s["signed_in"] and s["me"]["devices"][0]["current"]
    again = AccountClient(cfg.data_dir)
    assert again.state["token"]  # survives a restart
    assert core.post("/account/v1/logout").json()["ok"]
    assert core.get("/account/session").json()["signed_in"] is False
    assert core.post("/account/v1/login", json={"email": MAIL, "password": PASS}).json()["me"]["email"] == MAIL  # this PC is known


def test_removed_elsewhere_means_signed_out_here(core):
    me = core.post("/account/v1/register", json={"email": MAIL, "password": PASS}).json()["me"]
    base = core.app.state.accounts
    with sqlite3.connect(base.folder / "accounts.db") as db:
        db.execute("delete from devices")
    db.close()
    gone = core.get("/account/session").json()
    assert gone["signed_in"] is False and gone["removed"] and me["devices"]
    assert base.state["token"] == ""


def test_core_calls_still_need_the_launch_token(core):
    bare = {"Authorization": ""}
    assert core.get("/account/session", headers=bare).status_code == 401
    assert core.get("/account/v1/me", headers=bare).status_code == 401
    assert core.get("/account/google/callback?state=x&code=y", headers=bare).status_code == 400
    assert core.get("/account/v1/..%2F..%2Fhealth").status_code == 404


def test_server_address_must_be_https_and_ours(core):
    for bad in ("http://example.com", "https://a.b/path", "ftp://x"):
        assert core.put("/account/server", json={"url": bad}).status_code == 400
    assert core.get("/account/session").json()["server"] == ""


def test_hosted_key_comes_from_the_environment(tmp_path, monkeypatch):
    monkeypatch.setenv("SKYNET_ACCOUNTS_KEY", base64.b64encode(b"k" * 32).decode())
    Accounts(tmp_path / "x")
    assert not (tmp_path / "x" / "accounts.key").exists()


FAKE_TUNNEL = """#!{python}
import sys, time
print("INF |  https://quiet-river-7.trycloudflare.com  |", file=sys.stderr, flush=True)
print("INF Registered tunnel connection connIndex=0", file=sys.stderr, flush=True)
open({seen!r}, "w").write(sys.argv[-1])
time.sleep(60)
"""


@pytest.mark.skipif(sys.platform == "win32", reason="the stand-in program is a unix script")
def test_only_the_account_app_is_opened_to_the_world(core, tmp_path, monkeypatch):
    program, seen = tmp_path / "cloudflared", tmp_path / "seen"
    program.write_text(FAKE_TUNNEL.format(python=sys.executable, seen=str(seen)))
    program.chmod(0o755)
    monkeypatch.setenv("SKYNET_CLOUDFLARED", str(program))
    core.post("/account/v1/register", json={"email": MAIL, "password": PASS})
    assert core.post("/account/share", json={"on": True}).json()["url"] == "https://quiet-river-7.trycloudflare.com"
    assert core.post("/account/v1/invite", json={}).json()["url"].startswith("https://quiet-river-7.trycloudflare.com/d#")
    for _ in range(50):
        if seen.exists() and seen.read_text():
            break
        time.sleep(0.05)
    origin = seen.read_text()
    assert httpx.get(origin + "/v1/info", trust_env=False).json()["skynet"] == "accounts"
    for private in ("/health", "/chat", "/runs", "/account/session", "/ui/index.html"):
        assert httpx.get(origin + private, trust_env=False).status_code == 404, private
    core.post("/account/share", json={"on": False})
    assert core.get("/account/session").json()["shared"] == ""


def test_no_cloudflared_is_said_plainly(core, monkeypatch):
    monkeypatch.setenv("SKYNET_CLOUDFLARED", "/nope")
    r = core.post("/account/share", json={"on": True})
    assert r.status_code == 400 and "winget install" in r.json()["error"]["message"]


def test_new_password_by_mail_does_not_let_a_stranger_in(monkeypatch, base):
    monkeypatch.setenv("SKYNET_SMTP_HOST", "smtp.example.com")
    monkeypatch.setenv("SKYNET_SMTP_USER", "skynet@example.com")
    letters = []
    monkeypatch.setattr(server_mod, "send_mail", lambda to, subject, text: letters.append((to, subject, text)))
    web = TestClient(server_mod.create_accounts_app(base))
    first, account, _ = start(base)

    def reset(**extra):
        assert web.post("/v1/mail-code", json={"email": MAIL}).status_code == 200
        code = [s for _, s, _ in letters if "код" in s][-1].split()[0]
        return web.post("/v1/reset", json={"email": MAIL, "mail_code": code, "password": "нова довга фраза", **extra})

    assert web.post("/v1/reset", json={"email": MAIL, "mail_code": "000000x", "password": "нова довга фраза"}).status_code == 400
    stranger = reset(device={"name": "Чужий"}).json()  # has the mailbox, but no trusted device
    assert stranger["pending"] and "token" not in stranger
    assert base.session(first["token"])[0] == account  # the owner's computer stays signed in and can say no
    mine = reset(known=first["known"], device={"name": "ПК"}).json()  # a computer that was trusted before
    assert mine["me"]["email"] == MAIL
    refused("wrong", base.login, MAIL, PASS, {})
    for _ in range(100):
        if any("Новий пристрій" in s for _, s, _ in letters):
            break
        time.sleep(0.02)
    assert any("«ПК»" in t for _, _, t in letters)


def test_visitor_address_behind_a_proxy(base):
    front = {"kind": "proxy"}
    web = TestClient(server_mod.create_accounts_app(base, behind_proxy=lambda: front["kind"]))
    bad = {"email": "nobody@example.com", "password": "x"}
    for i in range(60):  # the made-up part changes, the address our proxy saw does not
        bad["email"] = f"n{i}@example.com"
        assert web.post("/v1/login", json=bad, headers={"x-forwarded-for": f"9.9.9.{i}, 5.5.5.5"}).status_code == 401
    assert web.post("/v1/login", json=bad, headers={"x-forwarded-for": "1.1.1.1, 5.5.5.5"}).status_code == 429
    assert web.post("/v1/login", json=bad, headers={"x-forwarded-for": "5.5.5.6"}).status_code == 401


def test_backup_opens_with_the_key_and_old_ones_go(base, tmp_path):
    start(base)
    first = base.backup(tmp_path / "b", keep=1)
    (tmp_path / "again").mkdir()
    (tmp_path / "again" / "accounts.db").write_bytes(first.read_bytes())
    key = (tmp_path / "acc" / "accounts.key").read_bytes() if sys.platform != "win32" else None
    if key:
        assert Accounts(tmp_path / "again", key).login(MAIL, PASS, {})["pending"]
    (tmp_path / "b" / "accounts-20200101-000000.db").write_bytes(b"old")
    base.backup(tmp_path / "b", keep=1)
    assert len(list((tmp_path / "b").glob("*"))) == 1


def test_home_server_is_only_a_default(monkeypatch, tmp_path):
    from skynet_core.accounts import client as client_mod

    monkeypatch.setattr(client_mod, "HOME_SERVER", "https://account.example.com/")
    a = AccountClient(tmp_path)
    assert a.state["server"] == "https://account.example.com"
    # An account kept on this computer only never met the phone, and the window no longer offers that choice:
    # such a copy goes to the shared server and asks to sign in once more.
    a.state.update(server="", token="t", chosen=True)
    a.save()
    state = AccountClient(tmp_path).state
    assert (state["server"], state["token"], state["moved"]) == ("https://account.example.com", "", True)


async def test_sign_in_is_announced_once(monkeypatch, tmp_path):
    from skynet_core.accounts import client as client_mod

    said = []

    async def toast(text):
        said.append(text)

    monkeypatch.setattr(client_mod, "windows_toast", toast)
    c = AccountClient(tmp_path)
    for _ in range(2):
        await c.tell_away({"requests": [{"id": "a", "device": "Телефон"}]})
    assert len(said) == 1 and "Телефон" in said[0]
