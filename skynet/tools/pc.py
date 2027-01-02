"""PC tools: launch and close programs, volume, media keys, open links and files."""
from __future__ import annotations

import re
import difflib
import contextvars
import json
import os
import subprocess
import sys
import threading
import time
from pathlib import Path

from .base import FREE, SESSION, ToolError, access, tool, section

section(__name__, "apps")

IS_WIN = sys.platform == "win32"

# Common spoken names -> what the program is called in the Start menu.
ALIASES = {
    "телеграм": "telegram", "телега": "telegram", "тг": "telegram",
    "хром": "chrome", "гугл хром": "chrome", "браузер": "chrome",
    "діскорд": "discord", "дискорд": "discord", "дс": "discord",
    "стім": "steam", "стим": "steam",
    "ворд": "word", "ексель": "excel", "ексел": "excel", "павер поінт": "powerpoint", "поверпоінт": "powerpoint",
    "спотіфай": "spotify", "спотифай": "spotify",
    "блокнот": "notepad", "калькулятор": "calculator", "провідник": "explorer",
    "вс код": "visual studio code", "вскод": "visual studio code", "vs code": "visual studio code", "vscode": "visual studio code",
    "обс": "obs studio", "зум": "zoom", "вайбер": "viber", "ютуб": "youtube",
    "налаштування": "settings", "диспетчер задач": "task manager", "диспетчер завдань": "task manager",
    "телегу": "telegram", "телеграмм": "telegram", "телеграму": "telegram", "дискорт": "discord", "пейнт": "paint",
    "майнкрафт": "minecraft", "майн": "minecraft", "роблокс": "roblox", "фортнайт": "fortnite", "валорант": "valorant", "дота": "dota 2", "доту": "dota 2",
    "кс": "counter-strike 2", "кс го": "counter-strike 2", "кс 2": "counter-strike 2", "контру": "counter-strike 2",
}
BUILTIN = {"notepad": "notepad.exe", "calculator": "calc.exe", "explorer": "explorer.exe",
           "task manager": "taskmgr.exe", "settings": "ms-settings:", "paint": "mspaint.exe"}

_TRANSLIT = str.maketrans({
    "а": "a", "б": "b", "в": "v", "г": "h", "ґ": "g", "д": "d", "е": "e", "є": "ie", "ж": "zh", "з": "z",
    "и": "y", "і": "i", "ї": "i", "й": "i", "к": "k", "л": "l", "м": "m", "н": "n", "о": "o", "п": "p",
    "р": "r", "с": "s", "т": "t", "у": "u", "ф": "f", "х": "kh", "ц": "ts", "ч": "ch", "ш": "sh",
    "щ": "shch", "ь": "", "ю": "iu", "я": "ia", "ы": "y", "э": "e", "ё": "e", "ъ": "",
})


def norm(name: str) -> str:
    n = name.lower().strip().replace("’", "'")
    for suffix in (".lnk", ".url", ".exe"):
        if n.endswith(suffix):
            n = n[: -len(suffix)]
    return " ".join(n.split())


def spoken_to_app(name: str) -> str:
    n = norm(name)
    return ALIASES.get(n, n)


# ---- Start menu index -------------------------------------------------------

_index: dict[str, str] = {}
_index_time = 0.0


def _shortcut_dirs() -> list[Path]:
    from .. import winenv

    env = winenv.child_env()  # the person's own Start menu, not the private profile's empty one
    dirs = []
    for base in (env.get("APPDATA"), env.get("PROGRAMDATA")):
        if base:
            dirs.append(Path(base) / "Microsoft" / "Windows" / "Start Menu" / "Programs")
    dirs.append(winenv.folder("Desktop"))
    if env.get("PUBLIC"):
        dirs.append(Path(env["PUBLIC"]) / "Desktop")
    return [d for d in dirs if d.exists()]


