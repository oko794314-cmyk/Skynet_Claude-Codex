"""Showing in the chat instead of describing: a picture with numbered marks («натисни сюди») and cards of real links.

The marks are data (shares of the picture), the window draws them; the model never draws. A link gets into a card only
after its page was opened, so an address the model made up does not reach the person.
"""
from __future__ import annotations

import asyncio
import html
import re
from pathlib import Path
from typing import Any
from urllib.parse import urljoin, urlparse

import httpx

from .. import pictures
from . import screen
from .base import FREE, Context, ToolError, redact, section, sleep, tool

section(__name__, "screen")

MAX_MARKS = 8
MAX_FILE = 8_000_000
UA = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131 Safari/537.36",
      "Accept-Language": "uk,en;q=0.8"}


# ---- from the internet -------------------------------------------------------------------

async def get(url: str, limit: int = 1_500_000, whole: bool = False) -> tuple[int, str, str, bytes]:
    """(status, final address, content type, body). Every hop is checked: a link must not lead into the home network.
    A page is cut at the limit; with `whole` a longer answer is refused, half a picture is of no use."""
    from .video import _public

    if not re.match(r"https?://", url, re.I):
        url = "https://" + url
    async with httpx.AsyncClient(timeout=8, headers=UA) as c:
        for _ in range(6):
            await asyncio.to_thread(_public, url)
            async with c.stream("GET", url) as r:
                if r.is_redirect and r.headers.get("location"):
                    url = urljoin(url, r.headers["location"])
                    if not re.match(r"https?://", url, re.I):
                        raise ToolError("посилання веде не на сайт")
                    continue
                body = b""
                async for chunk in r.aiter_bytes():
                    body += chunk
                    if len(body) > limit:
                        if whole:
                            raise ToolError("файл завеликий")
                        break
                return r.status_code, url, r.headers.get("content-type", "").lower(), body
    raise ToolError("посилання ходить по колу")


def meta(page: str, base: str) -> dict[str, str]:
    """Title, description, site name and preview picture of a page, from its own tags."""
    tags: dict[str, str] = {}
    for t in re.findall(r"<meta\b[^>]*>", page, re.I):
        at = {k.lower(): html.unescape(a or b) for k, a, b in re.findall(r"""([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')""", t)}
        key = (at.get("property") or at.get("name") or "").lower()
        if key and at.get("content"):
            tags.setdefault(key, " ".join(at["content"].split()))
    title = re.search(r"(?is)<title[^>]*>(.*?)</title>", page)
    pic = tags.get("og:image") or tags.get("og:image:url") or tags.get("twitter:image") or ""
    return {"title": (tags.get("og:title") or (html.unescape(" ".join(title.group(1).split())) if title else ""))[:140],
            "about": (tags.get("og:description") or tags.get("description") or "")[:220],
            "site": (tags.get("og:site_name") or "")[:40], "pic": urljoin(base, pic) if pic else ""}


def host_of(url: str) -> str:
    return (urlparse(url).hostname or url).removeprefix("www.")


async def web_picture(url: str) -> tuple[Any, str]:
    """(PIL image, the page it is from). A page instead of a picture gives its own preview picture."""
    status, at, kind, body = await get(url, MAX_FILE)
    if status >= 400:
        raise ToolError(f"{host_of(at)} відповів {status}")
    if "html" in kind:
        pic = meta(body.decode("utf-8", "replace"), at)["pic"]
        if not pic:
            raise ToolError("на цій сторінці немає картинки для показу: дай пряме посилання на картинку або show_links")
        status, _, kind, body = await get(pic, MAX_FILE, whole=True)
        if status >= 400:
            raise ToolError("картинка сторінки не відкрилась")
    try:
        return await asyncio.to_thread(lambda: pictures.fit(pictures.read(body))), at
    except ValueError as e:
        raise ToolError(str(e)) from None


# ---- marks ---------------------------------------------------------------------------------

