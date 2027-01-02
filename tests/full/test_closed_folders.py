"""A folder closed in Settings is closed for the chat's core too: files, search, terminal, downloads, plain commands."""
import asyncio
from pathlib import Path

import pytest

import skynet.agent as A
from skynet.tools import base, files
from skynet_core.access import ACCESS, Access


@pytest.fixture
def home(tmp_path, monkeypatch):
    monkeypatch.setenv("HOME", str(tmp_path))
    monkeypatch.setenv("USERPROFILE", str(tmp_path))
    monkeypatch.setenv("SKYNET_HOME", str(tmp_path / "core"))
    for n in ("Downloads", "Documents", "Pictures", "Desktop"):
        (tmp_path / n).mkdir()
    (tmp_path / "Downloads" / "sub").mkdir()
    (tmp_path / "Downloads" / "sub" / "таємне.txt").write_text("гроші під килимом", "utf-8")
    (tmp_path / "Documents" / "звичне.txt").write_text("гроші в банку", "utf-8")
    before = dict(ACCESS.__dict__)
    ACCESS.configure(tmp_path / "data", tmp_path / "SkynetWorkspace")
    ACCESS.workspace.mkdir()
    ACCESS.save({"mode": "all", "allowed": [], "blocked": [str(tmp_path / "Downloads")], "terminal": True})
    yield tmp_path
    ACCESS.__dict__.clear()
    ACCESS.__dict__.update(before)


def call(name, trusted=True, **args):
    """Through the agent itself, as the model's call goes. A permission card would hang: none may be shown."""
    events = []

    async def emit(e):
        events.append(e)
        assert e["type"] != "approve", "asked the person about a closed folder"

    async def go():
        a = A.Agent()
        a.did, a._asked, a._deadline = [], "", 10**12
        return await a.call_tool(name, args, base.Context(cfg={}), emit, trusted=trusted)

    base.STOP.clear()
    return asyncio.run(go()), events[-1]


CLOSED = [
    ("list_folder", {"folder": "Завантаження"}), ("list_folder", {"folder": "~/Downloads"}),
    ("list_folder", {"folder": "Downloads/sub"}), ("list_folder", {"folder": "~/Documents/../Downloads"}),
    ("open_path", {"path": "завантаження"}), ("read_file", {"path": "Завантаження/sub/таємне.txt"}),
    ("find_files", {"query": "таємне", "folder": "Downloads"}), ("file_info", {"path": "~/Downloads"}),
    ("write_file", {"path": "~/Downloads/a.txt", "text": "x"}), ("make_folder", {"path": "~/Downloads/new"}),
    ("copy_path", {"source": "~/Downloads/sub", "destination": "~/Documents"}),
    ("copy_path", {"source": "~/Documents/звичне.txt", "destination": "Завантаження"}),
    ("move_path", {"source": "~/Downloads/sub/таємне.txt", "destination": "~/Documents"}),
    ("delete_path", {"path": "~/Downloads/sub"}), ("zip_files", {"paths": ["~/Documents", "~/Downloads"]}),
    ("zip_files", {"paths": ["~"]}), ("copy_path", {"source": "~", "destination": "/tmp/all"}),
    ("unzip_file", {"path": "~/Downloads/a.zip"}), ("largest_files", {"folder": "Downloads"}),
    ("download_file", {"url": "https://example.com/a.zip"}), ("edit_spreadsheet", {"path": "~/Downloads/a.xlsx", "cells": {}}),
    ("show_picture", {"source": "~/Downloads/a.png"}), ("watch_video", {"source": "~/Downloads/a.mp4"}),
    ("summarize_media", {"source": "~/Downloads/a.mp3"}), ("type_text", {"window": "Провідник", "text": "~/Downloads"}),
    ("type_text", {"window": "Виконати", "text": "shell:downloads"}), ("run_command", {"command": "ls", "folder": "Downloads"}),
]


@pytest.mark.parametrize("name,args", CLOSED)
@pytest.mark.parametrize("trusted", [True, False])
def test_every_tool_stops_at_a_closed_folder(home, name, args, trusted):
    out, end = call(name, trusted, **args)
    assert str(out).startswith("НЕ виконано"), out
    assert end["status"] == "refused"
    assert (home / "Downloads" / "sub" / "таємне.txt").exists() and len(list((home / "Downloads").iterdir())) == 1