def _start_apps() -> dict[str, str]:
    """Store/UWP apps from Get-StartApps: name -> 'shell:AppsFolder\\<id>'."""
    if not IS_WIN:
        return {}
    try:
        # Without UTF-8 output, Cyrillic names («Калькулятор», «Блокнот») arrive garbled.
        out = subprocess.run(
            ["powershell", "-NoProfile", "-Command",
             "[Console]::OutputEncoding=[Text.Encoding]::UTF8; Get-StartApps | ConvertTo-Json -Compress"],
            capture_output=True, timeout=8, creationflags=0x08000000,
        ).stdout.decode("utf-8", errors="replace")
        items = json.loads(out or "[]")
        if isinstance(items, dict):
            items = [items]
        return {norm(i["Name"]): "shell:AppsFolder\\" + i["AppID"] for i in items if i.get("Name") and i.get("AppID")}
    except Exception:
        return {}


# nothing is typed or clicked after this step, so nobody has to wait for a slow program to draw its window
LAST_STEP: contextvars.ContextVar[bool] = contextvars.ContextVar("last_step", default=False)
_refreshing: threading.Thread | None = None


def app_index(refresh: bool = False) -> dict[str, str]:
    global _index, _index_time
    if _index and not refresh:
        if time.time() - _index_time >= 600:
            _refresh_aside()  # reading the Start menu takes seconds: this answer uses the list there is
        return _index
    if not refresh and (kept := _kept_index()):
        _index, _index_time = kept, 0.0
        _refresh_aside()
        return _index
    idx: dict[str, str] = dict(_start_apps())
    for d in _shortcut_dirs():
        for p in d.rglob("*"):
            if p.suffix.lower() in (".lnk", ".url") and not access().closed(p):
                n = norm(p.name)
                if "uninstall" in n or "видал" in n:
                    continue
                idx.setdefault(n, str(p))
    _index, _index_time = idx, time.time()
    if IS_WIN and idx:
        try:
            _kept_path().write_text(json.dumps(idx, ensure_ascii=False), "utf-8")
        except OSError:
            pass
    return idx


def _kept_path() -> Path:
    from .. import config

    return config.home() / "apps.json"


def _kept_index() -> dict[str, str]:
    """The list from the last run: after a start of SkyNet the first «відкрий …» does not wait for PowerShell."""
    try:
        got = json.loads(_kept_path().read_text("utf-8")) if IS_WIN else {}
        return {str(k): str(v) for k, v in got.items()} if isinstance(got, dict) else {}
    except (OSError, ValueError):
        return {}


def _refresh_aside() -> None:
    global _refreshing
    if _refreshing and _refreshing.is_alive():
        return
    _refreshing = threading.Thread(target=app_index, args=(True,), daemon=True)
    _refreshing.start()


def find_app(name: str, index: dict[str, str] | None = None) -> tuple[str, str] | None:
    """Best match for a spoken program name: (display name, target)."""
    raw = norm(name)
    want = spoken_to_app(name)
    idx = index if index is not None else app_index()
    if not idx:
        return None
    # the raw name first: Windows in Ukrainian calls Notepad «Блокнот»
    if want == "chrome" and "google chrome" in idx:  # not a desktop shortcut of one of its profiles
        return "google chrome", idx["google chrome"]
    variants = list(dict.fromkeys([raw, want, want.translate(_TRANSLIT), raw.translate(_TRANSLIT)]))
    for v in variants:
        if v in idx:
            return v, idx[v]
    # starts-with / contains, preferring the shortest name ("telegram" over "telegram desktop uninstall")
    for v in variants if len(raw) > 3 or raw == want else [want]:  # «кс» is inside «ексель»
        hits = [k for k in idx if k.startswith(v)] or [k for k in idx if v in k]
        if hits:
            k = min(hits, key=len)
            return k, idx[k]
    for v in variants:
        close = difflib.get_close_matches(v, list(idx), n=1, cutoff=0.75)
        if close:
            return close[0], idx[close[0]]
    return None


_games: dict[str, str] = {}
_games_time = 0.0


def known(name: str) -> bool:
    """Can «відкрий …» start this at once: a program, a part of Windows or an installed game."""
    return bool(find_app(name) or spoken_to_app(name) in BUILTIN or _games and find_app(name, _games))


def read_games() -> None:
    global _games, _games_time
    from . import games

    _games, _games_time = {norm(g): target for g, target, _ in games.installed()}, time.time()


def _launch(target: str) -> None:
    from .. import winenv

    winenv.shell_open(target)


@tool("open_app", "Відкрити програму на ПК за назвою (Telegram, Chrome, Steam, Word…).",
      {"name": {"type": "string", "description": "назва програми"}}, ["name"], level=FREE, timeout=15)
