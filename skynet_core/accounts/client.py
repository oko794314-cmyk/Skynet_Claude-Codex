"""This computer's side of the account: the session, the choice of server, and `/account/...` for the window.

The window never sees the session key: the core keeps it in a protected file and adds it to each call.
"""

from __future__ import annotations

import base64
import hashlib
import json
import os
import platform
import re
import secrets
import sys
import time
import webbrowser
from pathlib import Path
from typing import Any
from urllib.parse import parse_qs, urlencode, urlsplit

import httpx
from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import HTMLResponse, JSONResponse
from starlette.concurrency import run_in_threadpool

from ..reminders import windows_toast
from .crypto import read_secret, write_secret
from .far import Desk, Far
from .fire import Fire, find_config, home_config
from .server import create_accounts_app
from .share import Share
from .store import AccountError, Accounts

CALLBACK = "/account/google/callback"


def home_server() -> str:
    """Where accounts live in this release: the address of our Firebase Hosting (`firebase.bat` writes it down) or of an own server.
    Empty: on the person's own computer until they enter an address."""
    try:
        written = Path(__file__).with_name("home.txt").read_text(encoding="utf-8").strip()
    except OSError:
        written = ""
    return os.environ.get("SKYNET_ACCOUNT_SERVER", written or home_config().get("url", ""))


HOME_SERVER = home_server()
WITH_DEVICE = {"register", "login", "restart", "by-letter", "reset", "claim", "google/finish"}


def device_kind() -> str:
    if sys.platform == "win32":  # pragma: no cover
        import ctypes

        status = (ctypes.c_ubyte * 12)()
        if ctypes.windll.kernel32.GetSystemPowerStatus(ctypes.byref(status)) and not status[1] & 128:
            return "laptop"
    return "pc"


def clean_server(url: str) -> str:
    url = url.strip().rstrip("/")
    if not url:
        return ""
    parts = urlsplit(url)
    if parts.scheme != "https" and not (parts.scheme == "http" and parts.hostname in ("127.0.0.1", "localhost")):
        raise AccountError(400, "server", "Адреса сервера має починатися з https://")
    if not parts.hostname or parts.path or parts.query or parts.username:
        raise AccountError(400, "server", "Встав лише адресу, наприклад https://account.example.com")
    return url


