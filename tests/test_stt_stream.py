"""Live speech recognition over WebSocket /voice/stream and cloud speech-to-text (no microphone, no real Whisper)."""
from __future__ import annotations

import json

import httpx
import numpy as np
import pytest
from fastapi.testclient import TestClient

from skynet_core import desktop_voice as dv
from skynet_core import stt_stream
from skynet_core.server import create_app
from conftest import ScriptedLLM


def test_agree_keeps_the_common_start():
    assert stt_stream.agree("відкрий теле", "відкрий телеграм і") == "відкрий"
    assert stt_stream.agree("відкрий телеграм", "Відкрий телеграм, будь ласка") == "Відкрий телеграм,"
    assert stt_stream.agree("", "привіт") == ""


def test_pcm_roundtrip():
    audio = (np.sin(np.linspace(0, 100, 16000)) * 0.5).astype(np.float32)
    wav = stt_stream.wav_bytes(audio)
    assert wav[:4] == b"RIFF"
    pcm = (audio * 32767).astype("<i2").tobytes()
    back = stt_stream.pcm16_to_float(pcm)
    assert len(back) == 16000 and abs(float(back.max()) - 0.5) < 0.01


def test_device_leaves_the_gpu_to_qwen(monkeypatch):
    monkeypatch.delenv("SKYNET_STT_DEVICE", raising=False)
    monkeypatch.setattr(stt_stream, "gpu_free_mb", lambda: 300)  # Qwen holds the 4 GB card
    assert stt_stream.pick_device() == "cpu"
    monkeypatch.setattr(stt_stream, "gpu_free_mb", lambda: 3000)
    assert stt_stream.pick_device() == "auto"
    monkeypatch.setattr(stt_stream, "gpu_free_mb", lambda: None)
    assert stt_stream.pick_device() == "cpu"


class FakeRec:
    """Stands in for desktop_voice.Recognizer: each pass hears one more word."""

    def __init__(self, phrases):
        self.phrases = list(phrases)
        self.passes = 0

    async def get(self):
        return self

    def loaded_sync(self):
        return self

    def transcribe(self, audio):
        self.passes += 1
        return self.phrases[min(self.passes, len(self.phrases)) - 1]


async def test_session_partials_grow_and_final(monkeypatch):
    monkeypatch.setattr(stt_stream, "has_speech", lambda a: True)
    rec = FakeRec(["відкрий", "відкрий теле", "відкрий телеграм", "Відкрий Telegram."])
    s = stt_stream.StreamSession(rec)
    shown = []
    for _ in range(3):
        s.feed(b"\x01\x00" * 8000)  # 0.5 s
        s.next_at = 0
        out = await s.partial()
        shown.append(out["stable"])
    assert shown == ["", "відкрий", "відкрий"] and out["speech"] is True
    assert await s.final("small") == "Відкрий Telegram."


async def test_noise_is_not_speech(monkeypatch):
    monkeypatch.setattr(stt_stream, "has_speech", lambda a: False)
    rec = FakeRec(["щось"])
    s = stt_stream.StreamSession(rec)
    s.feed(b"\x01\x00" * 16000)
    assert (await s.partial())["speech"] is False
    assert await s.final("small") == "" and rec.passes == 0


async def test_cloud_final_and_fallback(monkeypatch):
    monkeypatch.setattr(stt_stream, "has_speech", lambda a: True)
    monkeypatch.setenv("GROQ_API_KEY", "gsk_test")
    seen = {}

    def handler(request: httpx.Request) -> httpx.Response:
        seen["auth"] = request.headers["authorization"]
        seen["body"] = request.content
        return httpx.Response(200, json={"text": "Скайнет, відкрий Qwen"})

    real = httpx.AsyncClient
    monkeypatch.setattr(httpx, "AsyncClient", lambda **kw: real(transport=httpx.MockTransport(handler), **kw))
    s = stt_stream.StreamSession(FakeRec(["локально"]))
    s.feed(b"\x01\x00" * 16000)
    assert await s.final("cloud:groq") == "Скайнет, відкрий Qwen"
    assert seen["auth"] == "Bearer gsk_test" and b"whisper-large-v3-turbo" in seen["body"] and b'name="language"' in seen["body"]
    monkeypatch.setattr(httpx, "AsyncClient",
                        lambda **kw: real(transport=httpx.MockTransport(lambda r: httpx.Response(500, text="x")), **kw))
    assert await s.final("cloud:groq") == "локально"  # the cloud failed: the local pass answers


def test_websocket_protocol(cfg, tmp_path, monkeypatch):
    monkeypatch.setenv("SKYNET_ENV_FILE", str(tmp_path / ".env"))
    monkeypatch.setattr(stt_stream, "has_speech", lambda a: True)
    rec = FakeRec(["привіт", "привіт скайнет", "Привіт, Скайнет!"])

    async def fake_get(self):
        return rec

    monkeypatch.setattr(dv.Recognizer, "get", fake_get)
    monkeypatch.setattr(dv.Recognizer, "loaded_sync", lambda self: rec)
    with TestClient(create_app(cfg, llm=ScriptedLLM([]), token="tok", ui_dir=None)) as c:
        with c.websocket_connect("/voice/stream") as ws:
            ws.send_text(json.dumps({"type": "auth", "token": "tok", "language": "uk"}))
            assert ws.receive_json()["type"] == "ready"
            ws.send_text(json.dumps({"type": "reset"}))
            ws.send_bytes(b"\x01\x00" * 8000)
            first = ws.receive_json()
            assert first["type"] == "partial" and first["speech"] is True
            ws.send_text(json.dumps({"type": "final"}))
            msg = ws.receive_json()
            while msg["type"] == "partial":
                msg = ws.receive_json()
            assert msg["type"] == "final" and msg["text"]
        with c.websocket_connect("/voice/stream") as ws:
            ws.send_text(json.dumps({"type": "auth", "token": "wrong"}))
            assert ws.receive_json() == {"type": "error", "message": "Невірний токен"}


def test_cloud_key_routes(cfg, tmp_path, monkeypatch):
    monkeypatch.setenv("SKYNET_ENV_FILE", str(tmp_path / ".env"))
    monkeypatch.delenv("GROQ_API_KEY", raising=False)

    async def fake_cloud(pid, audio, language="uk", timeout=20):
        return "привіт"

    async def fake_tts(text, voice="male"):
        return stt_stream.wav_bytes(np.zeros(16000, dtype=np.float32))

    monkeypatch.setattr(stt_stream, "cloud_transcribe", fake_cloud)
    monkeypatch.setattr(dv, "synthesize", fake_tts)
    with TestClient(create_app(cfg, llm=ScriptedLLM([]), token="", ui_dir=None)) as c:
        assert c.put("/voice/engine", json={"model": "cloud:groq"}).status_code == 400  # no key yet
        assert c.put("/voice/cloud/groq", json={"key": "gsk_abc"}).json()["connected"] is True
        assert "GROQ_API_KEY=gsk_abc" in (tmp_path / ".env").read_text(encoding="utf-8")
        assert "Ключ підійшов" in c.post("/voice/cloud/groq/test").json()["detail"]
        assert c.put("/voice/engine", json={"model": "cloud:groq"}).json()["model"] == "cloud:groq"
        assert c.post("/voice/engine/test").json()["text"] == "привіт"
        c.delete("/voice/cloud/groq")
        assert c.get("/voice/engine").json()["model"] != "cloud:groq"
        assert c.put("/voice/cloud/elevenlabs", json={"key": "x"}).status_code == 400
