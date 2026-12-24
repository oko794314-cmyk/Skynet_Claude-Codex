"""Launching programs without a hardcoded list.

Candidates come from where Windows itself keeps them: Start Menu shortcuts, registered applications
(App Paths), Microsoft Store apps (Get-StartApps) and folders the person allowed in SKYNET_APP_PATHS.
Skynet can only start something that was found there, never an arbitrary path from the model.
If a window of the program is already open, it is activated instead of starting a second copy.
After a launch the result is checked: a new window must appear, otherwise the answer says "unknown"
and the model is told not to repeat the launch blindly.
"""

from __future__ import annotations

import asyncio
import difflib
import json
import logging
import os
import re
import time
import subprocess
import sys
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Callable, Protocol

from .tools.base import Tool

log = logging.getLogger(__name__)

IS_WINDOWS = sys.platform == "win32"
# Not programs the person wants to open: uninstallers, documentation, "website" shortcuts.
SKIP_NAME = re.compile(r"uninstall|unins\d|деінстал|удалить|видалити програму|readme|release notes|help|довідк|"
                       r"documentation|website|веб-сайт|сайт|license|ліцензі", re.IGNORECASE)
LAUNCH_WAIT = 8.0


@dataclass(frozen=True)
class AppEntry:
    name: str
    target: str   # .lnk/.url/.exe path, or a Store AppID
    kind: str     # "startmenu" | "registry" | "store" | "allowed" | "steam"

    @property
    def shown_path(self) -> str:
        return self.target if self.kind != "store" else f"Microsoft Store: {self.target}"


class SystemBackend(Protocol):
    def start_menu_dirs(self) -> list[Path]: ...
    def registered_apps(self) -> list[tuple[str, str]]: ...
    def store_apps(self) -> list[tuple[str, str]]: ...
    def launch(self, entry: AppEntry) -> None: ...
    def window_titles(self) -> list[str]: ...
    def focus(self, title: str) -> str | None: ...


def steam_root() -> Path | None:
    if not IS_WINDOWS:
        return None
    import winreg

    try:
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, r"Software\Valve\Steam") as k:
            return Path(str(winreg.QueryValueEx(k, "SteamPath")[0]))
    except OSError:
        return None


def steam_games(root: Path | None) -> list[AppEntry]:
    """Installed games from every Steam library (appmanifest_*.acf); they start through steam://."""
    if root is None:
        return []
    libs = [root]
    try:
        text = (root / "steamapps" / "libraryfolders.vdf").read_text(encoding="utf-8", errors="replace")
        libs += [Path(m.replace("\\\\", "\\")) for m in re.findall(r'"path"\s+"([^"]+)"', text)]
    except OSError:
        pass
    games: dict[str, AppEntry] = {}
    for lib in libs:
        for manifest in (lib / "steamapps").glob("appmanifest_*.acf"):
            try:
                body = manifest.read_text(encoding="utf-8", errors="replace")
            except OSError:
                continue
            appid, name = re.search(r'"appid"\s+"(\d+)"', body), re.search(r'"name"\s+"([^"]+)"', body)
            if appid and name and not name.group(1).startswith(("Steamworks", "Proton", "Steam Linux")):
                games[appid.group(1)] = AppEntry(name.group(1), f"steam://rungameid/{appid.group(1)}", "steam")
    return list(games.values())


