"""API keys of the Skynet provider (the Qwen on the laptop, OpenAI-compatible).

Only the SHA-256 of each key is stored, never the key itself: a key is shown once, when it is made.

  C:\\AI\\provider\\keys.json   keys: name, hash, short prefix, limits, made/revoked time (written by keys.py)
  C:\\AI\\provider\\usage.json  requests and tokens per key per day (written by the gateway)
  C:\\AI\\gateway-token.txt    the old single tunnel token: still accepted as the key "старий-токен"
                               until `keys.py revoke старий-токен`

Standard library only (the gateway runs on the laptop's plain Python).
"""
from __future__ import annotations

import hashlib
import hmac
import json
import os
import re
import secrets
import threading
import time
from pathlib import Path

AI = Path(os.environ.get("SKYNET_AI_DIR") or r"C:\AI")
HOME = Path(os.environ.get("SKYNET_PROVIDER_HOME") or AI / "provider")
KEYS_FILE = HOME / "keys.json"
USAGE_FILE = HOME / "usage.json"
LEGACY_FILE = AI / "gateway-token.txt"
LEGACY_NAME = "старий-токен"
PREFIX = "sk-skynet-"
# 0 = no limit. Tokens are not capped by default: one agent step with tools and a screenshot is ~3-5K tokens.
DEFAULT_LIMITS = {"rpm": 30, "daily_requests": 5000, "daily_tokens": 0}
NAME_RE = re.compile(r"^[\w.-]{1,40}$", re.U)


def now_iso() -> str:
    return time.strftime("%Y-%m-%d %H:%M:%S")


def today() -> str:
    return time.strftime("%Y-%m-%d")


def digest(key: str) -> str:
    return hashlib.sha256(key.strip().encode("utf-8")).hexdigest()


def read_json(path: Path, default):
    try:
        data = json.loads(path.read_text("utf-8-sig"))
        return data if isinstance(data, type(default)) else default
    except (OSError, ValueError):
        return default