def share_box(box: Any) -> tuple[float, float, float, float]:
    """[x1, y1, x2, y2] in 0..1000 of the picture, as shares."""
    if not (isinstance(box, (list, tuple)) and len(box) == 4):
        raise ToolError("box це [x1, y1, x2, y2] від 0 до 1000: 0,0 лівий верхній кут картинки, 1000,1000 правий нижній")
    v = [float(x) / 1000 for x in box]
    if min(v) < 0 or max(v) > 1:
        raise ToolError("box поза картинкою: числа від 0 до 1000")
    x1, x2, y1, y2 = min(v[0], v[2]), max(v[0], v[2]), min(v[1], v[3]), max(v[1], v[3])
    if x2 - x1 < .002 or y2 - y1 < .002:  # a point: a small box around it
        x1, y1, x2, y2 = max(0, x1 - .02), max(0, y1 - .02), min(1, x2 + .02), min(1, y2 + .02)
    return x1, y1, x2, y2


def crop_to(boxes: list[tuple[float, float, float, float]], least: float = .5) -> tuple[float, float, float, float]:
    """The part of the picture worth showing: all marks with air around them, never less than half of each side.
    A button on a whole 1920-pixel screen would be a dot in the chat."""
    out = []
    for lo, hi in ((min(b[0] for b in boxes), max(b[2] for b in boxes)), (min(b[1] for b in boxes), max(b[3] for b in boxes))):
        side = min(1.0, max(least, hi - lo + .16))
        start = min(max(0.0, (lo + hi) / 2 - side / 2), 1 - side)
        out.append((start, start + side))
    return out[0][0], out[1][0], out[0][1], out[1][1]


def marked(img: Any, boxes: list[tuple[float, float, float, float]], side: int = 1024) -> bytes:
    """The whole picture with the frames drawn in, for the model to check itself. Never the cut part: the model would
    count the next box from the wrong corner."""
    from PIL import ImageDraw

    img = pictures.fit(img.copy(), side)
    d = ImageDraw.Draw(img)
    for i, (x1, y1, x2, y2) in enumerate(boxes, 1):
        d.rectangle([x1 * img.width, y1 * img.height, x2 * img.width, y2 * img.height], outline=(255, 0, 160), width=3)
        d.text((x1 * img.width + 4, y1 * img.height + 2), str(i), fill=(255, 0, 160))
    return pictures.jpeg(img, 60)


def on_screen(specs: list[dict[str, Any]], window: str) -> tuple[Any, list[tuple[float, float, float, float]]]:
    """A clean picture of the screen (secret windows blacked out) and where the named things are on it."""
    if not screen.IS_WIN and not screen._has_display():
        raise ToolError("екрана тут немає")
    real = []
    if screen.IS_WIN:
        for sp in specs:
            real.append(screen._target(sp, window)[0])
        from .windows import guard_foreground

        screen.leave_own_window()  # the chat itself is not what the person asks about
        guard_foreground()
        sleep(.25)
    elif specs:
        raise ToolError("мітки на екрані працюють лише на Windows")
    img, scale, left, top, _, _ = screen.look(1920)
    boxes = []
    for it in real:
        b = ((it["l"] - left) / scale / img.width, (it["t"] - top) / scale / img.height,
             (it["r"] - left) / scale / img.width, (it["b"] - top) / scale / img.height)
        b = tuple(min(1.0, max(0.0, x)) for x in b)
        if b[2] - b[0] < .001 or b[3] - b[1] < .001:
            raise ToolError("це за межами екрана: прокрути до нього і спробуй ще раз")
        boxes.append(b)
    return img, boxes


_MARK = {"what": {"type": "string", "description": "назва кнопки на екрані"}, "n": {"type": "integer"},
         "box": {"type": "array", "items": {"type": "number"}, "description": "для фото: [x1,y1,x2,y2] від 0 до 1000; для екрана: пікселі останнього screenshot"},
         "note": {"type": "string", "description": "що тут зробити, 2-5 слів"}}


