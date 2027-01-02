"""The agent as a secretary: it learns quietly, offers a choice instead of guessing, and understands before it acts."""
from __future__ import annotations

import json
from datetime import date, datetime, timedelta

import pytest

from skynet import about, agent as agent_mod, initiative, memory, protocols
from skynet.tools import appctl, base, choice, dayplan, music, windows
from skynet_core.dayplan import DayPlan
from skynet_core.memory import Store

WED = datetime(2026, 12, 23, 14, 5)
CTX = {"tab": "Головна", "mode": "", "music": "", "modes": [], "proactive": True, "warns": True}


@pytest.fixture
def home(tmp_path, monkeypatch):
    monkeypatch.setenv("SKYNET_HOME", str(tmp_path / "h"))
    store = Store(tmp_path / "p.db")
    monkeypatch.setattr(memory, "STORE", store)
    monkeypatch.setattr(dayplan, "PLAN", DayPlan(store))
    initiative.OFFERED.clear(); about.SKY.clear(); appctl.CONTEXT.clear()
    yield dayplan.PLAN
    about.SKY.clear(); appctl.CONTEXT.clear()


class Model:
    """Answers from a list; remembers what it was shown."""

    def __init__(self, *turns):
        self.turns, self.seen = list(turns), []

    async def stream(self, name, level, system, history, tools):
        from skynet import llm

        self.seen.append((system, [dict(m) for m in history], [t["name"] for t in tools]))
        t = self.turns.pop(0) if self.turns else "Гаразд."
        if isinstance(t, str):
            yield {"type": "text", "text": t}
            yield {"type": "done", "turn": llm.Turn(text=t)}
        else:
            yield {"type": "done", "turn": llm.Turn(text="", calls=[{"id": "c1", "name": t[0], "args": t[1]}])}


async def say(a, text):
    events = []

    async def emit(e):
        events.append(e)

    await a.handle(text, emit, {})
    return events


# ---- learning ----

def test_what_is_worth_a_second_look():
    assert about.worth("я зазвичай ходжу на тренування по вівторках о 15")
    assert about.worth("обожнюю Джекала, вмикай його частіше")
    assert not about.worth("відкрий мені ютуб") and not about.worth("яка погода завтра?") and not about.worth("згорни все")


async def test_facts_land_in_the_list_the_window_shows(home):
    m = Model(json.dumps([{"kind": "music", "fact": "любить виконавця «Джекал»"}, {"kind": "other", "fact": "пароль від пошти 1234"},
                          {"kind": "routine", "fact": "тренування вт і чт о 15:00", "title": "Тренування", "days": "вт, чт", "time": "15:00"}], ensure_ascii=False))
    await about.study(m, "x", "люблю Джекала, у вт і чт о 15 треную")
    texts = [r["text"] for r in memory.STORE.facts(50)]
    assert texts == ["Музика: любить виконавця «Джекал»", "Розклад: тренування вт і чт о 15:00"]  # the password is not kept
    assert about.taste("music") == ["Джекал"] and "Джекал" in about.line()
    assert not about.keep([{"kind": "music", "fact": "любить виконавця «Джекал»"}])  # not twice
    about.keep([{"kind": "routine", "fact": "тренування вт і пт о 16:00", "replaces": 2}])
    assert "Розклад: тренування вт і пт о 16:00" in memory.facts() and len(memory.facts()) == 2


def test_taste_is_counted_by_days_and_refusals_count(home):
    for d in range(4):
        about.saw("music", "Скрябін", WED - timedelta(days=d))
    about.heard("Океан Ельзи — Обійми"); about.heard("просто назва без виконавця")
    assert about.taste("music") == ["Скрябін", "Океан Ельзи"]
    memory.add("Не любить: «Скрябін»")
    assert about.taste("music") == ["Океан Ельзи"]


def test_old_facts_file_moves_into_the_window_list(tmp_path, monkeypatch):
    monkeypatch.setenv("SKYNET_HOME", str(tmp_path / "h"))
    monkeypatch.setattr(memory, "STORE", None)
    memory.remember("любить каву")
    memory.use(s := Store(tmp_path / "x.db"))
    assert [r["text"] for r in s.facts()] == ["любить каву"] == memory.facts() and memory._file() == []
    assert memory.forget("каву") == "забув 1"


# ---- offering ----

async def test_bare_music_asks_and_the_pick_plays(home, monkeypatch):
    about.saw("music", "Джекал", weight=3)

    async def tracks(artist, http):
        return [(datetime.now() - timedelta(days=9), "Ніч"), (datetime(2020, 1, 1), "Старе")]

    async def nothing():
        return None

    played = []

    async def play(query=""):
        played.append(query)
        return f"грає фоном: «{query}»"

    monkeypatch.setattr(choice, "new_tracks", tracks); monkeypatch.setattr(music, "_now", nothing); monkeypatch.setattr(music, "play", play)
    a = agent_mod.Agent(lambda cfg: Model())
    ev = await say(a, "включи, будь ласка, музику")
    asked = next(e for e in ev if e["type"] == "choice")
    assert asked["options"][0] == "Джекал: «Ніч» (новий трек)" and not played
    await say(a, "давай перше")
    assert played == ["Джекал Ніч"] and a.choice is None


