"""Notes: plain Markdown files in one folder (works as an Obsidian vault). Skynet never deletes or overwrites a note."""

from __future__ import annotations

import re
from datetime import datetime
from pathlib import Path
from typing import Any

from .tools.base import Tool

MAX_READ = 20_000


def safe_name(title: str) -> str:
    name = re.sub(r'[<>:"/\\|?*\x00-\x1f]', " ", title).strip().rstrip(".")
    name = re.sub(r"\s+", " ", name)[:120]
    return name or datetime.now().strftime("Нотатка %Y-%m-%d %H-%M")


class Notes:
    def __init__(self, root: Path):
        self.root = Path(root).expanduser()

    def _path(self, title: str, folder: str = "") -> Path:
        parts = [safe_name(p) for p in re.split(r"[\\/]", folder or "") if p.strip()]
        base = self.root.joinpath(*parts)
        name = safe_name(title)
        return base / (name if name.lower().endswith(".md") else name + ".md")

    def find(self, title: str) -> Path | None:
        """Exact path, then a note whose name contains the words."""
        direct = self._path(title)
        if direct.is_file():
            return direct
        want = safe_name(title).lower().removesuffix(".md")
        found = [p for p in self.root.rglob("*.md") if want in p.stem.lower()] if self.root.is_dir() else []
        # exact name first, then the shortest (the original before any "(date)" copies)
        found.sort(key=lambda p: (p.stem.lower() != want, len(p.stem), str(p)))
        return found[0] if found else None

    def write(self, title: str, content: str, folder: str = "") -> Path:
        p = self._path(title, folder)
        if p.exists():
            stamp = datetime.now().strftime("%Y-%m-%d %H-%M")
            p = p.with_name(f"{p.stem} ({stamp}).md")
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(content, encoding="utf-8")
        return p

    def append(self, title: str, content: str, folder: str = "") -> Path:
        p = self.find(title) if not folder else None
        p = p or self._path(title, folder)
        p.parent.mkdir(parents=True, exist_ok=True)
        with p.open("a", encoding="utf-8") as f:
            if p.stat().st_size:
                f.write("\n\n")
            f.write(content)
        return p

    # ---------- the window's notebook (desktop/ui/paper): the person's own edits ----------
    # The agent never overwrites or deletes; the person may edit their note in the window, and «delete» there moves
    # the file to the «_Кошик» folder inside the notes folder, so nothing is lost.

    TRASH = "_Кошик"

    def _inside(self, rel: str) -> Path:
        """A path the window sent, checked to stay inside the notes folder and to be a .md file."""
        root = self.root.resolve()
        p = (root / str(rel).replace("\\", "/").lstrip("/")).resolve()
        if root not in p.parents or p.suffix.lower() != ".md":
            raise ValueError("Такої нотатки немає")
        return p

    def _meta(self, p: Path, preview: bool = True) -> dict[str, Any]:
        root = self.root.resolve()
        rel = p.resolve().relative_to(root)
        out: dict[str, Any] = {"path": rel.as_posix(), "folder": rel.parent.as_posix() if rel.parent != Path(".") else "",
                               "title": p.stem, "updated": int(p.stat().st_mtime * 1000)}
        if preview:
            text = p.read_text(encoding="utf-8", errors="replace")[:600]
            lines = [re.sub(r"^[#>*\-\s\[\]x]+", "", ln).strip() for ln in text.splitlines()]
            out["preview"] = re.sub(r"[*_~`]+", "", " ".join(ln for ln in lines if ln))[:160]
        return out

    def listing(self) -> dict[str, Any]:
        """Folders (the root is «») and notes, newest first."""
        root = self.root
        if not root.is_dir():
            return {"root": str(root), "folders": [{"name": "", "count": 0, "updated": 0}], "notes": []}
        folders: dict[str, dict[str, Any]] = {"": {"name": "", "count": 0, "updated": 0}}
        for d in sorted(root.rglob("*")):
            rel = d.relative_to(root)
            if d.is_dir() and not any(part.startswith(".") or part == self.TRASH for part in rel.parts):
                folders.setdefault(rel.as_posix(), {"name": rel.as_posix(), "count": 0, "updated": 0})
        notes = []
        for p in root.rglob("*.md"):
            rel = p.relative_to(root)
            if any(part.startswith(".") or part == self.TRASH for part in rel.parts):
                continue
            m = self._meta(p)
            f = folders.setdefault(m["folder"], {"name": m["folder"], "count": 0, "updated": 0})
            f["count"] += 1
            f["updated"] = max(f["updated"], m["updated"])
            notes.append(m)
        notes.sort(key=lambda n: -n["updated"])
        return {"root": str(root), "folders": list(folders.values()), "notes": notes[:1000]}

    def read_note(self, rel: str) -> dict[str, Any]:
        p = self._inside(rel)
        if not p.is_file():
            raise ValueError("Такої нотатки немає")
        return {**self._meta(p, preview=False), "text": p.read_text(encoding="utf-8", errors="replace")}

    def save_note(self, rel: str, text: str) -> dict[str, Any]:
        p = self._inside(rel)
        if not p.is_file():
            raise ValueError("Такої нотатки немає")
        p.write_text(text, encoding="utf-8")
        return self._meta(p)

    def create_note(self, title: str, text: str = "", folder: str = "") -> dict[str, Any]:
        return self._meta(self.write(title, text, folder))

    def rename_note(self, rel: str, title: str) -> dict[str, Any]:
        p = self._inside(rel)
        if not p.is_file():
            raise ValueError("Такої нотатки немає")
        new = p.with_name(safe_name(title).removesuffix(".md") + ".md")
        if new != p:
            if new.exists():
                raise FileExistsError("Нотатка з такою назвою вже є")
            p.rename(new)
        return self._meta(new)

    def trash_note(self, rel: str) -> dict[str, Any]:
        p = self._inside(rel)
        if not p.is_file():
            raise ValueError("Такої нотатки немає")
        bin_dir = self.root / self.TRASH
        bin_dir.mkdir(parents=True, exist_ok=True)
        dest = bin_dir / p.name
        if dest.exists():
            dest = dest.with_name(f"{p.stem} ({datetime.now().strftime('%Y-%m-%d %H-%M-%S')}).md")
        p.rename(dest)
        return {"ok": True, "trash": dest.relative_to(self.root).as_posix()}

    def restore_note(self, trash_rel: str, rel: str) -> dict[str, Any]:
        src, dest = self._inside(trash_rel), self._inside(rel)
        if not src.is_file() or dest.exists():
            raise ValueError("Не вдалося повернути")
        dest.parent.mkdir(parents=True, exist_ok=True)
        src.rename(dest)
        return self._meta(dest)

    def make_folder(self, name: str) -> dict[str, Any]:
        parts = [safe_name(x) for x in re.split(r"[\\/]", name or "") if x.strip()]
        if not parts or parts[0] == self.TRASH:
            raise ValueError("Назва теки порожня")
        d = self.root.joinpath(*parts)
        d.mkdir(parents=True, exist_ok=True)
        return {"name": d.relative_to(self.root).as_posix(), "count": 0, "updated": 0}

    def rename_folder(self, name: str, new: str) -> dict[str, Any]:
        old = self.root.joinpath(*[safe_name(x) for x in re.split(r"[\\/]", name) if x.strip()])
        if old == self.root or not old.is_dir():
            raise ValueError("Такої теки немає")
        target = old.with_name(safe_name(new))
        if target.exists():
            raise FileExistsError("Тека з такою назвою вже є")
        old.rename(target)
        return {"name": target.relative_to(self.root).as_posix()}

    # ---------- tools ----------

    async def note_write(self, title: str, content: str, folder: str = "") -> str:
        p = self.write(title, content, folder)
        return f"OK: нотатку збережено {p}"

    async def note_append(self, title: str, content: str, folder: str = "") -> str:
        p = self.append(title, content, folder)
        return f"OK: дописано в {p}"

    async def note_read(self, title: str) -> str:
        p = self.find(title)
        if not p:
            return f"Нотатки «{title}» немає. Подивись notes_list."
        text = p.read_text(encoding="utf-8", errors="replace")
        return f"{p}\n{text[:MAX_READ]}" + ("\n... [обрізано]" if len(text) > MAX_READ else "")

    async def notes_list(self, folder: str = "", query: str = "") -> str:
        base = self.root.joinpath(*[safe_name(p) for p in re.split(r"[\\/]", folder or "") if p.strip()])
        if not base.is_dir():
            return f"Нотаток ще немає (тека {base})."
        q = query.lower().strip()
        rows = []
        for p in sorted(base.rglob("*.md"), key=lambda x: x.stat().st_mtime, reverse=True):
            if q and q not in p.stem.lower() and q not in p.read_text(encoding="utf-8", errors="replace").lower():
                continue
            when = datetime.fromtimestamp(p.stat().st_mtime).strftime("%Y-%m-%d %H:%M")
            rows.append(f"- {p.relative_to(self.root).as_posix()}  ({when})")
            if len(rows) >= 100:
                break
        return "\n".join(rows) or "Нічого не знайдено."

    def tools(self) -> list[Tool]:
        def obj(props: dict[str, Any], req: list[str]) -> dict[str, Any]:
            return {"type": "object", "properties": props, "required": req}

        s = {"type": "string"}
        folder = {"type": "string", "description": "підтека, напр. «Пари/Фізика»; можна порожньо"}
        # Notes are Skynet's own notebook and are never overwritten or deleted, so they do not ask (risk "read").
        return [
            Tool("note_write", f"Створити нову нотатку Markdown у теці нотаток ({self.root}). Існуючу не перезаписує. "
                 "Лише коли просять нотатку чи запис: це НЕ файл у робочій теці (hello.txt, plan.docx та інші файли "
                 "створює write_file, word_create чи субагент «files»).",
                 obj({"title": s, "content": {"type": "string", "description": "Markdown"}, "folder": folder},
                     ["title", "content"]), self.note_write, "read", "notes"),
            Tool("note_append", "Дописати текст у кінець нотатки (створює, якщо її нема).",
                 obj({"title": s, "content": s, "folder": folder}, ["title", "content"]), self.note_append, "read", "notes"),
            Tool("note_read", "Прочитати нотатку за назвою (або частиною назви).", obj({"title": s}, ["title"]),
                 self.note_read, "read", "notes"),
            Tool("notes_list", "Список нотаток, нові зверху; query шукає в назвах і тексті.",
                 obj({"folder": folder, "query": s}, []), self.notes_list, "read", "notes"),
        ]
