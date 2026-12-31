"""Сніг на екрані: поведінка (skynet-snow.js у node), а також те, що сторінка, оболонка й налаштування домовлені між собою."""
import json
import shutil
import subprocess
from pathlib import Path

import pytest

DESK = Path(__file__).resolve().parent.parent / "desktop"
SETUP = """
const { Snow, cut } = require(process.argv[1]); let seed = 7;
const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const s = new Snow({ random }); s.resize(1600, 850);
const go = (sec) => { for (let i = 0; i < sec * 60; i++) s.step(1 / 60); };
const lies = (p, a, b) => { let v = 0; for (let x = a; x < b; x += 3) v += p.at(x); return v / ((b - a) / 3); };
const A = [11, 200, 300, 500, 300], B = [22, 500, 400, 600, 300], MAX = [33, 0, 0, 1600, 850];
"""


def _read(*parts: str) -> str:
    return DESK.joinpath(*parts).read_text(encoding="utf-8")


def _run(js: str):
    if not shutil.which("node"):
        pytest.skip("потрібен node")
    out = subprocess.run(["node", "-e", SETUP + js, str(DESK / "ui" / "skynet-snow.js")], capture_output=True, text=True, encoding="utf-8", timeout=60)
    assert out.returncode == 0, out.stderr
    return json.loads(out.stdout)


def test_snow_lies_on_windows_and_the_ground_only_where_they_are_seen():
    r = _run("""s.windows([A, B]); go(120); const p = s.piles.get(22);
      console.log(JSON.stringify({ a: lies(s.piles.get(11), 260, 640), b: p.parts, ground: lies(s.ground, 0, 1600), under: s.piles.get(11).parts }))""")
    assert r["a"] > 6 and r["ground"] > 18
    assert r["b"] == [[700, 1100]] and r["under"] == [[200, 700]]  # перше вікно закриває початок другого


def test_cursor_scatters_the_heap_and_it_grows_back():
    r = _run("""s.windows([A]); go(120); const p = s.piles.get(11), was = lies(p, 300, 600);
      for (let x = 280; x <= 620; x += 20) s.cursor(x, 296, .016);
      const now = lies(p, 300, 600), flying = s.loose.length; go(120);
      console.log(JSON.stringify({ was, now, flying, later: lies(p, 300, 600), left: s.loose.length }))""")
    assert r["now"] < r["was"] * .3 and r["flying"] > 10
    assert r["later"] > r["was"] * .7 and r["left"] == 0


def test_moved_window_takes_its_snow_along_and_a_closed_one_drops_it():
    r = _run("""s.windows([A]); go(120); const p = s.piles.get(11); s.windows([[11, 204, 300, 500, 300]]); const kept = lies(p, 260, 640);
      s.windows([[11, 304, 300, 500, 300]]); const shaken = lies(p, 360, 740); s.windows([]);
      console.log(JSON.stringify({ kept, shaken, loose: s.loose.length, piles: s.piles.size }))""")
    assert r["kept"] > r["shaken"] > 1 and r["loose"] > 20 and r["piles"] == 0


def test_over_a_maximized_window_snow_is_sparse_or_absent():
    r = _run("""s.windows([MAX]); go(90); const seen = s.flakes.filter((f) => f.y > 40 && f.a > .5).length, thin = s.limit(s.ground, 800), busy = s.idle;
      s.set({ amount: 'normal', over: false }); go(5);
      console.log(JSON.stringify({ seen, all: s.flakes.length, thin, busy, idle: s.idle, left: s.flakes.filter((f) => f.a > .05).length }))""")
    assert 0 < r["seen"] <= r["all"] * .32 and r["thin"] <= 9 and not r["busy"]
    assert r["idle"] and r["left"] == 0  # нічого показувати — малювання спиняється


def test_page_shell_and_settings_agree():
    shell, main, prefs = _read("src-tauri", "src", "snow.rs"), _read("src-tauri", "src", "main.rs"), _read("ui", "v2", "core", "prefs.js")
    page, app, settings = _read("ui", "snow.html"), _read("ui", "v2", "core", "snow.js"), _read("ui", "v2", "tabs", "settings.js")
    for action in ("snow_show", "snow_hide", "snow_shy"):
        assert action in app and f'"{action}"' in main
    for call in ("__snow", "__snowRest"):
        assert f"window.{call} =" in page and f"window.{call}(" in shell
    for key in ("snow", "snowAmount", "snowOver"):
        assert f"{key}:" in prefs and f"('{key}'" in settings
    assert "startSnow()" in _read("ui", "v2", "main.js")


def test_snow_takes_the_mouse_only_where_it_is_played_with_and_never_reads_other_windows():
    shell, main = _read("src-tauri", "src", "snow.rs"), _read("src-tauri", "src", "main.rs")
    assert "set_ignore_cursor_events(true)" in shell and "set_ignore_cursor_events(false)" not in shell  # вмикає лише watch_island, над прямокутниками від сторінки
    assert "(snow::LABEL, 0.0_f64)" in main and "snow::LABEL if pet::os::pressed()" in main
    assert "focusable(false)" in shell and "GetWindowText" not in shell


def test_maximized_window_does_not_count_as_a_game():
    """З панеллю завдань, що ховається сама, розгорнуте вікно накриває весь екран: сніг і маскот мають лишатися."""
    pet = _read("src-tauri", "src", "pet.rs")
    body = pet[pet.index("pub fn fullscreen(m: Rect"):]
    assert "!maximized(h)" in body[:body.index("\n    }")]
