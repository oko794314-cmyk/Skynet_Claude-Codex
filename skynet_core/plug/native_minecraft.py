"""Minecraft: mods from Modrinth into the person's own folder, crash reports, the state of a server, and the console
of the person's own server (RCON). It does not touch the running game."""

from __future__ import annotations

import asyncio
import hashlib
import json
import re
import struct
import zipfile
from pathlib import Path
from typing import Any

import httpx

from .kinds import READ, SEND, WRITE, Native, Tools

API = "https://api.modrinth.com/v2"
UA = "SkyNet-desktop-assistant/1.0"
FOLDERS = {"mod": "mods", "resourcepack": "resourcepacks", "shader": "shaderpacks"}
MAX_FILE = 300_000_000


def varint(n: int) -> bytes:
    out = b""
    while True:
        b, n = n & 0x7F, n >> 7
        out += bytes([b | (0x80 if n else 0)])
        if not n:
            return out


async def _read_varint(r: asyncio.StreamReader) -> int:
    n = 0
    for i in range(5):
        b = (await r.readexactly(1))[0]
        n |= (b & 0x7F) << (7 * i)
        if not b & 0x80:
            return n
    raise ValueError("незрозуміла відповідь сервера")


async def ping(host: str, port: int) -> dict[str, Any]:
    """The same question the game's server list asks."""
    r, w = await asyncio.wait_for(asyncio.open_connection(host, port), 6)
    try:
        name = host.encode()
        hello = b"\x00" + varint(47) + varint(len(name)) + name + struct.pack(">H", port) + b"\x01"
        w.write(varint(len(hello)) + hello + b"\x01\x00")
        await w.drain()

        async def answer() -> dict[str, Any]:
            await _read_varint(r)
            await _read_varint(r)
            size = await _read_varint(r)
            if size > 2_000_000:
                raise ValueError("незрозуміла відповідь сервера")
            return json.loads(await r.readexactly(size))
        return await asyncio.wait_for(answer(), 6)
    finally:
        w.close()


async def rcon(host: str, port: int, password: str, command: str) -> str:
    r, w = await asyncio.wait_for(asyncio.open_connection(host, port), 6)

    async def talk(rid: int, kind: int, text: str) -> tuple[int, str]:
        body = struct.pack("<ii", rid, kind) + text.encode() + b"\0\0"
        w.write(struct.pack("<i", len(body)) + body)
        await w.drain()
        size = struct.unpack("<i", await asyncio.wait_for(r.readexactly(4), 8))[0]
        if not 10 <= size <= 100_000:
            raise ValueError("незрозуміла відповідь консолі")
        data = await asyncio.wait_for(r.readexactly(size), 8)
        return struct.unpack("<i", data[:4])[0], data[8:-2].decode("utf-8", "replace")
    try:
        if (await talk(1, 3, password))[0] == -1:
            raise ValueError("сервер не прийняв пароль RCON")
        return (await talk(2, 2, command))[1]
    finally:
        w.close()


def about(jar: Path) -> str:
    """The mod's own name and version from inside its file."""
    try:
        with zipfile.ZipFile(jar) as z:
            names = set(z.namelist())
            for n in ("fabric.mod.json", "quilt.mod.json"):
                if n in names:
                    d = json.loads(z.read(n).decode("utf-8", "replace"), strict=False)
                    d = d.get("quilt_loader", {}).get("metadata", {}) | {"version": d["quilt_loader"].get("version")} if "quilt_loader" in d else d
                    return f"{d.get('name') or d.get('id')} {d.get('version', '')} (Fabric)"
            for n, loader in (("META-INF/neoforge.mods.toml", "NeoForge"), ("META-INF/mods.toml", "Forge")):
                if n in names:
                    text = z.read(n).decode("utf-8", "replace")
                    m = re.search(r'displayName\s*=\s*"([^"]+)"', text)
                    return f"{m.group(1) if m else jar.stem} ({loader})"
    except (OSError, ValueError, KeyError, zipfile.BadZipFile):
        return "файл пошкоджений"
    return ""