class AccountClient:
    def __init__(self, data_dir: Path | None) -> None:
        self.folder = data_dir / "accounts" if data_dir else None
        self.file = data_dir / "account.session" if data_dir else None
        self.state: dict[str, Any] = {"server": "", "token": "", "known": {}}
        if self.file:
            try:
                self.state.update(json.loads(read_secret(self.file) or b"{}"))
            except (OSError, ValueError):
                pass  # another Windows user or a damaged file: sign in again
        if not self.state["server"] and HOME_SERVER:
            # Early copies kept the account on this computer only, so the phone never met it. The release has one
            # account for every device: the person signs in once more, what is on this computer stays.
            if self.state["token"]:
                self.state.update(token="", moved=True)
            self.state["server"] = clean_server(HOME_SERVER)
        self.told: set[str] = set()
        self.app: Any = None
        self.share: Share | None = None
        self.google: dict[str, Any] = {}
        self.fire: Fire | None = None
        self.far = Far(self)

    async def firebase(self) -> Fire | None:
        """Set when the chosen address is a Firebase site. What the site said is remembered: without internet it stays Firebase."""
        server = self.state["server"]
        if not server:
            return None
        if (self.state.get("site") or {}).get("url") != server:
            self.state["site"] = {"url": server, "config": await find_config(server)}
            self.save()
        cfg = self.state["site"]["config"]
        if not cfg:
            return None
        if self.fire is None or self.fire.url != server:
            if self.fire:
                self.fire.quiet()
            self.fire = Fire(server, cfg, self.state, self.save)
        return self.fire

    def save(self) -> None:
        if self.file:
            write_secret(self.file, json.dumps(self.state).encode())

    def local(self) -> Any:
        if self.app is None:
            self.app = create_accounts_app(Accounts(self.folder), lambda: self.share.url if self.share else "",
                                           lambda: "cloudflare" if self.share and self.share.on else "")
            self.share = Share(self.app)
        return self.app

    async def call(self, method: str, path: str, body: Any = None, query: str = "") -> tuple[int, Any]:
        server, token = self.state["server"], self.state["token"]
        if fire := await self.firebase():
            status, data = await fire.handle(method, path, body, query)
        else:
            try:
                if server:
                    client = httpx.AsyncClient(base_url=server, timeout=40)
                else:
                    app = await run_in_threadpool(self.local)
                    client = httpx.AsyncClient(transport=httpx.ASGITransport(app), base_url="http://127.0.0.1", timeout=40)
                async with client:
                    r = await client.request(method, f"/v1/{path}" + (f"?{query}" if query else ""),
                                             content=None if body is None else json.dumps(body, ensure_ascii=False).encode(errors="replace"),
                                             headers={"Content-Type": "application/json", **({"Authorization": "Bearer " + token} if token else {})})
                data = r.json()
            except (httpx.HTTPError, ValueError) as exc:
                raise AccountError(502, "offline", "Сервер акаунтів не відповідає") from exc
            status = r.status_code
        if isinstance(data, dict):
            if token == self.state["token"] and token and (
                    data.get("signed_out") or (status == 401 and (data.get("error") or {}).get("code") == "signed_out")):
                self.state["token"] = ""  # signed out here, or removed from another device
                self.save()
            if data.get("token"):
                self.state["token"] = data.pop("token")
                self.state["known"][self.known_key(data["me"]["email"])] = data.pop("known", "")
                self.save()
                if self.state.pop("moved", False):
                    data["moved"] = True
                    self.save()
        return status, data

    def known_key(self, email: str) -> str:
        return hashlib.sha256(f"{self.state['server']}|{str(email).strip().lower()}".encode()).hexdigest()[:24]

    def device(self) -> dict[str, str]:
        return {"name": platform.node() or "Комп'ютер", "kind": device_kind()}

    def fill(self, path: str, body: Any) -> Any:
        if path in WITH_DEVICE and isinstance(body, dict):
            body = {**body, "device": self.device()}
            if path in ("login", "reset"):
                body["known"] = self.state["known"].get(self.known_key(body.get("email", "")), "")
        return body

    async def tell_away(self, defense: Any) -> None:
        """Somebody is signing in and the person does not see the window: a Windows notification, once for each request."""
        for r in (defense.get("requests") or []) if isinstance(defense, dict) else []:
            if r["id"] not in self.told:
                self.told.add(r["id"])
                await windows_toast(f"«{r['device']}» хоче увійти у твій акаунт. Відкрий Скайнета й підтвердь або відхили.")

    def stop(self) -> None:
        if self.fire:
            self.fire.quiet()
        if self.share:
            self.share.stop()


