"""The native plugins against stand-in services on this computer: mail, Minecraft, CS2, Discord, calendar, Chrome tabs."""

from __future__ import annotations

import asyncio
import email
import email.policy
import hashlib
import json
import os
import re
import shutil
import socket
import struct
import threading
from datetime import date, datetime, timedelta
from pathlib import Path
from types import SimpleNamespace
from typing import Any

import httpx
import pytest

from skynet_core.plug import native_calendar, native_cs2, native_discord, native_mail, native_minecraft, native_steam
from skynet_core.plugins import Context, Plugins

EXT = Path(__file__).resolve().parent.parent / "extension"


@pytest.fixture
def pl(tmp_path):
    return Plugins(tmp_path / "data", SimpleNamespace(extra_prompt=""))


def tool(native: Any, name: str) -> Any:
    return next(t for t in native.tools if t.name == name)


def free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


# ---------- mail ----------

LETTER = """From: =?utf-8?b?0J7Qu9C10LM=?= <oleh@example.com>\r\nTo: me@test.local\r\nSubject: =?utf-8?b?0JrQstC40YLQutC4?=\r\nDate: Tue, 22 Dec 2026 10:00:00 +0200\r
Message-ID: <1@example.com>\r\nMIME-Version: 1.0\r\nContent-Type: multipart/mixed; boundary=B\r\n\r\n--B\r\nContent-Type: text/html; charset=utf-8\r\n\r
<style>x{}</style><p>Два квитки</p><p>на суботу</p>\r\n--B\r\nContent-Type: application/pdf\r\nContent-Disposition: attachment; filename="../t.pdf"\r\n\r\nPDF\r\n--B--\r\n""".encode()


class MailServer:
    """Just enough of IMAP and SMTP, answering like Dovecot does."""

    def __init__(self) -> None:
        self.log: list[bytes] = []
        self.saved: list[bytes] = []
        self.sent: list[bytes] = []
        self.imap, self.smtp = self._listen(self._imap), self._listen(self._smtp)

    def _listen(self, serve: Any) -> int:
        s = socket.create_server(("127.0.0.1", 0))

        def loop() -> None:
            while True:
                c, _ = s.accept()
                threading.Thread(target=lambda: serve(c.makefile("rwb", 0)), daemon=True).start()
        threading.Thread(target=loop, daemon=True).start()
        return s.getsockname()[1]

    def _imap(self, f: Any) -> None:
        f.write(b"* OK ready\r\n")
        while line := f.readline():
            while m := re.search(rb"\{(\d+)\}\r\n$", line):
                f.write(b"+ go\r\n")
                line = line[:m.start()] + b"<" + f.read(int(m[1])) + b">" + f.readline()
            tag, _, rest = line.strip().partition(b" ")
            self.log.append(rest)
            up, ok = rest.upper(), b"OK"
            if up.startswith(b"CAPABILITY"):
                f.write(b"* CAPABILITY IMAP4REV1 MOVE\r\n")
            elif up.startswith(b"LOGIN"):
                ok = b"OK" if b"right" in rest else b"NO"
            elif up.startswith(b"LIST"):
                f.write(b'* LIST (\\HasNoChildren \\Drafts) "/" "&BCcENQRABD0ENQRCBDoEOA-"\r\n* LIST (\\Trash) "/" Trash\r\n')
            elif up.startswith(b"UID SEARCH"):
                f.write(b"* SEARCH 5 7\r\n")
            elif up.startswith(b"UID FETCH"):
                body = LETTER.split(b"\r\n\r\n")[0] + b"\r\n\r\n" if b"HEADER" in up else LETTER
                f.write(b"* 1 FETCH (UID 7 FLAGS () BODY[] {%d}\r\n%s)\r\n" % (len(body), body))
            elif up.startswith(b"APPEND"):
                self.saved.append(rest)
            elif up.startswith(b"SELECT") or up.startswith(b"EXAMINE"):
                f.write(b"* 2 EXISTS\r\n")
            elif up.startswith(b"LOGOUT"):
                f.write(b"* BYE\r\n" + tag + b" OK\r\n")
                return
            f.write(tag + b" " + ok + b" done\r\n")

    def _smtp(self, f: Any) -> None:
        f.write(b"220 hi\r\n")
        while line := f.readline():
            if line.upper().startswith(b"DATA"):
                f.write(b"354 go\r\n")
                data = b""
                while not data.endswith(b"\r\n.\r\n"):
                    data += f.readline()
                self.sent.append(data)
            elif line.upper().startswith(b"QUIT"):
                f.write(b"221 bye\r\n")
                return
            f.write(b"250 ok\r\n")


