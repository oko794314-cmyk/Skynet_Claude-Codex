"""Finding a scene in a local video and opening the player at that moment.

1. find_video: a video by title in the allowed folders, with a note whether subtitles exist.
2. find_scene: matches the description against subtitles (side by side with the video or a cached transcript).
   Returns up to 3 candidates with real timestamps from the subtitles. If nothing matches well enough it says so:
   a time is never invented.
3. No subtitles: transcribe_video makes a local transcript (faster-whisper, nothing leaves the PC);
   for scenes that are about the picture, not the speech, find_scene_visually samples frames and asks a vision model
   (frames go to that model, so it always asks first).
4. play_video_at: VLC is started at the moment and its own state is read back, so the time is verified.
"""

from __future__ import annotations

import asyncio
import base64
import hashlib
import io
import logging
import os
import re
import secrets
import shutil
import subprocess
import sys
import tempfile
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Callable, Protocol

from .files import Files, _inside
from .llm import ChatModel
from .access import ACCESS
from .tools.base import Tool

log = logging.getLogger(__name__)

VIDEO_EXT = {".mp4", ".mkv", ".avi", ".mov", ".webm", ".m4v", ".wmv", ".flv", ".mpg", ".mpeg", ".ts"}
SUB_EXT = (".srt", ".vtt")
MIN_SCORE = 0.5
TOLERANCE = 6  # seconds: how far the player may be from the asked time and still count as "at that moment"
STOP_WORDS = {"і", "й", "та", "в", "у", "на", "по", "що", "як", "де", "це", "цей", "ця", "вони", "він", "вона", "про",
              "the", "a", "an", "of", "in", "on", "and", "to", "is", "are", "they", "he", "she", "about", "where", "when",
              "момент", "сцена", "сцену", "фільм", "відео", "відкрий", "знайди", "коли", "кафе-"}


@dataclass(frozen=True)
class Cue:
    start: float
    end: float
    text: str


def fmt_time(sec: float) -> str:
    s = int(sec)
    return f"{s // 3600:02d}:{s % 3600 // 60:02d}:{s % 60:02d}"


def _ts(value: str) -> float:
    value = value.strip().replace(",", ".")
    parts = value.split(":")
    h, m, s = (["0"] * (3 - len(parts)) + parts)[-3:]
    return int(h) * 3600 + int(m) * 60 + float(s)


def parse_subtitles(text: str) -> list[Cue]:
    """SRT and WebVTT. Tags and positioning are stripped; broken blocks are skipped."""
    cues: list[Cue] = []
    for block in re.split(r"\n\s*\n", text.replace("\r\n", "\n").replace("﻿", "")):
        lines = [l for l in block.strip().split("\n") if l.strip()]
        for i, line in enumerate(lines):
            m = re.search(r"([\d:.,]+)\s*-->\s*([\d:.,]+)", line)
            if not m:
                continue
            try:
                start, end = _ts(m.group(1)), _ts(m.group(2))
            except ValueError:
                break
            body = re.sub(r"<[^>]+>|\{[^}]*\}", "", " ".join(lines[i + 1 :]))
            body = re.sub(r"\s+", " ", body).strip()
            if body:
                cues.append(Cue(start, end, body))
            break
    cues.sort(key=lambda c: c.start)
    return cues


def _words(text: str) -> list[str]:
    return [w for w in re.findall(r"[\w']+", text.casefold()) if w not in STOP_WORDS and len(w) >= 3]


def _stem(w: str) -> str:
    return w[:5]  # crude but enough for Ukrainian endings: карту/карта/картою


