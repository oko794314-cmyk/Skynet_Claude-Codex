from skynet_core import tidy


def test_tidy_moves_and_puts_back(tmp_path):
    root, record = tmp_path / "Desktop", tmp_path / "data" / "tidy.json"
    root.mkdir()
    for name in ("a.pdf", "b.jpg", "setup.exe", "game.lnk", "noext"):
        (root / name).write_text(name)
    (root / "Фото").mkdir()
    (root / "Фото" / "b.jpg").write_text("older")
    assert tidy.plan(root) == {"Документи": ["a.pdf"], "Фото": ["b.jpg"], "Встановлення": ["setup.exe"]}
    assert tidy.apply(root, record) == {"moved": 3, "skipped": 0}
    assert (root / "Фото" / "b (2).jpg").read_text() == "b.jpg" and (root / "Фото" / "b.jpg").read_text() == "older"
    assert (root / "game.lnk").exists() and (root / "noext").exists()
    assert tidy.last(record)["moved"] == 3
    assert tidy.undo(record) == {"restored": 3, "left": 0}
    assert (root / "a.pdf").exists() and (root / "b.jpg").read_text() == "b.jpg" and not (root / "Документи").exists()
    assert (root / "Фото").is_dir() and tidy.last(record) is None


def test_tidy_respects_closed_folders(tmp_path):
    root = tmp_path / "Desktop"
    root.mkdir()
    (root / "a.pdf").write_text("x")
    assert tidy.apply(root, tmp_path / "t.json", lambda p: "closed") == {"moved": 0, "skipped": 1}
    assert (root / "a.pdf").exists()