def open_app(name: str) -> str:
    hit = find_app(name)
    if not hit and _refreshing and _refreshing.is_alive():  # maybe installed a minute ago: the fresh list is on its way
        _refreshing.join(6)
        hit = find_app(name)
    if hit and re.match(r"[a-zA-Z]:\\|/", hit[1]) and access().closed(hit[1]):
        hit = None  # the shortcut lies in a folder closed after the list of programs was made
    if hit:
        if LAST_STEP.get() and (title := _already(name, hit[0])):
            return f"відкрито: {hit[0]} (вікно «{title[:50]}» спереду, готове)"
        _launch(hit[1])
        return f"відкрито: {hit[0]}" + _ready(name, hit[0])
    builtin = BUILTIN.get(spoken_to_app(name))
    if builtin:
        _launch(builtin)
        return f"відкрито: {name}" + _ready(name, name)
    if time.time() - _games_time > 600 or not find_app(name, _games):
        read_games()
    game = find_app(name, _games)
    if game:
        _launch(game[1])
        return f"запускаю гру: {game[0]}"
    raise ToolError(f"не знайшов програму «{name}» у меню Пуск")


def _bring_front(windows, w) -> str:
    """Windows may keep another app in front (focus-steal lock): bring the new window forward and say honestly."""
    try:
        windows.focus(w[0])
        if windows.user32.GetForegroundWindow() != w[0]:
            time.sleep(0.4)
            windows.focus(w[0])
    except Exception:  # noqa: BLE001
        pass
    if windows.user32.GetForegroundWindow() == w[0]:
        from .screen import remember_window

        remember_window()
        return f" (вікно «{w[1][:50]}» спереду, готове)"
    return f" (вікно «{w[1][:50]}» є, але НЕ спереду: зроби window action=focus, потім подивись)"


# a second «відкрий» means one more window of these, not the one that is there
MANY = ("chrome", "msedge", "firefox", "opera", "brave", "notepad", "explorer", "winword", "excel", "powerpnt", "code")


def _already(name: str, label: str) -> str:
    """Title of the program's own window when it runs already: bringing it forward takes milliseconds, a new start seconds."""
    if not IS_WIN:
        return ""
    try:
        from . import windows

        keys = {k.replace(" ", "") for n in (name, label) for k in (spoken_to_app(n), spoken_to_app(n).translate(_TRANSLIT))}
        keys = {k for k in keys if len(k) > 3}
        for w in windows.windows():
            proc = w[2].lower().removesuffix(".exe").replace(" ", "")  # the program, not a browser tab called the same
            if proc.startswith(MANY) or not any(proc.startswith(k) for k in keys) or windows.is_sensitive(w[1]):
                continue
            windows.focus(w[0])
            if windows.user32.GetForegroundWindow() == w[0]:
                from .screen import remember_window

                remember_window()
                return w[1]
            return ""
    except Exception:  # noqa: BLE001 - then it is started the usual way
        pass
    return ""


def _ready(name: str, label: str) -> str:
    """Waits (up to 8 s) for the program's window, so the next click or typing does not hit the old window."""
    if sys.platform != "win32":
        return ""
    try:
        from . import windows

        for want in (name, label):
            w = windows.wait_window(want, (2.5 if LAST_STEP.get() else 8) if want == name else (0.3 if LAST_STEP.get() else 1))
            if w:
                if windows.is_sensitive(w[1]):
                    # e.g. Win11 Notepad restores yesterday's tabs and a .env with keys comes up: hide it, never read it
                    windows.user32.ShowWindow(w[0], windows.SW["minimize"])
                    return (f" (програма відновила особисте вікно «{w[1][:30]}» з ключами/паролями: я його згорнув і не "
                            "дивився; для роботи відкрий нове вікно, напр. press_keys ctrl+n після focus, або скажи людині)")
                return _bring_front(windows, w)
    except Exception:  # noqa: BLE001
        return ""
    if LAST_STEP.get():
        return ", вікно ще вантажиться"
    return " (вікна ще не видно: перевір через wait або list_windows)"


def _proc_names(name: str) -> set[str]:
    want = spoken_to_app(name)
    names = {want, want.translate(_TRANSLIT), want.replace(" ", "")}
    return {n for n in names if n}


