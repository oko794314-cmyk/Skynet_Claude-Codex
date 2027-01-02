"""The person's hand from the phone (skynet/tools/by_hand.py), with a pointer that only writes down what it was told."""

from __future__ import annotations

from typing import Any

import pytest

from skynet.tools.by_hand import OWN, act


class Hand:
    def __init__(self, own_from: int = 10**6, own_front: bool = False) -> None:
        self.did: list[Any] = []
        self.own_from, self.own_front = own_from, own_front

    def size(self) -> tuple[int, int, int, int]:
        return 100, 0, 1000, 500

    def own(self, at: tuple[int, int] | None = None) -> bool:
        return self.own_front if at is None else at[0] >= self.own_from

    def __getattr__(self, name: str) -> Any:
        return lambda *a: self.did.append((name, *a))


def test_places_and_buttons() -> None:
    h = Hand()
    assert act([{"k": "move", "x": .5, "y": .5}, {"k": "click", "x": .1, "y": .2, "b": "right"}, {"k": "scroll", "x": 0, "y": 0, "d": -3}], h) == ""
    assert h.did == [("move", 600, 250), ("move", 200, 100), ("button", "right", True), ("button", "right", False), ("move", 102, 2), ("wheel", -360)]
    h = Hand()
    act([{"k": "click", "x": 1, "y": 1, "n": 2}], h)
    assert h.did[0] == ("move", 1099, 499) and [d[0] for d in h.did].count("button") == 4
    h = Hand()
    act([{"k": "drag", "x": 0.1, "y": 0.1, "x2": 0.9, "y2": 0.9}], h)
    assert h.did[1] == ("button", "left", True) and h.did[-1] == ("button", "left", False) and h.did[-2] == ("move", 1000, 450)


def test_keys_text_and_sound() -> None:
    h = Hand()
    assert act([{"k": "text", "t": "Привіт"}, {"k": "key", "t": "ctrl+c"}, {"k": "media", "t": "louder"}], h) == ""
    assert h.did == [("text", "Привіт"), ("combo", "ctrl+c"), ("media", "louder")]
    assert "заблоковано" in act([{"k": "lock"}, {"k": "text", "t": "x"}], h) and h.did[-1] == ("lock",)


def test_skynet_itself_is_not_pressed_from_afar() -> None:
    """Its windows hold permissions and payments: those are answered at the computer."""
    h = Hand(own_from=800, own_front=True)
    for a in ({"k": "click", "x": .9, "y": .5}, {"k": "scroll", "x": .9, "y": .5, "d": 1}, {"k": "drag", "x": .1, "y": .1, "x2": .9, "y2": .1}, {"k": "text", "t": "так"}, {"k": "key", "t": "enter"}):
        assert act([a, {"k": "key", "t": "enter"}], h) == OWN
    assert h.did == []


@pytest.mark.parametrize("bad", [None, "x", [None], [{}], [{"k": "click"}], [{"k": "click", "x": 2, "y": 0}], [{"k": "move", "x": float("nan"), "y": 0}],
                                 [{"k": "key", "t": "win+r"}], [{"k": "media", "t": "x"}], [{"k": "scroll", "x": 0, "y": 0, "d": 999}], [{"k": "lock"}] * 41])
def test_nonsense_does_nothing(bad: Any) -> None:
    h = Hand()
    assert act(bad, h) and not [d for d in h.did if d[0] != "move"]


def test_a_button_held_from_afar_is_always_released() -> None:
    from skynet.tools import by_hand

    h = Hand(own_from=800)
    assert act([{"k": "down", "x": .1, "y": .1}, {"k": "move", "x": .5, "y": .5}, {"k": "up", "x": .5, "y": .5}], h) == ""
    assert h.did == [("move", 200, 50), ("button", "left", True), ("move", 600, 250), ("move", 600, 250), ("button", "left", False)]
    h.did.clear()
    assert act([{"k": "down", "x": .1, "y": .1}, {"k": "up", "x": .9, "y": .5}], h) == OWN  # not dropped onto Skynet: back to where it was
    assert h.did[-2:] == [("move", 200, 50), ("button", "left", False)]
    act([{"k": "down", "x": .1, "y": .1}], h)
    h.did.clear()
    by_hand.let_go(h)
    by_hand.let_go(h)
    assert h.did == [("button", "left", False)] and act([{"k": "up", "x": 0, "y": 0}], h) == "" and len(h.did) == 1
    assert act([{"k": "down", "x": .9, "y": .1}], h) == OWN and by_hand.held is None


def test_power_and_copied_text() -> None:
    from skynet.tools.by_hand import copied

    h = Hand()
    assert "вимикається" in act([{"k": "power", "t": "off"}], h) and h.did == [("power", "off")]
    assert act([{"k": "power", "t": "format"}], h) and len(h.did) == 1
    h.copied = lambda: "а" * 20_000  # type: ignore[attr-defined]
    assert len(copied(h)["clip"]) == 12_000
    h.copied = lambda: ""  # type: ignore[attr-defined]
    assert "note" in copied(h)
