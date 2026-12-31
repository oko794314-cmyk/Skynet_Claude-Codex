"""Accounts on Firebase. The rules and the sign-in are checked against Google's own emulator when it is running:

    npx firebase-tools emulators:start --only auth,database --project demo-skynet     (see docs/accounts.md)
"""

from __future__ import annotations

import asyncio
import json
import runpy
import secrets
import time
from pathlib import Path

import httpx
import pytest

from skynet_core.accounts.crypto import rolling
from skynet_core.accounts.e2e import Keys, box_open, box_seal, new_pair, recovery_open, recovery_parts, recovery_seal
from skynet_core.accounts.fire import CODE_STEP, Denied, Fire, table

ROOT = Path(__file__).parents[1]
AUTH, BASE, PROJECT = "http://127.0.0.1:9099", "http://127.0.0.1:9000", "demo-skynet"
NS = PROJECT + "-default-rtdb"
PASSWORD = "корова літає 42"


def up() -> bool:
    try:
        return httpx.get(AUTH, timeout=2, trust_env=False).status_code == 200
    except httpx.HTTPError:
        return False


emulator = pytest.mark.skipif(not up(), reason="the Firebase emulator is not running")


def test_rules_file_is_fresh() -> None:
    made = runpy.run_path(str(ROOT / "deploy/firebase/rules.py"))
    assert (ROOT / "deploy/firebase/database.rules.json").read_text(encoding="utf-8") == made["render"]()


def test_sealed_text_cannot_be_moved_or_read() -> None:
    keys = Keys("acc", secrets.token_bytes(32))
    text = keys.seal({"а": "таємно"}, "item/1", pack=True)
    assert keys.open(text, "item/1", pack=True) == {"а": "таємно"}
    for other, where in ((keys, "item/2"), (Keys("acc", secrets.token_bytes(32)), "item/1"), (Keys("another", keys.key), "item/1")):
        with pytest.raises(Exception):
            other.open(text, where, pack=True)
    private, public = new_pair()
    box = box_seal(public, {"n": 1})
    assert box_open(private, box) == {"n": 1}
    with pytest.raises(Exception):
        box_open(new_pair()[0], box)
    name, closed = recovery_seal("acc", "ABCDEFGHJK", keys.key)
    again, lock = recovery_parts("acc", "ABCDEFGHJK")
    assert again == name and recovery_open("acc", lock, closed) == keys.key


def test_slots_come_back_as_a_list() -> None:
    assert table([None, {"uid": "a"}, None, {"uid": "b"}]) == {"1": {"uid": "a"}, "3": {"uid": "b"}}
    assert table(None) == {}


# --- with the emulator --------------------------------------------------------


class Pc:
    def __init__(self, name: str) -> None:
        self.dev = {"name": name, "kind": "pc"}
        self.state: dict = {}
        self.fire = Fire("http://127.0.0.1:5005", {"apiKey": "k", "databaseURL": f"{BASE}?ns={NS}", "emulator": AUTH}, self.state, lambda: None)

    async def go(self, method: str, path: str, body: dict | None = None, query: str = "", ok: bool = True) -> dict:
        if path in ("register", "login", "claim", "google/finish"):
            body = {**(body or {}), "device": self.dev}
        status, data = await self.fire.handle(method, path, body, query)
        assert (status == 200) is ok, data
        return data if ok else data["error"]


async def letters(email: str, kind: str) -> list[dict]:
    async with httpx.AsyncClient(trust_env=False) as http:
        codes = (await http.get(f"{AUTH}/emulator/v1/projects/{PROJECT}/oobCodes")).json()["oobCodes"]
        return [c for c in codes if c["email"] == email and c["requestType"] == kind]


async def open_letter(email: str) -> None:
    async with httpx.AsyncClient(trust_env=False) as http:
        assert (await http.get((await letters(email, "VERIFY_EMAIL"))[-1]["oobLink"])).status_code == 200


async def newcomer(name: str = "ПК") -> tuple[Pc, str, dict]:
    pc, email = Pc(name), f"{secrets.token_hex(6)}@example.com"
    return pc, email, await pc.go("POST", "register", {"email": email, "password": PASSWORD, "name": "Світлана"})


async def asked(owner: Pc) -> dict:
    for _ in range(30):  # the window asks again and again too
        if found := (await owner.go("GET", "defense"))["requests"]:
            return found[0]
        await asyncio.sleep(.1)
    raise AssertionError("no request")


