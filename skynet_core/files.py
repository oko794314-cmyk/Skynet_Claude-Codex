"""Local file search inside folders the person allowed, and opening documents with the system association.

No background indexing: every search walks the given folder. It never leaves the allowed roots (links and
junctions that point outside are skipped). Only a short snippet around a match goes back to the model, never
whole files. Scripts, installers and unknown file types are never "opened as a document".
"""

from __future__ import annotations

import asyncio
import os
import re
import sys
import time
import zipfile
from pathlib import Path
from typing import Any, Callable

from .access import ACCESS
from .tools.base import Tool

TEXT_EXT = {".txt", ".md", ".csv", ".log", ".json", ".xml", ".html", ".htm", ".yaml", ".yml", ".ini", ".srt", ".vtt", ".tex"}
ZIP_EXT = {".docx", ".xlsx", ".pptx", ".odt", ".ods", ".odp"}
# What may be opened through the system association. Everything else (exe, bat, ps1, js, lnk, msi, ...) is refused.
OPEN_EXT = TEXT_EXT | ZIP_EXT | {".pdf", ".doc", ".xls", ".ppt", ".rtf", ".png", ".jpg", ".jpeg", ".gif", ".bmp", ".webp",
                                 ".mp3", ".wav", ".flac", ".mp4", ".mkv", ".avi", ".mov", ".webm", ".epub"}
MAX_FILE = 5_000_000
MAX_SCANNED = 6000
MAX_SECONDS = 15
SNIPPET = 90


def _inside(path: Path, root: Path) -> bool:
    try:
        path.relative_to(root)
        return True
    except ValueError:
        return False


def read_text_for_search(path: Path) -> str | None:
    """Plain text of a supported document, or None if the type is not supported."""
    ext = path.suffix.lower()
    try:
        if path.stat().st_size > MAX_FILE:
            return None
        if ext in TEXT_EXT:
            return path.read_text(encoding="utf-8", errors="ignore")
        if ext in ZIP_EXT:
            with zipfile.ZipFile(path) as z:
                names = [n for n in z.namelist()
                         if n == "word/document.xml" or n == "xl/sharedStrings.xml" or n == "content.xml"
                         or re.fullmatch(r"ppt/slides/slide\d+\.xml", n)]
                raw = " ".join(z.read(n).decode("utf-8", errors="ignore") for n in names[:60])
            return re.sub(r"<[^>]+>", " ", raw)
    except (OSError, zipfile.BadZipFile, KeyError):
        return None
    return None


def snippet(text: str, words: list[str]) -> str:
    low = text.lower()
    pos = min((p for w in words if (p := low.find(w)) >= 0), default=0)
    start = max(0, pos - SNIPPET)
    return re.sub(r"\s+", " ", text[start : pos + SNIPPET]).strip()


