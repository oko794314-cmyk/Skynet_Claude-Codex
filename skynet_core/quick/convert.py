"""Selected files into another format, on this PC and without ffmpeg.exe: pictures through Pillow, sound and video through
PyAV. A new file is written next to the original under a free name; the original is only read."""

from __future__ import annotations

import os
import shutil
from fractions import Fraction
from pathlib import Path
from typing import Any, Callable

from .win import QuickError

PICTURES = {".jpg", ".jpeg", ".jfif", ".png", ".webp", ".bmp", ".gif", ".tif", ".tiff", ".avif", ".ico"}
VIDEO = {".mp4", ".mov", ".webm", ".mkv", ".avi", ".m4v", ".wmv", ".mpg", ".mpeg", ".ts", ".3gp"}
SOUND = {".mp3", ".wav", ".m4a", ".aac", ".ogg", ".oga", ".opus", ".flac", ".wma"}
Tell = Callable[[float], None]


class Stopped(Exception):
    pass


def kind(path: str) -> str:
    s = Path(path).suffix.lower()
    return "picture" if s in PICTURES else "video" if s in VIDEO else "sound" if s in SOUND else "pdf" if s == ".pdf" else ""


def _and(names: list[str]) -> str:
    return names[0] if len(names) == 1 else ", ".join(names[:-1]) + " і " + names[-1]


def choices(files: list[str]) -> list[dict[str, str]]:
    """What can be done with exactly these files: [{"id", "name", "icon"}]."""
    kinds = [kind(f) for f in files]
    has = set(kinds) - {""}
    out = []

    def other(k: str, main: set[str], first: str, second: str) -> str:
        """The usual format, or the second one when every such file already has it."""
        return second if all(Path(f).suffix.lower() in main for f, x in zip(files, kinds) if x == k) else first

    to = []
    if "picture" in has:
        to.append(other("picture", {".jpg", ".jpeg", ".jfif"}, "JPG", "PNG"))
    if "video" in has and other("video", {".mp4"}, "MP4", ""):
        to.append("MP4")
    if "sound" in has:
        to.append(other("sound", {".mp3"}, "MP3", "WAV"))
    if to:
        out.append({"id": "to", "name": "У " + _and(to), "icon": "repeat"})
    if has & {"picture", "video"}:
        out.append({"id": "small", "name": "Стиснути", "icon": "minimize"})
    if "video" in has:
        out.append({"id": "sound", "name": "Лише звук", "icon": "music"})
    if has & {"picture", "pdf"} and kinds != ["pdf"]:
        out.append({"id": "pdf", "name": "Зібрати PDF", "icon": "file-text"})
    return out


def free_name(path: Path) -> Path:
    n = 2
    out = path
    while out.exists():
        out = path.with_name(f"{path.stem} ({n}){path.suffix}")
        n += 1
    return out


def _write(target: Path, make: Callable[[Path], None]) -> Path:
    """`make` writes into a hidden neighbour; it gets the real name only when it is whole."""
    part = target.with_name(f"~{os.getpid()}-{target.stem[:80]}{target.suffix}")
    try:
        make(part)
        out = free_name(target)
        os.rename(part, out)  # on Windows this refuses to replace a file, which is what we want
        return out
    except PermissionError:
        raise QuickError("У цю теку не можна писати") from None
    finally:
        part.unlink(missing_ok=True)


# ---------------- pictures ----------------

def _picture(src: Path) -> Any:
    from PIL import Image, ImageOps

    try:
        im = Image.open(src)
        im.load()
    except Exception as e:  # noqa: BLE001 - Pillow's many errors
        raise QuickError("картинка не відкривається") from e
    return ImageOps.exif_transpose(im)


def _flat(im: Any) -> Any:
    """Without transparency, on white."""
    from PIL import Image

    if im.mode in ("RGBA", "LA", "PA") or "transparency" in im.info:
        im = im.convert("RGBA")
        back = Image.new("RGB", im.size, "white")
        back.paste(im, mask=im.getchannel("A"))
        return back
    return im.convert("RGB")


def picture(src: Path, small: bool) -> Path:
    im = _picture(src)
    icc = im.info.get("icc_profile")
    if small:
        im.thumbnail((2560, 2560))
        clear = im.mode in ("RGBA", "LA", "PA") or "transparency" in im.info
        target = src.with_name(f"{src.stem} мале{'.webp' if clear else '.jpg'}")
        out = _write(target, lambda p: im.convert("RGBA").save(p, "WEBP", quality=78, icc_profile=icc) if clear
                     else _flat(im).save(p, "JPEG", quality=76, optimize=True, progressive=True, icc_profile=icc))
        return _smaller(src, out)
    if src.suffix.lower() in (".jpg", ".jpeg", ".jfif"):
        return _write(src.with_suffix(".png"), lambda p: im.save(p, "PNG", icc_profile=icc))
    return _write(src.with_suffix(".jpg"), lambda p: _flat(im).save(p, "JPEG", quality=92, icc_profile=icc))


