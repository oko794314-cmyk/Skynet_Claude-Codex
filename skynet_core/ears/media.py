"""A video, a recording or a link to words with times. The sound is taken out with PyAV, which comes with the speech
recognition, so ffmpeg is not needed on the person's computer."""

from __future__ import annotations

import asyncio
import re
import shutil
import tempfile
from pathlib import Path
from typing import Any, Callable, Iterator

import numpy as np

from .capture import RATE

SOUND = {".mp3", ".wav", ".m4a", ".aac", ".ogg", ".oga", ".opus", ".flac", ".wma"}
VIDEO = {".mp4", ".mov", ".webm", ".mkv", ".avi", ".m4v", ".wmv", ".mpg", ".mpeg", ".ts"}
MAX_S = 4 * 3600
PIECE_S = 14 * 60        # Google tells speakers apart only up to 15 minutes
GROQ_PIECE_S = 10 * 60   # 19 MB of WAV, under the 25 MB limit
LINE_S = 20
GOOGLE_MODELS = ("gemini-transcribe-1", "gemini-3.5-transcribe")
Progress = Callable[[float], None]


def is_link(source: str) -> bool:
    return bool(re.match(r"https?://", source.strip(), re.I))


def sound(path: Path, piece_s: int) -> Iterator[tuple[float, float, np.ndarray]]:
    """(start, whole length, int16 mono 16 kHz), piece by piece: a four-hour lecture does not fit in memory at once."""
    import av

    try:
        box = av.open(str(path))
    except Exception as e:  # noqa: BLE001 - av's own errors
        raise RuntimeError("цей файл не відкривається: він пошкоджений або це не відео й не звук") from e
    with box:
        if not box.streams.audio:
            raise RuntimeError("у файлі немає звуку")
        length = float(box.duration or 0) / 1_000_000
        if length > MAX_S:
            raise RuntimeError("запис довший за 4 години")
        turn = av.AudioResampler(format="s16", layout="mono", rate=RATE)
        have: list[np.ndarray] = []
        count, start = 0, 0.0

        def frames() -> Iterator[Any]:
            it = box.decode(audio=0)
            while True:
                try:
                    f = next(it)
                except StopIteration:
                    break
                except av.error.InvalidDataError:  # one broken packet does not spoil the recording
                    continue
                yield from turn.resample(f)
            yield from turn.resample(None)

        for f in frames():
            x = f.to_ndarray().reshape(-1)
            have.append(x)
            count += len(x)
            if count >= piece_s * RATE:
                all_ = np.concatenate(have)
                cut = quiet_place(all_, piece_s * RATE)
                yield start, length, all_[:cut]
                start += cut / RATE
                if start > MAX_S:
                    raise RuntimeError("запис довший за 4 години")
                have, count = [all_[cut:]], len(all_) - cut
        if count > RATE // 5:
            yield start, length or start + count / RATE, np.concatenate(have)


