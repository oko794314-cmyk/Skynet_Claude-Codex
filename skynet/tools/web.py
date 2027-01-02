"""Web search (Perplexity, or Google search through Gemini) and page reading."""
from __future__ import annotations

import asyncio
import html
import re
from datetime import datetime
from email.utils import parsedate_to_datetime

import httpx

from .base import Context, FREE, ToolError, tool, section

section(__name__, "web")

UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131 Safari/537.36"


async def perplexity(key: str, query: str) -> str:
    async with httpx.AsyncClient(timeout=25) as c:
        r = await c.post(
            "https://api.perplexity.ai/chat/completions",
            headers={"Authorization": f"Bearer {key}"},
            json={"model": "sonar", "messages": [
                {"role": "system", "content": "Відповідай коротко, українською, з фактами."},
                {"role": "user", "content": query}]},
        )
    if r.status_code != 200:
        raise ToolError(f"Perplexity відповів {r.status_code}: {r.text[:200]}")
    data = r.json()
    text = data["choices"][0]["message"]["content"]
    cites = data.get("citations") or [s.get("url") for s in data.get("search_results", []) if s.get("url")]
    if cites:
        text += "\n\nДжерела:\n" + "\n".join(f"[{i + 1}] {u}" for i, u in enumerate(cites[:6]))
    return text


SMART_WAIT, FREE_WAIT = 10, 8  # seconds; together with the last resort they fit in the tool's 45


@tool("web_search", "Пошук в інтернеті: свіжі факти, новини, ціни, розклади. Повертає коротку відповідь з джерелами.",
      {"query": {"type": "string"}}, ["query"], timeout=45)
async def web_search(query: str, ctx: Context) -> str:
    from .. import llm

    key = ctx.cfg.get("perplexity_key")
    best = asyncio.create_task(perplexity(key, query)) if key else \
        asyncio.create_task(llm.grounded_search(ctx.cfg, query)) if ctx.cfg.get("gemini_key") else None
    # the free search starts together with the paid one: when that is slow or out of quota, its answer is already here
    live = asyncio.create_task(live_search(query))
    try:
        if best:
            try:
                return await asyncio.wait_for(best, SMART_WAIT)
            except (ToolError, httpx.HTTPError, asyncio.TimeoutError, KeyError, ValueError):
                pass
        try:
            found = await asyncio.wait_for(live, FREE_WAIT)
        except (httpx.HTTPError, asyncio.TimeoutError, ValueError):
            found = ""
        if found:
            return found
        snippets = ""
        for engine in (duckduckgo, bing, wikipedia):
            try:
                snippets = await asyncio.wait_for(engine(query), 4)
                break
            except (ToolError, httpx.HTTPError, ValueError, asyncio.TimeoutError):
                continue
    finally:
        for t in (best, live):
            if t:
                t.cancel()
    if not snippets:
        raise ToolError("пошук зараз недоступний: пошуковики не відповіли або не дали відповідних результатів")
    try:
        return snippets + await asyncio.wait_for(read_top(snippets, query), 5)
    except asyncio.TimeoutError:
        return snippets


async def live_search(query: str) -> str:
    """Free and current: Google News headlines with their dates, plus Bing's RSS web results.
    The scraped pages below often answer with a bot check or unrelated links; these two feeds do not need a key."""
    jobs = [google_news(query, "uk", "UA"), google_news(query, "en-US", "US"), bing_rss(query)]
    got = await asyncio.gather(*(asyncio.wait_for(j, 6) for j in jobs), return_exceptions=True)
    news = sorted([n for part in got[:2] if isinstance(part, list) for n in part], key=lambda n: n[0], reverse=True)
    pages = got[2] if isinstance(got[2], list) else []
    out = []
    if news:
        out.append("Новини (найсвіжіші зверху):\n" + "\n".join(f"• {d:%d.%m.%Y}: {t}" for d, t in news[:10]))
    if pages:
        out.append("Сторінки:\n" + "\n".join(f"• {t}: {sn[:200]} ({u})" for u, t, sn in pages[:5]))
    if not out:
        return ""
    text = "\n\n".join(out)
    if pages:
        try:
            text += await asyncio.wait_for(read_top("".join(f"({u})" for u, _, _ in pages[:2]), query), 4)
        except asyncio.TimeoutError:
            pass  # the headlines and snippets are an answer too
    return text


def rss_items(xml: str) -> list[tuple[str, str, str, str]]:
    """(title, link, description, pubDate) of each feed item."""
    def field(block: str, tag: str) -> str:
        m = re.search(rf"(?s)<{tag}[^>]*>(.*?)</{tag}>", block)
        if not m:
            return ""
        raw = m.group(1).strip().removeprefix("<![CDATA[").removesuffix("]]>")
        return html_to_text(html.unescape(raw))

    return [(field(b, "title"), field(b, "link"), field(b, "description"), field(b, "pubDate"))
            for b in re.findall(r"(?s)<item>(.*?)</item>", xml)]


