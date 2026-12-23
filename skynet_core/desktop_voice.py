"""Voice for the Tauri window: speech recognition of what the window records (Whisper, on this PC) and
spoken answers (our own voice, own_voice.py; Microsoft voices only by choice or until ours is fetched). Shapes follow what desktop/ui expects.

The window records the microphone itself and streams 16 kHz PCM over WebSocket /voice/stream (stt_stream.py):
live words while you speak, Silero VAD against noise, one careful final pass (locally or in the cloud).
POST /voice/transcribe is the fallback when the stream is down.
"""

from __future__ import annotations

import asyncio
import io
import logging
import os
import time
from pathlib import Path
from typing import Any, Callable

from fastapi import APIRouter, HTTPException, Request, WebSocket
from fastapi.responses import Response
from pydantic import BaseModel, Field

from . import own_voice
from .own_voice import OwnVoice
from .voice import clean_for_speech

log = logging.getLogger(__name__)

# Microsoft neural voice, speed, pitch: chosen by hand (online_*), or standing in while our own voice is being fetched.
VOICES: dict[str, tuple[str, str, str]] = {
    "male": ("uk-UA-OstapNeural", "+5%", "+0Hz"), "female": ("uk-UA-PolinaNeural", "+5%", "+0Hz"),
    "female2": ("uk-UA-PolinaNeural", "+12%", "+6Hz"),
    "online_male": ("uk-UA-OstapNeural", "+5%", "+0Hz"), "online_female": ("uk-UA-PolinaNeural", "+5%", "+0Hz"),
    "jarvis": ("uk-UA-OstapNeural", "-8%", "-10Hz"), "friday": ("uk-UA-PolinaNeural", "+10%", "+4Hz"),
    "alfred": ("uk-UA-OstapNeural", "-12%", "-6Hz"), "eva": ("uk-UA-PolinaNeural", "+4%", "+8Hz"),
}
STT_MODELS = {
    "small": "Whisper Small — швидко, добре для коротких команд",
    "medium": "Whisper Medium — точніше, повільніше на процесорі",
    "large-v3-turbo": "Whisper Large v3 Turbo — найточніше для української (краще з відеокартою)",
}
ALIASES = {"large-v3": "large-v3-turbo", "turbo": "large-v3-turbo"}
CLOUD_STT = {"groq": ("Groq", "GROQ_API_KEY"), "openai": ("OpenAI", "OPENAI_API_KEY")}
MAX_AUDIO = 25 * 1024 * 1024


class SpeakIn(BaseModel):
    text: str = Field(max_length=5000)
    voice: str = "male"


async def synthesize(text: str, voice: str = "male") -> bytes:
    """MP3 of the text in a Ukrainian Microsoft voice (needs internet)."""
    import edge_tts

    text = clean_for_speech(text, 1500)
    if not text:
        raise ValueError("нема що озвучувати")
    name, rate, pitch = VOICES.get(voice) or ((voice, "+5%", "+0Hz") if "Neural" in voice else VOICES["female" if voice.startswith("female") else "male"])
    buf = io.BytesIO()
    async for chunk in edge_tts.Communicate(text, name, rate=rate, pitch=pitch).stream():
        if chunk["type"] == "audio":
            buf.write(chunk["data"])
    if not buf.getvalue():
        raise RuntimeError("сервіс озвучки нічого не повернув")
    return buf.getvalue()


