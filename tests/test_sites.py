import asyncio

from skynet_core.memory import Store
from skynet_core.sites import Sites, normal_kind, normal_site, site_tools


def run(coro):
    return asyncio.run(coro)


def test_kinds_and_addresses_are_normalised():
    assert normal_kind("Кіно") == normal_kind("серіали") == normal_kind("мультфільми") == "фільми"
    assert normal_kind("пісні") == "музика" and normal_kind("рецепти") == "рецепти"
    assert normal_site("https://www.megogo.net/") == "megogo.net"


def test_save_list_forget_and_prompt(tmp_path):
    store = Store(tmp_path / "s.db")
    sites = Sites(store)
    tools = {t.name: t for t in site_tools(sites)}
    assert "Спитай користувача" in run(tools["my_sites"].fn(kind="кіно"))
    assert "«фільми»" in run(tools["site_save"].fn(kind="кіно", site="https://megogo.net", note="є підписка"))
    run(tools["site_save"].fn(kind="фільми", site="megogo.net", note="є підписка"))  # no duplicate
    run(tools["site_save"].fn(kind="музика", site="open.spotify.com"))
    assert run(tools["my_sites"].fn(kind="серіал")) == "фільми: megogo.net (є підписка)"
    assert "музика: open.spotify.com" in Sites(store).prompt()
    assert run(tools["site_forget"].fn(kind="кіно", site="megogo.net")) == "OK: забув."
    assert "megogo" not in sites.prompt()
    assert all(t.risk == "read" for t in tools.values())  # own notebook: no permission question
