"""The account base (SQLite) and all its rules. No HTTP here: `server.py` only translates calls.

What a stolen copy of the file shows: random ids, dates, the tariff and device kinds. Everything else is hashed or
encrypted (see `crypto.py`), and the key is not in the file.
"""

from __future__ import annotations

import json
import re
import secrets
import sqlite3
import threading
import time
from contextlib import contextmanager
from pathlib import Path
from typing import Any, Iterator

from .crypto import Vault, check_password, clean_code, hash_password, master_key, random_code, rolling

MAX_DEVICES = 3
CODE_STEP = 30       # seconds a Defense code stays on screen
INVITE_TTL = 120     # seconds a QR lives
LOGIN_TTL = 180      # seconds a new device waits for a yes
MAIL_TTL = 600
RECOVERY_CODES = 8
FREE = "Безкоштовний"
KINDS = {"pc", "laptop", "phone", "web"}
SYNC_KINDS = {"chat", "notes", "note", "capsule", "setting", "task", "fact", "scenario"}
MAX_ITEM, MAX_ACCOUNT = 4_000_000, 100_000_000
MAX_PICTURE = 1_500_000

SCHEMA = """
create table if not exists accounts(id text primary key, email_idx text unique not null, email blob not null,
  email_ok integer not null default 0, password text not null, google_idx text unique, defense blob not null,
  profile blob not null, plan text not null default '', plan_until real not null default 0, frozen integer not null default 0,
  rev integer not null default 0, created real not null);
create table if not exists devices(id text primary key, account text not null references accounts(id) on delete cascade,
  token text unique not null, name blob not null, kind text not null, created real not null, seen real not null);
create index if not exists devices_account on devices(account);
create table if not exists known(hash text primary key, account text not null references accounts(id) on delete cascade,
  device text not null, created real not null);
create table if not exists recovery(account text not null references accounts(id) on delete cascade, hash text not null,
  used real, primary key(account, hash));
create table if not exists invites(id text primary key, account text not null references accounts(id) on delete cascade,
  hash text unique not null, expires real not null, status text not null);
create table if not exists logins(id text primary key, account text not null references accounts(id) on delete cascade,
  secret text not null, kind text not null, device text not null, name blob not null, number integer not null,
  choices text not null, created real not null, expires real not null, status text not null);
create table if not exists codes_used(account text not null references accounts(id) on delete cascade, step integer not null,
  primary key(account, step));
create table if not exists mail_codes(email_idx text primary key, hash text not null, expires real not null);
create table if not exists tickets(hash text primary key, data blob not null, expires real not null);
create table if not exists fails(key text not null, at real not null);
create index if not exists fails_key on fails(key, at);
create table if not exists events(id integer primary key autoincrement, account text not null references accounts(id) on delete cascade,
  at real not null, kind text not null, note blob not null);
create table if not exists items(account text not null references accounts(id) on delete cascade, kind text not null, id text not null,
  data blob, size integer not null, updated real not null, rev integer not null, primary key(account, kind, id));
create index if not exists items_rev on items(account, rev);
"""


class AccountError(Exception):
    def __init__(self, status: int, code: str, message: str, **extra: Any) -> None:
        super().__init__(message)
        self.status, self.code, self.message, self.extra = status, code, message, extra


def clean_email(email: str) -> str:
    email = str(email or "").strip().lower()
    if len(email) > 254 or not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s.]{2,}", email):
        raise AccountError(400, "email", "Перевір адресу пошти")
    return email


def clean_password(password: str) -> str:
    password = str(password or "")
    if len(password) < 8:
        raise AccountError(400, "password", "Пароль має бути від 8 символів")
    if len(password) > 200:
        raise AccountError(400, "password", "Пароль задовгий")
    if len(set(password)) < 5 or re.fullmatch(r"(?i)(password|qwerty|skynet|пароль|йцукен)?\d*", password):
        raise AccountError(400, "password", "Такий пароль легко вгадати. Візьми кілька слів або довшу фразу")
    return password


def clean_device(device: dict[str, Any] | None) -> tuple[str, str]:
    device = device or {}
    name = re.sub(r"[\x00-\x1f\u202a-\u202e\u2066-\u2069]", "", str(device.get("name") or "")).strip()[:40]
    kind = device.get("kind") if device.get("kind") in KINDS else "pc"
    return name or "Новий пристрій", str(kind)


