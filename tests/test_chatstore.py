import sys

from skynet_core.chatstore import ChatStore


def test_chats_are_saved_updated_and_deleted(tmp_path):
    store = ChatStore(tmp_path / "chats.db")
    store.sync([{"id": "a", "at": 1, "msgs": [["u", "секретна фраза", 1]]}, {"id": "b", "at": 2, "msgs": []}], [])
    store.sync([{"id": "a", "at": 3, "msgs": [["u", "нова", 3]]}], ["b"])
    assert [c["id"] for c in ChatStore(tmp_path / "chats.db").all()] == ["a"]
    assert store.all()[0]["msgs"][0][1] == "нова"
    if sys.platform == "win32":
        assert "нова".encode() not in (tmp_path / "chats.db").read_bytes()


def test_window_state_round_trip(tmp_path):
    store = ChatStore(tmp_path / "chats.db")
    store.set_state({"a": "1", "b": "два"}, [])
    store.set_state({"a": "3"}, ["b"])
    assert ChatStore(tmp_path / "chats.db").state() == {"a": "3"}