def test_a_file_url_and_a_link_through_another_folder(home):
    assert str(call("open_url", url=f"file://{home}/Downloads")[0]).startswith("НЕ виконано")
    (home / "Documents" / "ярлик").symlink_to(home / "Downloads")
    assert str(call("list_folder", folder="~/Documents/ярлик")[0]).startswith("НЕ виконано")


def test_search_walks_around_it(home):
    for args in ({"query": "таємне"}, {"text": "гроші"}, {"text": "гроші", "folder": "~"}, {"query": "таємне", "folder": "~"}):
        assert "таємне.txt" not in call("find_files", **args)[0]
    assert "звичне.txt" in call("find_files", text="гроші")[0]
    assert "таємне" not in call("largest_files", folder="~")[0]


def test_what_is_open_still_works(home):
    assert "гроші в банку" in call("read_file", path="Документи/звичне.txt")[0]
    assert "записано" in call("write_file", path="~/Desktop/a.txt", text="Завантаження")[0]
    out, _ = call("run_command", command="echo привіт")
    assert "привіт" in out


TERMINAL = [
    "ls ~/Downloads", r"dir %USERPROFILE%\Downloads", "cd ~; dir Downloads", "Get-ChildItem $env:USERPROFILE\\Downloads",
    "cd ~; ls Down*", "ls ~/D?wnloads", "ls $HOME/\"Down\"loads", "Get-ChildItem ~ -Recurse", "find ~", "dir ~ /s", "ls ~/*",
    "ls ~/*/*", "cd ../; ls -R; tree", "explorer shell:Downloads", "cd ~; dir DOWNLO~1", "cd ~; ls Завантаження",
    "powershell -enc ZABpAHIAIABEAG8AdwBuAGwAbwBhAGQAcwA=", "cp -r ~ /tmp/x", "Compress-Archive ~ a.zip",
    "iex ('di' + 'r')", "cat {home}/Downloads/sub/таємне.txt",
]


@pytest.mark.parametrize("cmd", TERMINAL)
def test_terminal_names_it_another_way(home, cmd):
    out, _ = call("run_command", command=cmd.replace("{home}", str(home)))
    assert str(out).startswith("НЕ виконано"), out


@pytest.mark.parametrize("cmd", ["Get-Process | Select-Object *", "ipconfig /all", "git status", "ping example.com", "ls ~/Documents",
                                 "Get-ChildItem ~/Documents -Recurse", "tasklist /fo csv", "python --version", "pip download x", "curl -I https://example.com/a"])
def test_ordinary_commands_pass(home, cmd):
    assert ACCESS.command(cmd) is None


def test_terminal_is_off_without_the_switch(home):
    ACCESS.save({**ACCESS.state(), "terminal": False})
    assert "термінал" in call("run_command", command="echo 1")[0]


def test_only_the_chosen_folders(home):
    ACCESS.save({"mode": "only", "allowed": [str(home / "Desktop")], "blocked": []})
    assert str(call("list_folder", folder="Завантаження")[0]).startswith("НЕ виконано")
    assert not str(call("list_folder", folder="Desktop")[0]).startswith("НЕ")
    assert "записано" in call("write_file", path="звіт.txt", text="1")[0]  # its own folder


def test_new_documents_when_documents_are_closed(home):
    ACCESS.save({"mode": "all", "allowed": [], "blocked": [str(home / "Documents")]})
    assert files.work_dir() == ACCESS.workspace
    assert "записано" in call("write_file", path="звіт.txt", text="1")[0] and (ACCESS.workspace / "звіт.txt").exists()
    assert str(call("note", action="list")[0]).startswith("НЕ виконано")


def test_scenarios_and_protocols_go_through_the_gate(home):
    with pytest.raises(base.Closed):
        asyncio.run(base.run(base.REGISTRY["list_folder"], {"folder": "Downloads"}, base.Context(cfg={})))


def test_the_agent_knows_and_the_setting_survives_a_restart(home):
    assert str(home / "Downloads") in A.system_prompt({})
    again = Access().configure(home / "data", home / "SkynetWorkspace")
    assert again.denied(home / "Downloads" / "sub")


@pytest.mark.parametrize("title,shut", [
    ("Завантаження – Провідник", True), ("Downloads - File Explorer", True), ("Downloads", True), ("Загрузки", True),
    ("Downloads and 2 more tabs - File Explorer", True), ("Завантаження та ще 1 вкладка – Провідник файлів", True),
    ("Downloads - Google Chrome", False), ("Документи – Провідник", False), ("Як прискорити завантаження", False), ("", False)])
def test_explorer_window(home, title, shut):
    assert ACCESS.window(title) is shut
