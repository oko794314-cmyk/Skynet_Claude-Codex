"""The phone app takes the desktop interface as it is; these checks keep the two from drifting apart."""

from __future__ import annotations

import re
from pathlib import Path

ROOT = Path(__file__).parents[1]
UI, WEB, APP = ROOT / "desktop/ui/v2", ROOT / "mobile/web", ROOT / "mobile/app/app/src/main"


def styles(page: Path) -> list[str]:
    return re.findall(r'<link rel="stylesheet" href="([^"]+)"', page.read_text(encoding="utf-8"))


def test_phone_page_has_every_style_of_the_desktop() -> None:
    assert styles(WEB / "index.html") == [*styles(UI / "index.html"), "phone/phone.css"]


def test_android_answers_everything_the_page_asks() -> None:
    asked = {n for f in (WEB / "phone").glob("*.js") for n in re.findall(r"native\('([\w.]+)'", f.read_text(encoding="utf-8"))}
    bridge = (APP / "java/app/skynet/phone/Bridge.kt").read_text(encoding="utf-8")
    assert asked and asked <= set(re.findall(r'^\s+"([\w.]+)" ->', bridge, re.M))


def test_no_secrets_leave_the_phone() -> None:
    manifest = (APP / "AndroidManifest.xml").read_text(encoding="utf-8")
    assert 'allowBackup="false"' in manifest and 'usesCleartextTraffic="false"' in manifest
    for f in (WEB / "phone").glob("*.js"):
        assert "localStorage" not in f.read_text(encoding="utf-8") or f.name == "keep.js"
