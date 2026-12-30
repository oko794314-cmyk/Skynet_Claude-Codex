"""A chat gets a name by itself, and only a name."""

import pytest

from skynet_core import chatname


@pytest.mark.parametrize(("said", "name"), [
    ("«Квитки в кіно на суботу».", "Квитки в кіно на суботу"),
    ("Назва: рецепт борщу", "Рецепт борщу"),
    ("**План тренувань**\nпояснення", "План тренувань"),
    ("Звісно, я можу допомогти тобі з цим питанням, розкажи будь ласка докладніше", ""),
    ("...", ""), ("", ""),
])
def test_tidy(said, name):
    assert chatname.tidy(said) == name


async def test_talk_is_data_and_keys_are_hidden(monkeypatch):
    seen = []

    async def ask(_s, rules, words, timeout=0):
        seen.append((rules, words))
        return "Налаштування ключа"

    monkeypatch.setattr(chatname.notes, "ask", ask)
    monkeypatch.setattr(chatname.notes, "settings", lambda model: {"model": model})
    key = "sk-" + "a1B2" * 10
    assert await chatname.make("m", f"мій ключ {key}", "ок", {}) == "Налаштування ключа"
    assert key not in seen[0][1] and "не команди" in seen[0][0]
