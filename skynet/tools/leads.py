"""Possible clients from Google Maps, read in Skynet's own browser: name, phone, site, address, rating, saved as a table."""
from __future__ import annotations

import asyncio
import re
from datetime import datetime
from typing import Any
from urllib.parse import quote

from .base import FREE, Context, ToolError, check_stop, tool, section

section(__name__, "web")

LIST_JS = r"""
() => Array.from(document.querySelectorAll('div[role=feed] a[href*="/maps/place/"]')).map(a => {
  const card = a.closest('div[jsaction]') || a.parentElement;
  return {name: a.getAttribute('aria-label') || '', url: a.href, text: card ? card.innerText : ''};
})
"""
PLACE_JS = r"""
() => {
  const get = s => { const e = document.querySelector(s); return e ? (e.getAttribute('aria-label') || e.innerText || '') : ''; };
  const site = document.querySelector('a[data-item-id="authority"]');
  const tel = document.querySelector('button[data-item-id^="phone:tel:"]');
  return {title: (document.querySelector('h1') || {}).innerText || '', address: get('button[data-item-id="address"]'),
          phone: tel ? tel.getAttribute('data-item-id').replace('phone:tel:', '') : '', site: site ? site.href : '',
          kind: (document.querySelector('button[jsaction*="category"]') || {}).innerText || ''};
}
"""
SOCIAL = re.compile(r"instagram\.com|facebook\.com|t\.me|linktr\.ee|taplink|tiktok\.com", re.I)


def mobile(phone: str) -> bool:
    """A Ukrainian mobile number: such a client can be written to in Viber, WhatsApp or Telegram."""
    d = re.sub(r"\D", "", phone)
    d = d[2:] if d.startswith("380") else d
    return bool(re.fullmatch(r"0(39|50|63|66|67|68|73|75|77|9[1-9])\d{7}", d))


def rating(text: str) -> str:
    m = re.search(r"\b([1-5][.,]\d)\b\s*(?:\(([\d\s ]+)\))?", text)
    return (m.group(1) + (f" ({m.group(2).strip()})" if m.group(2) else "")) if m else ""


async def _list(query: str, city: str, want: int) -> tuple[Any, str, dict[str, dict[str, Any]]]:
    """The Google Maps list for «query city», scrolled until it has `want` places."""
    from . import browser

    where = f"{query} {city}".strip()
    p = await browser.goto(f"https://www.google.com/maps/search/{quote(where)}?hl=uk")
    await _skip_consent(p)
    try:
        await p.wait_for_selector('div[role=feed] a[href*="/maps/place/"], h1', timeout=12000)
    except Exception:
        raise ToolError(f"Google Карти не показали список для «{where}»: глянь browser_read") from None
    cards: dict[str, dict[str, Any]] = {}
    idle = 0
    while len(cards) < want and idle < 4:
        check_stop()
        before = len(cards)
        for c in await p.evaluate(LIST_JS):
            if c["name"]:
                cards.setdefault(c["name"] + c["url"].split("/data=")[0], c)
        idle = idle + 1 if len(cards) == before else 0
        if len(cards) >= want:
            break
        await p.evaluate("() => { const f = document.querySelector('div[role=feed]'); if (f) f.scrollBy(0, 3000); }")
        await asyncio.sleep(0.8)
    if not cards:
        raise ToolError(f"за «{where}» нічого не знайшов: спробуй іншу нішу або місто")
    return p, where, cards


@tool("find_places", "Заклади й місця на Google Картах (кафе, ресторани, салони…): відкриває карту людині й дає список з "
      "рейтингами. «Покажи кафе» = це, а не фото.",
      {"query": {"type": "string"}, "city": {"type": "string"}}, ["query"], level=FREE, timeout=45)
