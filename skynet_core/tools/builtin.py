"""Built-in tools: files and terminal. The same functions are also served over MCP (see mcp_server.py)."""

from __future__ import annotations

import asyncio
import fnmatch
import os
import sys
from pathlib import Path

from ..access import ACCESS
from ..undo import UNDO
from .base import Tool

MAX_READ = 20_000
MAX_OUTPUT = 12_000
SKIP_DIRS = {".git", "node_modules", "__pycache__", ".venv", "venv", "target", "dist"}
IS_WINDOWS = sys.platform == "win32"


def _clip(text: str, limit: int) -> str:
    if len(text) <= limit:
        return text
    half = limit // 2
    return f"{text[:half]}\n... [обрізано {len(text) - limit} символів] ...\n{text[-half:]}"


class BuiltinTools:
    def __init__(self, workspace: Path, command_timeout: int = 120):
        self.workspace = Path(workspace).expanduser().resolve()
        self.command_timeout = command_timeout

    def resolve(self, path: str | None) -> Path:
        p = Path(os.path.expandvars(path or ".")).expanduser()
        return (p if p.is_absolute() else self.workspace / p).resolve()

    # ---------- files ----------

    async def read_file(self, path: str, offset: int = 0, max_chars: int = MAX_READ) -> str:
        p = self.resolve(path)
        if not p.is_file():
            return f"ПОМИЛКА: файлу {p} не існує."
        text = p.read_text(encoding="utf-8", errors="replace")
        chunk = text[offset : offset + max_chars]
        tail = f"\n... [ще {len(text) - offset - max_chars} символів, читай з offset={offset + max_chars}]" if len(text) > offset + max_chars else ""
        return f"{p} ({len(text)} символів)\n{chunk}{tail}"

    async def write_file(self, path: str, content: str, append: bool = False) -> str:
        p = self.resolve(path)
        p.parent.mkdir(parents=True, exist_ok=True)
        old = UNDO.before(p)
        with p.open("a" if append else "w", encoding="utf-8", newline="") as f:
            f.write(content)
        key = UNDO.after(p, old)
        mark = f" ⟲{key}" if key else ""  # read back by the day feed (GET /agent/journal)
        return f"OK: {'дописано в' if append else 'записано'} {p} ({len(content)} символів){mark}"

    async def list_dir(self, path: str = ".", recursive: bool = False, max_entries: int = 300) -> str:
        # walking a big folder must not freeze the window's requests: it runs in a worker thread
        return await asyncio.to_thread(self._list_dir, path, recursive, max_entries)

    def _list_dir(self, path: str, recursive: bool, max_entries: int) -> str:
        root = self.resolve(path)
        if not root.is_dir():
            return f"ПОМИЛКА: теки {root} не існує."
        lines: list[str] = []
        if recursive:
            for dirpath, dirnames, filenames in os.walk(root):
                dirnames[:] = sorted(d for d in dirnames if d not in SKIP_DIRS and not ACCESS.denied(Path(dirpath, d)))
                filenames = [f for f in filenames if not ACCESS.denied(Path(dirpath, f))]
                rel = Path(dirpath).relative_to(root)
                for name in [*(d + "/" for d in dirnames), *sorted(filenames)]:
                    lines.append(str(rel / name) if str(rel) != "." else name)
                    if len(lines) >= max_entries:
                        break
                if len(lines) >= max_entries:
                    lines.append(f"... (показано перші {max_entries})")
                    break
        else:
            seen = [e for e in root.iterdir() if not ACCESS.denied(e)]
            for e in sorted(seen, key=lambda x: (not x.is_dir(), x.name.lower()))[:max_entries]:
                lines.append(e.name + "/" if e.is_dir() else f"{e.name}  ({e.stat().st_size} B)")
        return f"{root}:\n" + ("\n".join(lines) if lines else "(порожньо)")

    async def search_files(self, pattern: str = "*", path: str = ".", contains: str = "", max_results: int = 100) -> str:
        return await asyncio.to_thread(self._search_files, pattern, path, contains, max_results)

    def _search_files(self, pattern: str, path: str, contains: str, max_results: int) -> str:
        root = self.resolve(path)
        if not root.is_dir():
            return f"ПОМИЛКА: теки {root} не існує."
        hits: list[str] = []
        needle = contains.lower()
        for dirpath, dirnames, filenames in os.walk(root):
            dirnames[:] = [d for d in dirnames if d not in SKIP_DIRS and not ACCESS.denied(Path(dirpath, d))]
            for name in filenames:
                if not fnmatch.fnmatch(name.lower(), pattern.lower()):
                    continue
                fp = Path(dirpath) / name
                if ACCESS.denied(fp):
                    continue
                if needle:
                    try:
                        if fp.stat().st_size > 2_000_000:
                            continue
                        for i, line in enumerate(fp.read_text(encoding="utf-8", errors="ignore").splitlines(), 1):
                            if needle in line.lower():
                                hits.append(f"{fp}:{i}: {line.strip()[:200]}")
                                break
                    except OSError:
                        continue
                else:
                    hits.append(str(fp))
                if len(hits) >= max_results:
                    return "\n".join(hits) + f"\n... (перші {max_results})"
        return "\n".join(hits) if hits else "Нічого не знайдено."

    # ---------- terminal ----------

    async def run_command(self, command: str, cwd: str | None = None, timeout: int | None = None) -> str:
        workdir = self.resolve(cwd)
        if not workdir.is_dir():
            return f"ПОМИЛКА: теки {workdir} не існує."
        limit = timeout or self.command_timeout
        if IS_WINDOWS:
            ps = "[Console]::OutputEncoding=[Text.Encoding]::UTF8; $ProgressPreference='SilentlyContinue'; " + command
            argv = ["powershell.exe", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", ps]
        else:
            argv = ["bash", "-c", command]
        proc = await asyncio.create_subprocess_exec(
            *argv, cwd=str(workdir), stdin=asyncio.subprocess.DEVNULL,
            stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.STDOUT,
        )
        try:
            out, _ = await asyncio.wait_for(proc.communicate(), timeout=limit)
        except asyncio.TimeoutError:
            proc.kill()
            await proc.wait()
            return f"ПОМИЛКА: команда не завершилась за {limit} с і була зупинена."
        text = out.decode("utf-8", errors="replace").replace("\r\n", "\n").strip()
        return f"код виходу: {proc.returncode}\n{_clip(text, MAX_OUTPUT) or '(без виводу)'}"

    # ---------- registry ----------

    def tools(self) -> list[Tool]:
        shell = "PowerShell" if IS_WINDOWS else "bash"
        return [
            Tool("read_file", "Прочитати текстовий файл. Відносні шляхи рахуються від робочої теки.",
                 {"type": "object", "properties": {
                     "path": {"type": "string"},
                     "offset": {"type": "integer", "description": "з якого символу читати", "default": 0},
                 }, "required": ["path"]},
                 self.read_file, "read"),
            Tool("write_file", "Створити або перезаписати файл (append=true дописує в кінець). Теки створюються самі.",
                 {"type": "object", "properties": {
                     "path": {"type": "string"}, "content": {"type": "string"},
                     "append": {"type": "boolean", "default": False},
                 }, "required": ["path", "content"]},
                 self.write_file, "write"),
            Tool("list_dir", "Показати вміст теки (recursive=true для всього дерева).",
                 {"type": "object", "properties": {
                     "path": {"type": "string", "default": "."},
                     "recursive": {"type": "boolean", "default": False},
                 }},
                 self.list_dir, "read"),
            Tool("search_files", "Знайти файли за маскою імені (напр. *.py) і, якщо треба, за текстом всередині.",
                 {"type": "object", "properties": {
                     "pattern": {"type": "string", "default": "*"},
                     "path": {"type": "string", "default": "."},
                     "contains": {"type": "string", "description": "текст, який має бути у файлі"},
                 }},
                 self.search_files, "read"),
            Tool("run_command", f"Виконати команду в терміналі ({shell}) і отримати вивід та код виходу.",
                 {"type": "object", "properties": {
                     "command": {"type": "string"},
                     "cwd": {"type": "string", "description": "тека запуску (за замовчуванням робоча)"},
                     "timeout": {"type": "integer", "description": "секунд, за замовчуванням 120"},
                 }, "required": ["command"]},
                 self.run_command, "exec"),
        ]
