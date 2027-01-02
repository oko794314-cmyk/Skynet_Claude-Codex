"""HTTP face of the account base (`/v1/...`) and the small phone page behind the QR (`/d`).

This app never touches the computer: it is safe to put it on the internet while the core stays on 127.0.0.1.
"""

from __future__ import annotations

import io
import logging
import os
import smtplib
import ssl
import threading
import time
from email.message import EmailMessage
from pathlib import Path
from typing import Any, Callable

import httpx
from fastapi import Depends, FastAPI, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse
from pydantic import BaseModel, Field

from .store import AccountError, Accounts

log = logging.getLogger(__name__)
COOKIE = "skynet_device"
PAGE = Path(__file__).parent / "web" / "d.html"
MAX_BODY = 12_000_000
GOOGLE_TOKEN = "https://oauth2.googleapis.com/token"
CSP = ("default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; connect-src 'self'; "
       "base-uri 'none'; form-action 'none'; frame-ancestors 'none'")


class Device(BaseModel):
    name: str = ""
    kind: str = "pc"


class Register(BaseModel):
    email: str
    password: str
    name: str = ""
    mail_code: str = ""
    device: Device = Device()
    profile: dict[str, Any] = {}


class MailCode(BaseModel):
    email: str


class Login(BaseModel):
    email: str
    password: str
    code: str = ""
    recovery: str = ""
    known: str = ""
    replace: str = ""
    device: Device = Device()


class Reset(BaseModel):
    email: str
    password: str
    recovery: str = ""
    mail_code: str = ""
    known: str = ""
    device: Device = Device()


class GoogleIn(BaseModel):
    code: str
    verifier: str
    redirect: str
    nonce: str
    known: str = ""
    device: Device = Device()


class GoogleFinish(BaseModel):
    ticket: str
    password: str
    name: str = ""
    device: Device = Device()
    profile: dict[str, Any] = {}


class Wait(BaseModel):
    id: str
    secret: str


class Claim(BaseModel):
    code: str
    device: Device = Device()


class Decide(BaseModel):
    ok: bool
    number: int | None = None


class Password(BaseModel):
    password: str


class NewPassword(BaseModel):
    old: str
    new: str


class Push(BaseModel):
    items: list[dict[str, Any]] = Field(max_length=200)


def qr_svg(text: str) -> str:
    """Empty when the QR library is not installed yet (setup.bat brings it): the code can still be typed."""
    try:
        import segno
    except ImportError:
        return ""
    buf = io.BytesIO()
    segno.make(text, error="m").save(buf, kind="svg", border=3, omitsize=True, dark="#1a1410", light="#fff", xmldecl=False, svgns=True, nl=False)
    return buf.getvalue().decode()


def smtp_ready() -> bool:
    return bool(os.environ.get("SKYNET_SMTP_HOST") and os.environ.get("SKYNET_SMTP_USER"))


def send_code(to: str, code: str) -> None:
    send_mail(to, f"{code} — код Скайнета", f"Твій код: {code}\n\nВін діє 10 хвилин. Нікому його не кажи. "
              "Якщо ти нічого не просиш у Скайнета, просто не зважай на цей лист.")


def warn_new_device(to: str, device: str) -> None:
    try:
        send_mail(to, "Новий пристрій у твоєму акаунті Скайнета", f"У твій акаунт увійшов пристрій «{device}».\n\nЯкщо це ти, нічого робити не треба. "
                  "Якщо ні, відкрий у Скайнеті «Акаунт», прибери цей пристрій і зміни пароль.")
    except (OSError, smtplib.SMTPException) as exc:
        log.warning("letter about a new device was not sent: %s", type(exc).__name__)


def send_mail(to: str, subject: str, text: str) -> None:
    """SKYNET_SMTP_HOST / _PORT (465) / _USER / _PASSWORD. For Gmail: smtp.gmail.com and an app password."""
    msg = EmailMessage()
    msg["Subject"] = subject
    msg["From"], msg["To"] = os.environ["SKYNET_SMTP_USER"], to
    msg.set_content(text)
    with smtplib.SMTP_SSL(os.environ["SKYNET_SMTP_HOST"], int(os.environ.get("SKYNET_SMTP_PORT") or 465), timeout=20,
                          context=ssl.create_default_context()) as smtp:
        smtp.login(os.environ["SKYNET_SMTP_USER"], os.environ.get("SKYNET_SMTP_PASSWORD", ""))
        smtp.send_message(msg)


def google_id() -> str:
    return os.environ.get("SKYNET_GOOGLE_CLIENT_ID", "").strip()