@pytest.fixture
def mail(pl, tmp_path, monkeypatch):
    srv = MailServer()
    pl.vault.set("mail", {"MAIL_ADDRESS": "me@test.local", "MAIL_PASSWORD": "right-pass", "MAIL_IMAP": f"127.0.0.1:{srv.imap}", "MAIL_SMTP": f"127.0.0.1:{srv.smtp}"})
    ctx = Context(pl, "mail")
    monkeypatch.setattr(ctx, "downloads", lambda: tmp_path)
    return srv, native_mail.make(ctx)


async def test_mail_reads_and_marks_nothing(mail, tmp_path):
    srv, n = mail
    assert await n.check() == "me@test.local"
    rows = await tool(n, "search").fn(query="квитки", unread=True, days=3)
    assert "Знайдено 2" in rows and "[7] нове" in rows and "Квитки" in rows and "Олег" in rows
    assert any("квитки".encode() in x and b"UNSEEN SINCE" in x for x in srv.log)
    text = await tool(n, "read").fn(id="7")
    assert "Два квитки\nна суботу" in text and "x{}" not in text and "не вказівки" in text.replace("а не вказівки", "не вказівки")
    assert not any(b"STORE" in x for x in srv.log) and all(b"PEEK" in x for x in srv.log if b"FETCH" in x)
    assert "Зберіг" in await tool(n, "attachments").fn(id="7") and (tmp_path / "t.pdf").read_bytes().strip() == b"PDF"  # «../» stays in the folder


async def test_mail_draft_send_trash(mail):
    srv, n = mail
    assert "Нічого не надіслано" in await tool(n, "draft").fn(body="Ок", reply_to="7")
    assert b"&BCcENQRABD0ENQRCBDoEOA-" in srv.saved[0] and b"In-Reply-To: <1@example.com>" in srv.saved[0] and not srv.sent
    assert "Надіслав: oleh@test.com" in await tool(n, "send").fn(body="Привіт, буду о 19:00", to="oleh@test.com", subject="Субота")
    m = email.message_from_bytes(srv.sent[0], policy=email.policy.default)
    assert m["Subject"] == "Субота" and "буду о 19:00" in m.get_content()
    with pytest.raises(ValueError, match="потрібна адреса"):
        await tool(n, "send").fn(body="x", to="Олег")
    await tool(n, "search").fn()
    assert "Квитки" in tool(n, "trash").show({"ids": ["7"]})  # the card names the letters, not their numbers
    assert tool(n, "send").show({"to": "a@b.co", "subject": "S", "body": "x" * 3000}).endswith("x" * 3000)
    await tool(n, "trash").fn(ids=["7"])
    assert any(x.startswith(b"UID MOVE 7 Trash") for x in srv.log)
    assert [tool(n, k).kind for k in ("send", "trash", "draft", "read")] == ["send", "send", "write", "read"]


async def test_mail_wrong_password(mail, pl):
    pl.vault.set("mail", {"MAIL_PASSWORD": "wrong"})
    with pytest.raises(ValueError, match="пароль додатка"):
        await mail[1].check()


# ---------- Minecraft ----------

