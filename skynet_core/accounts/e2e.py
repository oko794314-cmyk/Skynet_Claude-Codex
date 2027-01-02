"""Encryption for the Firebase base. Google stores the data, so it is closed before it leaves the device.

The account key is made on the first device and lives only on trusted devices. A new device gets it closed for that device
alone (ECDH), when a trusted one says yes, or opens it with a recovery code. The phone page does the same in `web/fire.js`.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import secrets
import zlib
from typing import Any

from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.hkdf import HKDF

MAX_UNPACKED = 40_000_000


def b64(raw: bytes) -> str:
    return base64.b64encode(raw).decode()


def unb64(text: str) -> bytes:
    return base64.b64decode(text)


def derive(key: bytes, info: str, salt: bytes = b"") -> bytes:
    return HKDF(hashes.SHA256(), 32, salt, info.encode()).derive(key)


class Keys:
    """Everything that one account key opens."""

    def __init__(self, account: str, key: bytes) -> None:
        self.account, self.key = account, key
        self._aes, self._mac = AESGCM(derive(key, "skynet/data")), derive(key, "skynet/names")

    def seal(self, value: Any, where: str, pack: bool = False) -> str:
        """`where` ties the text to its place, so it cannot be moved to another one."""
        raw, nonce = json.dumps(value, ensure_ascii=False).encode(errors="replace"), secrets.token_bytes(12)
        return b64(nonce + self._aes.encrypt(nonce, zlib.compress(raw) if pack else raw, f"{self.account}/{where}".encode()))

    def open(self, text: str, where: str, pack: bool = False) -> Any:
        blob = unb64(text)
        raw = self._aes.decrypt(blob[:12], blob[12:], f"{self.account}/{where}".encode())
        if pack:
            unpack = zlib.decompressobj()
            raw = unpack.decompress(raw, MAX_UNPACKED)
            if unpack.unconsumed_tail:
                raise ValueError("too big")
        return json.loads(raw)

    def name(self, kind: str, item: str) -> str:
        """What an item is called in the base: says nothing, but is the same on every device."""
        return hmac.new(self._mac, f"{kind}\0{item}".encode(), hashlib.sha256).hexdigest()[:40]


# --- a message that only the owner of one key pair can open ------------------


def new_pair() -> tuple[str, str]:
    """(private, public), both as text."""
    key = ec.generate_private_key(ec.SECP256R1())
    private = key.private_bytes(serialization.Encoding.DER, serialization.PrivateFormat.PKCS8, serialization.NoEncryption())
    return b64(private), b64(_point(key.public_key()))


def _point(key: ec.EllipticCurvePublicKey) -> bytes:
    return key.public_bytes(serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint)


def box_seal(public: str, value: Any) -> str:
    theirs, mine = unb64(public), ec.generate_private_key(ec.SECP256R1())
    point, nonce = _point(mine.public_key()), secrets.token_bytes(12)
    shared = mine.exchange(ec.ECDH(), ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), theirs))
    return b64(point + nonce + AESGCM(derive(shared, "skynet/box", point + theirs)).encrypt(nonce, json.dumps(value, ensure_ascii=False).encode(), None))


def box_open(private: str, text: str) -> Any:
    key, blob = serialization.load_der_private_key(unb64(private), None), unb64(text)
    assert isinstance(key, ec.EllipticCurvePrivateKey)
    point, nonce = blob[:65], blob[65:77]
    shared = key.exchange(ec.ECDH(), ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), point))
    return json.loads(AESGCM(derive(shared, "skynet/box", point + _point(key.public_key()))).decrypt(nonce, blob[77:], None))


# --- codes -------------------------------------------------------------------


def recovery_parts(account: str, code: str) -> tuple[str, bytes]:
    """The name under which the closed account key lies, and what opens it. Slow on purpose."""
    raw = hashlib.scrypt(code.encode(), salt=f"skynet/recovery/{account}".encode(), n=2**15, r=8, p=1, maxmem=2**26, dklen=48)
    return raw[:16].hex(), raw[16:]


def recovery_seal(account: str, code: str, key: bytes) -> tuple[str, str]:
    name, lock = recovery_parts(account, code)
    nonce = secrets.token_bytes(12)
    return name, b64(nonce + AESGCM(lock).encrypt(nonce, key, account.encode()))


def recovery_open(account: str, lock: bytes, text: str) -> bytes:
    blob = unb64(text)
    return AESGCM(lock).decrypt(blob[:12], blob[12:], account.encode())


def invite_name(code: str) -> str:
    return hashlib.sha256(f"skynet/invite/{code}".encode()).hexdigest()[:40]
