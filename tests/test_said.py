"""Plain commands however they are worded, with no model; anything that is more than a plain command is left to it."""
import asyncio
import time

import pytest

from skynet import protocols

HIDE, SHOW, PAUSE, NEXT = ("window", "minimize_all"), ("window", "restore_all"), ("music", "pause"), ("music", "next")
UP, DOWN = ("media_key", "volume_up"), ("media_key", "volume_down")


def first(text):
    steps = protocols.quick(text)
    return (steps[0][0], next(iter(steps[0][1].values()), "")) if steps else None


@pytest.mark.parametrize("want, texts", [
    (HIDE, "згорни всі вікна|скайнет згорни мені всі вікна|згорнути всі вікна|згорніть всі вікна будь ласка|позгортай всі вікна|можеш згорнути всі вікна?|ну згорни вже все|"
           "сверни все окна|сверни все|сховай усі вікна зараз|прибери всі вікна|Скайнет, всі вікна згорни|перейди на робочий стіл|зверни всі вікна|Позгортай усі вікна, будь ласка.|Загорни всі вікна.|Взгорни все вікна.|з горни всі вікна|згорни усе|згорни всі програми"),
    (SHOW, "поверни вікна назад|розгорни вікна|верни окна"),
    (("set_volume", 40), "звук на 40|постав звук на сорок|гучність сорок відсотків"), (("set_volume", 45), "звук сорок п'ять"),
    (("set_volume", 100), "звук на максимум|зроби звук на повну"), (("set_volume", 50), "постав мені звук на половину"),
    (UP, "зроби музику голосніше|додай звуку|прибав звук|збільш гучність|погучніше|сделай громче"), (DOWN, "зроби звук тихіше|Зробити хіше|зроби трохи тихіше|зменш звук|потихіше"),
    (("media_key", "mute"), "вимкни звук|Вемкне звук|виключи звук|прибери звук"), (("media_key", "unmute"), "увімкни звук|включи звук|поверни звук"),
    (("set_brightness", 50), "яскравість на 50|зроби яскравість п'ятдесят"),
    (PAUSE, "постав на паузу|зупини музику|виключи музику"), (NEXT, "включи наступну пісню|перемкни трек|давай інший трек|скіпни"), (("music", "prev"), "включи попередню пісню"),
    (("playlist", "play"), "То включи что-нибудь.|включи якийсь трек|включи якусь нормальну музику"),
    (DOWN, "Може трек пісні трохи приглушити, а то гучно дуже.|Тільки можеш гучність трохи зменшити у самого трека."),
    (("open_app", "калькулятор"), "відкрий мені калькулятор|Ммм, Че можешь калькулятор запустить?|слухай, відкрий будь ласка калькулятор|открой калькулятор|можеш відкрити калькулятор"),
    (("open_url", "https://www.youtube.com"), "зайди на ютуб|Відкрой ютуб"),
])
def test_said_in_any_words(want, texts):
    assert {t: first(t) for t in texts.split("|")} == {t: want for t in texts.split("|")}


def test_a_chain_in_any_words():
    assert protocols.quick("згорни мені всі вікна і постав звук на тридцять") == [("window", {"action": "minimize_all"}), ("set_volume", {"percent": 30})]
    assert protocols.quick("згорни все і напиши мамі") is None


@pytest.mark.parametrize("text", (
    "як згорнути всі вікна|чому ти не згорнув всі вікна|не згортай вікна|ти згорнув всі вікна?|згорни вікно з листом|прибери все з робочого столу|включи звук дощу|"
    "чому звук тихіше|не вимикай музику|вимкни комп|поверни все як було|вимкни звук через 10 хвилин|стоп|далі|постав звук на 40 коли почнеться фільм|"
    "яка в мене гучність|закрий всі вікна|включи хороший фільм|включи щось про котів|що запустити|прибери програми з автозапуску").split("|"))
def test_more_than_a_plain_command_goes_to_the_model(text):
    assert protocols.quick(text) is None


def test_only_harmless_steps_run_beside_a_task():
    assert protocols.instant("згорни всі вікна") and protocols.instant("постав на паузу")
    assert not protocols.instant("включи музику") and not protocols.instant("запиши мене до лікаря")


def test_it_is_quick_enough_for_every_guess_of_the_recognizer():
    t = time.perf_counter()
    for _ in range(100):
        protocols.quick("ну згорни мені вже всі ці вікна будь ласка")
    assert time.perf_counter() - t < 1.0  # 10 ms each on a busy test machine; about 0.2 ms really