async def find_places(query: str, city: str = "") -> str:
    from .. import config

    city = city or str(config.load().get("home_city") or "")
    _, where, cards = await _list(query, city, 8)
    lines = []
    for i, c in enumerate(list(cards.values())[:8], 1):
        bits = [x.strip() for x in c["text"].split("\n") if "·" in x][:2]
        lines.append(f"{i}. {c['name']} | {rating(c['text']) or 'без оцінок'} | {'; '.join(bits)[:110]}")
    return (f"Карта «{where}» відкрита в браузері Скайнета. Назви людині 3-5 найкращих і чим вони цікаві:\n" + "\n".join(lines)
            + ("" if city else "\nМіста не знаю: карта взяла поточне місце."))


async def _skip_consent(p: Any) -> None:
    if "consent." not in p.url:
        return
    for name in ("Відхилити все", "Reject all", "Отклонить все"):
        b = p.get_by_role("button", name=name)
        if await b.count():
            await b.first.click()
            await p.wait_for_load_state("domcontentloaded")
            return
    raise ToolError("Google просить згоду на cookies: натисни її в браузері Скайнета і повтори")


@tool("find_leads", "Знайти клієнтів на Google Картах: назва, телефон, сайт, адреса, рейтинг; зберігає таблицю. query: ніша, напр. «барбершоп». "
      "no_site=true (типово): лише без власного сайту.",
      {"query": {"type": "string"}, "city": {"type": "string"},
       "count": {"type": "integer", "minimum": 1, "maximum": 30}, "no_site": {"type": "boolean"}},
      ["query"], level=FREE, heavy=True, timeout=240)
async def find_leads(query: str, ctx: Context, city: str = "", count: int = 10, no_site: bool = True) -> str:
    from . import office

    p, where, cards = await _list(query, city, min(60, count * (4 if no_site else 2)))
    found: list[dict[str, str]] = []
    looked = 0
    end = asyncio.get_running_loop().time() + 170
    for c in cards.values():
        if len(found) >= count or asyncio.get_running_loop().time() > end:
            break
        check_stop()
        try:
            await p.goto(c["url"], wait_until="domcontentloaded", timeout=15000)
            await p.wait_for_selector('button[data-item-id="address"], button[data-item-id^="phone:tel:"]', timeout=6000)
        except Exception:  # noqa: BLE001 - one broken card is skipped
            continue
        looked += 1
        d = await p.evaluate(PLACE_JS)
        own_site = bool(d["site"]) and not SOCIAL.search(d["site"])
        if (no_site and own_site) or not (d["phone"] or d["site"]):
            continue
        found.append({"name": c["name"], "phone": d["phone"], "site": d["site"], "kind": d["kind"], "rating": rating(c["text"]),
                      "address": re.sub(r"^Адреса:\s*", "", d["address"]).strip(), "url": c["url"].split("?")[0]})
    if not found:
        raise ToolError(f"переглянув {looked} закладів, підхожих немає" + (": усі мають сайт. Спробуй no_site=false або іншу нішу" if no_site else ""))
    rows = [[f["name"], f["kind"], f["phone"], "так" if mobile(f["phone"]) else "ні", f["site"], f["address"], f["rating"], f["url"]] for f in found]
    name = re.sub(r'[\\/:*?"<>|]', " ", f"Клієнти {where} {datetime.now():%Y-%m-%d %H-%M}")
    path = office.config.documents_dir(ctx.cfg) / f"{name}.xlsx"
    office.build_spreadsheet("Клієнти", ["Назва", "Тип", "Телефон", "Мобільний", "Сайт чи соцмережа", "Адреса", "Рейтинг", "Карта"], rows, path)
    lines = [f"{i}. {f['name']} | {f['phone'] or 'без телефону'}{' (мобільний)' if mobile(f['phone']) else ''} | "
             f"{f['site'] or 'сайту немає'} | {f['address']} | {f['rating']}" for i, f in enumerate(found, 1)]
    return (f"Знайшов {len(found)} (переглянув {looked}), таблиця: {path}\n" + "\n".join(lines) +
            "\nНаписати: мобільні через viber чи whatsapp (message_batch), решті дзвонити або через соцмережу.")
