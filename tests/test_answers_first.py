"""A question is answered in words. Asked how long until New Year, the agent once opened an old countdown stream on YouTube."""
from __future__ import annotations

import asyncio
import time
from datetime import datetime

import pytest

from skynet import agent as agent_mod, clock, runguard
from skynet.tools import base, media, web
from tests.test_secretary import Model, home, say  # noqa: F401

EVE = datetime(2026, 12, 31, 19, 36, 49)


@pytest.mark.parametrize("text", ["скажи коли буде цей, типа, Новий рік з точністю до секунди", "скільки до Нового року точно?", "через скільки секунд новий рік"])
def test_new_year_to_the_second(text):
    assert "4 години 23 хвилини 11 секунд" in clock.answer(text, EVE)


def test_other_times():
    assert clock.answer("скільки залишилось до нового року в секундах", EVE).endswith("Тобто 15 791 секунда.")
    assert clock.answer("скільки днів до Великодня", EVE).startswith("122 дні до Великодня. Це 2 травня 2027")
    assert clock.answer("скільки хвилин до 23:00", EVE).endswith("Тобто 203 хвилини.")
    assert clock.answer("котра година?", EVE) == "Зараз 19:36."
    assert clock.answer("який сьогодні день", EVE) == "Сьогодні четвер, 31 грудня 2026 року."
    assert clock.answer("скільки до нового року", datetime(2027, 1, 1, 0, 5)).startswith("Новий рік уже настав")
    assert clock.easter(2025).isoformat() == "2025-04-20" and clock.easter(2026).isoformat() == "2026-04-12"
    assert "66 днів" in clock.until("до 8 березня 2027", EVE) and clock.until("15% від 2400", EVE) is None


@pytest.mark.parametrize("text", ["новий рік", "коли новий рік у китаї", "скільки коштує квиток до нового року", "коли закінчиться зима", "включи новорічну трансляцію",
                                  "яка зараз година в токіо", "коли купити подарунки до нового року", "увімкни відлік до нового року"])
def test_more_than_time_goes_to_the_model(text):
    assert clock.answer(text, EVE) is None


@pytest.mark.parametrize("text", ["скажи коли новий рік", "скільки триває фільм дюна", "хто такий шевченко", "як увімкнути відео в зумі", "розкажи про котів", "яка погода",
                                  "що таке ютуб", "включи таймер на 5 хвилин", "зроби план на завтра", "постав гучність 30", "скільки коштує підписка на ютуб?"])
def test_no_video_without_a_request(text):
    assert runguard.may_show("play_youtube", {"query": "x"}, text)
    assert runguard.may_show("browser_open", {"url": "https://www.youtube.com/results?search_query=x"}, text)


@pytest.mark.parametrize("text", ["включи відео про котів", "увімкни ютуб", "знайди на ютубі рецепт борщу", "хочу подивитись мультик", "покажи трейлер дюни", "ютуб котики",
                                  "вруби дюну", "можеш увімкнути відео з котами?", "постав фільм дюна", "відкрий ютуб"])
def test_a_request_to_watch_works(text):
    assert not runguard.may_show("play_youtube", {"query": "x"}, text)


def test_sites_and_consent():
    q = "скільки живуть коти"
    assert runguard.may_show("open_url", {"url": "https://uk.wikipedia.org"}, q) and not runguard.may_show("browser_open", {"url": "https://uk.wikipedia.org"}, q)
    assert not runguard.may_show("open_url", {"url": "https://a.ua"}, "відкрий сайт кінотеатру")
    offered = [{"role": "assistant", "text": "Увімкнути відео?"}, {"role": "user", "text": "так"}, {"role": "assistant", "text": "Зараз", "calls": [1]}]
    assert not runguard.may_show("play_youtube", {}, "так", offered) and runguard.may_show("play_youtube", {}, "так", [{"role": "assistant", "text": "Порахувати?"}, {"role": "user", "text": "так"}])
    assert "НЕ" in runguard.may_show("play_youtube", {}, "включи музику, але не на ютубі")


async def test_the_new_year_question_needs_no_model(home):  # noqa: F811
    m = Model()
    a = agent_mod.Agent(lambda cfg: m)
    await say(a, "скажи коли буде новий рік з точністю до секунди")
    assert "До Нового року" in a.answer_text or "Новий рік уже настав" in a.answer_text
    assert not m.seen


async def test_a_model_that_wants_youtube_is_told_to_answer(home, monkeypatch):  # noqa: F811
    async def never(**_):
        raise AssertionError("opened")

    monkeypatch.setattr(base.REGISTRY["play_youtube"], "func", never)
    m = Model(("play_youtube", {"query": "скільки живуть коти"}), "Коти живуть 12-18 років.")
    a = agent_mod.Agent(lambda cfg: m)
    await say(a, "скільки живуть коти")
    assert "play_youtube" not in m.seen[0][2] and "play_film" not in m.seen[0][2]
    assert a.answer_text == "Коти живуть 12-18 років."
    m = Model("Готово.")
    await say(agent_mod.Agent(lambda cfg: m), "знайди на ютубі рецепт борщу")
    assert "play_youtube" in m.seen[0][2]


def test_a_stream_is_not_a_video():
    rows = [{"id": "a" * 11, "title": "Відлік 2027", "live_status": "is_live"}, {"id": "b" * 11, "title": "Відлік", "live_status": "was_live", "duration": 40000},
            {"id": "UCchannel", "title": "Канал"}, {"id": "c" * 11, "title": "Салют", "duration": 90}]
    assert media.pick_video("новий рік", rows) == ("Салют", "https://www.youtube.com/watch?v=" + "c" * 11)
    assert media.pick_video("новорічна трансляція", rows)[0] == "Відлік 2027"


async def test_a_slow_search_does_not_eat_the_time(monkeypatch):
    async def slow(*_):
        await asyncio.sleep(30)

    async def live(q):
        return "Сторінки: ось"

    monkeypatch.setattr(web, "perplexity", slow); monkeypatch.setattr(web, "live_search", live); monkeypatch.setattr(web, "SMART_WAIT", 0.1)
    t0 = time.monotonic()
    out = await base.REGISTRY["web_search"].func(query="x", ctx=base.Context(cfg={"perplexity_key": "k"}))
    assert out == "Сторінки: ось" and time.monotonic() - t0 < 2
