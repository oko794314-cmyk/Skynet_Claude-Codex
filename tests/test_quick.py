"""The seven quick things over any window: text, files, copies, the ring, the line, PC events, a done task as a command."""

from __future__ import annotations

import time
from pathlib import Path
from typing import Iterator

import pytest
from fastapi.testclient import TestClient

from skynet_core.config import Config
from skynet_core.quick import clips, convert, events, recipe, service, text, win
from skynet_core.quick.events import State, Watch, clean_event, happened, is_app
from skynet_core.quick.win import QuickError
from skynet_core.scenarios.service import clean_scenario
from skynet_core.server import create_app
from tests.conftest import ScriptedLLM

Image = pytest.importorskip("PIL.Image")
KEY = "sk-" + "a1B2" * 10  # only looks like a key


@pytest.fixture
def client(tmp_path: Path) -> Iterator[TestClient]:
    cfg = Config(workspace=tmp_path, autonomy="auto", mcp_config=tmp_path / "none.json", max_steps=4, max_retries=1, data_dir=tmp_path / "data")
    with TestClient(create_app(cfg, llm=ScriptedLLM([]), token="", ui_dir=None)) as c:
        yield c


@pytest.fixture
def said(monkeypatch: pytest.MonkeyPatch) -> list[tuple[str, str]]:
    """What went to the model; the model answers in quotes, as models like to."""
    sent: list[tuple[str, str]] = []

    async def ask(_s, rules: str, words: str, timeout: float = 0) -> str:
        sent.append((rules, words))
        return "«Я не встиг, здам завтра.»"

    monkeypatch.setattr(text.notes, "ask", ask)
    monkeypatch.setattr(text.notes, "settings", lambda model: model)
    return sent


# ---- 1. selected text ----


def test_text_is_rewritten_and_goes_back_to_its_window(client, said, monkeypatch):
    q, pasted = client.app.state.quick, []
    monkeypatch.setattr(win, "front", lambda: {"hwnd": 7, "title": "Telegram", "app": "telegram"})
    monkeypatch.setattr(win, "grab", lambda: {"text": "я не встиг здам завтра ", "files": []})
    monkeypatch.setattr(win, "put_text", pasted.append)
    monkeypatch.setattr(win, "paste", lambda hwnd, fill: (pasted.append(hwnd), fill(), True)[-1])
    assert client.post("/quick/open/text").json() == {"ok": True}
    now = client.get("/quick/now/text").json()
    assert now["text"] == "я не встиг здам завтра " and [d["id"] for d in now["do"]] == ["fix", "shorter", "polite", "translate", "reply"]
    out = client.post("/quick/text", json={"do": "fix"}).json()["text"]
    assert out == "Я не встиг, здам завтра. "  # quotes gone, the space after the selection stays
    assert client.post("/quick/paste", json={"text": out}).json() == {"ok": True}
    assert pasted == [7, out] and q.now["hwnd"] == 7


def test_secrets_and_empty_selection_do_not_go_to_the_model(client, said):
    q = client.app.state.quick
    for words in ("", f"ключ {KEY}"):
        q.now = {"mode": "text", "hwnd": 1, "text": words}
        r = client.post("/quick/text", json={"do": "fix"})
        assert r.status_code == 400 and r.json()["detail"]["message"]
    assert client.post("/quick/text", json={"do": "own", "wish": ""}).status_code == 400
    assert said == []


# ---- 5. files ----


def _files(tmp_path: Path) -> list[str]:
    a, b = tmp_path / "фото.webp", tmp_path / "лого.png"
    Image.new("RGB", (400, 300), "#aa5533").save(a)
    Image.new("RGBA", (300, 200), (0, 0, 0, 0)).save(b)
    return [str(a), str(b)]


def test_pictures_become_jpg_and_pdf_and_originals_stay(tmp_path):
    files = _files(tmp_path)
    before = [Path(f).read_bytes() for f in files]
    first = convert.run(files[:1], "to", lambda *a: None, lambda: False)
    again = convert.run(files[:1], "to", lambda *a: None, lambda: False)
    assert [Path(p).name for p in first + again] == ["фото.jpg", "фото (2).jpg"]
    with Image.open(first[0]) as im:
        assert im.format == "JPEG" and im.size == (400, 300)
    made = convert.run(files, "pdf", lambda *a: None, lambda: False)
    assert Path(made[0]).read_bytes()[:4] == b"%PDF"
    assert [Path(f).read_bytes() for f in files] == before


