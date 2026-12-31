"""The listener without a sound card or a network: made-up sound, made-up recognizers."""

from __future__ import annotations

import asyncio
import json
import time
from types import SimpleNamespace as NS

import numpy as np
import pytest

from skynet_core.control import CONTROL
from skynet_core.ears import capture, local, media, notes, recognizers
from skynet_core.ears.engine import Ears, echo
from skynet_core.ears.local import Local

TALK = (np.sin(np.arange(1600) * 0.2) * 9000).astype("<i2").tobytes()
QUIET = bytes(3200)


# ---- sound ----

def test_steady_fills_the_silence_that_windows_does_not_send():
    now = [0.0]
    s = capture.Steady(48000, 2, lambda: now[0])
    s.push(np.ones(4800 * 2, "<i2").tobytes())
    assert [len(p) for p in s.pull()] == [3200]
    now[0] = 0.2
    assert s.pull() == []  # late, but not silent yet
    now[0] = 1.05
    assert s.pull() == [bytes(3200)] * 10
    now[0] = 1.1
    assert s.pull() == []


@pytest.mark.parametrize("rate", [48000, 44100, 96000, 16000, 8000])
def test_any_rate_becomes_16k_mono_with_the_same_tone(rate):
    t = np.arange(rate) / rate
    x = (np.sin(2 * np.pi * 440 * t) * 10000).astype("<i2")
    out = capture.to_mono16k(np.stack([x, x], 1), rate)
    assert abs(len(out) - 16000) <= 2
    assert abs(int(np.abs(np.fft.rfft(out)).argmax()) * 16000 / len(out) - 440) < 3


# ---- recognizers ----

class Voices:
    """A voice detector that hears loud pieces."""

    def __init__(self):
        self.loud = False

    def accept_waveform(self, x):
        self.loud = bool(np.abs(x).max() > 0.05)

    def is_speech_detected(self):
        return self.loud

    def empty(self):
        return True


class Model:
    """Reads as many words as there are loud pieces."""
    part = None

    def __init__(self, slow=0.0):
        self.slow, self.reads = slow, 0

    async def get(self, language=""):
        return self

    async def close(self):
        pass

    def here(self):
        return True

    def voices(self, **_):
        return Voices()

    def read(self, audio, language=""):
        time.sleep(self.slow)
        self.reads += 1
        return [("слово", i / 16000) for i in range(0, len(audio), 1600) if np.abs(audio[i:i + 1600]).max() > 0.05]


async def hears(ear, pieces, pace=0.0):
    got = []
    job = asyncio.create_task(ear.run(lambda text, final: got.append((text, final))))
    for p in pieces:
        ear.feed(p)
        await asyncio.sleep(pace)
    ear.finish()
    await asyncio.wait_for(job, 5)
    return got


async def test_local_words_grow_and_the_finished_text_needs_no_second_reading():
    m = Model()
    got = await hears(Local(m), [QUIET] * 6 + [TALK] * 4 + [QUIET] * 8, pace=0.005)
    guesses, finals = [t for t, f in got if not f], [t for t, f in got if f]
    assert len(guesses) >= 2 and guesses == sorted(guesses, key=len)
    assert finals == ["слово слово слово слово"] and guesses[-1] == finals[0]
    assert m.reads <= 5  # silence after the words is not read again


async def test_local_loses_nothing_when_the_computer_is_slow_or_the_person_never_stops():
    got = await hears(Local(Model(0.05)), [TALK] * 3 + [QUIET] * 8 + [TALK] * 2)
    assert [t for t, f in got if f] == ["слово слово слово", "слово слово"]
    got = await hears(Local(Model()), [TALK] * 300)
    assert sum(len(t.split()) for t, f in got if f) == 300


def test_other_languages_get_a_handicap(tmp_path, monkeypatch):
    m = local.LocalModel(tmp_path)
    m.folder.mkdir()
    (m.folder / "tokens.txt").write_text("<unk> 0\n▁так 1\n▁yes 2\nны 3\n, 4\n", encoding="utf-8")
    (m.folder / "joiner.int8.onnx").write_bytes(b"head" + np.zeros(5, "<f4").tobytes() + b"tail")
    monkeypatch.setattr(local, "BIAS_AT", 4)
    data = m._joiner("uk").read_bytes()
    assert data[:4] == b"head" and data[-4:] == b"tail"
    assert np.frombuffer(data, "<f4", 5, 4).tolist() == [0, 0, -local.LATIN, -local.FOREIGN, 0]
    assert m._joiner("").name == "joiner.int8.onnx"


