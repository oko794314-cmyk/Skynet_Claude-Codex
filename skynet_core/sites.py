"""The person's favourite sites by kind ("фільми": megogo.net, "музика": open.spotify.com ...).

The agent goes to these first: a film is searched on the person's film site, not on YouTube. When it does not know
the site for a kind, it asks once and saves the answer. Kept in Skynet's own database, shown in every prompt."""

from __future__ import annotations

import re
from typing import Any

from .memory import Store
from .tools.base import Tool

SCHEMA = """
CREATE TABLE IF NOT EXISTS sites (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    kind TEXT NOT NULL,
    site TEXT NOT NULL,
    note TEXT NOT NULL DEFAULT '',
    created TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);
"""

# Kinds people say in many ways, kept under one name so "кіно" finds what was saved as "фільми".
ALIASES = {
    "фільми": ("фільм", "кіно", "серіал", "мульт", "аніме", "film", "movie", "series", "anime"),
    "музика": ("музик", "пісн", "трек", "music"),
    "новини": ("новин", "news"),
    "покупки": ("покуп", "магазин", "купити", "shop"),
    "відео": ("відео", "youtube", "ютуб", "стрім", "stream"),
    "ігри": ("ігр", "гра", "game", "steam"),
}


def normal_kind(kind: str) -> str:
    low = kind.strip().lower()
    for name, words in ALIASES.items():
        if low == name or any(w in low for w in words):
            return name
    return low or "інше"


def normal_site(site: str) -> str:
    site = site.strip()
    site = re.sub(r"^https?://", "", site, flags=re.IGNORECASE).rstrip("/")
    return re.sub(r"^www\.", "", site, flags=re.IGNORECASE)


class Sites:
    def __init__(self, store: Store):
        self.store = store
        store.executescript(SCHEMA)

    def save(self, kind: str, site: str, note: str = "") -> str:
        kind, site = normal_kind(kind), normal_site(site)
        if not site:
            raise ValueError("порожня адреса")
        self.store.execute("DELETE FROM sites WHERE kind = ? AND site = ?", (kind, site))
        self.store.execute("INSERT INTO sites (kind, site, note) VALUES (?, ?, ?)", (kind, site, note.strip()))
        return kind

    def forget(self, kind: str, site: str) -> bool:
        return self.store.execute("DELETE FROM sites WHERE kind = ? AND site = ?",
                                  (normal_kind(kind), normal_site(site))).rowcount > 0

    def all(self, kind: str = "") -> dict[str, list[dict[str, Any]]]:
        rows = self.store.query("SELECT kind, site, note FROM sites ORDER BY id DESC")
        want = normal_kind(kind) if kind.strip() else ""
        out: dict[str, list[dict[str, Any]]] = {}
        for r in rows:
            if want and r["kind"] != want:
                continue
            out.setdefault(r["kind"], []).append({"site": r["site"], "note": r["note"]})
        return out

    def prompt(self) -> str:
        data = self.all()
        if not data:
            return ""
        lines = [f"- {k}: " + ", ".join(s["site"] + (f" ({s['note']})" if s["note"] else "") for s in v)
                 for k, v in data.items()]
        return "Улюблені сайти користувача (іди спершу туди):\n" + "\n".join(lines)


def site_tools(sites: Sites) -> list[Tool]:
    s = {"type": "string"}

    async def my_sites(kind: str = "") -> str:
        data = sites.all(kind)
        if not data:
            what = f"для «{normal_kind(kind)}» " if kind.strip() else ""
            return (f"Улюблених сайтів {what}ще немає. Спитай користувача, де він це дивиться чи робить, "
                    "і збережи відповідь site_save.")
        return "\n".join(f"{k}: " + ", ".join(x["site"] + (f" ({x['note']})" if x["note"] else "") for x in v)
                         for k, v in data.items())

    async def site_save(kind: str, site: str, note: str = "") -> str:
        try:
            k = sites.save(kind, site, note)
        except ValueError as e:
            return f"ПОМИЛКА: {e}"
        return f"OK: запам'ятав улюблений сайт для «{k}»: {normal_site(site)}"

    async def site_forget(kind: str, site: str) -> str:
        return "OK: забув." if sites.forget(kind, site) else "Такого сайту в улюблених немає."

    # Skynet's own notebook, like remember: no permission question
    return [
        Tool("my_sites", "Улюблені сайти користувача за видом (фільми, музика, новини, покупки, ігри...). "
             "Перед пошуком фільму, серіалу, музики чи покупки онлайн подивись тут, куди йти.",
             {"type": "object", "properties": {"kind": s}, "required": []}, my_sites, "read", "memory"),
        Tool("site_save", "Запам'ятати улюблений сайт користувача: kind (фільми, музика, новини...), site (адреса), "
             "note (необов'язково: напр. «є підписка»).",
             {"type": "object", "properties": {"kind": s, "site": s, "note": s}, "required": ["kind", "site"]},
             site_save, "read", "memory"),
        Tool("site_forget", "Прибрати сайт з улюблених.",
             {"type": "object", "properties": {"kind": s, "site": s}, "required": ["kind", "site"]},
             site_forget, "read", "memory"),
    ]
