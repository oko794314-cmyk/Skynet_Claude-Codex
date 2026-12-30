"""Switches of the computer: Wi-Fi, Bluetooth, the dark theme, VPN, lock and power. Windows only.

The password of a network goes to Windows through a file that lives for a moment and is erased at once; it is written
nowhere else, neither into a log nor into the settings of Skynet."""

from __future__ import annotations

import re
import subprocess
import sys
import tempfile
import time
from pathlib import Path
from typing import Any
from xml.sax.saxutils import escape

from ..quick.win import QuickError

IS_WIN = sys.platform == "win32"
HIDDEN = 0x08000000 if IS_WIN else 0  # CREATE_NO_WINDOW
SETTINGS = {"wifi": "ms-settings:network-wifi", "bluetooth": "ms-settings:bluetooth", "vpn": "ms-settings:network-vpn"}

# Windows gives the radios only through WinRT; its own PowerShell 5 can call it without anything installed
RADIOS = r"""
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$as = ([System.WindowsRuntimeSystemExtensions].GetMethods() | ? { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' })[0]
function Wait-Op($op, $type) { $t = $as.MakeGenericMethod($type).Invoke($null, @($op)); if (-not $t.Wait(8000)) { throw 'timeout' }; $t.Result }
[Windows.Devices.Radios.Radio,Windows.System.Devices,ContentType=WindowsRuntime] | Out-Null
[Windows.Devices.Radios.RadioState,Windows.System.Devices,ContentType=WindowsRuntime] | Out-Null
Wait-Op ([Windows.Devices.Radios.Radio]::RequestAccessAsync()) ([Windows.Devices.Radios.RadioAccessStatus]) | Out-Null
$radios = Wait-Op ([Windows.Devices.Radios.Radio]::GetRadiosAsync()) ([System.Collections.Generic.IReadOnlyList[Windows.Devices.Radios.Radio]])
"""


def _need() -> None:
    if not IS_WIN:
        raise QuickError("Це працює лише на Windows")


def _run(args: list[str], timeout: float = 20) -> subprocess.CompletedProcess[str]:
    try:
        return subprocess.run(args, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=timeout, creationflags=HIDDEN)
    except subprocess.TimeoutExpired:
        raise QuickError("Windows довго не відповідає. Спробуй ще раз") from None


def _ps(script: str) -> str:
    r = _run(["powershell.exe", "-NoProfile", "-NonInteractive", "-Command", "$ErrorActionPreference='Stop'; [Console]::OutputEncoding=[Text.Encoding]::UTF8; " + script])
    if r.returncode:
        raise QuickError("Windows не дала цього зробити")
    return r.stdout


def _netsh(tail: str) -> str:
    """Fixed words only: this line goes through cmd, which is what makes netsh speak UTF-8."""
    return _run(["cmd.exe", "/d", "/c", f"chcp 65001>nul & netsh wlan {tail}"]).stdout


# ---- reading what netsh says: the words are in the language of Windows, the marks are not ----

def read_networks(said: str, on: str = "") -> list[dict[str, Any]]:
    out: dict[str, dict[str, Any]] = {}
    for part in re.split(r"(?m)^(?=SSID \d+\s*:)", said):
        m = re.match(r"SSID \d+\s*: ?(.*)", part)
        name = m.group(1).strip() if m else ""
        if not name:
            continue  # a hidden network
        signal = max((int(x) for x in re.findall(r"(\d{1,3})\s?%", part)), default=0)
        one = {"name": name, "signal": min(100, signal), "lock": bool(re.search(r"CCMP|GCMP|TKIP|WEP|WPA", part)), "on": name == on,
               "wpa3": "WPA3" in part and "WPA2" not in part}
        if name not in out or out[name]["signal"] < signal:
            out[name] = one
    return sorted(out.values(), key=lambda n: (not n["on"], -n["signal"]))


def read_current(said: str) -> str:
    m = re.search(r"(?m)^\s*SSID\s*: (.*)$", said)
    return m.group(1).strip() if m else ""


def profile_xml(name: str, password: str, wpa3: bool = False) -> str:
    n = escape(name)
    safe = (f"<authentication>{'WPA3SAE' if wpa3 else 'WPA2PSK'}</authentication><encryption>AES</encryption><useOneX>false</useOneX></authEncryption>"
            f"<sharedKey><keyType>passPhrase</keyType><protected>false</protected><keyMaterial>{escape(password)}</keyMaterial></sharedKey>") if password else (
            "<authentication>open</authentication><encryption>none</encryption><useOneX>false</useOneX></authEncryption>")
    return (f'<?xml version="1.0"?><WLANProfile xmlns="http://www.microsoft.com/networking/WLAN/profile/v1"><name>{n}</name><SSIDConfig><SSID><name>{n}</name></SSID></SSIDConfig>'
            f"<connectionType>ESS</connectionType><connectionMode>auto</connectionMode><MSM><security><authEncryption>{safe}</security></MSM></WLANProfile>")


def wifi_list() -> list[dict[str, Any]]:
    _need()
    on = read_current(_netsh("show interfaces"))
    said = _netsh("show networks mode=bssid")
    if "SSID" not in said:
        raise QuickError("Windows не показує мережі. Увімкни Wi-Fi, а в Параметрах дозволь «Розташування»: без нього Windows 11 їх ховає")
    return read_networks(said, on)


def _known(name: str) -> bool:
    return _run(["netsh", "wlan", "show", "profile", f"name={name}"]).returncode == 0


