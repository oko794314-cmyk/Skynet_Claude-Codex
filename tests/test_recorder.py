import json
import time

import pytest

from skynet_core.recorder import KEYS, MODS, Recorder, press


class Fake:
    def __init__(self) -> None:
        self.win = ("", "")
        self.keys: set[int] = set()
        self.already: set[str] = set()
        self.at = (10, 20)
        self.shell = False
        self.password: bool | None = False

    def char(self, vk, shift, altgr):
        text = chr(vk) if vk == 0x20 or chr(vk).isalnum() and vk < 0x5B else ""
        return text if shift else text.lower()

    def secret(self):
        return self.password

    def window(self):
        return self.win

    def down(self, vk):
        return vk in self.keys

    def opened(self):
        return self.already


    def cursor(self):
        return self.at

    def under(self):
        if self.shell:
            return "screen", "на екрані", 0, 0
        from pathlib import PureWindowsPath

        from skynet_core.recorder import FRAME, identity

        path, title = self.win
        stem = PureWindowsPath(path).stem
        if "skynet" in f"{stem} {title}".lower() or "keepass" in stem.lower():
            return "", "", 0, 0
        return (identity(stem, title), title, 0, 0) if stem.lower() == FRAME else (stem, stem, 0, 0)


def test_records_programs_typing_and_shortcuts():
    probe = Fake()
    rec = Recorder(probe)
    rec.start(run=False)
    rec.check()
    probe.win = (r"C:\Apps\chrome.exe", "Пошта")
    rec.tick()
    rec.tick()  # the same window is one step
    probe.keys = {KEYS["p"], MODS["shift"][0]}  # typing, with a capital letter
    rec.tick()
    probe.keys = {KEYS["a"]}
    rec.tick()
    probe.keys = {MODS["ctrl"][0], KEYS["c"]}
    rec.tick()
    rec.tick()  # still held: not repeated
    probe.win = (r"C:\Apps\SkyNet.exe", "SkyNet")  # our own window is not part of the show
    probe.keys = set()
    rec.tick()
    assert [(s["kind"], s["value"]) for s in rec.stop()] == [("app", "chrome"), ("type", "Pa"), ("keys", "ctrl+c")]
    assert not rec.state()["active"]


@pytest.mark.parametrize("combo", ["", "shift", "ctrl+", "ctrl+a+b", "ctrl+nope"])
def test_replay_refuses_what_is_not_a_key(combo):
    with pytest.raises(ValueError):
        press(combo)


def test_already_open_programs_are_not_recorded_but_clicks_and_drags_are():
    probe = Fake()
    probe.already = {"telegram"}
    rec = Recorder(probe)
    rec.start(run=False)
    probe.win = (r"C:\Apps\Telegram.exe", "Чат")  # was open before: switching to it is not «opened»
    rec.tick()
    for _ in range(2):  # a double click
        probe.keys = {0x01}
        rec.tick()
        probe.keys = set()
        rec.tick()
    time.sleep(0.5)
    probe.keys = {0x01}
    rec.tick()
    probe.at = (200, 220)
    rec.tick()
    probe.keys = set()
    rec.tick()
    probe.keys = {KEYS["enter"]}
    rec.tick()
    steps = rec.stop()
    assert [s["kind"] for s in steps] == ["click", "drag", "keys"]
    assert json.loads(steps[0]["value"]) == {"app": "Telegram", "x": 10, "y": 20, "button": "left", "double": True}
    assert json.loads(steps[1]["value"])["x2"] == 200


def test_nothing_is_recorded_from_a_private_window():
    probe = Fake()
    rec = Recorder(probe)
    rec.start(run=False)
    probe.win = (r"C:\Apps\KeePass.exe", "KeePass")
    probe.keys = {0x01}
    rec.tick()
    probe.keys = set()
    rec.tick()
    assert rec.stop() == []