def _smaller(src: Path, out: Path) -> Path:
    if out.stat().st_size >= src.stat().st_size * 0.95:
        out.unlink()
        raise QuickError("уже маленький, менше не вийде")
    return out


def pdf(files: list[Path]) -> Path:
    """Pictures and PDFs in the given order, one document."""
    import io

    from pypdf import PdfReader, PdfWriter

    book = PdfWriter()
    for f in files:
        if kind(str(f)) == "pdf":
            try:
                r = PdfReader(f)
                if r.is_encrypted:
                    raise QuickError(f"«{f.name}» під паролем")
                for page in r.pages:
                    book.add_page(page)
            except QuickError:
                raise
            except Exception as e:  # noqa: BLE001 - a damaged file
                raise QuickError(f"«{f.name}» не читається") from e
        else:
            im, buf = _flat(_picture(f)), io.BytesIO()
            im.save(buf, "PDF", resolution=max(72, max(im.size) / 11.7), quality=90)  # the long side becomes an A4 page
            for page in PdfReader(buf).pages:
                book.add_page(page)
    name = files[0].stem if len(files) == 1 else f"{files[0].stem} та інші"
    return _write(files[0].with_name(f"{name}.pdf"), lambda p: book.write(p) and None)


# ---------------- sound and video ----------------

def _open(src: Path) -> Any:
    import av

    try:
        return av.open(str(src))
    except Exception as e:  # noqa: BLE001 - av's own errors
        raise QuickError("файл пошкоджений або не відкривається") from e


def _frames(box: Any, streams: list[Any]) -> Any:
    """Decoded frames; one broken packet does not spoil the file."""
    import av

    for packet in box.demux(streams):
        try:
            yield from ((packet.stream, f) for f in packet.decode())
        except av.error.InvalidDataError:
            continue


def sound(src: Path, tell: Tell) -> Path:
    """MP3, or WAV when it already is an MP3."""
    import av

    wav = src.suffix.lower() == ".mp3"
    with _open(src) as box:
        if not box.streams.audio:
            raise QuickError("у відео немає звуку")
        a, length = box.streams.audio[0], float(box.duration or 0) / 1e6
        rate = a.codec_context.sample_rate
        rate = rate if wav or rate in (32000, 44100, 48000) else 44100
        layout = "mono" if a.codec_context.channels == 1 else "stereo"

        def make(p: Path) -> None:
            with av.open(str(p), "w") as out:
                s = out.add_stream("pcm_s16le" if wav else "libmp3lame", rate=rate, layout=layout)
                if not wav:
                    s.codec_context.bit_rate = 192_000
                turn = av.AudioResampler(format="s16" if wav else "s16p", layout=layout, rate=rate)
                for _, f in _frames(box, [a]):
                    for g in turn.resample(f):
                        out.mux(s.encode(g))
                    if length and f.time is not None:
                        tell(f.time / length)
                for g in turn.resample(None):
                    out.mux(s.encode(g))
                out.mux(s.encode(None))

        return _write(src.with_suffix(".wav" if wav else ".mp3"), make)


def video(src: Path, small: bool, tell: Tell) -> Path:
    with _open(src) as box:
        if not box.streams.video:
            raise QuickError("тут немає відео")
        v = box.streams.video[0]
        a = box.streams.audio[0] if box.streams.audio else None
        if not small and v.codec_context.name == "h264" and (a is None or a.codec_context.name in ("aac", "mp3")):
            try:
                return _write(src.with_suffix(".mp4"), lambda p: _rebox(box, v, a, p, tell))  # same picture, new box: seconds
            except QuickError:
                raise
            except Exception as e:  # noqa: BLE001 - odd timestamps: encode it properly instead
                if isinstance(e, Stopped):
                    raise
                box.seek(0)
        target = src.with_name(f"{src.stem} мале.mp4") if small else src.with_suffix(".mp4")
        out = _write(target, lambda p: _encode(box, v, a, p, small, tell))
    return _smaller(src, out) if small else out


def _rebox(box: Any, v: Any, a: Any, p: Path, tell: Tell) -> None:
    import av

    length = float(box.duration or 0) / 1e6
    with av.open(str(p), "w", options={"movflags": "+faststart"}) as out:
        to = {s.index: out.add_stream_from_template(s) for s in (v, a) if s is not None}
        for packet in box.demux([s for s in (v, a) if s is not None]):
            if packet.dts is None:
                continue
            if length and packet.pts is not None:
                tell(float(packet.pts * packet.time_base) / length)
            packet.stream = to[packet.stream.index]
            out.mux(packet)


