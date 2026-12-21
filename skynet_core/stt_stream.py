"""Live speech recognition for the window's voice chat (WebSocket /voice/stream) and cloud speech-to-text.

Protocol (desktop/ui/skynet-voice.js already speaks it):
    client -> {"type": "auth", "token", "language"}         server -> {"type": "ready", "engine", "live"}
    client -> binary: Int16 PCM, 16 kHz, mono               server -> {"type": "partial", "stable", "tail", "speech"}
    client -> {"type": "reset"}  (a new phrase)
    client -> {"type": "final"}                             server -> {"type": "final", "text"}
                                                            server -> {"type": "error", "message"}  (fatal)

How it stays quick on a laptop where the local Qwen already holds the 4 GB GPU and most of the RAM:
- Silero VAD (shipped inside faster-whisper, ONNX on the CPU, ~1 ms a chunk) says whether a phrase has speech,
  so key clicks and fan noise never reach the model.
- Live words: Whisper on the CPU, greedy, only the last 8 s, one pass at a time, spaced by how long a pass takes.
  The "stable" part is what two passes in a row agree on, so the bubble only grows and never jumps.
- The final text: one careful pass (beam 5) over the whole phrase, locally, or in the cloud (Groq Whisper
  large-v3-turbo or OpenAI) when the person picked a cloud engine; a cloud failure falls back to the local pass.
- A short prompt with names (Скайнет, Qwen, Telegram...) helps Whisper spell them.
"""

from __future__ import annotations

import asyncio
import io
import json
import logging
import os
import re
import time
from typing import Any

import numpy as np

log = logging.getLogger(__name__)

RATE = 16_000
MAX_PHRASE_S = 90          # the window sends at most ~90 s per phrase
LIVE_WINDOW_S = 8          # live passes look at the last 8 s only
MIN_NEW_AUDIO_S = 0.35     # no new live pass until this much new audio arrived
PROMPT = ("Скайнет, відкрий Telegram. Увімкни YouTube. Qwen, Gemini, Chrome, Steam, Discord, Word, Excel. "
          "Зроби презентацію, нагадай о 18:30.")

CLOUD = {
    # id: (title, env var with the key, URL, model, model env override)
    "groq": ("Groq", "GROQ_API_KEY", "https://api.groq.com/openai/v1/audio/transcriptions", "whisper-large-v3-turbo",
             "SKYNET_GROQ_STT_MODEL"),
    "openai": ("OpenAI", "OPENAI_API_KEY", "https://api.openai.com/v1/audio/transcriptions", "gpt-4o-mini-transcribe",
               "SKYNET_OPENAI_STT_MODEL"),
    "mistral": ("Mistral", "MISTRAL_API_KEY", "https://api.mistral.ai/v1/audio/transcriptions", "voxtral-mini-latest",
                "SKYNET_MISTRAL_STT_MODEL"),
    "fireworks": ("Fireworks", "FIREWORKS_API_KEY", "https://api.fireworks.ai/inference/v1/audio/transcriptions", "whisper-v3-turbo",
                  "SKYNET_FIREWORKS_STT_MODEL"),
    "deepgram": ("Deepgram", "DEEPGRAM_API_KEY", "https://api.deepgram.com/v1/listen", "nova-3", "SKYNET_DEEPGRAM_STT_MODEL"),
}


# ---------- helpers ----------

def pcm16_to_float(data: bytes) -> np.ndarray:
    if len(data) % 2:
        data = data[:-1]
    return np.frombuffer(data, dtype="<i2").astype(np.float32) / 32768.0