class RealSystem:
    """Windows. On other systems everything is empty, so the tools simply find nothing."""

    def __init__(self, windows: Callable[[], list[str]] | None = None, focus: Callable[[str], str | None] | None = None):
        self._windows = windows
        self._focus = focus

    def start_menu_dirs(self) -> list[Path]:
        dirs = []
        for var in ("ProgramData", "APPDATA"):
            if base := os.environ.get(var):
                dirs.append(Path(base) / "Microsoft" / "Windows" / "Start Menu" / "Programs")
        return dirs

    def extra_apps(self) -> list[AppEntry]:
        """What people also count as "their apps" but the Start menu may not list: Desktop shortcuts and Steam games."""
        if not IS_WINDOWS:
            return []
        out: list[AppEntry] = []
        for base in (os.environ.get("USERPROFILE"), os.environ.get("PUBLIC"), os.environ.get("OneDrive")):
            desk = Path(base) / "Desktop" if base else None
            if desk and desk.is_dir():  # top level only: a desktop can hold huge folders
                out += [AppEntry(p.stem, str(p), "startmenu") for p in desk.iterdir() if p.suffix.lower() in (".lnk", ".url")]
        return out + steam_games(steam_root())

    def registered_apps(self) -> list[tuple[str, str]]:
        if not IS_WINDOWS:
            return []
        import winreg

        out: list[tuple[str, str]] = []
        for hive in (winreg.HKEY_LOCAL_MACHINE, winreg.HKEY_CURRENT_USER):
            try:
                with winreg.OpenKey(hive, r"Software\Microsoft\Windows\CurrentVersion\App Paths") as root:
                    for i in range(winreg.QueryInfoKey(root)[0]):
                        key = winreg.EnumKey(root, i)
                        try:
                            with winreg.OpenKey(root, key) as k:
                                path = str(winreg.QueryValueEx(k, "")[0]).strip('"')
                        except OSError:
                            continue
                        if path.lower().endswith(".exe"):
                            out.append((Path(key).stem, path))
            except OSError:
                continue
        return out

    def store_apps(self) -> list[tuple[str, str]]:
        if not IS_WINDOWS:
            return []
        try:
            r = subprocess.run(
                ["powershell.exe", "-NoProfile", "-NonInteractive", "-Command",
                 "[Console]::OutputEncoding=[Text.Encoding]::UTF8; Get-StartApps | ForEach-Object { $_.Name + '|' + $_.AppID }"],
                capture_output=True, timeout=20, text=True, encoding="utf-8", errors="replace")
        except (OSError, subprocess.TimeoutExpired):
            return []
        out = []
        for line in r.stdout.splitlines():
            name, _, appid = line.rpartition("|")
            if name.strip() and appid.strip() and "!" in appid:  # AppUserModelID of a packaged app
                out.append((name.strip(), appid.strip()))
        return out

    def launch(self, entry: AppEntry) -> None:
        if not IS_WINDOWS:
            raise RuntimeError("запуск програм працює лише на Windows")
        if entry.kind == "store":
            subprocess.Popen(["explorer.exe", f"shell:AppsFolder\\{entry.target}"])
        else:
            os.startfile(entry.target)  # type: ignore[attr-defined]  # .lnk, .url and .exe all go through the shell

    def window_titles(self) -> list[str]:
        return self._windows() if self._windows else []

    def focus(self, title: str) -> str | None:
        return self._focus(title) if self._focus else None


def _norm(s: str) -> str:
    return re.sub(r"[^\w]+", " ", s.casefold()).strip()


def score(query: str, name: str) -> float:
    q, n = _norm(query), _norm(name)
    if not q or not n:
        return 0.0
    if q == n:
        return 1.0
    if n.startswith(q) or q.startswith(n):
        return 0.9
    qw = q.split()
    if all(w in n.split() or w in n for w in qw):
        return 0.8
    return difflib.SequenceMatcher(None, q, n).ratio() * 0.75 if len(q) >= 3 else 0.0


# Built-in Windows apps are listed under localized names; people (and models) often ask in English.
ALIASES: dict[str, list[str]] = {
    "calculator": ["калькулятор"], "calc": ["калькулятор"], "notepad": ["блокнот"], "camera": ["камера"],
    "settings": ["налаштування", "параметри"], "clock": ["годинник"], "alarms": ["годинник"],
    "file explorer": ["файловий провідник", "провідник"], "explorer": ["файловий провідник", "провідник"],
    "photos": ["фотографії"], "task manager": ["диспетчер завдань"], "control panel": ["панель керування"],
    "snipping tool": ["засіб захоплення фрагментів", "захоплення та ескіз"], "calendar": ["календар"],
    "mail": ["пошта"], "maps": ["карти"], "paint": ["paint"], "terminal": ["термінал", "windows terminal"],
    "command prompt": ["командний рядок"], "cmd": ["командний рядок"], "media player": ["медіапрогравач"],
    "voice recorder": ["диктофон"], "sticky notes": ["наліпки"], "weather": ["погода"],
}


def english_name(e: AppEntry) -> str:
    """Store apps have localized names ("Калькулятор"); their AppID keeps the English one:
    Microsoft.WindowsCalculator_8wekyb3d8bbwe!App -> "Microsoft Windows Calculator"."""
    if e.kind == "store":
        pkg = e.target.split("_", 1)[0].split("!", 1)[0]
    elif e.kind in ("registry", "allowed", "startmenu"):
        pkg = Path(e.target).stem if e.kind != "startmenu" else ""
    else:
        pkg = ""
    return re.sub(r"(?<=[a-z])(?=[A-Z])|[._-]+", " ", pkg)