@tool("close_app", "Закрити програму за назвою.",
      {"name": {"type": "string", "description": "назва програми"}}, ["name"], level=SESSION, timeout=10)
def close_app(name: str) -> str:
    import psutil

    from .sysinfo import PROTECTED_PROCS

    wants = _proc_names(name)
    if not any(len(w) >= 3 for w in wants):
        raise ToolError("назва закоротка, напиши повну назву програми")
    closed, told, held = set(), [], set()
    me = {os.getpid(), os.getppid()}
    for p in psutil.process_iter(["name"]):
        raw = (p.info.get("name") or "").lower()
        pname = norm(raw)
        # «chrome» closes chrome.exe, never csrss.exe because it starts with «c»
        if not any(len(w) >= 3 and (pname == w or pname.startswith(w)) for w in wants):
            continue
        if raw in PROTECTED_PROCS or pname + ".exe" in PROTECTED_PROCS or p.pid in me:
            continue
        try:
            p.terminate()
            told.append(p)
            closed.add(pname)
        except psutil.NoSuchProcess:
            pass
        except Exception:  # noqa: BLE001 - a program run as administrator
            held.add(pname)
    if told:
        _, alive = psutil.wait_procs(told, timeout=2)
        if alive:
            raise ToolError(f"«{name}» ще не закрилась")
    if held:
        raise ToolError(f"«{', '.join(sorted(held))}» не дає себе закрити: мабуть, запущено від імені адміністратора")
    if not closed:
        return f"«{name}» не запущено"
    return "закрито: " + ", ".join(sorted(closed))


# ---- Volume and media --------------------------------------------------------

def _endpoint():
    from comtypes import CLSCTX_ALL  # type: ignore
    from pycaw.pycaw import AudioUtilities, IAudioEndpointVolume  # type: ignore

    dev = AudioUtilities.GetSpeakers()
    if hasattr(dev, "EndpointVolume"):  # pycaw 2025+: a wrapper object with the interface ready
        return dev.EndpointVolume
    iface = dev.Activate(IAudioEndpointVolume._iid_, CLSCTX_ALL, None)
    return iface.QueryInterface(IAudioEndpointVolume)  # not ctypes.cast: it releases the object twice


@tool("set_volume", "Поставити гучність системи у відсотках (0–100).",
      {"percent": {"type": "integer", "description": "0–100"}}, ["percent"], level=FREE, timeout=5, category="media")
def set_volume(percent: int) -> str:
    return _volume(percent, 0)


@tool("volume_by", "Гучність на стільки відсотків вище або нижче (-).", {"by": {"type": "integer"}}, ["by"], level=FREE, timeout=5, category="internal")
def volume_by(by: int) -> str:
    return _volume(None, by)


def _volume(percent: int | None, by: int) -> str:
    """Sets it and looks what Windows really has now."""
    if not IS_WIN:
        raise ToolError("гучність працює лише на Windows")
    import comtypes  # type: ignore

    comtypes.CoInitialize()
    vol = None
    try:
        vol = _endpoint()
        was = round(vol.GetMasterVolumeLevelScalar() * 100)
        p = max(0, min(100, was + int(by) if percent is None else int(percent)))
        if percent is not None or by > 0:
            vol.SetMute(0, None)
        vol.SetMasterVolumeLevelScalar(p / 100, None)
        now, silent = round(vol.GetMasterVolumeLevelScalar() * 100), bool(vol.GetMute())
    finally:
        vol = None  # let go before COM is closed
        comtypes.CoUninitialize()
    if abs(now - p) > 2:
        raise ToolError(f"Windows лишив гучність {now}%")
    return f"гучність {now}%" + (f" (була {was}%)" if was != now else " (так і було)") + (", але звук вимкнено" if silent else "")


VK = {"play_pause": 0xB3, "play": 0xB3, "next": 0xB0, "previous": 0xB1, "stop": 0xB2, "mute": 0xAD,
      "volume_up": 0xAF, "volume_down": 0xAE, "unmute": 0xAD}
PRESSED = {"play_pause": "пауза або далі: натиснув", "play": "продовжив", "next": "наступний трек", "previous": "попередній трек", "stop": "зупинив",
           "mute": "звук вимкнув", "unmute": "звук увімкнув", "volume_up": "зробив голосніше", "volume_down": "зробив тихіше"}