def test_a_long_phrase_is_cut_where_two_readings_agree():
    say = lambda *w: [(x, float(i)) for i, x in enumerate(w)]  # noqa: E731
    a = say("Це", "перше", "речення.", "Далі", "йде", "друге,", "а", "потім")
    b = say("Це", "перше", "речення.", "Далі", "йде", "друге,", "а", "третє", "і")
    assert local.cut_at(a, b, 8) == 3   # the end of a sentence
    assert local.cut_at(a, b, 2) == 0   # too fresh
    assert local.cut_at(a, say("Не", "перше"), 8) == 0
    assert local.cut_at(a[3:], b[3:], 8) == 3  # a comma


async def test_a_person_who_does_not_stop_sees_settled_words(monkeypatch):
    monkeypatch.setattr(local, "CUT_S", 1.0)
    monkeypatch.setattr(local, "OPEN_S", 0.5)
    got = await hears(Local(Model()), [TALK] * 60, pace=0.01)
    guesses, finals = [len(t.split()) for t, f in got if not f], [t for t, f in got if f]
    assert guesses == sorted(guesses) and guesses[-1] > 20  # words already shown stay
    assert [len(t.split()) for t in finals] == [60]         # and the whole phrase is read once more at the end


async def test_silence_is_never_read():
    m = Model()
    assert await hears(Local(m), [QUIET] * 50) == [] and m.reads == 0


async def test_a_cloud_that_fails_leaves_our_words():
    async def broken(audio):
        raise RuntimeError("offline")

    async def good(audio):
        return "Краще"

    assert (await hears(Local(Model(), better=broken), [TALK] * 3))[-1] == ("слово слово слово", True)
    assert (await hears(Local(Model(), better=good), [TALK] * 3))[-1] == ("Краще", True)


async def test_the_model_is_fetched_once_and_checked(tmp_path, monkeypatch):
    import hashlib
    import io
    import tarfile

    import httpx

    files = {n: n.encode() * 50 for n in local.FILES}
    buf = io.BytesIO()
    with tarfile.open(fileobj=buf, mode="w:bz2") as tar:
        for n, data in {**files, "../evil.txt": b"x"}.items():
            info = tarfile.TarInfo(f"model/{n}")
            info.size = len(data)
            tar.addfile(info, io.BytesIO(data))
    asked = []

    def answer(request):
        asked.append(request.url.path)
        return httpx.Response(200, content=b"vad" if request.url.path.endswith("vad.onnx") else buf.getvalue())

    real = httpx.Client
    monkeypatch.setattr(httpx, "Client", lambda **kw: real(transport=httpx.MockTransport(answer), **kw))
    monkeypatch.setattr(local, "ARCHIVE_BYTES", len(buf.getvalue()))
    monkeypatch.setattr(local, "VAD", (local.VAD[0], hashlib.sha256(b"vad").hexdigest()))
    monkeypatch.setattr(local.LocalModel, "_load", lambda self, language: object())
    m = local.LocalModel(tmp_path / "models")
    with pytest.raises(RuntimeError, match="помилкою"):  # not the files we know
        await m.get()
    assert not m.here() and m.part is None and not list(m.folder.glob("*.onnx")) and not (m.folder / "download.part").exists()
    monkeypatch.setattr(local, "FILES", {n: hashlib.sha256(d).hexdigest() for n, d in files.items()})
    parts = []
    m.on_part = lambda: parts.append(m.part)
    await m.get()
    assert m.here() and m.loaded and parts[0] == 0.0 and parts[-1] is None
    assert sorted(p.name for p in m.folder.iterdir() if p.name != "download.lock") == sorted([*files, local.VAD[0]])
    n = len(asked)
    await m.close()
    await m.get()
    assert len(asked) == n
    await m.close()