class Recognizer:
    """Loads Whisper on first use and keeps it; switching the model reloads it in the background."""

    def __init__(self, model: str) -> None:
        if model.startswith("cloud:") and model.split(":", 1)[1] in CLOUD_STT:
            self.cloud, model = model, os.environ.get("SKYNET_STT_LOCAL_MODEL") or "small"
        else:
            self.cloud = ""
        self.choice = ALIASES.get(model, model) if model in STT_MODELS or model in ALIASES else "small"
        self.own: Any = None  # ears.local.LocalModel: quicker and better at Ukrainian than Whisper, once it is fetched
        self._stt: Any = None
        self._lock = asyncio.Lock()

    @property
    def engine(self) -> str:
        """What answers the final text: "cloud:groq", "cloud:openai" or the local model id."""
        return self.cloud or self.choice

    def use(self, model: str) -> None:
        if model.startswith("cloud:"):
            pid = model.split(":", 1)[1]
            if pid not in CLOUD_STT:
                raise ValueError(f"Невідомий хмарний рушій «{pid}»")
            from .stt_stream import cloud_key

            if not cloud_key(pid):
                raise ValueError(f"Спершу підключи ключ {CLOUD_STT[pid][0]}")
            self.cloud = model  # live words stay local (when Whisper is installed), the final text comes from the cloud
            return
        model = ALIASES.get(model, model)
        if model not in STT_MODELS:
            raise ValueError(f"Невідома модель «{model}». Є: {', '.join(STT_MODELS)}")
        self.cloud = ""
        if model != self.choice:
            self.choice, self._stt = model, None

    async def get(self) -> Any:
        async with self._lock:
            if self._stt is None:
                from .stt_stream import pick_device
                from .voice import Transcriber

                device = await asyncio.to_thread(pick_device)  # the CPU when the local Qwen fills the GPU
                cpu_model = self.choice if device == "cpu" else "small"
                self._stt = await asyncio.to_thread(Transcriber, self.choice, device, None, cpu_model)
            return self._stt

    def loaded_sync(self) -> Any:
        if self._stt is None:
            raise RuntimeError("розпізнавання ще не завантажене")
        return self._stt

    def info(self) -> dict[str, Any]:
        active = ""
        if self._stt is not None:
            active = f"{getattr(self._stt, 'model_name', self.choice)} на {'відеокарті' if self._stt.device == 'cuda' else 'процесорі'}"
        if self.cloud:
            pid = self.cloud.split(":", 1)[1]
            active = f"{CLOUD_STT[pid][0]} (хмара)" + (f", слова наживо: {active}" if active else "")
        return {"model": self.engine, "active": active,
                "options": [{"id": k, "name": v} for k, v in STT_MODELS.items()]}

    async def transcribe_bytes(self, data: bytes, language: str | None) -> str:
        audio = await asyncio.to_thread(decode_16k, data)
        if self.cloud:
            from .stt_stream import cloud_transcribe

            try:
                return await cloud_transcribe(self.cloud.split(":", 1)[1], audio, language)
            except Exception:  # noqa: BLE001 - offline or the key ran out: the local model answers
                pass
        if self.own and self.own.here():
            await self.own.get("uk" if language == "uk" else "")
            return await asyncio.to_thread(self.own.text, audio, "uk" if language == "uk" else "")
        stt = await self.get()
        if language:
            stt.language = language
        return await asyncio.to_thread(stt.transcribe, audio)


def decode_16k(data: bytes) -> Any:
    """WAV/MP3/OGG/FLAC bytes -> mono float32 at 16 kHz (what Whisper wants), without PyAV."""
    import numpy as np
    import soundfile as sf

    try:
        audio, rate = sf.read(io.BytesIO(data), dtype="float32", always_2d=True)
    except Exception as e:  # noqa: BLE001
        raise ValueError(f"не можу прочитати аудіо ({e})") from e
    mono = audio.mean(axis=1)
    if rate != 16000 and len(mono):
        n = int(round(len(mono) * 16000 / rate))
        mono = np.interp(np.linspace(0, len(mono) - 1, n), np.arange(len(mono)), mono).astype(np.float32)
    return mono


