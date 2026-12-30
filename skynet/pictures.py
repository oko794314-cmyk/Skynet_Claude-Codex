"""Pictures of the chat: what the person attached and what the agent shows back.

They lie as files in one folder (the window's uploads); a message and a card keep only the file's name, so a long
conversation stays light. Nothing outside that folder can be named, whatever a message or a model says.
"""
from __future__ import annotations

import io
import secrets
from pathlib import Path
from typing import Any

FOLDER: Path | None = None  # set by the window's engine; without it the agent keeps them in its own home
SIDE = 1568                 # the longest side a model gets: more is only paid for, not seen
MAX_PIXELS = 60_000_000
KINDS = {".jpg", ".jpeg", ".png", ".webp", ".gif", ".bmp"}


def folder() -> Path:
    if FOLDER is not None:
        d = FOLDER
    else:
        from . import config

        d = config.home() / "pictures"
    d.mkdir(parents=True, exist_ok=True)
    return d


def find(name: str) -> Path | None:
    """The picture with this name (or a full path to it), only when it really lies in the chat's folder."""
    try:
        root = folder().resolve()
        p = (root / Path(str(name).replace("\\", "/")).name).resolve()
        given = Path(str(name))
        if given.is_absolute() and given.resolve() != p:
            return None
        return p if p.parent == root and p.is_file() and p.suffix.lower() in KINDS else None
    except OSError:
        return None


def read(data: bytes | Path) -> Any:
    """PIL image, turned the way it was taken, in plain RGB. ValueError when it is not a picture we can read."""
    from PIL import Image, ImageOps

    try:
        img = Image.open(io.BytesIO(data) if isinstance(data, bytes) else data)
        if img.width * img.height > MAX_PIXELS:
            raise ValueError("картинка завелика")
        img = ImageOps.exif_transpose(img)
        if img.mode in ("RGBA", "LA", "P"):  # a transparent logo is read on white, not on black
            img = img.convert("RGBA")
            back = Image.new("RGBA", img.size, (255, 255, 255, 255))
            back.alpha_composite(img)
            img = back
        return img.convert("RGB")
    except ValueError:
        raise
    except Exception as e:  # noqa: BLE001  PIL raises many kinds for a broken or unknown file
        raise ValueError("це не картинка, яку я вмію читати (підійде jpg, png, webp, gif)") from e


def fit(img: Any, side: int = SIDE) -> Any:
    k = max(img.size) / side
    if k <= 1:
        return img
    from PIL import Image

    return img.resize((max(1, round(img.width / k)), max(1, round(img.height / k))), Image.LANCZOS)


def jpeg(img: Any, quality: int = 82) -> bytes:
    buf = io.BytesIO()
    img.save(buf, "JPEG", quality=quality, optimize=True)
    return buf.getvalue()


def save(img: Any, quality: int = 82) -> str:
    name = f"sk-{secrets.token_hex(8)}.jpg"
    (folder() / name).write_bytes(jpeg(img, quality))
    return name


def for_model(names: list[str]) -> list[bytes]:
    """The attached pictures as the model gets them; what cannot be read is left out."""
    out = []
    for n in names[:8]:
        p = find(n)
        if p is None:
            continue
        try:
            out.append(jpeg(fit(read(p)), 80))
        except (ValueError, OSError):
            continue
    return out