class Line:
    """A made-up Google session: answers with the words given for it."""

    def __init__(self, messages, fail=None):
        self.messages, self.fail, self.sent, self.ended = messages, fail, [], asyncio.Event()

    async def send_realtime_input(self, audio=None, audio_stream_end=None):
        if self.fail:
            raise self.fail
        if audio is not None:
            self.sent.append(audio)
        if audio_stream_end:
            self.ended.set()

    async def receive(self):
        for m in self.messages:
            yield NS(server_content=m)
        self.messages = []
        await self.ended.wait()
        await asyncio.sleep(10)


def said(text="", guess="", turn=False):
    return NS(interim_input_transcription=NS(text=guess) if guess else None,
              input_transcription=NS(text=text, finished=False) if text else None, turn_complete=turn)


class Google:
    def __init__(self, *lines):
        self.lines, self.models = list(lines), []
        self.aio = NS(live=self)

    def connect(self, model, config):
        self.models.append(model)
        line = self.lines.pop(0)
        if isinstance(line, Exception):
            raise line

        class Open:
            async def __aenter__(self):
                return line

            async def __aexit__(self, *a):
                return False

        return Open()


async def test_google_shows_guesses_then_the_phrase_and_uses_the_older_model():
    line = Line([said(guess="Привіт"), said(guess="Привіт усім"), said("Привіт "), said("усім.")])
    g = Google(RuntimeError("404 model not found"), line)
    ear, out = recognizers.GoogleLive(client=g), []
    ear.feed(TALK)
    task = asyncio.create_task(ear.run(lambda t, f: out.append((t, f))))
    await asyncio.sleep(0.1)
    ear.finish()
    await asyncio.wait_for(task, 5)
    assert out == [("Привіт", False), ("Привіт усім", False), ("Привіт усім.", True)]
    assert g.models == list(recognizers.GOOGLE_MODELS)
    assert len(line.sent) == 1


async def test_google_keeps_the_sound_when_the_line_drops():
    good = Line([said("Далі.")])
    g = Google(Line([], fail=ConnectionError("dropped")), good)
    ear = recognizers.GoogleLive(client=g)
    ear.feed(TALK)
    task = asyncio.create_task(ear.run(lambda t, f: None))
    await asyncio.sleep(1.3)
    ear.finish()
    await asyncio.wait_for(task, 5)
    assert len(good.sent) == 1


async def test_a_wrong_key_is_said_in_words():
    ear = recognizers.GoogleLive(client=Google(RuntimeError("401 API key not valid")))
    ear.feed(TALK)
    with pytest.raises(RuntimeError, match="ключ Gemini"):
        await ear.run(lambda t, f: None)


# ---- the listener ----

class Source:
    def __init__(self, who):
        self.who, self.stopped = who, False

    def start(self, sink, fail):
        self.sink, self.fail = sink, fail

    def stop(self):
        self.stopped = True


class Ear:
    def __init__(self):
        self.fed, self.over = [], asyncio.Event()

    def feed(self, pcm):
        self.fed.append(pcm)

    async def run(self, say):
        self.say = say
        await self.over.wait()

    def finish(self):
        self.over.set()


@pytest.fixture
def kit(tmp_path, monkeypatch):
    monkeypatch.setattr(recognizers, "missing", lambda e: "" if e else "Обери, де розпізнавати мову")
    k = NS(sources={}, ears=[], typed=[], shown=[], now=[100.0], made=[])

    def source(who):
        k.sources[who] = Source(who)
        return k.sources[who]

    def make(*args):
        k.made.append(args)
        k.ears.append(Ear())
        return k.ears[-1]

    async def summary(model, text, wish=""):
        k.text = text
        return {"title": "Про сайт", "short": "Домовились.", "points": [], "tasks": [], "questions": []}

    monkeypatch.setattr(notes, "summary", summary)
    k.e = Ears(tmp_path, None, source, make, lambda t: k.typed.append(t) or "", lambda: k.now[0])
    k.e.set["engine"] = "google"
    heard = lambda st: st.get("signal", {}).get("type") == "captions" and k.shown.append(st["signal"])  # noqa: E731
    CONTROL.subscribe(heard)
    yield k
    CONTROL.unsubscribe(heard)


