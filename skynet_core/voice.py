"""Voice mode: speak a task, hear the answer.

STT: faster-whisper, locally (GPU if CUDA works, otherwise CPU).
TTS: edge-tts (free, natural Ukrainian voices, needs internet) or Piper (fully offline).

    python -m skynet_core.voice           press Enter, speak, it stops on silence
    python -m skynet_core.voice --wake    always listening, reacts to phrases with "Скайнет"
"""

from __future__ import annotations

import argparse
import asyncio
import io
import logging
import os
import re
import sys
import tempfile
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Protocol

import numpy as np

from .config import Config

log = logging.getLogger(__name__)

RATE = 16_000
FRAME = 480  # 30 ms
WAKE_WORDS = ("скайнет", "скайнєт", "скайнет,", "skynet", "скай нет", "скайнета")
YES = ("так", "давай", "дозволяю", "звісно", "можна", "ага", "да", "yes", "ок", "окей")


# ---------- pure helpers (tested without audio hardware) ----------

def clean_for_speech(text: str, limit: int = 700) -> str:
    """Markdown and code read badly aloud: drop code blocks, links, symbols; cut long answers."""
    text = re.sub(r"```.*?```", " (код показано в чаті) ", text, flags=re.DOTALL)
    text = re.sub(r"`([^`]*)`", r"\1", text)
    text = re.sub(r"\[([^\]]+)\]\([^)]+\)", r"\1", text)
    text = re.sub(r"https?://\S+", "посилання", text)
    text = re.sub(r"[*_#>|~]+", " ", text)
    text = re.sub(r"\s+", " ", text).strip()
    if len(text) > limit:
        cut = text[:limit]
        text = cut[: max(cut.rfind(". "), cut.rfind("! "), cut.rfind("? "), limit // 2) + 1] + " Решта в чаті."
    return text


def strip_wake_word(text: str) -> str | None:
    """Returns the command after the wake word, or None if the phrase was not addressed to Skynet."""
    low = text.lower().strip()
    for w in WAKE_WORDS:
        i = low.find(w)
        if i != -1 and i < 25:  # near the start of the phrase
            rest = text[i + len(w):].lstrip(" ,.!?—-").rstrip()
            return rest
    return None


def is_yes(text: str) -> bool:
    low = text.lower()
    return any(re.search(rf"\b{w}\b", low) for w in YES) and not re.search(r"\b(ні|не треба|стоп|no)\b", low)


@dataclass
class VadConfig:
    start_ratio: float = 3.0     # speech when frame energy > noise * ratio
    min_level: float = 0.006     # absolute floor so a silent room does not trigger on hiss
    silence_ms: int = 900        # stop after this much quiet
    max_seconds: float = 30.0
    pre_roll_frames: int = 10    # keep 300 ms before speech start


def segment_speech(frames: list[np.ndarray], noise: float, vad: VadConfig | None = None) -> np.ndarray | None:
    """Finds one utterance in a sequence of 30 ms frames. Returns the audio or None if nobody spoke."""
    vad = vad or VadConfig()
    threshold = max(noise * vad.start_ratio, vad.min_level)
    quiet_needed = vad.silence_ms // 30
    started, quiet, start_i, end_i = False, 0, 0, len(frames)
    for i, f in enumerate(frames):
        loud = float(np.sqrt(np.mean(f.astype(np.float32) ** 2))) > threshold
        if not started and loud:
            started, start_i = True, max(0, i - vad.pre_roll_frames)
        elif started:
            quiet = 0 if loud else quiet + 1
            if quiet >= quiet_needed or (i - start_i) * 30 / 1000 > vad.max_seconds:
                end_i = i + 1
                break
    if not started:
        return None
    return np.concatenate(frames[start_i:end_i]).astype(np.float32)


# ---------- microphone ----------

class Microphone:
    def __init__(self, vad: VadConfig | None = None):
        import sounddevice as sd  # noqa: F401 - fail early with a clear message

        self.vad = vad or VadConfig()
        self.noise = 0.003

    def calibrate(self, seconds: float = 0.6) -> None:
        import sounddevice as sd

        audio = sd.rec(int(RATE * seconds), samplerate=RATE, channels=1, dtype="float32")
        sd.wait()
        self.noise = float(np.sqrt(np.mean(audio ** 2))) or 0.003

    def listen(self, timeout: float = 15.0) -> np.ndarray | None:
        """Blocks until one phrase is spoken and followed by silence, or until timeout without speech."""
        import queue

        import sounddevice as sd

        q: queue.Queue[np.ndarray] = queue.Queue()
        frames: list[np.ndarray] = []
        threshold = max(self.noise * self.vad.start_ratio, self.vad.min_level)
        quiet_needed = self.vad.silence_ms // 30
        started, quiet, waited = False, 0, 0
        with sd.InputStream(samplerate=RATE, channels=1, dtype="float32", blocksize=FRAME,
                            callback=lambda data, *_: q.put(data[:, 0].copy())):
            while True:
                f = q.get()
                frames.append(f)
                loud = float(np.sqrt(np.mean(f ** 2))) > threshold
                if not started:
                    frames = frames[-self.vad.pre_roll_frames:]
                    waited += 1
                    if loud:
                        started = True
                    elif waited * 0.03 > timeout:
                        return None
                    continue
                quiet = 0 if loud else quiet + 1
                if quiet >= quiet_needed or len(frames) * 0.03 > self.vad.max_seconds:
                    return np.concatenate(frames)


# ---------- speech to text ----------

def _add_nvidia_dll_dirs() -> None:
    """On Windows, CUDA libs installed with pip (nvidia-cublas-cu12, nvidia-cudnn-cu12) must be on the DLL path."""
    if sys.platform != "win32":
        return
    try:
        import nvidia  # type: ignore[import-not-found]
    except ImportError:
        return
    for base in getattr(nvidia, "__path__", []):
        for bin_dir in Path(base).glob("*/bin"):
            os.add_dll_directory(str(bin_dir))
            os.environ["PATH"] = str(bin_dir) + os.pathsep + os.environ.get("PATH", "")


class Transcriber:
    def __init__(self, model: str | None = None, device: str | None = None, language: str | None = None,
                 cpu_model: str | None = None):
        from faster_whisper import WhisperModel

        _add_nvidia_dll_dirs()
        self.language = language or os.environ.get("SKYNET_STT_LANGUAGE", "uk") or None
        model = model or os.environ.get("SKYNET_STT_MODEL", "large-v3-turbo")
        device = device or os.environ.get("SKYNET_STT_DEVICE", "auto")
        attempts = [("cuda", "int8_float16"), ("cpu", "int8")] if device == "auto" else [(device, "int8_float16" if device == "cuda" else "int8")]
        last: Exception | None = None
        for dev, compute in attempts:
            try:
                # SKYNET_MODELS_DIR: where Whisper models are downloaded (e.g. a roomier disk than C:)
                # CPU threads are capped: the local Qwen (llama.cpp) needs the rest of the processor
                threads = int(os.environ.get("SKYNET_STT_THREADS") or min(4, max(1, (os.cpu_count() or 4) // 2)))
                self.model = WhisperModel(model, device=dev, compute_type=compute, cpu_threads=threads if dev == "cpu" else 0,
                                          download_root=os.environ.get("SKYNET_MODELS_DIR") or None)
                if dev == "cuda":  # CUDA may load but fail on first use if cuDNN is missing
                    list(self.model.transcribe(np.zeros(RATE, dtype=np.float32), language=self.language)[0])
                self.device = dev
                self.model_name = model
                return
            except Exception as e:  # noqa: BLE001
                log.warning("whisper on %s failed: %s", dev, e)
                last = e
                if dev == "cpu" or device != "auto":
                    break
                model = cpu_model or os.environ.get("SKYNET_STT_CPU_MODEL", "small")  # CPU: smaller model keeps it quick
        raise RuntimeError(f"Не вдалося запустити розпізнавання мови: {last}")

    def transcribe(self, audio: np.ndarray | str) -> str:
        segments, _ = self.model.transcribe(audio, language=self.language, vad_filter=True, beam_size=5)
        return " ".join(s.text.strip() for s in segments).strip()


# ---------- text to speech ----------

class Speaker(Protocol):
    async def say(self, text: str) -> None: ...


def _play(data: np.ndarray, rate: int) -> None:
    import sounddevice as sd

    sd.play(data, rate)
    sd.wait()


class EdgeSpeaker:
    def __init__(self, voice: str | None = None, rate: str = "+5%"):
        import edge_tts  # noqa: F401

        self.voice = voice or os.environ.get("SKYNET_TTS_VOICE", "uk-UA-OstapNeural")
        self.rate = os.environ.get("SKYNET_TTS_RATE", rate)

    async def say(self, text: str) -> None:
        import edge_tts
        import soundfile as sf

        text = clean_for_speech(text)
        if not text:
            return
        buf = io.BytesIO()
        async for chunk in edge_tts.Communicate(text, self.voice, rate=self.rate).stream():
            if chunk["type"] == "audio":
                buf.write(chunk["data"])
        buf.seek(0)
        data, sr = sf.read(buf)
        await asyncio.to_thread(_play, data, sr)


class PiperSpeaker:
    """Offline TTS. Voices: https://huggingface.co/rhasspy/piper-voices (uk_UA: ukrainian_tts, lada)."""

    def __init__(self, voice_path: str | None = None):
        from piper import PiperVoice  # type: ignore[import-not-found]

        path = voice_path or os.environ.get("SKYNET_PIPER_VOICE", "")
        if not path or not Path(path).is_file():
            raise RuntimeError("Вкажи SKYNET_PIPER_VOICE: шлях до .onnx голосу Piper")
        self.voice = PiperVoice.load(path)

    async def say(self, text: str) -> None:
        import wave

        import soundfile as sf

        text = clean_for_speech(text)
        if not text:
            return
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp) / "say.wav"
            with wave.open(str(out), "wb") as wf:
                if hasattr(self.voice, "synthesize_wav"):
                    self.voice.synthesize_wav(text, wf)
                else:  # piper-tts < 1.3
                    self.voice.synthesize(text, wf)
            data, sr = sf.read(out)
        await asyncio.to_thread(_play, data, sr)


class PrintSpeaker:
    async def say(self, text: str) -> None:
        print(f"[Скайнет]: {text}")


def make_speaker() -> Speaker:
    engine = os.environ.get("SKYNET_TTS", "edge").lower()
    try:
        if engine == "piper":
            return PiperSpeaker()
        if engine == "edge":
            return EdgeSpeaker()
    except Exception as e:  # noqa: BLE001
        print(f"Озвучка {engine} недоступна ({e}), відповідатиму текстом.")
    return PrintSpeaker()


# ---------- the voice loop ----------

class Listener(Protocol):
    async def hear(self, timeout: float = 15.0) -> str | None: ...


class MicListener:
    def __init__(self, mic: Microphone, stt: Transcriber):
        self.mic, self.stt = mic, stt

    async def hear(self, timeout: float = 15.0) -> str | None:
        audio = await asyncio.to_thread(self.mic.listen, timeout)
        if audio is None:
            return None
        return await asyncio.to_thread(self.stt.transcribe, audio) or None


class VoiceSession:
    def __init__(self, agent: Any, listener: Listener, speaker: Speaker, wake: bool = False):
        self.agent, self.listener, self.speaker, self.wake = agent, listener, speaker, wake

    async def confirm(self, description: str) -> bool:
        await self.speaker.say(f"Потрібен дозвіл. {description}. Так чи ні?")
        print(f"🔐 {description}  (скажи «так» або «ні»)")
        answer = await self.listener.hear(timeout=10)
        print(f"   ти: {answer}")
        return bool(answer) and is_yes(answer)

    async def handle(self, heard: str) -> str | None:
        """One phrase in, one spoken answer out. Returns the answer, or None if the phrase was ignored."""
        text = heard.strip()
        if self.wake:
            cmd = strip_wake_word(text)
            if cmd is None:
                return None
            if not cmd:
                await self.speaker.say("Слухаю.")
                cmd = await self.listener.hear(timeout=8) or ""
                if not cmd:
                    return None
            text = cmd
        if re.fullmatch(r"(стоп|досить|вихід|бувай)[.!]?", text.lower()):
            await self.speaker.say("До зв'язку.")
            raise EOFError
        print(f"Ти: {text}")
        result = await self.agent.run(text)
        print(f"Скайнет: {result.answer}\n")
        await self.speaker.say(result.answer)
        return result.answer


async def run_voice(wake: bool) -> None:
    from .session import make_scheduler, open_agent

    cfg = Config.load()
    print("Завантажую розпізнавання мови (перший раз модель качається, це кілька хвилин)…")
    stt = await asyncio.to_thread(Transcriber)
    print(f"Розпізнавання працює на {stt.device.upper()}.")
    mic = Microphone()
    print("Калібрую мікрофон, помовчи секунду…")
    await asyncio.to_thread(mic.calibrate)
    speaker = make_speaker()
    listener = MicListener(mic, stt)
    holder: dict[str, VoiceSession] = {}

    async def confirm(description: str) -> bool:
        return await holder["s"].confirm(description)

    async with open_agent(cfg, confirm=confirm, channel="voice") as (agent, _mcp):
        session = holder["s"] = VoiceSession(agent, listener, speaker, wake)
        scheduler = make_scheduler(agent, [speaker.say])
        if scheduler:
            scheduler.start()
        await speaker.say("Скайнет на зв'язку.")
        try:
            while True:
                if not wake:
                    await asyncio.to_thread(input, "\n[Enter] і говори… ")
                    print("Слухаю…")
                heard = await listener.hear(timeout=15 if not wake else 3600)
                if not heard:
                    if not wake:
                        print("Нічого не почув.")
                    continue
                try:
                    await session.handle(heard)
                except EOFError:
                    break
                except Exception as e:  # noqa: BLE001
                    print(f"Помилка: {e}")
                    await speaker.say("Сталася помилка, деталі в консолі.")
        finally:
            if scheduler:
                await scheduler.stop()


def main() -> None:
    parser = argparse.ArgumentParser(description="Голосовий режим Скайнета")
    parser.add_argument("--wake", action="store_true", help="слухати постійно і реагувати на слово «Скайнет»")
    args = parser.parse_args()
    if sys.platform == "win32":
        try:
            sys.stdout.reconfigure(encoding="utf-8")  # type: ignore[union-attr]
        except Exception:  # noqa: BLE001
            pass
    logging.basicConfig(level=logging.ERROR)
    try:
        asyncio.run(run_voice(args.wake or os.environ.get("SKYNET_WAKE") == "1"))
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
