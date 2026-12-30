import asyncio
import hashlib

import httpx

from skynet_core import updates

SETUP = b"setup" * 1000
URL = "https://github.com/oko794314-cmyk/skynet-releases/releases/download/v9.0.1/Skynet-Setup.exe"


def release(digest: str, url: str = URL, tag: str = "v9.0.1") -> dict:
    return {"tag_name": tag, "assets": [{"name": "Skynet-Setup.exe", "browser_download_url": url, "digest": digest, "size": len(SETUP)}]}


def client(found: dict | None) -> httpx.AsyncClient:
    def answer(request: httpx.Request) -> httpx.Response:
        if request.url.host == "api.github.com":
            return httpx.Response(200, json=found) if found else httpx.Response(404)
        return httpx.Response(200, content=SETUP)

    return httpx.AsyncClient(transport=httpx.MockTransport(answer))


def test_only_a_newer_release_of_our_own_with_a_checksum_counts():
    good = "sha256:" + hashlib.sha256(SETUP).hexdigest()
    assert updates.read(release(good))["version"] == "9.0.1"
    assert updates.read({**release(good), "body": "## Нове\n- одне"})["notes"] == "## Нове\n- одне"
    assert updates.read(release("")) is None  # nothing to check the file against
    assert updates.read(release(good, "https://evil.example/Skynet-Setup.exe")) is None
    assert updates.read(release(good, tag="nightly")) is None
    state = asyncio.run(updates.Updates(client=client(release(good, tag="v0.9"))).look())
    assert state["latest"] == "" and state["version"] == updates.__version__
    assert asyncio.run(updates.Updates(client=client(None)).look())["error"] == ""


def test_the_download_must_match_the_release(tmp_path):
    async def run(digest: str) -> bytes:
        u = updates.Updates(tmp_path, client(release(digest)))
        assert (await u.look())["latest"] == "9.0.1"
        return (await u.fetch()).read_bytes()

    assert asyncio.run(run("sha256:" + hashlib.sha256(SETUP).hexdigest())) == SETUP
    (tmp_path / "Skynet-Setup.exe").unlink()
    try:
        asyncio.run(run("sha256:" + "0" * 64))
    except ValueError:
        assert not list(tmp_path.iterdir())
    else:
        raise AssertionError("a damaged file must not be kept")