def ear(k, who):
    e = k.e.pipes[who].ear
    return getattr(e, "ear", e)  # the microphone is cleaned before the recognizer


async def settle():
    for _ in range(8):
        await asyncio.sleep(0.01)


async def test_nothing_listens_when_the_engine_cannot_work(kit, monkeypatch):
    monkeypatch.setattr(recognizers, "missing", lambda e: "Потрібен ключ")
    with pytest.raises(RuntimeError, match="ключ"):
        await kit.e.start("captions")
    assert not kit.sources and not kit.e.on


async def test_subtitles_are_shown_and_translated(kit, monkeypatch):
    async def translate(model, text, to, before):
        return "Привіт"

    monkeypatch.setattr(notes, "translate", translate)
    await kit.e.choose(translate="uk")
    await kit.e.start("captions")
    await settle()
    ear(kit, "them").say("Hel", False)
    ear(kit, "them").say("Hello.", True)
    await settle()
    lines = [e for e in kit.shown if e["state"] == "line"]
    assert [(e["text"], e["final"], e.get("tr")) for e in lines] == [("Hel", False, None), ("Hello.", True, None), ("Hello.", True, "Привіт")]
    assert len({e["id"] for e in lines}) == 1
    assert "me" not in kit.sources  # subtitles do not need the microphone
    await kit.e.stop("captions")
    assert kit.sources["them"].stopped and kit.shown[-1]["state"] == "off"


async def test_a_call_is_recorded_with_who_spoke_and_summed_up(kit):
    await kit.e.start("record")
    await settle()
    kit.now[0] = 105
    ear(kit, "them").say("Коли покажеш макет нам усім?", True)
    kit.now[0] = 106
    ear(kit, "me").say("коли покажеш макет нам усім", True)  # the microphone heard the speakers
    kit.now[0] = 110
    ear(kit, "me").say("У п'ятницю.", True)
    ear(kit, "them").say("Добре, дом", False)  # cut short by Stop: must not be lost
    rec = await kit.e.stop("record")
    assert [(x["who"], x["text"]) for x in kit.e.library.lines(rec["id"])] == [
        ("them", "Коли покажеш макет нам усім?"), ("me", "У п'ятницю."), ("them", "Добре, дом")]
    done = await kit.e.sum_up(rec["id"])
    assert (done["state"], done["title"]) == ("ready", "Про сайт")
    assert "Я" in kit.text and "п'ятницю" in kit.text
    assert [e["on"] for e in kit.shown if e["state"] == "rec"] == [True, False]


async def test_an_empty_recording_leaves_nothing(kit):
    await kit.e.start("record")
    assert await kit.e.stop("record") is None
    assert kit.e.library.list() == []


async def test_dictation_types_phrases_in_order(kit):
    await kit.e.start("dictate")
    await settle()
    assert kit.made[0][2:] == ("uk", True)
    for t in ("Перша.", "Друга."):
        ear(kit, "me").say(t, True)
    await settle()
    await asyncio.sleep(0.05)
    assert kit.typed == ["Перша. ", "Друга. "]
    await kit.e.stop("dictate")


async def test_a_recording_goes_on_without_a_microphone(kit):
    await kit.e.start("record")
    await settle()
    kit.sources["me"].fail("мікрофон не відкрився")
    await settle()
    assert kit.e.on == {"record"} and set(kit.e.pipes) == {"them"} and "ікрофон" in kit.e.error


async def test_a_dead_recognizer_ends_the_job_and_says_why(kit):
    await kit.e.start("captions")
    await settle()
    kit.sources["them"].fail("не вдалося відкрити звук")
    await settle()
    assert not kit.e.on and "звук" in kit.e.error


async def test_a_forgotten_dictation_ends_by_itself(kit, monkeypatch):
    await kit.e.start("dictate")
    kit.now[0] += 61
    await asyncio.sleep(1.2)
    assert not kit.e.on


async def test_choices_are_checked_and_kept(kit, tmp_path):
    with pytest.raises(ValueError):
        await kit.e.choose(engine="other")
    with pytest.raises(ValueError):
        await kit.e.choose(mic="yes")
    await kit.e.choose(place="top")
    assert json.loads((tmp_path / "ears.json").read_text("utf-8"))["place"] == "top"
    assert Ears(tmp_path / "new").set["engine"] == "pc"  # nothing goes to a cloud unless the person picked one


