"""Where the disk space went and a safe clean-up of temporary files (for the «ПК-лікар» subagent)."""

from __future__ import annotations

import asyncio
import os
import shutil
import tempfile
import time
from pathlib import Path
from typing import Any

from .tools.base import Tool

from .access import ACCESS

SCAN_SECONDS = 25.0  # a whole drive can take minutes: report what was counted by then


def _human(n: float) -> str:
    for unit in ("Б", "КБ", "МБ", "ГБ"):
        if n < 1024 or unit == "ГБ":
            return f"{n:.1f} {unit}" if unit != "Б" else f"{int(n)} Б"
        n /= 1024
    return f"{n:.1f} ГБ"


def folder_size(path: Path, deadline: float) -> tuple[int, bool]:
    """Bytes under path, and whether the count finished before the deadline."""
    total, stack = 0, [str(path)]
    while stack:
        if time.monotonic() > deadline:
            return total, False
        try:
            with os.scandir(stack.pop()) as it:
                for e in it:
                    try:
                        if e.is_symlink():
                            continue
                        if e.is_dir(follow_symlinks=False):
                            stack.append(e.path)
                        else:
                            total += e.stat(follow_symlinks=False).st_size
                    except OSError:
                        continue
        except OSError:
            continue
    return total, True


def biggest(path: Path, top: int, seconds: float = SCAN_SECONDS) -> str:
    if not path.is_dir():
        return f"ПОМИЛКА: теки {path} немає."
    deadline = time.monotonic() + seconds
    sizes: list[tuple[int, str, bool]] = []
    files_total = 0
    try:
        entries = list(os.scandir(path))
    except OSError as e:
        return f"ПОМИЛКА: {e}"
    for e in entries:
        if ACCESS.denied(e.path):
            continue
        try:
            if e.is_dir(follow_symlinks=False) and not e.is_symlink():
                size, done = folder_size(Path(e.path), deadline)
                sizes.append((size, e.name + "\\", done))
            elif e.is_file(follow_symlinks=False):
                size = e.stat().st_size
                files_total += size
                sizes.append((size, e.name, True))
        except OSError:
            continue
    sizes.sort(reverse=True)
    lines = [f"{_human(s)}{'' if done else '+ (не дорахував)'}  {name}" for s, name, done in sizes[:top]]
    try:
        du = shutil.disk_usage(path)
        head = f"{path}: вільно {_human(du.free)} з {_human(du.total)}."
    except OSError:
        head = str(path)
    return head + "\nНайбільше місця займають:\n" + "\n".join(lines)


def clean_temp(older_than_hours: float = 24) -> str:
    """Deletes files in the temp folders that nobody touched for a day; files in use are skipped."""
    roots = {Path(tempfile.gettempdir())}
    if os.name == "nt":
        roots.add(Path(os.environ.get("SystemRoot", r"C:\Windows")) / "Temp")
    cutoff = time.time() - older_than_hours * 3600
    freed = removed = skipped = 0
    for root in roots:
        for dirpath, _dirs, files in os.walk(root, topdown=False):
            for name in files:
                p = Path(dirpath, name)
                try:
                    st = p.stat()
                    if st.st_mtime > cutoff:
                        continue
                    p.unlink()
                    freed += st.st_size
                    removed += 1
                except OSError:
                    skipped += 1
            if Path(dirpath) != root:
                try:
                    os.rmdir(dirpath)  # only if it became empty
                except OSError:
                    pass
    return (f"OK: видалено {removed} тимчасових файлів, звільнено {_human(freed)}. "
            f"Пропущено {skipped} (зайняті програмами або без доступу).")


def pc_doctor_tools() -> list[Tool]:
    def obj(props: dict[str, Any], req: list[str]) -> dict[str, Any]:
        return {"type": "object", "properties": props, "required": req}

    async def biggest_folders(path: str = "C:\\", top: int = 12) -> str:
        return await asyncio.to_thread(biggest, Path(path), max(3, min(int(top), 40)))

    async def clean_temp_files(older_than_hours: float = 24) -> str:
        return await asyncio.to_thread(clean_temp, max(1.0, float(older_than_hours)))

    return [
        Tool("biggest_folders", "Що займає місце: найбільші теки й файли всередині path (типово C:\\) і вільне місце "
             "на диску. Лише читає.", obj({"path": {"type": "string"}, "top": {"type": "integer"}}, []),
             biggest_folders, "read", "system"),
        Tool("clean_temp_files", "Видалити тимчасові файли Windows і програм (теки Temp), яких не чіпали довше "
             "older_than_hours (типово 24). Зайняті файли пропускає. Питає дозволу.",
             obj({"older_than_hours": {"type": "number"}}, []), clean_temp_files, "exec", "system"),
    ]