def voice_router(get_agent: Callable[[], Any], save_env: Callable[[str, str | None], None], token: str | None = None,
                 own: OwnVoice | None = None) -> APIRouter:
    router = APIRouter()
    token = token if token is not None else os.environ.get("SKYNET_API_TOKEN", "")
    rec = router.recognizer = Recognizer(os.environ.get("SKYNET_STT_WINDOW_MODEL") or os.environ.get("SKYNET_STT_CPU_MODEL") or "small")

    async def sound(text: str, voice: str) -> tuple[bytes, str]:
        if own and voice in own_voice.VOICES:
            if own.here():
                try:
                    words = clean_for_speech(text, 1500)
                    if not words:
                        raise ValueError("нема що озвучувати")
                    return await own.say(words, voice), "audio/wav"
                except ValueError:
                    raise
                except Exception as e:  # noqa: BLE001 - not installed, or broken files: better another voice than silence
                    log.warning("own voice: %s", e)
                    own.error = f"голос не запустився: {str(e)[:160]}"
            else:
                own.fetch()  # this time Microsoft answers, the next one is ours
        return await synthesize(text, voice), "audio/mpeg"

    @router.get("/voice/own")
    async def own_state() -> dict[str, Any]:
        return own.state() if own else {"here": False, "part": None, "error": ""}

    @router.post("/voice/own", status_code=202)
    async def own_fetch() -> dict[str, bool]:
        if own:
            own.fetch()
        return {"ok": True}

    @router.post("/voice/speak")
    async def speak(body: SpeakIn) -> Response:
        if body.voice == "off":
            raise HTTPException(400, {"message": "Озвучку вимкнено"})
        try:
            audio, kind = await sound(body.text, body.voice)
        except ValueError as e:
            raise HTTPException(400, {"message": str(e)}) from None
        except Exception as e:  # noqa: BLE001 - offline or the service refused
            raise HTTPException(400, {"message": own.error if own and own.error else "Голос ще не завантажений, а інтернету немає"}) from None
        return Response(audio, media_type=kind, headers={"Cache-Control": "no-store"})

    @router.post("/voice/transcribe")
    async def transcribe(request: Request, language: str = "uk") -> dict[str, str]:
        data = await request.body()
        if len(data) > MAX_AUDIO:
            raise HTTPException(400, {"message": "Запис завеликий"})
        if len(data) < 1000:
            return {"text": ""}
        try:
            text = await rec.transcribe_bytes(data, language or None)
        except ImportError:
            raise HTTPException(400, {"message": "Розпізнавання не встановлено: запусти setup.bat (extra «voice»)"}) from None
        except Exception as e:  # noqa: BLE001
            raise HTTPException(400, {"message": f"Розпізнавання не вдалося: {type(e).__name__}: {str(e)[:200]}"}) from None
        return {"text": text}

    @router.get("/voice/engine")
    async def engine() -> dict[str, Any]:
        return rec.info()

    @router.put("/voice/engine")
    async def engine_set(body: dict[str, str]) -> dict[str, Any]:
        model = str(body.get("model", ""))
        try:
            rec.use(model)
        except ValueError as e:
            raise HTTPException(400, {"message": str(e)}) from None
        save_env("SKYNET_STT_WINDOW_MODEL", rec.engine)
        if rec.cloud:
            save_env("SKYNET_STT_LOCAL_MODEL", rec.choice)
        return rec.info()

    @router.post("/voice/engine/test")
    async def engine_test() -> dict[str, Any]:
        phrase = "Привіт, це перевірка розпізнавання мови."
        try:
            audio, _ = await sound(phrase, "male")
        except Exception as e:  # noqa: BLE001
            return {"ok": False, "text": "", "ms": 0, "engine": rec.choice, "error": f"не вдалося озвучити фразу: {type(e).__name__}"}
        t = time.perf_counter()
        try:
            if rec.cloud:
                from .stt_stream import cloud_transcribe

                text = await cloud_transcribe(rec.cloud.split(":", 1)[1], audio, "uk")
            else:
                text = await rec.transcribe_bytes(audio, "uk")
        except Exception as e:  # noqa: BLE001
            return {"ok": False, "text": "", "ms": 0, "engine": rec.choice, "error": f"{type(e).__name__}: {str(e)[:200]}"}
        return {"ok": bool(text), "text": text, "ms": round((time.perf_counter() - t) * 1000), "engine": rec.info()["active"] or rec.choice}

    # Cloud speech-to-text (Groq, OpenAI). Keys live in the core .env, the same ones the chat providers use.
    # Cloud voices for answers (ElevenLabs) are not in this core yet.
    @router.get("/voice/cloud")
    async def cloud() -> list[dict[str, Any]]:
        return [{"id": pid, "name": title, "connected": bool(os.environ.get(env)), "voices": []}
                for pid, (title, env) in CLOUD_STT.items()]

    def cloud_pid(pid: str) -> str:
        if pid not in CLOUD_STT:
            raise HTTPException(400, {"message": "Цей хмарний сервіс у цьому ядрі ще не підключається"})
        return pid

    @router.put("/voice/cloud/{pid}")
    async def cloud_put(pid: str, body: dict[str, str]) -> dict[str, Any]:
        key = str(body.get("key", "")).strip()
        if not key or len(key) > 400:
            raise HTTPException(400, {"message": "Встав ключ API"})
        save_env(CLOUD_STT[cloud_pid(pid)][1], key)
        return {"id": pid, "connected": True}

    @router.delete("/voice/cloud/{pid}")
    async def cloud_delete(pid: str) -> dict[str, Any]:
        save_env(CLOUD_STT[cloud_pid(pid)][1], None)
        if rec.cloud == f"cloud:{pid}":
            rec.cloud = ""
            save_env("SKYNET_STT_WINDOW_MODEL", rec.choice)
        return {"id": pid, "connected": False}

    @router.post("/voice/cloud/{pid}/test")
    async def cloud_test(pid: str) -> dict[str, Any]:
        from .stt_stream import cloud_transcribe

        cloud_pid(pid)
        try:
            audio = await synthesize("Привіт, це перевірка розпізнавання.", "male")
        except Exception:  # noqa: BLE001 - no Microsoft voice offline: a second of silence still checks the key
            import numpy as np

            from .stt_stream import wav_bytes

            audio = wav_bytes(np.zeros(16000, dtype=np.float32))
        t = time.perf_counter()
        try:
            text = await cloud_transcribe(pid, audio, "uk")
        except Exception as e:  # noqa: BLE001
            raise HTTPException(400, {"message": str(e)}) from None
        return {"ok": True, "detail": f"Ключ підійшов · {round((time.perf_counter() - t) * 1000)} мс" + (f" · почув «{text}»" if text else "")}

    @router.websocket("/voice/stream")
    async def stream(ws: WebSocket) -> None:
        """Live recognition: the token comes as the first message (the window's WebSocket cannot send headers)."""
        from .stt_stream import serve

        await ws.accept()
        await serve(ws, rec, token, rec.engine)

    return router


def models_dir_hint() -> str:
    d = os.environ.get("SKYNET_MODELS_DIR")
    return str(Path(d)) if d else "кеш Hugging Face"
