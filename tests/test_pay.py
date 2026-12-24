"""Tariffs: the hardware key of a computer, and buying through the real pay desk (deploy/pay/worker.js) with a made-up bank.
The second half needs Node and the Firebase emulator, see test_fire.py."""

from __future__ import annotations

import asyncio
import base64
import hashlib
import json
import shutil

import httpx
import pytest
import test_fire as base
import test_phone_fire as phones
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.asymmetric.utils import Prehashed, decode_dss_signature
from cryptography.hazmat.primitives.serialization import load_der_public_key

from skynet_core.accounts import fire
from skynet_core.accounts.hardware import Hardware


class Chip:
    """What the TPM does, without the TPM."""

    def __init__(self) -> None:
        self.key = ec.generate_private_key(ec.SECP256R1())

    def public(self) -> bytes:
        n = self.key.public_key().public_numbers()
        return n.x.to_bytes(32, "big") + n.y.to_bytes(32, "big")

    def sign(self, digest: bytes) -> bytes:
        r, s = decode_dss_signature(self.key.sign(digest, ec.ECDSA(Prehashed(hashes.SHA256()))))
        return r.to_bytes(32, "big") + s.to_bytes(32, "big")


def test_hardware_signs_and_keeps_its_id() -> None:
    chip = Chip()
    hw = Hardware([("tpm", lambda: chip)])
    said, about = hw.prove("skynet|subscribe|acc|", 17), hw.about()
    der = base64.b64decode(said["pub"])
    load_der_public_key(der).verify(base64.b64decode(said["sig"]), b"skynet|subscribe|acc|17", ec.ECDSA(hashes.SHA256()))
    assert about == {"id": hashlib.sha256(der).hexdigest()[:32], "kind": "tpm"} == Hardware([("tpm", lambda: chip)]).about()


def test_without_a_chip_windows_keeps_the_key() -> None:
    def none() -> Chip:
        raise OSError("no TPM")

    class Mute(Chip):
        def sign(self, digest: bytes) -> bytes:
            raise OSError("cannot sign")
    assert Hardware([("tpm", none), ("soft", Chip)]).about()["kind"] == "soft"
    assert Hardware([("tpm", Mute), ("soft", Chip)]).about()["kind"] == "soft"
    nothing = Hardware([("tpm", none)])
    assert nothing.about() == {"id": "", "kind": ""} and nothing.prove("x", 1) is None


@base.emulator
@pytest.mark.skipif(not shutil.which("node"), reason="needs Node")
@pytest.mark.parametrize("device", [base.Pc, phones.Phone], ids=["computer", "phone"])
def test_buying_and_stopping(device, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(fire, "HARDWARE", Hardware([("tpm", Chip)]))
    monkeypatch.setattr(base, "Pc", device)

    async def go() -> None:
        desk = await asyncio.create_subprocess_exec("node", str(base.ROOT / "deploy/pay/desk.mjs"), stdout=asyncio.subprocess.PIPE)
        try:
            address = (await desk.stdout.readline()).decode().strip()
            monkeypatch.setattr(fire.Fire, "pay", address)
            monkeypatch.setattr(phones, "PAY", address)
            pc, _, me = await base.newcomer()
            assert me["me"]["plan"]["active"] is False
            shown = await pc.go("GET", "plans")
            assert shown["open"] and shown["sub"] is None and not shown.get("problem") and len(shown["device"]["id"]) == 32
            bought = await pc.go("POST", "buy", {"plan": "max"})
            assert (await pc.go("GET", "me"))["plan"]["active"] is False  # an opened page is not a payment
            async with httpx.AsyncClient(trust_env=False) as bank:
                assert (await bank.post(bought["url"])).status_code == 200
            assert (await pc.go("GET", "me"))["plan"]["title"] == "Макс"
            sub = (await pc.go("GET", "plans"))["sub"]
            assert sub["plan"] == "max" and sub["amount"] == shown["plans"]["max"]["amount"]
            assert (await pc.go("POST", "buy", {"plan": "max"}, ok=False))["code"] == "have"
            assert (await pc.go("POST", "unsubscribe", {}))["until"] == sub["next"]
            assert (await pc.go("GET", "plans"))["sub"] is None and (await pc.go("GET", "me"))["plan"]["active"]
        finally:
            desk.kill()
            if getattr(pc, "node", None):
                pc.node.kill()
    base.run(go())


@base.emulator
def test_nothing_is_sold_yet() -> None:
    async def go() -> None:
        pc, _, _ = await base.newcomer()
        assert (await pc.go("GET", "plans"))["open"] is False
        assert (await pc.go("POST", "buy", {"plan": "max"}, ok=False))["code"] == "closed"
    base.run(go())
    assert "pay" not in json.loads((base.ROOT / "skynet_core/accounts/home.json").read_text(encoding="utf-8"))
