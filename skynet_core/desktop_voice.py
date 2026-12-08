"""Voice for the Tauri window: speech recognition of what the window records (Whisper, on this PC) and
spoken answers (Microsoft voices through edge-tts). Shapes follow what desktop/ui expects.

The window records the microphone itself and sends WAV over HTTP; live word-by-word streaming
(/voice/stream) is not here yet, so the window falls back to HTTP on its own.
"""

from __future__ import annotations

import asyncio
import io
import os
import time
from pathlib import Path
from typing import Any, Callable

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import Response
from pydantic import BaseModel, Field

# The window's voice ids -> Microsoft neural voice, speed, pitch. The window's "local" voices (Piper in Skynet5)
# also go through Microsoft here, so they need internet too.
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
MAX_AUDIO = 25 * 1024 * 1024


class SpeakIn(BaseModel):
    text: str = Field(max_length=5000)
    voice: str = "male"


async def synthesize(text: str, voice: str = "male") -> bytes:
    """MP3 of the text in a Ukrainian Microsoft voice (needs internet)."""
    import edge_tts

    from .voice import clean_for_speech

    text = clean_for_speech(text, 1500)
    if not text:
        raise ValueError("нема що озвучувати")
    name, rate, pitch = VOICES.get(voice) or ((voice, "+5%", "+0Hz") if "Neural" in voice else VOICES["male"])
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
        self.choice = ALIASES.get(model, model) if model in STT_MODELS or model in ALIASES else "small"
        self._stt: Any = None
        self._lock = asyncio.Lock()

    def use(self, model: str) -> None:
        model = ALIASES.get(model, model)
        if model not in STT_MODELS:
            raise ValueError(f"Невідома модель «{model}». Є: {', '.join(STT_MODELS)}")
        if model != self.choice:
            self.choice, self._stt = model, None

    async def get(self) -> Any:
        async with self._lock:
            if self._stt is None:
                from .voice import Transcriber

                self._stt = await asyncio.to_thread(Transcriber, self.choice, None, None, self.choice)
            return self._stt

    def info(self) -> dict[str, Any]:
        active = ""
        if self._stt is not None:
            active = f"{getattr(self._stt, 'model_name', self.choice)} на {'відеокарті' if self._stt.device == 'cuda' else 'процесорі'}"
        return {"model": self.choice, "active": active,
                "options": [{"id": k, "name": v} for k, v in STT_MODELS.items()]}

    async def transcribe_bytes(self, data: bytes, language: str | None) -> str:
        stt = await self.get()
        if language:
            stt.language = language
        audio = await asyncio.to_thread(decode_16k, data)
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


def voice_router(get_agent: Callable[[], Any], save_env: Callable[[str, str | None], None]) -> APIRouter:
    router = APIRouter()
    rec = Recognizer(os.environ.get("SKYNET_STT_WINDOW_MODEL") or os.environ.get("SKYNET_STT_CPU_MODEL") or "small")

    @router.post("/voice/speak")
    async def speak(body: SpeakIn) -> Response:
        if body.voice == "off":
            raise HTTPException(400, {"message": "Озвучку вимкнено"})
        try:
            audio = await synthesize(body.text, body.voice)
        except ValueError as e:
            raise HTTPException(400, {"message": str(e)}) from None
        except Exception as e:  # noqa: BLE001 - offline or the service refused
            raise HTTPException(400, {"message": f"Озвучка недоступна (потрібен інтернет): {type(e).__name__}"}) from None
        return Response(audio, media_type="audio/mpeg", headers={"Cache-Control": "no-store"})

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
        if model.startswith("cloud:"):
            raise HTTPException(400, {"message": "Хмарного розпізнавання в цьому ядрі ще немає: обери локальну модель"})
        try:
            rec.use(model)
        except ValueError as e:
            raise HTTPException(400, {"message": str(e)}) from None
        save_env("SKYNET_STT_WINDOW_MODEL", rec.choice)
        return rec.info()

    @router.post("/voice/engine/test")
    async def engine_test() -> dict[str, Any]:
        phrase = "Привіт, це перевірка розпізнавання мови."
        try:
            audio = await synthesize(phrase, "male")
        except Exception as e:  # noqa: BLE001
            return {"ok": False, "text": "", "ms": 0, "engine": rec.choice, "error": f"не вдалося озвучити фразу: {type(e).__name__}"}
        t = time.perf_counter()
        try:
            text = await rec.transcribe_bytes(audio, "uk")
        except Exception as e:  # noqa: BLE001
            return {"ok": False, "text": "", "ms": 0, "engine": rec.choice, "error": f"{type(e).__name__}: {str(e)[:200]}"}
        return {"ok": bool(text), "text": text, "ms": round((time.perf_counter() - t) * 1000), "engine": rec.info()["active"] or rec.choice}

    # Cloud voice services (ElevenLabs, OpenAI) are not in this core yet: the window shows them as not connected.
    @router.get("/voice/cloud")
    async def cloud() -> list[dict[str, Any]]:
        return []

    @router.put("/voice/cloud/{pid}")
    async def cloud_put(pid: str) -> None:
        raise HTTPException(400, {"message": "Хмарні голоси в цьому ядрі ще не підключаються"})

    return router


def models_dir_hint() -> str:
    d = os.environ.get("SKYNET_MODELS_DIR")
    return str(Path(d)) if d else "кеш Hugging Face"
