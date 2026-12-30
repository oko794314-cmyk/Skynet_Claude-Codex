"""The long-lived reader of the player: the position runs by itself, a cover is kept, seek is answered."""

import base64
import threading
import time

from skynet_core.desktop_media import _Reader


class Alive:
    def poll(self):
        return None


def test_position_runs_between_two_looks():
    r = _Reader()
    r._take({"title": "a", "playing": True, "position_s": 10, "duration_s": 12})
    r.at -= 1
    assert 11 <= r.state()["position_s"] < 11.5
    r.at -= 5
    assert r.state()["position_s"] == 12
    r._take({"title": "a", "playing": False, "position_s": 10, "duration_s": 12})
    r.at -= 5
    assert r.state()["position_s"] == 10


def test_cover_is_kept_until_another_one_comes():
    r = _Reader()
    r._take({"title": "a", "cover": base64.b64encode(b"png").decode()})
    r._take({"title": "a"})
    assert r.cover == b"png" and r.now["has_cover"]
    r._take({"title": "b", "cover": ""})
    assert r.cover == b"" and not r.now["has_cover"]


def test_seek_gets_the_players_answer(tmp_path):
    r = _Reader()
    r.order = tmp_path / "order.txt"
    assert r.seek(5) is None  # nobody to ask
    r.proc = Alive()

    def player():
        while not r.order.exists():
            time.sleep(0.01)
        n = int(r.order.read_text().split()[1])
        r.order.unlink()
        r._take({"seek": n, "ok": True})

    threading.Thread(target=player, daemon=True).start()
    assert r.seek(61.5) is True
    r.moved(61.5)  # nothing is known yet: nothing to move
    assert r.now is None
