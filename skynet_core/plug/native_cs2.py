"""Counter-Strike 2 through Valve's own Game State Integration: the game itself posts the score, health and money to
this computer. Nothing reads the game's memory and nothing presses keys in a match, so there is nothing to ban for."""

from __future__ import annotations

import asyncio
import json
import re
import secrets
import shutil
import time
from pathlib import Path
from typing import Any

from .kinds import READ, WRITE, Native, Tools

PORT = 8798
CFG = "gamestate_integration_skynet.cfg"
MARK = "// SkyNet"


def config(token: str, port: int = PORT) -> str:
    data = "\n".join(f'  "{k}" "1"' for k in ("provider", "map", "map_round_wins", "round", "player_id", "player_state", "player_weapons", "player_match_stats"))
    return (f'"SkyNet"\n{{\n "uri" "http://127.0.0.1:{port}/"\n "timeout" "5.0"\n "buffer" "0.5"\n "throttle" "1.0"\n "heartbeat" "30.0"\n'
            f' "auth"\n {{\n  "token" "{token}"\n }}\n "data"\n {{\n{data}\n }}\n}}\n')


def told(s: dict[str, Any]) -> str:
    m, p = s.get("map") or {}, s.get("player") or {}
    if not m:
        return "Гра запущена, але зараз не в матчі."
    st, ms = p.get("state") or {}, p.get("match_stats") or {}
    mine = s.get("provider", {}).get("steamid") == p.get("steamid")
    side = p.get("team") if mine else None
    ct, tt = m.get("team_ct", {}).get("score", 0), m.get("team_t", {}).get("score", 0)
    out = [f"Карта {m.get('name')}, режим {m.get('mode')}, раунд {m.get('round', 0) + 1}, фаза {m.get('phase')}. Рахунок CT {ct} : {tt} T."]
    if p:
        out.append(f"{'Людина' if mine else 'Зараз дивиться за ' + str(p.get('name'))}: {side or p.get('team', '')}, здоров'я {st.get('health')}, броня {st.get('armor')}, "
                   f"гроші {st.get('money')}, у матчі {ms.get('kills')}/{ms.get('deaths')}/{ms.get('assists')} (вбивства/смерті/допомоги), MVP {ms.get('mvps')}.")
        guns = [w.get("name", "").removeprefix("weapon_") for w in (p.get("weapons") or {}).values()]
        if guns:
            out.append("Зброя: " + ", ".join(guns))
    return " ".join(out)