def test_a_file_that_does_not_fit_is_named_and_the_rest_is_done(client, tmp_path):
    q = client.app.state.quick
    note = tmp_path / "нотатки.txt"
    note.write_text("x")
    q.now = {"mode": "files", "hwnd": 1, "files": [_files(tmp_path)[0], str(note)]}
    assert client.post("/quick/files", json={"do": "sound"}).status_code == 400  # not offered for a picture
    assert client.post("/quick/files", json={"do": "to"}).status_code == 202
    end = time.time() + 20
    while (job := client.get("/quick/files").json())["state"] == "running" and time.time() < end:
        time.sleep(0.05)
    assert job["state"] == "done" and [bool(f["out"]) for f in job["files"]] == [True, False] and job["files"][1]["err"]


def test_video_becomes_mp4_and_sound(tmp_path):
    av = pytest.importorskip("av")
    np = pytest.importorskip("numpy")
    src = tmp_path / "кліп.mkv"
    with av.open(str(src), "w") as box:
        v = box.add_stream("mpeg4", rate=10)
        v.codec_context.width, v.codec_context.height, v.codec_context.pix_fmt = 160, 120, "yuv420p"
        a = box.add_stream("pcm_s16le", rate=16000, layout="mono")
        for i in range(10):
            f = av.VideoFrame.from_ndarray(np.full((120, 160, 3), i * 20, np.uint8), "rgb24")
            f.pts = i
            box.mux(v.encode(f))
            s = av.AudioFrame.from_ndarray(np.zeros((1, 1600), np.int16), "s16", "mono")
            s.sample_rate, s.pts = 16000, i * 1600
            box.mux(a.encode(s))
        box.mux(v.encode(None))
        box.mux(a.encode(None))
    film, = convert.run([str(src)], "to", lambda *a: None, lambda: False)
    song, = convert.run([str(src)], "sound", lambda *a: None, lambda: False)
    with av.open(film) as box:
        assert film.endswith(".mp4") and box.streams.video[0].codec_context.name == "h264" and box.streams.audio
    with av.open(song) as box:
        assert song.endswith(".mp3") and not box.streams.video and abs(box.duration / 1e6 - 1) < 0.3
    with pytest.raises(convert.Stopped):
        convert.run([str(src)], "small", lambda *a: None, lambda: True)
    assert sorted(p.name for p in tmp_path.iterdir()) == ["кліп.mkv", "кліп.mp3", "кліп.mp4"]  # nothing half-made is left


# ---- 6. what was copied ----


def test_copies_search_pin_and_no_secrets():
    c = clips.Clips()
    for t in ("Київ, вул. Садова, 12", "t.me/skynet_test", "Київ, вул. Садова, 12"):
        c.add({"kind": "text", "text": t, "app": "chrome"})
    assert c.add({"kind": "text", "text": KEY}) is None
    assert [x["name"] for x in c.find()] == ["Київ, вул. Садова, 12", "t.me/skynet_test"]
    old = c.find("skynet")[0]
    c.pin(old["id"], True)
    assert c.find()[0]["id"] == old["id"]
    c.forget()
    assert [x["id"] for x in c.find()] == [old["id"]]
    for i in range(clips.MAX_ITEMS + 5):
        c.add({"kind": "text", "text": f"рядок {i}"})
    assert len(c.find(limit=999)) == clips.MAX_ITEMS + 1


# ---- 4. the ring, the settings ----


def quick(tmp_path=None, **kw):
    return service.Quick(tmp_path, kw.pop("scenarios", list), lambda _: None, **kw)