async def let_in(owner: Pc, other: Pc, email: str) -> dict:
    held = await other.go("POST", "login", {"email": email, "password": PASSWORD})
    ask = await asked(owner)
    assert ask["device"] == other.dev["name"] and held["number"] in ask["choices"]
    assert (await owner.go("POST", f"defense/{ask['id']}", {"ok": True, "number": held["number"]}))["status"] == "approved"
    await asyncio.sleep(2.1)  # the rules allow one request in two seconds
    return await other.go("POST", "wait", held)


def run(coro) -> None:
    async def whole() -> None:
        try:
            await coro
        finally:
            for t in asyncio.all_tasks() - {asyncio.current_task()}:
                t.cancel()
    asyncio.run(whole())


@emulator
def test_old_rules_still_let_in_by_a_letter() -> None:
    """Until the person pastes the new rules into the console, an account is made after the link in the letter."""
    async def go() -> None:
        rules, now = f"{BASE}/.settings/rules.json", (ROOT / "deploy/firebase/database.rules.json").read_text(encoding="utf-8")
        old = now.replace("&&!root.child('a/'+$p+'/created').exists()", "&&auth.token.email_verified===true&&!root.child('a/'+$p+'/created').exists()")
        assert old != now
        async with httpx.AsyncClient(trust_env=False, headers={"Authorization": "Bearer owner"}, params={"ns": NS}) as http:
            assert (await http.put(rules, content=old)).status_code == 200
            try:
                pc, email = Pc("ПК"), f"{secrets.token_hex(6)}@example.com"
                held = await pc.go("POST", "register", {"email": email, "password": PASSWORD, "name": "Світлана"})
                assert held["letter"] and (await pc.go("POST", "wait", held)) == {"status": "pending"}
                await open_letter(email)
                assert (await pc.go("POST", "wait", held))["me"]["email"] == email
            finally:
                assert (await http.put(rules, content=now)).status_code == 200
    run(go())


@emulator
def test_account_from_start_to_deletion() -> None:
    async def go() -> None:
        pc, email, me = await newcomer()
        assert me["me"]["profile"]["name"] == "Світлана" and len(me["recovery"]) == 8 and me["me"]["recovery_left"] == 8
        assert (await Pc("x").go("POST", "register", {"email": email, "password": PASSWORD}, ok=False))["code"] == "exists"
        assert (await Pc("x").go("POST", "login", {"email": email, "password": "зовсім не той"}, ok=False))["code"] == "wrong"
        second = Pc("Ноутбук")
        got = await let_in(pc, second, email)
        assert [d["name"] for d in got["me"]["devices"]] == ["ПК", "Ноутбук"] and got["me"]["email"] == email
        await second.go("PATCH", "me", {"name": "Нове ім'я"})
        assert (await pc.go("GET", "me"))["profile"]["name"] == "Нове ім'я"
        assert (await second.go("PATCH", "me", {"banner": {"kind": "image", "value": "data:image/png;base64,iVBORw0KGgo="}}))["banner"]["kind"] == "image"
        assert "banner" not in await second.go("PATCH", "me", {"banner": None})
        assert (await second.go("POST", "unlock", {"password": PASSWORD}))["ok"]
        assert (await second.go("POST", "unlock", {"password": "не той пароль"}, ok=False))["code"] == "wrong"
        # what lies in the base says nothing
        async with httpx.AsyncClient(trust_env=False, headers={"Authorization": "Bearer owner"}) as http:
            raw = (await http.get(f"{BASE}/a/{pc.state['fire']['acc']}.json", params={"ns": NS})).text
        assert not any(w in raw for w in (email, "Світлана", "Нове", "Ноутбук", json.dumps("Ноутбук")[1:-1], pc.state["fire"]["key"]))
        # taken out: at once, and a password is not enough to return
        old = (await pc.go("GET", "defense"))["code"]
        gone = got["me"]["devices"][1]["id"]
        assert (await pc.go("POST", f"devices/{gone}/remove", {"password": "не той пароль"}, ok=False))["code"] == "wrong"
        assert len((await pc.go("POST", f"devices/{gone}/remove", {"password": PASSWORD}))["devices"]) == 1
        assert (await second.go("GET", "me", ok=False))["code"] == "signed_out" and "key" not in second.state["fire"]
        await asyncio.sleep(.3)
        assert (await pc.go("GET", "defense"))["code"] != old
        assert (await second.go("POST", "login", {"email": email, "password": PASSWORD}))["pending"]
        # left by itself: the password is enough
        await pc.go("POST", "logout")
        assert (await pc.go("POST", "login", {"email": email, "password": PASSWORD}))["me"]["devices"][0]["current"]
        assert (await pc.go("GET", "events"))[0]["kind"] == "device_added"
        assert (await pc.go("POST", "delete", {"password": PASSWORD}))["signed_out"]
        assert (await pc.go("POST", "login", {"email": email, "password": PASSWORD}, ok=False))["code"] == "wrong"
    run(go())


