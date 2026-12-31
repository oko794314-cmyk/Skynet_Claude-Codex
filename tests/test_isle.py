"""The island: the shelf, downloads, screenshots, recording, Wi-Fi as Windows prints it."""

from __future__ import annotations

import io
import time
from pathlib import Path
from types import SimpleNamespace
from typing import Any, Iterator

import numpy as np
import pytest
from fastapi.testclient import TestClient

from skynet_core.config import Config
from skynet_core.isle import pc, places, rec, shot, sound
from skynet_core.quick.win import QuickError
from skynet_core.server import create_app
from tests.conftest import ScriptedLLM

Image = pytest.importorskip("PIL.Image")


@pytest.fixture
def home(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    monkeypatch.setattr(places, "folder", lambda kind: tmp_path / kind)
    (tmp_path / "Downloads").mkdir()
    return tmp_path


@pytest.fixture
def client(home: Path) -> Iterator[TestClient]:
    cfg = Config(workspace=home, autonomy="auto", mcp_config=home / "none.json", max_steps=4, max_retries=1, data_dir=home / "data")
    with TestClient(create_app(cfg, llm=ScriptedLLM([]), token="", ui_dir=None)) as c:
        yield c


def png(w: int = 40, h: int = 30) -> bytes:
    b = io.BytesIO()
    Image.new("RGB", (w, h), "#f0b486").save(b, "PNG")
    return b.getvalue()


# ---- the shelf ----

def test_shelf_keeps_copies_with_safe_names(client: TestClient, home: Path) -> None:
    for name in ("звіт.pdf", "звіт.pdf", "../../evil.png"):
        assert client.post("/isle/shelf", params={"name": name}, content=png()).status_code == 201
    got = client.get("/isle/shelf").json()
    assert [f["id"] for f in got][:2] == ["звіт.pdf", "звіт (2).pdf"]
    assert got[2]["thumb"].startswith("data:image/jpeg") and "/" not in got[2]["id"]
    assert {p.parent for p in (home / "data" / "shelf").iterdir()} == {home / "data" / "shelf"} and not (home / "evil.png").exists()
    assert client.get("/isle/shelf/звіт.pdf").content == png()
    assert client.get("/isle/shelf/..%2F..%2Fnone.json").status_code in (400, 404)
    assert client.delete("/isle/shelf/звіт.pdf").status_code == 204 and len(client.get("/isle/shelf").json()) == 2
    client.delete("/isle/shelf/all")
    assert client.get("/isle/shelf").json() == []


def test_shelf_takes_only_downloads_and_own_files(client: TestClient, home: Path) -> None:
    (home / "secret.txt").write_text("x")
    (home / "Downloads" / "a.zip").write_bytes(b"zip")
    assert client.post("/isle/shelf/take", json={"path": str(home / "secret.txt")}).status_code == 400
    assert client.post("/isle/shelf/take", json={"name": "../secret.txt"}).status_code == 400
    assert client.post("/isle/shelf/take", json={"name": "a.zip"}).status_code == 204
    assert client.get("/isle/shelf").json()[0]["name"] == "a.zip"


# ---- downloads ----

def test_a_download_is_seen_while_it_goes_and_when_it_ends(tmp_path: Path) -> None:
    d = places.Downloads(tmp_path)
    (tmp_path / "old.txt").write_text("the person saved it")
    assert d.look() == {"files": [], "last": {"name": "", "at": 0}}
    part = tmp_path / "game.zip.crdownload"
    part.write_bytes(b"x" * 100)
    assert [(f["name"], f["size"]) for f in d.look()["files"]] == [("game.zip", 100)]
    time.sleep(0.02)
    part.rename(tmp_path / "game.zip")
    (tmp_path / "game.zip").touch()
    assert d.look()["last"]["name"] == "game.zip"


# ---- screenshots ----

def test_a_drawn_shot_is_saved_and_a_broken_one_is_not(client: TestClient, home: Path) -> None:
    got = client.post("/isle/shot/done", content=png(64, 48)).json()
    assert (got["w"], got["h"]) == (64, 48) and Path(got["path"]).read_bytes() == png(64, 48) and Path(got["path"]).parent == home / "Pictures" / "Skynet"
    assert client.post("/isle/shelf/take", json={"path": got["path"]}).status_code == 204
    assert client.post("/isle/shot/done", content=b"MZ not a picture").status_code == 400
    assert client.get("/isle/shot").status_code == 400  # nothing is frozen


class Zone:
    model_name, blocked, reader = "gemini/flash", False, None

    def __init__(self, said: str) -> None:
        self.sent: list[Any] = []
        self.reader = self

    async def chat(self, messages: Any) -> Any:
        self.sent.append(messages)
        return SimpleNamespace(content="Привіт\nсвіте")

    @staticmethod
    def _data_url(img: Any, side: int) -> str:
        return f"{img.width}x{img.height}"


async def test_text_goes_to_a_cloud_model_only_after_a_yes(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(shot, "_grab", lambda: (Image.new("RGB", (200, 100)), 0, 0))
    s, z = shot.Shots(None), Zone("")
    s.open("text")
    with pytest.raises(QuickError):
        await s.read(z, (10, 10, 50, 40), False)
    assert not z.sent
    assert await s.read(z, (10, 10, 500, 40), True) == "Привіт\nсвіте"
    assert z.sent[0][0]["content"][1]["image_url"]["url"] == "190x40"
    z.blocked = True  # type: ignore[misc]
    with pytest.raises(QuickError):
        await s.read(z, (10, 10, 50, 40), True)
    s.close()
    with pytest.raises(QuickError):
        s.now()


# ---- recording ----

class FakeScreen:
    size = (321, 201)  # odd on purpose: the codec wants even sides

    def frame(self) -> np.ndarray:
        return np.full((201, 321, 4), 90, np.uint8)

    def close(self) -> None: ...


class Tone:
    """A driver that has given its sound at once."""

    def open(self) -> Any:
        from skynet_core.ears.capture import Steady

        s = Steady(44_100, 2)
        t = np.sin(np.arange(44_100 * 3) * 0.06) * 9000
        s.push(np.stack([t, t], 1).astype("<i2").tobytes())
        return s, lambda: None, lambda: False


def test_a_film_has_picture_sound_and_the_right_length(home: Path) -> None:
    av = pytest.importorskip("av")
    r = rec.Recorder(FakeScreen, lambda sound: [Tone()] if sound == "pc" else [])
    begun = r.start("pc")
    assert begun["on"] and r.now
    with pytest.raises(QuickError):
        r.start("none")
    time.sleep(1.2)
    got = r.stop()
    assert r.now is None and got["size"] > 1000
    with av.open(got["path"]) as f:
        v, a = f.streams.video[0], f.streams.audio[0]
        assert (v.width, v.height) == (320, 200) and a.rate == 48_000
        assert 1.0 < float(v.duration * v.time_base) < 2.5 and abs(float(a.duration * a.time_base) - float(v.duration * v.time_base)) < 0.3
        loud = max(float(np.abs(x.to_ndarray()).max()) for x in f.decode(audio=0))
        assert loud > 0.1
    with pytest.raises(QuickError):
        r.stop()


def test_a_film_that_cannot_begin_leaves_nothing(home: Path) -> None:
    def broken() -> Any:
        raise OSError("немає екрана")

    r = rec.Recorder(broken)
    with pytest.raises(QuickError):
        r.start("none")
    assert r.now is None and not list((home / "Videos" / "Skynet").glob("*"))


def test_the_cursor_is_cut_at_the_edge() -> None:
    f = np.zeros((20, 20, 4), np.uint8)
    rec.draw_cursor(f, 15, 15)
    assert f[15, 15, 3] == 255
    rec.draw_cursor(f, 25, 5)
    rec.draw_cursor(f, -3, 5)


# ---- Windows ----

UA = """
Ім'я інтерфейсу : Wi-Fi
Зараз видно 3 мережі.

SSID 1 : Home: 5G
    Тип мережі              : Інфраструктура
    Автентифікація          : WPA2-Personal
    Шифрування              : CCMP
    BSSID 1                 : aa:bb:cc:dd:ee:ff
         Сигнал             : 41%
    BSSID 2                 : aa:bb:cc:dd:ee:f0
         Сигнал             : 92%

SSID 2 : Кав'ярня
    Автентифікація          : Відкрито
    Шифрування              : Немає
    BSSID 1                 : 11:22:33:44:55:66
         Сигнал             : 64%

SSID 3 :
    Автентифікація          : WPA3-Personal
    BSSID 1                 : 11:22:33:44:55:67
         Сигнал             : 90%
"""


def test_networks_are_read_in_any_language() -> None:
    got = pc.read_networks(UA, on="Кав'ярня")
    assert [(n["name"], n["signal"], n["lock"], n["on"]) for n in got] == [("Кав'ярня", 64, False, True), ("Home: 5G", 92, True, False)]
    assert pc.read_current("    Стан   : під'єднано\n    SSID                   : Home: 5G\n    BSSID : aa:bb\n") == "Home: 5G"
    assert pc.read_radios("WiFi=On\r\nBluetooth=Off\n") == {"wifi": True, "bluetooth": False}


def test_a_name_or_a_password_cannot_break_the_profile() -> None:
    from xml.etree import ElementTree

    ns = "{http://www.microsoft.com/networking/WLAN/profile/v1}"
    x = ElementTree.fromstring(pc.profile_xml("A&B <1>", "p<a>&\"ss word"))
    assert x.find(f"{ns}name").text == "A&B <1>" and x.find(f".//{ns}keyMaterial").text == "p<a>&\"ss word"  # type: ignore[union-attr]
    assert ElementTree.fromstring(pc.profile_xml("Open", "")).find(f".//{ns}sharedKey") is None


@pytest.mark.parametrize("app,process,yes", [
    ("Spotify.exe", "Spotify.exe", True), ("SpotifyAB.SpotifyMusic_zpdnekdrzrea0!Spotify", "Spotify.exe", True), ("Chrome", "chrome.exe", True),
    ("308046B0AF4A39CB", "firefox.exe", True), ("MSEdge", "msedge.exe", True), ("Chrome", "Spotify.exe", False), ("", "chrome.exe", False)])
def test_whose_volume_it_is(app: str, process: str, yes: bool) -> None:
    assert sound.belongs(app, process) is yes


def test_the_rest_says_in_words_that_it_needs_windows(client: TestClient) -> None:
    if pc.IS_WIN:
        pytest.skip("it would really switch things")
    for method, path, body in (("GET", "/isle/pc", None), ("POST", "/isle/power/off", None), ("POST", "/isle/pc/dark", {"on": True}), ("GET", "/isle/wifi", None), ("GET", "/isle/player", None)):
        r = client.request(method, path, json=body)
        assert r.status_code == 400 and "Windows" in r.text
    assert client.post("/isle/power/explode").status_code == 400


def test_copies_and_text(client: TestClient) -> None:
    clips = client.app.state.quick.clips  # type: ignore[attr-defined]
    clips.add({"kind": "text", "text": "Перше", "app": "Блокнот"})
    x = clips.add({"kind": "image", "png": png(), "app": "Paint"})
    assert client.get("/isle/clip/last").json() == {"text": "Перше"}
    assert client.post(f"/isle/clip/{x['id']}/copy").status_code == 204 and client.post("/isle/clip/999/copy").status_code == 400
    assert client.post("/isle/text", json={"text": "привіт", "do": "nothing"}).status_code == 400


def test_no_tool_can_touch_our_helper_windows():
    """«Згорни все» once minimized the island, the mascot and the snow, and nothing could bring them back."""
    import re
    from pathlib import Path

    from skynet.tools.windows import is_junk
    from skynet_core.desktop import SKIP_TITLES

    rust = "".join(p.read_text(encoding="utf-8") for p in (Path(__file__).parents[1] / "desktop/src-tauri/src").glob("*.rs"))
    ours = set(re.findall(r'\.title\("(Skynet \w+)"\)', rust))
    assert {"Skynet island", "Skynet pet", "Skynet snow"} <= ours
    for title in ours:
        assert is_junk(title, "skynet-desktop.exe"), title
        assert title.casefold() in SKIP_TITLES, title
    assert not is_junk("Скайнет", "skynet-desktop.exe")


def test_the_island_always_folds():
    """Лишається відкритим лише там, де людина пише або приколола: повзунок і порожній чат його не тримають."""
    page = (Path(__file__).resolve().parent.parent / "desktop" / "ui" / "isle" / "isle.js").read_text(encoding="utf-8")
    assert "input:not([type=range])" in page and "S.tab === 'chat')" not in page
    assert page.count("!byShell() && inside(") == 2  # над столом про курсор знає лише оболонка
    assert "linger(n)" in page and "alone" in page


def test_the_island_can_stay_in_games_but_not_over_films():
    from skynet_core.desktop_media import _pointer, is_game

    assert is_game(r"C:\Games\Dota 2\dota2.exe") and is_game("")  # an unknown program that fills the screen is a game
    assert not is_game(r"C:\Program Files\Google\Chrome\Application\chrome.exe") and not is_game("VLC.exe")
    assert {"full", "game"} <= set(_pointer())
    ui = Path(__file__).resolve().parent.parent / "desktop" / "ui"
    read = lambda *q: ui.joinpath(*q).read_text(encoding="utf-8")
    assert "isleGames: false" in read("v2", "core", "prefs.js") and "sw('isleGames')" in read("v2", "tabs", "isle-set.js")
    assert "games: 'isleGames'" in read("v2", "core", "island.js") and "isleGames:" in read("v2", "core", "knobs.js")
    page = read("isle", "isle.js")
    assert "!(c.game && S.look.games)" in page and "|| ghost() ? null" in page  # clicks go to the game
