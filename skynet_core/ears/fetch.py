"""Fetching a model once and for good. Half a gigabyte over a home line breaks off, the program gets closed, an antivirus
holds a fresh file: none of that may throw away what has already come."""

from __future__ import annotations

import contextlib
import errno
import hashlib
import logging
import os
import shutil
import tarfile
import threading
import time
from pathlib import Path
from typing import IO, Any, Callable, Iterator

log = logging.getLogger(__name__)

TRIES = 8            # breaks in a row without a single new byte
PAUSE_S = 2.0
HELD_S = 20.0        # how long an antivirus may hold a file that has just been written
SPARE = 50 * 2**20   # the disk is never filled to the last byte
DOWN = 0.85          # this part of the progress is the download, the rest is unpacking


class Closing(RuntimeError):
    """Skynet is being closed; what has come stays."""


class _Counted:
    """Pieces of bytes as a file for tarfile, which counts what has passed."""

    def __init__(self, parts: Iterator[bytes], step: Callable[[int], None]) -> None:
        self.parts, self.step, self.rest, self.got = parts, step, b"", 0

    def read(self, n: int = -1) -> bytes:
        while len(self.rest) < n:
            part = next(self.parts, None)
            if part is None:
                break
            self.got += len(part)
            self.step(self.got)
            self.rest += part
        out, self.rest = self.rest[:n], self.rest[n:]
        return out


@contextlib.contextmanager
def _alone(path: Path, over: threading.Event) -> Iterator[None]:
    """Two Skynets never write one file. The system lets go of the lock even when a program is killed."""
    f = path.open("a+b")
    try:
        while True:
            try:
                _lock(f)
                break
            except OSError:
                if over.wait(1):
                    raise Closing("SkyNet закривається") from None
        yield
    finally:
        f.close()


def _lock(f: IO[bytes]) -> None:
    if os.name == "nt":
        import msvcrt

        f.seek(0)
        msvcrt.locking(f.fileno(), msvcrt.LK_NBLCK, 1)  # type: ignore[attr-defined]
    else:
        import fcntl

        fcntl.flock(f, fcntl.LOCK_EX | fcntl.LOCK_NB)


def _patient(act: Callable[[], Any]) -> None:
    """On Windows a file that was just written may be held by the antivirus for some seconds."""
    until = time.monotonic() + HELD_S
    while True:
        try:
            act()
            return
        except PermissionError:
            if time.monotonic() > until:
                raise
            time.sleep(0.5)


def _whole(path: Path, sha: str) -> bool:
    try:
        with path.open("rb") as f:
            return hashlib.file_digest(f, "sha256").hexdigest() == sha
    except OSError:
        return False


def _get(http: Any, url: str, size: int, part: Path, step: Callable[[int], None], over: threading.Event) -> None:
    """The archive into `part`, from the byte where the last attempt ended."""
    import httpx

    fails = 0
    while (have := part.stat().st_size if part.exists() else 0) < size:
        try:
            with http.stream("GET", url, headers={"Range": f"bytes={have}-"} if have else {}) as r:
                if have and r.status_code != 206:  # this server cannot go on from the middle
                    have = 0
                r.raise_for_status()
                with part.open("ab" if have else "wb") as f:
                    for piece in r.iter_bytes(2**18):
                        f.write(piece)
                        have, fails = have + len(piece), 0
                        step(have)
                        if over.is_set():
                            raise Closing("SkyNet закривається")
            if have < size:
                raise httpx.ReadError("the line broke off")
        except httpx.HTTPError as e:
            fails += 1
            log.warning("model download broke at %d of %d bytes: %s: %s", have, size, type(e).__name__, e)
            if fails >= TRIES or (isinstance(e, httpx.HTTPStatusError) and e.response.status_code < 500):
                raise
            if over.wait(PAUSE_S * fails):
                raise Closing("SkyNet закривається") from None


def _unpack(parts: Iterator[bytes], folder: Path, files: dict[str, str], step: Callable[[int], None]) -> None:
    with tarfile.open(fileobj=_Counted(parts, step), mode="r|bz2") as tar:  # type: ignore[arg-type]
        for m in tar:
            name = m.name.rsplit("/", 1)[-1]
            if name in files and m.isfile() and (src := tar.extractfile(m)):
                with (folder / f"{name}.new").open("wb") as f:
                    shutil.copyfileobj(src, f, 2**20)


def _pieces(part: Path, over: threading.Event) -> Iterator[bytes]:
    with part.open("rb") as f:
        while piece := f.read(2**18):
            if over.is_set():
                raise Closing("SkyNet закривається")
            yield piece


