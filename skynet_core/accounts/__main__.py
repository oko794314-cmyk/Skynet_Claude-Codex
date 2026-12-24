"""The account server on its own, and the operator's commands.

    python -m skynet_core.accounts                          server on 127.0.0.1:8790 (put HTTPS in front of it)
    python -m skynet_core.accounts plan EMAIL "Pro" 2027-01-31   tariff until this date
    python -m skynet_core.accounts freeze EMAIL | unfreeze EMAIL
    python -m skynet_core.accounts codes EMAIL              new recovery codes for somebody who has lost everything
    python -m skynet_core.accounts backup FOLDER            a copy of the base (the key is kept apart)
    python -m skynet_core.accounts key                      a new key for SKYNET_ACCOUNTS_KEY
"""

from __future__ import annotations

import base64
import os
import secrets
import sys
import threading
import time
from datetime import datetime, timedelta
from pathlib import Path

from .store import AccountError, Accounts
from ..datadir import data_dir as data_home


def base_folder() -> Path:
    folder = os.environ.get("SKYNET_ACCOUNTS_DIR")
    if folder:
        return Path(folder)
    from ..config import Config

    return (Config.load().data_dir or data_home()) / "accounts"


def backups(store: Accounts, folder: Path) -> None:
    while True:
        try:
            store.backup(folder)
        except Exception as exc:  # noqa: BLE001 - a full disk today must not stop the copies of the next days
            print("Резервна копія не вийшла:", exc, file=sys.stderr, flush=True)
        time.sleep(86400)


def main(argv: list[str]) -> int:
    if argv == ["key"]:
        print(base64.b64encode(secrets.token_bytes(32)).decode())
        return 0
    store = Accounts(base_folder())
    try:
        if len(argv) == 4 and argv[0] == "plan":
            store.set_plan(argv[1], argv[2], (datetime.fromisoformat(argv[3]) + timedelta(days=1)).timestamp())
        elif len(argv) == 2 and argv[0] in ("freeze", "unfreeze"):
            store.freeze(argv[1], argv[0] == "freeze")
        elif len(argv) == 2 and argv[0] == "codes":
            print("\n".join(store.operator_codes(argv[1])))
        elif len(argv) == 2 and argv[0] == "backup":
            print(store.backup(Path(argv[1])))
        elif argv:
            print(__doc__)
            return 2
        else:
            import uvicorn

            from .server import create_accounts_app

            if os.environ.get("SKYNET_ACCOUNTS_BACKUP"):
                threading.Thread(target=backups, args=(store, Path(os.environ["SKYNET_ACCOUNTS_BACKUP"])), daemon=True).start()
            url = os.environ.get("SKYNET_ACCOUNTS_URL", "")
            front = "cloudflare" if os.environ.get("SKYNET_ACCOUNTS_CLOUDFLARE") == "1" else "proxy" if os.environ.get("SKYNET_ACCOUNTS_PROXY") == "1" else ""
            uvicorn.run(create_accounts_app(store, lambda: url, lambda: front),
                        host=os.environ.get("SKYNET_ACCOUNTS_HOST") or "127.0.0.1", port=int(os.environ.get("SKYNET_ACCOUNTS_PORT") or 8790), proxy_headers=False)
            return 0
    except (AccountError, ValueError) as exc:
        print("Не вийшло:", exc)
        return 1
    print("Готово")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