def test_settings_live_through_a_restart_and_keys_do_not_clash(client, tmp_path):
    ok = [{"on": "Ctrl+Alt+Y", "do": "text"}, {"on": "mouse:middle:hold", "do": "ring"}, {"on": "F8", "do": "captions"}]
    assert client.put("/quick/settings", json={"binds": ok, "ring": ["do:pause", "do:lock"], "hold": 280, "size": "big"}).status_code == 200
    q = quick(tmp_path / "data")
    assert [(b["on"], b["do"]) for b in q.set["binds"]] == [("ctrl+alt+y", "text"), ("mouse:middle:hold", "ring"), ("f8", "captions")]
    assert (q.set["hold"], q.set["size"]) == (280, "big")
    assert [s["name"] for s in q.ring()] == ["Пауза", "Замок"]


@pytest.mark.parametrize("on", ["y", "shift+y", "ctrl+c", "alt+f4", "mouse:left:hold", "mouse:back", "ctrl+alt+s", ""])
def test_a_button_that_would_hurt_is_refused(client, on):
    r = client.put("/quick/settings", json={"binds": [{"on": on, "do": "text"}]})
    assert r.status_code == 400 and r.json()["detail"]


def test_one_button_does_one_thing_and_only_what_exists(client):
    for binds_ in ([{"on": "f8", "do": "text"}, {"on": "F8", "do": "ask"}], [{"on": "f8", "do": "format_disk"}]):
        assert client.put("/quick/settings", json={"binds": binds_}).status_code == 400


def test_settings_of_the_first_version_are_kept(tmp_path):
    (tmp_path / "quick.json").write_text('{"keys": {"text": "ctrl+alt+y"}, "off": ["files"], "button": "back", "keep": false}', encoding="utf-8")
    now = {b["on"]: b["do"] for b in quick(tmp_path).set["binds"]}
    assert now["ctrl+alt+y"] == "text" and "files" not in now.values()
    assert now["mouse:back:hold"] == "ring" and now["mouse:forward:hold"] == "zone"


def test_the_mouse_table_goes_to_the_shell_and_is_empty_while_choosing_a_button(monkeypatch):
    sent = []
    monkeypatch.setattr(service.CONTROL, "signal", lambda e: sent.append(e))
    q = quick()
    q.start()
    assert sent[-1] == {"type": "quick-mouse", "map": "hold=170;games=0;forward:hold=ring;back:hold=fire"}
    q.pause(True)
    assert sent[-1]["map"] == "hold=170;games=0"
    q.change({"binds": [{"on": "mouse:back:click", "do": "app"}], "games": True})
    assert sent[-1]["map"] == "hold=170;games=1;back:click=fire" and q._paused is None
    q.fire("mouse:back:click")
    assert sent[-1]["type"] == "app-toggle"
    assert q.fire("mouse:middle:hold") == {"ok": False}
    q.stop()


def test_listening_is_started_from_the_menu_and_shown_as_running():
    jobs, live = [], {"captions"}
    q = quick(ears=jobs.append, running=lambda: live)
    q.press("do:captions")
    assert jobs == ["captions"]
    assert {s["id"] for s in q.ring() if s["live"]} == {"do:captions"}


def test_a_question_and_a_text_open_the_same_overlay(monkeypatch):
    sent = []
    monkeypatch.setattr(service.CONTROL, "signal", lambda e: sent.append(e))
    q = quick()
    q.press("do:zone")
    q.press("do:words")
    assert sent == [{"type": "zone-open", "mode": "ask"}, {"type": "zone-open", "mode": "text"}]


def test_the_app_leaves_the_zone_key_to_the_table(tmp_path, monkeypatch):
    """Two owners of Ctrl+Alt+Z in one process: the second was refused and the key could not be changed."""
    import asyncio

    from skynet_core import session, zone

    taken = []
    monkeypatch.setattr(zone, "start_zone_overlay", lambda *a: taken.append(a[2]))
    monkeypatch.setattr(session, "start_stop_controls", lambda cfg: None)

    async def go(channel):
        cfg = Config(workspace=tmp_path, mcp_config=tmp_path / "none.json", data_dir=tmp_path / "d", desktop=True)
        async with session.open_agent(cfg, confirm=None, channel=channel):
            pass

    asyncio.run(go("api"))
    assert taken == []
    asyncio.run(go("cli"))
    assert taken == ["ctrl+alt+z"]