def test_echo():
    assert echo("коли покажеш макет", ["Коли покажеш макет?"])
    assert not echo("у п'ятницю покажу", ["Коли покажеш макет?"])
    assert not echo("так", ["так"])  # short answers are kept


# ---- files ----

@pytest.fixture(scope="module")
def clip(tmp_path_factory):
    av = pytest.importorskip("av")
    p = tmp_path_factory.mktemp("clip") / "lecture.mp4"
    with av.open(str(p), "w") as box:
        s = box.add_stream("aac", rate=44100, layout="stereo")
        for i in range(100):
            x = (np.sin(np.arange(i * 1024, (i + 1) * 1024) * 0.06) * 0.3).astype(np.float32)
            f = av.AudioFrame.from_ndarray(np.stack([x, x]), format="fltp", layout="stereo")
            f.sample_rate, f.pts = 44100, i * 1024
            box.mux(s.encode(f))
        box.mux(s.encode(None))
    return p


def test_the_sound_comes_out_of_a_video(clip):
    parts = list(media.sound(clip, 600))
    assert len(parts) == 1 and abs(len(parts[0][2]) / 16000 - 2.32) < 0.1
    cut = list(media.sound(clip, 1))
    assert sum(len(p[2]) for p in cut) == len(parts[0][2])
    assert [round(p[0], 2) for p in cut] == sorted(round(p[0], 2) for p in cut)


async def test_google_reads_a_file_with_voices_and_cleans_up(clip):
    word = lambda w, at: NS(word=w, start_offset=f"{at}s")  # noqa: E731
    parts = [NS(audio_transcription=NS(text="", speaker_label="spk_1", words=[word("Привіт", 0), word("усім.", 5)], start_offset=None)),
             NS(audio_transcription=NS(text="Добрий день.", speaker_label="spk_2", words=None, start_offset="6s"))]
    gone, steps = [], []

    async def upload(file, config):
        assert file.read(4) == b"fLaC"
        return NS(uri="u", name="files/1")

    async def generate(model, contents, config):
        return NS(candidates=[NS(content=NS(parts=parts))])

    async def delete(name):
        gone.append(name)

    client = NS(aio=NS(files=NS(upload=upload, delete=delete), models=NS(generate_content=generate)))
    out = await media.by_google(clip, steps.append, client)
    assert out == [{"at": 0.0, "who": "Голос 1", "text": "Привіт усім."}, {"at": 6.0, "who": "Голос 2", "text": "Добрий день."}]
    assert gone == ["files/1"] and steps[-1] == 1


async def test_a_file_becomes_a_summary_and_can_be_stopped(kit, monkeypatch):
    async def words(source, eng, voice, step):
        if source == "slow":
            await asyncio.sleep(30)
        return [{"at": 0, "who": "", "text": "Слова лекції"}], "lecture"

    monkeypatch.setattr(media, "transcribe", words)
    rec = await kit.e.take("/tmp/media.mp4", "Лекція")
    assert (rec["state"], rec["title"], rec["source"]) == ("ready", "Лекція", "Лекція")
    job = asyncio.create_task(kit.e.take("slow"))
    await settle()
    with pytest.raises(RuntimeError, match="попередній"):
        await kit.e.take("other")
    kit.e.cancel_file()
    with pytest.raises(RuntimeError, match="зупинено"):
        await job
    assert kit.e.job is None


async def test_not_a_media_file(tmp_path):
    bad = tmp_path / "a.mp4"
    bad.write_text("nope")
    with pytest.raises(RuntimeError, match="не відкривається"):
        await media.transcribe(str(bad), "pc", None, lambda p: None)
    with pytest.raises(RuntimeError, match="файлу немає"):
        await media.transcribe(str(tmp_path / "b.mp4"), "pc", None, lambda p: None)


def test_summary_survives_a_careless_model():
    s = notes.tidy('```json\n{"short": "Суть", "points": "одне", "tasks": ["зробити", {"what": ""}]}\n```')
    assert s["points"] == [] and s["tasks"] == [{"who": "", "what": "зробити", "when": ""}]
    assert notes.tidy("Просто текст")["short"] == "Просто текст"
    long = "рядок запису\n" * 5000
    parts = notes.pieces(long, 9000)
    assert "".join(parts) == long and max(map(len, parts)) <= 9000