async def test_unknown_taste_is_said_plainly(home, monkeypatch):
    async def nothing():
        return None

    monkeypatch.setattr(music, "_now", nothing)
    got = await choice.music_options()
    assert "виконавця" in got["question"] and got["options"][0]["label"] == "Щось спокійне"


async def test_model_offers_and_goes_on_from_the_pick(home):
    m = Model(("choose", {"question": "Який фільм?", "options": ["«Дюна 3», Планета, 19:00", "«Мавка», Мультиплекс, 18:20"], "about": "film"}), "Беру квиток.", "Готово")
    a = agent_mod.Agent(lambda cfg: m)
    ev = await say(a, "купи квитки в кіно, запропонуй щось")
    assert ev[-1]["type"] == "end" and "1. «Дюна 3»" in a.answer_text and len(m.seen) == 1  # it waits, it does not go on by itself
    assert "Квитки:" in m.seen[0][1][-1]["text"] and "wait_for_user" in m.seen[0][1][-1]["text"]
    await say(a, "мавку")
    assert "Людина обрала варіант: ««Мавка»" in next(x["text"] for x in m.seen[1][1] if "мавку" in x.get("text", ""))
    assert about.taste("film") == ["Мавка"]


def test_picking():
    o = [{"label": "Джекал: «Ніч»"}, {"label": "Скрябін: мікс"}, {"label": "Щось спокійне"}]
    assert [choice.picked(t, o) for t in ("1", "друге", "давай третій", "останнє", "скрябіна", "щось спокійне", "Скрябін: мікс")] == [0, 1, 2, 2, 1, 2, 1]
    assert [choice.picked(t, o) for t in ("ні, інше", "яка погода", "відкрий хром і знайди білети", "")] == [None] * 4


# ---- understanding first ----

def test_minimize_all_but_three():
    q = protocols.quick("згорни всі вкладки, окрім хрому, діскорда і себе")
    assert q == [("window", {"action": "minimize_all", "name": "хрому, діскорда, skynet"})]
    assert protocols._keep_these("згорни все крім якихось трьох") is None  # which three is a question for the person


def test_a_missing_window_stops_it_before_anything_moves():
    here = [("Новини - Google Chrome", "chrome.exe"), ("Друзі - Discord", "Discord.exe"), ("Скайнет", "Skynet.exe"), ("Блокнот", "notepad.exe")]
    assert windows.kept("хрому, діскорда, skynet", here) == {0, 1, 2}
    with pytest.raises(base.ToolError, match="нічого не згортав.*стім"):
        windows.kept("хром, стім", here)


# ---- one step ahead ----

def sky(temp, what="ясно", rain=0, now=WED):
    about.SKY.update(at=now, city="Київ", temp=temp, feels=temp - 2, what=what, rain=rain)


async def test_an_hour_before_training_it_speaks_of_the_frost(home):
    sky(-7, "сніг")
    home.add("Тренування", WED.date().isoformat(), "15:00"); home.add("Звіт", WED.date().isoformat(), "15:01")
    offer = initiative.next_offer(WED, CTX, home)
    assert offer["text"] == "О 15:00 Тренування. Надворі −7°, сніг: вдягни теплу куртку."
    assert about.dress("Звіт", WED) == "" and "парасолю" in (sky(12, "дощ", 80), about.dress("Зал", WED))[1]
    assert "далі: 15:00 Тренування" in about.moment(home, WED)
    assert "за планом зараз: 15:00 Тренування" in about.moment(home, WED.replace(hour=15, minute=0, second=30))


async def test_it_asks_about_the_usual_training(home):
    now = datetime.combine(date.today(), datetime.min.time()).replace(hour=12)
    for week in (1, 2, 3):
        home.add("Тренування", (now.date() - timedelta(days=7 * week)).isoformat(), "15:00")
    assert about.usual(now, home) == ("Тренування", "15:00")
    offer = initiative.next_offer(now, CTX, home)
    assert offer["text"] == "Зазвичай о 15:00 у тебе «Тренування». Сьогодні теж?"
    await initiative.answered(offer["id"], True, home, now)
    assert [i["title"] for i in home.of(now.date())] == ["Тренування"] and about.usual(now, home) is None


async def test_a_mentioned_routine_is_offered_for_the_plan(home):
    initiative.ask_routine("Англійська", "пн, ср", "18:30", WED)
    offer = initiative.next_offer(WED, CTX, home)
    assert "Англійська" in offer["text"]
    await initiative.answered(offer["id"], True, home, WED)
    assert {i["repeat"] for i in home.all() if i["title"] == "Англійська"} == {"weekly"}
