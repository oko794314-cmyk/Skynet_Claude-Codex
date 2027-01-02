"""Ready system actions that need no AI: brightness, lock, Windows settings pages, saving a screenshot."""
from __future__ import annotations

import io
import secrets
import subprocess
import sys
from datetime import datetime
from typing import Callable

from .. import winenv
from .base import FREE, SESSION, Context, ToolError, tool, section

section(__name__, "system")

IS_WIN = sys.platform == "win32"

SETTINGS = {
    "bluetooth": "bluetooth", "блютуз": "bluetooth", "wifi": "network-wifi", "вайфай": "network-wifi", "wi-fi": "network-wifi",
    "мережа": "network", "інтернет": "network", "звук": "sound", "дисплей": "display", "екран": "display",
    "яскравість": "display", "оновлення": "windowsupdate", "батарея": "batterysaver", "живлення": "powersleep",
    "фон": "personalization-background", "шпалери": "personalization-background", "теми": "themes",
    "миша": "mousetouchpad", "мишка": "mousetouchpad", "мова": "regionlanguage", "клавіатура": "typing",
    "програми": "appsfeatures", "автозапуск": "startupapps", "нічне світло": "nightlight", "сповіщення": "notifications",
    "принтер": "printers", "принтери": "printers", "пам'ять": "storagesense", "диск": "storagesense",
    "конфіденційність": "privacy", "акаунт": "yourinfo", "час": "dateandtime", "дата": "dateandtime",
    "ігровий режим": "gaming-gamemode", "фокус": "quiethours", "не турбувати": "quiethours",
}


def _direct(p: int | None, by: int) -> int:
    """A laptop's own screen, asked inside this process: milliseconds, while starting PowerShell takes a second."""
    import pythoncom  # type: ignore
    import wmi  # type: ignore  # comes with screen-brightness-control

    pythoncom.CoInitialize()
    link = screens = None
    try:
        link = wmi.WMI(namespace="wmi")
        p = _level(p, by, lambda: link.WmiMonitorBrightness()[0].CurrentBrightness)
        screens = link.WmiMonitorBrightnessMethods()
        if not screens:
            raise LookupError("no built-in screen")
        for s in screens:
            s.WmiSetBrightness(p, 0)
        return p
    finally:
        link = screens = None
        pythoncom.CoUninitialize()


def _shell(p: int | None, by: int) -> int:
    """The same through PowerShell, where the library does not work."""
    want = str(p) if p is not None else ("[Math]::Max(5,[Math]::Min(100,(Get-CimInstance -Namespace root/WMI -ClassName WmiMonitorBrightness "
                                         f"-ErrorAction Stop | Select-Object -First 1).CurrentBrightness+({by})))")
    r = subprocess.run(["powershell", "-NoProfile", "-Command",
                        f"$b=[int]({want}); (Get-CimInstance -Namespace root/WMI -ClassName WmiMonitorBrightnessMethods -ErrorAction Stop | "
                        "Invoke-CimMethod -MethodName WmiSetBrightness -Arguments @{Timeout=1;Brightness=$b}) | Out-Null; $b"],
                       capture_output=True, timeout=8, creationflags=0x08000000)
    if r.returncode:
        raise LookupError("WMI")
    return int(r.stdout.decode("ascii", "ignore").strip().splitlines()[-1])


def _cable(p: int | None, by: int) -> int:
    """External monitors over DDC/CI."""
    import screen_brightness_control as sbc  # type: ignore

    p = _level(p, by, lambda: sbc.get_brightness()[0])
    sbc.set_brightness(p)
    return p


def _level(p: int | None, by: int, now: Callable[[], int]) -> int:
    return max(5, min(100, int(now()) + by)) if p is None else p  # «темніше» again and again must not end in a black screen


_way: Callable[[int | None, int], int] | None = None  # the one that worked on this computer goes first next time


@tool("set_brightness", "Поставити яскравість екрана у відсотках (0–100).",
      {"percent": {"type": "integer"}}, ["percent"], level=FREE, timeout=15)
def set_brightness(percent: int) -> str:
    return _brightness(percent, 0)


@tool("brightness_by", "Яскравість на стільки відсотків вище або нижче (-).", {"by": {"type": "integer"}}, ["by"], level=FREE, timeout=15, category="internal")
def brightness_by(by: int) -> str:
    return _brightness(None, by)