def quiet_place(x: np.ndarray, end: int) -> int:
    """The quietest 0.2 s in the last 10 s, so a word is not cut in half."""
    step = RATE // 5
    a = max(step, end - 10 * RATE)
    blocks = [(float(np.abs(x[i:i + step].astype(np.float32)).mean()), i + step // 2) for i in range(a, end - step, step)]
    return min(blocks)[1] if blocks else end


def group(words: list[tuple[float, str]], who: str = "") -> list[dict[str, Any]]:
    """Single words with times -> readable lines: a sentence or 20 seconds."""
    out: list[dict[str, Any]] = []
    cur: list[str] = []
    start = 0.0
    for at, w in words:
        if not cur:
            start = at
        cur.append(w.strip())
        if re.search(r"[.!?…]$", w.strip()) and at - start > 4 or at - start > LINE_S:
            out.append({"at": round(start, 1), "who": who, "text": " ".join(cur)})
            cur = []
    if cur:
        out.append({"at": round(start, 1), "who": who, "text": " ".join(cur)})
    return out


def seconds(v: Any) -> float:
    m = re.match(r"([\d.]+)", str(v or ""))
    return float(m[1]) if m else 0.0


def read_google(r: Any, start: float, speakers: bool) -> list[dict[str, Any]]:
    out: list[dict[str, Any]] = []
    parts = (r.candidates[0].content.parts or []) if r.candidates and r.candidates[0].content else []
    for p in parts:
        t = getattr(p, "audio_transcription", None)
        if t is None or not (t.words or t.text):
            continue
        m = re.search(r"\d+", t.speaker_label or "")
        who = f"Голос {int(m[0]) + (0 if t.speaker_label.startswith('spk_') else 1)}" if speakers and m else ""
        if t.words:
            out += group([(start + seconds(w.start_offset), w.word or "") for w in t.words], who)
        else:
            out.append({"at": round(start + seconds(t.start_offset), 1), "who": who, "text": t.text.strip()})
    if not out:
        rows = [x.strip() for x in re.split(r"(?<=[.!?…])\s+|\n+", getattr(r, "text", None) or "") if x.strip()]
        out = [{"at": round(start, 1), "who": "", "text": x} for x in rows]
    if len({x["who"] for x in out}) == 1:
        for x in out:
            x["who"] = ""  # one voice: no need to name it on every line
    return out


async def by_google(path: Path, step: Progress, client: Any = None) -> list[dict[str, Any]]:
    from google import genai
    from google.genai import types

    from .recognizers import google_key

    c = client or genai.Client(api_key=google_key())
    out: list[dict[str, Any]] = []
    model = 0
    async for start, length, pcm in later(sound(path, PIECE_S)):
        data = await asyncio.to_thread(flac, pcm)
        whole = start == 0 and length <= PIECE_S + 30  # speaker numbers start anew in every piece
        up = await c.aio.files.upload(file=data, config=types.UploadFileConfig(mime_type="audio/flac", display_name="sound"))
        try:
            fails = 0
            while True:
                try:
                    r = await asyncio.wait_for(c.aio.models.generate_content(
                        model=GOOGLE_MODELS[model], contents=types.Content(role="user", parts=[types.Part(file_data=types.FileData(file_uri=up.uri, mime_type="audio/flac"))]),
                        config=types.GenerateContentConfig(audio_transcription_config=types.AudioTranscriptionConfig(word_timestamp=True, diarization=whole))), 600)
                    break
                except asyncio.TimeoutError:
                    raise RuntimeError("Google надто довго розбирає запис") from None
                except Exception as e:  # noqa: BLE001 - google's own error types
                    code, text = int(getattr(e, "code", 0) or 0), str(e)
                    if code == 404 and model + 1 < len(GOOGLE_MODELS):
                        model += 1
                    elif code in (429, 500, 503) and fails < 3:
                        fails += 1
                        await asyncio.sleep(8 * fails)
                    elif code == 429:
                        raise RuntimeError("ліміт Google на зараз вичерпано") from None
                    elif code in (401, 403) or "API key" in text:
                        raise RuntimeError("ключ Gemini не підходить") from None
                    else:
                        raise RuntimeError(f"Google не розібрав запис: {text[:160]}") from None
        finally:
            try:
                await c.aio.files.delete(name=up.name)
            except Exception:  # noqa: BLE001 - Google removes it itself in two days
                pass
        out += read_google(r, start, whole)
        step(min(1, (start + len(pcm) / RATE) / max(1, length)))
    return out


def flac(pcm: np.ndarray) -> Any:
    """Half the size of WAV, nothing lost."""
    import io

    import soundfile as sf

    buf = io.BytesIO()
    sf.write(buf, pcm, RATE, format="FLAC", subtype="PCM_16")
    buf.seek(0)
    return buf


async def later(it: Iterator[Any]) -> Any:
    """The next piece is cut out in a thread: the window must not freeze meanwhile."""
    end = object()
    while (x := await asyncio.to_thread(next, it, end)) is not end:
        yield x


async def by_groq(path: Path, step: Progress) -> list[dict[str, Any]]:
    import os

    import httpx

    from ..stt_stream import CLOUD, wav_bytes

    _, env, url, model, _ = CLOUD["groq"]
    out: list[dict[str, Any]] = []
    async with httpx.AsyncClient(timeout=300) as http:
        async for start, length, pcm in later(sound(path, GROQ_PIECE_S)):
            r = await http.post(url, headers={"Authorization": f"Bearer {os.environ.get(env, '')}"},
                                data={"model": model, "response_format": "verbose_json", "temperature": "0"},
                                files={"file": ("sound.wav", wav_bytes(pcm.astype(np.float32) / 32768), "audio/wav")})
            if r.status_code != 200:
                raise RuntimeError("ліміт Groq на зараз вичерпано" if r.status_code == 429 else f"Groq {r.status_code}: {r.text[:120]}")
            out += [{"at": round(start + s["start"], 1), "who": "", "text": s["text"].strip()} for s in r.json().get("segments") or [] if s["text"].strip()]
            step(min(1, (start + len(pcm) / RATE) / max(1, length)))
    return out


async def by_whisper(path: Path, voice: Any, step: Progress) -> list[dict[str, Any]]:
    from ..stt_stream import StreamSession

    model: Any = None
    out: list[dict[str, Any]] = []

    def read(pcm: np.ndarray, start: float) -> list[dict[str, Any]]:
        segments, _ = model.transcribe(pcm.astype(np.float32) / 32768, language=None, beam_size=5, vad_filter=True, condition_on_previous_text=False)
        return [{"at": round(start + s.start, 1), "who": "", "text": s.text.strip()} for s in segments if s.text.strip()]

    async for start, length, pcm in later(sound(path, 60)):  # short pieces: dictation can get in between
        if model is None:  # only now: a broken file must not wait for the model to load
            model = (await voice.get()).model
        async with StreamSession._infer:
            out += await asyncio.to_thread(read, pcm, start)
        step(min(1, (start + len(pcm) / RATE) / max(1, length)))
    return out


def fetch(url: str, folder: Path) -> tuple[list[dict[str, Any]], Path | None, str]:
    """A link: its own subtitles when somebody wrote them or YouTube made them, else the sound. (lines, file, title)"""
    from skynet.tools import video

    video._public(url)
    text, info = video.subtitles(url, folder)
    title = str(info.get("title") or "")
    if text:
        lines = []
        for row in text.splitlines():
            t, _, words = row.partition(" ")
            at = 0.0
            for x in t.split(":"):
                at = at * 60 + float(x)
            if words.strip():
                lines.append({"at": at, "who": "", "text": words.strip()})
        return lines, None, title
    if (info.get("duration") or 0) > MAX_S:
        raise RuntimeError("відео довше за 4 години")
    try:
        with video._ydl(folder, format="bestaudio/best", max_filesize=1024 * 2**20) as y:
            y.download([url])
    except Exception as e:  # noqa: BLE001 - yt-dlp raises its own types
        raise RuntimeError(f"звук не скачався: {video._why(e)}") from None
    files = [f for f in folder.iterdir() if f.name.startswith("v.")]
    if not files:
        raise RuntimeError("звук не скачався")
    return [], files[0], title


async def transcribe(source: str, engine: str, voice: Any, step: Progress) -> tuple[list[dict[str, Any]], str]:
    """(lines, title). Errors are RuntimeError with a text for the person."""
    source = source.strip().strip('"')
    folder = Path(tempfile.mkdtemp(prefix="sky-ears-"))
    try:
        title = ""
        if is_link(source):
            try:
                lines, path, title = await asyncio.to_thread(fetch, source, folder)
            except RuntimeError:
                raise
            except Exception as e:  # noqa: BLE001 - ToolError has a readable text
                raise RuntimeError(str(e)[:200]) from None
            if lines:
                step(1)
                return lines, title
        else:
            path = Path(source).expanduser()
            if not path.is_file():
                raise RuntimeError(f"файлу немає: {source}")
            if path.suffix.lower() not in SOUND | VIDEO:
                raise RuntimeError(f"це не відео й не звук: {path.name}")
            title = path.stem
        if engine == "google":
            lines = await by_google(path, step)
        elif engine == "groq":
            lines = await by_groq(path, step)
        else:
            lines = await by_whisper(path, voice, step)
        if not lines:
            raise RuntimeError("у записі не чути слів")
        return lines, title
    finally:
        shutil.rmtree(folder, ignore_errors=True)
