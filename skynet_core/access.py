"""Folders the agent may and may not touch (Settings → Дозволи → Теки).

One policy for the whole process. ToolBox and the chat's core (skynet/tools/base.py: gate) check every tool call against
it, so the agent, its subagents and the scenarios all go through the same gate; folder walkers skip forbidden subfolders
with `denied()`.

A shell command or generated code can build any path at run time, so no check of its text can hold. While there are
restrictions those tools are off, unless the person switches the terminal back on. Then `command()` refuses every usual
way to name a closed folder (~, %USERPROFILE%, a relative name, a wildcard, a recursive walk from above), but a script
can still get around it. On the screen only a File Explorer window that shows a closed folder is recognised, by its title.
"""

from __future__ import annotations

import fnmatch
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


# the person's main folders under every name they go by, in paths, window titles and speech
KNOWN = {"Desktop": ("desktop", "робочий стіл", "рабочий стол"),
         "Documents": ("documents", "документи", "документы", "my documents", "mydocuments", "personal"),
         "Downloads": ("downloads", "завантаження", "загрузки", "374de290-123f-4565-9164-39c4925e467b"),
         "Pictures": ("pictures", "зображення", "изображения", "my pictures", "mypictures"),
         "Music": ("music", "музика", "музыка", "my music", "mymusic"),
         "Videos": ("videos", "відео", "видео", "my video", "myvideos")}
_HOME = re.compile(r"\$\{?env:userprofile\}?|\$env:homedrive\$env:homepath|%userprofile%|%homedrive%%homepath%|\$\{?home\}?|(?<![\w~])~(?=[\\/\s]|$)", re.I)
_HIDDEN = re.compile(r"(?<!\w)-e(nc?|ncodedcommand|c)?\s+[a-z0-9+/=]{16,}|frombase64|invoke-expression|\biex\b|\[char\]", re.I)
_WALKS = re.compile(r"-r(ec\w*)?\b|-depth\b|/s\b|/e\b|/mir\b|/r\b|\*\*|\b(tree|find|rg|robocopy|compress-archive|tar|walk|rglob|cp|mv|copy|move|"
                    r"copy-item|move-item|rm|rd|rmdir|remove-item)\b", re.I)
_PATH = re.compile(r"(?<!\w)[a-z]:[\\/][^\s;|&<>,()]*|(?<!\w)[a-z]:(?=\s|$)|(?<![\w.:\\/])/[^\s;|&<>,()]+|\\\\[^\s;|&<>,()]+", re.I)