@emulator
def test_password_is_enough_when_no_device_is_left() -> None:
    async def go() -> None:
        pc, email, _ = await newcomer()
        acc = pc.state["fire"]["acc"]
        await pc.go("PATCH", "me", {"name": "Збережене"})
        await asyncio.sleep(12 if hasattr(pc, "node") else 0)  # a phone closes the key with the password in the background
        fresh = Pc("Новий")
        assert (await fresh.go("POST", "login", {"email": email, "password": PASSWORD}))["pending"]  # a device is there: it is asked
        async with httpx.AsyncClient(trust_env=False) as http:  # and the closed key is not given out, whoever knows the password
            who = (await http.post(f"{AUTH}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword", params={"key": "k"}, json={"email": email, "password": PASSWORD, "returnSecureToken": True})).json()
            look = {"ns": NS, "auth": who["idToken"]}
            assert (await http.get(f"{BASE}/a/{acc}/pass.json", params=look)).status_code == 401
            assert (await http.delete(f"{BASE}/a/{acc}.json", params=look)).status_code == 401
            assert (await fresh.go("POST", "restart", {"email": email, "password": PASSWORD}, ok=False))["code"] == "busy"
            await pc.go("POST", "logout")
            assert (await http.get(f"{BASE}/a/{acc}/pass.json", params=look)).json()
            got = await fresh.go("POST", "login", {"email": email, "password": PASSWORD})
            assert got["me"]["profile"]["name"] == "Збережене" and got["me"]["recovery_left"] == 8
            assert (await http.get(f"{BASE}/a/{acc}/pass.json", params=look)).status_code == 401
            # a new password from a letter does not open the old copy: a recovery code or an empty page
            await asyncio.sleep(3 if hasattr(pc, "node") else 0)
            await fresh.go("POST", "logout")
            await fresh.go("POST", "mail-code", {"email": email})
            code = (await letters(email, "PASSWORD_RESET"))[-1]["oobCode"]
            await http.post(f"{AUTH}/identitytoolkit.googleapis.com/v1/accounts:resetPassword", params={"key": "k"}, json={"oobCode": code, "newPassword": "зовсім інша 77"})
        third, now = Pc("Третій"), {"email": email, "password": "зовсім інша 77"}
        assert (await third.go("POST", "login", now))["need_recovery"]
        out = await third.go("POST", "restart", now)
        assert out["me"]["profile"]["name"] == "" and len(out["recovery"]) == 8 and len(out["me"]["devices"]) == 1
    run(go())


@emulator
def test_the_only_device_is_lost() -> None:
    """One device, and it is gone: the password and a letter let in. With two there is somebody to ask, and a letter changes nothing."""
    async def go() -> None:
        pc, email, _ = await newcomer()
        who = {"email": email, "password": PASSWORD}
        await pc.go("PATCH", "me", {"name": "Збережене"})
        await asyncio.sleep(12 if hasattr(pc, "node") else 0)
        fresh = Pc("Новий")
        held = await fresh.go("POST", "login", who)
        assert held["pending"] and held["alone"] and not held["sure"]
        assert (await fresh.go("POST", "by-letter", {**who, "send": True}))["letter_sent"]
        assert (await fresh.go("POST", "by-letter", who))["letter_sent"]  # not opened yet
        async with httpx.AsyncClient(trust_env=False) as http:
            await http.get((await letters(email, "VERIFY_EMAIL"))[-1]["oobLink"])
        got = await fresh.go("POST", "by-letter", who)
        assert got["me"]["profile"]["name"] == "Збережене" and len(got["me"]["devices"]) == 2
        assert not (await fresh.go("GET", "defense"))["requests"]  # it does not ask itself
        third = Pc("Третій")
        held = await third.go("POST", "login", who)
        assert held["pending"] and not held["alone"]
        # the address was confirmed long ago now: asking for «a letter» proves nothing, so it is not the password alone
        assert (await third.go("POST", "by-letter", who, ok=False))["code"] == "confirmed"
    run(go())