def write_json(path: Path, data) -> None:
    """Atomic: a crash never leaves half a file, and the gateway never reads one."""
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(path.name + ".tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False, indent=1), "utf-8")
    os.replace(tmp, path)


def read_first(path: Path) -> str:
    try:
        for line in path.read_text("utf-8-sig").splitlines():
            if line.strip() and not line.startswith("#"):
                return line.strip()
    except OSError:
        pass
    return ""


# ---------------------------------------------------------------- managing keys (keys.py)
def load() -> dict:
    store = read_json(KEYS_FILE, {})
    store.setdefault("keys", [])
    store.setdefault("legacy_off", False)
    return store


def find(store: dict, name: str) -> dict | None:
    return next((k for k in store["keys"] if k["name"].lower() == name.lower()), None)


def new_key(name: str, rpm: int | None = None, daily_requests: int | None = None,
            daily_tokens: int | None = None, note: str = "") -> str:
    """Makes a key and returns it. It is shown only now: keys.json keeps just its hash."""
    name = name.strip()
    if not NAME_RE.match(name) or name.lower() == LEGACY_NAME:
        raise ValueError("назва: до 40 літер, цифр, '-', '_' або '.', без пробілів (напр. pc-home)")
    store = load()
    old = find(store, name)
    if old and not old.get("revoked"):
        raise ValueError(f"ключ «{name}» уже є. Відклич його (revoke {name}) або дай іншу назву")
    key = PREFIX + secrets.token_urlsafe(30)
    limits = dict(DEFAULT_LIMITS)
    for k, v in (("rpm", rpm), ("daily_requests", daily_requests), ("daily_tokens", daily_tokens)):
        if v is not None:
            limits[k] = max(0, int(v))  # 0 = no limit
    entry = {"name": name, "hash": digest(key), "prefix": key[: len(PREFIX) + 4] + "…", "made": now_iso(),
             "revoked": None, "limits": limits, "note": note}
    store["keys"] = [k for k in store["keys"] if k is not old] + [entry]
    write_json(KEYS_FILE, store)
    return key


def revoke(name: str) -> bool:
    store = load()
    if name.lower() == LEGACY_NAME:
        changed = not store["legacy_off"]
        store["legacy_off"] = True
        write_json(KEYS_FILE, store)
        return changed
    k = find(store, name)
    if not k or k.get("revoked"):
        return False
    k["revoked"] = now_iso()
    write_json(KEYS_FILE, store)
    return True


def set_limits(name: str, **limits) -> dict:
    store = load()
    k = find(store, name)
    if not k:
        raise ValueError(f"немає ключа «{name}»")
    for key, v in limits.items():
        if v is not None and key in DEFAULT_LIMITS:
            k.setdefault("limits", dict(DEFAULT_LIMITS))[key] = max(0, int(v))
    write_json(KEYS_FILE, store)
    return k["limits"]


def rows() -> list[dict]:
    """Every key with today's usage, for `keys.py list` (never the key itself)."""
    store, usage = load(), read_json(USAGE_FILE, {})
    out = []
    if LEGACY_FILE.exists():
        u = usage.get(LEGACY_NAME, {})
        out.append({"name": LEGACY_NAME, "prefix": "(gateway-token.txt)", "made": "", "limits": dict(DEFAULT_LIMITS),
                    "revoked": "так" if store["legacy_off"] else None, "today": u.get(today(), {}),
                    "last_used": u.get("last_used", "")})
    for k in store["keys"]:
        u = usage.get(k["name"], {})
        out.append({**{f: k.get(f) for f in ("name", "prefix", "made", "limits", "revoked")},
                    "today": u.get(today(), {}), "last_used": u.get("last_used", "")})
    return out


# ---------------------------------------------------------------- checking keys (gateway)
class Keys:
    """The gateway's live view: keys.json is re-read when it changes, so a revoke works at once."""

    def __init__(self) -> None:
        self.lock = threading.Lock()
        self.mtime = None
        self.by_hash: dict[str, dict] = {}
        self.legacy_hash = ""
        self.legacy_mtime = None
        self.hits: dict[str, list[float]] = {}
        self.usage = read_json(USAGE_FILE, {})
        self.dirty = False

    def _reload(self) -> None:
        try:
            m = KEYS_FILE.stat().st_mtime
        except OSError:
            m = None
        try:
            lm = LEGACY_FILE.stat().st_mtime
        except OSError:
            lm = None
        if m == self.mtime and lm == self.legacy_mtime:
            return
        store = load()
        self.by_hash = {k["hash"]: k for k in store["keys"] if k.get("hash")}
        tok = "" if store["legacy_off"] else read_first(LEGACY_FILE)
        self.legacy_hash = digest(tok) if tok else ""
        self.mtime, self.legacy_mtime = m, lm

    def check(self, key: str) -> tuple[dict | None, str]:
        """(key entry, "") when it may be used now, else (None or entry, reason in Ukrainian)."""
        key = (key or "").strip()
        if not key:
            return None, "потрібен API-ключ (Authorization: Bearer sk-skynet-…)"
        h = digest(key)
        with self.lock:
            self._reload()
            entry = self.by_hash.get(h)
            if entry is None and self.legacy_hash and hmac.compare_digest(h, self.legacy_hash):
                entry = {"name": LEGACY_NAME, "limits": dict(DEFAULT_LIMITS), "revoked": None}
            if entry is None:
                return None, "неправильний API-ключ"
            if entry.get("revoked"):
                return None, "цей API-ключ відкликано"
            lim = entry.get("limits") or DEFAULT_LIMITS
            name, t = entry["name"], time.time()
            hits = [x for x in self.hits.get(name, []) if x > t - 60]
            if lim.get("rpm") and len(hits) >= lim["rpm"]:
                self.hits[name] = hits
                return entry, f"ліміт ключа: {lim['rpm']} запитів за хвилину, зачекай трохи"
            day = self.usage.get(name, {}).get(today(), {})
            if lim.get("daily_requests") and day.get("requests", 0) >= lim["daily_requests"]:
                return entry, f"ліміт ключа на сьогодні: {lim['daily_requests']} запитів"
            if lim.get("daily_tokens") and day.get("tokens", 0) >= lim["daily_tokens"]:
                return entry, f"ліміт ключа на сьогодні: {lim['daily_tokens']} токенів"
            hits.append(t)
            self.hits[name] = hits
            return entry, ""

    def count(self, name: str, requests: int = 0, tokens: int = 0) -> None:
        with self.lock:
            u = self.usage.setdefault(name, {})
            d = u.setdefault(today(), {"requests": 0, "tokens": 0})
            d["requests"] = d.get("requests", 0) + requests
            d["tokens"] = d.get("tokens", 0) + tokens
            u["last_used"] = now_iso()
            for old in sorted(k for k in u if k[:2] == "20" and k != today())[:-30]:
                u.pop(old, None)  # keep 30 days
            self.dirty = True

    def today_of(self, name: str) -> dict:
        with self.lock:
            return dict(self.usage.get(name, {}).get(today(), {"requests": 0, "tokens": 0}))

    def flush(self) -> None:
        with self.lock:
            if not self.dirty:
                return
            data, self.dirty = json.loads(json.dumps(self.usage)), False
        try:
            write_json(USAGE_FILE, data)
        except OSError:
            self.dirty = True