def wav_bytes(audio: np.ndarray, rate: int = RATE) -> bytes:
    import wave

    pcm = (np.clip(audio, -1, 1) * 32767).astype("<i2").tobytes()
    buf = io.BytesIO()
    with wave.open(buf, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(rate)
        w.writeframes(pcm)
    return buf.getvalue()


def words(text: str) -> list[str]:
    return [w for w in re.split(r"\s+", text.strip()) if w]


def _norm(w: str) -> str:
    return re.sub(r"[^\w']", "", w.lower())


def agree(prev: str, cur: str) -> str:
    """Longest common word prefix of two passes (LocalAgreement-2): what is unlikely to change any more."""
    a, b = words(prev), words(cur)
    n = 0
    while n < len(a) and n < len(b) and _norm(a[n]) == _norm(b[n]):
        n += 1
    return " ".join(b[:n])


def has_speech(audio: np.ndarray) -> bool | None:
    """Silero VAD over the audio: True / False, or None when the VAD is not installed."""
    if len(audio) < RATE // 4:
        return False
    try:
        from faster_whisper.vad import VadOptions, get_speech_timestamps
    except ImportError:
        return None
    try:
        return bool(get_speech_timestamps(audio, VadOptions(threshold=0.5, min_speech_duration_ms=200,
                                                            min_silence_duration_ms=300)))
    except Exception:  # noqa: BLE001
        return None


def gpu_free_mb() -> int | None:
    """Free memory of the NVIDIA GPU in MB (nvidia-smi), or None without one."""
    import shutil
    import subprocess

    exe = shutil.which("nvidia-smi")
    if not exe:
        return None
    try:
        out = subprocess.run([exe, "--query-gpu=memory.free", "--format=csv,noheader,nounits"], capture_output=True,
                             text=True, timeout=4, creationflags=0x08000000 if os.name == "nt" else 0).stdout
        return int(out.strip().splitlines()[0])
    except Exception:  # noqa: BLE001
        return None


def pick_device() -> str:
    """Whisper on the GPU only when there is room: the local Qwen keeps all 4 GB busy, then the CPU is faster
    than fighting it (and Qwen does not slow down)."""
    forced = os.environ.get("SKYNET_STT_DEVICE", "").strip()
    if forced:
        return forced
    free = gpu_free_mb()
    return "auto" if free is not None and free >= 1800 else "cpu"


# ---------- cloud ----------

def cloud_key(pid: str) -> str:
    return os.environ.get(CLOUD[pid][1], "") if pid in CLOUD else ""


async def cloud_transcribe(pid: str, audio: np.ndarray | bytes, language: str | None = "uk", timeout: float = 20) -> str:
    """One phrase to Groq / OpenAI. Raises RuntimeError with a short reason."""
    import httpx

    title, env, url, model, override = CLOUD[pid]
    key = os.environ.get(env, "")
    if not key:
        raise RuntimeError(f"немає ключа {title}")
    data = audio if isinstance(audio, bytes) else wav_bytes(audio)
    if pid == "deepgram":  # not OpenAI-shaped: raw audio body, «Token» auth, text nested in results
        params = {"model": os.environ.get(override) or model, "smart_format": "true", "language": language or "multi"}
        async with httpx.AsyncClient(timeout=timeout) as http:
            r = await http.post(url, params=params, headers={"Authorization": f"Token {key}", "Content-Type": "audio/wav"}, content=data)
        if r.status_code in (401, 403):
            raise RuntimeError(f"ключ {title} не підходить ({r.status_code})")
        if r.status_code != 200:
            raise RuntimeError(f"{title} {r.status_code}: {r.text[:160]}")
        try:
            return str(r.json()["results"]["channels"][0]["alternatives"][0]["transcript"]).strip()
        except (KeyError, IndexError, TypeError):
            return ""
    form = {"model": os.environ.get(override) or model, "response_format": "json", "temperature": "0", "prompt": PROMPT}
    if language:
        form["language"] = language
    async with httpx.AsyncClient(timeout=timeout) as http:
        r = await http.post(url, headers={"Authorization": f"Bearer {key}"}, data=form,
                            files={"file": ("phrase.wav", data, "audio/wav")})
    if r.status_code in (401, 403):
        raise RuntimeError(f"ключ {title} не підходить ({r.status_code})")
    if r.status_code == 429:
        raise RuntimeError(f"{title}: ліміт запитів, зачекай хвилину")
    if r.status_code != 200:
        raise RuntimeError(f"{title} {r.status_code}: {r.text[:160]}")
    return str((r.json() or {}).get("text", "")).strip()


# ---------- one live session ----------

class StreamSession:
    """Audio of the current phrase, live passes and the final pass. `rec` is desktop_voice.Recognizer."""

    _infer = asyncio.Lock()  # one Whisper pass at a time on this PC, whoever asks

    def __init__(self, rec: Any, language: str | None = "uk") -> None:
        self.rec = rec
        self.language = language or None
        self.buf = bytearray()
        self.seen = 0            # samples already covered by the last live pass
        self.prev = ""           # the last live hypothesis
        self.stable = ""
        self.last_pass_s = 0.6
        self.next_at = 0.0
        self.speech: bool | None = None
        self.local_ok = True

    @property
    def samples(self) -> int:
        return len(self.buf) // 2

    def feed(self, data: bytes) -> None:
        if self.samples < MAX_PHRASE_S * RATE:
            self.buf.extend(data)

    def reset(self) -> None:
        self.buf.clear()
        self.seen = 0
        self.prev = self.stable = ""
        self.speech = None
        self.next_at = 0.0

    def audio(self) -> np.ndarray:
        return pcm16_to_float(bytes(self.buf))

    def due(self) -> bool:
        return (self.local_ok and not self._infer.locked() and time.monotonic() >= self.next_at
                and self.samples - self.seen >= MIN_NEW_AUDIO_S * RATE)

    async def partial(self) -> dict[str, Any] | None:
        """A live pass over the newest audio. None when it was skipped."""
        if not self.due():
            return None
        audio = self.audio()
        self.seen = len(audio)
        if self.speech is not True:
            self.speech = await asyncio.to_thread(has_speech, audio)
            if self.speech is False:
                return {"type": "partial", "stable": "", "tail": "", "speech": False}
        window = audio[-LIVE_WINDOW_S * RATE:]
        cut = len(audio) > len(window)  # the start fell out of the window: keep what was already stable
        t0 = time.monotonic()
        try:
            async with self._infer:
                text = await asyncio.to_thread(self._local, window, False)
        except Exception as e:  # noqa: BLE001 - no local Whisper: the final pass (maybe cloud) still works
            log.info("live pass off: %s", e)
            self.local_ok = False
            return None
        self.last_pass_s = time.monotonic() - t0
        self.next_at = time.monotonic() + max(0.5, min(3.0, self.last_pass_s * 1.3))
        if cut and self.stable and not text.startswith(self.stable[:20]):
            text = self.stable + " " + text  # the window moved on; never take back words already shown
        stable = agree(self.prev, text)
        if len(stable) >= len(self.stable):
            self.stable = stable
        self.prev = text
        tail = text[len(self.stable):].strip() if text.startswith(self.stable) else ""
        return {"type": "partial", "stable": self.stable, "tail": tail, "speech": self.speech}

    async def final(self, engine: str) -> str:
        """The careful pass over the whole phrase. engine: "cloud:groq", "cloud:openai" or a local model."""
        audio = self.audio()
        if len(audio) < RATE // 4:
            return ""
        if self.speech is not True:
            self.speech = await asyncio.to_thread(has_speech, audio)
        if self.speech is False:
            return ""  # the VAD heard no speech: clicks, noise or the fan
        if engine.startswith("cloud:"):
            try:
                return await cloud_transcribe(engine.split(":", 1)[1], audio, self.language)
            except Exception as e:  # noqa: BLE001
                log.warning("cloud speech-to-text failed, local pass instead: %s", e)
        async with self._infer:
            return await asyncio.to_thread(self._local, audio, True)

    def _local(self, audio: np.ndarray, careful: bool) -> str:
        stt = self.rec.loaded_sync()
        model = getattr(stt, "model", None)
        if model is None:  # a test double or an older Transcriber
            return stt.transcribe(audio)
        segments, _ = model.transcribe(
            audio, language=self.language, beam_size=5 if careful else 1, vad_filter=careful,
            condition_on_previous_text=False, without_timestamps=True, initial_prompt=PROMPT, temperature=0.0)
        return " ".join(s.text.strip() for s in segments).strip()


async def serve(ws: Any, rec: Any, token: str, engine: str) -> None:
    """The WebSocket loop. `engine` is the chosen recognizer ("cloud:groq" or a local model id)."""
    try:
        first = json.loads(await asyncio.wait_for(ws.receive_text(), 10))
    except Exception:  # noqa: BLE001
        await ws.close(code=1008)
        return
    import secrets

    if token and not (first.get("type") == "auth" and secrets.compare_digest(str(first.get("token", "")), token)):
        await ws.send_text(json.dumps({"type": "error", "message": "Невірний токен"}))
        await ws.close(code=1008)
        return
    sess = StreamSession(rec, str(first.get("language") or "uk"))
    cloud = engine.startswith("cloud:")
    if cloud and not cloud_key(engine.split(":", 1)[1]):
        await ws.send_text(json.dumps({"type": "error", "message": "Немає ключа для хмарного розпізнавання"}, ensure_ascii=False))
        await ws.close()
        return
    if not cloud:
        try:
            await rec.get()  # load Whisper now, not on the first word
        except Exception as e:  # noqa: BLE001
            await ws.send_text(json.dumps({"type": "error", "message": f"Розпізнавання не запустилось: {str(e)[:200]}"},
                                          ensure_ascii=False))
            await ws.close()
            return
    else:
        try:
            await asyncio.wait_for(rec.get(), 60)  # live words locally if Whisper is there; the final goes to the cloud
        except Exception:  # noqa: BLE001
            sess.local_ok = False
    await ws.send_text(json.dumps({"type": "ready", "engine": engine, "live": sess.local_ok}))

    send_lock = asyncio.Lock()

    async def send(obj: dict[str, Any]) -> None:
        async with send_lock:
            await ws.send_text(json.dumps(obj, ensure_ascii=False))

    live: asyncio.Task[Any] | None = None

    async def live_pass(gen: int) -> None:
        out = await sess.partial()
        if out is not None and gen == generation[0]:
            await send(out)

    generation = [0]
    try:
        while True:
            msg = await ws.receive()
            if msg.get("type") == "websocket.disconnect":
                break
            if msg.get("bytes"):
                sess.feed(msg["bytes"])
                if (live is None or live.done()) and sess.due():
                    live = asyncio.create_task(live_pass(generation[0]))
                continue
            try:
                ev = json.loads(msg.get("text") or "{}")
            except ValueError:
                continue
            if ev.get("type") == "reset":
                generation[0] += 1
                sess.reset()
            elif ev.get("type") == "final":
                generation[0] += 1
                try:
                    text = await sess.final(engine)
                except Exception as e:  # noqa: BLE001
                    log.warning("final pass failed: %s", e)
                    text = ""
                await send({"type": "final", "text": text})
                sess.reset()
    except Exception:  # noqa: BLE001 - the window closed or the connection dropped
        pass
    finally:
        if live and not live.done():
            live.cancel()