def wifi_join(name: str, password: str) -> None:
    """The message «password» tells the island to ask for one."""
    _need()
    net = next((n for n in wifi_list() if n["name"] == name), None)
    if net is None:
        raise QuickError("Цієї мережі вже не видно")
    had = _known(name)
    if password or not had:
        if net["lock"] and not password:
            raise QuickError("password")
        if password and not 8 <= len(password) <= 63:
            raise QuickError("Пароль Wi-Fi має від 8 до 63 знаків")
        with tempfile.TemporaryDirectory(prefix="sk-") as d:
            f = Path(d) / "p.xml"
            f.write_text(profile_xml(name, password, net["wpa3"]), encoding="utf-8")
            try:
                if _run(["netsh", "wlan", "add", "profile", f"filename={f}", "user=current"]).returncode:
                    raise QuickError("Windows не прийняла цю мережу")
            finally:
                f.unlink(missing_ok=True)
    _run(["netsh", "wlan", "connect", f"name={name}"])
    for _ in range(12):
        time.sleep(1)
        if read_current(_netsh("show interfaces")) == name:
            return
    if password and not had:  # a wrong password must not stay among the known networks
        _run(["netsh", "wlan", "delete", "profile", f"name={name}"])
    raise QuickError("Не під'єднався. Перевір пароль" if password else "password" if net["lock"] else "Не під'єднався")


# ---- the switches ----

def _dark() -> bool:
    import winreg

    try:
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, r"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize") as k:
            return winreg.QueryValueEx(k, "AppsUseLightTheme")[0] == 0
    except OSError:
        return False


def _set_dark(on: bool) -> None:
    import ctypes
    import winreg

    with winreg.CreateKey(winreg.HKEY_CURRENT_USER, r"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize") as k:
        for name in ("AppsUseLightTheme", "SystemUsesLightTheme"):
            winreg.SetValueEx(k, name, 0, winreg.REG_DWORD, 0 if on else 1)
    done = ctypes.c_void_p()
    ctypes.windll.user32.SendMessageTimeoutW(ctypes.c_void_p(0xFFFF), 0x1A, None, ctypes.c_wchar_p("ImmersiveColorSet"), 2, 400, ctypes.byref(done))


def read_radios(said: str) -> dict[str, bool]:
    return {k.lower(): v == "On" for k, v in re.findall(r"(?m)^(WiFi|Bluetooth)=(\w+)", said)}


def _radios(kind: str = "", on: bool = False) -> dict[str, bool]:
    act = ""
    if kind:
        what, state = {"wifi": "WiFi", "bluetooth": "Bluetooth"}[kind], "On" if on else "Off"
        act = f"foreach ($r in $radios) {{ if ($r.Kind -eq '{what}') {{ Wait-Op ($r.SetStateAsync('{state}')) ([Windows.Devices.Radios.RadioAccessStatus]) | Out-Null }} }}; Start-Sleep -Milliseconds 300; "
    return read_radios(_ps(RADIOS + act + 'foreach ($r in $radios) { "$($r.Kind)=$($r.State)" }'))


def _vpn() -> list[dict[str, Any]]:
    said = _ps("Get-VpnConnection -ErrorAction SilentlyContinue | % { \"$($_.ConnectionStatus)=$($_.Name)\" }")
    return [{"name": n.strip(), "on": s == "Connected"} for s, n in re.findall(r"(?m)^(\w+)=(.+)$", said)][:8]


def _quiet(fn: Any, other: Any) -> Any:
    try:
        return fn()
    except (QuickError, OSError):
        return other


def state() -> dict[str, Any]:
    _need()
    from concurrent.futures import ThreadPoolExecutor

    with ThreadPoolExecutor(3) as pool:  # each asks Windows for about a second
        radios, vpn, name = pool.submit(_quiet, _radios, {}), pool.submit(_quiet, _vpn, []), pool.submit(_quiet, lambda: read_current(_netsh("show interfaces")), "")
        r, wifi = radios.result(), name.result()
    return {"wifi": {"on": r.get("wifi", bool(wifi)), "name": wifi}, "bluetooth": {"on": r.get("bluetooth", False), "name": ""}, "dark": _dark(), "vpn": vpn.result()}


def switch(what: str, on: bool, name: str = "") -> dict[str, Any]:
    _need()
    if what in ("wifi", "bluetooth"):
        after = _radios(what, on)
        if what not in after:
            raise QuickError("На цьому комп'ютері такого немає")
        if after[what] != on:
            raise QuickError("Windows не дала це перемкнути. Перевір Параметри")
    elif what == "dark":
        _set_dark(on)
    elif what == "vpn":
        if name not in {v["name"] for v in _vpn()}:
            raise QuickError("Такого VPN у Windows немає")
        if _run(["rasdial", name] if on else ["rasdial", name, "/disconnect"], 40).returncode:
            raise QuickError("VPN не під'єднався. Відкрий його в Параметрах")
    else:
        raise QuickError("Такого перемикача немає")
    return state()


def settings(what: str) -> None:
    _need()
    if what not in SETTINGS:
        raise QuickError("Такої сторінки немає")
    import os

    os.startfile(SETTINGS[what])  # type: ignore[attr-defined]  # noqa: S606 - one of three fixed addresses


def power(what: str) -> None:
    """The island has asked «Точно?» before this."""
    if what not in ("lock", "sleep", "restart", "off"):
        raise QuickError("Такої дії немає")
    _need()
    import ctypes

    if what == "lock":
        ctypes.windll.user32.LockWorkStation()
    elif what == "sleep":
        ctypes.windll.powrprof.SetSuspendState(0, 0, 0)
    else:
        _run(["shutdown", "/r" if what == "restart" else "/s", "/t", "3"])
