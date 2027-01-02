"""Keys and sign-ins of plugins: one file that only this Windows user can open, never .env and never the process
environment, so a command the agent runs, or another plugin, cannot read them."""

from __future__ import annotations

import json
import secrets
from pathlib import Path
from typing import Any

from ..accounts.crypto import read_secret, write_secret


class Vault:
    def __init__(self, folder: Path | None):
        self.folder = folder
        self.data: dict[str, dict[str, str]] = {}
        self.broken = ""
        if folder is not None:
            try:
                raw = read_secret(folder / "keys.bin")
                self.data = json.loads(raw) if raw else {}
            except (OSError, ValueError) as e:  # another Windows user's file: the person signs in again
                self.broken = str(e)

    def _save(self) -> None:
        if self.folder is not None:
            write_secret(self.folder / "keys.bin", json.dumps(self.data, ensure_ascii=False).encode())

    def get(self, pid: str, name: str) -> str:
        return self.data.get(pid, {}).get(name, "")

    def all(self, pid: str) -> dict[str, str]:
        return dict(self.data.get(pid, {}))

    def set(self, pid: str, values: dict[str, str]) -> None:
        mine = self.data.setdefault(pid, {})
        for k, v in values.items():
            if v:
                mine[k] = v
            else:
                mine.pop(k, None)
        self._save()

    def forget(self, pid: str) -> None:
        if self.data.pop(pid, None) is not None:
            self._save()

    def mask(self, pid: str, value: Any, hide: set[str]) -> Any:
        """A server that echoes its key back must not hand it to the model."""
        known = [v for k, v in self.data.get(pid, {}).items() if k in hide and len(v) >= 6]
        if not known:
            return value
        if isinstance(value, str):
            for s in known:
                value = value.replace(s, "[приховано]")
            return value
        if isinstance(value, dict):
            return {k: self.mask(pid, v, hide) if k != "image" else v for k, v in value.items()}
        if isinstance(value, list):
            return [self.mask(pid, v, hide) for v in value]
        return value

    def oauth_store(self, pid: str) -> Any:
        """Where the MCP library keeps this plugin's tokens: its own encrypted file, the key for it is kept here."""
        from mcp.client.oauth import FileOAuthStore, InMemoryOAuthStore

        if self.folder is None:
            return InMemoryOAuthStore()
        key = self.get("_oauth", "key")
        if not key:
            key = secrets.token_hex(32)
            self.set("_oauth", {"key": key})
        return FileOAuthStore(self.folder / pid, encryption_key=key)

    def forget_oauth(self, pid: str) -> None:
        if self.folder is not None and (self.folder / pid).is_dir():
            for f in (self.folder / pid).glob("oauth.sqlite3*"):
                f.unlink(missing_ok=True)