def download(folder: Path, archive: str, size: int, files: dict[str, str], unpacked: int, step: Callable[[int], None],
             single: dict[str, tuple[str, str]] | None = None, over: threading.Event | None = None) -> None:
    """Puts `files` (name -> SHA-256) of a .tar.bz2 of `size` bytes into the folder, and `single` files (address -> name,
    SHA-256). A file gets its name only when it is whole. Raises RuntimeError with a text for the person."""
    over, single = over or threading.Event(), single or {}
    want = {**files, **dict(single.values())}
    part = folder / "download.part"
    try:
        folder.mkdir(parents=True, exist_ok=True)
        with _alone(folder / "download.lock", over):
            if all((folder / n).is_file() for n in want):  # another Skynet has just fetched it
                return
            _fetch(folder, archive, size, files, unpacked, step, single, over, part)
    except RuntimeError:
        raise
    except Exception as e:  # noqa: BLE001 - network, disk and archive errors alike
        log.warning("model %s: %s: %s", folder.name, type(e).__name__, e)
        got = part.stat().st_size if part.exists() else 0
        if isinstance(e, OSError) and (e.errno == errno.ENOSPC or getattr(e, "winerror", 0) in (39, 112)):
            raise RuntimeError("на диску закінчилось місце, модель не помістилась") from None
        if isinstance(e, PermissionError):
            raise RuntimeError(f"Windows не дає записати модель у {folder}. Можливо, заважає антивірус") from None
        kept = f". Уже є {got * 100 // size}%, далі піде звідти" if got else ""
        raise RuntimeError(f"модель не завантажилась, перевір інтернет і спробуй ще раз{kept}") from None


def _fetch(folder: Path, archive: str, size: int, files: dict[str, str], unpacked: int, step: Callable[[int], None],
           single: dict[str, tuple[str, str]], over: threading.Event, part: Path) -> None:
    import httpx

    shutil.rmtree(folder.with_name(folder.name + ".new"), ignore_errors=True)  # left by an older version when it was closed
    if part.exists() and part.stat().st_size > size:
        part.unlink()
    free = shutil.disk_usage(folder).free
    left = size - (part.stat().st_size if part.exists() else 0)
    keep = free >= left + unpacked + SPARE
    if not keep and part.exists():  # no room for both: unpack on the way, as if from the beginning
        free += part.stat().st_size
        part.unlink()
    if free < unpacked + SPARE:
        raise RuntimeError(f"для моделі треба {(unpacked + SPARE) // 2**20} МБ вільного місця на диску, а є {free // 2**20}")
    with httpx.Client(follow_redirects=True, timeout=60, headers={"Accept-Encoding": "identity"}) as http:
        for url, (name, sha) in single.items():
            if not _whole(folder / name, sha):
                r = http.get(url)
                r.raise_for_status()
                (folder / f"{name}.new").write_bytes(r.content)
        if keep:
            _get(http, archive, size, part, lambda n: step(int(n * DOWN)), over)
            try:
                _unpack(_pieces(part, over), folder, files, lambda n: step(int(size * DOWN + n * (1 - DOWN))))
            except (tarfile.TarError, EOFError, OSError) as e:
                if isinstance(e, OSError) and e.errno is not None:
                    raise  # the disk, not the archive
                part.unlink()
                raise RuntimeError("модель завантажилась з помилкою, спробуй ще раз") from None
        else:
            with http.stream("GET", archive) as r:
                r.raise_for_status()
                _unpack(_stoppable(r.iter_bytes(2**18), over), folder, files, step)
    for name, sha in {**files, **dict(single.values())}.items():
        new = folder / f"{name}.new"
        if new.exists():
            if not _whole(new, sha):
                new.unlink()
                part.unlink(missing_ok=True)
                raise RuntimeError("модель завантажилась з помилкою, спробуй ще раз")
            _patient(lambda new=new, name=name: os.replace(new, folder / name))  # type: ignore[misc]
        elif not (folder / name).is_file():
            part.unlink(missing_ok=True)
            raise RuntimeError("модель завантажилась з помилкою, спробуй ще раз")
    with contextlib.suppress(OSError):  # it only takes up room
        _patient(lambda: part.unlink(missing_ok=True))


def _stoppable(parts: Iterator[bytes], over: threading.Event) -> Iterator[bytes]:
    for piece in parts:
        if over.is_set():
            raise Closing("SkyNet закривається")
        yield piece


def small(folder: Path, url: str, name: str, sha: str, over: threading.Event | None = None) -> None:
    """One file of some megabytes: whole and checked, or not there at all. RuntimeError has a text for the person."""
    import httpx

    if (folder / name).is_file():
        return
    try:
        folder.mkdir(parents=True, exist_ok=True)
        with _alone(folder / "download.lock", over or threading.Event()):
            if (folder / name).is_file():
                return
            r = httpx.get(url, follow_redirects=True, timeout=60)
            r.raise_for_status()
            new = folder / f"{name}.new"
            new.write_bytes(r.content)
            if not _whole(new, sha):
                new.unlink()
                raise RuntimeError("модель завантажилась з помилкою, спробуй ще раз")
            _patient(lambda: os.replace(new, folder / name))
    except RuntimeError:
        raise
    except Exception as e:  # noqa: BLE001 - network and disk alike
        log.warning("model %s: %s: %s", name, type(e).__name__, e)
        raise RuntimeError("модель не завантажилась, перевір інтернет і спробуй ще раз") from None