def clean_profile(old: dict[str, Any], patch: dict[str, Any]) -> dict[str, Any]:
    picture = r"data:image/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+"
    out = dict(old)
    if "name" in patch:
        out["name"] = str(patch["name"] or "").strip()[:40]
    if "avatar" in patch:
        avatar = str(patch["avatar"] or "")
        if avatar and (len(avatar) > MAX_PICTURE or not re.fullmatch(picture, avatar)):
            raise AccountError(400, "picture", "Не вдалося зберегти фото: візьми менше зображення")
        out["avatar"] = avatar
    if "banner" in patch and not patch["banner"]:  # the person took it off
        out.pop("banner", None)
    elif "banner" in patch:
        banner = patch["banner"] if isinstance(patch["banner"], dict) else {}
        kind, value = banner.get("kind"), str(banner.get("value") or "")
        good = (kind == "image" and len(value) <= MAX_PICTURE and re.fullmatch(picture, value)) or (
            kind in ("gradient", "color") and len(value) < 600 and re.fullmatch(r"linear-gradient\([\w\s#%,.()\-]+\)", value)
            and "url" not in value)
        if not good:
            raise AccountError(400, "picture", "Не вдалося зберегти банер: візьми інше зображення")

        def number(key: str, low: float, high: float, default: float) -> float:
            try:
                return min(high, max(low, float(banner.get(key, default))))
            except (TypeError, ValueError):
                return default

        out["banner"] = {"kind": kind, "value": value, "x": number("x", 0, 100, 50), "y": number("y", 0, 100, 50),
                         "zoom": number("zoom", 100, 300, 100)}
    return out