@tool("media_key", "Медіа-клавіша: пауза/продовжити, наступний, попередній трек, вимкнути звук.",
      {"action": {"type": "string", "enum": list(VK)}}, ["action"], level=FREE, timeout=5, category="media")
def media_key(action: str) -> str:
    from skynet_core.desktop_media import OWN, _is_own, now_playing

    now = now_playing() if action in ("play_pause", "play", "next", "previous") else None
    if action == "play" and now and now.get("playing"):  # the key only flips: it would stop the music
        return "вже грає"
    if _is_own(now):  # SkyNet's own player takes no keys, it is told
        OWN.press({"play_pause": "toggle", "play": "toggle", "previous": "prev"}.get(action, action))
        return PRESSED[action]
    if not IS_WIN:
        raise ToolError("медіа-клавіші працюють лише на Windows")
    if action in ("mute", "unmute"):  # the key only flips: «вимкни звук» on a muted PC turned the sound on
        import comtypes  # type: ignore

        comtypes.CoInitialize()
        vol = None
        try:
            vol = _endpoint()
            vol.SetMute(int(action == "mute"), None)
            done = bool(vol.GetMute()) == (action == "mute")
        finally:
            vol = None
            comtypes.CoUninitialize()
        if not done:
            raise ToolError("Windows не послухав: звук лишився, як був")
        return PRESSED[action]
    import ctypes

    vk = VK[action]
    ctypes.windll.user32.keybd_event(vk, 0, 0, 0)  # type: ignore[attr-defined]
    ctypes.windll.user32.keybd_event(vk, 0, 2, 0)  # type: ignore[attr-defined]
    return PRESSED[action]


def warm() -> None:
    """What the first plain command would wait for: the list of programs and games, and the parts of Windows it needs."""
    from .. import protocols

    def sound() -> None:
        import comtypes  # type: ignore

        comtypes.CoInitialize()
        vol = None
        try:
            vol = _endpoint()
            vol.GetMasterVolumeLevelScalar()
        finally:
            vol = None
            comtypes.CoUninitialize()

    def eyes() -> None:
        import mss  # noqa: F401
        from PIL import Image, ImageDraw, ImageFont, JpegImagePlugin  # noqa: F401

    def phrases() -> None:
        for t in ("зроби скріншот", "зроби трохи тихіше", "яскравість на сорок", "згорни мені всі вікна", "постав на паузу"):
            protocols.quick(t)

    for part in (app_index, read_games, eyes, phrases, *([sound] if IS_WIN else [])):
        try:
            part()
        except Exception:  # noqa: BLE001 - then the command itself says what is wrong
            pass


@tool("open_url", "Відкрити сайт людині в браузері Скайнета (не в її особистому браузері). Щоб прочитати сторінку самому, краще fetch_page.",
      {"url": {"type": "string"}}, ["url"], level=FREE, timeout=30, category="web")
async def open_url(url: str) -> str:
    # Never the person's own browser: it holds their logins, keys and open tabs.
    from . import browser

    p = await browser.goto(url)
    try:  # what is really on the screen, so «відкрив» is not said about a wrong or empty page
        title = await p.title()
        text = " ".join((await p.evaluate("document.body ? document.body.innerText.slice(0, 600) : ''")).split())[:300]
    except Exception:  # noqa: BLE001 - still loading
        title, text = "", ""
    if re.search(r"(soundcloud\.com/search|music\.youtube\.com/search|open\.spotify\.com/search)", p.url):
        return (f"відкрито {p.url}\nЦе лише сторінка пошуку: музика НЕ грає. Щоб увімкнути, поклич music action=play "
                "з назвою.")
    if re.search(r"(soundcloud\.com/search|music\.youtube\.com/search|open\.spotify\.com/search)", p.url):
        return (f"відкрито {p.url}\nЦе лише сторінка пошуку: музика НЕ грає. Щоб увімкнути, поклич music action=play "
                "з назвою.")
    return f"відкрито {p.url}\nНа сторінці: «{title}» {text}\nЦе те, що просили? Ні: інший спосіб (find_places, web_search, browser_open)"
