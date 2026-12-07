import asyncio

import httpx

from skynet_core.web import WIKI_UA, Web


def make(handler):
    return Web(lambda: httpx.AsyncClient(transport=httpx.MockTransport(handler)), env={})


def test_blocked_duckduckgo_falls_back_to_wikipedia_and_says_so():
    seen = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append((request.url.host, request.headers.get("user-agent")))
        if "duckduckgo" in request.url.host:
            return httpx.Response(202, text="<html>anomaly detected</html>")
        if request.url.host == "uk.wikipedia.org":
            return httpx.Response(200, json={"query": {"search": [
                {"title": "Мандрівний замок (аніме)", "snippet": "фільм <span>2004</span> року"}]}})
        return httpx.Response(200, json={"query": {"search": []}})

    out = asyncio.run(make(handler).web_search("Ходячий замок Хаула рік"))
    assert "лише Вікіпедія" in out and "TAVILY_API_KEY" in out
    assert "Мандрівний замок (аніме) (Вікіпедія)" in out and "фільм 2004 року" in out
    assert "uk.wikipedia.org/wiki/" in out
    assert ("uk.wikipedia.org", WIKI_UA) in seen


def test_working_duckduckgo_has_no_note():
    page = ('<div class="result"><a class="result__a" href="https://example.com/a">Борщ</a>'
            '<a class="result__snippet">рецепт</a></div>')

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, text=page)

    out = asyncio.run(make(handler).web_search("борщ"))
    assert "Вікіпедія" not in out and "https://example.com/a" in out