def search_cues(cues: list[Cue], query: str, limit: int = 3, window: int = 3) -> list[tuple[float, Cue, str]]:
    """(score, first matching cue, text of the window) for the best places; scores below MIN_SCORE are dropped."""
    qs = list(dict.fromkeys(_stem(w) for w in _words(query)))
    if not qs:
        return []
    scored: list[tuple[float, Cue, str]] = []
    for i in range(len(cues)):
        group = cues[i : i + window]
        stems = {_stem(w) for c in group for w in _words(c.text)}
        hit = [q for q in qs if q in stems]
        score = len(hit) / len(qs)
        if score < MIN_SCORE:
            continue
        first = next((c for c in group if any(_stem(w) in hit for w in _words(c.text))), group[0])
        scored.append((score, first, " / ".join(c.text for c in group)))
    scored.sort(key=lambda t: (-t[0], t[1].start))
    picked: list[tuple[float, Cue, str]] = []
    for item in scored:
        if all(abs(item[1].start - p[1].start) > 60 for p in picked):  # not the same scene twice
            picked.append(item)
        if len(picked) >= limit:
            break
    return picked


def find_subtitle_file(video: Path) -> Path | None:
    stem = video.stem.casefold()
    folders = [video.parent, video.parent / "Subs", video.parent / "Subtitles", video.parent / "subs"]
    found: list[Path] = []
    for f in folders:
        if f.is_dir():
            found += [p for p in f.iterdir() if p.suffix.lower() in SUB_EXT and p.stem.casefold().startswith(stem)]
    found.sort(key=lambda p: (len(p.stem), p.name))
    return found[0] if found else None


# ---------------- players ----------------


@dataclass
class PlayResult:
    ok: bool
    note: str
    verified_time: float | None = None


class Player(Protocol):
    async def open_at(self, path: Path, seconds: float) -> PlayResult: ...


def find_vlc() -> str | None:
    if p := shutil.which("vlc"):
        return p
    for base in (os.environ.get("ProgramFiles"), os.environ.get("ProgramFiles(x86)")):
        if base and (c := Path(base) / "VideoLAN" / "VLC" / "vlc.exe").is_file():
            return str(c)
    return None


class VlcPlayer:
    """VLC with its local web interface on a random port and password, to read back the playing position."""

    def __init__(self, vlc_path: str | None = None, http_get: Callable[[int, str], dict] | None = None, wait: float = 3.0):
        self.vlc = vlc_path or find_vlc()
        self.http_get = http_get or self._http_get
        self.wait = wait

    @staticmethod
    def _http_get(port: int, password: str) -> dict:
        import httpx

        r = httpx.get(f"http://127.0.0.1:{port}/requests/status.json", auth=("", password), timeout=3)
        r.raise_for_status()
        return r.json()

    async def open_at(self, path: Path, seconds: float) -> PlayResult:
        if not self.vlc:
            return await SystemPlayer().open_at(path, seconds)
        port = 20000 + secrets.randbelow(20000)
        password = secrets.token_hex(8)
        args = [self.vlc, f"--start-time={int(seconds)}", "--extraintf=http", "--http-host=127.0.0.1",
                f"--http-port={port}", f"--http-password={password}", str(path)]
        await asyncio.to_thread(subprocess.Popen, args)
        await asyncio.sleep(self.wait)
        try:
            status = await asyncio.to_thread(self.http_get, port, password)
        except Exception as e:  # noqa: BLE001
            return PlayResult(True, f"VLC запущено на {fmt_time(seconds)}, але позицію прочитати не вдалося ({type(e).__name__}): "
                                    "перевір час на екрані.", None)
        now = float(status.get("time", -1))
        if now < 0:
            return PlayResult(True, "VLC відкрито, але ще не відтворює: перевір час на екрані.", None)
        if abs(now - seconds) <= TOLERANCE:
            return PlayResult(True, f"VLC відтворює з {fmt_time(now)} (просив {fmt_time(seconds)}).", now)
        return PlayResult(False, f"VLC на {fmt_time(now)}, а просив {fmt_time(seconds)}: час НЕ збігається.", now)


