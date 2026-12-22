"""Skynet economy: token wallet, ledger, card-to-card transfers, promo codes, market, Skynet Defense.

One SQLite file (`<data_dir>/economy.db`). The core owner is the account `local`; extra accounts
(phones, other people) are created by the operator with the admin key and get their own API key.
Real-money payments are NOT connected: tokens come from earning, promo codes and operator grants.
"""

from __future__ import annotations

import hashlib
import io
import re
import secrets
import sqlite3
import threading
import time
from pathlib import Path
from typing import Any

import httpx
from fastapi import APIRouter, Header, HTTPException, Request

EARN = {"daily": 10, "task": 2}
EARN_CAP_DAY = 100
EGG_PRICE, SEED_PRICE = 120, 60
HATCH_S, PLANT_STAGE_S = 45 * 60, 15 * 60
SPECIES = ["cat", "fox", "frog", "dragon", "penguin"]
DEFENSE_TTL = 90
ACCOUNT_PATHS = ("/wallet", "/promo", "/market", "/inventory", "/defense", "/me")

SCHEMA = """
create table if not exists accounts(id text primary key, username text, card text unique, key_hash text,
  balance integer default 0, plan text default 'free', plan_until real default 0, annulled integer default 0, created real);
create table if not exists ledger(id integer primary key autoincrement, at real, account text, kind text,
  amount integer, label text, peer text, flags text default '');
create table if not exists claims(account text, ref text, at real, primary key(account, ref));
create table if not exists promo(code text primary key, kind text, value integer, max_uses integer default 0,
  uses integer default 0, expires real default 0);
create table if not exists promo_uses(code text, account text, at real, primary key(code, account));
create table if not exists tracks(id integer primary key autoincrement, spotify_id text unique, title text,
  artist text, thumb text, price integer, added real);
create table if not exists inventory(id integer primary key autoincrement, account text, kind text, item text,
  at real, name text default '');
create table if not exists defense(id text primary key, code text, account text, device text, created real,
  expires real, status text, decided real);
create table if not exists kv(k text primary key, v text);
"""


def _hash(key: str) -> str:
    return hashlib.sha256(key.encode()).hexdigest()


def _card() -> str:
    return "".join(secrets.choice("0123456789") for _ in range(16))


def plan_of(row: sqlite3.Row) -> str:
    return row["plan"] if row["plan"] != "free" and row["plan_until"] > time.time() else "free"


