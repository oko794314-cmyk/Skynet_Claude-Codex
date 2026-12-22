"""Undo for the agent's file writes (day feed → «Повернути, як було»).

Before a file is written its old content is kept. Undo restores it only while the file is still exactly what the agent
left: anything changed since is the person's work and is never overwritten. A file the agent created is moved into the
undo folder, not deleted.
"""

from __future__ import annotations

import hashlib
import json
import uuid
from pathlib import Path

MAX_SIZE = 2_000_000
KEEP = 100


def _sha(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


class Undo:
    def __init__(self) -> None:
        self.dir: Path | None = None

    def configure(self, data_dir: Path | None) -> "Undo":
        self.dir = Path(data_dir) / "undo" if data_dir else None
        return self

    def before(self, path: Path) -> bytes | None | bool:
        """Old content, None for a new file, False when this write cannot be undone."""
        if self.dir is None:
            return False
        try:
            if not path.exists():
                return None
            return path.read_bytes() if path.is_file() and path.stat().st_size <= MAX_SIZE else False
        except OSError:
            return False

    def after(self, path: Path, old: bytes | None | bool) -> str:
        """Records the finished write and returns its id, or "" when there is nothing to undo."""
        if old is False or self.dir is None:
            return ""
        try:
            new = path.read_bytes()
            self.dir.mkdir(parents=True, exist_ok=True)
            key = uuid.uuid4().hex[:12]
            if old is not None:
                (self.dir / f"{key}.old").write_bytes(old)
            (self.dir / f"{key}.json").write_text(
                json.dumps({"path": str(path), "new": old is None, "sha": _sha(new)}, ensure_ascii=False), encoding="utf-8")
            for stale in sorted(self.dir.glob("*.json"), key=lambda f: f.stat().st_mtime)[:-KEEP]:
                stale.with_suffix(".old").unlink(missing_ok=True)
                stale.unlink()
            return key
        except OSError:
            return ""

    def available(self, key: str) -> bool:
        return bool(self.dir and key.isalnum() and (self.dir / f"{key}.json").is_file())

    def restore(self, key: str) -> str:
        """Puts the file back; raises ValueError with a message for the person."""
        if not self.available(key):
            raise ValueError("Це вже не можна повернути")
        record = self.dir / f"{key}.json"
        data = json.loads(record.read_text(encoding="utf-8"))
        path = Path(data["path"])
        if not path.is_file() or _sha(path.read_bytes()) != data["sha"]:
            raise ValueError("Файл змінювали після агента, тому лишаю як є")
        if data["new"]:
            path.replace(self.dir / f"{key}.removed")
        else:
            path.write_bytes((self.dir / f"{key}.old").read_bytes())
        record.unlink()
        return str(path)


UNDO = Undo()
