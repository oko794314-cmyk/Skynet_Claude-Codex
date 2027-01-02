"""The phone has its own Firebase client in JavaScript (mobile/web/phone/fire.js). It goes through the computer's tests
from test_fire.py, both alone and together with computers: a difference in encryption or rules would lock people out.
Needs Node and the Firebase emulator, see test_fire.py."""

from __future__ import annotations

import asyncio
import json
import secrets
import shutil
import time
from types import SimpleNamespace

import pytest
import test_fire as base

ROOT = base.ROOT
pytestmark = pytest.mark.skipif(not shutil.which("node") or not base.up(), reason="needs Node and the Firebase emulator")
Computer = base.Pc
PAY = ""  # the pay desk, see test_pay.py


class Phone:
    number = ""  # what Android gives this app on this phone

    def __init__(self, name: str) -> None:
        self.dev = {"name": name, "kind": "phone"}
        self.state: dict = {"fire": {}}
        self.fire = SimpleNamespace(now=time.time)
        self.node: asyncio.subprocess.Process | None = None
        self.waiting: dict[int, asyncio.Future] = {}

    async def _start(self) -> None:
        config = {"apiKey": "k", "databaseURL": f"{base.BASE}?ns={base.NS}", "emulator": base.AUTH, "device": self.number, "pay": PAY}
        self.node = await asyncio.create_subprocess_exec("node", str(ROOT / "mobile/check/device.mjs"), "http://127.0.0.1:5005", json.dumps(config),
                                                         stdin=asyncio.subprocess.PIPE, stdout=asyncio.subprocess.PIPE, limit=2**24)
        self.reader = asyncio.create_task(self._read())

    async def _read(self) -> None:
        try:
            while line := await self.node.stdout.readline():
                said = json.loads(line)
                self.state = said["state"]
                self.waiting.pop(said["i"]).set_result((said["status"], said["data"]))
        finally:
            if self.node.returncode is None:
                self.node.kill()

    async def go(self, method: str, path: str, body: dict | None = None, query: str = "", ok: bool = True) -> dict:
        if not self.node:
            await self._start()
        if path in ("register", "login", "claim", "by-letter"):
            body = {**(body or {}), "device": self.dev}
        i = id(answer := asyncio.get_running_loop().create_future())
        self.waiting[i] = answer
        self.node.stdin.write((json.dumps({"i": i, "method": method, "path": path + (query and f"?{query}"), "body": body}) + "\n").encode())
        status, data = await asyncio.wait_for(answer, 45)
        assert (status == 200) is ok, data
        if path == "invite" and method == "POST" and ok:
            data["qr"] = "<svg"  # drawn by Android
        return data if ok else data["error"]


@pytest.fixture(params=["phones", "phonefirst", "pcfirst"])
def mix(request: pytest.FixtureRequest, monkeypatch: pytest.MonkeyPatch) -> None:
    made = []

    def device(name: str) -> Phone | Computer:
        made.append(name)
        phone = request.param == "phones" or (len(made) % 2 == 1) == (request.param == "phonefirst")
        return (Phone if phone else Computer)(name)
    monkeypatch.setattr(base, "Pc", device)


@pytest.mark.parametrize("scenario", [base.test_password_is_enough_when_no_device_is_left, base.test_the_only_device_is_lost, base.test_closed_in_the_middle_of_signing_up, base.test_old_rules_still_let_in_by_a_letter, base.test_account_from_start_to_deletion, base.test_defense_code_signs_in_once, base.test_recovery_code_password_and_wrong_number,
                                      base.test_invite_by_qr, base.test_a_scanned_code_waits_for_the_answer, base.test_sync_between_devices, base.test_full_account_is_told_so,
                                      base.test_pro_is_one_device_without_sync, base.test_admin_switches_own_tariff_and_blocks_others, base.test_password_asks_the_other_device, base.test_another_device_says_yes_instead_of_the_password], ids=lambda f: f.__name__[5:])
def test_phone(mix: None, scenario) -> None:
    scenario()


@base.emulator
def test_the_same_phone_after_a_new_install(monkeypatch: pytest.MonkeyPatch) -> None:
    async def go() -> None:
        first = Phone("Телефон")
        first.number = "a1b2c3d4e5f60718"
        email = f"{secrets.token_hex(6)}@example.com"
        who = {"email": email, "password": base.PASSWORD}
        await first.go("POST", "register", {**who, "name": "Світ"})
        await asyncio.sleep(4)
        again = Phone("Телефон")
        again.number = first.number
        me = (await again.go("POST", "login", who))["me"]
        assert me["profile"]["name"] == "Світ" and len(me["devices"]) == 1 and me["recovery_left"] == 8
        await asyncio.sleep(4)
        # somebody else's phone with the same password still waits for a «yes»
        other = Phone("Телефон")
        other.number = "ffffffffffffffff"
        assert (await other.go("POST", "login", who))["pending"]
        # a phone that was taken out does not come back this way
        pc = Computer("ПК")
        await base.let_in(again, pc, email)
        gone = next(d["id"] for d in (await pc.go("GET", "me"))["devices"] if d["kind"] == "phone")
        assert (await pc.go("POST", f"devices/{gone}/remove", {"password": base.PASSWORD}))["recovery_left"] == 8
        third = Phone("Телефон")
        third.number = first.number
        assert (await third.go("POST", "login", who))["pending"]
    base.run(go())


@base.emulator
def test_the_same_phone_after_a_forgotten_password() -> None:
    async def go() -> None:
        first = Phone("Телефон")
        first.number = "a1b2c3d4e5f60718"
        email = f"{secrets.token_hex(6)}@example.com"
        await first.go("POST", "register", {"email": email, "password": base.PASSWORD, "name": "Світ"})
        await asyncio.sleep(4)
        again = first
        # it left and forgot its password: the letter and this very phone are enough
        await again.go("POST", "logout")
        await again.go("POST", "mail-code", {"email": email})
        code = (await base.letters(email, "PASSWORD_RESET"))[-1]["oobCode"]
        async with base.httpx.AsyncClient(trust_env=False) as http:
            await http.post(f"{base.AUTH}/identitytoolkit.googleapis.com/v1/accounts:resetPassword", params={"key": "k"}, json={"oobCode": code, "newPassword": "зовсім інша 77"})
        who = {"email": email, "password": "зовсім інша 77"}
        again = Phone("Телефон")
        again.number = first.number
        assert (await again.go("POST", "login", who))["me"]["profile"]["name"] == "Світ"
    base.run(go())