def test_hotkeys_follow_the_table(monkeypatch):
    held, gone = {}, []

    def register(on, call, _id):
        held[on] = call
        return lambda: gone.append(on)

    monkeypatch.setattr(service, "register_hotkey", register)
    jobs = []
    q = quick(ears=jobs.append)
    q.start()
    held["ctrl+alt+d"]()
    assert jobs == ["dictate"]
    q.change({"binds": [{"on": "ctrl+alt+d", "do": "captions"}, {"on": "ctrl+alt+w", "do": "text"}]})
    assert "ctrl+alt+d" in gone and "ctrl+alt+c" in gone and "ctrl+alt+w" not in gone
    held["ctrl+alt+d"]()
    assert jobs == ["dictate", "captions"]
    q.stop()
    assert "ctrl+alt+w" in gone


def test_ring_marks_a_scenario_that_switches_the_pc_off():
    off = {"id": "s1", "name": "Вимкнути ПК", "nodes": [{"type": "tool:power"}]}
    q = service.Quick(None, lambda: [off], lambda _: None)
    q.set["ring"] = ["sc:s1", "do:pause", "sc:gone"]
    assert [(s["id"], s["risky"]) for s in q.ring()] == [("sc:s1", True), ("do:pause", False)]
    with pytest.raises(QuickError):
        q.press("sc:gone")


# ---- 7. the line ----


@pytest.mark.parametrize(("words", "answer"), [("Скільки буде 230 × 7?", "1 610"), ("12/5", "2.4"), ("2025-2026", ""), ("привіт", ""), ("__import__('os')", "")])
def test_the_line_counts_without_a_model(client, words, answer):
    got = client.post("/quick/count", json={"text": words}).json()["said"].replace("\u00a0", " ").replace(",", ".")
    assert got == answer or (words == "2025-2026" and got in ("", "-1"))


# ---- 3. events ----


def test_events_are_read_from_two_looks():
    was, now = State(apps=frozenset({"chrome"}), battery=21, charger=False, idle=700, wifi="Дім", phones=False), \
        State(apps=frozenset({"chrome", "cs2"}), battery=20, charger=False, idle=1, wifi="", phones=True)
    yes = [{"on": "app_open", "app": "CS2"}, {"on": "battery", "value": 20}, {"on": "back", "value": 10}, {"on": "wifi_off", "name": "дім"}, {"on": "headphones_on"}]
    assert all(happened(r, was, now) for r in yes)
    assert not any(happened(r, now, now) or happened(r, State(), now) for r in yes)  # already so at the start: not an event
    assert happened({"on": "app_close", "app": "cs2"}, now, was) and not happened({"on": "battery", "value": 20}, was, State(battery=19, charger=True))
    assert is_app("Telegram", "telegram") and not is_app("CS2", "cs2helper")


def test_event_rules_are_checked_when_saved():
    assert clean_event({"on": "battery", "value": "500", "x": 1}) == {"on": "battery", "value": 99}
    for bad in ({"on": "app_open", "app": " "}, {"on": "moon"}, {"on": "idle", "value": "багато"}, None):
        with pytest.raises(ValueError):
            clean_event(bad)


async def test_a_flapping_event_is_stopped():
    t, ran, notes = [0.0], [], []
    sc = {"id": "s", "name": "Гра", "triggers": {"events": [{"on": "charger_on"}]}}

    async def start(s, rule):
        ran.append(t[0])

    w = Watch(lambda: [sc, {**sc, "id": "off", "enabled": False}], start, notes.append, clock=lambda: t[0])
    for i in range(400):  # the plug jumps in and out every second
        t[0] = float(i * 2)
        await w.feed(State(charger=bool(i % 2)))
    assert len(ran) == events.BURST and len(notes) == 1
    assert min(b - a for a, b in zip(ran, ran[1:])) >= events.GAP_S


# ---- 2. a done task as a command ----

DID = [("find_files", {"query": "x"}, True), ("open_app", {"name": "Discord"}, True), ("open_app", {"name": "Нема"}, False), ("set_volume", {"percent": 30}, True)]


