import json

from skynet_core.chatstore import ChatStore
from skynet_core.firstrun import take


def left(tmp_path, text):
    f = tmp_path / "first.json"
    f.write_text(text, encoding="utf-8")
    return f


def test_choices_of_the_installer_are_taken_once(tmp_path):
    store, f = ChatStore(tmp_path / "chats.db"), left(tmp_path, '{"scene": "nich", "pet": false}')
    take(store, f)
    assert {k: json.loads(v) for k, v in store.state().items()} == {"v2.scene": {"name": "nich"}, "v2.prefs": {"pet": False}}
    assert not f.exists()
    take(store, f)  # нічого немає: нічого й не робить


def test_what_the_person_already_has_stays(tmp_path):
    store = ChatStore(tmp_path / "chats.db")
    store.set_state({"v2.scene": '{"name":"lis"}', "v2.prefs": '{"pet":true}'}, [])
    take(store, left(tmp_path, '{"scene": "nich", "pet": false}'))
    assert store.state() == {"v2.scene": '{"name":"lis"}', "v2.prefs": '{"pet":true}'}


def test_a_broken_file_does_not_stop_the_start(tmp_path):
    store = ChatStore(tmp_path / "chats.db")
    for text in ("{", "[]", '{"scene": ["x"], "pet": 1}', '{"scene": null, "pet": null}'):
        take(store, left(tmp_path, text))
    assert store.state() == {}


def test_language_and_account(tmp_path):
    store = ChatStore(tmp_path / "chats.db")
    take(store, left(tmp_path, '{"lang": "en", "account": "in"}'))
    assert store.state() == {"v2.lang": '"en"', "v2.welcomed": "true"}
    made = ChatStore(tmp_path / "made.db")
    take(made, left(tmp_path, '{"account": "new"}'))
    assert made.state() == {"v2.welcomed": "true", "v2.make": "true"}
    other = ChatStore(tmp_path / "other.db")
    take(other, left(tmp_path, '{"lang": "fr", "account": "later"}'))
    assert other.state() == {"v2.join-asked": "true"}


def test_a_language_pressed_in_the_installer_wins(tmp_path):
    store = ChatStore(tmp_path / "chats.db")
    store.set_state({"v2.lang": '"uk"'}, [])
    take(store, left(tmp_path, '{"lang": "en"}'))
    assert store.state() == {"v2.lang": '"en"'}
