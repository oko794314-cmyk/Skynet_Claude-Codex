"""Everything secret in the account base goes through here.

Passwords and recovery codes: scrypt. Session tokens and one-time codes: HMAC, so the base holds no usable value.
Data that must be read back (e-mail, name, picture, chats): AES-256-GCM. The master key lives outside the base.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import os
import secrets
import sys
from pathlib import Path

from cryptography.hazmat.primitives.ciphers.aead import AESGCM

SCRYPT = {"n": 2**15, "r": 8, "p": 3, "maxmem": 2**27, "dklen": 32}
ALPHABET = "23456789BCDFGHJKMNPQRTVWXY"  # no look-alikes and no vowels: codes are read aloud and typed by hand


class Vault:
    def __init__(self, master: bytes) -> None:
        if len(master) != 32:
            raise ValueError("Ключ бази акаунтів має бути 32 байти")
        self._mac = hmac.new(master, b"skynet/index", hashlib.sha256).digest()
        self._aes = AESGCM(hmac.new(master, b"skynet/data", hashlib.sha256).digest())

    def index(self, kind: str, value: str) -> str:
        """A stable fingerprint: lets the base find a row without knowing the value."""
        return hmac.new(self._mac, f"{kind}\0{value}".encode(), hashlib.sha256).hexdigest()

    def seal(self, text: str, where: str) -> bytes:
        """`where` ties the ciphertext to its row, so it cannot be moved to another account."""
        nonce = secrets.token_bytes(12)
        return nonce + self._aes.encrypt(nonce, text.encode(), where.encode())

    def open(self, blob: bytes, where: str) -> str:
        return self._aes.decrypt(blob[:12], blob[12:], where.encode()).decode()

    def rolling(self, secret: str, step: int, length: int = 5) -> str:
        """The Skynet Defense code for one time step."""
        raw = hmac.new(secret.encode(), step.to_bytes(8, "big"), hashlib.sha256).digest()
        n = int.from_bytes(raw[:16], "big")
        out = ""
        for _ in range(length):
            n, i = divmod(n, len(ALPHABET))
            out += ALPHABET[i]
        return out


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    key = hashlib.scrypt(password.encode(), salt=salt, **SCRYPT)
    return base64.b64encode(salt).decode() + "$" + base64.b64encode(key).decode()


def check_password(password: str, stored: str) -> bool:
    salt, key = (base64.b64decode(x) for x in stored.split("$"))
    return hmac.compare_digest(hashlib.scrypt(password.encode(), salt=salt, **SCRYPT), key)


def random_code(length: int) -> str:
    return "".join(secrets.choice(ALPHABET) for _ in range(length))


def clean_code(text: str) -> str:
    return "".join(c for c in text.upper() if c.isalnum())


# --- secrets on disk ---------------------------------------------------------


def _dpapi(data: bytes, protect: bool) -> bytes:  # pragma: no cover - Windows only
    """Windows ties the file to this Windows user: copied to another computer it cannot be read."""
    import ctypes
    from ctypes import wintypes

    class Blob(ctypes.Structure):
        _fields_ = [("size", wintypes.DWORD), ("data", ctypes.POINTER(ctypes.c_char))]

    buf = ctypes.create_string_buffer(data, len(data))
    src, out = Blob(len(data), ctypes.cast(buf, ctypes.POINTER(ctypes.c_char))), Blob()
    crypt32 = ctypes.WinDLL("crypt32", use_last_error=True)
    call = crypt32.CryptProtectData if protect else crypt32.CryptUnprotectData
    if not call(ctypes.byref(src), None, None, None, None, 1, ctypes.byref(out)):  # 1 = never show a prompt
        raise OSError(ctypes.get_last_error(), "Windows не змогла відкрити захищений файл Скайнета")
    try:
        return ctypes.string_at(out.data, out.size)
    finally:
        free = ctypes.WinDLL("kernel32").LocalFree
        free.argtypes = [ctypes.c_void_p]
        free(ctypes.cast(out.data, ctypes.c_void_p))


def write_secret(path: Path, data: bytes) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    if sys.platform == "win32":
        data = _dpapi(data, True)
    tmp = path.with_name(path.name + ".tmp")
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "wb") as f:
        f.write(data)
    os.replace(tmp, path)


def read_secret(path: Path) -> bytes | None:
    if not path.exists():
        return None
    data = path.read_bytes()
    return _dpapi(data, False) if sys.platform == "win32" else data


def master_key(folder: Path | None) -> bytes:
    """From SKYNET_ACCOUNTS_KEY (base64, for a hosted server), otherwise a protected file created on the first start."""
    env = os.environ.get("SKYNET_ACCOUNTS_KEY", "").strip()
    if env:
        return base64.b64decode(env)
    if folder is None:
        return secrets.token_bytes(32)
    path = folder / "accounts.key"
    key = read_secret(path)
    if key is None:
        if (folder / "accounts.db").exists():
            raise RuntimeError(f"База акаунтів є, а ключа {path} немає. Без нього дані не відкрити: поверни файл ключа.")
        key = secrets.token_bytes(32)
        write_secret(path, key)
    return key
