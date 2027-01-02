import asyncio
import hashlib

import httpx

from skynet_core import updates

SETUP = b"setup" * 1000
PARTS = [updates.SITE + "v9/Skynet-Setup.exe.1", updates.SITE + "v9/Skynet-Setup.exe.2"]
GOOD = hashlib.sha256(SETUP).hexdigest()


def manifest(digest: str = GOOD, urls: list[str] = PARTS, version: str = "9.0.1") -> dict:
    return {"version": version, "notes": "## Нове\n- одне", "exe": {"urls": urls, "size": len(SETUP), "sha256": digest}}


def client(found: dict | None, asked: list | None = None) -> httpx.AsyncClient:
    def answer(request: httpx.Request) -> httpx.Response:
        url = str(request.url)
        if url == updates.LATEST:
            return httpx.Response(200, json=found) if found else httpx.Response(404)
        if asked is not None:
            asked.append(url)
        return httpx.Response(200, content=SETUP[:2000] if url.endswith(".1") else SETUP[2000:])

    return httpx.AsyncClient(transport=httpx.MockTransport(answer))


def test_only_a_newer_version_from_our_own_site_with_a_checksum_counts():
    assert updates.read(manifest())["version"] == "9.0.1"
    assert updates.read(manifest())["notes"] == "## Нове\n- одне"
    assert updates.read(manifest("")) is None  # nothing to check the file against
    assert updates.read(manifest(urls=["https://evil.example/Skynet-Setup.exe"])) is None
    assert updates.read(manifest(urls=[updates.SITE + "../other/x.exe"])) is None
    assert updates.read(manifest(urls=[])) is None
    assert updates.read(manifest(version="nightly")) is None
    assert updates.read([1]) is None
    state = asyncio.run(updates.Updates(client=client(manifest(version="0.9"))).look())
    assert state["latest"] == "" and state["version"] == updates.__version__
    assert asyncio.run(updates.Updates(client=client(None)).look())["error"] == ""


def test_the_parts_are_joined_and_must_match(tmp_path):
    async def run(digest: str, asked: list) -> bytes:
        u = updates.Updates(tmp_path, client(manifest(digest), asked))
        assert (await u.look())["latest"] == "9.0.1"
        return (await u.fetch()).read_bytes()

    asked: list = []
    assert asyncio.run(run(GOOD, asked)) == SETUP and asked == PARTS
    assert asyncio.run(run(GOOD, asked)) == SETUP and asked == PARTS  # already here: not downloaded again
    (tmp_path / "Skynet-Setup.exe").unlink()
    try:
        asyncio.run(run("0" * 64, []))
    except ValueError:
        assert not list(tmp_path.iterdir())
    else:
        raise AssertionError("a damaged file must not be kept")


def test_an_installed_app_downloads_by_itself_and_waits_for_the_press(tmp_path, monkeypatch):
    started: list = []
    monkeypatch.setattr(updates, "installed", lambda: tmp_path)
    monkeypatch.setattr(updates.subprocess, "Popen", lambda args, **kw: started.append(args))
    told: list = []

    async def toast(text: str) -> None:
        told.append(text)

    monkeypatch.setattr(updates, "windows_toast", toast)

    async def run() -> None:
        u = updates.Updates(tmp_path / "update", client(manifest()))
        await u.look()
        await u._job
        assert u.state()["stage"] == "ready" and not started and "9.0.1" in told[0]
        u.install()
        await u._job
        assert u.state()["stage"] == "installing" and started == [[str(tmp_path / "update" / "Skynet-Setup.exe"), "/U"]]

    asyncio.run(run())


def test_who_asked_gets_a_version_before_everyone(tmp_path):
    feeds = {updates.LATEST: manifest(version="9.0.1"), updates.EARLY: manifest(version="9.0.2")}

    def answer(request: httpx.Request) -> httpx.Response:
        found = feeds.get(str(request.url))
        return httpx.Response(200, json=found) if found else httpx.Response(404)

    u = updates.Updates(tmp_path, httpx.AsyncClient(transport=httpx.MockTransport(answer)))

    async def run() -> list[str]:
        seen = [(await u.look(fresh=True))["latest"], (await u.set_early(True))["latest"]]
        del feeds[updates.EARLY]  # tried out and copied away: the common feed still counts
        seen.append((await u.look(fresh=True))["latest"])
        return seen + [(await u.set_early(False))["latest"]]

    assert asyncio.run(run()) == ["9.0.1", "9.0.2", "9.0.1", "9.0.1"]


def test_a_file_may_also_lie_in_a_release_of_the_site_repository():
    assert updates.read(manifest(urls=[updates.PLACES[1] + "v9/Skynet-Setup.exe"]))
    assert updates.read(manifest(urls=["https://github.com/someone/else/releases/download/v9/x.exe"])) is None
