"""Skynet's own voice: what is said for digits and signs, the level of the sound, and what answers when it is not there."""

from __future__ import annotations

import io
import json
import shutil
import subprocess
import wave
from pathlib import Path

import numpy as np
import pytest
from conftest import ScriptedLLM
from fastapi.testclient import TestClient

from skynet_core import desktop_voice, own_voice
from skynet_core.own_voice import FILES, OwnVoice, tidy
from skynet_core.server import create_app
from skynet_core.spoken import aloud, number, ordinal


@pytest.mark.parametrize(("text", "said"), [
    ("Квиток коштує 220 грн, сеанс о 19:30.", "Квиток коштує двісті двадцять гривень, сеанс о дев'ятнадцятій тридцять."),
    ("Зараз -7 °C, вологість 85%", "Зараз мінус сім градусів, вологість вісімдесят п'ять відсотків"),
    ("24.12.2026 і 3 березня", "двадцять четвертого грудня дві тисячі двадцять шостого року і третього березня"),
    ("У 2026 році 2 людини", "У дві тисячі двадцять шостому році дві людини"),
    ("21 000 грн, 3,5 км, 1 завдання", "двадцять одна тисяча гривень, три кома п'ять кілометра, одне завдання"),
    ("до 18:05, на 3:00", "до вісімнадцятої нуль п'ять, на третю"),
    ("$5 і 1 хв", "п'ять доларів і одна хвилина"),
    ("версія 2.0.4", "версія два, нуль, чотири"),
    ("Wi-Fi 6, т. д. і ЗСУ", "Wi-Fi шість, так далі і зе-ес-у"),
    ("Перше\nДруге", "Перше. Друге"),
])
def test_signs_are_said_as_words(text, said):
    assert aloud(text) == said


def test_nothing_is_left_in_digits():
    for n in (*range(2100), 10**6, 2_345_678, 10**9):
        assert not any(c.isdigit() for c in aloud(f"Маю {n} штук"))
    assert number(1_002_011, "f") == "мільйон дві тисячі одинадцять" and ordinal(103, "ій") == "сто третій"


def test_pieces_have_one_level_and_no_long_silence():
    rate = 44100
    talk = np.sin(np.arange(rate) * 0.05).astype(np.float32)
    quiet = np.zeros(rate, np.float32)
    out = [tidy(np.concatenate([quiet, talk * k, quiet]), rate) for k in (0.03, 0.3)]
    assert all(len(o) < rate * 1.3 for o in out)
    assert abs(np.abs(out[0]).max() - np.abs(out[1]).max()) < 0.02
    assert len(tidy(quiet, rate)) == rate


def test_our_voice_answers_and_microsoft_only_stands_in(cfg, tmp_path, monkeypatch):
    monkeypatch.setenv("SKYNET_MODELS_DIR", str(tmp_path))
    async def microsoft(text, voice="male"):
        return b"mp3" + voice.encode()

    async def ours(self, text, voice="male", speed=1.0):
        if text == "Зламайся":
            raise ImportError("sherpa_onnx")
        return b"RIFF" + voice.encode()

    monkeypatch.setattr(desktop_voice, "synthesize", microsoft)
    monkeypatch.setattr(OwnVoice, "say", ours)
    with TestClient(create_app(cfg, llm=ScriptedLLM([]), token="", ui_dir=None)) as c:
        def speak(voice, text="Привіт"):
            r = c.post("/voice/speak", json={"text": text, "voice": voice})
            return r.headers["content-type"], r.content

        assert speak("male") == ("audio/mpeg", b"mp3male")  # not fetched yet
        folder = tmp_path / "supertonic-3"
        folder.mkdir()
        for n in FILES:
            (folder / n).write_bytes(b"x")
        assert c.get("/voice/own").json()["here"] is True
        assert speak("female2") == ("audio/wav", b"RIFFfemale2")
        assert speak("online_female") == ("audio/mpeg", b"mp3online_female")
        assert speak("male", "Зламайся") == ("audio/mpeg", b"mp3male") and "не запустився" in c.get("/voice/own").json()["error"]


async def test_a_failed_download_is_explained(tmp_path):
    v = OwnVoice(tmp_path)
    await v.fetch()
    assert v.state() == {"here": False, "part": None, "error": "tests do not fetch models"}


async def test_the_sound_is_a_wav(tmp_path, monkeypatch):
    class Out:
        samples, sample_rate = (np.sin(np.arange(44100) * 0.05) * 0.1).tolist(), 44100

    class Tts:
        def generate(self, text, how):
            self.got = text, how.sid, how.extra["lang"]
            return Out

    pytest.importorskip("sherpa_onnx")
    v, tts = OwnVoice(tmp_path), Tts()
    monkeypatch.setattr(v, "_load", lambda: tts)
    with wave.open(io.BytesIO(await v.say("Маю 2 справи", "female"))) as w:
        assert w.getframerate() == 44100 and w.getnframes() > 40000
    assert tts.got == ("Маю дві справи", own_voice.VOICES["female"], "uk")
    await v.close()


@pytest.mark.skipif(not shutil.which("node"), reason="needs node")
def test_the_window_cuts_an_answer_into_sentences():
    src = (Path(__file__).parents[1] / "desktop/ui/v2/core/voice.js").read_text(encoding="utf-8")
    code = src[src.index("const bare ="):src.index("const HALT")] + src[src.index("export function cut"):src.index("/** Says a text")].replace("export ", "")
    code += """
const all = (t) => { const out = []; for (let n; t && (n = cut(t, !out.length, true)); t = t.slice(n)) out.push(t.slice(0, n).trim()); return out; };
console.log(JSON.stringify([all('Привіт, друже! Є 3.5 ГБ на т. д. диску. Далі?'), all('1. Купити хліб\\n2. Подзвонити мамі'), cut('Ще не дописане речення', true, false),
  all('Це дуже довге перше речення, яке тягнеться і тягнеться, щоб голос не мовчав, поки його допишуть до самого кінця разом').length]));"""
    out = json.loads(subprocess.run(["node", "-e", code], capture_output=True, text=True, check=True).stdout)
    assert out == [["Привіт, друже!", "Є 3.5 ГБ на т. д. диску.", "Далі?"], ["1. Купити хліб", "2. Подзвонити мамі"], 0, 2]