def _brightness(percent: int | None, by: int) -> str:
    global _way
    errors = []
    ways = [_direct, _shell, _cable] if IS_WIN else [_cable]
    for way in sorted(ways, key=lambda w: w is not _way):
        try:
            p = way(None if percent is None else max(0, min(100, int(percent))), int(by))
        except Exception as e:  # noqa: BLE001
            errors.append(str(e)[:80] or type(e).__name__)
            continue
        _way = way
        return f"яскравість {p}%"
    raise ToolError("монітор не дає міняти яскравість з Windows (" + "; ".join(errors) + ")")


@tool("audio_devices", "Пристрої звуку: які є і який вибрано для виводу (без кліків у налаштуваннях).",
      {}, [], level=FREE, timeout=10, category="media")
def audio_devices() -> str:
    if not IS_WIN:
        raise ToolError("працює лише на Windows")
    import comtypes  # type: ignore
    from pycaw.pycaw import AudioUtilities  # type: ignore

    comtypes.CoInitialize()
    try:
        default = AudioUtilities.GetSpeakers()
        default_id = default.GetId() if hasattr(default, "GetId") else getattr(default, "id", "")
        lines = []
        for d in AudioUtilities.GetAllDevices():
            state = str(getattr(d, "state", ""))
            if "Active" not in state:
                continue
            flow = "вихід" if str(getattr(d, "id", "")).startswith("{0.0.0") else "вхід"
            mark = "  ← вибрано" if getattr(d, "id", None) == default_id else ""
            lines.append(f"{flow}: {d.FriendlyName}{mark}")
        return "\n".join(lines) or "немає активних пристроїв"
    finally:
        comtypes.CoUninitialize()


@tool("lock_pc", "Заблокувати комп'ютер (екран входу).", {}, [], level=SESSION, timeout=5)
def lock_pc() -> str:
    if not IS_WIN:
        raise ToolError("працює лише на Windows")
    import ctypes

    ctypes.windll.user32.LockWorkStation()  # type: ignore[attr-defined]
    return "заблоковано"


@tool("open_settings", "Відкрити сторінку налаштувань Windows (не SkyNet): bluetooth, wifi, звук, дисплей, оновлення, фон, миша, мова, програми, автозапуск, нічне світло…",
      {"page": {"type": "string"}}, ["page"], level=FREE, timeout=5)
def open_settings(page: str) -> str:
    key = page.lower().strip()
    target = SETTINGS.get(key) or key.replace(" ", "")
    uri = f"ms-settings:{target}"
    if IS_WIN:
        import os

        winenv.shell_open(uri)
    return f"відкрив налаштування: {page}"


@tool("save_screenshot", "Зберегти скрін екрана в Картинки/Skynet (для людини, не для перегляду моделлю).",
      {}, [], level=FREE, timeout=10, category="screen")
def save_screenshot(ctx: Context | None = None) -> str:
    from PIL import Image

    from .. import pictures
    from .screen import look

    img = look(max_w=10000)[0]  # a picture for the person: what the agent remembers of its own last look stays
    buf = io.BytesIO()
    img.save(buf, "JPEG", quality=90)
    data = buf.getvalue()
    d = winenv.folder("Pictures") / "Skynet"
    d.mkdir(parents=True, exist_ok=True)
    p = d / f"скрін {datetime.now():%Y-%m-%d %H-%M-%S}.jpg"
    if p.exists():  # two within one second
        p = p.with_stem(f"{p.stem} {datetime.now():%f}")
    p.write_bytes(data)
    if ctx is not None:  # the proof: the picture itself in the chat
        k = min(1.0, 1280 / max(img.size))
        small = img.resize((round(img.width * k), round(img.height * k)), Image.Resampling.BILINEAR)  # a third of the time of the best one
        name = f"sk-{secrets.token_hex(8)}.jpg"
        small.save(pictures.folder() / name, "JPEG", quality=80)
        ctx.extra.setdefault("cards", []).append({"kind": "picture", "from": "screen", "key": "", "title": "", "file": name,
                                                  "w": small.width, "h": small.height, "marks": []})
    return f"збережено {p}"
