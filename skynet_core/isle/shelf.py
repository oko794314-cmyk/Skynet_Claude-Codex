"""The shelf: files the person dropped on the island for a while. Copies in the data folder, so the originals stay where
they are; they leave it only when the person takes them away."""

from __future__ import annotations

import base64
import io
import os
import shutil
from pathlib import Path
from typing import Any

from ..quick.win import QuickError

MAX_FILE, MAX_ALL, MAX_COUNT = 500 * 2**20, 2 * 2**30, 60
BAD = set('<>:"/\\|?*') | {chr(i) for i in range(32)}
PICTURES = {".png", ".jpg", ".jpeg", ".webp", ".gif", ".bmp"}


class Shelf:
    def __init__(self, where: Path) -> None:
        self.where = where
        self._thumbs: dict[tuple[str, int], str] = {}

    def _free(self, name: str) -> Path:
        clean = "".join("_" if c in BAD else c for c in name).strip(" .")[:120] or "Файл"
        stem, ext = os.path.splitext(clean)
        p, n = self.where / clean, 2
        while p.exists():
            p, n = self.where / f"{stem} ({n}){ext}", n + 1
        return p

    def files(self) -> list[Path]:
        return sorted((p for p in self.where.iterdir() if p.is_file() and p.suffix != ".coming"), key=lambda p: p.stat().st_mtime_ns) if self.where.is_dir() else []

    def check(self, size: int) -> None:
        have = self.files()
        if size > MAX_FILE:
            raise QuickError("На полицю стає файл до 500 МБ")
        if len(have) >= MAX_COUNT or sum(p.stat().st_size for p in have) + size > MAX_ALL:
            raise QuickError("Полиця повна. Прибери з неї щось")

    def take(self, src: Path) -> None:
        self.check(src.stat().st_size)
        self.where.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(src, self._free(src.name))

    def coming(self) -> Path:
        """A place for a file that is still arriving."""
        self.where.mkdir(parents=True, exist_ok=True)
        return self.where / f"{os.urandom(6).hex()}.coming"

    def arrived(self, tmp: Path, name: str) -> None:
        self.check(tmp.stat().st_size)
        tmp.replace(self._free(name))

    def get(self, fid: str) -> Path:
        p = next((p for p in self.files() if p.name == fid), None)
        if p is None:
            raise QuickError("Цього файлу на полиці вже немає")
        return p

    def drop(self, fid: str) -> None:
        for p in self.files() if fid == "all" else [self.get(fid)]:
            p.unlink(missing_ok=True)

    def list(self) -> list[dict[str, Any]]:
        out = []
        for p in self.files():
            st = p.stat()
            one: dict[str, Any] = {"id": p.name, "name": p.name, "size": st.st_size}
            if p.suffix.lower() in PICTURES and st.st_size < 40 * 2**20 and (t := self._thumb(p, st.st_mtime_ns)):
                one["thumb"] = t
            out.append(one)
        return out

    def _thumb(self, p: Path, at: int) -> str:
        key = (p.name, at)
        if key not in self._thumbs:
            if len(self._thumbs) > 200:
                self._thumbs.clear()
            try:
                from PIL import Image

                im, buf = Image.open(p), io.BytesIO()
                im.draft("RGB", (240, 240))
                im.thumbnail((120, 120))
                im.convert("RGB").save(buf, "JPEG", quality=80)
                self._thumbs[key] = "data:image/jpeg;base64," + base64.b64encode(buf.getvalue()).decode()
            except Exception:  # noqa: BLE001 - a broken picture is shown as an ordinary file
                self._thumbs[key] = ""
        return self._thumbs[key]
