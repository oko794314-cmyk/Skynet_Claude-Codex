"""Folders the agent may and may not touch (Settings → Дозволи → Теки).

One policy for the whole process. ToolBox checks every tool call against it, so the agent, its subagents and the
scenarios all go through the same gate; folder walkers skip forbidden subfolders with `denied()`.

A shell command or generated code can build any path at run time, so no check of its text can hold. While there are
restrictions those tools are off, unless the person switches the terminal back on knowing that it can get around them.
Screen and mouse control is not covered: the agent sees whatever is on the screen.
"""

from __future__ import annotations

import json
import os
import re
from pathlib import Path
from typing import Any
from urllib.parse import urlparse
from urllib.request import url2pathname

# tools that run arbitrary code: the path check cannot see what they will touch
CODE_TOOLS = {"run_command", "queue_claude_task"}
CODE_PREFIXES = ("custom_", "workshop_")
# argument names that hold a path even when it is relative
PATH_KEYS = {"path", "paths", "folder", "folders", "cwd", "src", "dst", "source", "destination", "file", "files",
             "file_path", "filepath", "output", "out", "dir", "directory", "save_to", "save_as", "attachment",
             "attachments", "images"}
TEXT_KEYS = {"content", "text", "body", "message", "code", "test", "query", "prompt", "task", "title"}
_ABSOLUTE = re.compile(r"^\s*([a-zA-Z]:[\\/]|\\\\|//|~|%\w+%|file:)")


def _norm(path: str | Path) -> str:
    return os.path.normcase(str(path)).rstrip("\\/")


def _within(child: str, parent: str) -> bool:
    return child == parent or child.startswith(parent + os.sep)


class Access:
    def __init__(self) -> None:
        self.file: Path | None = None
        self.workspace: Path = Path.home() / "SkynetWorkspace"
        self.mode = "all"  # all: everywhere but `blocked`; only: just `allowed` (and the workspace)
        self.allowed: list[str] = []
        self.blocked: list[str] = []
        self.terminal = False  # keep shell and generated code working although they can get around the list
        self.notes: Path | None = None  # Skynet's own notes: open like the workspace unless blocked
        self.secrets: list[str] = []  # keys and sign-ins: closed to the agent whatever the lists say

    def configure(self, data_dir: Path | None, workspace: Path, notes: Path | None = None) -> "Access":
        self.__init__()
        self.notes = Path(notes).expanduser().resolve() if notes else None
        self.workspace = Path(workspace).expanduser().resolve()
        self.file = Path(data_dir) / "access.json" if data_dir else None
        if data_dir:
            self.secrets = [_norm((Path(data_dir) / n).resolve()) for n in ("account.session", "accounts", "browser-profile", "plugins-auth")]
        if self.file and self.file.is_file():
            try:
                self._apply(json.loads(self.file.read_text(encoding="utf-8")))
            except (OSError, ValueError, TypeError):
                self.mode = "only"  # a damaged list must not silently open everything
        return self

    def _apply(self, data: dict[str, Any]) -> None:
        self.mode = "only" if data.get("mode") == "only" else "all"
        for key in ("allowed", "blocked"):
            setattr(self, key, [str(Path(p).expanduser().resolve()) for p in data.get(key, []) if str(p).strip()][:100])
        self.terminal = bool(data.get("terminal"))

    def state(self) -> dict[str, Any]:
        return {"mode": self.mode, "allowed": list(self.allowed), "blocked": list(self.blocked),
                "terminal": self.terminal, "active": self.active, "workspace": str(self.workspace)}

    def save(self, data: dict[str, Any]) -> None:
        self._apply(data)
        if self.file:
            self.file.parent.mkdir(parents=True, exist_ok=True)
            tmp = self.file.with_suffix(".tmp")
            tmp.write_text(json.dumps({k: v for k, v in self.state().items() if k in
                                       ("mode", "allowed", "blocked", "terminal")}, ensure_ascii=False, indent=1),
                           encoding="utf-8")
            tmp.replace(self.file)

    @property
    def active(self) -> bool:
        return self.mode == "only" or bool(self.blocked)

    def denied(self, path: str | Path) -> str | None:
        """Why this path is off limits, or None."""
        if why := self.secret(path):
            return why
        if not self.active:
            return None
        raw = os.path.expandvars(str(path)).strip()
        if raw.lower().startswith("file:"):
            raw = url2pathname(urlparse(raw).path)
        if raw.startswith(("\\\\", "//")):  # \\localhost\c$ and friends would walk around the list
            return f"мережевий шлях «{raw}» не перевіряється, поки діють обмеження тек"
        p = Path(raw).expanduser()
        try:
            full = _norm((p if p.is_absolute() else self.workspace / p).resolve())
        except (OSError, ValueError):
            return f"шлях «{raw}» не вдалося перевірити"
        if self.file and full == _norm(self.file.resolve()):
            return "список доступу змінює лише людина в налаштуваннях"
        if any(_within(full, _norm(b)) for b in self.blocked):
            return f"«{raw}» у забороненій теці"
        own = [str(p) for p in (self.workspace, self.notes) if p]
        if self.mode == "only" and not any(_within(full, _norm(a)) for a in [*self.allowed, *own]):
            return f"«{raw}» не входить у дозволені теки"
        return None

    def secret(self, path: str | Path) -> str | None:
        if not self.secrets:
            return None
        try:
            p = Path(os.path.expandvars(str(path)).strip()).expanduser()
            full = _norm((p if p.is_absolute() else self.workspace / p).resolve())
        except (OSError, ValueError):
            return None
        if any(_within(full, s) for s in self.secrets):
            return "це ключі й вхід акаунта, агент їх не відкриває"
        return None

    def check_call(self, name: str, args: dict[str, Any]) -> str | None:
        """Why this tool call must not run, or None."""
        for key, value in args.items():
            for item in value if isinstance(value, list) else [value]:
                if key in PATH_KEYS and isinstance(item, str) and item.strip() and (why := self.secret(item)):
                    return why
        if name in CODE_TOOLS or name.startswith(CODE_PREFIXES):
            text = _norm(str(args.get("command", "")).replace("/", os.sep))
            if any(n in text for n in ("account.session", "accounts.key", "browser-profile")):
                return "команда лізе в ключі й вхід акаунта"
        if not self.active:
            return None
        if name in CODE_TOOLS or name.startswith(CODE_PREFIXES):
            if not self.terminal:
                return ("термінал і власні інструменти вимкнені, поки є заборонені теки: вони могли б їх обійти. "
                        "Увімкнути може людина в Налаштуваннях → Дозволи")
            text = _norm(str(args.get("command", "")).replace("/", os.sep))
            hit = next((b for b in self.blocked if _norm(b) in text), None)
            if hit:
                return f"команда звертається до забороненої теки «{hit}»"
        if self.notes and (name.startswith("note_") or name == "notes_list") and (why := self.denied(self.notes)):
            return why
        for key, value in args.items():
            if key in TEXT_KEYS or key == "command":
                continue
            for item in value if isinstance(value, list) else [value]:
                if isinstance(item, str) and item.strip() and (key in PATH_KEYS or _ABSOLUTE.match(item)):
                    if why := self.denied(item):
                        return why
        return None


ACCESS = Access()