@emulator
def test_password_asks_the_other_device() -> None:
    """Email and password to an account where another device is: it confirms, also for a confirmed address and for one coming back."""
    async def go() -> None:
        pc, email, _ = await newcomer()
        who = {"email": email, "password": PASSWORD}
        await asyncio.sleep(12 if hasattr(pc, "node") else 0)
        async with httpx.AsyncClient(trust_env=False) as http:
            token = (await http.post(f"{AUTH}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword", params={"key": "k"}, json={**who, "returnSecureToken": True})).json()["idToken"]
            await http.post(f"{AUTH}/identitytoolkit.googleapis.com/v1/accounts:sendOobCode", params={"key": "k"}, json={"requestType": "VERIFY_EMAIL", "idToken": token})
            await http.get((await letters(email, "VERIFY_EMAIL"))[-1]["oobLink"])
        second = Pc("Другий")
        held = await second.go("POST", "login", who)
        assert held["pending"] and held["sure"]  # one device and a confirmed address: still asked
        ask = await asked(pc)
        assert (await pc.go("POST", f"defense/{ask['id']}", {"ok": True, "number": held["number"]}))["status"] == "approved"
        assert (await second.go("POST", "wait", held))["me"]["email"] == email
        await second.go("POST", "logout")
        await asyncio.sleep(2.1)
        assert (await second.go("POST", "login", who))["pending"]  # it left and still has the key: the other one is asked again
    run(go())


@emulator
def test_closed_in_the_middle_of_signing_up() -> None:
    """Firebase knows the person, the base does not: signing in finishes what was begun."""
    async def go() -> None:
        email = f"{secrets.token_hex(6)}@example.com"
        async with httpx.AsyncClient(trust_env=False) as http:
            await http.post(f"{AUTH}/identitytoolkit.googleapis.com/v1/accounts:signUp", params={"key": "k"}, json={"email": email, "password": PASSWORD})
        assert (await Pc("ПК").go("POST", "login", {"email": email, "password": PASSWORD}))["me"]["email"] == email
    run(go())