def test_only_repeatable_tasks_are_offered():
    r = recipe.Recipes()
    got = r.learn("r1", "робоче місце", DID)
    assert got == {"steps": 3, "keep": ["відкрити Discord", "гучність 30%"]}
    assert r.get("r1")["steps"] == [("open_app", {"name": "Discord"}), ("set_volume", {"percent": 30})]
    for more in (("click_at", {"x": 1, "y": 2}, True), ("press_keys", {"keys": "enter"}, True),
                 ("open_url", {"url": f"https://x.test/?token={KEY}"}, True)):
        assert r.learn("r2", "x", [*DID, more]) is None
    assert r.learn("r3", "x", DID[:1]) is None and r.get("r3") is None


def test_a_search_on_the_way_is_not_kept_and_nothing_is_promised():
    r = recipe.Recipes()
    found = ("open_url", {"url": "https://soundcloud.com/search?q=Synthwave%20Classics"}, True)
    got = r.learn("r1", "Synthwave Classics", [found, ("music", {"action": "play", "query": "Synthwave Classics"}, True)])
    assert got["keep"] == ["увімкнути Synthwave Classics"]
    assert r.learn("r2", "знайди synthwave", [found])["keep"] == ["відкрити soundcloud.com"]


def test_a_kept_command_answers_only_to_its_own_words(client, monkeypatch):
    monkeypatch.setattr("skynet.winenv.in_window", lambda: True)  # the core with the programs and the volume
    recipe.RECIPES.learn("run-7", "постав гучність 30", DID)
    got = client.post("/quick/recipes/run-7", json={"phrase": "гучність 30"}).json()
    sc = next(s for s in client.get("/scenarios").json() if s["id"] == got["id"])
    assert sc["triggers"]["phrases"] == ["гучність 30"] and sc["triggers"]["exact"] is True
    assert [n["type"] for n in sc["nodes"]][1:3] == ["tool:open_app", "tool:set_volume"]
    assert client.post("/quick/recipes/nope", json={"phrase": "x"}).status_code == 404
    match = client.app.state.quick.scenarios.__self__.match_chat  # the service itself
    assert match("Скайнет, гучність 30!")[0]["id"] == got["id"] and match("гучність 80") is None and match("гучність 30 у телефоні") is None
    again = client.post("/quick/recipes/run-7", json={"phrase": "Гучність 30"}).json()
    now = {s["id"]: s for s in client.get("/scenarios").json()}
    assert again["id"] != got["id"] and now[got["id"]]["triggers"]["phrases"] == []  # one phrase, one command: the newest


def test_exact_and_events_survive_saving():
    raw = {"name": "Гра", "nodes": [{"id": "a", "type": "start", "x": 0, "y": 0, "params": {}}], "edges": [],
           "triggers": {"phrases": ["гра"], "exact": True, "events": [{"on": "app_open", "app": "CS2"}]}}
    t = clean_scenario(raw)["triggers"]
    assert t["exact"] is True and t["events"] == [{"on": "app_open", "app": "CS2"}]


# ---- own actions, scenarios on buttons ----

OWN = {"id": "m1", "name": "Мут", "icon": "mic", "color": "#8fc1e3", "kind": "keys", "value": "Ctrl + Shift + M", "menu": True, "pet": True}


def told(monkeypatch: pytest.MonkeyPatch) -> list[tuple[str, dict]]:
    from skynet.tools import appctl

    out: list[tuple[str, dict]] = []
    monkeypatch.setattr(appctl, "tell", lambda kind, data: out.append((kind, data)))
    return out