def google_person(body: GoogleIn, http: httpx.Client | None = None) -> dict[str, str]:
    """Trades the one-time code for the person's identity. The answer comes straight from Google over TLS."""
    import jwt

    client = http or httpx.Client(timeout=20)
    try:
        r = client.post(GOOGLE_TOKEN, data={"code": body.code, "code_verifier": body.verifier, "redirect_uri": body.redirect,
                                            "client_id": google_id(), "client_secret": os.environ.get("SKYNET_GOOGLE_CLIENT_SECRET", ""),
                                            "grant_type": "authorization_code"})
    except httpx.HTTPError as exc:
        raise AccountError(502, "google", "Google зараз не відповідає. Спробуй ще раз") from exc
    finally:
        if http is None:
            client.close()
    try:
        claims = jwt.decode(r.json()["id_token"], options={"verify_signature": False})
        good = (r.status_code == 200 and claims["aud"] == google_id() and claims["nonce"] == body.nonce and claims["exp"] > time.time()
                and claims["iss"] in ("https://accounts.google.com", "accounts.google.com") and claims["email_verified"] is True)
    except (KeyError, ValueError, jwt.PyJWTError):
        good = False
    if not good:
        raise AccountError(401, "google", "Google не підтвердив вхід. Спробуй ще раз")
    return {"sub": claims["sub"], "email": claims["email"], "name": claims.get("name", "")}