@emulator
def test_defense_code_signs_in_once() -> None:
    async def go() -> None:
        pc, email, _ = await newcomer()
        code = (await pc.go("GET", "defense"))["code"]  # the line to the base stays open, so the code is checked without a question
        await asyncio.sleep(.5)
        second, third = Pc("Другий"), Pc("Третій")
        assert (await second.go("POST", "login", {"email": email, "password": PASSWORD, "code": code}))["me"]["devices"][1]["name"] == "Другий"
        assert (await third.go("POST", "login", {"email": email, "password": PASSWORD, "code": code}, ok=False))["code"] == "bad_code"
        await let_in(pc, third, email)
        # three already: the fourth is told which ones, and takes the place of one
        fourth, step = Pc("Четвертий"), int(pc.fire.now() // CODE_STEP)
        while int(pc.fire.now() // CODE_STEP) == step and (await pc.go("GET", "defense"))["code"] == code:
            await asyncio.sleep(1)
        body = {"email": email, "password": PASSWORD, "code": (await pc.go("GET", "defense"))["code"]}
        full = await fourth.go("POST", "login", body, ok=False)
        assert full["code"] == "device_limit" and [d["name"] for d in full["devices"]] == ["ПК", "Другий", "Третій"]
        await asyncio.sleep(2.1)
        got = await fourth.go("POST", "login", {**body, "replace": full["devices"][1]["id"]})
        assert sorted(d["name"] for d in got["me"]["devices"]) == ["ПК", "Третій", "Четвертий"]
        assert (await second.go("GET", "me", ok=False))["code"] == "signed_out"
        assert (await pc.go("POST", "invite", {}, ok=False))["code"] == "device_limit"
    run(go())


@emulator
def test_recovery_code_password_and_wrong_number() -> None:
    async def go() -> None:
        pc, email, me = await newcomer()
        lost = Pc("Новий ПК")
        body = {"email": email, "password": PASSWORD}
        assert (await lost.go("POST", "login", {**body, "recovery": "XXXXX-XXXXX"}, ok=False))["code"] == "bad_code"
        assert (await lost.go("POST", "login", {**body, "recovery": me["recovery"][0].lower()}))["me"]["recovery_left"] == 7
        third = Pc("Чужий")
        assert (await third.go("POST", "login", {**body, "recovery": me["recovery"][0]}, ok=False))["code"] == "bad_code"
        held = await third.go("POST", "login", body)
        ask = await asked(pc)
        assert (await pc.go("POST", f"defense/{ask['id']}", {"ok": True, "number": 5}))["wrong_number"]
        assert (await third.go("POST", "wait", held))["status"] == "denied"
        assert (await pc.go("POST", f"defense/{ask['id']}", {"ok": True, "number": held["number"]}, ok=False))["code"] == "login"
        new = "нова довга фраза 7"
        assert len((await pc.go("POST", "password", {"old": PASSWORD, "new": new}))["devices"]) == 1
        assert (await lost.go("GET", "me", ok=False))["code"] == "signed_out"
        assert (await lost.go("POST", "login", body, ok=False))["code"] == "wrong"
        codes = (await pc.go("POST", "recovery", {"password": new}))["recovery"]
        assert (await lost.go("POST", "login", {**body, "password": new, "recovery": me["recovery"][3]}, ok=False))["code"] == "bad_code"
        assert (await lost.go("POST", "login", {**body, "password": new, "recovery": codes[3]}))["me"]["recovery_left"] == 7
        await pc.go("POST", "mail-code", {"email": email})
        await pc.go("POST", "mail-code", {"email": "nobody@example.com"})
        assert len(await letters(email, "PASSWORD_RESET")) == 1
    run(go())


@emulator
def test_a_scanned_code_waits_for_the_answer() -> None:
    """The person scans the QR and closes it, or a new code comes in its place: the question with the numbers must still appear."""
    async def go() -> None:
        pc, _, _ = await newcomer()
        phone, tablet = Pc("Телефон"), Pc("Планшет")
        held = await phone.go("POST", "claim", {"code": (await pc.go("POST", "invite", {}))["code"]})
        await pc.go("DELETE", "invite")
        ask = await asked(pc)
        assert ask["why"] == "invite" and ask["device"] == "Телефон" and held["number"] in ask["choices"]
        second = await tablet.go("POST", "claim", {"code": (await pc.go("POST", "invite", {}))["code"]})
        fresh = await pc.go("POST", "invite", {})
        await pc.go("POST", f"defense/{ask['id']}", {"ok": True, "number": held["number"]})
        assert (await phone.go("POST", "wait", held))["status"] == "approved"
        ask = await asked(pc)
        assert ask["device"] == "Планшет"
        await pc.go("POST", f"defense/{ask['id']}", {"ok": False, "number": 0})
        assert (await tablet.go("POST", "wait", second))["status"] == "denied"
        assert (await tablet.go("POST", "claim", {"code": fresh["code"]}))["number"]
    run(go())


@emulator
def test_invite_by_qr() -> None:
    async def go() -> None:
        pc, _, _ = await newcomer()
        qr = await pc.go("POST", "invite", {})
        assert qr["url"].endswith("/d#" + qr["code"]) and "<svg" in qr["qr"]
        phone, thief = Pc("Телефон"), Pc("Чужий")
        assert (await phone.go("POST", "claim", {"code": "ZZZZ-ZZZZ"}, ok=False))["code"] == "invite"
        held = await phone.go("POST", "claim", {"code": qr["code"]})
        assert (await thief.go("POST", "claim", {"code": qr["code"]}, ok=False))["code"] == "invite"
        ask = await asked(pc)
        assert ask["why"] == "invite"
        await pc.go("POST", f"defense/{ask['id']}", {"ok": True, "number": held["number"]})
        await pc.go("DELETE", "invite")
        assert (await phone.go("POST", "wait", held))["me"]["devices"][1]["name"] == "Телефон"
        assert (await phone.go("GET", "defense"))["code"] == (await pc.go("GET", "defense"))["code"]
    run(go())


@emulator
def test_sync_between_devices() -> None:
    async def go() -> None:
        pc, email, _ = await newcomer()
        second = Pc("Другий")
        await let_in(pc, second, email)
        item = lambda i, text, base=0: {"kind": "note", "id": i, "data": text and {"t": text}, "base": base, "updated": time.time()}  # noqa: E731
        first = await pc.go("POST", "sync", {"items": [item("a", "раз"), item("b", "два")]})
        assert first["revs"] == {"note/a": 1, "note/b": 2} and first["rev"] == 2
        got = await second.go("GET", "sync", query="since=0")
        assert [(x["id"], x["data"]["t"]) for x in got["items"]] == [("a", "раз"), ("b", "два")] and not got["more"]
        # both change the same note; the one who did not know is told
        assert (await second.go("POST", "sync", {"items": [item("a", "нове", 1)]}))["revs"] == {"note/a": 3}
        late = await pc.go("POST", "sync", {"items": [item("a", "старе", 1), item("b", None, 2)]})
        assert late["stale"] == ["note/a"] and late["revs"] == {"note/b": 4}
        await asyncio.sleep(.5)
        assert (await second.go("GET", "defense"))["rev"] == 4
        # both at once: nothing is lost
        both = await asyncio.gather(*(d.go("POST", "sync", {"items": [item(f"{n}{i}", "x") for i in range(20)]}) for n, d in (("p", pc), ("s", second))))
        assert all(len(r["saved"]) == 20 and not r["stale"] for r in both)
        seen, since = [], 0
        while True:
            page = await pc.go("GET", "sync", query=f"since={since}")
            seen += page["items"]
            since = page["rev"]
            if not page["more"]:
                break
        assert len({x["id"] for x in seen}) == 42 and len({x["rev"] for x in seen}) == 42
    run(go())


@emulator
def test_rules_stop_a_stranger() -> None:
    """The program obeys by itself; here somebody writes to the base past the program."""
    async def go() -> None:
        pc, email, me = await newcomer()
        acc, fire = pc.state["fire"]["acc"], pc.fire
        stranger, other = Pc("Чужий"), (await newcomer())[0]
        await stranger.fire.device()
        person = await stranger.fire._password(email, PASSWORD)  # knows the password, has no device

        async def refused(who: dict, method: str, path: str, body=None) -> None:
            with pytest.raises(Denied):
                await fire.db(method, path, who, body)

        now, uid = {".sv": "timestamp"}, stranger.state["fire"]["uid"]
        row = {"uid": uid, "name": "x", "kind": "pc", "at": now}
        for who in (stranger.state["fire"], other.state["fire"], person):
            for path in ("", "/items", "/live", "/live/secret", "/profile", "/card", "/recovery", "/log", "/known"):
                await refused(who, "GET", f"a/{acc}{path}")
            await refused(who, "GET", "a")
            await refused(who, "GET", "invites")
            await refused(who, "DELETE", f"a/{acc}")
            await refused(who, "DELETE", f"a/{acc}/devices/1")
            await refused(who, "PUT", f"a/{acc}/devices/2", row)
            await refused(who, "PUT", f"a/{acc}/devices/2", {**row, "via": "0" * 32})
            await refused(who, "PATCH", f"a/{acc}", {"devices/2": {**row, "via": "0" * 32}, "recovery/" + "0" * 32: None})
            await refused(who, "PUT", f"a/{acc}/known/{uid}", True)
            await refused(who, "PUT", f"a/{acc}/info", {"plan": "Pro", "until": 9e12})
            await refused(who, "PUT", f"a/{acc}/live/secret", "x")
        # the owner does not give themselves a tariff, a fourth place or more room
        mine = pc.state["fire"]
        await refused(mine, "PUT", f"a/{acc}/info/plan", "Pro")
        await refused(mine, "PUT", f"a/{acc}/devices/4", row)
        await refused(mine, "PUT", f"a/{acc}/used", 0)
        await refused(mine, "PUT", f"a/{acc}/live/rev", 5)
        await pc.go("POST", "sync", {"items": [{"kind": "note", "id": "a", "data": {"t": 1}, "base": 0}]})
        size = await fire.mine("GET", "used")
        name = "f" * 40
        big = lambda **k: {f"items/{name}": {"rev": 2, "size": 3, "d": "abc"}, "last": name, "used": size + 3, "live/rev": 2, **k}  # noqa: E731
        await refused(mine, "PATCH", f"a/{acc}", big(used=size))
        await refused(mine, "PATCH", f"a/{acc}", big(**{f"items/{name}": {"rev": 2, "size": 1, "d": "abc"}, "used": size + 1}))
        await refused(mine, "PATCH", f"a/{acc}", big(**{"items/" + "e" * 40: {"rev": 2, "size": 3, "d": "abc"}}))
        await refused(mine, "PUT", f"a/{acc}/items/{name}", {"rev": 2, "size": 3, "d": "abc"})
        await refused(mine, "DELETE", f"a/{acc}/used")
        await refused(mine, "DELETE", f"a/{acc}/live/rev")
        await refused(mine, "DELETE", f"a/{acc}/items")
        await fire.db("PATCH", f"a/{acc}", mine, big())
        # requests are counted by the base itself
        for _ in range(12):
            gate = await fire.db("GET", f"a/{acc}/gate", person)
            ask = {"id": "i", "uid": uid, "pub": "p", "box": "b", "at": now}
            await refused(person, "PUT", f"a/{acc}/live/ask", ask)
            await fire.db("PATCH", f"a/{acc}", person, {"gate": {"since": gate["since"] if gate else now, "n": gate["n"] + 1 if gate else 1, "at": now}, "live/ask": ask})
            await refused(person, "PATCH", f"a/{acc}", {"gate": {"since": now, "n": 1, "at": now}, "live/ask": ask})
            await asyncio.sleep(2.05)
        assert (await stranger.go("POST", "login", {"email": email, "password": PASSWORD}, ok=False))["code"] == "slow_down"
        assert (await pc.go("GET", "defense"))["requests"] == []  # an unreadable request is not shown
        # an account cannot be made for an address that is not confirmed
        late = Pc("x")
        held = await late.go("POST", "register", {"email": f"{secrets.token_hex(6)}@example.com", "password": PASSWORD, "name": ""})
        with pytest.raises(Exception):
            await late.fire.create(late.fire.waiting[held["id"]]["person"], "", late.dev)
        # frozen by the operator
        async with httpx.AsyncClient(trust_env=False, headers={"Authorization": "Bearer owner"}) as http:
            await http.put(f"{BASE}/a/{acc}/info.json", params={"ns": NS}, json={"plan": "Про", "until": 9e12})
            assert (await pc.go("GET", "me"))["plan"]["title"] == "Про"
            await http.put(f"{BASE}/a/{acc}/info/frozen.json", params={"ns": NS}, json=True)
        assert (await pc.go("GET", "me", ok=False))["code"] == "frozen"
        assert (await pc.go("POST", "login", {"email": email, "password": PASSWORD}, ok=False))["code"] == "frozen"
    run(go())


@emulator
def test_full_account_is_told_so() -> None:
    async def go() -> None:
        pc, _, _ = await newcomer()
        item = {"kind": "note", "id": "a", "data": {"t": secrets.token_hex(500)}, "base": 0}
        await pc.go("POST", "sync", {"items": [item]})
        async with httpx.AsyncClient(trust_env=False, headers={"Authorization": "Bearer owner"}) as http:
            await http.put(f"{BASE}/a/{pc.state['fire']['acc']}/info/limit.json", params={"ns": NS}, json=1500)
        assert (await pc.go("POST", "sync", {"items": [{**item, "id": "b"}]}, ok=False))["code"] == "full"
        assert (await pc.go("POST", "sync", {"items": [{**item, "data": None, "base": 1}]}))["revs"] == {"note/a": 2}
        assert (await pc.go("POST", "sync", {"items": [{**item, "id": "b"}]}))["saved"] == ["b"]
    run(go())


@emulator
def test_pro_is_one_device_without_sync() -> None:
    async def go() -> None:
        pc, email, _ = await newcomer()
        acc, fire = pc.state["fire"]["acc"], pc.fire
        async with httpx.AsyncClient(trust_env=False, headers={"Authorization": "Bearer owner"}) as http:
            await http.put(f"{BASE}/a/{acc}/info.json", params={"ns": NS}, json={"plan": "Про", "until": 9e12})
        me = await pc.go("GET", "me")
        assert me["max_devices"] == 1 and me["plan"]["title"] == "Про" and not me["admin"]
        item = {"kind": "note", "id": "a", "data": {"t": 1}, "base": 0}
        assert (await pc.go("POST", "sync", {"items": [item]}, ok=False))["code"] == "plan"
        second = Pc("Другий")
        held = await second.go("POST", "login", {"email": email, "password": PASSWORD})
        ask = await asked(pc)
        assert (await pc.go("POST", f"defense/{ask['id']}", {"ok": True, "number": held["number"]}, ok=False))["code"] == "device_limit"
        assert (await pc.go("POST", "invite", {}, ok=False))["code"] == "device_limit"
        # and past the program the rules say the same
        if not isinstance(fire, Fire):  # the phone's own client runs in Node; the rules are asked through a computer
            return
        mine = pc.state["fire"]
        now = {".sv": "timestamp"}
        for method, path, body in (("PUT", f"a/{acc}/devices/2", {"uid": "abcdefgh", "name": "x", "kind": "pc", "at": now}),
                                   ("PUT", f"a/{acc}/info/plan", "Ультра"), ("PUT", "admins/" + acc, True), ("GET", "who", None),
                                   ("PATCH", f"a/{acc}", {"items/" + "a" * 40: {"rev": 1, "size": 3, "d": "abc"}, "last": "a" * 40, "used": 3, "live/rev": 1})):
            with pytest.raises(Denied):
                await fire.db(method, path, mine, body)
        assert (await pc.go("POST", "tariff", {"plan": "Ультра"}, ok=False))["code"] == "denied"
    run(go())


@emulator
def test_admin_switches_own_tariff_and_blocks_others() -> None:
    async def go() -> None:
        boss, _, _ = await newcomer("Мій ПК")
        acc = boss.state["fire"]["acc"]
        other, mail, _ = await newcomer()
        theirs = other.state["fire"]["acc"]
        async with httpx.AsyncClient(trust_env=False, headers={"Authorization": "Bearer owner"}) as http:
            assert (await http.put(f"{BASE}/admins/{acc}.json", params={"ns": NS}, json=True)).status_code == 200
        assert (await boss.go("GET", "me"))["admin"]
        for plan, seats in (("Про", 1), ("Макс", 3), ("Ультра", 3)):
            me = await boss.go("POST", "tariff", {"plan": plan})
            assert me["plan"]["title"] == plan and me["plan"]["active"] and me["max_devices"] == seats
        assert not (await boss.go("POST", "tariff", {"plan": ""}))["plan"]["active"]
        # the admin's own page signs in as the person, not as a device
        address = (await boss.go("GET", "me"))["email"]
        async with httpx.AsyncClient(trust_env=False) as http:
            token = (await http.post(f"{AUTH}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword", params={"key": "k"}, json={"email": address, "password": PASSWORD, "returnSecureToken": True})).json()["idToken"]
            look, url = {"ns": NS, "auth": token}, f"{BASE}/a/{theirs}"
            assert (await http.get(f"{BASE}/who.json", params=look)).json()[theirs]["email"] == mail
            assert len(table((await http.get(f"{url}/devices.json", params=look)).json())) == 1
            assert (await http.get(f"{url}/profile.json", params=look)).status_code == 401
            assert (await http.patch(f"{url}/info.json", params=look, json={"frozen": True})).status_code == 200
            assert (await other.go("GET", "me", ok=False))["code"] == "frozen"
            assert (await http.patch(f"{url}/info.json", params=look, json={"frozen": False})).status_code == 200
            assert (await http.delete(f"{url}/devices/1.json", params=look)).status_code == 200
        assert (await other.go("GET", "me", ok=False))["code"] == "signed_out"
    run(go())


@emulator
def test_another_device_says_yes_instead_of_the_password() -> None:
    async def go() -> None:
        pc, email, _ = await newcomer()
        assert (await pc.go("POST", "confirm", {"what": "unlock"}, ok=False))["code"] == "alone"
        second = Pc("Другий")
        await let_in(pc, second, email)
        target = (await pc.go("GET", "me"))["devices"][1]["id"]
        # the device that is being removed cannot be the one that answers
        assert (await pc.go("POST", "confirm", {"what": "remove", "device": target}, ok=False))["code"] == "alone"

        async def answer(number_off: int) -> str:
            ask = await pc.go("POST", "confirm", {"what": "recovery"})
            found = None
            for _ in range(30):
                found = next((r for r in (await second.go("GET", "defense"))["requests"] if r["why"] == "confirm"), None)
                if found:
                    break
                await asyncio.sleep(.2)
            assert found and ask["number"] in found["choices"] and not (await pc.go("GET", "defense"))["requests"]
            await second.go("POST", f"defense/{found['id']}", {"ok": True, "number": ask["number"] + number_off})
            return ask["id"]

        wrong = await answer(1)
        assert (await pc.go("GET", f"confirm/{wrong}"))["status"] == "denied"
        assert (await pc.go("POST", "recovery", {"approval": wrong}, ok=False))["code"] == "confirm"
        yes = await answer(0)
        assert (await pc.go("GET", f"confirm/{yes}"))["status"] == "approved"
        assert (await pc.go("POST", "unlock", {"approval": yes}, ok=False))["code"] == "confirm"  # a yes to something else
        assert len((await pc.go("POST", "recovery", {"approval": yes}))["recovery"]) == 8
        assert (await pc.go("POST", "recovery", {"approval": yes}, ok=False))["code"] == "confirm"  # once
        assert (await pc.go("POST", "password/new", {"password": "не той пароль"}, ok=False))["code"] == "wrong"
        assert (await pc.go("POST", "password/new", {"password": PASSWORD}))["ok"]
        assert (await pc.go("POST", "forgot", {}))["ok"] and await letters(email, "PASSWORD_RESET")
    run(go())


def test_code_is_the_same_as_on_the_phone_page() -> None:
    """The value is made by `rolling` in web/fire.js; a change on one side only would lock people out."""
    assert rolling("a" * 40, 59934393) == "7QCJ4"