def make(ctx: Any) -> Native:
    t = Tools()
    state: dict[str, Any] = {"last": None, "at": 0.0, "server": None, "problem": ""}

    def folder() -> Path:
        root = ctx.steam()
        libs = [root] if root else []
        if root and (f := root / "steamapps" / "libraryfolders.vdf").is_file():
            libs += [Path(m.replace("\\\\", "\\")) for m in re.findall(r'"path"\s+"([^"]+)"', f.read_text("utf-8", "replace"))]
        for lib in libs:
            p = lib / "steamapps" / "common" / "Counter-Strike Global Offensive" / "game" / "csgo" / "cfg"
            if p.is_dir():
                return p
        raise ValueError("CS2 на цьому ПК не знайшов")

    def token() -> str:
        if not ctx.key("CS2_TOKEN"):
            ctx.save({"CS2_TOKEN": secrets.token_hex(16)})
        return ctx.key("CS2_TOKEN")

    async def serve(r: asyncio.StreamReader, w: asyncio.StreamWriter) -> None:
        try:
            head = (await asyncio.wait_for(r.readuntil(b"\r\n\r\n"), 5)).decode("latin-1").lower()
            size = int((re.search(r"content-length: *(\d+)", head) or [0, 0])[1])
            body = await asyncio.wait_for(r.readexactly(size), 5) if 0 < size < 300_000 else b""
            data = json.loads(body) if body else {}
            if secrets.compare_digest(str((data.get("auth") or {}).get("token", "")), token()):  # only the game knows it
                data.pop("auth", None)
                state.update(last=data, at=time.time())
            w.write(b"HTTP/1.1 200 OK\r\nContent-Length: 0\r\nConnection: close\r\n\r\n")
            await w.drain()
        except (ValueError, OSError, asyncio.TimeoutError, asyncio.IncompleteReadError, asyncio.LimitOverrunError):
            pass
        finally:
            w.close()

    async def start() -> None:
        try:
            state["server"] = await asyncio.start_server(serve, "127.0.0.1", ctx.port("cs2", PORT))
        except OSError:
            state["problem"] = f"порт {PORT} зайнятий іншою програмою"
            return
        try:  # the game reads this file when it starts
            f = await asyncio.to_thread(folder) / CFG
            text = config(token(), ctx.port("cs2", PORT))
            if not f.is_file() or f.read_text("utf-8", "replace") != text:
                f.write_text(text, "utf-8")
        except (ValueError, OSError) as e:
            state["problem"] = str(e)

    async def stop() -> None:
        if state["server"] is not None:
            state["server"].close()
            state["server"] = None
        try:
            (await asyncio.to_thread(folder) / CFG).unlink(missing_ok=True)
        except (ValueError, OSError):
            pass

    @t.add("state", "Що зараз у матчі CS2: карта, рахунок, здоров'я, гроші, статистика (лише читання, дає сама гра).", title="Дивлюсь матч CS2")
    async def now() -> str:
        if state["problem"]:
            raise ValueError(state["problem"])
        age = time.time() - state["at"]
        if state["last"] is None or age > 90:
            return "Гра ще нічого не прислала: CS2 закрита, або була запущена до встановлення плагіна (тоді перезапусти її)."
        return f"(дані {int(age)} с тому) " + told(state["last"])

    @t.add("settings", "Власні налаштування з autoexec.cfg: бінди, приціл, чутливість.", kind=READ, title="Читаю autoexec")
    async def settings() -> str:
        f = await asyncio.to_thread(folder) / "autoexec.cfg"
        return f"{f}\n{f.read_text('utf-8', 'replace')[:8000]}" if f.is_file() else "autoexec.cfg ще немає."

    @t.add("set", "Записати рядки в autoexec.cfg (бінди, приціл, fps_max…), стара копія лишається поруч. Рядок з тим самим налаштуванням замінюється.",
           {"lines": {"type": "array", "items": {"type": "string"}, "maxItems": 40}}, ["lines"], WRITE, title="Міняю autoexec CS2")
    async def set_(lines: list[str]) -> str:
        good = [" ".join(x.split()) for x in lines if x.strip()]
        for x in good:
            if not re.match(r"(bind|unbind|alias|cl_|fps_|sensitivity|volume|snd_|voice_|viewmodel_|r_|mat_|m_|hud_|zoom_|joy|con_|echo|safezone|ui_|gameinstructor)", x, re.I) \
                    or re.search(r"rcon|password|sv_cheats|connect |exec ", x, re.I):
                raise ValueError(f"рядок «{x[:60]}» не схожий на бінд чи налаштування гри")
        key = lambda x: " ".join(x.lower().replace('"', "").split()[:2 if x.lower().startswith(("bind", "unbind", "alias")) else 1])  # noqa: E731
        f = await asyncio.to_thread(folder) / "autoexec.cfg"
        old = f.read_text("utf-8", "replace").splitlines() if f.is_file() else []
        if old:
            shutil.copy2(f, f.with_name(f"autoexec.skynet-{time.strftime('%Y%m%d-%H%M%S')}.bak"))
        new = {key(x) for x in good}
        keep = [x for x in old if x.strip() != MARK and (not x.strip() or key(x) not in new)]
        f.write_text("\n".join([*keep, MARK, *good]) + "\n", "utf-8")
        return f"Записав {len(good)} рядків у {f}. У грі набери в консолі: exec autoexec"

    async def check() -> str:
        p = await asyncio.to_thread(folder)
        if state["problem"]:
            raise ValueError(state["problem"])
        return f"Готово: {p}. Якщо CS2 відкрита, перезапусти її раз"

    return Native(t.items, check=check, start=start, stop=stop)
