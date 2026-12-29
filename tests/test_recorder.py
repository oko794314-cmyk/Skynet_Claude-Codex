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


def test_records_programs_and_shortcuts_but_no_typing():
    probe = Fake()
    rec = Recorder(probe)
    rec.start(run=False)
    probe.win = (r"C:\Apps\chrome.exe", "Пошта")
    rec.tick()
    rec.tick()  # the same window is one step
    probe.keys = {KEYS["p"], KEYS["a"], MODS["shift"][0]}  # typing, with a capital letter
    rec.tick()
    probe.keys = {MODS["ctrl"][0], KEYS["c"]}
    rec.tick()
    rec.tick()  # still held: not repeated
    probe.win = (r"C:\Apps\SkyNet.exe", "SkyNet")  # our own window is not part of the show
    probe.keys = set()
    rec.tick()
    assert [(s["kind"], s["value"]) for s in rec.stop()] == [("app", "chrome"), ("keys", "ctrl+c")]
    assert not rec.state()["active"]


@pytest.mark.parametrize("combo", ["a", "shift+a", "ctrl+", "ctrl+a+b", "ctrl+nope"])
def test_replay_refuses_plain_typing(combo):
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
