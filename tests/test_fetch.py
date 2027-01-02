"""A model is fetched once: broken lines, a closed program and a held file do not throw away what has come."""

from __future__ import annotations

import errno
import hashlib
import io
import os
import tarfile
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import pytest

from skynet_core.ears import fetch

BIG, SMALL = os.urandom(900_000), b"tokens"
FILES = {"big.onnx": hashlib.sha256(BIG).hexdigest(), "tokens.txt": hashlib.sha256(SMALL).hexdigest()}


def packed() -> bytes:
    out = io.BytesIO()
    with tarfile.open(fileobj=out, mode="w:bz2") as t:
        for name, data in (("m/big.onnx", BIG), ("m/tokens.txt", SMALL), ("m/README.md", b"?")):
            i = tarfile.TarInfo(name)
            i.size = len(data)
            t.addfile(i, io.BytesIO(data))
    return out.getvalue()


@pytest.fixture
def site(monkeypatch):
    monkeypatch.setattr(fetch, "PAUSE_S", 0.01)

    class Site:
        data, limit, asked, ranges = packed(), 0, [], True  # limit: the line breaks after so many bytes

    class H(BaseHTTPRequestHandler):
        def do_GET(self):
            if self.path == "/vad":
                self.send_response(200)
                self.send_header("Content-Length", "3")
                self.end_headers()
                self.wfile.write(b"vad")
                return
            want = self.headers.get("Range")
            Site.asked.append(want)
            at = int(want[6:-1]) if want and Site.ranges else 0
            self.send_response(206 if at else 200)
            self.send_header("Content-Length", str(len(Site.data) - at))
            self.end_headers()
            self.wfile.write(Site.data[at:at + Site.limit] if Site.limit else Site.data[at:])

        def log_message(self, *a):
            pass

    Site.asked = []
    s = ThreadingHTTPServer(("127.0.0.1", 0), H)
    threading.Thread(target=s.serve_forever, daemon=True).start()
    Site.url = f"http://127.0.0.1:{s.server_port}"
    yield Site
    s.shutdown()
    s.server_close()


def get(site, folder, step=lambda n: None, over=None):
    vad = {site.url + "/vad": ("vad.onnx", hashlib.sha256(b"vad").hexdigest())}
    fetch.download(folder, site.url + "/a", len(site.data), FILES, 2**20, step, vad, over)


def whole(folder):
    return sorted(p.name for p in folder.iterdir()) == ["big.onnx", "download.lock", "tokens.txt", "vad.onnx"] and (folder / "big.onnx").read_bytes() == BIG


def test_a_broken_line_goes_on_from_the_same_byte(site, tmp_path):
    site.limit, seen = 300_000, []
    get(site, tmp_path / "m", seen.append)
    assert whole(tmp_path / "m") and seen == sorted(seen) and seen[-1] <= len(site.data)
    assert site.asked[:3] == [None, "bytes=262144-", "bytes=524288-"]
    get(site, tmp_path / "m")
    assert len(site.asked) == 4  # it is here: nothing more is asked


def test_a_closed_program_goes_on_next_time(site, tmp_path):
    over = threading.Event()
    with pytest.raises(fetch.Closing):
        get(site, tmp_path / "m", lambda n: over.set(), over)
    have = (tmp_path / "m" / "download.part").stat().st_size
    assert have and not (tmp_path / "m" / "big.onnx").exists()
    get(site, tmp_path / "m")
    assert site.asked[-1] == f"bytes={have}-" and whole(tmp_path / "m")


def test_a_server_that_cannot_go_on_starts_over(site, tmp_path):
    (tmp_path / "m").mkdir()
    (tmp_path / "m" / "download.part").write_bytes(b"x" * 1000)
    site.ranges = False
    get(site, tmp_path / "m")
    assert whole(tmp_path / "m")


def test_a_spoiled_part_is_not_kept(site, tmp_path):
    (tmp_path / "m").mkdir()
    (tmp_path / "m" / "download.part").write_bytes(b"x" * 1000)
    with pytest.raises(RuntimeError, match="з помилкою"):
        get(site, tmp_path / "m")
    get(site, tmp_path / "m")
    assert whole(tmp_path / "m")


def test_an_antivirus_may_hold_the_file_for_a_while(site, tmp_path, monkeypatch):
    held, real = [1, 1, 1], os.replace

    def replace(a, b):
        if held:
            held.pop()
            raise PermissionError(13, "held")
        real(a, b)

    monkeypatch.setattr(fetch.time, "sleep", lambda s: None)
    monkeypatch.setattr(fetch.os, "replace", replace)
    get(site, tmp_path / "m")
    assert not held and whole(tmp_path / "m")


def test_little_room_unpacks_on_the_way_and_none_is_said(site, tmp_path, monkeypatch):
    from types import SimpleNamespace as NS

    monkeypatch.setattr(fetch.shutil, "disk_usage", lambda p: NS(free=2**20 + fetch.SPARE + 10))
    get(site, tmp_path / "m")
    assert whole(tmp_path / "m")
    monkeypatch.setattr(fetch.shutil, "disk_usage", lambda p: NS(free=2**20))
    with pytest.raises(RuntimeError, match="51 МБ.*а є 1"):
        get(site, tmp_path / "n")


def test_reasons_are_told_apart(site, tmp_path, monkeypatch):
    def fail(e):
        def f(*a):
            raise e
        monkeypatch.setattr(fetch, "_fetch", f)

    fail(OSError(errno.ENOSPC, "full"))
    with pytest.raises(RuntimeError, match="місце"):
        get(site, tmp_path / "m")
    fail(PermissionError(13, "no"))
    with pytest.raises(RuntimeError, match="антивірус"):
        get(site, tmp_path / "m")
    fail(OSError("line"))
    with pytest.raises(RuntimeError, match="інтернет"):
        get(site, tmp_path / "m")


def test_two_programs_take_turns(site, tmp_path):
    done = []
    t = [threading.Thread(target=lambda: done.append(get(site, tmp_path / "m"))) for _ in range(2)]
    for x in t:
        x.start()
    for x in t:
        x.join(20)
    assert len(done) == 2 and whole(tmp_path / "m") and len(site.asked) == 1
