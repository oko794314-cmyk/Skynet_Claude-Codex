"""The account server on its own, and the operator's commands.

    python -m skynet_core.accounts                          server on 127.0.0.1:8790 (put HTTPS in front of it)
    python -m skynet_core.accounts plan EMAIL "Pro" 2027-01-31   tariff until this date
    python -m skynet_core.accounts freeze EMAIL | unfreeze EMAIL
"""

from __future__ import annotations

import os
import sys
from datetime import datetime, timedelta
from pathlib import Path

from .store import AccountError, Accounts


def main(argv: list[str]) -> int:
    from ..config import Config

    folder = os.environ.get("SKYNET_ACCOUNTS_DIR")
    store = Accounts(Path(folder) if folder else (Config.load().data_dir or Path.home() / ".skynet") / "accounts")
    try:
        if len(argv) == 4 and argv[0] == "plan":
            store.set_plan(argv[1], argv[2], (datetime.fromisoformat(argv[3]) + timedelta(days=1)).timestamp())
        elif len(argv) == 2 and argv[0] in ("freeze", "unfreeze"):
            store.freeze(argv[1], argv[0] == "freeze")
        elif argv:
            print(__doc__)
            return 2
        else:
            import uvicorn

            from .server import create_accounts_app

            url = os.environ.get("SKYNET_ACCOUNTS_URL", "")
            uvicorn.run(create_accounts_app(store, lambda: url, lambda: os.environ.get("SKYNET_ACCOUNTS_CLOUDFLARE") == "1"),
                        host="127.0.0.1", port=int(os.environ.get("SKYNET_ACCOUNTS_PORT") or 8790), proxy_headers=False)
            return 0
    except (AccountError, ValueError) as exc:
        print("Не вийшло:", exc)
        return 1
    print("Готово")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
