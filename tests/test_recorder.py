import pytest

from skynet_core.recorder import KEYS, MODS, Recorder, press


class Fake:
    def __init__(self) -> None:
        self.win = ("", "")
        self.keys: set[int] = set()

    def window(self):
        return self.win

    def down(self, vk):
        return vk in self.keys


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
