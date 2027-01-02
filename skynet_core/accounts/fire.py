"""Accounts on Firebase, without a server of our own: the same `/v1/...` calls as `server.py`, answered from Google.

Firebase Auth checks the password, Google and the letters. Realtime Database keeps the rest, closed by `e2e.py`, and its
rules (`deploy/firebase/rules.py`) decide who may touch what. Each device is a Firebase user of its own, so taking it out
of the account ends its access at once. The password alone only lets a stranger ask to be let in.
"""

from __future__ import annotations

import asyncio
import hashlib
import json
import logging
import random
import secrets
import time
from email.utils import parsedate_to_datetime
from pathlib import Path
from typing import Any
from urllib.parse import parse_qs, urlsplit

import httpx
from cryptography.exceptions import InvalidTag

from .crypto import clean_code, random_code, rolling
from .e2e import Keys, b64, box_open, box_seal, invite_name, new_pair, recovery_open, recovery_parts, recovery_seal, unb64
from .hardware import HARDWARE
from .store import (CODE_STEP, FREE, INVITE_TTL, KINDS, LOGIN_TTL, MAX_DEVICES, MAX_ITEM, RECOVERY_CODES, SYNC_KINDS, AccountError, clean_device,
                    clean_email, clean_password, clean_profile)

log = logging.getLogger("skynet.accounts")
NOW = {".sv": "timestamp"}
PAGE = 25
TARIFFS = ("Про", "Макс", "Ультра")
CONFIRM_TTL = 120  # seconds another device has to say yes to an action
CONFIRM = {"remove": "прибрати пристрій", "unlock": "відкрити особисті дані", "recovery": "створити нові запасні коди"}
LETTER_TTL = 3600
SLOTS = ("1", "2", "3")
LISTEN = 90  # seconds without a question from the window, after which the line to Google is closed: a free project has 100 of them
OFFLINE = AccountError(502, "offline", "Немає зв'язку з хмарою. Перевір інтернет")
SAID = {  # what Firebase Auth answers and what the person reads
    "EMAIL_EXISTS": (409, "exists", "Акаунт із цією поштою вже є. Увійди в нього або натисни «Забув пароль»"),
    "INVALID_LOGIN_CREDENTIALS": (401, "wrong", "Пошта або пароль не підійшли"),
    "INVALID_PASSWORD": (401, "wrong", "Пошта або пароль не підійшли"),
    "EMAIL_NOT_FOUND": (401, "wrong", "Пошта або пароль не підійшли"),
    "USER_DISABLED": (403, "frozen", "Цей акаунт заблоковано"),
    "TOO_MANY_ATTEMPTS_TRY_LATER": (429, "slow_down", "Забагато спроб. Спробуй за кілька хвилин"),
    "RESET_PASSWORD_EXCEED_LIMIT": (429, "slow_down", "Забагато листів. Спробуй за годину"),
    "QUOTA_EXCEEDED": (429, "slow_down", "Сьогодні листи вже не надсилаються. Спробуй завтра"),
    "INVALID_EMAIL": (400, "email", "Перевір адресу пошти"),
    "WEAK_PASSWORD": (400, "password", "Такий пароль легко вгадати. Візьми довшу фразу"),
    "OPERATION_NOT_ALLOWED": (503, "setup", "Цей спосіб входу поки не працює"),
    "ADMIN_ONLY_OPERATION": (503, "setup", "Вхід тимчасово не працює. Спробуй пізніше"),
}


class Denied(Exception):
    """The rules of the base said no."""


def table(value: Any) -> dict[str, Any]:
    """The base returns {1: …, 2: …} as a list with a hole."""
    if isinstance(value, list):
        return {str(i): v for i, v in enumerate(value) if v is not None}
    return value if isinstance(value, dict) else {}


def short(uid: str) -> str:
    return hashlib.sha256(uid.encode()).hexdigest()[:16]


def home_config() -> dict[str, Any]:
    """The public settings of our own project, packed with the program (`home.json`, the phone has the same file). {} until its key is known.
    With them the program does not need the site on Hosting. Nothing in them is secret: the base is guarded by its rules."""
    try:
        cfg = json.loads(Path(__file__).with_name("home.json").read_text(encoding="utf-8"))
        return cfg if cfg["url"] and cfg["apiKey"] and cfg["databaseURL"] else {}
    except (OSError, ValueError, KeyError, TypeError):
        return {}


async def find_config(url: str) -> dict[str, Any] | None:
    """Firebase Hosting tells the project's public settings itself, so the person enters only the address of the site."""
    if (ours := home_config()) and ours["url"] == url:
        return ours
    try:
        async with httpx.AsyncClient(timeout=20) as http:
            r = await http.get(url + "/__/firebase/init.json")
    except httpx.HTTPError as exc:
        raise AccountError(502, "offline", "Сервер акаунтів не відповідає") from exc
    if r.status_code >= 500:
        raise AccountError(502, "offline", "Сервер акаунтів не відповідає")
    try:
        cfg = r.json()
        return cfg if r.status_code == 200 and cfg.get("apiKey") and cfg.get("databaseURL") else None
    except (ValueError, AttributeError):
        return None


def tariff(info: Any, now: float) -> tuple[str, float]:
    """The paid tariff that is on, and when it ends. ("", 0): none. The date is typed as seconds or milliseconds."""
    info = info or {}
    until = float(info.get("until") or 0)
    until = until / 1000 if until > 1e11 else until
    return (str(info["plan"])[:30], until) if info.get("plan") and until > now else ("", 0)


def seats(info: Any, now: float) -> int:
    return 1 if tariff(info, now)[0] == "Про" else MAX_DEVICES


def only_one(keys: "Keys", devices: list[dict[str, Any]]) -> AccountError:
    return AccountError(409, "device_limit", "У тарифі «Про» лише один пристрій. Щоб перейти на інший, вийди з акаунта на тому", devices=devices)


