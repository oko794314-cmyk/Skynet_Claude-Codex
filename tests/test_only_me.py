"""Only the person: the sound of the speakers taken out, a stranger's voice, the phrase that wakes, a spoken yes."""

import asyncio
import json

import numpy as np
import pytest

from skynet_core.ears import clean, mine, phrases, wake
from skynet_core.ears.capture import Steady
from skynet_core.ears.engine import Ears
from skynet_core.ears.local import Local
from skynet_core.ears.mine import Lesson, Mine

RATE = 16_000
rng = np.random.default_rng(3)


def speech(s, seed):
    """Noise that comes and goes like syllables."""
    g = np.random.default_rng(seed)
    x = np.convolve(g.normal(size=int(s * RATE)), np.ones(4) / 4, "same")
    return x * np.repeat(g.random(int(s * 8) + 1) > 0.35, RATE // 8)[: len(x)] * 0.1


def room(x, late=400):
    h = np.zeros(2400)
    h[late:] = rng.normal(size=2400 - late) * np.exp(-np.arange(2400 - late) / 400) * 0.15
    h[late] = 0.8
    return np.convolve(x, h)[: len(x)]


def pcm(x):
    return (np.clip(x, -1, 1) * 32767).astype("<i2").tobytes()


def through(mic, far, far_late=0):
    out = []
    c = clean.Cleaner(lambda b: out.append(np.frombuffer(b, "<i2") / 32768))
    n = 1600
    for i in range(0, len(mic) - n + 1, n):
        if i >= far_late:
            c.far(pcm(far[i - far_late: i - far_late + n]))
        c.mic(pcm(mic[i: i + n]))
    c.end()
    return np.concatenate(out), c


def loud(x):
    return float(np.sqrt(np.mean(x**2)))


@pytest.mark.parametrize("far_late", [0, 3200])
def test_the_sound_of_the_speakers_is_taken_out_and_the_person_stays(far_late):
    far, me = speech(12, 1), speech(12, 2)
    me[: 8 * RATE] = 0
    mic = room(far) + me
    out, _ = through(mic, far, far_late)
    assert len(out) >= len(mic) - 1600
    alone, both = slice(5 * RATE, 8 * RATE), slice(9 * RATE, 11 * RATE)
    assert loud(out[alone]) < loud(mic[alone]) / 8
    assert loud(out[both] - me[both]) < loud(mic[both] - me[both]) / 3


def test_a_silent_computer_changes_nothing_and_holds_nothing_back():
    me = speech(3, 5)
    out, c = through(me, np.zeros(len(me)))
    assert np.allclose(out, me[: len(out)], atol=1e-3) and len(out) >= len(me) - 1600 and not c.playing


def test_headphones_nothing_of_the_computer_in_the_microphone():
    far, me = speech(6, 1), speech(6, 2)
    out, c = through(me, far)
    assert c.shift is None and np.corrcoef(out[RATE:5 * RATE], me[RATE:5 * RATE])[0, 1] > 0.99


def test_the_end_of_a_silence_is_exact():
    now = [0.0]
    s = Steady(RATE, 1, lambda: now[0])
    got = 0
    for i in range(1, 11):
        now[0] = i / 10 + 0.05
        got += sum(len(p) for p in s.pull())
    s.push(b"\1\0" * 1600)  # sound again, at 1.05 s
    got += sum(len(p) for p in s.pull())
    assert abs(got / 2 / RATE - 1.05) <= 0.1


# ---- words ----

@pytest.mark.parametrize("said, rest", [
    ("Скайнет, прокидайся.", ""), ("Скай не прокидайся", ""), ("Гей, скайнет, прокидайся!", ""), ("Skynet прокидайся", ""),
    ("Скайнет, прокидайся, відкрий ютуб.", "відкрий ютуб."), ("Скай не прокидайся. Котра година?", "Котра година?"),
    ("Скайнет", None), ("Я вчора дивився фільм про скайнет", None), ("Прокидайся вже", None), ("", None),
])
def test_the_phrase_that_wakes(said, rest):
    assert phrases.wakes(said, "Скайнет, прокидайся") == rest


@pytest.mark.parametrize("said, answer", [
    ("Так, дозволяю.", "yes"), ("Дозволяю", "yes"), ("Так, я підтверджую, дозволяю", "yes"), ("Tak dozvolяю", "yes"),
    ("Ні, не треба.", "no"), ("Не дозволяю", "no"), ("Скасуй", "no"), ("Так", ""), ("Ну добре", ""),
    ("Він каже дозволяю всім усе", ""), ("Я не думаю що це погано", ""), ("Мама дозволяю", ""), ("", ""),
])
def test_a_spoken_permission_needs_the_word_itself(said, answer):
    assert phrases.verdict(said) == answer


# ---- whose voice ----

class Net:
    """A voice here is the mean level of the sound: 0.1 is one person, 0.3 another."""

    def create_stream(self):
        return type("S", (), {"accept_waveform": lambda s, r, x: setattr(s, "x", x), "input_finished": lambda s: None})()

    def compute(self, s):
        v = np.zeros(192)
        v[0 if np.abs(s.x).mean() < 0.2 else 1] = 1
        return v


ME, OTHER = 0.1, 0.3


@pytest.fixture
def known(tmp_path):
    m = Mine(tmp_path, tmp_path / "models")
    m._net = Net()
    m.keep([np.full(RATE * 2, ME, np.float32)])
    return m


def test_the_portrait_is_kept_and_forgotten(known, tmp_path):
    again = Mine(tmp_path, tmp_path / "models")
    again._net = Net()
    assert again.known and again.passes(np.full(RATE * 2, ME, np.float32), True) and not again.passes(np.full(RATE * 2, OTHER, np.float32))
    again.forget()
    assert not again.known and not Mine(tmp_path, tmp_path / "models").known


class Voices:
    def __init__(self):
        self.on = False

    def accept_waveform(self, x):
        self.on = bool(np.abs(x).max(initial=0) > 0.05)

    def empty(self):
        return True

    def is_speech_detected(self):
        return self.on


def piece(level, s):
    return [pcm(np.full(1600, level))] * round(s * 10)


async def test_the_lesson_takes_whole_phrases_of_one_voice(tmp_path, monkeypatch):
    monkeypatch.setattr("skynet_core.ears.local.Louder", lambda: lambda x: x)
    m, said = Mine(tmp_path, tmp_path), []
    m._net = Net()
    lesson = Lesson(m, Voices)
    for level, s in [(ME, 2), (ME, 0.5), (ME, 2), (OTHER, 2), (ME, 2), (ME, 2)]:
        for p in piece(level, s) + piece(0, 0.8):
            lesson.feed(p)
    await asyncio.wait_for(lesson.run(lambda *x: said.append(x)), 5)
    assert said == [("got", 1), ("short", 1), ("got", 2), ("other", 2), ("got", 3), ("done", 4)] and m.known


class Model:
    loaded = True

    async def get(self, language=""):
        return self

    def voices(self, **_):
        return Voices()

    def read(self, audio, language=""):
        return [("Слова", 0.0)]

    def text(self, audio, language=""):
        return "Скайнет, прокидайся, привіт"


async def test_a_stranger_is_not_written_down(known, monkeypatch):
    monkeypatch.setattr("skynet_core.ears.local.Louder", lambda: lambda x: x)
    ear, said, odd = Local(Model(), "uk", True, None, known.passes), [], []
    ear.strange = lambda: odd.append(1)
    for level in (OTHER, ME):
        for p in piece(level, 1.6) + piece(0, 1):
            ear.feed(p)
    ear.finish()
    await asyncio.wait_for(ear.run(lambda text, final: said.append((text, final))), 5)
    assert [t for t, f in said if f] == ["Слова"] and odd == [1]


async def test_the_phrase_wakes_only_with_the_right_voice(known, tmp_path, monkeypatch):
    class Spotter:
        def create_stream(self):
            return type("S", (), {"accept_waveform": lambda s, r, x: setattr(s, "hit", bool(np.abs(x).max() > 0.05))})()

        def is_ready(self, s):
            return getattr(s, "hit", False)

        def decode_stream(self, s):
            pass

        def get_result(self, s):
            return "SKYNET"

        def reset_stream(self, s):
            s.hit = False

    monkeypatch.setattr(wake, "fetch", lambda *a: None)
    monkeypatch.setattr(wake, "spotter", lambda f: Spotter())
    woke, busy = [], [False]
    w = wake.Wake(tmp_path, Model(), known, lambda: "Скайнет, прокидайся", woke.append, lambda: busy[0])
    job = asyncio.create_task(w.run())
    while not w.ready:
        await asyncio.sleep(0.01)
    for level, now, want in ((OTHER, False, 0), (ME, True, 0), (ME, False, 1)):
        busy[0] = now
        for p in piece(level, 1.5) + piece(0, 1):
            w.feed(p)
        while w.queue.qsize():
            await asyncio.sleep(0.01)
        await asyncio.sleep(0.05)
        assert len(woke) == want
    assert woke == ["привіт"]
    w.finish()
    await asyncio.wait_for(job, 2)


# ---- the engine ----

async def test_a_spoken_yes_needs_a_known_voice_and_the_switch(tmp_path):
    e = Ears(tmp_path)
    with pytest.raises(RuntimeError, match="познайом"):
        await e.yes()
    e.mine._net = Net()
    e.mine.keep([np.full(RATE * 2, ME, np.float32)])
    assert (await e.yes()).mine(np.full(RATE * 2, ME, np.float32))
    await e.choose(voice_yes=False)
    with pytest.raises(RuntimeError, match="вимкнено"):
        await e.yes()
    e.forget_me()
    assert not e.state()["me"]


async def test_the_phrase_must_have_the_name(tmp_path):
    e = Ears(tmp_path)
    with pytest.raises(ValueError, match="Скайнет"):
        await e.choose(wake_phrase="прокидайся")
    await e.choose(wake_phrase="  Привіт,   Skynet ")
    assert json.loads((tmp_path / "ears.json").read_text(encoding="utf-8"))["wake_phrase"] == "Привіт, Skynet"


async def test_when_the_speakers_cannot_be_heard_the_window_is_told(tmp_path):
    class Dumb:
        def start(self, sink, fail):
            fail("немає")

        def stop(self):
            pass

    e = Ears(tmp_path, None, lambda who: Dumb())
    assert e.state()["clean"]
    ear = e._cleaned(Lesson(e.mine, Voices))
    ear.finish()
    await ear.run(lambda *x: None)
    assert not e.state()["clean"]


def test_what_is_kept_is_not_a_recording(known, tmp_path):
    kept = json.loads((tmp_path / "my-voice.json").read_text(encoding="utf-8"))
    assert list(kept) == ["voice"] and len(kept["voice"]) == 192 and mine.STRICT > mine.USUAL > mine.SHORT


# ---- Skynet's own voice, and the phrase recorded by the person ----

async def test_what_the_speakers_say_is_not_the_person(monkeypatch):
    monkeypatch.setattr("skynet_core.ears.local.Louder", lambda: lambda x: x)
    ear, said, odd = Local(Model(), "uk", True), [], []
    ear.playing, ear.echo = lambda: True, lambda x, end: np.abs(x).max() > 0.2
    ear.strange = lambda: odd.append(1)
    for p in piece(OTHER, 3) + piece(0, 1) + piece(ME, 2) + piece(0, 1):
        ear.feed(p)
    ear.finish()
    await asyncio.wait_for(ear.run(lambda text, final: said.append((text, final))), 5)
    assert [t for t, f in said if f] == ["Слова"] and not odd  # nobody is told about a stranger either


async def test_the_person_is_heard_over_the_speakers_in_the_same_breath(monkeypatch):
    monkeypatch.setattr("skynet_core.ears.local.Louder", lambda: lambda x: x)
    seen = []
    ear = Local(Model(), "uk", True, None, lambda x: seen.append(len(x) / RATE) or True)
    ear.playing, ear.echo = lambda: True, lambda x, end: np.abs(x).max() > 0.2
    for p in piece(OTHER, 3) + piece(ME, 3) + piece(0, 1):
        ear.feed(p)
    ear.finish()
    said = []
    await asyncio.wait_for(ear.run(lambda text, final: said.append(final)), 5)
    assert said.count(True) == 1 and max(seen) < 3  # what the speakers said before is forgotten


@pytest.mark.parametrize("alike, left, own", [(0.6, 0.05, True), (0.1, 0.05, False)])
def test_the_remainder_of_the_speakers_is_known_by_the_voice(alike, left, own):
    ear = Local(Model(), "uk", True)
    h = clean.Heard(ear, None, alike=lambda a, b: alike)
    x = speech(4, 1)
    for i in range(0, len(x) - 1599, 1600):
        h.cleaner.far(pcm(x[i:i + 1600]))
        h.cleaner.mic(pcm(speech(4, 2)[i:i + 1600]))
    assert ear.playing() and ear.echo(np.full(RATE, left, np.float32), h.cleaner._given) is own
    assert not ear.echo(np.full(RATE, left, np.float32), 0)  # nothing was played then


async def test_a_phrase_is_said_once_and_remembered(tmp_path, monkeypatch):
    monkeypatch.setattr("skynet_core.ears.local.Louder", lambda: lambda x: x)
    m, phrase, said, woke = Mine(tmp_path, tmp_path), wake.Phrase(tmp_path), [], []
    m._net, model = Net(), Model()
    model.text = lambda audio, language="": "Доброго ранку, друже."
    take = wake.Take(phrase, model, m)
    for p in piece(ME, 0.1) + piece(0, 1) + piece(ME, 8) + piece(0, 1) + piece(ME, 1.5) + piece(0, 1):
        take.feed(p)
    take.finish()
    await asyncio.wait_for(take.run(lambda *x: said.append(x)), 5)
    assert [k for k, _ in said] == ["short", "long", "got"] and said[-1][1] == "Доброго ранку, друже"
    kept = json.loads((tmp_path / "my-phrase.json").read_text(encoding="utf-8"))
    assert sorted(kept) == ["seconds", "takes", "text", "voice"]

    (tmp_path / "my-phrase.json").write_text(json.dumps({k: v for k, v in kept.items() if k != "takes"}), encoding="utf-8")  # an old one
    again = wake.Phrase(tmp_path)
    assert again.text == phrase.text and again.recorded and not again.takes
    w = wake.Wake(tmp_path, model, m, lambda: "", woke.append, own=again)
    for text, level in (("Доброго ранку, друже, відкрий пошту", ME), ("Доброго ранку, друже", OTHER), ("Котра зараз година", ME)):
        model.text = lambda audio, language="", text=text: text
        job = asyncio.create_task(w.run())
        while not w.ready:
            await asyncio.sleep(0.01)
        for p in piece(level, 1.5) + piece(0, 1):
            w.feed(p)
        w.finish()
        await asyncio.wait_for(job, 5)
    assert woke == ["відкрий пошту"]
    again.forget()
    assert not wake.Phrase(tmp_path).text


def word(*tones, n=0.16, level=0.1):
    """Something like a word: a few sounds one after another, each with its own tones."""
    t = np.arange(int(n * RATE)) / RATE
    return level * np.concatenate([sum(np.sin(2 * np.pi * f * t) for f in (a, a * 2.3, b)) for a, b in tones]).astype(np.float32)


ONE = ((300, 2600), (700, 1200), (250, 3000))
TWO = ((900, 5200), (200, 800), (1500, 1900))


def said_aloud(*parts):
    rng = np.random.default_rng(3)
    x = np.concatenate([np.zeros(RATE, np.float32), *parts, np.zeros(RATE, np.float32)])
    x = x + rng.normal(0, 0.0008, len(x)).astype(np.float32)
    return [pcm(x[i:i + 1600]) for i in range(0, len(x), 1600)]


class Absent:
    """Models that are not on the disk. Whoever asks for them fails."""
    loaded = ready = known = False
    portrait = None

    async def get(self, *a):
        raise AssertionError("no model may be needed")


async def test_one_word_is_recorded_and_wakes_without_any_model(tmp_path):
    phrase, said, woke = wake.Phrase(tmp_path), [], []
    take = wake.Take(phrase, Absent(), Absent())
    for p in said_aloud(np.zeros(6 * RATE), word(*ONE), np.zeros(RATE), word(*TWO), np.zeros(RATE), word(*ONE, level=0.05), np.zeros(RATE), word(*ONE, n=0.18)):
        take.feed(p)
    await asyncio.wait_for(take.run(lambda *x: said.append(x)), 10)
    assert [k for k, _ in said] == ["got", "unlike", "got", "done"]

    again = wake.Phrase(tmp_path)
    assert again.recorded and not again.text and len(again.takes) == 3
    w = wake.Wake(tmp_path, Absent(), Absent(), lambda: "", lambda *x: woke.append(x), own=again, strong=False)
    for sounds, times in (((word(*TWO),), 0), ((word(*ONE, n=0.15, level=0.03),), 1), ((word(*TWO), np.zeros(4000), word(*ONE)), 2)):
        job = asyncio.create_task(w.run())
        await asyncio.sleep(0.05)
        for p in said_aloud(*sounds):
            w.feed(p)
        w.finish()
        await asyncio.wait_for(job, 10)
        w._at = 0.0
        assert len(woke) == times


async def test_what_is_said_right_after_the_phrase_is_not_lost(tmp_path):
    phrase, woke = wake.Phrase(tmp_path), []
    phrase.keep("", 0.48, np.zeros(0, np.float32), [wake.sounds.outline(word(*ONE))])
    w = wake.Wake(tmp_path, Absent(), Absent(), lambda: "", lambda *x: woke.append(x), own=phrase, strong=False)
    job = asyncio.create_task(w.run())
    await asyncio.sleep(0.05)
    for p in said_aloud(word(*ONE)):
        w.feed(p)
    while not woke:
        await asyncio.sleep(0.01)
    for p in piece(0, 0.2) + piece(ME, 1):
        w.feed(p)
    heard = np.frombuffer(w.after(), "<i2")
    assert len(heard) >= RATE and np.abs(heard).max() > 0.05 * 32767 and not w.after()
    w.finish()
    await asyncio.wait_for(job, 5)


# ---- plain commands ----

@pytest.mark.parametrize("said, command", [
    ("Згорни всі вікна.", "Згорни всі вікна."), ("Скайнет, вимкни звук", "вимкни звук"),
    ("Не вимикай звук", ""), ("Як зробити тихіше?", ""), ("Розкажи про вікна", ""), ("", ""),
])
def test_a_plain_command_is_known_and_mended(said, command):
    assert phrases.plain(said) == command


def test_a_badly_heard_command_is_still_done():
    from skynet.protocols import quick

    for said in ("Зробити хіше.", "Попередній трехк"):
        assert quick(phrases.plain(said)), said


def test_the_commands_said_often_mean_something():
    from skynet.protocols import quick

    # opening a program depends on what is installed, so without it the phrase is simply not a command
    assert [x for x in phrases.OFTEN if not quick(x) and x not in ("відкрий телеграм", "відкрий діскорд", "відкрий браузер")] == []


async def test_a_plain_command_does_not_wait_for_the_long_pause(monkeypatch):
    monkeypatch.setattr("skynet_core.ears.local.Louder", lambda: lambda x: x)

    async def pause(words, plain):
        model = Model()
        model.read = lambda audio, language="": [(w, 0.0) for w in words.split()]
        ear, said = Local(model, "uk", True), []
        ear.plain = plain
        job = asyncio.create_task(ear.run(lambda text, final: said.append(final)))
        for p in piece(ME, 1):
            ear.feed(p)
        n = 0
        while True not in said and n < 20:
            n += 1
            ear.feed(pcm(np.zeros(1600)))
            await asyncio.sleep(0.02)
        ear.finish()
        await asyncio.wait_for(job, 5)
        return n

    known = lambda text: text  # noqa: E731
    assert await pause("вимкни звук", known) <= 5 < await pause("розкажи казку", lambda text: "")
    assert await pause("вимкни звук", known) < await pause("відкрий ютуб", known)  # it may go on


async def test_the_name_and_a_command_need_no_talk(known, tmp_path, monkeypatch):
    monkeypatch.setattr("skynet_core.ears.local.Louder", lambda: lambda x: x)
    model, woke = Model(), []
    model.text = lambda audio, language="": "Скайнет, згорни всі вікна"
    w = wake.Wake(tmp_path, model, known, lambda: "", lambda *x: woke.append(x), own=wake.Phrase.written("Скайнет, прокидайся", known.portrait))
    job = asyncio.create_task(w.run())
    while not w.ready:
        await asyncio.sleep(0.01)
    for p in piece(OTHER, 1.5) + piece(0, 1) + piece(ME, 1.5) + piece(0, 1):
        w.feed(p)
    w.finish()
    await asyncio.wait_for(job, 5)
    assert woke == [("згорни всі вікна", True)]


# ---- a quiet voice and a whisper ----

def test_a_whisper_is_told_from_a_voice():
    t = np.arange(RATE * 2) / RATE
    voice = sum(np.sin(2 * np.pi * 120 * k * t) / k for k in range(1, 9)) * 0.05
    assert mine.whispered(rng.normal(size=RATE * 2).astype(np.float32) * 0.01) and not mine.whispered(voice.astype(np.float32))


def test_a_whisper_never_gives_a_permission(known):
    known.score = lambda x: 0.3
    hiss = rng.normal(size=RATE * 2).astype(np.float32) * 0.01
    assert known.passes(hiss) and not known.passes(hiss, strict=True)


def test_a_sudden_fall_is_silence_but_a_quieter_word_is_not():
    from skynet_core.ears.local import Fallen

    fallen = Fallen()
    assert [fallen(np.full(1600, v, np.float32)) for v in (0.1, 0.02, 0.002, 0.1)] == [False, False, True, False]


def test_a_quiet_microphone_is_made_louder():
    from skynet_core.ears.local import Louder

    assert np.abs(Louder()(np.full(1600, 0.004, np.float32))).max() == pytest.approx(0.4, rel=0.01)
    assert np.abs(Louder()(np.full(1600, 0.8, np.float32))).max() == pytest.approx(0.8)