def create_accounts_app(store: Accounts, public_url: Callable[[], str] = lambda: "", behind_proxy: Callable[[], str] = lambda: "") -> FastAPI:
    """`behind_proxy` says who stands in front and tells the visitor's address: "" nobody, "cloudflare" or "proxy" (Caddy, nginx)."""
    app = FastAPI(title="Skynet accounts", docs_url=None, redoc_url=None, openapi_url=None)

    @app.exception_handler(AccountError)
    async def refused(_: Request, exc: AccountError) -> JSONResponse:
        return JSONResponse({"error": {"code": exc.code, "message": exc.message, **exc.extra}}, status_code=exc.status)

    @app.exception_handler(RequestValidationError)
    async def malformed(_: Request, __: RequestValidationError) -> JSONResponse:  # the default answer echoes the input, passwords too
        return JSONResponse({"error": {"code": "bad_request", "message": "Перевір, чи все заповнено"}}, status_code=422)

    @app.middleware("http")
    async def harden(request: Request, call_next: Any) -> Any:
        length = request.headers.get("content-length")
        if request.method in ("POST", "PATCH", "PUT") and (not (length or "").isdigit() or int(length or 0) > MAX_BODY):
            return JSONResponse({"error": {"code": "too_big", "message": "Забагато даних за раз"}}, status_code=413)
        res = await call_next(request)
        res.headers.update({"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer",
                            "X-Frame-Options": "DENY"})
        return res

    def ip(request: Request) -> str:
        front = behind_proxy()  # a header is trusted only when that front is the single way in
        if front == "cloudflare":
            return request.headers.get("cf-connecting-ip") or "tunnel"
        if front == "proxy":  # the last address is the one our own proxy saw; the ones before it can be made up
            return request.headers.get("x-forwarded-for", "").split(",")[-1].strip() or "proxy"
        return request.client.host if request.client else "local"

    def web(request: Request) -> bool:  # another site cannot add this header, so its requests never use the cookie
        return request.headers.get("x-skynet-web") == "1"

    def who(request: Request) -> tuple[str, str]:
        scheme, _, token = request.headers.get("authorization", "").partition(" ")
        if scheme.lower() != "bearer":
            token = request.cookies.get(COOKIE, "") if web(request) else ""
        return store.session(token)

    def deliver(request: Request, response: Response, out: dict[str, Any], new: bool = True) -> dict[str, Any]:
        if new and "token" in out and smtp_ready():
            device = next((d["name"] for d in out["me"]["devices"] if d["current"]), "")
            threading.Thread(target=warn_new_device, args=(out["me"]["email"], device), daemon=True).start()
        if web(request) and "token" in out:  # a page keeps its key in a cookie that scripts cannot read
            response.set_cookie(COOKIE, out.pop("token"), max_age=180 * 86400, httponly=True, samesite="strict",
                                secure=request.url.hostname not in ("127.0.0.1", "localhost"))
            out.pop("known", None)
        return out

    # Handlers are plain functions on purpose: password checks run in worker threads and do not hold up the others.
    @app.get("/v1/info")
    def info() -> dict[str, Any]:
        return {"skynet": "accounts", "mail": smtp_ready(), "google": google_id(), "public_url": public_url()}

    @app.post("/v1/mail-code")
    def mail_code(body: MailCode, request: Request) -> dict[str, Any]:
        if not smtp_ready():
            raise AccountError(400, "mail", "Сервер ще не вміє надсилати листи")
        store.guard("mailip:" + ip(request), 20, 3600)
        code = store.mail_code(body.email)
        store.fail("mailip:" + ip(request))
        try:
            send_code(body.email.strip(), code)
        except (OSError, smtplib.SMTPException) as exc:
            raise AccountError(502, "mail", "Лист не надіслався. Спробуй за хвилину") from exc
        return {"ok": True}

    @app.post("/v1/register")
    def register(body: Register, request: Request, response: Response) -> dict[str, Any]:
        key = "register:" + ip(request)
        store.guard(key, 10, 3600)
        out = store.register(body.email, body.password, body.name, body.device.model_dump(),
                             mail_code=body.mail_code if smtp_ready() else None, profile=body.profile)
        store.fail(key)
        return deliver(request, response, out, new=False)

    @app.post("/v1/login")
    def login(body: Login, request: Request, response: Response) -> dict[str, Any]:
        return deliver(request, response, store.login(body.email, body.password, body.device.model_dump(), code=body.code,
                                                      recovery=body.recovery, known=body.known, replace=body.replace, ip=ip(request)))

    @app.post("/v1/google")
    def google(body: GoogleIn) -> dict[str, Any]:
        if not google_id():
            raise AccountError(400, "google", "Вхід через Google ще не ввімкнено")
        return store.google(google_person(body), body.device.model_dump(), body.known)

    @app.post("/v1/google/finish")
    def google_finish(body: GoogleFinish) -> dict[str, Any]:
        return store.google_finish(body.ticket, body.password, body.name, body.device.model_dump(), body.profile)

    @app.post("/v1/wait")
    def wait(body: Wait, request: Request, response: Response) -> dict[str, Any]:
        return deliver(request, response, store.wait(body.id, body.secret))

    @app.post("/v1/claim")
    def claim(body: Claim, request: Request) -> dict[str, Any]:
        return store.claim(body.code, body.device.model_dump(), ip(request))

    @app.post("/v1/reset")
    def reset(body: Reset, request: Request, response: Response) -> dict[str, Any]:
        device = body.device.model_dump()
        if body.mail_code:
            return deliver(request, response, store.reset_by_mail(body.email, body.mail_code, body.password, device, body.known, ip(request)))
        return deliver(request, response, store.reset(body.email, body.recovery, body.password, device, ip(request)))

    @app.get("/v1/me")
    def me(w: tuple[str, str] = Depends(who)) -> dict[str, Any]:
        return store.me(*w)

    @app.patch("/v1/me")
    def patch_me(body: dict[str, Any], w: tuple[str, str] = Depends(who)) -> dict[str, Any]:
        return store.set_profile(w[0], body)

    @app.post("/v1/delete")
    def delete(body: Password, w: tuple[str, str] = Depends(who)) -> dict[str, Any]:
        store.delete(w[0], body.password)
        return {"ok": True, "signed_out": True}

    @app.post("/v1/logout")
    def logout(response: Response, w: tuple[str, str] = Depends(who)) -> dict[str, Any]:
        store.logout(*w)
        response.delete_cookie(COOKIE)
        return {"ok": True, "signed_out": True}

    @app.post("/v1/password")
    def password(body: NewPassword, w: tuple[str, str] = Depends(who)) -> dict[str, Any]:
        store.change_password(*w, body.old, body.new)
        return store.me(*w)

    @app.post("/v1/unlock")
    def unlock(body: Password, w: tuple[str, str] = Depends(who)) -> dict[str, Any]:
        return store.unlock(w[0], body.password)

    @app.post("/v1/recovery")
    def recovery(body: Password, w: tuple[str, str] = Depends(who)) -> dict[str, Any]:
        return {"recovery": store.new_recovery(w[0], body.password)}

    @app.post("/v1/devices/{device}/remove")
    def remove(device: str, body: Password, w: tuple[str, str] = Depends(who)) -> dict[str, Any]:
        store.remove_device(w[0], device, body.password)
        return {"ok": True, "signed_out": True} if device == w[1] else store.me(*w)

    @app.get("/v1/defense")
    def defense(w: tuple[str, str] = Depends(who)) -> dict[str, Any]:
        return store.defense(w[0])

    @app.post("/v1/defense/{lid}")
    def decide(lid: str, body: Decide, w: tuple[str, str] = Depends(who)) -> dict[str, Any]:
        return store.decide(w[0], lid, body.ok, body.number)

    @app.post("/v1/invite")
    def invite(w: tuple[str, str] = Depends(who)) -> dict[str, Any]:
        out, base = store.invite(w[0]), public_url().rstrip("/")
        if base:  # the code sits after '#': it never reaches server logs
            out["url"] = f"{base}/d#{out['code']}"
            out["qr"] = qr_svg(out["url"])
        return out

    @app.delete("/v1/invite")
    def cancel(w: tuple[str, str] = Depends(who)) -> dict[str, Any]:
        store.cancel_invite(w[0])
        return {"ok": True}

    @app.get("/v1/events")
    def events(w: tuple[str, str] = Depends(who)) -> list[dict[str, Any]]:
        return store.events(w[0])

    @app.get("/v1/sync")
    def pull(since: int = 0, w: tuple[str, str] = Depends(who)) -> dict[str, Any]:
        return store.pull(w[0], since)

    @app.post("/v1/sync")
    def push(body: Push, w: tuple[str, str] = Depends(who)) -> dict[str, Any]:
        return store.push(w[0], body.items)

    @app.get("/d")
    def phone() -> FileResponse:
        return FileResponse(PAGE, media_type="text/html", headers={"Content-Security-Policy": CSP})

    return app