def test_a_store_program_is_known_by_its_window_title():
    probe = Fake()
    rec = Recorder(probe)
    rec.start(run=False)
    probe.win = (r"C:\Windows\System32\ApplicationFrameHost.exe", "Калькулятор")
    rec.tick()
    probe.keys = {0x01}
    rec.tick()
    probe.keys = set()
    rec.tick()
    steps = rec.stop()
    assert [(s["kind"], s["value"]) for s in steps[:1]] == [("app", "Калькулятор")]
    assert json.loads(steps[1]["value"])["app"] == "store:калькулятор"


def test_a_recorded_show_can_be_saved_as_a_scenario(tmp_path):
    from skynet_core.scenarios.runner import JsonList
    from skynet_core.scenarios.service import ScenarioService

    service = ScenarioService(JsonList(tmp_path / "s.json"), JsonList(tmp_path / "h.json"))
    nodes = [{"id": "n0", "type": "start"}, {"id": "n1", "type": "act:app", "params": {"value": "Калькулятор"}},
             {"id": "n2", "type": "wait", "params": {"seconds": 3}},
             {"id": "n3", "type": "act:click", "params": {"value": json.dumps({"app": "store:калькулятор", "x": 1, "y": 2})}}]
    saved = service.save({"name": "Показав", "nodes": nodes, "edges": []})
    assert [n["type"] for n in saved["nodes"]] == ["start", "act:app", "wait", "act:click"]


def test_the_window_draft_id_is_not_kept(tmp_path):
    from skynet_core.scenarios.runner import JsonList
    from skynet_core.scenarios.service import ScenarioService

    store = JsonList(tmp_path / "s.json")
    service = ScenarioService(store, JsonList(tmp_path / "h.json"))
    saved = service.save({"id": "newabc", "name": "Показав", "nodes": [{"id": "n0", "type": "start"}], "edges": []})
    assert not saved["id"].startswith("new")
    store.save([{**saved, "id": "newold"}])
    assert not ScenarioService(store, JsonList(tmp_path / "h.json")).list()[0]["id"].startswith("new")


def test_a_recorded_click_runs_only_for_the_person(monkeypatch):
    import asyncio

    from skynet_core import recorder
    from skynet_core.scenarios.engine import Env, ScenarioEngine

    done: list[object] = []
    monkeypatch.setattr(recorder, "replay", done.append)
    step = {"app": "store:калькулятор", "x": 1, "y": 2}
    scn = {"author": "user", "nodes": [{"id": "n0", "type": "start"}, {"id": "n1", "type": "act:click", "params": {"value": json.dumps(step)}}],
           "edges": [{"id": "e", "from": "n0", "port": "out", "to": "n1"}]}

    async def call_tool(*_):
        raise AssertionError("no tool is needed")

    res = asyncio.run(ScenarioEngine(Env(call_tool=call_tool)).run(scn))
    assert res.ok and done == [step]
    res = asyncio.run(ScenarioEngine(Env(call_tool=call_tool)).run({**scn, "author": "agent"}))
    assert not res.ok and done == [step]


def test_clicks_on_the_screen_are_kept_but_not_those_that_open_a_program():
    probe = Fake()
    rec = Recorder(probe)
    rec.start(run=False)

    def click():
        probe.keys = {0x01}
        rec.tick()
        probe.keys = set()
        rec.tick()

    probe.shell = True
    click()  # an icon on the desktop that opens nothing new
    time.sleep(0.01)
    rec.steps[0]["at"] -= 60
    probe.at = (500, 1060)
    click()  # the taskbar...
    probe.shell = False
    probe.win = (r"C:\Apps\chrome.exe", "Пошта")
    rec.tick()  # ...opens the browser
    steps = rec.stop()
    assert [s["kind"] for s in steps] == ["click", "app"]
    assert json.loads(steps[0]["value"]) == {"app": "screen", "x": 10, "y": 20, "button": "left"}


def typing(rec, probe, *keys):
    for k in keys:
        probe.keys = {KEYS[k]} if isinstance(k, str) else set(k)
        rec.tick()
        probe.keys = set()
        rec.tick()


def started(win=(r"C:\Apps\Notepad.exe", "Нотатка")):
    probe = Fake()
    probe.already = {"notepad"}
    probe.win = win
    rec = Recorder(probe)
    rec.start(run=False)
    rec.check()
    return rec, probe