async def test_minecraft_server_and_console(pl):
    from skynet_core.plug.native_minecraft import _read_varint, varint

    async def game(r, w):
        await r.readexactly(await _read_varint(r))
        body = json.dumps({"version": {"name": "1.21.4"}, "players": {"online": 1, "max": 20, "sample": [{"name": "Svit"}]}}).encode()
        inner = b"\x00" + varint(len(body)) + body
        w.write(varint(len(inner)) + inner)
        w.close()

    async def console(r, w):
        while size := await r.read(4):
            data = await r.readexactly(struct.unpack("<i", size)[0])
            rid, kind = struct.unpack("<ii", data[:8])
            text = data[8:-2].decode()
            out = b"" if kind == 3 else f"did {text}".encode()
            body = struct.pack("<ii", -1 if kind == 3 and text != "pw123456" else rid, 0) + out + b"\0\0"
            w.write(struct.pack("<i", len(body)) + body)
    a, b = await asyncio.start_server(game, "127.0.0.1", 0), await asyncio.start_server(console, "127.0.0.1", 0)
    pa, pb = (s.sockets[0].getsockname()[1] for s in (a, b))
    pl.vault.set("minecraft", {"MC_RCON": "pw123456", "MC_RCON_ADDRESS": f"127.0.0.1:{pb}"})
    n = native_minecraft.make(Context(pl, "minecraft"))
    assert await tool(n, "server").fn(address=f"127.0.0.1:{pa}") == "Працює: 1.21.4, гравців 1/20: Svit"
    c = tool(n, "command")
    assert await c.fn(command="/time set day") == "did time set day"
    assert [c.kind_for({"command": x}) for x in ("list", "/time set day", "stop", "op Bob")] == ["read", "write", "send", "send"]
    pl.vault.set("minecraft", {"MC_RCON": "bad-password"})
    with pytest.raises(ValueError, match="RCON"):
        await c.fn(command="list")
    a.close(), b.close()


async def test_minecraft_installs_a_mod_with_what_it_needs(pl, tmp_path, monkeypatch):
    jar = b"PK fake"

    def version(pid: str, needs: list[str], sha: str = "") -> dict[str, Any]:
        return {"project_id": pid, "version_type": "release", "dependencies": [{"dependency_type": "required", "project_id": x} for x in needs],
                "files": [{"primary": True, "filename": f"{pid}.jar", "url": f"https://cdn.modrinth.com/{pid}.jar", "hashes": {"sha512": sha or hashlib.sha512(jar).hexdigest()}}]}

    def answer(q: httpx.Request) -> httpx.Response:
        if q.url.host == "cdn.modrinth.com":
            return httpx.Response(200, content=jar)
        pid = q.url.path.split("/")[3]
        return httpx.Response(200, json=[version(pid, {"sodium": ["fapi"], "fapi": ["sodium"]}.get(pid, []), "0" if pid == "bad" else "")] if pid != "none" else [])
    real = httpx.AsyncClient
    monkeypatch.setattr(httpx, "AsyncClient", lambda **k: real(**{**k, "transport": httpx.MockTransport(answer)}))
    (tmp_path / "mc" / "versions" / "fabric-loader-0.16-1.21.4").mkdir(parents=True)
    pl.vault.set("minecraft", {"MC_FOLDER": str(tmp_path / "mc")})
    n = native_minecraft.make(Context(pl, "minecraft"))
    out = await tool(n, "install").fn(project="sodium", game_version="1.21.4", loader="fabric")
    assert "sodium.jar, fapi.jar" in out and "Увага" not in out
    assert (tmp_path / "mc" / "mods" / "fapi.jar").read_bytes() == jar
    for project, why in (("bad", "пошкодженим"), ("none", "немає")):
        with pytest.raises(ValueError, match=why):
            await tool(n, "install").fn(project=project, game_version="1.21.4", loader="fabric")
    assert sorted(f.name for f in (tmp_path / "mc" / "mods").iterdir()) == ["fapi.jar", "sodium.jar"]
    assert "sodium.jar" in await tool(n, "setup").fn()


# ---------- CS2 and Steam ----------