class Economy:
    def __init__(self, data_dir: Path | None) -> None:
        if data_dir is None:  # no data folder (tests): keep the economy in memory
            target = ":memory:"
        else:
            data_dir.mkdir(parents=True, exist_ok=True)
            target = str(data_dir / "economy.db")
        self.db = sqlite3.connect(target, check_same_thread=False)
        self.db.row_factory = sqlite3.Row
        self.lock = threading.RLock()
        with self.lock:
            self.db.executescript(SCHEMA)
            if not self.db.execute("select 1 from accounts where id='local'").fetchone():
                self.db.execute("insert into accounts(id,username,card,balance,created) values('local','Я',?,0,?)",
                                (_card(), time.time()))
            self.db.commit()

    # --- helpers -------------------------------------------------------
    def q(self, sql: str, *a: Any) -> list[sqlite3.Row]:
        with self.lock:
            return self.db.execute(sql, a).fetchall()

    def one(self, sql: str, *a: Any) -> sqlite3.Row | None:
        r = self.q(sql, *a)
        return r[0] if r else None

    def run(self, sql: str, *a: Any) -> int:
        with self.lock:
            cur = self.db.execute(sql, a)
            self.db.commit()
            return cur.lastrowid or 0

    def acct(self, aid: str) -> sqlite3.Row:
        r = self.one("select * from accounts where id=?", aid)
        if not r:
            raise HTTPException(404, "Акаунт не знайдено")
        if r["annulled"]:
            raise HTTPException(403, "Акаунт анульовано")
        return r

    def by_key(self, key: str) -> str | None:
        r = self.one("select id from accounts where key_hash=?", _hash(key))
        return r["id"] if r else None

    def add(self, aid: str, kind: str, amount: int, label: str, peer: str = "", flags: str = "") -> int:
        with self.lock:
            self.db.execute("update accounts set balance=balance+? where id=?", (amount, aid))
            cur = self.db.execute("insert into ledger(at,account,kind,amount,label,peer,flags) values(?,?,?,?,?,?,?)",
                                  (time.time(), aid, kind, amount, label, peer, flags))
            self.db.commit()
            return cur.lastrowid or 0

    def view(self, aid: str) -> dict[str, Any]:
        a = self.acct(aid)
        spent = self.one("select coalesce(-sum(amount),0) s from ledger where account=? and amount<0 and kind in ('spend','buy')", aid)
        return {"id": a["id"], "username": a["username"], "card": a["card"], "balance": a["balance"], "plan": plan_of(a),
                "plan_until": a["plan_until"] if plan_of(a) != "free" else 0, "spent": spent["s"] if spent else 0}

    # --- wallet --------------------------------------------------------
    def charge(self, aid: str, amount: int, label: str, kind: str = "spend") -> dict[str, Any]:
        a = self.acct(aid)
        if amount <= 0:
            raise HTTPException(400, "Сума має бути більше нуля")
        if a["balance"] < amount:
            raise HTTPException(402, "Не вистачає токенів")
        self.add(aid, kind, -amount, label)
        return self.view(aid)

    def earn(self, aid: str, kind: str, ref: str) -> dict[str, Any]:
        self.acct(aid)
        if kind not in EARN:
            raise HTTPException(400, "Невідомий тип нагороди")
        ref = f"{kind}:{ref}"
        today = time.time() - 86400
        got = self.one("select coalesce(sum(amount),0) s from ledger where account=? and kind='earn' and at>?", aid, today)
        if self.one("select 1 from claims where account=? and ref=?", aid, ref):
            return {**self.view(aid), "earned": 0, "reason": "already"}
        if got and got["s"] + EARN[kind] > EARN_CAP_DAY:
            return {**self.view(aid), "earned": 0, "reason": "cap"}
        self.run("insert into claims values(?,?,?)", aid, ref, time.time())
        self.add(aid, "earn", EARN[kind], "Щоденний бонус" if kind == "daily" else "Задачу виконано")
        return {**self.view(aid), "earned": EARN[kind]}

    def transfer(self, aid: str, card: str, amount: int) -> dict[str, Any]:
        a = self.acct(aid)
        card = re.sub(r"\D", "", card)
        if amount <= 0:
            raise HTTPException(400, "Сума має бути більше нуля")
        to = self.one("select * from accounts where card=?", card)
        if not to:
            raise HTTPException(404, "Картку не знайдено")
        if to["id"] == aid:
            raise HTTPException(400, "Не можна переказати самому собі")
        if to["annulled"]:
            raise HTTPException(403, "Ця картка заблокована")
        if a["balance"] < amount:
            raise HTTPException(402, "Не вистачає токенів")
        flags = self.suspicious(a, to, amount)
        out = self.add(aid, "transfer", -amount, f"Переказ на {card[-4:]}", to["id"], ",".join(flags))
        self.add(to["id"], "transfer", amount, f"Переказ від {a['card'][-4:]}", aid, ",".join(flags))
        return {**self.view(aid), "ledger_id": out, "flags": flags}

    def suspicious(self, a: sqlite3.Row, to: sqlite3.Row, amount: int) -> list[str]:
        f: list[str] = []
        day = time.time() - 86400
        if amount >= 100 and amount * 2 >= a["balance"]:
            f.append("half_balance")
        n = self.one("select count(*) c from ledger where account=? and kind='transfer' and amount<0 and at>?", a["id"], day)
        if n and n["c"] >= 3:
            f.append("many_24h")
        same = self.one("select count(*) c from ledger where account=? and kind='transfer' and amount<0 and peer=?", a["id"], to["id"])
        if same and same["c"] >= 1:
            f.append("repeat_recipient" if same["c"] >= 2 else "")
        if same is not None and same["c"] == 0 and amount >= 300:
            f.append("new_recipient_big")
        if time.time() - to["created"] < 3600 and amount >= 100:
            f.append("new_account")
        return [x for x in f if x]

    def promo_redeem(self, aid: str, code: str) -> dict[str, Any]:
        self.acct(aid)
        code = code.strip().upper()
        p = self.one("select * from promo where code=?", code)
        if not p:
            raise HTTPException(404, "Такого промокоду немає")
        if p["expires"] and p["expires"] < time.time():
            raise HTTPException(410, "Промокод прострочений")
        if p["max_uses"] and p["uses"] >= p["max_uses"]:
            raise HTTPException(410, "Промокод уже вичерпано")
        if self.one("select 1 from promo_uses where code=? and account=?", code, aid):
            raise HTTPException(409, "Ти вже використав цей промокод")
        self.run("insert into promo_uses values(?,?,?)", code, aid, time.time())
        self.run("update promo set uses=uses+1 where code=?", code)
        if p["kind"] == "tokens":
            self.add(aid, "promo", p["value"], f"Промокод {code}")
            msg = f"+{p['value']} токенів"
        else:
            self.grant_plan(aid, "pro", p["value"])
            self.add(aid, "promo", 0, f"Промокод {code}: Pro на {p['value']} дн.")
            msg = f"Pro на {p['value']} дн."
        return {**self.view(aid), "message": msg}

    def grant_plan(self, aid: str, plan: str, days: int) -> None:
        a = self.acct(aid)
        base = max(time.time(), a["plan_until"] if a["plan"] == plan else 0)
        self.run("update accounts set plan=?, plan_until=? where id=?", plan, base + days * 86400, aid)

    # --- market --------------------------------------------------------
    def items(self, aid: str) -> list[dict[str, Any]]:
        now, out = time.time(), []
        for r in self.q("select * from inventory where account=? order by id desc", aid):
            d: dict[str, Any] = {"id": r["id"], "kind": r["kind"], "item": r["item"], "at": r["at"], "name": r["name"]}
            if r["kind"] == "egg":
                done = now >= r["at"] + HATCH_S
                d.update(ready=done, left=max(0, int(r["at"] + HATCH_S - now)),
                         species=SPECIES[int(_hash(str(r["id"]))[:4], 16) % len(SPECIES)] if done else None)
            elif r["kind"] == "seed":
                d.update(stage=min(4, int((now - r["at"]) // PLANT_STAGE_S)), stage_s=PLANT_STAGE_S)
            elif r["kind"] == "track":
                t = self.one("select * from tracks where id=?", int(r["item"]))
                if t:
                    d.update(title=t["title"], artist=t["artist"], thumb=t["thumb"], spotify_id=t["spotify_id"])
            out.append(d)
        return out

    def buy(self, aid: str, kind: str, item: str) -> dict[str, Any]:
        if kind == "egg":
            price, item = EGG_PRICE, "egg"
        elif kind == "seed":
            price, item = SEED_PRICE, "seed"
        elif kind == "track":
            t = self.one("select * from tracks where id=?", int(item))
            if not t:
                raise HTTPException(404, "Трека немає в каталозі")
            if self.one("select 1 from inventory where account=? and kind='track' and item=?", aid, str(t["id"])):
                raise HTTPException(409, "Цей трек уже в тебе")
            price = t["price"]
        else:
            raise HTTPException(400, "Невідомий товар")
        self.charge(aid, price, {"egg": "Яйце", "seed": "Насінина"}.get(kind, "Трек"), kind="buy")
        iid = self.run("insert into inventory(account,kind,item,at) values(?,?,?,?)", aid, kind, item, time.time())
        return {**self.view(aid), "item_id": iid}

    def add_track(self, url: str, price: int) -> dict[str, Any]:
        m = re.search(r"track/([A-Za-z0-9]{22})", url) or re.fullmatch(r"([A-Za-z0-9]{22})", url.strip())
        if not m:
            raise HTTPException(400, "Це не посилання на трек Spotify")
        sid = m.group(1)
        if self.one("select 1 from tracks where spotify_id=?", sid):
            raise HTTPException(409, "Цей трек уже в каталозі")
        title, artist, thumb = "Трек Spotify", "", ""
        try:  # public oEmbed, no login; best effort
            r = httpx.get("https://open.spotify.com/oembed", params={"url": f"https://open.spotify.com/track/{sid}"}, timeout=8)
            if r.status_code == 200:
                j = r.json()
                title, thumb = j.get("title", title), j.get("thumbnail_url", "")
        except Exception:
            pass
        tid = self.run("insert into tracks(spotify_id,title,artist,thumb,price,added) values(?,?,?,?,?,?)",
                       sid, title, artist, thumb, max(0, price), time.time())
        return {"id": tid, "spotify_id": sid, "title": title, "thumb": thumb, "price": price}

    # --- defense -------------------------------------------------------
    def d_start(self, aid: str, device: str) -> dict[str, Any]:
        did = secrets.token_urlsafe(9)
        code = "".join(secrets.choice("0123456789") for _ in range(6))
        now = time.time()
        self.run("insert into defense values(?,?,?,?,?,?,?,0)", did, code, aid, device[:60], now, now + DEFENSE_TTL, "pending")
        payload = f"skynet-defense:{did}:{code}"
        return {"id": did, "code": code, "payload": payload, "qr": qr_svg(payload), "ttl": DEFENSE_TTL}

    def d_get(self, did: str) -> sqlite3.Row:
        r = self.one("select * from defense where id=?", did)
        if not r:
            raise HTTPException(404, "Запит входу не знайдено")
        if r["status"] in ("pending", "scanned") and r["expires"] < time.time():
            self.run("update defense set status='expired' where id=?", did)
            r = self.one("select * from defense where id=?", did)
        assert r
        return r

    def d_scan(self, payload: str) -> dict[str, Any]:
        m = re.fullmatch(r"(?:skynet-defense:)?([\w-]{8,16}):(\d{6})", payload.strip()) or re.fullmatch(r"()(\d{6})", payload.strip())
        if not m:
            raise HTTPException(400, "Не схоже на код Skynet Defense")
        did, code = m.groups()
        r = (self.one("select * from defense where id=? and code=?", did, code) if did else
             self.one("select * from defense where code=? and status in ('pending','scanned') and expires>? order by created desc",
                      code, time.time()))
        if not r:
            raise HTTPException(404, "Код не знайдено або він застарів")
        r = self.d_get(r["id"])
        if r["status"] not in ("pending", "scanned"):
            raise HTTPException(410, "Запит уже закрито")
        self.run("update defense set status='scanned' where id=?", r["id"])
        return {"id": r["id"], "device": r["device"], "expires_in": max(0, int(r["expires"] - time.time()))}

    def d_decide(self, did: str, approve: bool) -> dict[str, Any]:
        r = self.d_get(did)
        if r["status"] != "scanned":
            raise HTTPException(409, "Спершу відскануй код")
        st = "approved" if approve else "denied"
        self.run("update defense set status=?, decided=? where id=?", st, time.time(), did)
        return {"id": did, "status": st}

    def kv(self, k: str, default: str = "") -> str:
        r = self.one("select v from kv where k=?", k)
        return r["v"] if r else default

    def set_kv(self, k: str, v: str) -> None:
        self.run("insert into kv values(?,?) on conflict(k) do update set v=excluded.v", k, v)


def qr_svg(text: str) -> str:
    import segno

    buf = io.BytesIO()
    segno.make(text, error="m").save(buf, kind="svg", scale=4, border=1, dark="#111", light="#fff", xmldecl=False, nl=False)
    return buf.getvalue().decode()


def economy_router(eco: Economy, admin_key: str | None, who: Any) -> APIRouter:
    """`who(request)` -> account id of the caller (set by the auth middleware)."""
    r = APIRouter()

    def me(req: Request) -> str:
        return who(req)

    @r.get("/me")
    def get_me(req: Request) -> dict[str, Any]:
        return eco.view(me(req))

    @r.patch("/me")
    def patch_me(req: Request, body: dict[str, Any]) -> dict[str, Any]:
        name = str(body.get("username", "")).strip()[:30]
        if name:
            eco.run("update accounts set username=? where id=?", name, me(req))
        return eco.view(me(req))

    @r.get("/wallet")
    def wallet(req: Request) -> dict[str, Any]:
        return eco.view(me(req))

    @r.get("/wallet/ledger")
    def ledger(req: Request, limit: int = 100) -> list[dict[str, Any]]:
        rows = eco.q("select * from ledger where account=? order by id desc limit ?", me(req), min(limit, 500))
        return [dict(x) for x in rows]

    @r.post("/wallet/charge")
    def charge(req: Request, body: dict[str, Any]) -> dict[str, Any]:
        return eco.charge(me(req), int(body.get("amount", 0)), str(body.get("label", "Відповідь"))[:80])

    @r.post("/wallet/earn")
    def earn(req: Request, body: dict[str, Any]) -> dict[str, Any]:
        return eco.earn(me(req), str(body.get("kind", "")), str(body.get("ref", ""))[:80])

    @r.post("/wallet/transfer")
    def transfer(req: Request, body: dict[str, Any]) -> dict[str, Any]:
        return eco.transfer(me(req), str(body.get("card", "")), int(body.get("amount", 0)))

    @r.post("/promo/redeem")
    def redeem(req: Request, body: dict[str, Any]) -> dict[str, Any]:
        return eco.promo_redeem(me(req), str(body.get("code", "")))

    @r.get("/market")
    def market(req: Request) -> dict[str, Any]:
        mine = {x["item"] for x in eco.q("select item from inventory where account=? and kind='track'", me(req))}
        tracks = [{**dict(t), "owned": str(t["id"]) in mine} for t in eco.q("select * from tracks order by id desc")]
        return {"egg": EGG_PRICE, "seed": SEED_PRICE, "hatch_s": HATCH_S, "tracks": tracks,
                "owner": me(req) == "local"}

    @r.post("/market/buy")
    def buy(req: Request, body: dict[str, Any]) -> dict[str, Any]:
        return eco.buy(me(req), str(body.get("kind", "")), str(body.get("item", "")))

    @r.post("/market/tracks")
    def add_track(req: Request, body: dict[str, Any]) -> dict[str, Any]:
        if me(req) != "local":
            raise HTTPException(403, "Каталог веде власник")
        return eco.add_track(str(body.get("url", "")), int(body.get("price", 20)))

    @r.delete("/market/tracks/{tid}")
    def del_track(req: Request, tid: int) -> dict[str, bool]:
        if me(req) != "local":
            raise HTTPException(403, "Каталог веде власник")
        eco.run("delete from tracks where id=?", tid)
        return {"ok": True}

    @r.get("/inventory")
    def inventory(req: Request) -> list[dict[str, Any]]:
        return eco.items(me(req))

    @r.patch("/inventory/{iid}")
    def rename(req: Request, iid: int, body: dict[str, Any]) -> dict[str, bool]:
        eco.run("update inventory set name=? where id=? and account=?", str(body.get("name", ""))[:24], iid, me(req))
        return {"ok": True}

    # --- Skynet Defense ----------------------------------------------
    @r.get("/defense/config")
    def d_cfg() -> dict[str, Any]:
        return {"enabled": eco.kv("defense_enabled") == "1"}

    @r.put("/defense/config")
    def d_cfg_set(body: dict[str, Any]) -> dict[str, Any]:
        eco.set_kv("defense_enabled", "1" if body.get("enabled") else "0")
        return d_cfg()

    @r.post("/defense/start")
    def d_start(req: Request, body: dict[str, Any] | None = None) -> dict[str, Any]:
        return eco.d_start(me(req), str((body or {}).get("device", "Skynet на ПК")))

    @r.get("/defense/status/{did}")
    def d_status(did: str) -> dict[str, Any]:
        d = eco.d_get(did)
        return {"id": did, "status": d["status"], "expires_in": max(0, int(d["expires"] - time.time()))}

    @r.post("/defense/scan")
    def d_scan(body: dict[str, Any]) -> dict[str, Any]:
        return eco.d_scan(str(body.get("payload", "")))

    @r.post("/defense/approve")
    def d_approve(body: dict[str, Any]) -> dict[str, Any]:
        return eco.d_decide(str(body.get("id", "")), bool(body.get("approve", True)))

    @r.get("/defense/log")
    def d_log() -> list[dict[str, Any]]:
        return [{k: x[k] for k in ("id", "device", "created", "status", "decided")}
                for x in eco.q("select * from defense order by created desc limit 30")]

    # --- operator (X-Admin-Key; disabled when SKYNET_ADMIN_KEY is unset) --
    def admin(key: str | None) -> None:
        if not admin_key or not key or not secrets.compare_digest(key, admin_key):
            raise HTTPException(403, "Потрібен адмін-ключ")

    @r.get("/admin/ledger")
    def a_ledger(x_admin_key: str | None = Header(None), suspicious: bool = False, limit: int = 200) -> list[dict[str, Any]]:
        admin(x_admin_key)
        sql = "select l.*, a.card from ledger l join accounts a on a.id=l.account " + \
              ("where l.flags!='' " if suspicious else "") + "order by l.id desc limit ?"
        return [dict(x) for x in eco.q(sql, min(limit, 1000))]

    @r.get("/admin/accounts")
    def a_accounts(x_admin_key: str | None = Header(None)) -> list[dict[str, Any]]:
        admin(x_admin_key)
        return [{k: x[k] for k in ("id", "username", "card", "balance", "plan", "annulled", "created")}
                for x in eco.q("select * from accounts order by created")]

    @r.post("/admin/accounts")
    def a_new(body: dict[str, Any], x_admin_key: str | None = Header(None)) -> dict[str, Any]:
        admin(x_admin_key)
        aid, key = "u" + secrets.token_hex(4), "sk-acc-" + secrets.token_urlsafe(24)
        eco.run("insert into accounts(id,username,card,key_hash,created) values(?,?,?,?,?)",
                aid, str(body.get("username", "Користувач"))[:30], _card(), _hash(key), time.time())
        return {"id": aid, "api_key": key, "card": eco.acct(aid)["card"]}

    @r.post("/admin/annul")
    def a_annul(body: dict[str, Any], x_admin_key: str | None = Header(None)) -> dict[str, Any]:
        admin(x_admin_key)
        aid = str(body.get("account", ""))
        if aid == "local":
            raise HTTPException(400, "Власний акаунт анулювати не можна")
        eco.run("update accounts set annulled=?, balance=case when ? then 0 else balance end where id=?",
                1 if body.get("annul", True) else 0, 1 if body.get("zero") else 0, aid)
        return {"ok": True}

    @r.post("/admin/grant")
    def a_grant(body: dict[str, Any], x_admin_key: str | None = Header(None)) -> dict[str, Any]:
        admin(x_admin_key)
        aid = str(body.get("account", "local"))
        if body.get("tokens"):
            eco.add(aid, "grant", int(body["tokens"]), str(body.get("label", "Нараховано оператором")))
        if body.get("pro_days"):
            eco.grant_plan(aid, "pro", int(body["pro_days"]))
        return eco.view(aid)

    @r.get("/admin/promo")
    def a_promos(x_admin_key: str | None = Header(None)) -> list[dict[str, Any]]:
        admin(x_admin_key)
        return [dict(x) for x in eco.q("select * from promo order by code")]

    @r.post("/admin/promo")
    def a_promo(body: dict[str, Any], x_admin_key: str | None = Header(None)) -> dict[str, Any]:
        admin(x_admin_key)
        code = re.sub(r"[^A-Z0-9_-]", "", str(body.get("code", "")).upper())[:24]
        kind = body.get("kind", "tokens")
        if not code or kind not in ("tokens", "pro_days") or int(body.get("value", 0)) <= 0:
            raise HTTPException(400, "code, kind (tokens|pro_days) і value обовʼязкові")
        eco.run("insert or replace into promo(code,kind,value,max_uses,uses,expires) values(?,?,?,?,"
                "coalesce((select uses from promo where code=?),0),?)",
                code, kind, int(body["value"]), int(body.get("max_uses", 0)), code, float(body.get("expires", 0)))
        return {"code": code}

    return r