def _encode(box: Any, v: Any, a: Any, p: Path, small: bool, tell: Tell) -> None:
    import av

    length = float(box.duration or 0) / 1e6
    fps = v.average_rate or v.guessed_rate or Fraction(30)
    if fps > 120 or fps <= 0:
        fps = Fraction(30)
    v.codec_context.thread_type = "AUTO"
    with av.open(str(p), "w", options={"movflags": "+faststart"}) as out:
        vs = as_ = turn = graph = None
        if a is not None:
            as_ = out.add_stream("aac", rate=48000, layout="stereo")
            as_.codec_context.bit_rate = 96_000 if small else 192_000
            turn = av.AudioResampler(format="fltp", layout="stereo", rate=48000)
        waiting: list[Any] = []  # sound before the first picture
        last = -1
        for stream, f in _frames(box, [s for s in (v, a) if s is not None]):
            if stream is a:
                for g in turn.resample(f):
                    if vs is None:
                        waiting.append(g)
                    else:
                        out.mux(as_.encode(g))
                continue
            if vs is None:
                turned = int(getattr(f, "rotation", 0) or 0) % 360  # phones film sideways and write the angle beside
                wide, high = (f.height, f.width) if turned in (90, 270) else (f.width, f.height)
                k = min(1.0, 1280 / max(wide, high)) if small else 1.0
                wide, high = max(2, int(wide * k) // 2 * 2), max(2, int(high * k) // 2 * 2)
                vs = out.add_stream("libx264", rate=fps, options={"crf": "28" if small else "20", "preset": "veryfast"})
                vc = vs.codec_context
                vc.width, vc.height, vc.pix_fmt, vc.time_base = wide, high, "yuv420p", v.time_base
                graph = _turner(v, f, turned, wide, high)
                for g in waiting:
                    out.mux(as_.encode(g))
                waiting = []
            graph.push(f)
            while True:
                try:
                    g = graph.pull()
                except (av.error.BlockingIOError, av.error.EOFError):
                    break
                if g.pts is None or g.pts <= last:
                    continue  # two pictures at one moment
                last = g.pts
                g.pict_type = 0
                out.mux(vs.encode(g))
            if length and f.time is not None:
                tell(f.time / length)
        if vs is None:
            raise QuickError("відео порожнє")
        out.mux(vs.encode(None))
        if as_ is not None:
            for g in turn.resample(None):
                out.mux(as_.encode(g))
            out.mux(as_.encode(None))


def _turner(v: Any, f: Any, turned: int, wide: int, high: int) -> Any:
    import av

    g = av.filter.Graph()
    chain = [g.add_buffer(width=f.width, height=f.height, format=f.format, time_base=v.time_base)]
    for name, args in {90: [("transpose", "cclock")], 270: [("transpose", "clock")], 180: [("hflip", ""), ("vflip", "")]}.get(turned, []):
        chain.append(g.add(name, args or None))
    chain += [g.add("scale", f"{wide}:{high}"), g.add("format", "yuv420p"), g.add("buffersink")]
    g.link_nodes(*chain).configure()
    return g


# ---------------- one press, many files ----------------

def run(files: list[str], do: str, step: Callable[[int, float, str, str], None], stopped: Callable[[], bool]) -> list[str]:
    """step(index, share done, new file or "", error or ""). Returns the new files."""
    paths = [Path(f) for f in files]
    if do == "pdf":
        good = [p for p in paths if kind(str(p)) in ("picture", "pdf")]
        made = [str(pdf(good))]
        step(len(paths) - 1, 1.0, made[0], "")
        return made
    made = []
    for i, p in enumerate(paths):
        def tell(share: float, i: int = i) -> None:
            if stopped():
                raise Stopped()
            step(i, max(0.0, min(0.99, share)), "", "")

        k, out, err = kind(str(p)), None, ""
        try:
            tell(0.0)
            if not p.is_file():
                raise QuickError("файлу вже немає")
            if shutil.disk_usage(p.parent).free < p.stat().st_size + 200 * 2**20:
                raise QuickError("на диску замало місця")
            if k == "picture" and do in ("to", "small"):
                out = picture(p, do == "small")
            elif k == "video" and do in ("to", "small"):
                if do == "to" and p.suffix.lower() == ".mp4":
                    raise QuickError("уже MP4")
                out = video(p, do == "small", tell)
            elif (k == "video" and do == "sound") or (k == "sound" and do == "to"):
                out = sound(p, tell)
            else:
                raise QuickError("пропустив: інший тип файлу")
        except QuickError as e:
            err = str(e)
        except Stopped:
            raise
        except Exception as e:  # noqa: BLE001 - one odd file does not stop the rest
            err = f"не вийшло ({type(e).__name__})"
        if out:
            made.append(str(out))
        step(i, 1.0, str(out or ""), err)
    return made