def _names(path: str) -> tuple[str, ...]:
    leaf = re.split(r"[\\/]", path.rstrip("\\/"))[-1].lower()
    return next((n for n in KNOWN.values() if leaf in n), (leaf,) if leaf and not leaf.endswith(":") else ())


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
        self.shut: list[str] = []  # `blocked` plus where Windows really keeps those folders (OneDrive)
        self.own: list[Path] = []  # folders the chat's core made for itself: open in «only» unless blocked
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
        self.shut = list(dict.fromkeys(_norm(x) for b in self.blocked for x in (b, *self._real(b))))

    @staticmethod
    def _real(path: str) -> list[str]:
        """«Documents» in the profile and the one moved to OneDrive are the same folder for the person."""
        name = next((n for n in KNOWN if _norm(Path.home() / n) == _norm(path)), "")
        if not name or os.name != "nt":
            return []
        from skynet import winenv

        try:
            real = winenv._shell_folder(name)
            return [str(real.resolve())] if real else []
        except OSError:
            return []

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
        if any(_within(full, b) for b in self.shut):
            return f"«{raw}» у забороненій теці"
        own = [str(p) for p in (self.workspace, self.notes, *self.own) if p]
        if self.mode == "only" and not any(_within(full, _norm(a)) for a in [*self.allowed, *own]):
            return f"«{raw}» не входить у дозволені теки"
        return None

    def closed(self, path: str | Path) -> bool:
        """Inside a folder the person closed by name (the «only» list does not count: programs live outside it)."""
        try:
            full = _norm(Path(path).resolve())
        except (OSError, ValueError):
            return True
        return any(_within(full, b) for b in self.shut)

    def covers(self, path: str | Path) -> str | None:
        """Why this whole folder must not be copied, packed, moved or deleted: a closed one lies inside it."""
        try:
            full = _norm(Path(path).resolve())
        except (OSError, ValueError):
            return f"шлях «{path}» не вдалося перевірити"
        hit = next((b for b in self.shut if _within(b, full)), None)
        return f"усередині «{path}» є заборонена тека «{hit}»" if hit else None

    def window(self, title: str) -> bool:
        """Is this a File Explorer window with a closed folder open? Windows gives only the title to go by."""
        t = " ".join((title or "").split()).lower()
        if not t or not self.shut:
            return False
        t = re.sub(r"\s[-–—]\s(file explorer|провідник( файлів)?|проводник)$", "", t)
        t = re.sub(r"\s(and|та|і|и|та ще|и еще|і ще) \d+ (more )?(tab|вклад)\w*$|\s(and|та) \d+ .{0,12}(tab|вклад)\w*$", "", t)
        return any(t in _names(b) or _within(_norm(t.replace("/", os.sep)), b) for b in self.shut)

    def typed(self, text: str) -> str | None:
        """Text about to be typed somewhere: a path or shell: address of a closed folder is a way in."""
        if not self.active:
            return None
        low = _HOME.sub(lambda _: str(Path.home()), text)
        for raw in _PATH.findall(low):
            if any(_within(_norm(raw.replace("/", os.sep)), b) for b in self.shut):
                return f"«{raw}» у забороненій теці"
        for b in self.shut:
            if any(f"shell:{n}" in low.lower() for n in _names(b)):
                return f"це адреса забороненої теки «{b}»"
        return None

    def command(self, command: str, cwd: str | Path | None = None) -> str | None:
        """Why this terminal command must not run. Refuses too much rather than too little."""
        if _HIDDEN.search(command):
            return "команда складає або ховає свій текст, перевірити її не можна, поки є заборонені теки"
        text = re.sub(r"[\"'`^]", "", command)
        text = _HOME.sub(lambda _: str(Path.home()), text)
        text = os.path.expandvars(text)
        low = text.replace("/", "\\").lower()
        for b in self.shut:
            stop = f"команда звертається до забороненої теки «{b}»"
            if b.replace("/", "\\").lower() in low:
                return stop
            for n in _names(b):
                if re.search(rf"(?<!\w){re.escape(n)}(?!\w)", low) or re.search(rf"(?<!\w){re.escape(n[:6])}~\d", low):
                    return stop
                # «Down*», «D?wnloads», «Downl[o]ads»
                if any(re.search(r"[*?\[]", w) and re.search(r"\w", w) and fnmatch.fnmatchcase(n, w) for w in re.split(r"[\\\s;|&<>,(){}=]+", low)):
                    return stop
        places = [Path(cwd) if cwd else self.workspace]
        if re.search(re.escape(str(Path.home())) + r"[\\/]?(\*|\s|[;|&]|$)", text, re.I):
            places.append(Path.home())  # a user name with a space breaks the paths below
        for raw in _PATH.findall(text):
            if re.fullmatch(r"/\w{1,12}(:\S*)?", raw):  # a switch: /s, /format:list
                if os.name == "nt" or not Path(raw).is_dir():
                    continue
            if why := self.denied(raw.split("*")[0] or raw):
                return why
            places.append(Path(raw.split("*")[0]))
        up = re.search(r"(?<![\w.])\.\.(?![\w.])", text)
        if _WALKS.search(text) or re.search(r"\*", " ".join(_PATH.findall(text))) or re.search(r"\\\*|\*\\", low):
            if up:
                return "команда обходить теки вище, серед яких є заборонена"
            for p in places:
                if why := self.covers(p):
                    return why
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
            if why := self.command(str(args.get("command", "")), args.get("cwd") or args.get("folder") or None):
                return why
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
