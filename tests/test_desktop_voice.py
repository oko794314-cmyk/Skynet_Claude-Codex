"""Voice routes of the window, with the speech services replaced by fakes."""

from __future__ import annotations

import io

import numpy as np
import soundfile as sf
from conftest import ScriptedLLM
from fastapi.testclient import TestClient

from skynet_core import desktop_voice as dv
from skynet_core.server import create_app


def wav(seconds: float = 1.0, rate: int = 48000) -> bytes:
    buf = io.BytesIO()
    t = np.linspace(0, seconds, int(rate * seconds), endpoint=False)
    sf.write(buf, (0.2 * np.sin(2 * np.pi * 220 * t)).astype(np.float32), rate, format="WAV")
    return buf.getvalue()


def test_decode_resamples_to_16k_mono():
    audio = dv.decode_16k(wav(1.0, 48000))
    assert audio.dtype == np.float32 and abs(len(audio) - 16000) <= 1


def test_voice_routes(cfg, tmp_path, monkeypatch):
    monkeypatch.delenv("OPENAI_API_KEY", raising=False)
    monkeypatch.delenv("GROQ_API_KEY", raising=False)
    monkeypatch.setenv("SKYNET_ENV_FILE", str(tmp_path / ".env"))
    heard: list = []

    async def fake_tts(text, voice="male"):
        return b"ID3fake-mp3:" + text.encode()

    class FakeSTT:
        language, device, model_name = "uk", "cpu", "small"

        def transcribe(self, audio):
            heard.append(len(audio))
            return "привіт скайнет"

    async def fake_get(self):
        return FakeSTT()

    monkeypatch.setattr(dv, "synthesize", fake_tts)
    monkeypatch.setattr(dv.Recognizer, "get", fake_get)
    with TestClient(create_app(cfg, llm=ScriptedLLM([]), token="", ui_dir=None)) as c:
        r = c.post("/voice/speak", json={"text": "Привіт", "voice": "female"})
        assert r.status_code == 200 and r.headers["content-type"] == "audio/mpeg" and r.content.endswith("Привіт".encode())
        assert c.post("/voice/speak", json={"text": "x", "voice": "off"}).status_code == 400
        assert c.post("/voice/transcribe?language=uk", content=wav()).json() == {"text": "привіт скайнет"}
        assert heard == [16000]
        assert c.post("/voice/transcribe", content=b"tiny").json() == {"text": ""}
        eng = c.get("/voice/engine").json()
        assert eng["model"] == "small" and {o["id"] for o in eng["options"]} >= {"small", "large-v3-turbo"}
        assert c.put("/voice/engine", json={"model": "large-v3"}).json()["model"] == "large-v3-turbo"
        assert "SKYNET_STT_WINDOW_MODEL=large-v3-turbo" in (tmp_path / ".env").read_text(encoding="utf-8")
        assert c.put("/voice/engine", json={"model": "cloud:openai"}).status_code == 400  # no OpenAI key yet
        assert {p["id"]: p["connected"] for p in c.get("/voice/cloud").json()} == {"groq": False, "openai": False}
