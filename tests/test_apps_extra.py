import pytest

from skynet_core.apps import Apps, steam_games


class Empty:
    def start_menu_dirs(self):
        return []

    def registered_apps(self):
        return []

    def store_apps(self):
        return []


def test_steam_games_are_found_in_every_library(tmp_path):
    lib = tmp_path / "lib2"
    (tmp_path / "root" / "steamapps").mkdir(parents=True)
    (lib / "steamapps").mkdir(parents=True)
    (tmp_path / "root" / "steamapps" / "libraryfolders.vdf").write_text(
        f'"libraryfolders" {{ "1" {{ "path" "{str(lib).replace(chr(92), chr(92) * 2)}" }} }}', encoding="utf-8")
    (lib / "steamapps" / "appmanifest_730.acf").write_text('"AppState" { "appid" "730" "name" "Counter-Strike 2" }', encoding="utf-8")
    [game] = steam_games(tmp_path / "root")
    assert game.name == "Counter-Strike 2" and game.target == "steam://rungameid/730"


def test_a_program_added_by_hand_is_listed(tmp_path):
    exe = tmp_path / "My Tool.exe"
    exe.write_bytes(b"MZ")
    apps = Apps(Empty())
    apps.custom_file = tmp_path / "data" / "apps.json"
    assert apps.add_custom(f'"{exe}"') == "My Tool"
    assert [e.name for e in apps.catalog()] == ["My Tool"]
    with pytest.raises(ValueError):
        apps.add_custom(str(tmp_path / "nope.exe"))
    with pytest.raises(ValueError):
        apps.add_custom(__file__)