def test_own_actions_are_checked_saved_and_done(client, monkeypatch):
    q, news, pressed = client.app.state.quick, told(monkeypatch), []
    bad = [{"value": ""}, {"kind": "keys", "value": "ctrl+ї"}, {"kind": "pet", "value": "fly"}, {"kind": "sound", "value": "file:../x.mp3"}, {"kind": "run"}, {"id": "../x"}]
    for change in bad:
        assert client.put("/quick/settings", json={"mine": [{**OWN, **change}]}).status_code == 400
    s = client.put("/quick/settings", json={"mine": [OWN, {**OWN, "id": "m2", "name": "Танець", "kind": "pet", "value": "dance", "color": "red;}", "icon": "<b>"}],
                                            "binds": [{"on": "f9", "do": "my:m1"}, {"on": "f8", "do": "ring"}]}).json()
    assert s["mine"][0]["value"] == "ctrl+shift+m" and s["mine"][1]["icon"] == "star" and s["mine"][1]["color"].startswith("#")
    pages = client.get("/quick/now/ring").json()["pages"]
    assert [p["name"] for p in pages] == ["Дії", "Сценарії", "Моє"] and [x["id"] for x in pages[2]["slots"]] == ["my:m1", "my:m2"]
    assert pages[2]["slots"][0]["key"] == "f9"
    monkeypatch.setattr(service.mine, "press_keys", pressed.append)
    q.fire("f9")
    assert client.post("/quick/press", json={"do": "my:m2"}).json() == {"ok": True}
    assert pressed == ["ctrl+shift+m"] and news == [("quick.pet", {"move": "celebrate"}), ("quick.pet", {"move": "dance"})]
    assert service.Quick(q.path.parent, list, print).set["mine"] == q.set["mine"]  # after a restart
    s = client.put("/quick/settings", json={"mine": s["mine"][1:]}).json()  # its button goes with it
    assert [b["do"] for b in s["binds"]] == ["ring"]
    assert client.post("/quick/press", json={"do": "my:m1"}).status_code == 400


def test_open_knows_a_site_a_folder_and_a_program():
    from skynet_core.quick.mine import keys_vk, target

    assert [target(v)[0] for v in ("discord.com", "https://a.b/c?d=1", "steam://run/730", "C:\\Games\\x.exe", "завантаження", "Discord", "setup.exe", "Counter-Strike 2")] == \
        ["link", "link", "link", "path", "path", "app", "app", "app"]
    assert target("youtube.com/feed")[1] == "https://youtube.com/feed"
    assert target("javascript:alert(1)")[0] == "app" and target("file:///c:/x")[0] == "app"
    assert keys_vk("ctrl+shift+f12") == [0x11, 0x10, 0x7B]


def test_own_sound_is_kept_and_served(client):
    assert client.post("/quick/sounds?name=a.exe", content=b"x").status_code == 400
    value = client.post("/quick/sounds?name=Бум.MP3", content=b"ID3abc").json()["sound"]
    assert client.put("/quick/settings", json={"mine": [{**OWN, "kind": "sound", "value": value}]}).status_code == 200
    r = client.get(f"/quick/sounds/{value[5:]}")
    assert r.content == b"ID3abc" and r.headers["content-type"] == "audio/mpeg"
    assert client.get("/quick/sounds/..%2Fquick.json").status_code in (400, 404)


def test_scenario_button_asks_shows_its_step_and_stops(client, monkeypatch):
    q, news, notes = client.app.state.quick, told(monkeypatch), []
    monkeypatch.setattr(service.CONTROL, "signal", lambda s: notes.append(s.get("text")))
    raw = {"name": "Мій старт", "nodes": [{"id": "a", "type": "start"}, {"id": "b", "type": "wait", "name": "Чекаю", "params": {"seconds": 30}}, {"id": "c", "type": "wait", "params": {"seconds": 1}}],
           "edges": [{"from": "a", "to": "b"}, {"from": "b", "to": "c"}]}
    sid = client.post("/scenarios", json=raw).json()["id"]
    s = client.put("/quick/settings", json={"flows": {sid: {"icon": "briefcase", "sure": True}, "gone": {"menu": False}}, "binds": [{"on": "f8", "do": f"sc:{sid}"}]}).json()
    f = next(x for x in s["flows"] if x["id"] == sid)
    assert (f["icon"], f["sure"], f["menu"], f["live"], len(f["steps"])) == ("briefcase", True, True, False, 2) and "gone" not in q.set["flows"]
    q.fire("f8")
    assert news == [] and "Натисни ще раз" in notes[-1]
    q.fire("f8")
    assert news == [("quick.run", {"id": sid})]
    run = client.post(f"/scenarios/{sid}/run", json={"text": ""}).json()["run_id"]
    for _ in range(100):
        live = client.get("/quick/live").json()["live"]
        if live and live["at"]:
            break
        time.sleep(0.02)
    assert (live["id"], live["name"], live["at"], live["total"]) == (f"sc:{sid}", "Чекаю", 1, 2)
    slot = next(x for x in q.pages()[1]["slots"] if x["id"] == f"sc:{sid}")
    assert slot["live"] and slot["risky"]
    client.put("/quick/settings", json={"flows": {sid: {"twice": False}}})
    q.fire("f8")
    assert "уже виконується" in notes[-1] and q.set["flows"][sid]["icon"] == "briefcase"  # the rest of its look stays
    client.put("/quick/settings", json={"flows": {sid: {"twice": True}}})
    q.fire("f8")
    for _ in range(100):
        if client.get(f"/runs/{run}").json()["status"] != "running":
            break
        time.sleep(0.02)
    assert client.get(f"/runs/{run}").json()["status"] == "cancelled" and client.get("/quick/live").json()["live"] is None
    assert news == [("quick.run", {"id": sid})]


