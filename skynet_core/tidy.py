"""Tidy the desktop: move loose files into a few folders, and put them back on request.

Only the top level of the desktop is looked at, nothing is ever deleted or overwritten, shortcuts and folders stay where
they are, and what was moved is written down so that "як було" really works.
"""

from __future__ import annotations

import json
import os
import sys
from pathlib import Path
from typing import Any

GROUPS = {
    "Документи": {"pdf", "doc", "docx", "txt", "rtf", "odt", "xls", "xlsx", "csv", "ppt", "pptx", "md", "djvu", "epub"},
    "Фото": {"jpg", "jpeg", "png", "gif", "webp", "heic", "bmp", "svg", "tif", "tiff", "psd"},
    "Відео": {"mp4", "mov", "mkv", "avi", "webm", "wmv"},
    "Музика": {"mp3", "wav", "flac", "ogg", "m4a"},
    "Встановлення": {"exe", "msi", "msix", "apk", "iso"},
    "Архіви": {"zip", "rar", "7z", "gz", "tar"},
}


def desktop_dir() -> Path:
    """The real desktop folder (it may live in OneDrive)."""
    if sys.platform == "win32":
        import ctypes
        import uuid
        from ctypes import wintypes

        guid = (ctypes.c_byte * 16).from_buffer_copy(uuid.UUID("B4BFCC3A-DB2C-424C-B029-7FE99A87C641").bytes_le)
        out = wintypes.LPWSTR()
        if ctypes.windll.shell32.SHGetKnownFolderPath(ctypes.byref(guid), 0, None, ctypes.byref(out)) == 0:
            path = Path(out.value)
            ctypes.windll.ole32.CoTaskMemFree(out)
            return path
    return Path.home() / "Desktop"


def _group(path: Path) -> str | None:
    ext = path.suffix.lower().lstrip(".")
    return next((name for name, exts in GROUPS.items() if ext in exts), None)


def _loose(root: Path) -> list[Path]:
    if not root.is_dir():
        return []
    out = []
    for p in sorted(root.iterdir(), key=lambda p: p.name.lower()):
        try:
            hidden = p.name.startswith((".", "~$")) or bool(getattr(p.stat(), "st_file_attributes", 0) & 0x6)
            if p.is_file() and not p.is_symlink() and not hidden and _group(p):
                out.append(p)
        except OSError:
            continue
    return out


def plan(root: Path) -> dict[str, list[str]]:
    groups: dict[str, list[str]] = {}
    for p in _loose(root):
        groups.setdefault(_group(p) or "", []).append(p.name)
    return groups


def _free(target: Path) -> Path:
    n = 2
    out = target
    while out.exists():
        out = target.with_name(f"{target.stem} ({n}){target.suffix}")
        n += 1
    return out


def apply(root: Path, record: Path, denied: Any = lambda path: None) -> dict[str, Any]:
    try:  # an earlier tidy that was not undone stays undoable together with this one
        old = json.loads(record.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        old = {}
    moved: list[list[str]] = list(old.get("moved", []))
    created: list[str] = list(old.get("created", []))
    before = len(moved)
    skipped = 0
    for name, files in plan(root).items():
        folder = root / name
        if denied(folder) or (folder.exists() and not folder.is_dir()):
            skipped += len(files)
            continue
        if not folder.exists():
            folder.mkdir()
            created.append(str(folder))
        for file in files:
            source = root / file
            if denied(source):
                skipped += 1
                continue
            target = _free(folder / file)
            try:
                source.rename(target)  # never overwrites: _free picked a new name, and rename refuses an existing one
            except OSError:
                skipped += 1
                continue
            moved.append([str(source), str(target)])
            record.parent.mkdir(parents=True, exist_ok=True)
            record.write_text(json.dumps({"root": str(root), "moved": moved, "created": created}, ensure_ascii=False),
                              encoding="utf-8")  # written after every file: a crash midway can still be undone
    return {"moved": len(moved) - before, "skipped": skipped}


def last(record: Path) -> dict[str, Any] | None:
    try:
        data = json.loads(record.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None
    groups: dict[str, list[str]] = {}
    for source, target in data.get("moved", []):
        groups.setdefault(Path(target).parent.name, []).append(Path(source).name)
    return {"root": data.get("root"), "groups": groups, "moved": len(data.get("moved", []))} if groups else None


def undo(record: Path, denied: Any = lambda path: None) -> dict[str, Any]:
    try:
        data = json.loads(record.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {"restored": 0, "left": 0}
    restored, left = 0, []
    for source, target in reversed(data.get("moved", [])):
        src, dst = Path(source), Path(target)
        if not dst.is_file() or src.exists() or denied(src) or denied(dst):
            left.append([source, target])
            continue
        try:
            os.rename(dst, src)
            restored += 1
        except OSError:
            left.append([source, target])
    for folder in data.get("created", []):
        try:
            Path(folder).rmdir()  # only if empty
        except OSError:
            pass
    if left:
        record.write_text(json.dumps({**data, "moved": left[::-1]}, ensure_ascii=False), encoding="utf-8")
    else:
        record.unlink(missing_ok=True)
    return {"restored": restored, "left": len(left)}