class Fire:
    def __init__(self, url: str, cfg: dict[str, Any], state: dict[str, Any], save: Any) -> None:
        self.url, self.cfg, self.save = url, cfg, save
        state.setdefault("fire", {})
        self.state = state["fire"]  # uid, refresh: this device; acc, key, slot: the account; keys: accounts it may return to
        self.state.setdefault("keys", {})
        test = cfg.get("emulator") if urlsplit(url).hostname in ("127.0.0.1", "localhost") else None
        self.auth_url = f"{test}/identitytoolkit.googleapis.com/v1" if test else "https://identitytoolkit.googleapis.com/v1"
        self.token_url = f"{test}/securetoken.googleapis.com/v1/token" if test else "https://securetoken.googleapis.com/v1/token"
        base = urlsplit(cfg["databaseURL"])
        self.db_url, self.db_query = f"{base.scheme}://{base.netloc}", {k: v[0] for k, v in parse_qs(base.query).items()}
        self.http: httpx.AsyncClient | None = None
        self.loop: Any = None
        self.tokens: dict[str, tuple[str, float]] = {}
        self.offset = 0.0  # Google's clock minus ours: the Defense codes must agree on every device
        self.mailed: set[str] = set()  # accounts a letter for a lost device was sent to
        self.waiting: dict[str, dict[str, Any]] = {}  # sign-ins of this device that wait for an answer
        self.people: dict[str, dict[str, Any]] = {}  # Google tickets
        self.choices: dict[str, list[int]] = {}
        self.invited: dict[str, Any] | None = None
        self.knocks: list[dict[str, Any]] = []  # older codes that a new device has shown and that still wait for an answer
        self.live: dict[str, Any] | None = None
        self.live_at = self.asked_at = self.seen_at = 0.0
        self.listener: asyncio.Task[None] | None = None
        self.streaming = False
        self.judging = asyncio.Lock()
        self.pushing = asyncio.Lock()
        self.google_on: bool | None = True if test else None  # the emulator cannot be asked, see `info`

    # --- talking to Google ----------------------------------------------
    def now(self) -> float:
        return time.time() + self.offset

    def _http(self) -> httpx.AsyncClient:
        loop = asyncio.get_running_loop()
        if self.http is None or self.loop is not loop:
            self.http, self.loop = httpx.AsyncClient(timeout=40, follow_redirects=True), loop
            self.judging, self.pushing = asyncio.Lock(), asyncio.Lock()
        return self.http

    async def _send(self, method: str, url: str, **kw: Any) -> httpx.Response:
        try:
            r = await self._http().request(method, url, **kw)
        except httpx.HTTPError as exc:
            raise OFFLINE from exc
        if r.headers.get("date"):
            diff = parsedate_to_datetime(r.headers["date"]).timestamp() + 0.5 - time.time()
            self.offset = diff if abs(diff) > 2 else 0.0
        return r

    async def auth(self, action: str, body: dict[str, Any]) -> dict[str, Any]:
        r = await self._send("POST", f"{self.auth_url}/accounts:{action}", params={"key": self.cfg["apiKey"]}, json=body, headers={"X-Firebase-Locale": "uk"})
        try:
            data = r.json()
        except ValueError:
            raise OFFLINE from None
        if r.status_code == 200:
            return data
        code = str((data.get("error") or {}).get("message", "")).split(" ")[0]
        log.info("firebase auth %s: %s", action, code)
        raise AccountError(*SAID.get(code, (502, "firebase", "Не вдалося увійти. Спробуй ще раз")))

    async def token(self, who: dict[str, Any], fresh: bool = False) -> str:
        """`who` holds a refresh key; the short-lived one is asked for when needed."""
        known = self.tokens.get(who["refresh"])
        if known and known[1] > time.time() + 60 and not fresh:
            return known[0]
        r = await self._send("POST", self.token_url, params={"key": self.cfg["apiKey"]}, data={"grant_type": "refresh_token", "refresh_token": who["refresh"]})
        if r.status_code >= 500 or r.status_code == 429:
            raise OFFLINE
        if r.status_code != 200:
            raise AccountError(401, "signed_out", "Цей пристрій не в акаунті. Увійди ще раз")
        data = r.json()
        self.tokens.pop(who["refresh"], None)
        who["refresh"] = data["refresh_token"]
        self.tokens[who["refresh"]] = (data["id_token"], time.time() + int(data["expires_in"]))
        return data["id_token"]

    def person(self, answer: dict[str, Any]) -> dict[str, Any]:
        self.tokens[answer["refreshToken"]] = (answer["idToken"], time.time() + int(answer.get("expiresIn") or 3600))
        return {"uid": answer["localId"], "refresh": answer["refreshToken"], "email": answer.get("email", "")}

    async def device(self) -> dict[str, Any]:
        """The Firebase user of this device. Made once and kept."""
        if self.state.get("refresh"):
            try:
                await self.token(self.state)
                return self.state
            except AccountError as exc:
                if exc.code != "signed_out":
                    raise
        me = self.person(await self.auth("signUp", {"returnSecureToken": True}))
        self.state.update(uid=me["uid"], refresh=me["refresh"])
        self.save()
        return self.state

    async def db(self, method: str, path: str, who: dict[str, Any], body: Any = None, **query: str) -> Any:
        params = {**self.db_query, **query, "auth": await self.token(who)}
        if method != "GET":
            params["print"] = "silent"
        r = await self._send(method, f"{self.db_url}/{path}.json", params=params, content=None if method in ("GET", "DELETE") else json.dumps(body))
        if r.status_code in (401, 403):
            raise Denied(path)
        if r.status_code == 402 or (r.status_code == 503 and "quota" in r.text.lower()):
            raise AccountError(503, "quota", "Хмара зараз перевантажена. Спробуй пізніше")
        if r.status_code >= 400:
            log.warning("firebase base %s %s: %s %s", method, path.split("/")[-1], r.status_code, r.text[:200])
            raise OFFLINE
        return r.json() if method == "GET" else None

    async def mine(self, method: str, path: str, body: Any = None, **query: str) -> Any:
        """A call of this device about its account. When the rules refuse, finds out why."""
        try:
            return await self.db(method, f"a/{self.state['acc']}" + (f"/{path}" if path else ""), self.state, body, **query)
        except Denied:
            await self.why()
            raise

    async def why(self) -> None:
        try:
            info = await self.db("GET", f"a/{self.state['acc']}/info", self.state) or {}
        except Denied:
            raise AccountError(401, "signed_out", "Цей пристрій прибрали з акаунта") from None
        if info.get("frozen"):
            raise AccountError(403, "frozen", "Цей акаунт заблоковано")

    @property
    def keys(self) -> Keys:
        return Keys(self.state["acc"], unb64(self.state["key"]))

    # --- the way in -----------------------------------------------------
    async def handle(self, method: str, path: str, body: Any, query: str) -> tuple[int, Any]:
        body = body if isinstance(body, dict) else {}
        try:
            return 200, await self.route(method, path, body, {k: v[0] for k, v in parse_qs(query).items()})
        except AccountError as exc:
            if exc.code == "signed_out" and self.state.get("acc"):
                self.forget(self.state["acc"])
            return exc.status, {"error": {"code": exc.code, "message": exc.message, **exc.extra}}
        except Denied as exc:
            log.warning("firebase rules refused: %s", exc)
            return 403, {"error": {"code": "denied", "message": "Не вдалося. Спробуй ще раз"}}
        except KeyError:
            return 422, {"error": {"code": "bad_request", "message": "Перевір, чи все заповнено"}}

    async def route(self, method: str, path: str, b: dict[str, Any], q: dict[str, str]) -> Any:
        parts = path.split("/")
        open_: dict[tuple[str, str], Any] = {
            ("GET", "info"): lambda: self.info(),
            ("POST", "mail-code"): lambda: self.letter(b["email"]),
            ("POST", "register"): lambda: self.register(b["email"], b["password"], b.get("name", ""), b.get("device"), b.get("profile")),
            ("POST", "login"): lambda: self.login(b["email"], b["password"], b.get("device"), str(b.get("code") or ""), str(b.get("recovery") or ""), str(b.get("replace") or "")),
            ("POST", "by-letter"): lambda: self.by_letter(b["email"], b["password"], b.get("device"), bool(b.get("send"))),
            ("POST", "restart"): lambda: self.restart(b["email"], b["password"], b.get("name", ""), b.get("device")),
            ("POST", "google"): lambda: self.google(b["id_token"], b["refresh_token"], b.get("device")),
            ("POST", "google/finish"): lambda: self.google_finish(b["ticket"], b["password"], b.get("name", ""), b.get("device"), b.get("profile")),
            ("POST", "claim"): lambda: self.claim(b["code"], b.get("device")),
            ("POST", "wait"): lambda: self.wait(b["id"], b["secret"]),
        }
        if (method, path) in open_:
            return await open_[method, path]()
        if not self.state.get("acc"):
            raise AccountError(401, "signed_out", "Цей пристрій не в акаунті. Увійди ще раз")
        inside: dict[tuple[str, str], Any] = {
            ("GET", "me"): lambda: self.me(),
            ("PATCH", "me"): lambda: self.set_profile(b),
            ("POST", "delete"): lambda: self.delete(b["password"]),
            ("POST", "logout"): lambda: self.logout(),
            ("POST", "password"): lambda: self.change_password(b["old"], b["new"]),
            ("POST", "unlock"): lambda: self.unlock(b),
            ("POST", "recovery"): lambda: self.new_recovery(b),
            ("POST", "confirm"): lambda: self.ask_confirm(str(b.get("what") or ""), str(b.get("device") or "")),
            ("POST", "forgot"): lambda: self.forgot(),
            ("POST", "password/new"): lambda: self.new_password(str(b.get("password") or "")),
            ("GET", "defense"): lambda: self.defense(),
            ("POST", "invite"): lambda: self.invite(),
            ("DELETE", "invite"): lambda: self.cancel_invite(),
            ("GET", "events"): lambda: self.events(),
            ("GET", "plans"): lambda: self.plans(),
            ("POST", "tariff"): lambda: self.set_tariff(str(b.get("plan") or "")),
            ("POST", "buy"): lambda: self.desk("subscribe", {"plan": b["plan"]}),
            ("POST", "unsubscribe"): lambda: self.desk("cancel", {}, proof=False),
            ("GET", "sync"): lambda: self.pull(int(q.get("since") or 0)),
            ("POST", "sync"): lambda: self.push(b["items"]),
        }
        if (method, path) in inside:
            return await inside[method, path]()
        if method == "GET" and len(parts) == 2 and parts[0] == "confirm":
            return await self.confirm_state(parts[1])
        if method == "POST" and len(parts) == 2 and parts[0] == "defense":
            return await self.decide(parts[1], bool(b.get("ok")), b.get("number"))
        if method == "POST" and len(parts) == 3 and parts[0] == "devices" and parts[2] == "remove":
            return await self.remove_device(parts[1], b)
        raise AccountError(404, "route", "Немає такої дії")

    async def info(self) -> dict[str, Any]:
        if self.google_on is None:  # Google is a switch in the Firebase console, so it is asked for
            try:
                await self.auth("createAuthUri", {"providerId": "google.com", "continueUri": self.url})
                self.google_on = True
            except AccountError as exc:
                if exc.code == "offline":
                    raise
                self.google_on = False if exc.code == "setup" else None
        return {"skynet": "accounts", "firebase": True, "mail": True, "letter": True, "google": "firebase" if self.google_on else "", "public_url": self.url}

    async def letter(self, email: str) -> dict[str, Any]:
        """A new password is set on Google's page from the letter; after that the person signs in as usual."""
        try:
            await self.auth("sendOobCode", {"requestType": "PASSWORD_RESET", "email": clean_email(email)})
        except AccountError as exc:
            if exc.code != "wrong":  # an unknown address gets the same answer
                raise
        return {"ok": True}

    # --- a new account --------------------------------------------------
    async def register(self, email: str, password: str, name: str, device: Any, profile: Any = None) -> dict[str, Any]:
        email, password = clean_email(email), clean_password(password)
        clean_profile({"name": "", "avatar": ""}, profile or {})
        person = self.person(await self.auth("signUp", {"email": email, "password": password, "returnSecureToken": True}))
        return await self.create(person, name, device, profile, password=password)

    async def by_letter(self, email: str, password: str, device: Any, send: bool) -> dict[str, Any]:
        """The only device of the account is lost: a letter shows that the address is theirs, and then the password lets in.
        Only a letter opened just now says anything: an address confirmed long ago would make this the password alone."""
        person = await self._password(clean_email(email), password)
        if await self._confirmed(person):
            if person["uid"] not in self.mailed:
                raise AccountError(409, "confirmed", "Пошту вже підтверджено раніше, тож лист нічого не доведе. Увійди запасним кодом")
            out = await self._second_step(person, device, password=password, proved=True)
            if out.get("me"):  # its own request from a minute ago: nobody has to answer it now
                await self.mine("PUT", "live/ask", None)
            return out
        if send:
            await self.auth("sendOobCode", {"requestType": "VERIFY_EMAIL", "idToken": await self.token(person)})
            self.mailed.add(person["uid"])
        return {"letter_sent": True}

    async def restart(self, email: str, password: str, name: str, device: Any) -> dict[str, Any]:
        """Nobody is left in the account and nothing opens its data: the person starts it from an empty page."""
        person = await self._password(clean_email(email), password)
        try:
            await self.db("DELETE", f"a/{person['uid']}", person)
        except Denied:
            raise AccountError(409, "busy", "В акаунті ще є пристрій. Увійди через нього або запасним кодом") from None
        return await self.create(person, name, device, password=password)

    async def _confirm(self, person: dict[str, Any], name: str, device: Any, profile: Any) -> dict[str, Any]:
        """The base still has the rules from before 2026-12-24: there the account appears after the link in the letter is opened."""
        await self.auth("sendOobCode", {"requestType": "VERIFY_EMAIL", "idToken": await self.token(person)})
        return {**self._hold(why="letter", person=person, name=name, device=device, profile=profile, until=self.now() + LETTER_TTL),
                "letter": True, "email": person["email"]}

    def _hold(self, **what: Any) -> dict[str, Any]:
        self.waiting = {k: v for k, v in self.waiting.items() if v["until"] > self.now()}
        lid, secret = secrets.token_hex(8), secrets.token_urlsafe(24)
        self.waiting[lid] = {**what, "secret": secret}
        return {"pending": True, "id": lid, "secret": secret}

    async def _confirmed(self, person: dict[str, Any]) -> bool:
        users = (await self.auth("lookup", {"idToken": await self.token(person)})).get("users") or [{}]
        return bool(users[0].get("emailVerified"))

    async def create(self, person: dict[str, Any], name: str, device: Any, profile: Any = None, google: bool = False, password: str = "") -> dict[str, Any]:
        me, acc, key = await self.device(), person["uid"], secrets.token_bytes(32)
        keys, (private, public), (title, kind) = Keys(acc, key), new_pair(), clean_device(device)
        data = clean_profile({"name": "", "avatar": ""}, {**(profile or {}), "name": name or (profile or {}).get("name", "")})
        codes = [random_code(10) for _ in range(RECOVERY_CODES)]
        closed = dict(await asyncio.gather(*(asyncio.to_thread(recovery_seal, acc, c, key) for c in codes)))
        await self.token(person, fresh=True)  # an old one does not know that the address was confirmed
        try:
            await self.db("PATCH", f"a/{acc}", person, {
                "created": NOW, "pub": public, "card": keys.seal({"email": person["email"], "google": google}, "card"), **{f"recovery/{h}": v for h, v in closed.items()},
                "profile": keys.seal(data, "profile", pack=True), "log": keys.seal([[self.now(), "created", ""], [self.now(), "device_added", title]], "log"),
                "devices/1": self._row(keys, me["uid"], title, kind), "live/secret": keys.seal({"code": secrets.token_hex(20), "box": private}, "secret")})
        except Denied:
            if not await self._confirmed(person):
                return await self._confirm(person, name, device, profile)
            raise AccountError(409, "exists", "Акаунт із цією поштою вже є. Увійди в нього") from None
        out = await self._entered(acc, key, "1")
        await self._keep(password)
        return {**out, "recovery": [c[:5] + "-" + c[5:] for c in codes]}

    async def _keep(self, password: str) -> None:
        """The account key, closed with the password: when no device is left, the password alone brings the account back."""
        if not password:
            return
        _, closed = await asyncio.to_thread(recovery_seal, self.state["acc"], "password/" + password[:200], unb64(self.state["key"]))
        try:
            await self.mine("PUT", "pass", closed)
        except (Denied, AccountError):  # not a reason to refuse the person; a base with older rules has no such place
            log.info("the password copy of the key was not saved")

    @staticmethod
    def _row(keys: Keys, uid: str, name: str, kind: str, **more: Any) -> dict[str, Any]:
        return {"uid": uid, "name": keys.seal(name, "device/" + uid), "kind": kind, "at": NOW, **more}

    async def _entered(self, acc: str, key: bytes, slot: str) -> dict[str, Any]:
        self.quiet()
        self.state.update(acc=acc, key=b64(key), slot=slot)
        self.state["keys"][acc] = b64(key)
        self.save()
        return {"token": "firebase", "known": "", "me": await self.me()}

    def forget(self, acc: str) -> None:
        """Out of the account: the key to its data goes too, unless the person left by themselves and may come back."""
        self.quiet()
        self.state["keys"].pop(acc, None)
        for k in ("acc", "key", "slot"):
            self.state.pop(k, None)
        self.save()

    # --- signing in -----------------------------------------------------
    async def _password(self, email: str, password: str) -> dict[str, Any]:
        return self.person(await self.auth("signInWithPassword", {"email": email, "password": str(password or "")[:200], "returnSecureToken": True}))

    async def login(self, email: str, password: str, device: Any, code: str, recovery: str, replace: str) -> dict[str, Any]:
        return await self._second_step(await self._password(clean_email(email), password), device, code, recovery, replace, password)

    async def _second_step(self, person: dict[str, Any], device: Any, code: str = "", recovery: str = "", replace: str = "", password: str = "", proved: bool = False) -> dict[str, Any]:
        acc, (name, kind), me = person["uid"], clean_device(device), await self.device()
        public, info, rows = await asyncio.gather(*(self.db("GET", f"a/{acc}/{x}", person) for x in ("pub", "info", "devices")))
        rows = table(rows)
        if (info or {}).get("frozen"):
            raise AccountError(403, "frozen", "Цей акаунт заблоковано")
        if not public:  # registered with Firebase, but the program was closed at that moment
            return await self.create(person, "", device, password=password)
        slot = next((s for s in SLOTS if rows.get(s, {}).get("uid") == me["uid"]), "") or next((s for s in SLOTS if short(rows.get(s, {}).get("uid", "")) == replace), "") \
            or (next((s for s in SLOTS if s not in rows), "") if len(rows) < seats(info, self.now()) else "")
        await self._who(person)
        key = unb64(self.state["keys"].get(acc, ""))
        sure = len(rows) == 1 and await self._confirmed(person)
        # while another device is in the account, it is asked (Skynet Defense), even if this one has the key or the password opens it.
        # Without the question: nobody else is in, or the only one is lost and a letter was opened just now
        free = proved or all(d.get("uid") == me["uid"] for d in rows.values())
        if not key and password and free:
            key = await self._by_password(acc, person, password)
        if key and free:
            if not slot:
                raise self._full(Keys(acc, key), rows)
            try:
                await self.db("PUT", f"a/{acc}/devices/{slot}", person, self._row(Keys(acc, key), me["uid"], name, kind))
                out = await self._entered(acc, key, slot)
                await self._note("device_added", name)
                await self._keep(password)
                return out
            except Denied:
                self.state["keys"].pop(acc, None)  # it was taken out in the meantime
                self.save()
        if recovery:
            entry, lock = await asyncio.to_thread(recovery_parts, acc, clean_code(recovery)[:20])
            closed = await self.db("GET", f"a/{acc}/recovery/{entry}", person)
            if not closed:
                raise AccountError(401, "bad_code", "Код не підійшов")
            key = recovery_open(acc, lock, closed)
            if not slot:  # the code is not spent yet
                raise self._full(Keys(acc, key), rows)
            await self.db("PATCH", f"a/{acc}", person, {f"devices/{slot}": self._row(Keys(acc, key), me["uid"], name, kind, via=entry), f"recovery/{entry}": None})
            out = await self._entered(acc, key, slot)
            await self._note("recovery_used", name)
            await self._keep(password)
            return out
        if not rows:
            return {"need_recovery": True}
        held = await self._ask(person, public, name, kind, clean_code(code)[:20], replace)
        self.waiting[held["id"]]["password"] = password
        if not code:
            return {**held, "alone": len(rows) == 1, "sure": sure}
        for _ in range(25):  # a trusted device checks the code: only they know the secret it is made from
            await asyncio.sleep(1)
            out = await self.wait(held["id"], held["secret"])
            if out["status"] == "approved":
                return out
            if out["status"] != "pending":
                raise AccountError(401, "bad_code", "Код не підійшов")
        raise AccountError(504, "nobody", "Код перевіряє твій інший пристрій. Відкрий на ньому Скайнета й спробуй ще раз")

    async def _by_password(self, acc: str, person: dict[str, Any], password: str) -> bytes:
        try:
            closed = await self.db("GET", f"a/{acc}/pass", person)
            lock = (await asyncio.to_thread(recovery_parts, acc, "password/" + str(password)[:200]))[1]
            return recovery_open(acc, lock, closed) if closed else b""
        except (Denied, InvalidTag):  # the password was changed by a letter: the copy opens with the old one
            return b""

    async def _ask(self, person: dict[str, Any], public: str, name: str, kind: str, code: str, replace: str) -> dict[str, Any]:
        acc, me, (private, mine), number = person["uid"], await self.device(), new_pair(), secrets.randbelow(90) + 10
        held = self._hold(why="login", person=person, private=private, until=self.now() + LOGIN_TTL, path=f"a/{acc}/answer")
        box = box_seal(public, {"name": name, "kind": kind, "number": number, **({"code": code, "replace": replace} if code else {})})
        for tries in range(3):
            gate, now = await self.db("GET", f"a/{acc}/gate", person), self.now() * 1000
            fresh = not gate or gate["since"] < now - 900_000
            if gate and not fresh and gate["n"] >= 12:
                raise AccountError(429, "slow_down", f"Забагато спроб. Спробуй за {max(1, round((gate['since'] + 900_000 - now) / 60000))} хв")
            try:
                await self.db("PATCH", f"a/{acc}", person, {
                    "gate": {"since": NOW if fresh else gate["since"], "n": 1 if fresh else gate["n"] + 1, "at": NOW},
                    "live/ask": {"id": held["id"], "uid": me["uid"], "pub": mine, "box": box, "at": NOW}})
                break
            except Denied:
                if tries == 2:
                    raise AccountError(429, "slow_down", "Забагато спроб поспіль. Спробуй за хвилину") from None
                await asyncio.sleep(2)
        return {**held, "number": number, "ttl": LOGIN_TTL}

    async def _who(self, person: dict[str, Any]) -> None:
        """The address of the account, for the admin's list. A base with older rules has no such place."""
        if person.get("email"):
            try:
                await self.db("PUT", f"who/{person['uid']}", person, {"email": person["email"], "at": NOW})
            except (Denied, AccountError):
                pass

    async def _boss(self) -> bool:
        try:
            return await self.db("GET", f"admins/{self.state['acc']}", self.state) is True
        except (Denied, AccountError):
            return False

    async def set_tariff(self, title: str) -> dict[str, Any]:
        """For the admin's own account only (the rules refuse everybody else): to try how each tariff works."""
        if title and title not in TARIFFS:
            raise AccountError(422, "plan", "Немає такого тарифу")
        try:
            await self.mine("PATCH", "info", {"plan": title or None, "until": round((self.now() + 30 * 86400) * 1000) if title else None})
        except Denied:
            raise AccountError(403, "denied", "Це може лише адміністратор") from None
        return await self.me()

    def _full(self, keys: Keys, rows: dict[str, Any]) -> AccountError:
        if len(rows) < MAX_DEVICES:  # there is room, the tariff does not give it
            return only_one(keys, self._devices(keys, rows))
        return AccountError(409, "device_limit", f"На акаунті вже {MAX_DEVICES} пристрої. Прибери один, щоб додати новий", devices=self._devices(keys, rows))

    def _devices(self, keys: Keys, rows: dict[str, Any], seen: Any = None) -> list[dict[str, Any]]:
        out = []
        for slot, d in sorted(rows.items(), key=lambda x: x[1]["at"]):
            try:
                name = keys.open(d["name"], "device/" + d["uid"])
            except Exception:  # noqa: BLE001 - a damaged name must not hide the device from its owner
                name = "Невідомий пристрій"
            kind = d["kind"] if d["kind"] in KINDS else "pc"
            out.append({"id": short(d["uid"]), "name": name, "kind": kind, "created": d["at"] / 1000,
                        "seen": max(d["at"], table(seen).get(slot) or 0) / 1000, "current": d["uid"] == self.state.get("uid")})
        return out

    async def wait(self, lid: str, secret: str) -> dict[str, Any]:
        held = self.waiting.get(str(lid))
        if not held or not secrets.compare_digest(held["secret"], str(secret)):
            raise AccountError(404, "login", "Цей запит уже не діє")
        if held["until"] < self.now():
            return {"status": "expired"}
        if held["why"] == "letter":
            if not await self._confirmed(held["person"]):
                return {"status": "pending"}
            del self.waiting[lid]
            return {"status": "approved", **await self.create(held["person"], held["name"], held["device"], held["profile"])}
        who = held.get("person") or await self.device()
        answer = await self.db("GET", held["path"], who)
        if not answer or (held["why"] == "login" and answer.get("id") != lid):
            return {"status": "pending", "left": max(0, round(held["until"] - self.now()))}
        del self.waiting[lid]
        got = box_open(held["private"], answer["box"]) if answer.get("box") else {}
        if answer.get("no") == "full":
            raise AccountError(409, "device_limit", f"На акаунті вже {MAX_DEVICES} пристрої. Прибери один, щоб додати новий", devices=got["devices"])
        if answer.get("no"):
            return {"status": "denied"}
        out = await self._entered(got["acc"], unb64(got["key"]), got["slot"])
        try:
            await self.db("DELETE", held["path"].removesuffix("/answer") if held["why"] == "invite" else held["path"], self.state)
        except (Denied, AccountError):
            pass  # closed for this device alone, and useless by now
        await self._keep(held.get("password", ""))
        return {"status": "approved", **out}

    # --- Google ---------------------------------------------------------
    async def google(self, id_token: str, refresh: str, device: Any) -> dict[str, Any]:
        """The page on our Hosting has signed the person in and handed their Firebase keys to this computer."""
        user = ((await self.auth("lookup", {"idToken": str(id_token)})).get("users") or [{}])[0]
        if not user.get("localId") or not user.get("emailVerified"):
            raise AccountError(401, "google", "Google не підтвердив вхід. Спробуй ще раз")
        person = {"uid": user["localId"], "refresh": str(refresh), "email": user.get("email", "")}
        if await self.db("GET", f"a/{person['uid']}/pub", person):
            return await self._second_step(person, device)
        ticket = secrets.token_urlsafe(24)
        self.people = {ticket: person}
        return {"need_password": True, "ticket": ticket, "email": person["email"], "name": user.get("displayName", "")}

    async def google_finish(self, ticket: str, password: str, name: str, device: Any, profile: Any) -> dict[str, Any]:
        password, person = clean_password(password), self.people.get(str(ticket))
        if not person:
            raise AccountError(400, "ticket", "Час вийшов. Натисни «Увійти через Google» ще раз")
        new = await self.auth("update", {"idToken": await self.token(person), "password": password, "returnSecureToken": True})
        person = {**person, **({"refresh": new["refreshToken"]} if new.get("refreshToken") else {})}
        self.people = {}
        return await self.create(person, name, device, profile, google=True)

    # --- inside the account ---------------------------------------------
    async def me(self) -> dict[str, Any]:
        rows, seen, card, profile, info, spare, created, secret = await asyncio.gather(
            *(self.mine("GET", x) for x in ("devices", "seen", "card", "profile", "info")), self.mine("GET", "recovery", shallow="true"), self.mine("GET", "created"), self.mine("GET", "live/secret"))
        keys, info = self.keys, info or {}
        spare = set(spare or {}) - set(keys.open(secret, "secret").get("back", {}).values())
        card, until = keys.open(card, "card"), float(info.get("until") or 0)  # in the console the date is typed as seconds or milliseconds
        until = until / 1000 if until > 1e11 else until
        active = bool(info.get("plan")) and until > self.now()
        await self._who({"uid": self.state["acc"], "email": card["email"], "refresh": self.state["refresh"]})
        return {"id": self.state["acc"], "admin": await self._boss(), "email": card["email"], "email_ok": True, "google": bool(card.get("google")),
                "profile": keys.open(profile, "profile", pack=True), "created": created / 1000,
                "plan": {"title": str(info["plan"])[:30] if active else FREE, "until": until if active else None, "active": active},
                "devices": self._devices(keys, table(rows), seen), "max_devices": seats(info, self.now()), "recovery_left": len(spare)}

    # --- tariffs: the pay desk (deploy/pay) knows prices, the bank and the hardware
    @property
    def pay(self) -> str:
        """Its address, from the program itself and not from what an old version remembered. Empty: nothing is sold yet."""
        ours = home_config()
        return ours.get("pay", "") if ours.get("url") == self.url else self.cfg.get("pay", "") if self.cfg.get("emulator") else ""

    async def desk(self, path: str, body: dict[str, Any] | None = None, proof: bool = True) -> dict[str, Any]:
        if not self.pay:
            raise AccountError(503, "closed", "Оплата ще не працює")
        if body is not None:
            acc = self.state["acc"]
            body = {**body, "acc": acc, "token": await self.token(self.state)}
            if proof:
                body["hw"] = await asyncio.to_thread(HARDWARE.prove, f"skynet|{path}|{acc}|", round(self.now() * 1000))
        r = await self._send("GET" if body is None else "POST", f"{self.pay}/{path}", json=body)
        try:
            data = r.json()
        except ValueError:
            raise AccountError(502, "offline", "Каса не відповідає. Спробуй пізніше") from None
        if r.status_code >= 400:  # 401 would mean here that the whole account is signed out
            raise AccountError(403 if r.status_code == 401 else r.status_code, data.get("error", "pay"), data.get("text", "Каса не прийняла запит"))
        return data

    async def plans(self) -> dict[str, Any]:
        here = await asyncio.to_thread(HARDWARE.about)
        if not self.pay:
            return {"open": False, "plans": {}, "sub": None, "device": here}

        async def own() -> dict[str, Any]:
            try:
                return await self.desk("device", {})
            except AccountError as exc:
                return {"sub": None, "problem": exc.message}
        shown, mine = await asyncio.gather(self.desk("plans"), own())
        return {**shown, **mine, "device": here}

    async def set_profile(self, patch: dict[str, Any]) -> dict[str, Any]:
        new = clean_profile(self.keys.open(await self.mine("GET", "profile"), "profile", pack=True), patch)
        await self.mine("PUT", "profile", self.keys.seal(new, "profile", pack=True))
        return new

    async def _log(self, kind: str, text: str = "") -> str:
        try:
            rows = self.keys.open(await self.mine("GET", "log"), "log")
        except (TypeError, ValueError):
            rows = []
        return self.keys.seal([*rows[-49:], [round(self.now()), kind, text]], "log")

    async def _note(self, kind: str, text: str = "") -> None:
        await self.mine("PUT", "log", await self._log(kind, text))

    async def events(self) -> list[dict[str, Any]]:
        return [{"at": at, "kind": kind, "note": note} for at, kind, note in reversed(self.keys.open(await self.mine("GET", "log"), "log")[-20:])]

    # --- a yes without the password: another device of the account says it ------------
    # The password before a serious action is this program's own question (the base lets any device of the account do these),
    # so another device may answer it instead. The request lives in the sealed `live/secret`, which every device listens to.
    async def _sealed(self) -> dict[str, Any]:
        return self.keys.open(await self.mine("GET", "live/secret"), "secret")

    async def _put_sealed(self, value: dict[str, Any]) -> None:
        sealed = self.keys.seal(value, "secret")
        await self.mine("PUT", "live/secret", sealed)
        if self.live is not None:
            self.live["secret"] = sealed

    def _fresh(self, req: Any, cid: str) -> bool:
        return bool(req) and req.get("id") == cid and -30 < self.now() - req["at"] < CONFIRM_TTL

    async def ask_confirm(self, what: str, device: str) -> dict[str, Any]:
        if what not in CONFIRM:
            raise AccountError(422, "confirm", "Це підтверджується лише паролем")
        rows, me = table(await self.mine("GET", "devices")), self.state["uid"]
        if not any(d["uid"] != me and short(d["uid"]) != device for d in rows.values()):
            raise AccountError(409, "alone", "Немає іншого пристрою, який міг би підтвердити. Впиши пароль")
        req = {"id": secrets.token_hex(8), "uid": me, "what": what, "device": device, "number": secrets.randbelow(90) + 10, "at": int(self.now())}
        await self._put_sealed({**await self._sealed(), "ok": req})
        return {"id": req["id"], "number": req["number"], "ttl": CONFIRM_TTL}

    async def confirm_state(self, cid: str) -> dict[str, Any]:
        req = (await self._sealed()).get("ok")
        if not self._fresh(req, cid):
            return {"status": "expired"}
        return {"status": {None: "pending", True: "approved", False: "denied"}[req.get("said")]}

    async def _allow(self, what: str, b: dict[str, Any], device: str = "") -> None:
        """Before something serious: the password, or the yes another device gave to exactly this, once."""
        if not (cid := str(b.get("approval") or "")):
            await self._again(str(b.get("password") or ""))
            return
        sealed = await self._sealed()
        req = sealed.get("ok")
        if not (self._fresh(req, cid) and req.get("said") is True and (req["uid"], req["what"], req["device"]) == (self.state["uid"], what, device)):
            raise AccountError(403, "confirm", "Підтвердження вже не діє. Спробуй ще раз")
        del sealed["ok"]
        await self._put_sealed(sealed)

    async def _confirm_ask(self) -> list[dict[str, Any]]:
        """What another device of this account wants a yes to."""
        req, me = self._secret().get("ok"), self.state["uid"]
        if not req or req.get("said") is not None or req["uid"] == me or short(me) == req["device"] or not self._fresh(req, req["id"]):
            return []
        named = {d["id"]: d for d in self._devices(self.keys, table(await self.mine("GET", "devices")))}
        who = named.get(short(req["uid"]))
        if not who:
            return []
        target = named.get(req["device"], {}).get("name", "")
        text = CONFIRM[req["what"]] + (f" «{target}»" if target else "")
        return [{"id": "ok-" + req["id"], "why": "confirm", "text": text, "device": who["name"], "kind": who["kind"],
                 "choices": self._choices({"id": "ok-" + req["id"], "number": req["number"]}), "left": round(req["at"] + CONFIRM_TTL - self.now())}]

    async def _say(self, cid: str, ok: bool, number: Any) -> dict[str, Any]:
        sealed = await self._sealed()
        req = sealed.get("ok")
        if not self._fresh(req, cid) or req.get("said") is not None or req["uid"] == self.state["uid"] or short(self.state["uid"]) == req["device"]:
            raise AccountError(404, "login", "Цей запит уже не діє")
        req["said"] = good = bool(ok) and number == req["number"]
        await self._put_sealed(sealed)
        return {"status": "approved"} if good else {"status": "denied", "wrong_number": bool(ok)}

    async def new_password(self, password: str) -> dict[str, Any]:
        """The person set a new one from the letter. Sign in with it once, so that it opens the copy of the key again."""
        await self._again(password)
        await self._keep(password)
        return {"ok": True}

    async def forgot(self) -> dict[str, Any]:
        return await self.letter(self.keys.open(await self.mine("GET", "card"), "card")["email"])

    async def _again(self, password: str) -> dict[str, Any]:
        """The password once more, before something serious."""
        try:
            return await self._password(self.keys.open(await self.mine("GET", "card"), "card")["email"], password)
        except AccountError as exc:
            if exc.code == "wrong":
                raise AccountError(403, "wrong", "Пароль не підійшов") from None
            raise

    async def unlock(self, b: dict[str, Any]) -> dict[str, Any]:
        await self._allow("unlock", b)
        return {"ok": True}

    async def _new_secret(self, *gone: str) -> dict[str, Any]:
        """After devices are taken out, the codes they could still show must stop working, and so must their own way back."""
        old = self.keys.open(await self.mine("GET", "live/secret"), "secret")
        back = old.get("back", {})  # device -> the name of its entry in `recovery` (a phone installs the app again)
        return {"live/secret": self.keys.seal({**old, "code": secrets.token_hex(20), "back": {u: h for u, h in back.items() if u not in gone}}, "secret"),
                **{f"recovery/{back[u]}": None for u in gone if u in back}}

    async def remove_device(self, device: str, b: dict[str, Any]) -> dict[str, Any]:
        await self._allow("remove", b, device)
        rows = table(await self.mine("GET", "devices"))
        slot = next((s for s, d in rows.items() if short(d["uid"]) == device), "")
        if not slot:
            raise AccountError(404, "device", "Такого пристрою вже немає")
        uid = rows[slot]["uid"]
        name = self._devices(self.keys, {slot: rows[slot]})[0]["name"]
        await self.mine("PATCH", "", {f"devices/{slot}": None, f"seen/{slot}": None, f"known/{uid}": None, f"far/{uid}": None,
                                      **await self._new_secret(uid), "log": await self._log("device_removed", name)})
        if uid == self.state["uid"]:
            self.forget(self.state["acc"])
            return {"ok": True, "signed_out": True}
        return await self.me()

    async def logout(self) -> dict[str, Any]:
        """Frees the place. The device stays known, so its owner can come back with the password alone."""
        acc, key = self.state["acc"], self.state["key"]
        rows = table(await self.mine("GET", "devices"))
        slots = [s for s, d in rows.items() if d["uid"] == self.state["uid"]]
        await self.mine("PATCH", "", {**{f"devices/{s}": None for s in slots}, **{f"seen/{s}": None for s in slots},
                                      f"known/{self.state['uid']}": True, f"far/{self.state['uid']}": None, "log": await self._log("logout")})
        self.forget(acc)
        self.state["keys"][acc] = key
        self.save()
        return {"ok": True, "signed_out": True}

    async def change_password(self, old: str, new: str) -> dict[str, Any]:
        new, person = clean_password(new), await self._again(old)
        await self.auth("update", {"idToken": await self.token(person), "password": new, "returnSecureToken": True})
        rows, known = table(await self.mine("GET", "devices")), await self.mine("GET", "known") or {}
        others = [s for s, d in rows.items() if d["uid"] != self.state["uid"]]
        await self.mine("PATCH", "", {**{f"devices/{s}": None for s in others}, **{f"seen/{s}": None for s in others}, **{f"known/{u}": None for u in known},
                                      **{f"far/{rows[s]['uid']}": None for s in others},
                                      "live/ask": None, **await self._new_secret(*(rows[s]["uid"] for s in others), *(u for u in known if u != self.state["uid"])), "log": await self._log("password_changed")})
        await self._keep(new)
        return await self.me()

    async def new_recovery(self, b: dict[str, Any]) -> dict[str, Any]:
        await self._allow("recovery", b)
        acc, key, codes = self.state["acc"], unb64(self.state["key"]), [random_code(10) for _ in range(RECOVERY_CODES)]
        closed = await asyncio.gather(*(asyncio.to_thread(recovery_seal, acc, c, key) for c in codes))
        mine = self.keys.open(await self.mine("GET", "live/secret"), "secret").get("back", {}).values()
        old = set(await self.mine("GET", "recovery", shallow="true") or {}) - set(mine)
        await self.mine("PATCH", "", {**{f"recovery/{h}": None for h in old}, **{f"recovery/{h}": v for h, v in closed}, "log": await self._log("recovery_new")})
        return {"recovery": [c[:5] + "-" + c[5:] for c in codes]}

    async def delete(self, password: str) -> dict[str, Any]:
        person = await self._again(password)
        await self.mine("DELETE", "")
        await self.auth("delete", {"idToken": await self.token(person)})
        self.forget(self.state["acc"])
        return {"ok": True, "signed_out": True}

    # --- the line to the base -------------------------------------------
    def quiet(self) -> None:
        if self.listener:
            self.listener.cancel()
        self.listener, self.live, self.live_at, self.streaming, self.invited, self.seen_at = None, None, 0.0, False, None, 0.0
        self.knocks = []

    async def _listen(self) -> None:
        """Changes come by themselves over one open connection, so questions from the window cost nothing."""
        rest = 2.0
        while time.time() - self.asked_at < LISTEN:
            try:
                params = {**self.db_query, "auth": await self.token(self.state)}
                async with self._http().stream("GET", f"{self.db_url}/a/{self.state['acc']}/live.json", params=params, headers={"Accept": "text/event-stream"},
                                               timeout=httpx.Timeout(40, read=75)) as r:
                    if r.status_code != 200:
                        raise httpx.ReadError("no line")
                    kind = ""
                    async for line in r.aiter_lines():
                        if line.startswith("event:"):
                            kind = line[6:].strip()
                        elif line.startswith("data:"):
                            if kind in ("cancel", "auth_revoked"):
                                break
                            if kind in ("put", "patch"):
                                self._heard(kind, json.loads(line[5:]))
                                self.streaming, rest = True, 2.0
                                await self._judge()
                            if time.time() - self.asked_at > LISTEN:
                                break
            except (httpx.HTTPError, ValueError, AccountError, Denied):
                pass
            self.streaming = False
            await asyncio.sleep(rest)
            rest = min(rest * 2, 60)

    def _heard(self, kind: str, msg: dict[str, Any]) -> None:
        path, data = msg["path"].strip("/"), msg["data"]
        changes = {path: data} if kind == "put" else {f"{path}/{k}".strip("/"): v for k, v in (data or {}).items()}
        for where, value in changes.items():
            if not where:
                self.live = dict(value or {})
                continue
            node = self.live = self.live if self.live is not None else {}
            *way, last = where.split("/")
            for part in way:
                node = node.setdefault(part, {})
            if value is None:
                node.pop(last, None)
            else:
                node[last] = value
        self.live_at = time.time()

    async def look(self, fresh: bool = False) -> dict[str, Any]:
        self.asked_at = time.time()
        if self.listener is None or self.listener.done():
            self.listener = asyncio.create_task(self._listen())
        if fresh or self.live is None or not (self.streaming or time.time() - self.live_at < 8):
            self.live = await self.mine("GET", "live") or {}
            self.live_at = time.time()
        return self.live

    # --- Skynet Defense -------------------------------------------------
    def _secret(self) -> dict[str, str]:
        return self.keys.open((self.live or {})["secret"], "secret")

    async def defense(self) -> dict[str, Any]:
        live = await self.look()
        if time.time() - self.seen_at > 900:
            self.seen_at = time.time()
            await self.mine("PUT", f"seen/{self.state['slot']}", NOW)
        await self._judge()
        now, asks = self.now(), []
        for ask in await self._asks():
            if not ask.get("code") and now < ask["until"]:
                asks.append({"id": ask["id"], "why": ask["why"], "device": ask["name"], "kind": ask["kind"], "choices": self._choices(ask), "left": round(ask["until"] - now)})
        asks += await self._confirm_ask()
        step = int(now // CODE_STEP)
        return {"code": rolling(self._secret()["code"], step), "left": round((step + 1) * CODE_STEP - now, 1), "step": CODE_STEP,
                "rev": live.get("rev") or 0, "requests": asks}

    def _choices(self, ask: dict[str, Any]) -> list[int]:
        if ask["id"] not in self.choices:
            others = secrets.SystemRandom().sample([n for n in range(10, 100) if n != ask["number"]], 2)
            mixed = [ask["number"], *others]
            secrets.SystemRandom().shuffle(mixed)
            self.choices = {**dict(list(self.choices.items())[-20:]), ask["id"]: mixed}
        return self.choices[ask["id"]]

    async def _asks(self) -> list[dict[str, Any]]:
        out, found = [], []
        if (self.live or {}).get("ask"):
            found.append(("login", self.live["ask"], self.live["ask"]["id"]))  # type: ignore[index]
        if self.invited and not self.invited["answered"]:
            if self.invited["claim"] is None and self.now() < self.invited["until"]:
                self.invited["claim"] = await self.db("GET", f"invites/{self.invited['name']}/claim", self.state)
        self.knocks = [k for k in self.knocks if not k["answered"] and k["claim"]["at"] / 1000 + LOGIN_TTL > self.now()]
        for one in [*self.knocks, *([self.invited] if self.invited and not self.invited["answered"] else [])]:
            if one["claim"]:
                found.append(("invite", one["claim"], one["name"][:16]))
        for why, ask, lid in found:
            try:
                got = box_open(self._secret()["box"], ask["box"])
                name, kind = clean_device(got)
                out.append({"id": lid, "why": why, "uid": str(ask["uid"]), "pub": ask["pub"], "until": ask["at"] / 1000 + LOGIN_TTL, "name": name, "kind": kind,
                            "number": int(got["number"]), "code": str(got.get("code") or ""), "replace": str(got.get("replace") or "")})
            except Exception:  # noqa: BLE001 - whoever knows the password can write anything here
                log.info("a sign-in request could not be read")
        return out

    async def _judge(self) -> None:
        """A sign-in with a Defense code needs no question: the code itself is the yes. Any trusted device that is awake checks it."""
        if not (self.live or {}).get("ask"):
            return
        async with self.judging:
            for ask in await self._asks():
                if not ask["code"] or ask["until"] < self.now():
                    continue
                secret, now = self._secret()["code"], int(self.now() // CODE_STEP)
                step = next((s for s in (now, now - 1) if secrets.compare_digest(rolling(secret, s), ask["code"])), None)
                try:
                    if step is None or await self.mine("GET", f"burned/{step}"):
                        await self._answer(ask, "bad_code", "bad_code")
                    else:
                        try:
                            await self._admit(ask, {f"burned/{step}": NOW})
                        except AccountError as exc:
                            if exc.code != "device_limit":
                                raise
                            await self._answer(ask, "full", "", {"devices": exc.extra["devices"]})
                except Denied:
                    pass  # another trusted device was faster
                if self.live and (self.live.get("ask") or {}).get("id") == ask["id"]:
                    self.live.pop("ask")

    async def _admit(self, ask: dict[str, Any], more: dict[str, Any] | None = None) -> None:
        rows, old = table(await self.mine("GET", "devices")), await self.mine("GET", "burned", shallow="true") or {}
        slot = next((s for s, d in rows.items() if d["uid"] == ask["uid"] or (ask["replace"] and short(d["uid"]) == ask["replace"])), "") \
            or (next((s for s in SLOTS if s not in rows), "") if len(rows) < seats(await self.mine("GET", "info"), self.now()) else "")
        if not slot:
            raise self._full(self.keys, rows)
        put: dict[str, Any] = {f"devices/{slot}": self._row(self.keys, ask["uid"], ask["name"], ask["kind"]), f"seen/{slot}": None,
                               "log": await self._log("device_added" if ask["code"] else "approved", ask["name"]), **(more or {})}
        put.update({f"burned/{s}": None for s in old if int(s) < self.now() // CODE_STEP - 20})
        await self._answer(ask, "", "", {"acc": self.state["acc"], "key": self.state["key"], "slot": slot}, put)

    async def _answer(self, ask: dict[str, Any], no: str, event: str, box: dict[str, Any] | None = None, more: dict[str, Any] | None = None) -> None:
        put = dict(more or {})
        if event:
            put["log"] = await self._log(event, ask["name"])
        answer = {**({"no": no} if no else {}), **({"box": box_seal(ask["pub"], box)} if box else {})}
        if ask["why"] == "login":
            await self.mine("PATCH", "", {**put, "live/ask": None, "answer": {"id": ask["id"], **answer}})
        else:
            if put:
                await self.mine("PATCH", "", put)
            one = next(i for i in [*self.knocks, self.invited] if i and i["name"][:16] == ask["id"])
            await self.db("PUT", f"invites/{one['name']}/answer", self.state, answer)
            one["answered"] = True

    async def decide(self, lid: str, ok: bool, number: Any) -> dict[str, Any]:
        await self.look()
        if str(lid).startswith("ok-"):
            return await self._say(str(lid)[3:], ok, number)
        ask = next((a for a in await self._asks() if a["id"] == lid and not a["code"] and a["until"] > self.now()), None)
        if not ask:
            raise AccountError(404, "login", "Цей запит уже не діє")
        good = ok and number == ask["number"]
        try:
            await (self._admit(ask) if good else self._answer(ask, "denied", "denied"))
        except Denied:
            raise AccountError(404, "login", "Цей запит уже не діє") from None
        if ask["why"] == "login" and self.live:
            self.live.pop("ask", None)
        return {"status": "approved"} if good else {"status": "denied", "wrong_number": ok}

    # --- the QR for a new device ----------------------------------------
    async def invite(self) -> dict[str, Any]:
        from .server import qr_svg

        rows = table(await self.mine("GET", "devices"))
        if len(rows) >= seats(await self.mine("GET", "info"), self.now()):
            raise self._full(self.keys, rows)
        await self._burn_invite()
        code, public = random_code(8), await self._public()
        name = invite_name(code)
        await self.db("PUT", f"invites/{name}", self.state, {"p": self.state["acc"], "pub": public, "until": round((self.now() + INVITE_TTL) * 1000)})
        self.invited = {"name": name, "until": self.now() + INVITE_TTL, "claim": None, "answered": False}
        pretty = code[:4] + "-" + code[4:]
        return {"id": name[:16], "code": pretty, "ttl": INVITE_TTL, "url": f"{self.url}/d#{pretty}", "qr": qr_svg(f"{self.url}/d#{pretty}")}

    async def _public(self) -> str:
        from cryptography.hazmat.primitives import serialization

        from .e2e import _point

        await self.look()
        return b64(_point(serialization.load_der_private_key(unb64(self._secret()["box"]), None).public_key()))  # type: ignore[arg-type]

    async def _burn_invite(self) -> None:
        """The code works no more. A device that has shown it already keeps waiting: closing the QR must not take the question away."""
        one, self.invited = self.invited, None
        if not one or one["answered"]:  # an answer is still on its way to the new device, which clears it itself
            return
        one["claim"] = one["claim"] or await self.db("GET", f"invites/{one['name']}/claim", self.state)
        if one["claim"]:
            self.knocks.append(one)
            return
        try:
            await self.db("DELETE", f"invites/{one['name']}", self.state)
        except Denied:
            pass

    async def cancel_invite(self) -> dict[str, Any]:
        await self._burn_invite()
        return {"ok": True}

    async def claim(self, code: str, device: Any) -> dict[str, Any]:
        name, me, (title, kind) = invite_name(clean_code(str(code))), await self.device(), clean_device(device)
        found = await self.db("GET", f"invites/{name}", me)
        number, (private, public) = secrets.randbelow(90) + 10, new_pair()
        try:
            if not found or found.get("claim"):
                raise Denied
            await self.db("PUT", f"invites/{name}/claim", me, {"uid": me["uid"], "pub": public, "at": NOW,
                                                               "box": box_seal(found["pub"], {"name": title, "kind": kind, "number": number})})
        except Denied:
            raise AccountError(400, "invite", "Код не підійшов або вже згорів. Попроси новий") from None
        held = self._hold(why="invite", private=private, until=self.now() + LOGIN_TTL, path=f"invites/{name}/answer")
        return {**held, "number": number, "ttl": LOGIN_TTL}

    # --- synced data ----------------------------------------------------
    async def pull(self, since: int) -> dict[str, Any]:
        rows = await self.mine("GET", "items", orderBy='"rev"', startAt=str(since + 1), limitToFirst=str(PAGE)) or {}
        keys, items = self.keys, []

        def unpack() -> None:
            for name, row in sorted(rows.items(), key=lambda x: x[1]["rev"]):
                try:
                    it = keys.open(row["d"], "item/" + name, pack=True)
                except Exception:  # noqa: BLE001 - one damaged item must not stop the others
                    log.warning("an item in the account could not be opened")
                    continue
                items.append({"kind": it["k"], "id": it["i"], "updated": it["u"], "rev": row["rev"], "data": it["v"]})

        await asyncio.to_thread(unpack)
        return {"items": items, "rev": max((r["rev"] for r in rows.values()), default=since), "more": len(rows) == PAGE}

    async def push(self, items: list[dict[str, Any]]) -> dict[str, Any]:
        """The same contract as `Accounts.push`. One write for each item: the rules count every byte and every revision."""
        taken: list[str] = []
        revs: dict[str, int] = {}
        stale: list[str] = []
        keys = self.keys
        if tariff(await self.mine("GET", "info"), self.now())[0] == "Про":
            raise AccountError(403, "plan", "У тарифі «Про» синхронізації немає: усе лишається на цьому пристрої")
        async with self.pushing:
            rev, used = await self._counters()
            for it in items[:200]:
                kind, iid, data, base = it.get("kind"), str(it.get("id") or "")[:80], it.get("data"), it.get("base")
                if kind not in SYNC_KINDS or not iid:
                    raise AccountError(400, "item", "Невідомий запис")
                if data is not None and len(json.dumps(data, ensure_ascii=False).encode(errors="replace")) > MAX_ITEM:
                    raise AccountError(413, "too_big", "Розмова завелика для збереження в акаунті")
                name, updated = keys.name(kind, iid), min(float(it.get("updated") or 0), self.now() + 60)
                text = await asyncio.to_thread(keys.seal, {"k": kind, "i": iid, "u": updated, "v": data}, "item/" + name, True)
                for tries in range(40):
                    old_rev, old_size = (0, 0) if base == 0 and tries == 0 else await asyncio.gather(
                        *(self.mine("GET", f"items/{name}/{x}") for x in ("rev", "size")))
                    if isinstance(base, int):
                        if (old_rev or 0) > base:
                            stale.append(f"{kind}/{iid}")
                            break
                    elif old_rev and keys.open(await self.mine("GET", f"items/{name}/d"), "item/" + name, pack=True)["u"] >= updated:
                        break
                    total = used + len(text) - (old_size or 0)
                    try:
                        await self.db("PATCH", f"a/{self.state['acc']}", self.state, {
                            f"items/{name}": {"rev": rev + 1, "size": len(text), "d": text}, "last": name, "used": total, "live/rev": rev + 1})
                    except Denied:  # another device wrote in between, or there is no room
                        await self.why()
                        was = (rev, used)
                        rev, used = await self._counters()
                        if tries and was == (rev, used):
                            raise AccountError(413, "full", "Сховище акаунта заповнене") from None
                        await asyncio.sleep(random.random() * min(tries, 5) / 10)
                        continue
                    rev, used = rev + 1, total
                    taken.append(iid)
                    revs[f"{kind}/{iid}"] = rev
                    break
                else:
                    stale.append(f"{kind}/{iid}")
        if self.live is not None:
            self.live["rev"] = max(rev, self.live.get("rev") or 0)
        return {"rev": rev, "saved": taken, "revs": revs, "stale": stale}

    async def _counters(self) -> tuple[int, int]:
        rev, used = await asyncio.gather(self.mine("GET", "live/rev"), self.mine("GET", "used"))
        return rev or 0, used or 0
