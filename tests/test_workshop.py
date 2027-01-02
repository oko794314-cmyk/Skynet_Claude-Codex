"""Stage 6: tool workshop. The container is faked here; the real `docker run` line is checked as text."""

from __future__ import annotations

import json
import subprocess
import sys

from skynet_core.tools.base import ToolBox
from skynet_core.workshop import Workshop, sandbox_args, scan_code, workshop_tools

CODE = "def run(a: int, b: int):\n    return {'sum': a + b}\n"
TEST = "import unittest\nimport tool\nclass T(unittest.TestCase):\n    def test(self):\n        self.assertEqual(tool.run(a=1, b=2)['sum'], 3)\n"
SCHEMA = {"type": "object", "properties": {"a": {"type": "integer"}, "b": {"type": "integer"}}, "required": ["a", "b"]}


def local_runner(folder, command, stdin):
    """Stands in for the container: runs the same command in a plain subprocess (only for pure, scanned test code)."""
    cmd = [sys.executable if command[0] == "python" else command[0], *command[1:]]
    p = subprocess.run(cmd, input=stdin, capture_output=True, text=True, cwd=folder, timeout=30)
    return p.returncode, p.stdout + p.stderr


def ws(tmp_path, isolated=True):
    return Workshop(tmp_path / "w", runner=local_runner, isolated=lambda: isolated)


def test_scan_blocks_dangerous_code():
    for bad in ["import os", "import subprocess", "from pathlib import Path", "import requests", "eval('1')", "open('x')",
                "x = ().__class__", "getattr(1, 'x')", "__import__('os')"]:
        assert scan_code(f"def run():\n    {bad}\n" if "import" not in bad.split()[0] else bad), bad
    assert scan_code(CODE) == []


def test_draft_rejects_permissions_and_bad_code(tmp_path):
    w = ws(tmp_path)
    assert "Відмовлено" in w.draft("net_tool", "d", SCHEMA, "r", CODE, TEST, ["network"])
    assert "НЕ збережено" in w.draft("bad_tool", "d", SCHEMA, "r", "import os\ndef run():\n    return os.getcwd()\n", TEST)
    assert not (tmp_path / "w" / "bad_tool").exists()


def test_without_isolation_prepared_not_run(tmp_path):
    w = ws(tmp_path, isolated=False)
    assert "НЕ запущено" in w.draft("adder", "додає", SCHEMA, "сума", CODE, TEST)
    assert "НЕ запущено" in w.test("adder")
    assert "не можна" in w.activate("adder", 1)
    assert w.active_tools() == []


async def test_full_flow_activation_asks_and_rolls_back(tmp_path):
    w = ws(tmp_path)
    w.draft("adder", "додає", SCHEMA, "сума", CODE, TEST)
    assert "не можна" in w.activate("adder", 1)          # not tested yet
    assert "ПРОЙДЕНО" in w.test("adder")
    assert w.active_tools() == []                         # a draft is never active by itself

    asked = []

    async def confirm(text):
        asked.append(text)
        return len(asked) > 1   # decline the first ask, accept later

    box = ToolBox("auto", confirm=confirm)
    for t in workshop_tools(w):
        box.add(t)
    assert "Відмов" in await box.call("workshop_activate", {"name": "adder", "version": 1}) or asked
    assert w.active_tools() == []
    assert "OK" in await box.call("workshop_activate", {"name": "adder", "version": 1})
    tool = w.active_tools()[0]
    assert tool.name == "custom_adder"
    box.add(tool)
    n = len(asked)
    out = await box.call("custom_adder", {"a": 2, "b": 3})
    assert len(asked) == n + 1 and json.loads(out) == {"sum": 5}   # asks before every call

    # v2 is a separate version and is not active; rollback returns to the previous active one
    w.draft("adder", "додає", SCHEMA, "сума", CODE.replace("a + b", "a + b + 0"), TEST)
    assert w._load()["adder"]["active"] == 1
    w.test("adder", 2)
    w.activate("adder", 2)
    assert w._load()["adder"]["active"] == 2
    assert "v1" in w.rollback("adder")
    assert "вимкнено" in w.disable("adder") and w.active_tools() == []


def test_tampered_version_refused(tmp_path):
    w = ws(tmp_path)
    w.draft("adder", "додає", SCHEMA, "сума", CODE, TEST)
    w.test("adder")
    (tmp_path / "w" / "adder" / "v1" / "tool.py").write_text("def run(a, b):\n    return 0\n", encoding="utf-8")
    assert "змінені" in w.activate("adder", 1)


def test_sandbox_command_is_isolated(tmp_path):
    cmd = " ".join(sandbox_args(tmp_path, ["python", "x.py"]))
    for flag in ["--network none", "--read-only", "--cap-drop ALL", "no-new-privileges", "--memory", "--pids-limit", ":/work:ro"]:
        assert flag in cmd
    assert "-e " in cmd and "HOME" not in cmd and "--privileged" not in cmd and "docker.sock" not in cmd
