from skynet_core.access import Access
from skynet_core.datadir import data_dir


def test_old_folder_moves_whole(tmp_path):
    old = tmp_path / ".skynet"
    (old / "accounts").mkdir(parents=True)
    (old / "account.session").write_text("s")
    assert data_dir(tmp_path) == old  # looking does not move
    new = data_dir(tmp_path, move=True)
    assert new == tmp_path / "Skynet" and not old.exists()
    assert (new / "account.session").read_text() == "s" and (new / "accounts").is_dir()
    assert data_dir(tmp_path) == new


def test_foreign_skynet_folder_is_left_alone(tmp_path):
    (tmp_path / "Skynet").mkdir()
    (tmp_path / "Skynet" / "readme.md").write_text("code")
    assert data_dir(tmp_path, move=True) == tmp_path / "SkynetData"
    assert not (tmp_path / "SkynetData").exists()


def test_agent_cannot_open_keys(tmp_path):
    a = Access().configure(tmp_path / "data", tmp_path / "ws")
    key = str(tmp_path / "data" / "accounts" / "accounts.key")
    assert a.check_call("read_file", {"path": key})
    assert a.check_call("run_command", {"command": "type account.session"})
    assert a.denied(tmp_path / "data" / "account.session")
    assert a.check_call("read_file", {"path": str(tmp_path / "ws" / "note.txt")}) is None
