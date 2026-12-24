"""The identity of this computer: a key born inside the TPM chip on the motherboard, which never gives the private half out.

Its id is a print of the public half. A serial number of the motherboard can be read and pretended by any program; here the
chip has to sign, so a copy of Skynet's files on another computer cannot answer for this one. Without a TPM the key is kept
by Windows itself (`soft`), which is weaker. The key belongs to the Windows user and survives a reinstall of Skynet, but not
a cleared TPM or a reinstalled Windows: then the computer simply gets a new id. Nothing is encrypted with it, so nothing is lost.
"""

from __future__ import annotations

import base64
import hashlib
import sys
import threading
from typing import Any

from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.asymmetric.utils import encode_dss_signature
from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat

NAME = "SkyNet device"
STORES = (("tpm", "Microsoft Platform Crypto Provider"), ("soft", "Microsoft Software Key Storage Provider"))
SILENT = 0x40
MISSING = {0x80090016, 0x80090011}  # NTE_BAD_KEYSET, NTE_NOT_FOUND


class Ncrypt:  # pragma: no cover - Windows only
    """One key in one of the key stores of Windows (CNG)."""

    def __init__(self, provider: str) -> None:
        import ctypes

        self.c, self.dll = ctypes, ctypes.WinDLL("ncrypt")
        for name in ("NCryptOpenStorageProvider", "NCryptOpenKey", "NCryptCreatePersistedKey", "NCryptFinalizeKey", "NCryptExportKey", "NCryptSignHash", "NCryptFreeObject"):
            getattr(self.dll, name).restype = ctypes.c_uint32  # SECURITY_STATUS, compared as unsigned
        store, self.key = ctypes.c_void_p(), ctypes.c_void_p()
        self.check(self.dll.NCryptOpenStorageProvider(ctypes.byref(store), ctypes.c_wchar_p(provider), 0))
        try:
            status = self.dll.NCryptOpenKey(store, ctypes.byref(self.key), ctypes.c_wchar_p(NAME), 0, SILENT)
            if status in MISSING:
                self.check(self.dll.NCryptCreatePersistedKey(store, ctypes.byref(self.key), ctypes.c_wchar_p("ECDSA_P256"), ctypes.c_wchar_p(NAME), 0, 0))
                self.check(self.dll.NCryptFinalizeKey(self.key, SILENT))  # not exportable: that is the default
            else:
                self.check(status)
        finally:
            self.dll.NCryptFreeObject(store)

    @staticmethod
    def check(status: int) -> None:
        if status:
            raise OSError(f"CNG 0x{status:08x}")

    def public(self) -> bytes:
        """X and Y, 32 bytes each."""
        out, size = self.c.create_string_buffer(256), self.c.c_uint32()
        self.check(self.dll.NCryptExportKey(self.key, None, self.c.c_wchar_p("ECCPUBLICBLOB"), None, out, 256, self.c.byref(size), SILENT))
        if size.value != 72:  # magic, length, X, Y
            raise OSError("CNG gave an unknown key")
        return out.raw[8:72]

    def sign(self, digest: bytes) -> bytes:
        out, size = self.c.create_string_buffer(256), self.c.c_uint32()
        self.check(self.dll.NCryptSignHash(self.key, None, digest, len(digest), out, 256, self.c.byref(size), SILENT))
        return out.raw[:size.value]


class Hardware:
    def __init__(self, stores: Any = None) -> None:
        self.kind, self.chip, self.lock = "", None, threading.Lock()
        self.stores = stores if stores is not None else [(kind, lambda p=p: Ncrypt(p)) for kind, p in STORES] if sys.platform == "win32" else []

    def _open(self) -> Any:
        if self.chip is None:
            for kind, make in self.stores:
                try:
                    chip = make()
                    self.der = ec.EllipticCurvePublicNumbers(int.from_bytes(chip.public()[:32], "big"), int.from_bytes(chip.public()[32:], "big"), ec.SECP256R1()
                                                             ).public_key().public_bytes(Encoding.DER, PublicFormat.SubjectPublicKeyInfo)
                    chip.sign(hashlib.sha256(b"skynet").digest())  # a chip that cannot sign is of no use: the next store then
                    self.kind, self.chip = kind, chip
                    break
                except (OSError, ValueError):
                    continue
            else:
                self.chip = False
        return self.chip

    def about(self) -> dict[str, str]:
        with self.lock:
            return {"id": hashlib.sha256(self.der).hexdigest()[:32], "kind": self.kind} if self._open() else {"id": "", "kind": ""}

    def prove(self, text: str, at: int) -> dict[str, Any] | None:
        """`text` and the moment, signed by the chip. None: this computer has nothing to sign with."""
        with self.lock:
            if not self._open():
                return None
            try:
                raw = self.chip.sign(hashlib.sha256(f"{text}{at}".encode()).digest())
            except OSError:
                return None
        sig = encode_dss_signature(int.from_bytes(raw[:32], "big"), int.from_bytes(raw[32:], "big"))
        return {"pub": base64.b64encode(self.der).decode(), "sig": base64.b64encode(sig).decode(), "at": at, "kind": self.kind}


HARDWARE = Hardware()