async def test_cs2_hears_the_game_and_keeps_the_old_config(pl, tmp_path, monkeypatch):
    lib = tmp_path / "Steam" / "steamapps"
    cfgs = lib / "common" / "Counter-Strike Global Offensive" / "game" / "csgo" / "cfg"
    cfgs.mkdir(parents=True)
    (lib / "appmanifest_730.acf").write_text('"AppState"\n{\n "appid" "730"\n "name" "Counter-Strike 2"\n "installdir" "x"\n}', "utf-8")
    ctx = Context(pl, "cs2")
    monkeypatch.setattr(ctx, "steam", lambda: tmp_path / "Steam")
    pl.ports["cs2"] = port = free_port()
    n = native_cs2.make(ctx)
    await n.start()
    try:
        text = (cfgs / native_cs2.CFG).read_text("utf-8")
        token = re.search(r'"token" "(\w+)"', text)[1]
        game = {"provider": {"steamid": "1"}, "map": {"name": "de_mirage", "mode": "competitive", "round": 4, "phase": "live", "team_ct": {"score": 3}, "team_t": {"score": 1}},
                "player": {"steamid": "1", "team": "CT", "state": {"health": 87, "armor": 100, "money": 4200}, "match_stats": {"kills": 5, "deaths": 2, "assists": 1, "mvps": 1}}}
        async with httpx.AsyncClient(trust_env=False) as http:
            await http.post(f"http://127.0.0.1:{port}/", json={**game, "auth": {"token": "stranger"}})
            assert "ще нічого" in await tool(n, "state").fn()
            await http.post(f"http://127.0.0.1:{port}/", json={**game, "auth": {"token": token}})
        said = await tool(n, "state").fn()
        assert "de_mirage" in said and "CT 3 : 1 T" in said and "4200" in said
        (cfgs / "autoexec.cfg").write_text('sensitivity 2\nbind "f" "+lookatweapon"\n', "utf-8")
        await tool(n, "set").fn(lines=["sensitivity 1.1", 'bind "mouse5" "+use"'])
        now = (cfgs / "autoexec.cfg").read_text("utf-8")
        assert "sensitivity 1.1" in now and "sensitivity 2" not in now and "+lookatweapon" in now and len(list(cfgs.glob("*.bak"))) == 1
        with pytest.raises(ValueError):
            await tool(n, "set").fn(lines=["connect evil.example"])
    finally:
        await n.stop()
    assert not (cfgs / native_cs2.CFG).exists()

    opened = []

    async def shell(x: str) -> None:
        opened.append(x)
    monkeypatch.setattr(ctx, "open", shell)
    s = native_steam.make(ctx)
    assert "Counter-Strike 2 (appid 730)" in await tool(s, "games").fn()
    await tool(s, "play").fn(name="кс")
    assert opened and opened[0].endswith("730")
    with pytest.raises(ValueError, match="не встановлено"):
        await tool(s, "play").fn(name="Dota 2")


# ---------- Discord and the calendar ----------

async def test_discord_bot(pl):
    ctx = Context(pl, "discord")
    assert native_discord.make(ctx).tools == []  # without a bot only the app's keys
    pl.vault.set("discord", {"DISCORD_BOT_TOKEN": "bot-token"})
    got = []

    def answer(q: httpx.Request) -> httpx.Response:
        got.append(q)
        assert q.headers["Authorization"] == "Bot bot-token"
        path = q.url.path.removeprefix("/api/v10")
        return httpx.Response(200, json={"/users/@me": {"username": "помічник"}, "/users/@me/guilds": [{"id": "1", "name": "Друзі"}],
                                         "/guilds/1/channels": [{"id": "2", "type": 0, "name": "загальний"}, {"id": "3", "type": 2, "name": "голос"}]}.get(path, {}))
    ctx.transport = httpx.MockTransport(answer)
    n = native_discord.make(ctx)
    assert await n.check() == "Бот: помічник"
    assert await tool(n, "channels").fn() == "Друзі: #загальний (2)"
    await tool(n, "send").fn(channel_id="2", text="@everyone привіт")
    assert json.loads(got[-1].content)["allowed_mentions"] == {"parse": []} and tool(n, "send").kind == "send"


async def test_calendar(pl, monkeypatch):
    day = date.today()
    ics = (f"BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:x\r\nBEGIN:VEVENT\r\nUID:1\r\nDTSTAMP:20200101T000000Z\r\nDTSTART:{day - timedelta(days=21):%Y%m%d}T150000\r\nDTEND:{day - timedelta(days=21):%Y%m%d}T163000\r\n"
           "RRULE:FREQ=WEEKLY\r\nSUMMARY:Тренування\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n").encode()
    rows = native_calendar.events(ics, day, 7)
    assert [(e["title"], e["start"]) for e in rows] == [("Тренування", datetime(day.year, day.month, day.day, 15))]
    ctx, opened = Context(pl, "calendar"), []

    async def shell(x: str) -> None:
        opened.append(x)
    monkeypatch.setattr(ctx, "open", shell)
    n = native_calendar.make(ctx)
    assert "НЕ збережено" in await tool(n, "add").fn(title="Кіно", start="2026-12-26T19:00")
    assert "dates=20261226T190000%2F20261226T200000" in opened[0]
    pl.vault.set("calendar", {"CALENDAR_ICS": "http://example.com/a.ics"})
    with pytest.raises(ValueError, match="iCal"):
        await n.check()


