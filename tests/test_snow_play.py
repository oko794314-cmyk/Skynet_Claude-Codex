"""Гра зі снігом: ліпити, кидати, катати, складати сніговика, і пет, що допомагає (skynet-snow-play.js у node)."""
import json
import shutil
import subprocess
from pathlib import Path

import pytest

UI = Path(__file__).resolve().parent.parent / "desktop" / "ui"
SETUP = """
const { Snow } = require(process.argv[1]), { Play } = require(process.argv[2]); let seed = 7;
const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const s = new Snow({ random }); s.resize(1600, 850); s.windows([]); const sent = [], p = new Play(s, { random, send: (m) => sent.push(m) });
const go = (sec) => { for (let i = 0; i < sec * 60; i++) { s.step(1 / 60); p.step(1 / 60); } }; go(90);
const drag = (from, to, sec, up = 0) => { const n = Math.round(sec * 60); for (let i = 1; i <= n; i++) { p.drag(from[0] + (to[0] - from[0]) * i / n, from[1] + (to[1] - from[1]) * i / n, 1 / 60); s.step(1 / 60); p.step(1 / 60); } };
// зліпити й накотити кулю: від a до b туди-сюди
const make = (x, way) => { p.press(x, 840); const b = p.hold.b; for (let i = 0; i < way; i++) { drag([x, 840], [x + 300, 840], .8); drag([x + 300, 840], [x, 840], .8); } go(.2); p.let(); go(1); return b; };
const put = (b, o) => { p.press(b.x, b.y); drag([b.x, b.y], [o.x, o.y - o.r - b.r - 30], .7); go(.2); p.let(); go(1.5); };
const out = (o) => console.log(JSON.stringify(o));
"""


def _run(js: str):
    if not shutil.which("node"):
        pytest.skip("потрібен node")
    out = subprocess.run(["node", "-e", SETUP + js, str(UI / "skynet-snow.js"), str(UI / "skynet-snow-play.js")], capture_output=True, text=True, encoding="utf-8", timeout=60)
    assert out.returncode == 0, out.stderr
    return json.loads(out.stdout)


def test_only_the_snow_strip_and_balls_take_the_mouse():
    r = _run("""const free = p.press(800, 500), strip = p.hits(); const b = make(300, 1); const ball = p.hits().length, grip = p.press(b.x, b.y); p.let(); go(1);
      s.windows([[5, 0, 0, 1600, 850]]); const covered = p.hits(), under = p.press(b.x, b.y); p.set(false); s.windows([]);
      out({ free, strip, ball, grip, covered, under, off: p.hits(), offPress: p.press(800, 845) })""")
    assert r["free"] is False and r["strip"] == [[0, 828, 1600, 22]]
    assert r["ball"] == 2 and r["grip"] is True
    assert r["covered"] == [] and r["under"] is False  # програма поверх снігу: кліки її
    assert r["off"] == [] and r["offPress"] is False


def test_ball_grows_while_it_rolls_and_takes_the_snow():
    r = _run("""const small = make(200, 0).r, was = s.ground.at(700); const b = make(600, 3); out({ small, r: b.r, was, now: s.ground.at(700), way: b.way })""")
    assert r["small"] < 14 and 30 < r["r"] <= 80 and r["now"] < r["was"] * .7 and r["way"] == ""


def test_thrown_snowball_hits_the_pet_or_breaks():
    r = _run("""p.hear({ type: 'at', x: 1000, y: 850, u: 15 }); p.press(400, 840); go(.1); drag([400, 780], [560, 770], .1); p.let(); const fly = p.hold === null && p.balls[0].way; go(2);
      const hit = sent.filter((m) => m.type === 'hit').length; p.press(400, 840); drag([400, 500], [250, 440], .1); p.let(); go(3); out({ fly, hit, all: sent.filter((m) => m.type === 'hit').length, left: p.balls.length })""")
    assert r["fly"] == "fly" and r["hit"] == 1 and r["all"] == 1 and r["left"] == 0


def test_pet_throws_at_the_glass_away_from_the_cursor_and_it_slides_off():
    r = _run("""s.cur = { x: 800, y: 400 }; p.hear({ type: 'throw', x: 1200, y: 750 }); const fly = p.shots.length, busy = p.busy; go(1); const q = p.splats[0], far = Math.hypot(q.x - 800, q.y - 400); go(4);
      out({ fly, busy, far, left: p.splats.length, idle: p.busy })""")
    assert r["fly"] == 1 and r["busy"] and r["far"] > 200 and r["left"] == 0 and r["idle"] is False


def test_person_builds_a_snowman_and_it_survives_a_restart():
    r = _run("""const a = make(200, 6), b = make(700, 2), c = make(1200, 1); put(b, a); put(c, b); go(3); const saved = p.save();
      const q = new Play(s, { random }); q.load(saved); out({ sizes: [a.r, b.r, c.r], tower: p.man(a).length, dress: a.dress, saved, again: q.balls.length, same: q.save() })""")
    assert r["tower"] == 3 and r["dress"] == 1, r
    assert r["again"] == 3 and r["same"] == r["saved"]