class Files:
    def __init__(self, roots: list[Path], opener: Callable[[str], None] | None = None):
        self.roots = [r.expanduser().resolve() for r in roots if r]
        self.opener = opener or self._open_with_system

    @staticmethod
    def _open_with_system(path: str) -> None:
        if sys.platform == "win32":
            os.startfile(path)  # type: ignore[attr-defined]
        else:
            import subprocess

            subprocess.Popen(["xdg-open", path], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)

    def _root_of(self, path: Path) -> Path | None:
        return next((r for r in self.roots if _inside(path, r)), None)

    def _allowed_text(self) -> str:
        return "; ".join(str(r) for r in self.roots) or "(жодної; додай теки в SKYNET_SEARCH_ROOTS)"

    # ---------- search ----------

    def _search_sync(self, folder: str, query: str, extensions: str, content: bool, limit: int) -> str:
        base = Path(os.path.expandvars(folder or str(self.roots[0] if self.roots else "."))).expanduser()
        base = base.resolve()
        root = self._root_of(base)
        if root is None:
            return f"ВІДМОВА: тека {base} не входить до дозволених. Дозволені: {self._allowed_text()}"
        if not base.is_dir():
            return f"ПОМИЛКА: теки {base} не існує."
        words = [w for w in re.split(r"\s+", query.lower().strip()) if w]
        exts = {("." + e.strip().lstrip(".").lower()) for e in re.split(r"[,; ]+", extensions) if e.strip()}
        by_name: list[str] = []
        by_content: list[str] = []
        scanned = unsupported = 0
        started = time.monotonic()
        timed_out = False
        for dirpath, dirnames, filenames in os.walk(base, followlinks=False):
            dirnames[:] = sorted(d for d in dirnames if not d.startswith(".") and d not in {"node_modules", "__pycache__"}
                                 and _inside(Path(dirpath, d).resolve(), root)  # junctions out of the root are skipped
                                 and not ACCESS.denied(Path(dirpath, d)))
            for name in sorted(filenames):
                p = Path(dirpath, name)
                ext = p.suffix.lower()
                if exts and ext not in exts:
                    continue
                try:
                    rp = p.resolve()
                except OSError:
                    continue
                if not _inside(rp, root) or ACCESS.denied(rp):  # a link out of the folder, or a forbidden one
                    continue
                scanned += 1
                if scanned > MAX_SCANNED or time.monotonic() - started > MAX_SECONDS:
                    timed_out = True
                    break
                if not words or all(w in name.lower() for w in words):
                    by_name.append(f"{p}  (назва)")
                    continue
                if content and words:
                    text = read_text_for_search(p)
                    if text is None:
                        if ext in {".pdf", ".doc", ".xls", ".ppt", ".rtf"}:
                            unsupported += 1
                        continue
                    low = text.lower()
                    if all(w in low for w in words):
                        by_content.append(f"{p}\n    …{snippet(text, words)}…")
            if timed_out:
                break
        lines = (by_name + by_content)[:limit]
        if not lines:
            msg = f"У {base} нічого не знайдено за «{query}»."
        else:
            msg = f"Знайдено у {base} (спершу за назвою, потім за вмістом):\n" + "\n".join(lines)
        if timed_out:
            msg += f"\n(Перегляд зупинено: перевірено {scanned - 1} файлів, ліміт {MAX_SCANNED} файлів чи {MAX_SECONDS} с. Звузь теку.)"
        if unsupported:
            msg += f"\n(Вміст {unsupported} файлів PDF/старого Office не читається в цій версії: шукай за назвою.)"
        return msg

    async def find_files(self, query: str = "", folder: str = "", extensions: str = "", search_content: bool = True,
                         max_results: int = 20) -> str:
        return await asyncio.to_thread(self._search_sync, folder, query, extensions, bool(search_content),
                                       max(1, min(int(max_results), 50)))

    # ---------- open ----------

    async def open_file(self, path: str) -> str:
        p = Path(os.path.expandvars(path)).expanduser()
        try:
            rp = p.resolve(strict=True)
        except OSError:
            return f"ПОМИЛКА: файлу {p} не існує."
        if self._root_of(rp) is None:
            return f"ВІДМОВА: {rp} поза дозволеними теками. Дозволені: {self._allowed_text()}"
        if not rp.is_file():
            return f"ПОМИЛКА: {rp} не файл."
        if rp.suffix.lower() not in OPEN_EXT:
            return (f"ВІДМОВА: файли типу «{rp.suffix or 'без розширення'}» не відкриваються як документи "
                    "(скрипти, інсталятори й невідомі типи не запускаю).")
        try:
            await asyncio.to_thread(self.opener, str(rp))
        except Exception as e:  # noqa: BLE001
            return f"ПОМИЛКА відкриття: {type(e).__name__}: {e}"
        return (f"OK: передано системі відкрити {rp}. Перевір, що вікно з'явилось (list_windows); "
                "якщо ні, не відкривай повторно, а скажи про це.")

    def tools(self) -> list[Tool]:
        s = {"type": "string"}
        return [
            Tool("find_files", "Знайти документ у дозволеній теці: за назвою і розширенням, потім за вмістом "
                 "(txt, md, csv, docx, xlsx, pptx). Повертає шляхи й короткі уривки, не файли.",
                 {"type": "object", "properties": {
                     "query": {"type": "string", "description": "слова з назви або з тексту"},
                     "folder": {"type": "string", "description": "тека пошуку (за замовчуванням перша дозволена)"},
                     "extensions": {"type": "string", "description": "напр. docx,pdf"},
                     "search_content": {"type": "boolean"}, "max_results": {"type": "integer"}}, "required": ["query"]},
                 self.find_files, "read", "files"),
            Tool("open_file", "Відкрити документ у програмі за замовчуванням (лише з дозволених тек і лише документи, "
                 "картинки, аудіо й відео; скрипти й інсталятори не відкриваються).",
                 {"type": "object", "properties": {"path": s}, "required": ["path"]},
                 self.open_file, "exec", "files", controls_pc=True),
        ]


def default_roots() -> list[Path]:
    home = Path.home()
    return [p for p in (home / "Documents", home / "Desktop", home / "Downloads", home / "SkynetWorkspace") if p.is_dir()]


def parse_roots(raw: str) -> list[Path]:
    return [Path(p.strip()).expanduser() for p in raw.split(";") if p.strip()]
