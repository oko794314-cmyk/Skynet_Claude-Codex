"""Manage the API keys of the Skynet provider (run on the laptop).

  python keys.py new pc-home             make a key; it is shown once and copied to the clipboard
  python keys.py new phone --rpm 10 --daily-tokens 100000
  python keys.py list                    keys, limits and today's usage (never the keys themselves)
  python keys.py revoke pc-home          the key stops working at once (also: revoke старий-токен)
  python keys.py limits pc-home --rpm 60 --daily-requests 0     (0 = no limit)
  python keys.py url                     the provider's public address (base URL for Skynet)

A new key can also go straight into a file (--save D:\\skynet-home\\qwen-token.txt) instead of the screen.
"""
from __future__ import annotations

import argparse
import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import keystore  # noqa: E402

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")


def public_url() -> str:
    for f in (keystore.HOME / "public-url.txt", keystore.AI / "tunnel-url.txt"):
        u = keystore.read_first(f)
        if u:
            return u.rstrip("/") + "/v1"
    return ""


def to_clipboard(text: str) -> bool:
    if sys.platform != "win32":
        return False
    try:
        subprocess.run(["clip"], input=text.encode("utf-16-le"), check=True, creationflags=0x08000000)
        return True
    except (OSError, subprocess.CalledProcessError):
        return False


def fmt_limit(v) -> str:
    return "∞" if not v else f"{v:,}".replace(",", " ")


def cmd_new(a) -> int:
    try:
        key = keystore.new_key(a.name, a.rpm, a.daily_requests, a.daily_tokens, a.note or "")
    except ValueError as e:
        print("Не вийшло:", e)
        return 1
    url = public_url()
    if a.save:
        p = Path(a.save)
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(key, "utf-8")  # just the key, no newline, no BOM
        print(f"Ключ «{a.name}» створено і записано у {p}")
    else:
        copied = to_clipboard(key)
        print(f"Ключ «{a.name}» створено. Він показується лише зараз:\n\n    {key}\n")
        print("Скопійовано в буфер обміну." if copied else "Скопіюй його зараз.")
    if url:
        print(f"Адреса для Скайнета: {url}")
    print("Відкликати: keys.py revoke", a.name)
    return 0


def cmd_list(a) -> int:
    rows = keystore.rows()
    if not rows:
        print("Ключів ще немає. Створи: keys.py new pc-home")
        return 0
    for r in rows:
        lim, t = r["limits"] or {}, r["today"] or {}
        state = "ВІДКЛИКАНО" if r["revoked"] else "активний"
        print(f"- {r['name']}  {r['prefix']}  [{state}]")
        print(f"    сьогодні: {t.get('requests', 0)} запитів, {t.get('tokens', 0)} токенів;"
              f" ліміти: {fmt_limit(lim.get('rpm'))}/хв, {fmt_limit(lim.get('daily_requests'))} запитів"
              f" і {fmt_limit(lim.get('daily_tokens'))} токенів на день")
        if r["last_used"]:
            print(f"    востаннє: {r['last_used']}")
    url = public_url()
    print(f"\nАдреса: {url}" if url else "\nАдреса: провайдер зараз не запущений")
    return 0


def cmd_revoke(a) -> int:
    if keystore.revoke(a.name):
        print(f"Ключ «{a.name}» відкликано, він більше не працює.")
        return 0
    print(f"Ключа «{a.name}» немає або він уже відкликаний.")
    return 1


def cmd_limits(a) -> int:
    try:
        lim = keystore.set_limits(a.name, rpm=a.rpm, daily_requests=a.daily_requests, daily_tokens=a.daily_tokens)
    except ValueError as e:
        print("Не вийшло:", e)
        return 1
    print(f"Ліміти «{a.name}»: {fmt_limit(lim['rpm'])}/хв, {fmt_limit(lim['daily_requests'])} запитів і "
          f"{fmt_limit(lim['daily_tokens'])} токенів на день")
    return 0


def cmd_url(a) -> int:
    url = public_url()
    print(url or "Провайдер зараз не запущений (provider-on.bat)")
    return 0 if url else 1


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(prog="keys.py", description="API-ключі провайдера Скайнета")
    sub = ap.add_subparsers(dest="cmd", required=True)

    def limits(p):
        p.add_argument("--rpm", type=int, help="запитів за хвилину (0 = без ліміту)")
        p.add_argument("--daily-requests", type=int, help="запитів на день")
        p.add_argument("--daily-tokens", type=int, help="токенів на день")

    p = sub.add_parser("new", help="створити ключ")
    p.add_argument("name")
    p.add_argument("--save", help="записати ключ у файл замість показу")
    p.add_argument("--note", help="примітка")
    limits(p)
    p.set_defaults(fn=cmd_new)
    sub.add_parser("list", help="усі ключі").set_defaults(fn=cmd_list)
    p = sub.add_parser("revoke", help="відкликати ключ")
    p.add_argument("name")
    p.set_defaults(fn=cmd_revoke)
    p = sub.add_parser("limits", help="змінити ліміти")
    p.add_argument("name")
    limits(p)
    p.set_defaults(fn=cmd_limits)
    sub.add_parser("url", help="публічна адреса").set_defaults(fn=cmd_url)
    a = ap.parse_args(argv)
    return a.fn(a)


if __name__ == "__main__":
    sys.exit(main())