@tool("show_picture", "Показати в чаті картинку з мітками «куди натиснути» по порядку. source: screen (екран зараз), photo (фото, що надіслала людина; photo2 друге), "
      "шлях до файлу або посилання на картинку. Не клікає.",
      {"source": {"type": "string"}, "marks": {"type": "array", "items": {"type": "object", "properties": _MARK}},
       "title": {"type": "string", "maxLength": 120}, "window": {"type": "string"}}, ["source"], level=FREE, timeout=30)
async def show_picture(source: str, ctx: Context, marks: list | None = None, title: str = "", window: str = "") -> Any:
    src = source.strip().strip("\"'")
    specs = [m for m in marks or [] if isinstance(m, dict)]
    if len(specs) > MAX_MARKS:
        raise ToolError(f"забагато міток (макс {MAX_MARKS}): розбий на два кроки")
    url, kind, look_again = "", "photo", any(m.get("box") for m in specs)
    photo = re.fullmatch(r"photo\s*(\d*)", src.lower())
    if src.lower() == "screen":
        kind = "screen"
        img, boxes = await asyncio.to_thread(on_screen, specs, window)
    else:
        if photo:
            have = ctx.extra.get("photos") or []
            n = int(photo.group(1) or 1)
            if not 1 <= n <= len(have):
                raise ToolError("людина не надсилала такого фото" if not have else f"фото лише {len(have)}")
            img = await asyncio.to_thread(pictures.read, have[n - 1])
        elif re.match(r"https?://", src, re.I):
            kind, look_again = "link", True
            img, url = await web_picture(src)
        else:
            img = await asyncio.to_thread(_from_disk, src)
            if not pictures.find(src):  # the person's own file is shown to them, it does not go to a model
                kind, look_again = "file", False
                if specs:
                    raise ToolError("цього файлу я не бачу, тому міток не поставлю: попроси людину додати фото в чат")
        if any(not m.get("box") for m in specs):
            raise ToolError("на картинці місце задає box=[x1,y1,x2,y2] від 0 до 1000")
        boxes = [share_box(m["box"]) for m in specs]
    if boxes:
        x1, y1, x2, y2 = crop_to(boxes)
        cut = (round(x1 * img.width), round(y1 * img.height), round(x2 * img.width), round(y2 * img.height))
        seen = [((b[0] * img.width - cut[0]) / (cut[2] - cut[0]), (b[1] * img.height - cut[1]) / (cut[3] - cut[1]),
                 (b[2] * img.width - cut[0]) / (cut[2] - cut[0]), (b[3] * img.height - cut[1]) / (cut[3] - cut[1])) for b in boxes]
        part = img.crop(cut)
    else:
        part, seen = img, []
    part = pictures.fit(part)
    name = await asyncio.to_thread(pictures.save, part)
    ctx.extra.setdefault("cards", []).append({
        "kind": "picture", "from": kind, "key": src.lower()[:300] if look_again else "", "title": redact(" ".join(title.split())), "file": name, "w": part.width, "h": part.height,
        **({"url": url, "site": host_of(url)} if url else {}),
        "marks": [{"x": round(b[0], 4), "y": round(b[1], 4), "w": round(b[2] - b[0], 4), "h": round(b[3] - b[1], 4),
                   "note": redact(" ".join(str(m.get("note") or "").split())[:80])} for b, m in zip(seen, specs)]})
    said = "показав у чаті" + (f" з мітками: {len(seen)}" if seen else "") + ". Що робити, скажи коротко тими ж номерами."
    if not look_again:
        return said
    check = await asyncio.to_thread(marked, img, boxes, max(screen._state["size"]) or 1024 if kind == "screen" else 1024)
    return {"text": said + (" Звір: рамки мають бути точно на потрібних місцях. Не там: виклич ще раз з тим самим source, картка заміниться."
                            if seen else " Звір, що на картинці саме те."), "image": check}


