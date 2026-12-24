"""Prepares the owner's Firebase project: sign-in methods, the rules of the base, the phone page. Safe to run again.

Started by `firebase.bat`. What only a person can do is done in the browser: the project itself and its Realtime Database.
Nothing secret is printed or stored; the sign-in to Google stays with firebase-tools on this computer.
"""

from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
import sys
import urllib.error
import urllib.request
import webbrowser
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[2]
TOOLS = "firebase-tools@16.0.1"
HOME = ROOT / "skynet_core" / "accounts" / "home.json"
CONSOLE = "https://console.firebase.google.com"


def stop(text: str) -> None:
    print("\n" + text)
    raise SystemExit(1)


def npx() -> str:
    found = shutil.which("npx") or shutil.which("npx", path=os.path.expandvars(r"%ProgramFiles%\nodejs"))
    if not found:
        stop("Немає Node.js. Постав його з https://nodejs.org (кнопка LTS) і запусти цей файл ще раз.")
    os.environ["PATH"] = str(Path(str(found)).parent) + os.pathsep + os.environ["PATH"]
    return str(found)


def firebase(*args: str, quiet: bool = True) -> Any:
    """With `quiet` returns the parsed answer, None when the command failed; otherwise the person sees it work."""
    cmd = [npx(), "-y", TOOLS, *args]
    if not quiet:
        return subprocess.run(cmd, cwd=ROOT).returncode == 0
    r = subprocess.run([*cmd, "--json"], cwd=ROOT, capture_output=True, text=True, encoding="utf-8", errors="replace")
    try:
        data = json.loads(r.stdout[r.stdout.index("{"):])
    except ValueError:
        return None
    return data.get("result") if data.get("status") == "success" else None


def pick(projects: list[dict[str, Any]]) -> str:
    if not projects:
        webbrowser.open(CONSOLE)
        stop("Проєкту ще немає. У браузері відкрилася консоль Firebase: «Create a project», назва skynet, далі всюди «Continue».\nПотім запусти цей файл ще раз.")
    if len(projects) == 1:
        return str(projects[0]["projectId"])
    for i, p in enumerate(projects, 1):
        print(f"  {i}. {p.get('displayName') or p['projectId']} ({p['projectId']})")
    while True:
        n = input("Який із них для Скайнета? Номер: ").strip()
        if n.isdigit() and 0 < int(n) <= len(projects):
            return str(projects[int(n) - 1]["projectId"])


def status(url: str) -> tuple[int, bytes]:
    try:
        with urllib.request.urlopen(url, timeout=30) as r:
            return r.status, r.read()
    except urllib.error.HTTPError as exc:
        return exc.code, b""
    except OSError as exc:
        stop(f"Не вдалося перевірити {url}: {exc}")
        raise


def main() -> None:
    print("1. Вхід у Google. Якщо відкриється браузер, увійди тим акаунтом, у якому створено проєкт.")
    if not firebase("login", quiet=False):
        stop("Вхід не вдався. Запусти цей файл ще раз.")
    print("\n2. Шукаю проєкт…")
    project = pick(firebase("projects:list") or [])
    if not re.fullmatch(r"[a-z0-9-]{4,40}", project):
        stop("Незвична назва проєкту")
    if not firebase("database:instances:list", "--project", project):
        webbrowser.open(f"{CONSOLE}/project/{project}/database")
        stop("У проєкті ще немає бази. У браузері: «Create Database», місце Belgium (europe-west1), «locked mode», «Enable».\nПотім запусти цей файл ще раз.")
    if not firebase("apps:list", "WEB", "--project", project):
        firebase("apps:create", "WEB", "Skynet", "--project", project)

    if not (firebase("hosting:sites:list", "--project", project) or {}).get("sites"):
        firebase("hosting:sites:create", project, "--project", project)

    print("\n3. Вмикаю вхід, закриваю базу правилами й викладаю сторінку для телефона…")
    cfg = json.loads((ROOT / "firebase.json").read_text(encoding="utf-8"))
    who = firebase("login:list") or []
    email = ((who[0] if who else {}).get("user") or {}).get("email", "")
    if email:  # Google wants an address to show on its sign-in window; it is not written to the repository
        cfg["auth"]["providers"]["googleSignIn"] = {"oAuthBrandDisplayName": "Skynet", "supportEmail": email}
    temp = ROOT / "firebase.setup.json"
    temp.write_text(json.dumps(cfg), encoding="utf-8")
    try:
        for part in ("database", "hosting", "auth"):  # the rules first: the base is never open, not even for a minute
            if firebase("deploy", "--only", part, "--project", project, "--config", str(temp), quiet=False):
                continue
            if part != "auth":
                stop("Firebase не прийняв налаштування. Скопіюй текст вище й надішли мені.")
            webbrowser.open(f"{CONSOLE}/project/{project}/authentication/providers")
            print("Вхід доведеться ввімкнути руками. У браузері «Get started», тоді ввімкни три: Email/Password, Google, Anonymous.")
            input("Коли готово, натисни Enter.")
    finally:
        temp.unlink(missing_ok=True)

    print("\n4. Перевіряю…")
    site = f"https://{project}.web.app"
    code, body = status(site + "/__/firebase/init.json")
    try:
        found = json.loads(body)
        base = found["databaseURL"]
        assert found["apiKey"]
    except (ValueError, KeyError, AssertionError):
        stop(f"Сайт {site} ще не знає про базу (відповідь {code}). Зачекай хвилину й запусти цей файл ще раз.")
        return
    if status(base.rstrip("/") + "/a.json")[0] != 401 or status(base.rstrip("/") + "/invites.json")[0] != 401:
        stop("База відповідає стороннім. Не користуйся нею й напиши мені.")
    HOME.write_text(json.dumps({"url": site, "apiKey": found["apiKey"], "databaseURL": base}, indent=2) + "\n", encoding="utf-8")
    print(f"\nГотово. База закрита, сторінка для телефона працює.\nАдреса твого Скайнета: {site}\nПерезапусти програму й створи акаунт. Цю адресу можна надсилати, вона не секретна.")


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        sys.exit(1)