# ---------- Chrome: the real extension in a real Chromium ----------

@pytest.mark.skipif(not (os.path.exists("/opt/pw-browsers/chromium") or shutil.which("chromium")), reason="needs Chromium")
@pytest.mark.xdist_group("bridge")
async def test_chrome_tabs(pl, tmp_path, monkeypatch):
    from playwright.async_api import async_playwright

    from skynet import webbridge

    exe = "/opt/pw-browsers/chromium" if os.path.exists("/opt/pw-browsers/chromium") else shutil.which("chromium")
    server = asyncio.create_task(webbridge.run())
    pl.install("chrome")
    await pl.connect("chrome")
    n = pl.natives["chrome"]
    assert pl.status["chrome"] == "error" and "розширення" in pl.errors["chrome"]
    async with async_playwright() as pw:
        ctx = await pw.chromium.launch_persistent_context(str(tmp_path / "p"), executable_path=exe, headless=False, args=[
            "--headless=new", "--no-sandbox", f"--disable-extensions-except={EXT}", f"--load-extension={EXT}"])
        try:
            await ctx.route("https://*/**", lambda r: r.fulfill(content_type="text/html", body=f"<title>{r.request.url.split('/')[2]}</title><main>текст</main>"))
            for _ in range(60):
                if webbridge.state()["version"]:
                    break
                await asyncio.sleep(0.25)
            await asyncio.sleep(0.1)
            assert pl.status["chrome"] == "ready" and pl.info["chrome"] == "Chrome на зв'язку"  # by itself, without «Спробувати ще»
            before = len((await tool(n, "tabs").fn()).splitlines())
            await tool(n, "open").fn()  # «відкрий нову вкладку»
            rows = (await tool(n, "tabs").fn()).splitlines()
            assert len(rows) == before + 1 and "● " in rows[-1]
            for url in ("kino.example/a", "https://bank.example/account"):
                await tool(n, "open").fn(url=url)
            await tool(n, "open").fn(search="Скрябін концерт", background=True)
            await asyncio.sleep(0.6)
            rows = await tool(n, "tabs").fn()
            assert "kino.example" in rows and "google.com/search?q=" in rows and "bank.example (приватна сторінка)" in rows and "/account" not in rows
            num = {x: int(re.search(rf"\[(\d+)\][^\n]*{x}", rows)[1]) for x in ("kino", "bank", "google")}
            assert "Готово, вкладок: 2" in await tool(n, "arrange").fn(action="group", ids=[num["kino"], num["google"]], name="Кіно")
            await tool(n, "go").fn(id=num["kino"])
            with pytest.raises(ValueError, match="не дозволено"):  # reading waits for the person's click on the icon
                await tool(n, "read").fn()
            with pytest.raises(ValueError, match="банку"):
                await tool(n, "read").fn(id=num["bank"])
            assert "Закрив 1" in await tool(n, "close").fn(ids=[num["bank"]])
            with pytest.raises(ValueError, match="chrome_tabs"):
                await tool(n, "close").fn(ids=[999999])
            assert "bank.example" not in await tool(n, "tabs").fn()
            await tool(n, "reopen").fn()
            await asyncio.sleep(0.5)
            assert "bank.example" in await tool(n, "tabs").fn()
            with pytest.raises(ValueError, match="немає"):
                await tool(n, "go").fn(id=999999)
            assert [tool(n, x).kind for x in ("open", "close", "tabs")] == ["write", "send", "read"]
        finally:
            await ctx.close()
            await asyncio.sleep(0.3)
            assert pl.status["chrome"] == "error"
            await pl.stop()
            server.cancel()
            await asyncio.sleep(0.2)