def _from_disk(path: str) -> Any:
    from .files import _expand, secret_file

    p = pictures.find(path) or _expand(path)
    if not p.is_file():
        raise ToolError(f"немає такого файлу: {p}")
    if why := secret_file(p):
        raise ToolError(f"не показую: {why}")
    try:
        return pictures.read(p)
    except ValueError as e:
        raise ToolError(str(e)) from None


# ---- links ----------------------------------------------------------------------------------

ROBOT = re.compile(r"^(client challenge|just a moment|attention required|access denied|are you a (human|robot)|robot check|one moment|checking your browser)", re.I)


async def peek(item: dict[str, Any]) -> dict[str, Any] | str:
    """A card for one address, or why there is none."""
    url = str(item.get("url") or "").strip()
    try:
        status, at, kind, body = await get(url)
        if status in (404, 410) or status >= 500:
            return f"{url}: сторінка відповіла {status}"
    except ToolError as e:
        return f"{url}: {e}"
    except (httpx.HTTPError, httpx.InvalidURL, ValueError) as e:
        return f"{url}: не відкрилась ({type(e).__name__})"
    # a shop that turns robots away (403, 429) still opens for the person: the card goes without a picture
    m = meta(body.decode("utf-8", "replace"), at) if status < 400 and "html" in kind else {}
    if ROBOT.search(m.get("title", "")):  # «Just a moment…»: a check for robots, not the page
        m = {}
    card = {"url": at, "site": m.get("site") or host_of(at), "title": redact(" ".join(str(item.get("title") or m.get("title") or host_of(at)).split())[:140]),
            "note": redact(" ".join(str(item.get("note") or m.get("about") or "").split())[:200])}
    if m.get("pic"):
        try:
            s, _, _, data = await get(m["pic"], MAX_FILE, whole=True)
            if s < 400:
                card["file"] = await asyncio.to_thread(lambda: pictures.save(pictures.fit(pictures.read(data), 640), 74))
        except (ToolError, httpx.HTTPError, httpx.InvalidURL, ValueError, OSError):
            pass  # the link is worth showing without it
    return card


@tool("show_links", "Дати посилання картками в чаті (фото, назва, сайт). Адреси лише з результатів пошуку чи сторінок, не вигадані: неробочі не покажу. "
      "note: чому саме це, одним рядком.",
      {"title": {"type": "string", "maxLength": 80}, "items": {"type": "array", "maxItems": 6, "items": {"type": "object", "properties": {
          "url": {"type": "string"}, "title": {"type": "string"}, "note": {"type": "string"}}, "required": ["url"]}}},
      ["items"], level=FREE, timeout=40, category="web")
async def show_links(items: list, ctx: Context, title: str = "") -> str:
    want = list({str(i.get("url")): i for i in items if isinstance(i, dict) and i.get("url")}.values())
    if not want:
        raise ToolError("дай items: [{url, note}]")

    async def one(i: dict[str, Any]) -> dict[str, Any] | str:
        try:
            return await asyncio.wait_for(peek(i), 25)
        except asyncio.TimeoutError:
            return f"{i['url']}: сайт не відповів вчасно"

    got = await asyncio.gather(*(one(i) for i in want))
    good, bad = [x for x in got if isinstance(x, dict)], [x for x in got if isinstance(x, str)]
    if not good:
        raise ToolError("жодне посилання не відкрилось. " + "; ".join(bad)[:600])
    ctx.extra.setdefault("cards", []).append({"kind": "links", "title": redact(title), "items": good})
    return (f"показав картками: {len(good)}. Адреси в тексті не повторюй."
            + (f" НЕ показав: {'; '.join(bad)}" if bad else ""))[:1500]


def file_card(ctx: Context, p: Path) -> None:
    """A made document as a card in the chat, with a button that opens it."""
    try:
        size = p.stat().st_size
    except OSError:
        return
    ctx.extra.setdefault("cards", []).append({"kind": "file", "name": p.name, "path": str(p), "size": size})