async def google_news(query: str, lang: str, country: str) -> list[tuple[datetime, str]]:
    params = {"hl": lang, "gl": country, "ceid": f"{country}:{lang.split('-')[0]}"}
    async with httpx.AsyncClient(timeout=10, follow_redirects=True, headers={"User-Agent": UA}) as c:
        r = await c.get("https://news.google.com/rss/search", params={**params, "q": f"{query} when:90d"})
        items = rss_items(r.text)
        if len(items) < 3:  # a rare subject: take older news too
            r = await c.get("https://news.google.com/rss/search", params={**params, "q": query})
            items = rss_items(r.text)
    out = []
    for title, _, _, date in items[:8]:  # the feed's own order is relevance
        try:
            out.append((parsedate_to_datetime(date), title))
        except (TypeError, ValueError):
            continue
    return out


async def bing_rss(query: str) -> list[tuple[str, str, str]]:
    async with httpx.AsyncClient(timeout=10, follow_redirects=True, headers={"User-Agent": UA}) as c:
        r = await c.get("https://www.bing.com/search", params={"q": query, "format": "rss"})
    stems = {w[:5] for w in re.findall(r"[^\W\d]{3,}", query.lower())}
    need = 2 if len(stems) >= 3 else 1  # one common word («best») also matches unrelated shops and dictionaries
    return [(link, title, desc) for title, link, desc, _ in rss_items(r.text)
            if link.startswith("http") and sum(st in f"{title} {desc} {link}".lower() for st in stems) >= need]


async def read_top(snippets: str, query: str, limit: int = 1500) -> str:
    """Snippets rarely hold the number itself: read the first result page and keep the lines that matter."""
    urls = re.findall(r"\((https?://[^)\s]+)\)", snippets)
    words = [w for w in re.findall(r"\w{4,}", query.lower())]
    for url in urls[:2]:
        try:
            text = await fetch_page(url)
        except Exception:
            continue
        lines = [ln.strip() for ln in text.splitlines() if ln.strip()]
        keep = [ln for ln in lines if any(w[:5] in ln.lower() for w in words) and re.search(r"\d", ln)][:15]
        if keep:
            return f"\n\nЗі сторінки {url}:\n" + "\n".join(keep)[:limit]
    return ""


def relevant(query: str, results: list[tuple[str, str, str]]) -> list[tuple[str, str, str]]:
    """Keep results that share a word stem with the query: a scraped page sometimes ignores the query
    and returns generic links (seen on Svat's PC: Bing answered «столиця України» with Chrome pages)."""
    stems = {w[:5] for w in re.findall(r"\w{3,}", query.lower())}
    if not stems:
        return results
    return [r for r in results if any(st in (r[1] + " " + r[2] + " " + r[0]).lower() for st in stems)]


def bing_url(u: str) -> str:
    """Bing wraps links in bing.com/ck/a?…&u=a1<base64>: unwrap to the real address."""
    import base64
    from urllib.parse import parse_qs, urlparse

    u = html.unescape(html.unescape(u))
    if "bing.com/ck/a" in u:
        q = parse_qs(urlparse(u).query).get("u", [""])[0]
        if q.startswith("a1"):
            try:
                b = q[2:]
                return base64.urlsafe_b64decode(b + "=" * (-len(b) % 4)).decode("utf-8")
            except Exception:  # noqa: BLE001
                pass
    return u


async def bing(query: str) -> str:
    from urllib.parse import quote_plus

    async with httpx.AsyncClient(timeout=15, follow_redirects=True, headers={"User-Agent": UA, "Accept-Language": "uk,en;q=0.8"}) as c:
        r = await c.get(f"https://www.bing.com/search?q={quote_plus(query)}&setlang=uk&cc=UA&form=QBLH")
    blocks = re.findall(r'(?s)<li class="b_algo".*?<h2[^>]*><a[^>]+href="([^"]+)"[^>]*>(.*?)</a>.*?<p[^>]*>(.*?)</p>', r.text)
    found = relevant(query, [(bing_url(u), html_to_text(t), html_to_text(sn)) for u, t, sn in blocks])
    if not found:
        raise ToolError("Bing не дав відповідних результатів")
    return "Результати пошуку (Bing):\n" + "\n".join(f"• {t}: {sn} ({u})" for u, t, sn in found[:6])