class Accounts:
    def __init__(self, folder: Path | None, key: bytes | None = None) -> None:
        if folder is not None:
            folder.mkdir(parents=True, exist_ok=True)
        self.vault = Vault(key or master_key(folder))
        self.path = str(folder / "accounts.db") if folder else ""
        self.db = sqlite3.connect(self.path or ":memory:", check_same_thread=False, timeout=10)
        self.db.row_factory = sqlite3.Row
        self.lock = threading.RLock()
        self.depth = 0
        self.hashing = threading.BoundedSemaphore(4)  # each password check takes 32 MB: a flood must not eat the memory
        self.db.execute("pragma foreign_keys=on")
        self.db.execute("pragma secure_delete=on")
        self.db.executescript(SCHEMA)
        self._no_such = hash_password(secrets.token_hex(8))

    @staticmethod
    def now() -> float:
        return time.time()

    @contextmanager
    def tx(self) -> Iterator[sqlite3.Connection]:
        with self.lock:
            self.depth += 1
            try:
                yield self.db
            except BaseException:
                if self.depth == 1:
                    self.db.rollback()
                raise
            else:
                if self.depth == 1:
                    self.db.commit()
            finally:
                self.depth -= 1

    def one(self, sql: str, *args: Any) -> sqlite3.Row | None:
        with self.lock:
            return self.db.execute(sql, args).fetchone()

    def all(self, sql: str, *args: Any) -> list[sqlite3.Row]:
        with self.lock:
            return self.db.execute(sql, args).fetchall()

    # --- guessing protection -------------------------------------------
    def guard(self, key: str, limit: int, window: float) -> None:
        since = self.now() - window
        row = self.one("select count(*) n, min(at) first from fails where key=? and at>?", self.vault.index("fail", key), since)
        if row and row["n"] >= limit:
            wait = max(1, round((row["first"] - since) / 60))
            raise AccountError(429, "slow_down", f"Забагато спроб. Спробуй за {wait} хв")

    def fail(self, *keys: str) -> None:
        with self.tx() as db:
            db.execute("delete from fails where at<?", (self.now() - 86400,))
            db.executemany("insert into fails values(?,?)", [(self.vault.index("fail", k), self.now()) for k in keys])

    def verify(self, password: str, stored: str | None) -> bool:
        with self.hashing:
            ok = check_password(str(password or "")[:200], stored or self._no_such)  # same time for an unknown e-mail
        return ok and stored is not None

    def hashed(self, password: str) -> str:
        with self.hashing:
            return hash_password(clean_password(password))

    # --- small helpers --------------------------------------------------
    def note(self, account: str, kind: str, text: str = "") -> None:
        with self.tx() as db:
            db.execute("insert into events(account,at,kind,note) values(?,?,?,?)",
                       (account, self.now(), kind, self.vault.seal(text, account)))
            db.execute("delete from events where account=? and id not in (select id from events where account=? order by id desc limit 50)",
                       (account, account))

    def by_email(self, email: str) -> sqlite3.Row | None:
        return self.one("select * from accounts where email_idx=?", self.vault.index("email", email))

    def devices(self, account: str, current: str = "") -> list[dict[str, Any]]:
        return [{"id": d["id"], "name": self.vault.open(d["name"], account), "kind": d["kind"], "created": d["created"],
                 "seen": d["seen"], "current": d["id"] == current}
                for d in self.all("select * from devices where account=? order by created", account)]

    def _token_ok(self, account: str) -> None:
        row = self.one("select frozen from accounts where id=?", account)
        if not row or row["frozen"]:
            raise AccountError(403, "frozen", "Цей акаунт заблоковано")

    def _grant(self, account: str, name: str, kind: str, known: str = "", replace: str = "") -> dict[str, Any]:
        """Makes the device trusted. The only place where a device row appears, so the limit cannot be passed."""
        token, trust = secrets.token_urlsafe(32), secrets.token_urlsafe(32)
        with self.tx() as db:
            self._token_ok(account)
            if replace:
                self._drop(account, replace)
            if db.execute("select count(*) from devices where account=?", (account,)).fetchone()[0] >= MAX_DEVICES:
                raise self._full(account)
            device, now = secrets.token_hex(8), self.now()
            db.execute("insert into devices values(?,?,?,?,?,?,?)",
                       (device, account, self.vault.index("token", token), self.vault.seal(name, account), kind, now, now))
            if known:
                db.execute("delete from known where hash=? and account=?", (self.vault.index("known", known), account))
            db.execute("insert into known values(?,?,?,?)", (self.vault.index("known", trust), account, device, now))
            self.note(account, "device_added", name)
        return {"token": token, "known": trust, "me": self.me(account, device)}

    def _full(self, account: str) -> AccountError:
        return AccountError(409, "device_limit", f"На акаунті вже {MAX_DEVICES} пристрої. Прибери один, щоб додати новий",
                            devices=self.devices(account))

    def _drop(self, account: str, device: str) -> str:
        with self.tx() as db:
            row = db.execute("select name from devices where id=? and account=?", (device, account)).fetchone()
            if not row:
                raise AccountError(404, "device", "Такого пристрою вже немає")
            db.execute("delete from devices where id=? and account=?", (device, account))
            db.execute("delete from known where device=? and account=?", (device, account))
            return self.vault.open(row["name"], account)

    # --- registration ---------------------------------------------------
    def mail_code(self, email: str) -> str:
        """A six-digit code to send to this address."""
        email = clean_email(email)
        self.guard("mail:" + email, 4, 900)
        self.fail("mail:" + email)
        code, idx = f"{secrets.randbelow(10**6):06d}", self.vault.index("email", email)
        with self.tx() as db:
            db.execute("insert or replace into mail_codes values(?,?,?)",
                       (idx, self.vault.index("mail:" + idx, code), self.now() + MAIL_TTL))
        return code

    def _mail_ok(self, email: str, code: str) -> None:
        idx = self.vault.index("email", email)
        self.guard("mailtry:" + email, 6, 900)
        with self.tx() as db:
            hit = db.execute("delete from mail_codes where email_idx=? and hash=? and expires>? returning 1",
                             (idx, self.vault.index("mail:" + idx, clean_code(str(code))), self.now())).fetchone()
        if not hit:
            self.fail("mailtry:" + email)
            raise AccountError(400, "mail_code", "Код із листа не підійшов")

    def register(self, email: str, password: str, name: str, device: dict[str, Any] | None, *, mail_code: str | None = None,
                 google: dict[str, str] | None = None, profile: dict[str, Any] | None = None) -> dict[str, Any]:
        """`mail_code` is None when the server cannot send mail: the address then stays marked as not confirmed."""
        email = clean_email(google["email"] if google else email)
        hashed = self.hashed(password)
        if self.by_email(email):
            raise AccountError(409, "exists", "Акаунт із цією поштою вже є. Увійди в нього")
        if mail_code is not None and not google:
            self._mail_ok(email, mail_code)
        account = secrets.token_hex(12)
        data = clean_profile({"name": "", "avatar": ""}, {**(profile or {}), "name": name})
        with self.tx() as db:
            try:
                db.execute("insert into accounts(id,email_idx,email,email_ok,password,google_idx,defense,profile,created) values(?,?,?,?,?,?,?,?,?)",
                           (account, self.vault.index("email", email), self.vault.seal(email, account),
                            int(bool(google) or mail_code is not None), hashed,
                            self.vault.index("google", google["sub"]) if google else None,
                            self.vault.seal(secrets.token_hex(20), account), self.vault.seal(json.dumps(data), account), self.now()))
            except sqlite3.IntegrityError:
                raise AccountError(409, "exists", "Акаунт із цією поштою вже є. Увійди в нього") from None
            self.note(account, "created")
            codes = self._new_recovery(account)
            return {**self._grant(account, *clean_device(device)), "recovery": codes}

    def _new_recovery(self, account: str) -> list[str]:
        codes = [random_code(10) for _ in range(RECOVERY_CODES)]
        with self.tx() as db:
            db.execute("delete from recovery where account=?", (account,))
            db.executemany("insert into recovery values(?,?,null)", [(account, self.vault.index("recovery:" + account, c)) for c in codes])
        return [c[:5] + "-" + c[5:] for c in codes]

    # --- Google ---------------------------------------------------------
    def google(self, person: dict[str, str], device: dict[str, Any] | None, known: str = "") -> dict[str, Any]:
        """`person` = {sub, email, name} already checked with Google."""
        row = self.one("select * from accounts where google_idx=?", self.vault.index("google", person["sub"]))
        if row:
            return self._second_step(row, device, known=known)
        if self.by_email(clean_email(person["email"])):  # never join by e-mail alone: the address could be typed in by a stranger
            raise AccountError(409, "exists", "Акаунт із цією поштою вже є. Увійди паролем")
        ticket = secrets.token_urlsafe(24)
        with self.tx() as db:
            db.execute("delete from tickets where expires<?", (self.now(),))
            db.execute("insert into tickets values(?,?,?)", (self.vault.index("ticket", ticket),
                                                            self.vault.seal(json.dumps(person), "ticket"), self.now() + 900))
        return {"need_password": True, "ticket": ticket, "email": person["email"], "name": person.get("name", "")}

    def google_finish(self, ticket: str, password: str, name: str, device: dict[str, Any] | None,
                      profile: dict[str, Any] | None = None) -> dict[str, Any]:
        clean_password(password)
        with self.tx() as db:
            row = db.execute("delete from tickets where hash=? and expires>? returning data",
                             (self.vault.index("ticket", str(ticket)), self.now())).fetchone()
        if not row:
            raise AccountError(400, "ticket", "Час вийшов. Натисни «Увійти через Google» ще раз")
        return self.register("", password, name, device, google=json.loads(self.vault.open(row["data"], "ticket")), profile=profile)

    # --- signing in -----------------------------------------------------
    def login(self, email: str, password: str, device: dict[str, Any] | None, *, code: str = "", recovery: str = "",
              known: str = "", replace: str = "", ip: str = "") -> dict[str, Any]:
        email = clean_email(email)
        self.guard(f"login:{email}:{ip}", 8, 900)
        self.guard("login:" + email, 40, 3600)
        self.guard("ip:" + ip, 60, 900)
        row = self.by_email(email)
        if not self.verify(password, row["password"] if row else None) or row is None:
            self.fail(f"login:{email}:{ip}", "login:" + email, "ip:" + ip)
            raise AccountError(401, "wrong", "Пошта або пароль не підійшли")
        return self._second_step(row, device, code=code, recovery=recovery, known=known, replace=replace)

    def _second_step(self, row: sqlite3.Row, device: dict[str, Any] | None, *, code: str = "", recovery: str = "",
                     known: str = "", replace: str = "") -> dict[str, Any]:
        """The password is right. A new device still needs a yes: a trusted device, a Defense code or a recovery code."""
        account, (name, kind) = row["id"], clean_device(device)
        self._token_ok(account)
        full = len(self.all("select id from devices where account=?", account)) >= MAX_DEVICES
        if known and self.one("select 1 from known where hash=? and account=?", self.vault.index("known", known), account):
            if full and not replace:
                raise self._full(account)
            return self._grant(account, name, kind, known, replace)
        if code or recovery:
            self.guard("code:" + account, 8, 900)
            with self.lock:  # from the check to the spending: two sign-ins cannot share one code
                step = self._code_step(row, code) if code else None
                spare = None if code else self.one("select hash from recovery where account=? and hash=? and used is null",
                                                   account, self.vault.index("recovery:" + account, clean_code(recovery)))
                if step is None and spare is None:
                    self.fail("code:" + account)
                    self.note(account, "bad_code", name)
                    raise AccountError(401, "bad_code", "Код не підійшов")
                if full and not replace:  # the code is not spent yet: pick a device to remove and send it again
                    raise self._full(account)
                with self.tx() as db:
                    if step is not None:
                        db.execute("insert into codes_used values(?,?)", (account, step))
                    elif spare is not None:
                        db.execute("update recovery set used=? where account=? and hash=?", (self.now(), account, spare["hash"]))
                        self.note(account, "recovery_used", name)
                    return self._grant(account, name, kind, replace=replace)
        if not self.one("select 1 from devices where account=?", account):
            return {"need_recovery": True}
        return self._ask(account, name, kind, "login")

    def _ask(self, account: str, name: str, kind: str, why: str) -> dict[str, Any]:
        self.guard("ask:" + account, 6, 900)
        self.fail("ask:" + account)
        lid, secret, now = secrets.token_hex(8), secrets.token_urlsafe(24), self.now()
        choices = secrets.SystemRandom().sample(range(10, 100), 3)
        number = secrets.choice(choices)
        with self.tx() as db:
            db.execute("delete from logins where expires<?", (now - 3600,))
            db.execute("update logins set status='expired' where account=? and status='pending' and kind=?", (account, why))
            db.execute("insert into logins values(?,?,?,?,?,?,?,?,?,?,?)",
                       (lid, account, self.vault.index("login", secret), why, kind, self.vault.seal(name, account), number,
                        json.dumps(choices), now, now + LOGIN_TTL, "pending"))
        return {"pending": True, "id": lid, "secret": secret, "number": number, "ttl": LOGIN_TTL}

    def wait(self, lid: str, secret: str) -> dict[str, Any]:
        """The new device asks whether it was let in. The session key is made here, once, and never stored readable."""
        with self.tx() as db:
            row = db.execute("select * from logins where id=? and secret=?", (lid, self.vault.index("login", secret))).fetchone()
            if not row:
                raise AccountError(404, "login", "Цей запит уже не діє")
            if row["status"] in ("pending", "approved") and row["expires"] < self.now():
                return {"status": "expired"}
            if row["status"] != "approved":
                return {"status": row["status"], "left": max(0, round(row["expires"] - self.now()))}
            out = self._grant(row["account"], self.vault.open(row["name"], row["account"]), row["device"])
            db.execute("update logins set status='done' where id=?", (lid,))
            return {"status": "approved", **out}

    # --- sessions -------------------------------------------------------
    def session(self, token: str) -> tuple[str, str]:
        row = self.one("select d.id, d.account, d.seen, a.frozen from devices d join accounts a on a.id=d.account where d.token=?",
                       self.vault.index("token", token or ""))
        if not row:
            raise AccountError(401, "signed_out", "Цей пристрій не в акаунті. Увійди ще раз")
        if row["frozen"]:
            raise AccountError(403, "frozen", "Цей акаунт заблоковано")
        if self.now() - row["seen"] > 60:
            with self.tx() as db:
                db.execute("update devices set seen=? where id=?", (self.now(), row["id"]))
        return row["account"], row["id"]

    def me(self, account: str, device: str) -> dict[str, Any]:
        a = self.one("select * from accounts where id=?", account)
        if a is None:
            raise AccountError(401, "signed_out", "Акаунта вже немає")
        active = bool(a["plan"]) and a["plan_until"] > self.now()
        left = self.one("select count(*) n from recovery where account=? and used is null", account)
        return {"id": account, "email": self.vault.open(a["email"], account), "email_ok": bool(a["email_ok"]), "google": bool(a["google_idx"]),
                "profile": json.loads(self.vault.open(a["profile"], account)), "created": a["created"],
                "plan": {"title": a["plan"] if active else FREE, "until": a["plan_until"] if active else None, "active": active},
                "devices": self.devices(account, device), "max_devices": MAX_DEVICES, "recovery_left": left["n"] if left else 0}

    def set_profile(self, account: str, patch: dict[str, Any]) -> dict[str, Any]:
        with self.tx() as db:
            row = db.execute("select profile from accounts where id=?", (account,)).fetchone()
            new = clean_profile(json.loads(self.vault.open(row["profile"], account)), patch)
            db.execute("update accounts set profile=? where id=?", (self.vault.seal(json.dumps(new), account), account))
        return new

    def _password_again(self, account: str, password: str) -> None:
        self.guard("again:" + account, 6, 900)
        row = self.one("select password from accounts where id=?", account)
        if not self.verify(password, row["password"] if row else None):
            self.fail("again:" + account)
            raise AccountError(403, "wrong", "Пароль не підійшов")

    def unlock(self, account: str, password: str) -> dict[str, Any]:
        """The password before the window shows what is private."""
        self._password_again(account, password)
        return {"ok": True}

    def remove_device(self, account: str, device: str, password: str) -> None:
        self._password_again(account, password)
        with self.tx():
            self.note(account, "device_removed", self._drop(account, device))

    def logout(self, account: str, device: str) -> None:
        """Frees the slot. The computer stays known, so its owner can come back with the password alone."""
        with self.tx() as db:
            db.execute("delete from devices where id=? and account=?", (device, account))
            self.note(account, "logout")

    def _keep_only(self, account: str, device: str) -> None:
        with self.tx() as db:
            db.execute("delete from devices where account=? and id<>?", (account, device))
            db.execute("delete from known where account=? and device<>?", (account, device))
            db.execute("update logins set status='denied' where account=? and status in ('pending','approved')", (account,))
            db.execute("delete from invites where account=?", (account,))

    def change_password(self, account: str, device: str, old: str, new: str) -> None:
        hashed = self.hashed(new)
        self._password_again(account, old)
        with self.tx() as db:
            db.execute("update accounts set password=? where id=?", (hashed, account))
            self._keep_only(account, device)
            self.note(account, "password_changed")

    def reset(self, email: str, recovery: str, new: str, device: dict[str, Any] | None, ip: str = "") -> dict[str, Any]:
        """Forgotten password: a recovery code sets a new one and signs every device out."""
        email, hashed = clean_email(email), self.hashed(new)
        self.guard(f"reset:{email}", 6, 3600)
        self.guard("ip:" + ip, 60, 900)
        row = self.by_email(email)
        with self.tx() as db:
            hit = row and db.execute("update recovery set used=? where account=? and hash=? and used is null returning 1",
                                     (self.now(), row["id"], self.vault.index("recovery:" + row["id"], clean_code(recovery)))).fetchone()
            if hit:
                db.execute("update accounts set password=? where id=?", (hashed, row["id"]))
                self._keep_only(row["id"], "")
                self.note(row["id"], "password_changed")
                return self._grant(row["id"], *clean_device(device))
        self.fail(f"reset:{email}", "ip:" + ip)
        raise AccountError(401, "bad_code", "Пошта або запасний код не підійшли")

    def reset_by_mail(self, email: str, mail_code: str, new: str, device: dict[str, Any] | None, known: str = "", ip: str = "") -> dict[str, Any]:
        """Forgotten password: a code from the letter sets a new one. The mailbox alone does not let anybody in: a new device
        still needs a yes, a Defense code or a recovery code, and the trusted devices stay where they are."""
        email, hashed = clean_email(email), self.hashed(new)
        self.guard("ip:" + ip, 60, 900)
        try:
            self._mail_ok(email, mail_code)
        except AccountError:
            self.fail("ip:" + ip)
            raise
        row = self.by_email(email)
        if not row:
            raise AccountError(404, "account", "Акаунта з цією поштою немає. Створи новий")
        with self.tx() as db:
            db.execute("update accounts set password=?, email_ok=1 where id=?", (hashed, row["id"]))
            self.note(row["id"], "password_changed")
        return self._second_step(row, device, known=known)

    def new_recovery(self, account: str, password: str) -> list[str]:
        self._password_again(account, password)
        with self.tx():
            self.note(account, "recovery_new")
            return self._new_recovery(account)

    def delete(self, account: str, password: str) -> None:
        self._password_again(account, password)
        with self.tx() as db:
            db.execute("delete from accounts where id=?", (account,))

    # --- Skynet Defense -------------------------------------------------
    def _code_step(self, row: sqlite3.Row, code: str) -> int | None:
        secret, now = self.vault.open(row["defense"], row["id"]), int(self.now() // CODE_STEP)
        for step in (now, now - 1):  # the previous code still works: typing takes time
            if secrets.compare_digest(rolling(secret, step), clean_code(code)[:20]):
                return None if self.one("select 1 from codes_used where account=? and step=?", row["id"], step) else step
        return None

    def defense(self, account: str) -> dict[str, Any]:
        row, now = self.one("select id, defense, rev from accounts where id=?", account), self.now()
        step = int(now // CODE_STEP)
        with self.tx() as db:
            db.execute("delete from codes_used where account=? and step<?", (account, step - 5))
        asks = self.all("select * from logins where account=? and status='pending' and expires>? order by created", account, now)
        return {"code": rolling(self.vault.open(row["defense"], account), step), "left": round((step + 1) * CODE_STEP - now, 1),
                "step": CODE_STEP, "rev": row["rev"],  # other devices see from it that there is something new to pull
                "requests": [{"id": r["id"], "why": r["kind"], "device": self.vault.open(r["name"], account), "kind": r["device"],
                              "choices": json.loads(r["choices"]), "left": round(r["expires"] - now)} for r in asks]}

    def decide(self, account: str, lid: str, ok: bool, number: int | None) -> dict[str, Any]:
        with self.tx() as db:
            row = db.execute("select * from logins where id=? and account=? and status='pending' and expires>?",
                             (lid, account, self.now())).fetchone()
            if not row:
                raise AccountError(404, "login", "Цей запит уже не діє")
            name = self.vault.open(row["name"], account)
            if ok and (row["kind"] == "invite" or number == row["number"]):
                if db.execute("select count(*) from devices where account=?", (account,)).fetchone()[0] >= MAX_DEVICES:
                    raise self._full(account)
                db.execute("update logins set status='approved' where id=?", (lid,))
                self.note(account, "approved", name)
                return {"status": "approved"}
            db.execute("update logins set status='denied' where id=?", (lid,))
            self.note(account, "denied", name)
        return {"status": "denied", "wrong_number": bool(ok)}

    def invite(self, account: str) -> dict[str, Any]:
        """A one-time code for the QR."""
        with self.tx() as db:
            if db.execute("select count(*) from devices where account=?", (account,)).fetchone()[0] >= MAX_DEVICES:
                raise self._full(account)
            db.execute("delete from invites where account=? or expires<?", (account, self.now()))
            code, iid = random_code(8), secrets.token_hex(8)
            db.execute("insert into invites values(?,?,?,?,?)",
                       (iid, account, self.vault.index("invite", code), self.now() + INVITE_TTL, "waiting"))
        return {"id": iid, "code": code[:4] + "-" + code[4:], "ttl": INVITE_TTL}

    def cancel_invite(self, account: str) -> None:
        with self.tx() as db:
            db.execute("delete from invites where account=?", (account,))

    def claim(self, code: str, device: dict[str, Any] | None, ip: str = "") -> dict[str, Any]:
        """The new device scanned the QR. The code dies here; a trusted device still has to say yes."""
        self.guard("claim:" + ip, 10, 900)
        with self.tx() as db:
            row = db.execute("delete from invites where hash=? and expires>? returning account",
                             (self.vault.index("invite", clean_code(str(code))), self.now())).fetchone()
        if not row:
            self.fail("claim:" + ip)
            raise AccountError(400, "invite", "Код не підійшов або вже згорів. Попроси новий")
        self._token_ok(row["account"])
        return self._ask(row["account"], *clean_device(device), "invite")

    def events(self, account: str) -> list[dict[str, Any]]:
        return [{"at": e["at"], "kind": e["kind"], "note": self.vault.open(e["note"], account)}
                for e in self.all("select * from events where account=? order by id desc limit 20", account)]

    # --- synced data ----------------------------------------------------
    def push(self, account: str, items: list[dict[str, Any]]) -> dict[str, Any]:
        """`data` null means the item was deleted. With `base` (the item's `rev` this device last saw) an edit made on top
        of an older copy is refused and listed in `stale`: the device pulls, joins the two and sends again. Clocks are not
        trusted for that. Without `base`, for older clients, the newest `updated` wins."""
        taken, stale = [], []
        with self.tx() as db:
            rev = db.execute("select rev from accounts where id=?", (account,)).fetchone()[0]
            revs: dict[str, int] = {}
            used = db.execute("select coalesce(sum(size),0) from items where account=?", (account,)).fetchone()[0]
            for it in items[:200]:
                kind, iid, data = it.get("kind"), str(it.get("id") or "")[:80], it.get("data")
                if kind not in SYNC_KINDS or not iid:
                    raise AccountError(400, "item", "Невідомий запис")
                text = "" if data is None else json.dumps(data, ensure_ascii=False).encode(errors="replace").decode()  # half an emoji is not UTF-8
                size = len(text.encode())
                if size > MAX_ITEM:
                    raise AccountError(413, "too_big", "Розмова завелика для збереження в акаунті")
                updated = min(float(it.get("updated") or 0), self.now() + 60)
                old = db.execute("select updated, size, rev from items where account=? and kind=? and id=?", (account, kind, iid)).fetchone()
                base = it.get("base")
                if isinstance(base, int):
                    if old and old["rev"] > base:
                        stale.append(f"{kind}/{iid}")
                        continue
                    updated = max(updated, old["updated"] if old else 0)
                elif old and old["updated"] >= updated:
                    continue
                used += size - (old["size"] if old else 0)
                if used > MAX_ACCOUNT:
                    raise AccountError(413, "full", "Сховище акаунта заповнене")
                rev += 1
                db.execute("insert or replace into items values(?,?,?,?,?,?,?)",
                           (account, kind, iid, None if data is None else self.vault.seal(text, f"{account}/{kind}/{iid}"), size, updated, rev))
                taken.append(iid)
                revs[f"{kind}/{iid}"] = rev
            db.execute("update accounts set rev=? where id=?", (rev, account))
        return {"rev": rev, "saved": taken, "revs": revs, "stale": stale}

    def pull(self, account: str, since: int) -> dict[str, Any]:
        rows = self.all("select * from items where account=? and rev>? order by rev limit 101", account, since)
        page, size = [], 0
        for r in rows[:100]:
            if page and size + r["size"] > 8_000_000:
                break
            size += r["size"]
            page.append(r)
        return {"items": [{"kind": r["kind"], "id": r["id"], "updated": r["updated"], "rev": r["rev"],
                           "data": None if r["data"] is None else json.loads(self.vault.open(r["data"], f"{account}/{r['kind']}/{r['id']}"))}
                          for r in page],
                "rev": page[-1]["rev"] if page else since, "more": len(rows) > len(page)}

    # --- operator -------------------------------------------------------
    def set_plan(self, email: str, title: str, until: float) -> None:
        row = self.by_email(clean_email(email))
        if not row:
            raise AccountError(404, "account", "Такого акаунта немає")
        with self.tx() as db:
            db.execute("update accounts set plan=?, plan_until=? where id=?", (title.strip()[:30], until, row["id"]))

    def operator_codes(self, email: str) -> list[str]:
        """For somebody who has lost every device and code, after the operator has made sure who they are."""
        row = self.by_email(clean_email(email))
        if not row:
            raise AccountError(404, "account", "Такого акаунта немає")
        with self.tx():
            self.note(row["id"], "recovery_new")
            return self._new_recovery(row["id"])

    def backup(self, folder: Path, keep: int = 14) -> Path:
        """A consistent copy of the base while it works. The key is not in it: without the key the copy says nothing."""
        folder.mkdir(parents=True, exist_ok=True)
        path = folder / time.strftime("accounts-%Y%m%d-%H%M%S.db")
        part = path.with_suffix(".part")
        with sqlite3.connect(self.path or ":memory:", timeout=30) as src, sqlite3.connect(part) as copy:
            src.backup(copy)
        src.close()
        copy.close()
        part.replace(path)
        for old in sorted(folder.glob("accounts-*.db"))[:-keep]:
            old.unlink()
        return path

    def freeze(self, email: str, on: bool) -> None:
        row = self.by_email(clean_email(email))
        if not row:
            raise AccountError(404, "account", "Такого акаунта немає")
        with self.tx() as db:
            db.execute("update accounts set frozen=? where id=?", (int(on), row["id"]))
