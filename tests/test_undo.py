import pytest

from skynet_core.tools.builtin import BuiltinTools
from skynet_core.undo import UNDO


@pytest.fixture
def tools(tmp_path):
    UNDO.configure(tmp_path / "data")
    yield BuiltinTools(tmp_path / "ws")
    UNDO.configure(None)


def key_of(result: str) -> str:
    return result.partition(" ⟲")[2]


async def test_overwritten_file_returns_to_old_text(tools, tmp_path):
    f = tmp_path / "ws" / "a.txt"
    await tools.write_file("a.txt", "one")
    key = key_of(await tools.write_file("a.txt", "two"))
    UNDO.restore(key)
    assert f.read_text(encoding="utf-8") == "one"
    with pytest.raises(ValueError):
        UNDO.restore(key)


async def test_new_file_is_moved_aside_not_deleted(tools, tmp_path):
    key = key_of(await tools.write_file("b.txt", "new"))
    UNDO.restore(key)
    assert not (tmp_path / "ws" / "b.txt").exists()
    assert (tmp_path / "data" / "undo" / f"{key}.removed").read_text(encoding="utf-8") == "new"


async def test_later_changes_are_never_overwritten(tools, tmp_path):
    key = key_of(await tools.write_file("c.txt", "agent"))
    (tmp_path / "ws" / "c.txt").write_text("mine", encoding="utf-8")
    with pytest.raises(ValueError):
        UNDO.restore(key)
    assert (tmp_path / "ws" / "c.txt").read_text(encoding="utf-8") == "mine"


def test_bad_key_is_refused(tools):
    with pytest.raises(ValueError):
        UNDO.restore("../x")