def make(ctx: Any) -> Native:
    t = Tools()

    def home() -> Path:
        own = ctx.key("MC_FOLDER").strip().strip('"')
        p = Path(own).expanduser() if own else ctx.roaming(".minecraft")
        if not p.is_dir():
            raise ValueError(f"немає теки Minecraft {p}: запусти гру раз або вкажи теку збірки в налаштуваннях плагіна")
        return p

    async def get(path: str, **params: Any) -> Any:
        async with httpx.AsyncClient(timeout=20, headers={"User-Agent": UA}) as http:
            r = await http.get(API + path, params=params)
        if r.status_code == 404:
            raise ValueError("на Modrinth такого немає, спершу minecraft_find")
        r.raise_for_status()
        return r.json()

    def versions() -> list[str]:
        d = home() / "versions"
        return sorted((x.name for x in d.iterdir() if x.is_dir()), reverse=True) if d.is_dir() else []

    s = {"type": "string"}
    where = {"game_version": {**s, "description": "напр. 1.21.4"}, "loader": {**s, "enum": ["fabric", "forge", "neoforge", "quilt"]}}

    @t.add("setup", "Що встановлено: версії й збірки гри, моди, ресурспаки, шейдери з їхніми назвами.", title="Дивлюсь теку Minecraft")
    async def setup() -> str:
        def look() -> str:
            root = home()
            rows = [f"Тека: {root}", "Версії: " + (", ".join(versions()[:20]) or "немає")]
            for title, sub in (("Моди", "mods"), ("Ресурспаки", "resourcepacks"), ("Шейдери", "shaderpacks")):
                files = [f for f in sorted((root / sub).glob("*")) if f.suffix in (".jar", ".zip", ".disabled")] if (root / sub).is_dir() else []
                rows.append(f"{title} ({len(files)}):" + "".join(f"\n- {f.name}" + (f" · {a}" if f.suffix != ".zip" and (a := about(f)) else "") for f in files[:60]))
            return "\n".join(rows)
        return await asyncio.to_thread(look)

    @t.add("find", "Знайти на Modrinth мод, ресурспак, шейдер чи збірку під версію гри й завантажувач.",
           {"query": s, "kind": {**s, "enum": ["mod", "resourcepack", "shader", "modpack"]}, **where}, ["query"], title="Шукаю на Modrinth")
    async def find(query: str, kind: str = "mod", game_version: str = "", loader: str = "") -> str:
        facets = [[f"project_type:{kind}"]] + ([[f"versions:{game_version}"]] if game_version else []) + ([[f"categories:{loader}"]] if loader and kind in ("mod", "modpack") else [])
        d = await get("/search", query=query, limit=8, facets=json.dumps(facets))
        return "\n".join(f"- {h['slug']}: {h['title']}, {h['description'][:140]} · {h['downloads']:,} завантажень · https://modrinth.com/{kind}/{h['slug']}"
                         for h in d["hits"]) or "Нічого не знайшов. Спробуй англійською або без версії."

    async def pick(project: str, game_version: str, loader: str) -> dict[str, Any]:
        params = {"game_versions": json.dumps([game_version])} | ({"loaders": json.dumps([loader])} if loader else {})
        rows = await get(f"/project/{project}/version", **params)
        if not rows:
            raise ValueError(f"для {game_version} {loader} версії «{project}» немає")
        return next((v for v in rows if v.get("version_type") == "release"), rows[0])

    async def fetch(v: dict[str, Any], folder: Path) -> str:
        f = next((x for x in v["files"] if x.get("primary")), v["files"][0])
        name = Path(f["filename"].replace("\\", "/")).name
        if not name.endswith((".jar", ".zip")) or not f["url"].startswith("https://cdn.modrinth.com/"):
            raise ValueError("незвичний файл на Modrinth, не ставлю")
        out = folder / name
        if out.exists():
            return f"{name} (вже був)"
        digest, size, tmp = hashlib.sha512(), 0, folder / (name + ".part")
        try:
            async with httpx.AsyncClient(timeout=60, headers={"User-Agent": UA}) as http, http.stream("GET", f["url"]) as r:
                r.raise_for_status()
                with tmp.open("wb") as w:
                    async for chunk in r.aiter_bytes():
                        size += len(chunk)
                        if size > MAX_FILE:
                            raise ValueError("файл завеликий")
                        digest.update(chunk)
                        w.write(chunk)
            if digest.hexdigest() != f["hashes"]["sha512"]:
                raise ValueError("файл завантажився пошкодженим, спробуй ще раз")
            tmp.replace(out)
        finally:
            tmp.unlink(missing_ok=True)
        return name

    @t.add("install", "Поставити з Modrinth (project це slug з minecraft_find) разом з обов'язковими залежностями. Для мода потрібен loader.",
           {"project": s, "kind": {**s, "enum": list(FOLDERS)}, **where}, ["project", "game_version"], WRITE, 240, "Ставлю для Minecraft")
    async def install(project: str, game_version: str, kind: str = "mod", loader: str = "") -> str:
        if kind == "mod" and not loader:
            raise ValueError("скажи завантажувач (fabric, forge, neoforge, quilt): видно в minecraft_setup")
        if not re.fullmatch(r"[\w.!@$()`+,-]{1,64}", project):
            raise ValueError("project це коротка назва з minecraft_find")
        folder = home() / FOLDERS[kind]
        folder.mkdir(exist_ok=True)
        done, seen, queue = [], set(), [project]
        while queue and len(seen) < 25:
            v = await pick(queue.pop(0), game_version, loader if kind == "mod" else "")
            if v["project_id"] in seen:
                continue
            seen.add(v["project_id"])
            done.append(await fetch(v, folder))
            queue += [d["project_id"] for d in v.get("dependencies", []) if d.get("dependency_type") == "required" and d.get("project_id") and d["project_id"] not in seen]
        note = "" if any(loader.lower() in x.lower() for x in versions()) or not loader else f" Увага: {loader} серед версій гри не бачу, його треба поставити окремо."
        return f"Поставив у {folder}: " + ", ".join(done) + ". Перезапусти гру." + note

    @t.add("remove", "Прибрати мод, ресурспак чи шейдер у Кошик: name це ім'я файлу з minecraft_setup.", {"name": s}, ["name"], SEND, title="Прибираю мод")
    async def remove(name: str) -> str:
        p = next((home() / sub / Path(name).name for sub in FOLDERS.values() if (home() / sub / Path(name).name).is_file()), None)
        if p is None:
            raise ValueError("такого файлу немає, дивись minecraft_setup")
        return await ctx.trash(p)

    @t.add("crash", "Останній звіт про падіння гри й хвіст журналу: щоб пояснити, чому не запускається.", title="Читаю звіт про падіння")
    async def crash() -> str:
        def look() -> str:
            reports = sorted((home() / "crash-reports").glob("*.txt"), key=lambda f: f.stat().st_mtime)
            out = f"[Звіт {reports[-1].name}]\n{reports[-1].read_text('utf-8', 'replace')[:6000]}\n\n" if reports else "Звітів про падіння немає.\n"
            log = home() / "logs" / "latest.log"
            return out + (f"[Кінець журналу]\n{log.read_text('utf-8', 'replace')[-4000:]}" if log.is_file() else "")
        return await asyncio.to_thread(look)

    @t.add("server", "Чи працює сервер: версія, скільки гравців, хто онлайн.", {"address": {**s, "description": "host або host:port"}}, ["address"], title="Питаю сервер")
    async def server(address: str) -> str:
        m = re.fullmatch(r"([\w.-]+)(?::(\d{1,5}))?", address.strip())
        if not m:
            raise ValueError("адреса як play.example.com або 192.168.0.5:25565")
        try:
            d = await ping(m.group(1), int(m.group(2) or 25565))
        except (OSError, asyncio.TimeoutError, asyncio.IncompleteReadError):
            raise ValueError("сервер не відповідає (вимкнений, інший порт або закритий)") from None
        p = d.get("players", {})
        names = ", ".join(str(x.get("name")) for x in p.get("sample") or [])
        return f"Працює: {d.get('version', {}).get('name')}, гравців {p.get('online')}/{p.get('max')}" + (f": {names[:400]}" if names else "")

    def danger(args: dict[str, Any]) -> str:
        first = str(args.get("command", "")).lstrip("/ ").split(" ")[0].lower()
        return READ if first in ("list", "seed", "help") else SEND if first in ("stop", "ban", "ban-ip", "op", "deop", "kick", "kill", "clear", "fill", "whitelist", "save-off") else WRITE

    if ctx.key("MC_RCON"):
        @t.add("command", "Команда в консоль власного сервера людини (RCON): list, time set day, give …", {"command": s}, ["command"], danger, title="Команда серверу Minecraft")
        async def command(command: str) -> str:
            m = re.fullmatch(r"(?:([\w.-]+):)?(\d{1,5})", ctx.key("MC_RCON_ADDRESS").strip() or "25575")
            if not m:
                raise ValueError("адреса RCON має бути як 127.0.0.1:25575")
            return await rcon(m.group(1) or "127.0.0.1", int(m.group(2)), ctx.key("MC_RCON"), command.strip().lstrip("/")[:1000]) or "Виконано."

    async def check() -> str:
        return f"Знайшов теку, версій: {len(await asyncio.to_thread(versions))}"

    return Native(t.items, check=check)
