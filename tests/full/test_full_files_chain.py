"""Step 1 of the plan: find the right file by what is inside, read it, say which one, learn from a correction."""
from __future__ import annotations

import os
import time

import pytest
from test_full_core import FakeModel

from skynet import agent as agent_mod
from skynet import runguard, vault
from skynet.tools import files


@pytest.fixture(autouse=True)
def _home(monkeypatch, tmp_path):
    monkeypatch.setenv("SKYNET_HOME", str(tmp_path / "home"))
    monkeypatch.setattr(agent_mod.health, "battery_too_low", lambda cfg: False)


def docs(tmp_path):
    import docx
    import openpyxl

    d = tmp_path / "docs"
    d.mkdir()
    w = docx.Document()
    w.add_paragraph("Договір оренди приміщення. Орендна плата 12000 гривень.")
    w.save(d / "scan_17.docx")
    x = openpyxl.Workbook()
    x.active.append(["клієнт", "борг"])
    x.active.append(["Петренко", 4500])
    x.save(d / "Звіт.xlsx")
    (d / "нотатки.txt").write_text("купити молоко", "utf-8")
    (d / "стара оренда.txt").write_text("колись питали про оренду", "utf-8")
    os.utime(d / "стара оренда.txt", (time.time() - 10 ** 7,) * 2)
    return d


def test_search_inside_documents(tmp_path):
    d = docs(tmp_path)
    out = files.find_files(text="орендна плата", folder=str(d))
    assert "scan_17.docx" in out and "молоко" not in out and out.splitlines()[1].startswith(str(d / "scan_17.docx"))
    assert "Звіт.xlsx" in files.find_files(text="борг Петренко", folder=str(d))
    assert "нічого не знайшов" in files.find_files(text="космічний корабель", folder=str(d))
    assert files.read_file(str(d / "Звіт.xlsx")).startswith(f"Файл: {d / 'Звіт.xlsx'} (змінений ")


@pytest.mark.parametrize("answer,added", [("Плата 12000 гривень.", True), ("У scan_17.docx плата 12000.", False)])
async def test_answer_names_the_file_it_read(tmp_path, answer, added):
    d = docs(tmp_path)
    a = agent_mod.Agent(lambda cfg: FakeModel([("read_file", {"path": str(d / "scan_17.docx")}), answer]))
    ev = []

    async def emit(e):
        ev.append(e)
    await a.handle("яка орендна плата в договорі", emit)
    assert ("Джерело: " in a.answer_text) is added
    assert [e["status"] for e in ev if e["type"] == "step_done"] == ["success"]


def test_corrections_become_lessons():
    assert runguard.is_correction("ні, не той файл, бери docx") and not runguard.is_correction("нічого, дякую")
    vault.add_lesson("знайди договір оренди", "не той, бери docx з печаткою")
    assert "печаткою" in vault.lessons("де мій договір оренди")
    assert vault.lessons("увімкни музику") == ""
