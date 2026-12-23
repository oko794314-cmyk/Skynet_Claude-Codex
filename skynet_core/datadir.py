"""Where Skynet keeps everything that stays on this computer: the folder «Skynet» in the person's own folder
(C:\\Users\\name\\Skynet). Not Documents on purpose: that one is often synced to a cloud, and the account key lives here.

Before this it was the hidden folder ~/.skynet. It is renamed once, whole, so nothing is lost: chats, settings, the
signed-in account and its key move together. If the rename is impossible (another Skynet is running and holds a file),
the old folder stays in use and the move is tried again next time.
"""

from __future__ import annotations

import logging
from pathlib import Path

log = logging.getLogger(__name__)
MARKS = ("skynet.db", "settings.json", "account.session", "accounts", "ui-state", "usage.json", "access.json")


def _ours(folder: Path) -> bool:
    return any((folder / name).exists() for name in MARKS)


def _free(folder: Path) -> bool:
    return not folder.exists() or (folder.is_dir() and not any(folder.iterdir()))


def data_dir(home: Path | None = None, move: bool = False) -> Path:
    home = home or Path.home()
    old, new = home / ".skynet", home / "Skynet"
    if new.is_dir() and _ours(new):
        return new
    if not _free(new):  # somebody's own «Skynet» folder (a copy of the code, say): do not mix secrets into it
        new = home / "SkynetData"
        if new.is_dir() and _ours(new):
            return new
    if old.is_dir() and _ours(old):
        if not move:
            return old
        try:
            if new.is_dir():
                new.rmdir()  # only an empty one gets here
            old.rename(new)
        except OSError as e:
            log.warning("could not move %s to %s: %s", old, new, e)
            return old
    return new
