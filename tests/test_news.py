import json
from pathlib import Path

UI = Path(__file__).resolve().parents[1] / "desktop" / "ui" / "v2"


def test_shipped_news_is_complete():
    items = json.loads((UI / "news.json").read_text(encoding="utf-8"))
    icons = (UI / "core" / "icons.js").read_text(encoding="utf-8")
    assert items and len({x["id"] for x in items}) == len(items)
    for x in items:
        assert x["title"] and x["text"] and len(x["date"]) == 10
        assert f'"{x["icon"]}": ' in icons
