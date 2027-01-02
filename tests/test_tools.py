from __future__ import annotations

import sys

import pytest

from skynet_core.tools import BuiltinTools, ToolBox, is_dangerous_command


@pytest.fixture
def bt(tmp_path):
    return BuiltinTools(tmp_path, command_timeout=10)


async def test_write_read_append(bt, tmp_path):
    assert "OK" in await bt.write_file("dir/x.txt", "рядок 1\n")
    await bt.write_file("dir/x.txt", "рядок 2\n", append=True)
    out = await bt.read_file("dir/x.txt")
    assert "рядок 1" in out and "рядок 2" in out
    assert "не існує" in await bt.read_file("nope.txt")


async def test_list_and_search(bt):
    await bt.write_file("src/main.py", "def hello():\n    return 1\n")
    await bt.write_file("README.md", "hi")
    await bt.write_file("node_modules/junk.py", "def hello(): pass")
    listing = await bt.list_dir(".", recursive=True)
    assert "src/" in listing and "main.py" in listing and "junk.py" not in listing
    found = await bt.search_files("*.py", contains="def hello")
    assert "main.py:1" in found and "junk" not in found
    assert "README.md" in await bt.search_files("*.md")


async def test_run_command(bt, tmp_path):
    out = await bt.run_command("echo привіт")
    assert "код виходу: 0" in out and "привіт" in out
    (tmp_path / "sub").mkdir()
    cmd = "(Get-Location).Path" if sys.platform == "win32" else "pwd"
    assert "sub" in await bt.run_command(cmd, cwd="sub")
    bad = await bt.run_command("exit 3")
    assert "код виходу: 3" in bad


async def test_run_command_timeout(bt):
    cmd = "Start-Sleep 5" if sys.platform == "win32" else "sleep 5"
    assert "зупинена" in await bt.run_command(cmd, timeout=1)


def test_dangerous_commands():
    for c in ["rm -rf /", "Remove-Item C:\\x -Recurse", "del /s *.*", "format C:", "shutdown /s", "git push --force"]:
        assert is_dangerous_command(c), c
    for c in ["dir", "ls -la", "python --version", "git status", "Get-ChildItem"]:
        assert not is_dangerous_command(c), c


async def test_permissions(bt):
    asked: list[str] = []

    async def yes(desc):
        asked.append(desc)
        return True

    ro = ToolBox("readonly")
    for t in bt.tools():
        ro.add(t)
    assert {s["function"]["name"] for s in ro.schemas()} == {"read_file", "list_dir", "search_files"}
    assert (await ro.call("write_file", {"path": "a", "content": "b"})).startswith("ВІДМОВА")

    auto = ToolBox("auto", confirm=yes)
    for t in bt.tools():
        auto.add(t)
    await auto.call("run_command", {"command": "echo hi"})
    assert asked == []  # safe command in auto mode: no question
    await auto.call("run_command", {"command": "rm -rf nothing_here_123"})
    assert len(asked) == 1  # dangerous: always asks

    ask = ToolBox("ask", confirm=yes)
    for t in bt.tools():
        ask.add(t)
    await ask.call("list_dir", {})
    assert len(asked) == 1  # reading never asks
    await ask.call("write_file", {"path": "c.txt", "content": "x"})
    assert len(asked) == 2

    assert "немає" in await auto.call("nope", {})
    assert "аргументах" in await auto.call("read_file", {"wrong": 1})