def account_router(client: AccountClient) -> APIRouter:
    router = APIRouter()

    def refuse(exc: AccountError) -> HTTPException:
        return HTTPException(exc.status, {"code": exc.code, "message": exc.message, **exc.extra})

    @router.get("/account/session")
    async def session() -> dict[str, Any]:
        out: dict[str, Any] = {"signed_in": bool(client.state["token"]), "server": client.state["server"], "device": client.device(),
                               "shared": client.share.url if client.share else "", "moved": bool(client.state.get("moved"))}
        if out["signed_in"]:
            try:
                status, me = await client.call("GET", "me")
                if status == 200:
                    out["me"] = me
                elif not client.state["token"]:
                    out["signed_in"], out["removed"] = False, True
                else:
                    out["problem"] = me["error"]["message"]
            except AccountError as exc:
                out["problem"] = exc.message
        return out

    @router.get("/account/info")
    async def info() -> dict[str, Any]:
        try:
            return (await client.call("GET", "info"))[1]
        except AccountError as exc:
            raise refuse(exc) from exc

    @router.get("/account/far")
    async def far() -> dict[str, Any]:
        """May the phone run this computer."""
        try:
            return await client.far.status()
        except AccountError as exc:
            raise refuse(exc) from exc

    @router.put("/account/far")
    async def set_far(body: dict[str, Any]) -> dict[str, Any]:
        try:
            return await client.far.switch(body.get("on") is True)
        except AccountError as exc:
            raise refuse(exc) from exc

    @router.put("/account/server")
    async def server(body: dict[str, Any]) -> dict[str, Any]:
        """Moves this computer to another account server ('' = the one inside the core). Signs out here."""
        old = dict(client.state)
        try:
            url = clean_server(str(body.get("url") or ""))
            client.state.update(server=url, token="", chosen=True)
            _, found = await client.call("GET", "info")
            if not isinstance(found, dict) or found.get("skynet") != "accounts":
                raise AccountError(400, "server", "За цією адресою немає сервера Скайнета")
        except AccountError as exc:
            client.state = old
            raise refuse(exc) from exc
        if old["server"] != url:
            client.state.pop("fire", None)
            client.fire = None
            await client.firebase()
        client.save()
        return {"server": url}

    @router.post("/account/share")
    async def share(body: dict[str, Any]) -> dict[str, Any]:
        """Opens (or closes) this computer's account server for a phone or another PC."""
        if client.state["server"]:
            raise HTTPException(400, "Акаунт уже на спільному сервері")
        await run_in_threadpool(client.local)
        assert client.share is not None
        try:
            return {"url": await run_in_threadpool(client.share.start) if body.get("on") else await run_in_threadpool(client.share.stop) or ""}
        except AccountError as exc:
            raise refuse(exc) from exc

    @router.post("/account/google/start")
    async def google_start(request: Request) -> dict[str, Any]:
        cid = (await info()).get("google")
        if not cid:
            raise HTTPException(400, "Вхід через Google ще не ввімкнено")
        verifier = secrets.token_urlsafe(48)
        client.google = {"state": secrets.token_urlsafe(24), "nonce": secrets.token_urlsafe(16), "verifier": verifier,
                         "redirect": f"http://127.0.0.1:{request.url.port}{CALLBACK}", "at": time.time(), "result": None}
        g = client.google
        if fire := await client.firebase():  # the page on Hosting signs in and sends the result back here
            await run_in_threadpool(webbrowser.open, f"{fire.url}/google#" + urlencode({"port": request.url.port, "state": g["state"]}))
            return {"ok": True}
        url = "https://accounts.google.com/o/oauth2/v2/auth?" + urlencode({
            "client_id": cid, "redirect_uri": g["redirect"], "response_type": "code", "scope": "openid email profile",
            "state": g["state"], "nonce": g["nonce"], "code_challenge_method": "S256", "prompt": "select_account",
            "code_challenge": base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).rstrip(b"=").decode()})
        await run_in_threadpool(webbrowser.open, url)
        return {"ok": True}

    @router.get("/account/google/status")
    async def google_status() -> dict[str, Any]:
        result = client.google.get("result")
        if result is not None:
            client.google = {}
        return {"result": result, "waiting": bool(client.google) and time.time() - client.google["at"] < 600}

    @router.get(CALLBACK)
    async def google_callback(state: str = "", code: str = "", error: str = "") -> HTMLResponse:
        """Google sends the browser here. The only call without the launch token; `state` proves that we asked."""
        return await google_done(state, {"code": code}, bool(error or not code))

    @router.post(CALLBACK)
    async def google_page(request: Request) -> HTMLResponse:
        """The same from our Firebase page: a form, so that the keys do not stay in the browser's history."""
        form = {k: v[0] for k, v in parse_qs((await request.body())[:20_000].decode(errors="replace")).items()}
        given = {k: form.get(k, "") for k in ("id_token", "refresh_token")}
        return await google_done(form.get("state", ""), given, not all(given.values()))

    async def google_done(state: str, given: dict[str, str], failed: bool) -> HTMLResponse:
        g = client.google
        if not g or not g.get("state") or not secrets.compare_digest(state, g["state"]) or time.time() - g["at"] > 600:
            return HTMLResponse("<meta charset=utf-8><p>Цей вхід уже не діє. Повернись у Скайнет і натисни ще раз.", 400)
        g["state"] = ""
        try:
            if failed:
                raise AccountError(400, "google", "Вхід через Google скасовано")
            body = {**given, "verifier": g["verifier"], "redirect": g["redirect"], "nonce": g["nonce"], "device": client.device()}
            _, g["result"] = await client.call("POST", "google", body)
        except AccountError as exc:
            g["result"] = {"error": {"code": exc.code, "message": exc.message}}
        return HTMLResponse("<!doctype html><meta charset=utf-8><title>Скайнет</title><body style='background:#14110F;color:#F5EBDD;"
                            "font:600 22px system-ui;display:grid;place-items:center;height:90vh'>Готово. Повертайся у Скайнет.")

    @router.api_route("/account/v1/{path:path}", methods=["GET", "POST", "PATCH", "DELETE"])
    async def forward(path: str, request: Request) -> JSONResponse:
        if not re.fullmatch(r"[a-z0-9]+([/-][a-z0-9]+)*", path):
            raise HTTPException(404, "Немає такої дії")
        try:
            raw = await request.body()
            body = client.fill(path, json.loads(raw)) if raw else None
            status, data = await client.call(request.method, path, body, request.url.query)
            if path == "defense" and request.query_params.get("away") and status == 200:
                await client.tell_away(data)
        except ValueError as exc:
            raise HTTPException(400, "Некоректний запит") from exc
        except AccountError as exc:
            raise refuse(exc) from exc
        return JSONResponse(data, status_code=status)

    return router