# ---- the window ----

async def test_routes(tmp_path, monkeypatch):
    import httpx
    from fastapi import FastAPI

    from skynet_core.ears.routes import ears_router

    monkeypatch.setattr(recognizers, "missing", lambda e: "Потрібен ключ" if e == "groq" else "")
    e = Ears(tmp_path, None, Source, lambda *a: Ear())
    app = FastAPI()
    app.include_router(ears_router(e))
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app), base_url="http://x") as c:
        await c.put("/ears/set", json={"engine": "groq"})
        r = await c.post("/ears/on/captions")
        assert r.status_code == 400 and "ключ" in r.json()["detail"]["message"]
        assert (await c.put("/ears/set", json={"engine": "pc"})).json()["set"]["engine"] == "pc"
        assert (await c.put("/ears/set", json={"nope": 1})).status_code == 400
        assert (await c.post("/ears/on/record")).json()["on"] == ["record"]
        assert (await c.get("/ears/records")).json() == []  # the one that goes on is not in the list
        assert (await c.post("/ears/off/record")).json()["saved"] == ""
        rec = e.library.create("call", "Запис")
        e.library.add(rec["id"], {"at": 1, "who": "me", "text": "Так"})
        assert (await c.get(f"/ears/records/{rec['id']}")).json()["lines"][0]["text"] == "Так"
        assert "Так" in (await c.get(f"/ears/records/{rec['id']}/text")).text
        assert (await c.patch(f"/ears/records/{rec['id']}", json={"title": "Нова"})).json()["title"] == "Нова"
        assert (await c.delete(f"/ears/records/{rec['id']}")).status_code == 204
        assert (await c.get("/ears/records/..%2F..%2Fx")).status_code == 404
        assert (await c.post("/ears/file?name=a.exe", content=b"1")).status_code == 400
        got = []

        async def take(source, title="", wish=""):
            got.append((open(source, "rb").read(), title))

        monkeypatch.setattr(e, "take", take)
        assert (await c.post("/ears/file?name=Лекція.mp4", content=b"123")).status_code == 202
        await settle()
        assert got == [(b"123", "Лекція")]
    await e.close()


def test_the_window_microphone(tmp_path, monkeypatch):
    from fastapi import FastAPI
    from fastapi.testclient import TestClient
    from starlette.websockets import WebSocketDisconnect

    from skynet_core.ears.routes import ears_router

    monkeypatch.setattr(recognizers, "missing", lambda e: "")
    e = Ears(tmp_path, Model())
    app = FastAPI()
    app.include_router(ears_router(e, "tok"))
    with TestClient(app) as c:
        with c.websocket_connect("/ears/mic") as ws:
            ws.send_json({"token": "tok"})
            for p in [TALK] * 3 + [QUIET] * 2:
                ws.send_bytes(p)
            ws.send_json({"type": "end"})
            got = [ws.receive_json()]
            while got[-1]["type"] != "end":
                got.append(ws.receive_json())
            assert got[-2] == {"type": "words", "text": "слово слово слово", "final": True, "command": False}
        with c.websocket_connect("/ears/mic") as ws:
            ws.send_json({"token": "other"})
            with pytest.raises(WebSocketDisconnect):
                ws.receive_json()
        monkeypatch.setattr(recognizers, "missing", lambda e: "Потрібен ключ")
        with c.websocket_connect("/ears/mic") as ws:
            ws.send_json({"token": "tok"})
            assert ws.receive_json() == {"type": "error", "message": "Потрібен ключ"}


# ---- the agent ----

def test_own_files_go_to_the_cloud_only_after_a_question(monkeypatch):
    from skynet.tools import ears as t
    from skynet.tools.base import ALWAYS

    monkeypatch.setattr(t, "EARS", NS(set={"engine": "google"}))
    assert t._danger_file({"source": "C:/call.mp4"}) == ALWAYS
    assert t._danger_file({"source": "https://youtu.be/x"}) is None
    monkeypatch.setattr(t, "EARS", NS(set={"engine": "pc"}))
    assert t._danger_file({"source": "C:/call.mp4"}) is None