async def wikipedia(query: str) -> str:
    """Last free fallback for facts: Ukrainian Wikipedia's own search API."""
    async with httpx.AsyncClient(timeout=15, headers={"User-Agent": "SkynetAssistant/0.1"}) as c:
        r = await c.get("https://uk.wikipedia.org/w/api.php", params={
            "action": "query", "list": "search", "srsearch": query, "format": "json", "srlimit": 5, "utf8": 1})
    hits = (r.json().get("query") or {}).get("search") or [] if r.status_code == 200 else []
    if not hits:
        raise ToolError("пошук нічого не дав")
    from urllib.parse import quote

    return "Результати пошуку (Вікіпедія):\n" + "\n".join(
        f"• {h['title']}: {html_to_text(h.get('snippet', ''))} (https://uk.wikipedia.org/wiki/{quote(h['title'].replace(' ', '_'))})"
        for h in hits)


async def duckduckgo(query: str) -> str:
    """Free search without keys: top results with their snippets."""
    async with httpx.AsyncClient(timeout=15, follow_redirects=True, headers={"User-Agent": UA}) as c:
        r = await c.post("https://html.duckduckgo.com/html/", data={"q": query, "kl": "ua-uk"})
    if r.status_code != 200:  # 202 = DuckDuckGo's bot check
        raise ToolError(f"пошук недоступний ({r.status_code})")
    blocks = re.findall(r'(?s)<a[^>]+class="result__a"[^>]+href="([^"]+)"[^>]*>(.*?)</a>.*?class="result__snippet"[^>]*>(.*?)</', r.text)
    out = []
    for href, title, snip in blocks[:6]:
        m = re.search(r"uddg=([^&]+)", href)
        from urllib.parse import unquote

        url = unquote(m.group(1)) if m else href
        out.append(f"• {html_to_text(title)}: {html_to_text(snip)} ({url})")
    out = [o for o in out if relevant(query, [(o, "", "")])]
    if not out:
        raise ToolError("пошук нічого не дав")
    return "Результати пошуку (DuckDuckGo):\n" + "\n".join(out)


def html_to_text(raw: str) -> str:
    raw = re.sub(r"(?is)<(script|style|noscript|svg|head)[^>]*>.*?</\1>", " ", raw)
    raw = re.sub(r"(?i)<br\s*/?>|</p>|</div>|</li>|</h\d>|</tr>", "\n", raw)
    raw = re.sub(r"<[^>]+>", " ", raw)
    raw = html.unescape(raw)
    raw = re.sub(r"[ \t\r\f\v]+", " ", raw)
    return re.sub(r"\n\s*\n+", "\n", raw).strip()


MAX_PAGE_BYTES = 8_000_000


@tool("fetch_page", "Прочитати текст сторінки самому, без браузера (людина її не побачить). Вміє й PDF. «Відкрий сайт» = browser_open.",
      {"url": {"type": "string"}}, ["url"], timeout=25)
async def fetch_page(url: str) -> str:
    url = url.strip()
    if not url.startswith(("http://", "https://")):
        url = "https://" + url
    async with httpx.AsyncClient(timeout=15, follow_redirects=True, headers={"User-Agent": UA}) as c:
        try:
            async with c.stream("GET", url) as r:
                if r.status_code >= 400:
                    raise ToolError(f"сторінка відповіла {r.status_code}")
                ctype = r.headers.get("content-type", "").lower()
                body = b""
                async for chunk in r.aiter_bytes():
                    body += chunk
                    if len(body) > MAX_PAGE_BYTES:
                        break
                enc = r.encoding or "utf-8"
        except httpx.ConnectError:
            raise ToolError(f"не можу підключитись до {url}") from None
        except httpx.TimeoutException:
            raise ToolError("сайт не відповів вчасно") from None
        except httpx.HTTPError as e:
            raise ToolError(f"не вдалось відкрити сторінку: {type(e).__name__}") from None
    if "pdf" in ctype or body[:5] == b"%PDF-":
        import io

        try:
            from pypdf import PdfReader
        except ImportError:
            raise ToolError("для PDF потрібен пакет pypdf (запусти update.bat)") from None
        text = "\n".join((pg.extract_text() or "") for pg in PdfReader(io.BytesIO(body)).pages[:30])
    elif ctype and not any(x in ctype for x in ("html", "text", "json", "xml")):
        raise ToolError(f"це не сторінка, а файл ({ctype.split(';')[0]}); щоб зберегти, download_file")
    else:
        raw = body.decode(enc, errors="replace")
        text = html_to_text(raw) if ("html" in ctype or "<html" in raw[:2000].lower()) else raw
    text = text.strip()
    if not text:
        return "сторінка порожня (можливо, її малює JavaScript: спробуй browser_open)"
    return text[:6000] + ("\n…(обрізано)" if len(text) > 6000 else "")
