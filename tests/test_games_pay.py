"""Installed games, downloads without a question, payment only through the slider."""
import json

from skynet.tools import base, files, games


def test_epic_games_are_listed(tmp_path):
    (tmp_path / "a.item").write_text(json.dumps({"DisplayName": "Fortnite", "AppName": "fn", "AppCategories": ["games"]}), encoding="utf-8")
    (tmp_path / "b.item").write_text(json.dumps({"DisplayName": "Unreal Engine", "AppName": "ue", "AppCategories": ["engines"]}), encoding="utf-8")
    (tmp_path / "c.item").write_text("broken", encoding="utf-8")
    assert games._epic(tmp_path) == [("Fortnite", "com.epicgames.launcher://apps/fn?action=launch&silent=true")]


def test_download_asks_only_outside_downloads():
    import skynet.agent  # noqa: F401 - registers every tool

    t = base.REGISTRY["download_file"]
    assert base.level_for(t, {"url": "https://x.example/a.zip"}) == base.FREE
    assert base.level_for(t, {"url": "https://x.example/a.zip", "folder": "Desktop"}) == base.SESSION
    assert base.level_for(base.REGISTRY["open_path"], {"path": "setup.exe"}) == base.SESSION  # running it still asks


def test_payment_always_asks():
    import skynet.agent  # noqa: F401

    assert base.level_for(base.REGISTRY["pay"], {"ref": "1", "sum": "360 грн", "what": "квитки"}) == base.ALWAYS
    assert files  # the module under test above