class SystemPlayer:
    """Default app: it cannot seek, so the answer says exactly where to rewind."""

    async def open_at(self, path: Path, seconds: float) -> PlayResult:
        try:
            if sys.platform == "win32":
                os.startfile(str(path))  # type: ignore[attr-defined]
            else:
                subprocess.Popen(["xdg-open", str(path)], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        except OSError as e:
            return PlayResult(False, f"не вдалося відкрити: {e}")
        return PlayResult(True, f"Відкрито в програмі за замовчуванням з початку (VLC не знайдено, перемотка недоступна). "
                                f"Перемотай вручну на {fmt_time(seconds)}.", None)


# ---------------- frames and transcription ----------------


class FrameSource(Protocol):
    def frames(self, video: Path, step: int, limit: int) -> list[tuple[float, bytes]]: ...  # (seconds, jpeg bytes)


class FfmpegFrames:
    def frames(self, video: Path, step: int, limit: int) -> list[tuple[float, bytes]]:
        ffmpeg = shutil.which("ffmpeg")
        if not ffmpeg:
            raise RuntimeError("потрібен ffmpeg у PATH (https://ffmpeg.org/download.html)")
        with tempfile.TemporaryDirectory() as tmp:
            subprocess.run([ffmpeg, "-v", "error", "-i", str(video), "-vf", f"fps=1/{step},scale=640:-1", "-frames:v",
                            str(limit), "-q:v", "5", str(Path(tmp) / "f%04d.jpg")], check=True, timeout=600)
            files = sorted(Path(tmp).glob("f*.jpg"))
            return [(i * step, f.read_bytes()) for i, f in enumerate(files)]  # temp files vanish with the folder


Transcriber = Callable[[Path], list[Cue]]


def whisper_transcribe(path: Path) -> list[Cue]:
    from faster_whisper import WhisperModel  # needs the [voice] extra

    model = WhisperModel(os.environ.get("SKYNET_STT_CPU_MODEL", "small"), device="cpu", compute_type="int8")
    segments, _info = model.transcribe(str(path), vad_filter=True)
    return [Cue(s.start, s.end, s.text.strip()) for s in segments if s.text.strip()]


def to_srt(cues: list[Cue]) -> str:
    def t(x: float) -> str:
        ms = int(round(x * 1000))
        return f"{ms // 3600000:02d}:{ms % 3600000 // 60000:02d}:{ms % 60000 // 1000:02d},{ms % 1000:03d}"

    return "\n".join(f"{i}\n{t(c.start)} --> {t(c.end)}\n{c.text}\n" for i, c in enumerate(cues, 1))


# ---------------- service ----------------


class Video:
    def __init__(self, files: Files, cache_dir: Path, player: Player | None = None, frames: FrameSource | None = None,
                 transcriber: Transcriber | None = None, vision: ChatModel | None = None):
        self.files = files
        self.cache_dir = Path(cache_dir)
        self.player = player or VlcPlayer()
        self.frames = frames or FfmpegFrames()
        self.transcriber = transcriber or whisper_transcribe
        self.vision = vision

    def _video_path(self, path: str) -> Path | str:
        p = Path(os.path.expandvars(path)).expanduser()
        try:
            rp = p.resolve(strict=True)
        except OSError:
            return f"ПОМИЛКА: файлу {p} не існує."
        if why := ACCESS.denied(rp):
            return f"ВІДМОВА: {why}."
        if self.files._root_of(rp) is None:
            return f"ВІДМОВА: {rp} поза дозволеними теками. Дозволені: {self.files._allowed_text()}"
        if rp.suffix.lower() not in VIDEO_EXT:
            return f"ПОМИЛКА: {rp.name} не схоже на відео."
        return rp

    def _cache_file(self, video: Path) -> Path:
        key = hashlib.sha1(str(video).encode()).hexdigest()[:16]
        return self.cache_dir / "transcripts" / f"{video.stem[:40]}-{key}.srt"

    def cues_for(self, video: Path) -> tuple[list[Cue], str]:
        sub = find_subtitle_file(video)
        if sub:
            return parse_subtitles(sub.read_text(encoding="utf-8", errors="ignore")), f"субтитри {sub.name}"
        cache = self._cache_file(video)
        if cache.is_file():
            return parse_subtitles(cache.read_text(encoding="utf-8")), "локальна транскрипція"
        return [], ""

    # ---- tools ----

    async def find_video(self, title: str, folder: str = "") -> str:
        return await asyncio.to_thread(self._find_video, title, folder)  # a disk walk: off the event loop

    def _find_video(self, title: str, folder: str) -> str:
        words = [w for w in title.casefold().split() if w]
        bases = [Path(os.path.expandvars(folder)).expanduser().resolve()] if folder else list(self.files.roots)
        hits: list[Path] = []
        for base in bases:
            if self.files._root_of(base) is None:
                return f"ВІДМОВА: тека {base} не входить до дозволених. Дозволені: {self.files._allowed_text()}"
            for dirpath, dirnames, filenames in os.walk(base, followlinks=False):
                dirnames[:] = [d for d in dirnames if not d.startswith(".") and _inside(Path(dirpath, d).resolve(), base)
                               and not ACCESS.denied(Path(dirpath, d))]
                for n in filenames:
                    p = Path(dirpath, n)
                    if p.suffix.lower() in VIDEO_EXT and all(w in n.casefold() for w in words) and _inside(p.resolve(), base) and not ACCESS.denied(p):
                        hits.append(p)
        if not hits:
            return f"Відео за назвою «{title}» не знайдено в дозволених теках."
        lines = []
        for p in sorted(hits)[:10]:
            cues, src = self.cues_for(p)
            lines.append(f"{p}  [{src or 'без субтитрів'}]")
        return "Знайдено відео:\n" + "\n".join(lines) + ("\nЯкщо варіантів кілька, спитай користувача, яке саме." if len(hits) > 1 else "")

    async def find_scene(self, path: str, description: str) -> str:
        vp = self._video_path(path)
        if isinstance(vp, str):
            return vp
        cues, src = await asyncio.to_thread(self.cues_for, vp)
        if not cues:
            return ("Субтитрів і транскрипції для цього відео немає. Запропонуй користувачу transcribe_video "
                    "(локально, може тривати довго) або find_scene_visually для сцен за картинкою.")
        found = search_cues(cues, description)
        if not found:
            return (f"У джерелі ({src}) нічого достатньо схожого на «{description}». Час не вгадую. "
                    "Спробуй інші слова з репліки або find_scene_visually.")
        lines = [f"{i}. {fmt_time(c.start)} (збіг {int(sc * 100)}%): {ctx[:220]}" for i, (sc, c, ctx) in enumerate(found, 1)]
        return (f"Кандидати з {src} для «{description}» у {vp.name}:\n" + "\n".join(lines) +
                ("\nПокажи варіанти користувачу і спитай, який відкрити." if len(found) > 1 else
                 "\nВідкрий play_video_at, коли користувач підтвердить."))

    async def transcribe_video(self, path: str) -> str:
        vp = self._video_path(path)
        if isinstance(vp, str):
            return vp
        cache = self._cache_file(vp)
        if cache.is_file():
            return f"Транскрипція вже є: {cache}"
        try:
            cues = await asyncio.to_thread(self.transcriber, vp)
        except ImportError:
            return "ПОМИЛКА: потрібен faster-whisper: `pip install -e .[voice]`."
        except Exception as e:  # noqa: BLE001
            return f"ПОМИЛКА транскрипції: {type(e).__name__}: {e}"
        if not cues:
            return "Мови в цьому відео не розпізнано (немає реплік)."
        cache.parent.mkdir(parents=True, exist_ok=True)
        cache.write_text(to_srt(cues), encoding="utf-8")
        return f"OK: {len(cues)} реплік, транскрипція збережена в {cache} (локально, нікуди не надсилалась)."

    async def find_scene_visually(self, path: str, description: str, step_seconds: int = 30, max_frames: int = 40) -> str:
        vp = self._video_path(path)
        if isinstance(vp, str):
            return vp
        if self.vision is None:
            return "ПОМИЛКА: модель із зором не налаштована."
        step, limit = max(5, int(step_seconds)), max(1, min(int(max_frames), 60))
        try:
            frames = await asyncio.to_thread(self.frames.frames, vp, step, limit)
        except Exception as e:  # noqa: BLE001
            return f"ПОМИЛКА кадрів: {type(e).__name__}: {e}"
        scored: list[tuple[int, float]] = []
        for sec, jpeg in frames:
            b64 = base64.b64encode(jpeg).decode()
            reply = await self.vision.chat([{"role": "user", "content": [
                {"type": "text", "text": f"Оціни від 0 до 10, наскільки цей кадр відповідає опису: «{description}». "
                                         'Відповідь тільки числом, без пояснень.'},
                {"type": "image_url", "image_url": {"url": f"data:image/jpeg;base64,{b64}"}}]}])
            m = re.search(r"\d+", reply.content or "")
            scored.append((min(10, int(m.group())) if m else 0, sec))
        good = sorted((s for s in scored if s[0] >= 6), key=lambda s: (-s[0], s[1]))
        picked: list[tuple[int, float]] = []
        for sc, sec in good:
            if all(abs(sec - p[1]) >= 2 * step for p in picked):
                picked.append((sc, sec))
            if len(picked) >= 3:
                break
        if not picked:
            return (f"Серед {len(frames)} кадрів (крок {step} с) нічого не схоже на «{description}». Це вибірка, "
                    "сцена могла потрапити між кадрами; можна зменшити step_seconds.")
        lines = [f"{i}. біля {fmt_time(sec)} (оцінка {sc}/10)" for i, (sc, sec) in enumerate(picked, 1)]
        return ("Кандидати за кадрами (приблизно, у межах кроку " + f"{step} с):\n" + "\n".join(lines) +
                "\nПокажи користувачу, відкривай з невеликим відступом назад (play_video_at).")

    async def play_video_at(self, path: str, time: str) -> str:
        vp = self._video_path(path)
        if isinstance(vp, str):
            return vp
        try:
            seconds = _ts(time) if ":" in time else float(time)
        except ValueError:
            return f"ПОМИЛКА: не розумію час «{time}». Формат: 00:12:34 або секунди."
        res = await self.player.open_at(vp, seconds)
        status = "ПОМИЛКА" if not res.ok else ("OK" if res.verified_time is not None else "НЕВІДОМО")
        return f"{status}: {res.note}"

    def tools(self) -> list[Tool]:
        s = {"type": "string"}

        def obj(props: dict[str, Any], req: list[str]) -> dict[str, Any]:
            return {"type": "object", "properties": props, "required": req}

        def frames_warning(args: dict[str, Any]) -> str | None:
            return "кадри відео будуть надіслані моделі зору (якщо вона хмарна, то назовні)"

        return [
            Tool("find_video", "Знайти локальне відео за назвою в дозволених теках і показати, чи є субтитри.",
                 obj({"title": s, "folder": s}, ["title"]), self.find_video, "read", "video"),
            Tool("find_scene", "Знайти сцену за репліками чи описом у субтитрах (або локальній транскрипції). Повертає до 3 "
                 "кандидатів із реальним часом; якщо нічого не підходить, чесно каже.",
                 obj({"path": s, "description": s}, ["path", "description"]), self.find_scene, "read", "video"),
            Tool("transcribe_video", "Зробити локальну транскрипцію відео без субтитрів (може тривати довго, нічого не надсилає назовні).",
                 obj({"path": s}, ["path"]), self.transcribe_video, "exec", "video"),
            Tool("find_scene_visually", "Знайти сцену за картинкою: вибірка кадрів і модель із зором. Наближений час; кадри йдуть моделі.",
                 obj({"path": s, "description": s, "step_seconds": {"type": "integer"}, "max_frames": {"type": "integer"}},
                     ["path", "description"]), self.find_scene_visually, "exec", "video", sensitive_if=frames_warning),
            Tool("play_video_at", "Відкрити відео у VLC на вказаному часі (00:12:34) і перевірити, що плеєр справді на цьому моменті.",
                 obj({"path": s, "time": s}, ["path", "time"]), self.play_video_at, "exec", "video", controls_pc=True),
        ]