def test_a_snowman_stands_even_when_the_hand_is_quick_and_not_exact():
    """Svat: «не можу сніговика зліпити, бо ламаються кульки»."""
    r = _run("""const quick = (b, o, dx) => { p.press(b.x, b.y); drag([b.x, b.y], [o.x + dx, o.y - o.r - b.r], .12); p.let(); go(2); };
      const a = make(200, 6), b = make(700, 1), c = make(1200, 0); quick(b, a, a.r * .8); quick(c, b, -b.r * .8); out({ tower: p.man(a).length, sizes: [a.r, b.r, c.r], left: p.balls.length })""")
    assert r["tower"] == 3 and r["left"] == 3, r


def test_a_packed_ball_survives_a_drop_and_a_quick_move_but_not_many_blows():
    r = _run("""const b = make(600, 2), lift = (h) => { p.press(b.x, b.y); drag([b.x, b.y], [b.x, h], .5); go(.2); p.let(); go(2); };
      lift(450); const half = b.crack; lift(40); const high = b.crack, alive = p.balls.includes(b); p.press(b.x, b.y); drag([b.x, b.y], [b.x + 300, 840], .5); go(.2); p.let(); go(1); const healed = b.crack;
      let n = 0; while (p.balls.includes(b) && n < 9) { lift(40); n++; }
      const s1 = make(300, 0); p.press(s1.x, s1.y); drag([s1.x, s1.y], [s1.x + 60, 800], .12); p.let(); go(1); out({ half, high, alive, healed, n, small: p.balls.includes(s1) })""")
    assert r["half"] == 0 and 0 < r["high"] < 1 and r["alive"] and r["healed"] < r["high"]
    assert 2 <= r["n"] <= 4 and r["small"]


def test_three_snowballs_break_a_ball():
    r = _run("""const a = make(900, 4), left = []; for (let i = 0; i < 3; i++) { p.press(400, 840); go(.1); drag([400, 790], [560, 780], .1); p.let(); go(2); left.push([p.balls.length, a.crack]); } out(left)""")
    assert [n for n, _ in r] == [1, 1, 0], r


def test_pet_rolls_the_missing_balls_and_dresses_the_snowman():
    r = _run("""p.hear({ type: 'at', x: 1300, y: 850, u: 15 }); const a = make(500, 5); const asks = [];
      for (let i = 0; i < 40 * 60; i++) { if (i % 6 === 0) p.hear({ type: 'at', x: 1300, y: 850, u: 15 }); s.step(1 / 60); p.step(1 / 60);
        const m = sent.shift(); if (!m || m.type !== 'help') continue; asks.push(m.kind);
        if (m.kind === 'ball') { p.hear({ type: 'roll', from: m.from, ms: 3000 }); go(3.3); p.hear({ type: 'lift' }); go(1.6); } else p.hear({ type: 'dress' });
        p.hear({ type: 'done' }); }
      out({ asks, tower: p.man(a).length, dress: a.dress, r: p.man(a).map((o) => o.r) })""")
    assert r["asks"] == ["ball", "ball", "dress"] and r["tower"] == 3 and r["dress"] == 1
    assert r["r"][0] > r["r"][1] > r["r"][2]


def test_busy_pet_is_not_asked_again_at_once_and_a_taken_ball_stops_the_help():
    r = _run("""const at = () => p.hear({ type: 'at', x: 1300, y: 850, u: 15 }); at(); const a = make(500, 5); at(); go(2); const one = sent.length; p.hear({ type: 'busy' }); at(); go(4); const two = sent.length; at(); go(4.9); at(); go(4); const three = sent.length;
      p.press(a.x, a.y); go(.2); out({ one, two, three, job: p.job })""")
    assert r["one"] == r["two"] == 1 and r["three"] == 2 and r["job"] is None


def test_page_shell_pet_and_settings_agree():
    read = lambda *q: UI.joinpath(*q).read_text(encoding="utf-8")
    page, pet, brain, play = read("snow.html"), read("pet.html"), read("skynet-pet-brain.js"), read("skynet-snow-play.js")
    main = UI.parent.joinpath("src-tauri", "src", "main.rs").read_text(encoding="utf-8")
    assert 'action: "snow_hit"' in page and '"snow_hit" =>' in main and "snow::hands_off() => false" in main  # агент клацає крізь сніг
    for kind in ("throw", "roll", "lift", "dress", "busy", "done"):
        assert f'type: "{kind}"' in brain and f'm.type === "{kind}"' in play
    assert 'type: "ammo"' in pet and 'm.type === "ammo"' in play and 'data-m="snow"' in pet
    assert "snowPlay: true" in read("v2", "core", "prefs.js") and "sw('snowPlay')" in read("v2", "tabs", "settings.js") and "p.snowPlay !== false" in page


def test_palm_waits_for_summer():
    brain, app = (UI / "skynet-pet-brain.js").read_text(encoding="utf-8"), (UI / "v2" / "core" / "pet.js").read_text(encoding="utf-8")
    assert 'move === "palm" && !summer()' in brain and "[5, 6, 7].includes" in brain and "[5, 6, 7].includes" in app
    assert "movesNow()" in (UI / "v2" / "tabs" / "pet-set.js").read_text(encoding="utf-8")