def test_typed_text_is_one_step_and_backspace_corrects_it():
    rec, probe = started()
    typing(rec, probe, "h", "e", "y", "backspace", "space", "2", "enter", "down", "down", "down", "backspace")
    steps = rec.stop()
    assert [(s["kind"], s["value"], s.get("times", 1)) for s in steps] == [
        ("type", "he 2", 1), ("keys", "enter", 1), ("keys", "down", 3), ("keys", "backspace", 1)]
    assert {s["app"] for s in steps} == {"notepad"} and not any(k.startswith("_") for s in steps for k in s)


@pytest.mark.parametrize("when", ["before", "during", "after", "unknown"])
def test_a_password_is_never_kept(when):
    rec, probe = started()
    if when == "unknown":
        probe.password = None  # Windows does not answer
    if when in ("before", "after"):
        probe.password = True
        rec.check()
    typing(rec, probe, "s", "e")
    if when == "during":
        probe.password = True
    if when == "after":  # the cursor has already left the field when the question is asked
        probe.password = False
    assert "se" not in str(rec.state())
    rec.check()
    typing(rec, probe, "c")
    probe.password = None if when == "unknown" else False
    steps = rec.stop()
    assert [(s["kind"], s["value"]) for s in steps] == [("secret", "")]
    assert "'s'" not in str(rec.steps)


def test_a_key_held_down_is_kept_with_its_time(monkeypatch):
    from skynet_core import recorder

    rec, probe = started()
    clock = [time.time()]
    monkeypatch.setattr(recorder.time, "time", lambda: clock[0])
    typing(rec, probe, "a")
    for key in ("w", "left"):
        probe.keys = {KEYS[key]}
        rec.tick()
        clock[0] += 0.1
        rec.check()
        clock[0] += 1.9
        probe.keys = set()
        rec.tick()
    typing(rec, probe, "b")
    clock[0] += 0.1
    assert [(s["kind"], s["value"], s.get("hold")) for s in rec.stop()] == [("type", "a", None), ("keys", "w", 2.0), ("keys", "left", 2.0), ("type", "b", None)]


def test_a_program_found_in_the_start_menu_is_only_opened():
    rec, probe = started()
    typing(rec, probe, "x", [MODS["win"][0]])
    probe.win = (r"C:\Windows\SearchHost.exe", "Пошук")
    typing(rec, probe, "c", "a", "l", "enter")
    probe.win = (r"C:\Apps\Calc.exe", "Калькулятор")
    rec.tick()
    probe.win = (r"C:\Windows\explorer.exe", "Виконати")
    typing(rec, probe, [MODS["win"][0], KEYS["r"]], "c", "m", "d", "enter")
    probe.win = (r"C:\Windows\cmd.exe", "cmd")
    rec.tick()
    assert [(s["kind"], s["value"]) for s in rec.stop()] == [("type", "x"), ("app", "Calc"), ("app", "cmd")]


def test_recorded_typing_runs_only_for_the_person(monkeypatch):
    import asyncio

    from skynet_core import recorder
    from skynet_core.scenarios.engine import Env, ScenarioEngine

    done: list[object] = []
    monkeypatch.setattr(recorder, "write", lambda *a: done.append(a))
    monkeypatch.setattr(recorder, "press", lambda *a: done.append(a))
    scn = {"nodes": [{"id": "n0", "type": "start"}, {"id": "n1", "type": "act:type", "params": {"value": "привіт", "app": "notepad"}},
                     {"id": "n2", "type": "act:keys", "params": {"value": "w", "app": "game", "hold": 2.5}}],
           "edges": [{"id": "e", "from": "n0", "port": "out", "to": "n1"}, {"id": "f", "from": "n1", "port": "out", "to": "n2"}]}
    assert not asyncio.run(ScenarioEngine(Env(call_tool=None)).run({**scn, "author": "agent"})).ok and not done
    assert asyncio.run(ScenarioEngine(Env(call_tool=None)).run({**scn, "author": "user"})).ok
    assert done == [("привіт", "notepad"), ("w", "game", 2.5, 1)]
