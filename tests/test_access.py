import asyncio
from pathlib import Path

import pytest

from skynet_core.access import ACCESS
from skynet_core.tools.base import ToolBox
from skynet_core.tools.builtin import BuiltinTools


@pytest.fixture
def tree(tmp_path):
    for name in ("work", "open", "secret"):
        (tmp_path / name).mkdir()
    (tmp_path / "secret" / "pass.txt").write_text("hunter2", encoding="utf-8")
    (tmp_path / "open" / "a.txt").write_text("hello", encoding="utf-8")
    ACCESS.configure(tmp_path / "data", tmp_path / "work")
    yield tmp_path
    ACCESS.configure(None, tmp_path / "work")


def box(tree: Path) -> ToolBox:
    b = ToolBox(autonomy="auto")
    for t in BuiltinTools(tree / "work").tools():
        b.add(t)
    return b


def call(b, name, **args):
    return asyncio.run(b.call(name, args))


def test_blocked_folder_is_closed_to_every_file_tool(tree):
    ACCESS.save({"mode": "all", "blocked": [str(tree / "secret")]})
    b = box(tree)
    assert "ВІДМОВА" in call(b, "read_file", path=str(tree / "secret" / "pass.txt"))
    assert "ВІДМОВА" in call(b, "read_file", path="../secret/pass.txt")
    assert "ВІДМОВА" in call(b, "write_file", path=str(tree / "secret" / "new.txt"), content="x")
    assert not (tree / "secret" / "new.txt").exists()
    assert "hello" in call(b, "read_file", path=str(tree / "open" / "a.txt"))
    listing = call(b, "search_files", path=str(tree), contains="h")
    assert "a.txt" in listing and "pass.txt" not in listing
    assert "secret" not in call(b, "list_dir", path=str(tree))


def test_only_mode_and_the_terminal(tree):
    ACCESS.save({"mode": "only", "allowed": [str(tree / "open")]})
    b = box(tree)
    assert "hello" in call(b, "read_file", path=str(tree / "open" / "a.txt"))
    assert "ВІДМОВА" in call(b, "read_file", path=str(tree / "secret" / "pass.txt"))
    assert "ВІДМОВА" in call(b, "run_command", command="echo 1")
    assert "OK" in call(b, "write_file", path="note.txt", content="x")


def test_policy_survives_a_restart_and_agent_cannot_edit_it(tree):
    ACCESS.save({"mode": "all", "blocked": [str(tree / "secret")]})
    ACCESS.configure(tree / "data", tree / "work")
    assert ACCESS.denied(tree / "secret" / "pass.txt")
    assert ACCESS.denied(tree / "data" / "access.json")
    assert ACCESS.denied(r"\\localhost\c$\x")