class Apps:
    def __init__(self, system: SystemBackend, allowed_paths: list[Path] | None = None,
                 on_window: Callable[[str], None] | None = None):
        self.system = system
        self.on_window = on_window or (lambda title: None)  # told which window the program opened or got activated
        self.allowed_paths = list(allowed_paths or [])
        self.custom_file: Path | None = None  # programs the person added by hand in the window
        self._last: dict[str, AppEntry] = {}
        self._opened: dict[str, str] = {}  # program -> title of the window it opened (localized titles differ from names)
        # The Start menu scan runs PowerShell (Get-StartApps) and takes seconds: reuse it for a minute.
        self.cache_seconds = 60.0 if IS_WINDOWS else 0.0
        self._cache: tuple[float, list[AppEntry]] | None = None

    # ---------- discovery ----------

    def catalog(self) -> list[AppEntry]:
        now = time.monotonic()
        if self._cache is not None and now - self._cache[0] < self.cache_seconds:
            return self._cache[1]
        entries = self._scan()
        self._cache = (now, entries)
        return entries

    def _scan(self) -> list[AppEntry]:
        seen: dict[tuple[str, str], AppEntry] = {}

        def add(e: AppEntry) -> None:
            if e.name and not SKIP_NAME.search(e.name):
                seen.setdefault((e.name.casefold(), e.kind), e)

        for d in self.system.start_menu_dirs():
            if not d.is_dir():
                continue
            for p in d.rglob("*"):
                if p.suffix.lower() in (".lnk", ".url") and p.is_file():
                    add(AppEntry(p.stem, str(p), "startmenu"))
        for name, path in self.system.registered_apps():
            add(AppEntry(name, path, "registry"))
        for name, appid in self.system.store_apps():
            add(AppEntry(name, appid, "store"))
        for e in getattr(self.system, "extra_apps", lambda: [])():
            if not any(k[0] == e.name.casefold() for k in seen):  # the same shortcut as in the Start menu
                add(e)
        for path in self.custom_paths():
            if path.is_file():
                seen[(path.stem.casefold(), "allowed")] = AppEntry(path.stem, str(path), "allowed")
        for base in self.allowed_paths:
            if base.is_file() and base.suffix.lower() == ".exe":
                add(AppEntry(base.stem, str(base), "allowed"))
            elif base.is_dir():
                for p in base.glob("*.exe"):
                    if not SKIP_NAME.search(p.stem) and not re.search(r"setup|install", p.stem, re.IGNORECASE):
                        add(AppEntry(p.stem, str(p), "allowed"))
        return list(seen.values())

    def custom_paths(self) -> list[Path]:
        try:
            return [Path(p) for p in json.loads(self.custom_file.read_text(encoding="utf-8"))] if self.custom_file else []
        except (OSError, ValueError, TypeError):
            return []

    def add_custom(self, raw: str) -> str:
        """The person (never the model) points at a program that was not found; returns its name."""
        path = Path(os.path.expandvars(raw.strip().strip('"'))).expanduser()
        if str(path).startswith("\\\\") or path.suffix.lower() not in (".exe", ".lnk", ".url") or not path.is_file():
            raise ValueError("Потрібен шлях до файлу .exe або ярлика, який є на цьому комп'ютері")
        if self.custom_file is None:
            raise ValueError("Ніде зберегти: не задана тека даних")
        paths = list(dict.fromkeys([*map(str, self.custom_paths()), str(path)]))[-50:]
        self.custom_file.parent.mkdir(parents=True, exist_ok=True)
        self.custom_file.write_text(json.dumps(paths, ensure_ascii=False), encoding="utf-8")
        self._cache = None
        return path.stem

    def search(self, query: str, limit: int = 8) -> list[tuple[float, AppEntry]]:
        ranked = self._rank(query, self.catalog())
        if not ranked and self._cache is not None and self.cache_seconds:
            self._cache = None  # maybe installed a minute ago: one fresh scan before "not found"
            ranked = self._rank(query, self.catalog())
        return ranked[:limit]

    def _rank(self, query: str, entries: list[AppEntry]) -> list[tuple[float, AppEntry]]:
        queries = [query, *ALIASES.get(_norm(query), [])]
        ranked = [(max(max(score(q, e.name) for q in queries), score(query, english_name(e))), e) for e in entries]
        ranked = [(s, e) for s, e in ranked if s >= 0.6]
        # Start Menu entries are what the person sees in "Пуск": prefer them on equal score
        order = {"startmenu": 0, "store": 1, "allowed": 2, "registry": 3}
        ranked.sort(key=lambda t: (-t[0], order.get(t[1].kind, 9), t[1].name.casefold()))
        return ranked

    def _remember(self, found: list[tuple[float, AppEntry]]) -> list[str]:
        self._last = {}
        lines = []
        for i, (_, e) in enumerate(found, 1):
            key = f"a{i}"
            self._last[key] = e
            lines.append(f"{key}: «{e.name}»  [{e.kind}]  {e.shown_path}")
        return lines

    # ---------- tools ----------

    async def find_app(self, query: str) -> str:
        found = await asyncio.to_thread(self.search, query)
        if not found:
            return (f"Програму «{query}» не знайдено серед ярликів меню «Пуск», зареєстрованих програм і Microsoft Store. "
                    "Спробуй іншу назву (як у меню «Пуск», можна англійською) або попроси користувача додати теку в SKYNET_APP_PATHS.")
        return "Знайдено:\n" + "\n".join(self._remember(found))

    def _open_window_for(self, name: str) -> str | None:
        n = _norm(name)
        for title in self.system.window_titles():  # called from a worker thread
            t = _norm(title)
            if n and (n in t or (len(t) >= 4 and t in n)):
                return title
        return None

    async def open_app(self, query: str = "", id: str = "", new_window: bool = False) -> str:
        entry: AppEntry | None = self._last.get(id) if id else None
        if id and entry is None:  # models often pass the shortcut path or Store AppID instead of a1, a2...
            entry = next((e for e in [*self._last.values(), *await asyncio.to_thread(self.catalog)]
                          if id.strip().casefold() in (e.target.casefold(), e.name.casefold())), None)
        if id and entry is None:
            return f"ПОМИЛКА: id «{id}» немає. Спершу виклич find_app."
        if entry is None:
            if not query.strip():
                return "ПОМИЛКА: потрібна назва програми (query) або id з find_app."
            found = await asyncio.to_thread(self.search, query)
            if not found:
                return await self.find_app(query)
            top = found[0][0]
            same = [f for f in found if f[0] >= top - 1e-9]
            if len(same) > 1 or top < 0.8:
                lines = self._remember(found)
                return ("НЕОДНОЗНАЧНО: не запускаю навмання. Покажи користувачу варіанти і виклич open_app з id обраного:\n"
                        + "\n".join(lines))
            entry = same[0][1]
            self._last = {"a1": entry}
        if not new_window:
            title = self._opened.get(entry.name)
            if title is not None:  # the same window, even if its title got a "*" for unsaved changes
                key = title.lstrip("*").strip()
                title = next((t for t in await asyncio.to_thread(self.system.window_titles)
                              if t.lstrip("*").strip() == key), None)
            if title is None:
                title = await asyncio.to_thread(self._open_window_for, entry.name)
            if title is not None:
                got = await asyncio.to_thread(self.system.focus, title)
                if got:
                    self.on_window(got)
                    return f"OK: «{entry.name}» уже відкрита, активував вікно «{got}»."
        before = set(await asyncio.to_thread(self.system.window_titles))
        try:
            await asyncio.to_thread(self.system.launch, entry)
        except Exception as e:  # noqa: BLE001
            return f"ПОМИЛКА запуску «{entry.name}»: {type(e).__name__}: {e}"
        deadline = asyncio.get_running_loop().time() + LAUNCH_WAIT
        while asyncio.get_running_loop().time() < deadline:
            await asyncio.sleep(0.5)
            new = [t for t in await asyncio.to_thread(self.system.window_titles) if t not in before]
            if new:
                self._opened[entry.name] = new[0]
                self.on_window(new[0])
                return f"OK: «{entry.name}» запущено, з'явилось вікно «{new[0]}»."
        return (f"НЕВІДОМО: «{entry.name}» запущено, але нового вікна за {int(LAUNCH_WAIT)} с не видно. "
                "Не запускай повторно: виклич list_windows і перевір, чи програма відкрилась (можливо, вікно мале або з іншою назвою).")

    def describe_open(self, args: dict) -> str:
        entry = self._last.get(str(args.get("id") or ""))
        name = entry.name if entry else (args.get("query") or args.get("id") or "?")
        return f"Відкрити програму «{name}»" + (" у новому вікні" if args.get("new_window") else "")

    def tools(self) -> list[Tool]:
        s = {"type": "string"}
        return [
            Tool("find_app", "Знайти встановлену програму за назвою: ярлики меню «Пуск», зареєстровані програми, "
                 "Microsoft Store і дозволені теки. Повертає назви, id і шляхи.",
                 {"type": "object", "properties": {"query": s}, "required": ["query"]}, self.find_app, "read", "apps"),
            Tool("open_app", "Запустити програму за назвою або id з find_app. Якщо її вікно вже відкрите, активує його. "
                 "Якщо збігів кілька, нічого не запускає, а повертає список. Результат перевіряється появою вікна.",
                 {"type": "object", "properties": {"query": s, "id": s, "new_window": {"type": "boolean"}}, "required": []},
                 self.open_app, "exec", "apps", controls_pc=True, describe=self.describe_open),
        ]


def parse_paths(raw: str) -> list[Path]:
    return [Path(p.strip()).expanduser() for p in raw.split(";") if p.strip()]