# ---- the menu is arranged in the settings ----


def _page(s: dict, page: str) -> list[str]:
    return [x["id"] for x in next(p for p in s["pages"] if p["id"] == page)["slots"]]


def test_pages_of_the_menu_are_arranged_without_deleting_anything(client):
    own = [{"id": f"m{i}", "name": f"Дія {i}", "icon": "star", "color": "#f0b486", "kind": "type", "value": "а", "menu": True, "pet": False} for i in range(1, 4)]
    assert _page(client.put("/quick/settings", json={"mine": own}).json(), "my") == ["my:m1", "my:m2", "my:m3"]
    s = client.put("/quick/settings", json={"pages": {"my": ["my:m3", "my:m1"]}}).json()
    assert _page(s, "my") == ["my:m3", "my:m1"]
    assert [d["id"] for d in s["mine"]] == ["m1", "m2", "m3"] and not s["mine"][1]["menu"]
    s = client.put("/quick/settings", json={"pages": {"my": ["my:m3", "my:m2", "my:m1"]}}).json()
    assert _page(s, "my") == ["my:m3", "my:m2", "my:m1"]
    assert _page(client.put("/quick/settings", json={"pages": {"my": []}}).json(), "my") == []
    assert client.put("/quick/settings", json={"pages": {"do": []}}).status_code == 400


def test_a_scenario_leaves_the_menu_and_stays_a_scenario(client):
    q = client.app.state.quick
    q.scenarios = lambda: [{"id": 1, "name": "Граю", "nodes": []}, {"id": 2, "name": "Вчуся", "nodes": []}]
    s = client.put("/quick/settings", json={"pages": {"sc": ["sc:2"]}}).json()
    assert _page(s, "sc") == ["sc:2"] and [f["id"] for f in s["flows"]] == ["1", "2"]
    q.set = q._load()  # as after a restart
    assert [x["id"] for x in q.pages()[1]["slots"]] == ["sc:2"]


def test_wrong_layout_is_put_right():
    assert text.other_layout("ghbdsn? zr cghfdb") == "привіт, як справи"
    assert text.other_layout("руддщ") == "hello"


def test_new_buttons_take_the_selection(client, monkeypatch):
    from skynet.tools import appctl

    q, told, put = client.app.state.quick, [], []
    monkeypatch.setattr(win, "front", lambda: {"hwnd": 7, "title": "", "app": "telegram"})
    monkeypatch.setattr(win, "grab", lambda: {"text": "ghbdsn", "files": []})
    monkeypatch.setattr(win, "put_text", put.append)
    monkeypatch.setattr(win, "paste", lambda hwnd, fill: (fill(), True)[-1])
    monkeypatch.setattr(appctl, "tell", lambda kind, data: told.append((kind, data)))
    q.act("layout"), q.act("save"), q.act("read"), q.act("focus")
    assert put == ["привіт"]
    assert told == [("quick.save", {"text": "ghbdsn"}), ("quick.read", {"text": "ghbdsn"}), ("act", {"kind": "timer", "value": 25})]
    monkeypatch.setattr(win, "grab", lambda: {"text": " ", "files": []})
    with pytest.raises(QuickError):
        q.act("save")
