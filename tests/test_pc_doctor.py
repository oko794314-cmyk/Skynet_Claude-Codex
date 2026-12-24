import os
import time

from skynet_core import pc_doctor
from skynet_core.pc_doctor import biggest, pc_doctor_tools


def test_biggest_lists_folders_by_size(tmp_path):
    (tmp_path / "games").mkdir()
    (tmp_path / "games" / "big.bin").write_bytes(b"x" * 50_000)
    (tmp_path / "docs").mkdir()
    (tmp_path / "docs" / "a.txt").write_bytes(b"x" * 100)
    (tmp_path / "file.iso").write_bytes(b"x" * 10_000)
    out = biggest(tmp_path, 5)
    lines = out.splitlines()
    assert "вільно" in lines[0]
    assert lines[2].endswith("games\\") and lines[3].endswith("file.iso") and lines[4].endswith("docs\\")


def test_clean_temp_removes_only_old_files(tmp_path, monkeypatch):
    monkeypatch.setattr(pc_doctor.tempfile, "gettempdir", lambda: str(tmp_path))
    monkeypatch.setattr(pc_doctor.os, "name", "posix")  # no Windows\Temp in the test
    old, new = tmp_path / "sub" / "old.tmp", tmp_path / "new.tmp"
    old.parent.mkdir()
    old.write_bytes(b"x" * 2048)
    new.write_bytes(b"y")
    past = time.time() - 3 * 86400
    os.utime(old, (past, past))
    out = pc_doctor.clean_temp(24)
    assert out.startswith("OK: видалено 1") and not old.exists() and not old.parent.exists() and new.exists()


def test_cleanup_asks_and_scan_does_not():
    risks = {t.name: t.risk for t in pc_doctor_tools()}
    assert risks == {"biggest_folders": "read", "clean_temp_files": "exec"}