# ---- the zone ----

def test_zone_boxes_of_two_model_families():
    from skynet_core.zone import read_boxes

    assert read_boxes('```json\n[{"box_2d":[100,200,300,600],"text":"Так"}]\n```') == [{"x": 0.2, "y": 0.1, "w": 0.4, "h": 0.2, "text": "Так"}]
    assert read_boxes('[{"bbox_2d":[200,100,600,300],"text":"Так"}]')[0]["x"] == 0.2
    assert len(read_boxes('[{"box_2d":[0,0,50,50],"text":"a"},{"box_2d":[0,0,5')) == 1  # cut off
    assert read_boxes("нічого") == [] and read_boxes('[{"box_2d":[1],"text":"a"},{"text":"b"}]') == []


# ---- off means off ----

async def test_subtitles_go_off_at_once_while_the_recognizer_is_busy(kit):
    await kit.e.start("captions")
    await settle()
    ear(kit, "them").finish = lambda: None  # never answers
    t = time.monotonic()
    await kit.e.stop("captions")
    assert time.monotonic() - t < 1 and not kit.e.on and not kit.e.pipes
    assert kit.shown[-1]["state"] == "off"


async def test_a_recording_looks_off_before_its_last_words_are_read(kit):
    await kit.e.start("record")
    await settle()
    them = ear(kit, "them")
    them.finish = lambda: None
    ending = asyncio.create_task(kit.e.stop("record"))
    await settle()
    assert not kit.e.on and kit.e.state()["record"] is None
    again = asyncio.create_task(kit.e.toggle("record"))  # on, and off again before the first one ended
    await settle()
    await kit.e.toggle("record")
    them.say("Останнє слово.", True)
    them.over.set()
    rec = await ending
    await again
    assert [x["text"] for x in kit.e.library.lines(rec["id"])] == ["Останнє слово."]
    assert not kit.e.on and not kit.e.pipes


async def test_the_last_dictated_phrase_is_still_typed(kit):
    await kit.e.start("dictate")
    await settle()
    me = ear(kit, "me")
    me.finish = lambda: (me.say("Кінець.", True), me.over.set())
    await kit.e.stop("dictate")
    await settle()
    assert kit.typed == ["Кінець. "]


async def test_waiting_for_the_model_is_shown_and_can_be_stopped(kit):
    await kit.e.start("captions")
    await settle()
    ear(kit, "them").ready, kit.e.local.part = False, 0.42
    kit.now[0] += 3000  # a slow download is not a forgotten listener
    await asyncio.sleep(1.1)
    assert "42%" in kit.shown[-1]["text"] and kit.e.on
    await kit.e.stop("captions")
    assert not kit.e.on and kit.shown[-1]["state"] == "off"


async def test_silence_from_the_start_is_explained_once(kit):
    await kit.e.start("captions")
    kit.now[0] += 9
    await asyncio.sleep(2.2)
    assert [e["text"][:9] for e in kit.shown if e["state"] == "note"] == ["Поки тихо"]


async def test_an_empty_recording_says_so(kit):
    await kit.e.start("record")
    await kit.e.stop("record")
    assert "порожній" in kit.e.error and kit.shown[-1]["state"] == "note"


async def test_who_stops_waiting_does_not_start_a_second_download(tmp_path, monkeypatch):
    m, calls = local.LocalModel(tmp_path), []

    async def fetch():
        calls.append(1)
        await asyncio.sleep(0.1)

    monkeypatch.setattr(m, "_fetch", fetch)
    monkeypatch.setattr(m, "_load", lambda language: object())
    first = asyncio.create_task(m.get("uk"))
    await asyncio.sleep(0.02)
    first.cancel()
    await m.get("uk")
    assert calls == [1] and m.loaded
    await m.close()


def test_a_missing_sound_module_is_told_at_once():
    said, src = [], capture.Speakers()
    src.open = lambda: (_ for _ in ()).throw(capture.NoModule("бракує модуля"))
    t = time.monotonic()
    src._run(lambda pcm: None, said.append)
    assert said == ["бракує модуля"] and time.monotonic() - t < 0.5
