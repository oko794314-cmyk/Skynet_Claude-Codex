"""Seeing the screen and using the mouse and keyboard anywhere: the computer-use loop's hands and eyes.

Cheapest first: `ui_elements` reads the active window's buttons and fields as text
(Windows UI Automation, no picture, a few hundred tokens). `screenshot` sends a
compressed picture with numbered marks on the buttons it found, so even a small
local model can say «click_element n=7» instead of guessing pixels. Clicks by
coordinates take the last screenshot's pixels; Skynet maps them back to the real screen.

Safety, independent of the model:
- Stop: base.STOP (Stop button, Ctrl+Alt+S, or the mouse thrown into the top-left corner) ends any action.
- Window lock: Skynet remembers which window it last looked at; if another window took the front,
  it refuses to click or type until it has looked again, so it never types into a foreign window.
- Clicks on «Надіслати», «Оплатити», «Видалити»… and Enter in a messenger always ask the person.
- Password fields: their value is never read, and Skynet does not type into them.
"""
from __future__ import annotations

import io
import re
import sys
import time
from typing import Any

from .base import ALWAYS, FREE, SESSION, STOP, Context, Stopped, ToolError, check_stop, signal, sleep, tool, section

section(__name__, "screen")

IS_WIN = sys.platform == "win32"
MAX_W = 1366        # wide enough to read text, small enough to be cheap
MAX_W_LOCAL = 1024  # the local model reads each picture on the CPU (~25 s): fewer pixels, faster
MAX_MARKS = 60

_state: dict[str, Any] = {"scale": 1.0, "left": 0, "top": 0, "size": (0, 0), "elements": [], "hwnd": 0, "title": "",
                          "coord": "pixels"}

# Buttons whose click sends, pays or deletes: always ask, whatever the session allows.
RISKY = re.compile(r"надісл|відправ|\bsend\b|submit|оплат|сплат|\bpay\b|pay now|купит|\bкупи\b|\bbuy\b|checkout|"
                   r"оформ\w* замовл|place order|переказ|transfer|видал|delete|удал|стерти|erase|формат|"
                   r"очист\w* кошик|empty recycle|uninstall|опублік|publish|відписат|unsubscribe|підтвердит\w* (оплат|платіж|замовл|брон)|"
                   r"заброн|зарезерв|забронир|\bbook\b|\breserve\b|complete booking",
                   re.I)
# Windows where Enter sends a message.
MESSENGERS = re.compile(r"telegram|viber|whatsapp|discord|signal|messenger|slack|teams|skype|gmail|outlook|"
                        r"\bпошта\b|\bmail\b|instagram|facebook|tiktok|twitter|\bx\.com|thunderbird", re.I)


_places: list[dict[str, Any]] = []  # where the agent clicked or showed things: «тіні минулих дій»


def remember_place(it: dict[str, Any], what: str = "клік") -> None:
    """Keeps a small ring of past places (name, window, box) so «де я це бачив?» can outline them again."""
    try:
        _places.append({"name": it.get("name", ""), "kind": it.get("kind", ""), "what": what, "at": time.time(),
                        "l": it["l"], "t": it["t"], "r": it["r"], "b": it["b"], "win": fg_window()[1][:60] if IS_WIN else ""})
        del _places[:-200]
    except Exception:  # noqa: BLE001 - memory of places must never break an action
        pass


def risky(name: str) -> bool:
    return bool(RISKY.search(name or ""))


def dpi_aware() -> None:
    """Real pixels everywhere: screenshots and the cursor must use the same coordinates."""
    if IS_WIN:
        import ctypes

        try:
            ctypes.windll.shcore.SetProcessDpiAwareness(2)  # type: ignore[attr-defined]
        except Exception:
            try:
                ctypes.windll.user32.SetProcessDPIAware()  # type: ignore[attr-defined]
            except Exception:
                pass


def crop_box(win: tuple[int, int, int, int], mon: dict[str, int], min_side: int = 200,
             max_share: float = 0.8) -> dict[str, int] | None:
    """The part of the screen to send when only the active window matters: the window clipped to the monitor.
    None (= whole screen) when the window is nearly full-screen anyway, too small to be the real work area, or off
    the screen. Qwen reads about one token per 32x32 pixels, so a 500x700 Calculator is ~350 tokens instead of ~1000."""
    l, t, r, b = win
    ml, mt = mon["left"], mon["top"]
    mr, mb = ml + mon["width"], mt + mon["height"]
    l, t, r, b = max(l, ml), max(t, mt), min(r, mr), min(b, mb)
    w, h = r - l, b - t
    if w < min_side or h < min_side:
        return None
    if w * h > max_share * mon["width"] * mon["height"]:
        return None
    return {"left": l, "top": t, "width": w, "height": h}


def grab_image(max_w: int = MAX_W, window_only: bool = False):
    """PIL image of the primary screen, or of the active window only: (image, scale to real pixels, left, top)."""
    img, scale, left, top, _state["cropped"], _state["hidden"] = look(max_w, window_only)
    return img, scale, left, top


def look(max_w: int = MAX_W, window_only: bool = False):
    """The same, plus (cropped, hidden windows), and what the agent remembers of its own last look stays as it was."""
    import mss
    from PIL import Image

    with mss.mss() as sct:
        mon = sct.monitors[1]
        area = None
        if window_only and IS_WIN:
            try:
                from .windows import window_rect

                area = crop_box(window_rect(fg_window()[0]), mon)
            except Exception:  # noqa: BLE001  no rectangle: the whole screen
                area = None
        mon = area or mon
        raw = sct.grab(mon)
        img = Image.frombytes("RGB", raw.size, raw.bgra, "raw", "BGRX")
    hidden = mask_secrets(img, mon["left"], mon["top"])
    scale = 1.0
    if img.width > max_w:
        scale = img.width / max_w
        img = img.resize((max_w, round(img.height / scale)), Image.LANCZOS)
    return img, scale, mon["left"], mon["top"], area is not None, hidden


class Reel:
    """The main screen picture after picture, for video: next() gives a frame of PyAV, or None when nothing has changed.
    Windows with keys, passwords and money are blacked out like in look(). One thread only."""

    def __init__(self, width: int = 1280) -> None:
        self.width, self.sct, self.last = width, None, None

    def _grab(self):
        import mss

        if self.sct is None:
            self.sct = mss.mss()
        mon = self.sct.monitors[1]
        raw = self.sct.grab(mon)
        return raw.raw, raw.width, raw.height, mon["left"], mon["top"]

    @staticmethod
    def _secret():
        """Where the secret windows are, and whether that is known."""
        if not IS_WIN:
            return [], True
        try:
            from .windows import sensitive_rects

            return [r for _, r in sensitive_rects()], True
        except Exception:  # noqa: BLE001
            return [], False

    def next(self):
        import av
        import numpy as np

        before, sure = self._secret()  # asked twice: a window that is being dragged is covered where it was and where it is
        try:
            raw, w, h, left, top = self._grab()
        except Exception:
            self.sct = self.last = None  # the screen was locked or has changed its size: begin anew next time
            raise
        now = np.frombuffer(bytearray(raw), np.uint8).reshape(h, w, 4)
        after, still = self._secret()
        for x1, y1, x2, y2 in before + after:
            now[max(0, y1 - top - 2):max(0, y2 - top + 2), max(0, x1 - left - 2):max(0, x2 - left + 2)] = 0
        if not (sure and still):
            now[:] = 0  # fails closed
        if self.last is not None and np.array_equal(now, self.last):
            return None
        self.last = now
        width = min(self.width, w) // 2 * 2
        return av.VideoFrame.from_ndarray(now, format="bgra").reformat(width, round(h * width / w) // 2 * 2, "yuv420p", interpolation="AREA")


def mask_secrets(img, left: int, top: int) -> list[str]:
    """Blacks out every visible window with keys, passwords or money in the picture, before it goes anywhere.
    Fails closed: if the windows cannot be listed on Windows, the whole picture is blacked out."""
    if not IS_WIN:
        return []
    from PIL import ImageDraw

    try:
        from .windows import sensitive_rects

        rects = sensitive_rects()
    except Exception:  # noqa: BLE001
        ImageDraw.Draw(img).rectangle([0, 0, img.width, img.height], fill=(0, 0, 0))
        return ["(не вдалось перевірити вікна: скрін закрито)"]
    d = ImageDraw.Draw(img)
    try:
        from PIL import ImageFont

        font = ImageFont.truetype("arial.ttf", 16)  # the default PIL font has no Cyrillic
    except Exception:
        font = None
    for title, (l, t, r, b) in rects:
        d.rectangle([l - left - 2, t - top - 2, r - left + 2, b - top + 2], fill=(0, 0, 0))
        d.text((max(0, l - left + 10), max(0, t - top + 10)), "приховано Скайнетом", fill=(200, 200, 200), font=font)
    return [t for t, _ in rects]


def jpeg(img, quality: int = 60) -> bytes:
    buf = io.BytesIO()
    img.save(buf, "JPEG", quality=quality, optimize=True)
    return buf.getvalue()


def grab(max_w: int = MAX_W, quality: int = 60) -> tuple[bytes, tuple[int, int], float, int, int]:
    """JPEG of the primary screen: (bytes, (w, h) of the image, scale to real pixels, left, top)."""
    img, scale, left, top = grab_image(max_w)
    return jpeg(img, quality), img.size, scale, left, top


def to_real(x: float, y: float) -> tuple[int, int]:
    w, h = _state["size"]
    if not w:
        raise ToolError("спершу зроби screenshot, щоб знати координати")
    if _state.get("coord") == "norm1000":  # models trained on 0..1000 coordinates (some Qwen-VL builds)
        x, y = x * w / 1000, y * h / 1000
    if not (0 <= x <= w and 0 <= y <= h):
        raise ToolError(f"точка ({x:.0f}, {y:.0f}) поза скріном {w}x{h}")
    s = _state["scale"]
    return round(_state["left"] + x * s), round(_state["top"] + y * s)


def _has_display() -> bool:
    import os

    return bool(os.environ.get("DISPLAY"))


# ---- the window Skynet is working in --------------------------------------------------

def fg_window() -> tuple[int, str]:
    if not IS_WIN:
        return 0, ""
    from .windows import _title, user32

    h = int(user32.GetForegroundWindow() or 0)
    return h, _title(h) if h else ""


def remember_window() -> None:
    h, title = fg_window()
    if h and IS_WIN and is_own(h, title):
        return
    _state["hwnd"], _state["title"], _state["hwnd_at"] = h, title, time.time()


OWN_PROCS = ("skynet-desktop.exe",)
TARGET_TTL = 1800


def is_own(hwnd: int, title: str) -> bool:
    """Skynet's own window, approval card, island or toast."""
    if title.strip().lower() in ("скайнет", "скайнет лаб", "skynet", "skynet island", "skynet toast"):
        return True
    try:
        import ctypes
        from ctypes import wintypes

        import psutil

        pid = wintypes.DWORD()
        ctypes.windll.user32.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))  # type: ignore[attr-defined]
        return psutil.Process(pid.value).name().lower() in OWN_PROCS
    except Exception:  # noqa: BLE001
        return False


def new_run() -> None:
    """A window remembered long ago says nothing about the new task."""
    if time.time() - float(_state.get("hwnd_at") or 0) > TARGET_TTL:
        _state["hwnd"] = 0


def leave_own_window() -> None:
    """The person answers a card or types in the chat, so Skynet's window is in front: go back to the window being
    worked in (or to the one right behind the chat), instead of failing or photographing the chat itself."""
    if not IS_WIN:
        return
    h, title = fg_window()
    if not h or not is_own(h, title):
        return
    from . import windows as W

    target = int(_state.get("hwnd") or 0)
    if not (target and W.user32.IsWindow(target) and W.user32.IsWindowVisible(target)):
        target = next((w for w, t, _ in W.windows() if not W.user32.IsIconic(w) and not W.is_sensitive(t) and not is_own(w, t)), 0)
    if target:
        W.focus(target)


def check_lock() -> None:
    """Refuse to act when another window came to the front since Skynet last looked."""
    if not IS_WIN or not _state.get("hwnd"):
        return
    leave_own_window()
    h, title = fg_window()
    if h and h != _state["hwnd"]:
        old = _state.get("title") or "?"
        raise ToolError(f"активне вікно змінилось («{old[:40]}» → «{title[:40]}»). Нічого не робив. "
                        "Подивись знову (screenshot або ui_elements), потім дій.")


def stop_if_corner() -> None:
    """Fail-safe like in other computer-use tools: the person throws the mouse into the top-left corner."""
    check_stop()
    if not IS_WIN:
        return
    import ctypes
    from ctypes import wintypes

    pt = wintypes.POINT()
    ctypes.windll.user32.GetCursorPos(ctypes.byref(pt))  # type: ignore[attr-defined]
    if pt.x <= 1 and pt.y <= 1:
        STOP.set()
        raise Stopped("зупинено: мишка в лівому верхньому куті")


def before_action(lock: bool = True) -> None:
    if not IS_WIN:
        raise ToolError("працює лише на Windows")
    stop_if_corner()
    from .windows import guard_foreground

    if lock:
        check_lock()
    guard_foreground()


# ---- UI Automation: the window's controls as text --------------------------------------

def clean_name(name: str) -> str:
    """Drop icon-font glyphs (private use area): they read as empty boxes to the model."""
    name = "".join(ch for ch in name if not 0xE000 <= ord(ch) <= 0xF8FF)
    return " ".join(name.split())


CLICKABLE = {"ButtonControl", "MenuItemControl", "ListItemControl", "TabItemControl", "HyperlinkControl",
             "CheckBoxControl", "RadioButtonControl", "ComboBoxControl", "TreeItemControl", "EditControl",
             "SplitButtonControl", "DocumentControl"}
KIND_UA = {"ButtonControl": "кнопка", "MenuItemControl": "меню", "ListItemControl": "пункт", "TabItemControl": "вкладка",
           "HyperlinkControl": "посилання", "CheckBoxControl": "галочка", "RadioButtonControl": "перемикач",
           "ComboBoxControl": "список", "TreeItemControl": "пункт", "EditControl": "поле", "SplitButtonControl": "кнопка",
           "DocumentControl": "документ", "TextControl": "текст"}
PASSWORD = "поле пароля"


def _root(auto, window: str = ""):
    if window:
        from .windows import focus, wait_window

        w = wait_window(window, 4)
        if not w:
            raise ToolError(f"не бачу вікна «{window}»")
        focus(w[0])
        root = auto.ControlFromHandle(w[0])
    else:
        from .windows import guard_foreground

        leave_own_window()
        guard_foreground()
        root = auto.GetForegroundControl()
    if root is None:
        raise ToolError("немає активного вікна")
    # Store apps (Settings, Calculator): the frame window only holds the title bar,
    # the content lives in a CoreWindow child.
    if root.ClassName == "ApplicationFrameWindow":
        core = root.Control(searchDepth=1, ClassName="Windows.UI.Core.CoreWindow")
        if core and core.Exists(0, 0):
            root = core
    return root


def walk(auto, root, budget: float = 6.0, limit: int = 150) -> list[dict[str, Any]]:
    items: list[dict[str, Any]] = []
    deadline = time.time() + budget
    texts = 0
    for ctrl, _depth in auto.WalkControl(root, includeTop=False, maxDepth=40):
        if time.time() > deadline or len(items) >= limit or STOP.is_set():
            break
        t = ctrl.ControlTypeName
        if t == "TextControl":
            texts += 1
            if texts > 60:
                continue
        if t not in CLICKABLE and t != "TextControl":
            continue
        try:
            r = ctrl.BoundingRectangle
            if r.width() < 3 or r.height() < 3 or ctrl.IsOffscreen:
                continue
            name = clean_name(ctrl.Name or "")
            if not name and t != "EditControl":
                continue
            cx, cy = (r.left + r.right) // 2, (r.top + r.bottom) // 2
            if t == "TextControl" and items and items[-1]["kind"] != "текст":
                p = items[-1]
                if name in p["name"] or (p["l"] <= cx <= p["r"] and p["t"] <= cy <= p["b"]):
                    continue  # a button's own caption: already shown with the button
            kind = KIND_UA.get(t, t)
            value = ""
            if t == "EditControl":
                password = False
                try:
                    password = bool(ctrl.IsPassword)
                except Exception:
                    password = False
                if password:
                    kind = PASSWORD  # its value is never read
                else:
                    try:
                        value = ctrl.GetValuePattern().Value[:40]
                    except Exception:
                        value = ""
        except Exception:
            continue
        items.append({"name": name[:60], "kind": kind, "x": cx, "y": cy, "value": value,
                      "l": r.left, "r": r.right, "t": r.top, "b": r.bottom})
    return items


def describe(items: list[dict[str, Any]], title: str, limit: int = 150) -> str:
    lines = [f"Вікно «{title}»:"]
    for i, it in enumerate(items[:limit], 1):
        v = f" = «{it['value']}»" if it["value"] else ""
        lines.append(f"[{i}] {it['kind']} «{it['name']}»{v}")
    return "\n".join(lines)


@tool("ui_elements", "Кнопки, поля, меню і написи активного вікна текстом з номерами (дешево, точно). Далі click_element.",
      {"window": {"type": "string", "description": "яке вікно (необов'язково, інакше активне)"}}, [], timeout=20)
def ui_elements(window: str = "") -> str:
    if not IS_WIN:
        raise ToolError("працює лише на Windows")
    # The window can close or change while it is being read (a file opening, a dialog): COM then
    # reports «server unavailable». One short retry fixes it; a second failure is told plainly.
    for attempt in range(2):
        try:
            return _ui_elements(window)
        except ToolError:
            raise
        except Exception as e:  # noqa: BLE001
            if type(e).__name__ != "COMError" and "COMError" not in repr(e):
                raise
            if attempt == 0:
                sleep(0.7)
    raise ToolError("вікно змінилось, поки я його читав; спробуй ще раз або зроби screenshot")


def _ui_elements(window: str = "") -> str:
    import uiautomation as auto  # type: ignore

    with auto.UIAutomationInitializerInThread():
        root = _root(auto, window)
        items = walk(auto, root)
        title = root.Name or ""
    _state["elements"] = items
    remember_window()
    if not items:
        return f"Вікно «{title}»: не бачу кнопок через UI Automation (може, гра чи браузер). Зроби screenshot."
    return describe(items, title)


# ---- screenshot with numbered marks (set-of-marks) --------------------------------------

def draw_marks(img, items: list[dict[str, Any]], scale: float, left: int, top: int) -> list[int]:
    """Numbered boxes on the picture for clickable elements. Returns which element indexes got a mark."""
    from PIL import ImageDraw, ImageFont

    d = ImageDraw.Draw(img)
    try:
        font = ImageFont.truetype("arialbd.ttf" if IS_WIN else "DejaVuSans-Bold.ttf", 13)
    except Exception:
        font = ImageFont.load_default()
    marked = []
    for i, it in enumerate(items):
        if it["kind"] == "текст" or len(marked) >= MAX_MARKS:
            continue
        box = [(it["l"] - left) / scale, (it["t"] - top) / scale, (it["r"] - left) / scale, (it["b"] - top) / scale]
        if box[2] < 0 or box[3] < 0 or box[0] > img.width or box[1] > img.height:
            continue
        color = (230, 40, 40) if risky(it["name"]) else (255, 0, 200)
        d.rectangle(box, outline=color, width=2)
        label = str(i + 1)
        tw = 8 * len(label) + 4
        lx, ly = max(0, box[0]), max(0, box[1] - 15)
        d.rectangle([lx, ly, lx + tw, ly + 15], fill=color)
        d.text((lx + 2, ly), label, fill=(255, 255, 255), font=font)
        marked.append(i)
    return marked


def observe(marks: bool = True, local: bool = False) -> dict:
    """One look at the screen: a picture (with numbered marks) and the list of what the numbers mean."""
    if not IS_WIN and not _has_display():
        raise ToolError("немає екрана")
    if IS_WIN:
        from .windows import guard_foreground

        leave_own_window()
        guard_foreground()
    check_stop()
    items: list[dict[str, Any]] = []
    title = ""
    if marks and IS_WIN:
        try:
            import uiautomation as auto  # type: ignore

            with auto.UIAutomationInitializerInThread():
                root = _root(auto)
                items = walk(auto, root, budget=2.5, limit=120)
                title = root.Name or ""
        except ToolError:
            raise
        except Exception:  # noqa: BLE001  marks are a help, never a reason to fail the look
            items = []
    if local:  # the own Qwen: fewer pixels (Sky 1.0 / local settings), only the active window when it is small
        img, scale, left, top = grab_image(int(_state.get("local_width") or MAX_W_LOCAL),
                                           _state.get("local_crop") == "window")
    else:
        img, scale, left, top = grab_image(MAX_W)
    marked = draw_marks(img, items, scale, left, top) if items else []
    _state.update(scale=scale, size=img.size, left=left, top=top, elements=items)
    remember_window()
    title = title or _state.get("title", "")
    text = (f"скрін лише активного вікна «{title}», {img.width}x{img.height}." if _state.get("cropped")
            else f"скрін {img.width}x{img.height}, вікно «{title}».")
    if _state.get("hidden"):
        text += f" Закрито чорним особисті вікна ({len(_state['hidden'])}): не намагайся їх читати."
    if marked:
        text += (" Рамки з номерами = елементи: клікай click_element n=номер (точніше за координати). "
                 "Червоні рамки = надсилання/оплата/видалення.\n" + describe(items, title, 80).split("\n", 1)[-1])
    else:
        text += " Координати для click у пікселях цього скріну."
    return {"text": text, "image": jpeg(img)}


@tool("screenshot", "Скрін екрана з номерами на кнопках. Далі click_element n=номер або click(x, y). Дорожче за ui_elements.",
      {"marks": {"type": "boolean", "description": "номери на кнопках (за замовчуванням так)"}}, [], heavy=True, timeout=20)
def screenshot(marks: bool = True, ctx: Context | None = None) -> dict:
    local = bool(ctx and ctx.extra.get("local"))
    return observe(marks, local)


# ---- Mouse and keyboard -----------------------------------------------------------

def _mouse(x: int, y: int, button: str = "left", double: bool = False) -> None:
    import ctypes

    stop_if_corner()
    u = ctypes.windll.user32  # type: ignore[attr-defined]
    signal({"type": "cursor", "x": x, "y": y})
    u.SetCursorPos(x, y)
    time.sleep(0.05)
    signal({"type": "click", "x": x, "y": y})
    down, up = {"left": (0x02, 0x04), "right": (0x08, 0x10), "middle": (0x20, 0x40)}[button]
    for _ in range(2 if double else 1):
        u.mouse_event(down, 0, 0, 0, 0)
        u.mouse_event(up, 0, 0, 0, 0)
        time.sleep(0.06)


def find_element(items: list[dict[str, Any]], n: int = 0, name: str = "") -> int:
    """Index of the element by number, or by its name (exact first, then contains)."""
    if name:
        want = name.lower().strip()
        for pred in (lambda x: x == want, lambda x: x.startswith(want), lambda x: want in x):
            hits = [i for i, it in enumerate(items) if pred(it["name"].lower()) and it["kind"] != "текст"] or \
                   [i for i, it in enumerate(items) if pred(it["name"].lower())]
            if hits:
                return hits[0]
        raise ToolError(f"немає елемента «{name}», зроби ui_elements ще раз")
    if not 1 <= n <= len(items):
        raise ToolError("немає такого номера, зроби ui_elements або screenshot ще раз")
    return n - 1


def _words(s: str) -> set[str]:
    return {w for w in re.split(r"[^\w]+", s.lower()) if len(w) > 1}


def match_elements(items: list[dict[str, Any]], what: str) -> list[int]:
    """Indexes of the elements that fit a spoken name, best first: exact, starts with, contains, then shared words
    («кнопка форматування» finds «Форматування»; «save» finds «Save As»). Captions (text) come after buttons."""
    want = what.lower().strip()
    if not want:
        return []
    ww = _words(want)
    scored: list[tuple[int, int]] = []
    for i, it in enumerate(items):
        name = it["name"].lower()
        if not name:
            continue
        if name == want:
            sc = 100
        elif name.startswith(want):
            sc = 80
        elif want in name:
            sc = 70
        elif name in want and len(name) > 2:
            sc = 60
        else:
            common = ww & _words(name)
            # a word and its ending forms: «форматув» in «форматування»
            stems = sum(1 for a in ww for b in _words(name) if len(a) > 4 and len(b) > 4 and (a[:5] == b[:5]))
            sc = 40 + 10 * len(common) if common else (30 + 5 * stems if stems else 0)
        if sc:
            scored.append((sc - (5 if it["kind"] == "текст" else 0), i))
    scored.sort(key=lambda p: -p[0])
    return [i for _, i in scored]


def fresh_items(window: str = "") -> list[dict[str, Any]]:
    """The clickable elements of the window as they are right now (and remembered for click_element)."""
    for attempt in range(2):
        try:
            _ui_elements(window)
            break
        except ToolError:
            raise
        except Exception as e:  # noqa: BLE001
            if "COMError" not in repr(e) or attempt:
                raise
            sleep(0.5)
    return _state["elements"]


def element_by_name(name: str) -> tuple[int, list[dict[str, Any]]]:
    """Finds an element by name; when the last look does not have it (stale or never made), looks again once.
    This saves the model a ui_elements round trip before almost every click."""
    items = _state["elements"]
    for pass_ in (0, 1):
        hits = match_elements(items, name) if items else []
        if hits:
            return hits[0], items
        if pass_ == 0:
            items = fresh_items()
    raise ToolError(f"немає елемента «{name}» у цьому вікні: глянь ui_elements і назви його точніше")


def element_at(rx: int, ry: int) -> str:
    """Name of the element under a real screen point: from the last look, else UI Automation."""
    hits = [it for it in _state["elements"] if it["l"] <= rx <= it["r"] and it["t"] <= ry <= it["b"]]
    if hits:
        return min(hits, key=lambda it: (it["r"] - it["l"]) * (it["b"] - it["t"]))["name"]
    if IS_WIN:
        try:
            import uiautomation as auto  # type: ignore

            with auto.UIAutomationInitializerInThread():
                c = auto.ControlFromPoint(rx, ry)
                return clean_name(c.Name or "") if c else ""
        except Exception:
            return ""
    return ""


_ghost = {"key": "", "at": 0.0}


def _ghost_preview(it: dict[str, Any]) -> None:
    """«Привид дії»: outline the target BEFORE the approval card, so the person sees what would be pressed."""
    key = f"{it['l']},{it['t']},{it['r']},{it['b']}"
    if _ghost["key"] == key and time.time() - _ghost["at"] < 5:
        return
    _ghost.update(key=key, at=time.time())
    signal({"type": "highlight", "ms": 15000, "items": [{"l": it["l"], "t": it["t"], "r": it["r"], "b": it["b"], "note": "натисну тут?"}]})


def _danger_element(args: dict[str, Any]) -> str | None:
    items = _state["elements"]
    try:
        if args.get("n"):
            it = items[find_element(items, int(args["n"]), "")]
        else:
            hits = match_elements(items, str(args.get("name") or ""))
            if not hits:
                return ALWAYS if risky(str(args.get("name") or "")) else None  # not looked at yet: judge by the asked name
            it = items[hits[0]]
    except ToolError:
        return None
    if args.get("preview"):
        _ghost_preview(it)
        return ALWAYS
    return ALWAYS if risky(it["name"]) else None


def _danger_sequence(args: dict[str, Any]) -> str | None:
    items = _state["elements"]
    for n in args.get("names") or []:
        hits = match_elements(items, str(n))
        if risky(str(n)) or (hits and risky(items[hits[0]]["name"])):
            return ALWAYS
    return None


def _danger_point(args: dict[str, Any]) -> str | None:
    try:
        rx, ry = to_real(float(args["x"]), float(args["y"]))
    except (ToolError, KeyError, ValueError):
        return None
    return ALWAYS if risky(element_at(rx, ry)) else None


def in_messenger() -> bool:
    return bool(MESSENGERS.search(fg_window()[1]))


def _danger_type(args: dict[str, Any]) -> str | None:
    return ALWAYS if args.get("enter") and in_messenger() else None


@tool("click_element", "Клікнути елемент з ui_elements/screenshot: за номером (n) або назвою (name).",
      {"name": {"type": "string", "description": "назва, напр. «OK»"},
       "n": {"type": "integer"}, "button": {"type": "string", "enum": ["left", "right"]}, "double": {"type": "boolean"},
       "preview": {"type": "boolean", "description": "спершу обвести і спитати людину"}},
      [], level=SESSION, timeout=10, danger=_danger_element)
def click_element(n: int = 0, name: str = "", button: str = "left", double: bool = False, preview: bool = False) -> str:
    before_action()
    if not n and not name:
        raise ToolError("дай name або n")
    if n:
        items = _state["elements"]
        i = find_element(items, n, "")
    else:
        i, items = element_by_name(name)
    it = items[i]
    _mouse(it["x"], it["y"], button, double)
    remember_place(it)
    sleep(0.35)
    return f"клікнув [{i + 1}] {it['kind']} «{it['name']}»"


_TARGET = {"what": {"type": "string"}, "box": {"type": "array", "items": {"type": "number"}, "description": "[x1,y1,x2,y2] зі screenshot"},
           "n": {"type": "integer"}, "note": {"type": "string"}}


def _target(spec: dict[str, Any], window: str) -> tuple[dict[str, Any], str]:
    """One thing to outline: a program window, a named element, a mark number or any box of the last screenshot."""
    note = str(spec.get("note") or "")[:60]
    box, n, what = spec.get("box"), int(spec.get("n") or 0), str(spec.get("what") or "")
    if box:
        if not (isinstance(box, (list, tuple)) and len(box) == 4):
            raise ToolError("box це [x1, y1, x2, y2] з останнього screenshot")
        x1, y1 = to_real(min(box[0], box[2]), min(box[1], box[3]))
        x2, y2 = to_real(max(box[0], box[2]), max(box[1], box[3]))
        return {"l": x1, "t": y1, "r": x2, "b": y2, "note": note}, "область"
    if n:
        it = _state["elements"][find_element(_state["elements"], n, "")]
        return {"l": it["l"], "t": it["t"], "r": it["r"], "b": it["b"], "note": note}, f"{it['kind']} «{it['name']}»"
    if not what:
        raise ToolError("дай what, n або box")
    from . import windows as W

    if not window:
        win = W.match_window(what, W.windows())
        if win:  # a program: bring it up and outline it
            h, title, _ = win
            if W.is_sensitive(title):
                raise ToolError(f"«{title[:40]}» це особисте вікно, його не показую")
            W.focus(h)
            l, t, r, b = W.window_rect(h)
            return {"l": l, "t": t, "r": r, "b": b, "note": note}, f"вікно «{title[:50]}»"
    items = fresh_items(window)
    hits = match_elements(items, what)
    if not hits:
        names = ", ".join(dict.fromkeys(it["name"] for it in items if it["name"] and it["kind"] != "текст"))[:400]
        raise ToolError(f"не бачу «{what}» серед елементів. Є: {names or 'нічого схожого'}. Для тексту, картинки чи області: "
                        "зроби screenshot і дай box=[x1,y1,x2,y2]")
    it = items[hits[0]]
    return {"l": it["l"], "t": it["t"], "r": it["r"], "b": it["b"], "note": note or ""}, f"{it['kind']} «{it['name']}»"


@tool("show_on_screen", "Обвести маркером на екрані програму, кнопку (what, n) чи будь-яку область (box); steps: кілька по черзі; note: підпис. Не клікає. Після box звір скріном.",
      {**_TARGET, "window": {"type": "string"}, "seconds": {"type": "integer", "minimum": 2, "maximum": 90},
       "steps": {"type": "array", "items": {"type": "object", "properties": _TARGET}},
       "style": {"type": "string", "enum": ["marker", "sticky", "trail"], "description": "sticky: записка що висить; trail: стежка між цілями"},
       "speak": {"type": "boolean", "description": "озвучити підписи"}, "follow": {"type": "boolean", "description": "рамка йде за вікном"}},
      [], timeout=25, category="screen")
def show_on_screen(what: str = "", window: str = "", seconds: int = 7, box: list | None = None, n: int = 0,
                   note: str = "", steps: list | None = None, style: str = "marker", speak: bool = False,
                   follow: bool = False) -> str:
    if not IS_WIN:
        raise ToolError("працює лише на Windows")
    specs = [s for s in (steps or []) if isinstance(s, dict)][:8] or [{"what": what, "box": box, "n": n, "note": note}]
    items, names = [], []
    for sp in specs:
        item, desc = _target(sp, window)
        items.append(item)
        names.append(desc)
        remember_place(item | {"name": desc.split("«")[-1].strip("»") or desc, "kind": desc.split(" ")[0]}, "показав")
    ev: dict[str, Any] = {"type": "highlight", "ms": int(seconds) * 1000, "items": items}
    if style in ("sticky", "trail"):
        ev["style"] = style
    if speak:
        ev["speak"] = True
    signal(ev)
    if follow:
        _follow(specs, window, ev)
    if len(items) == 1:
        return f"обвів {names[0]}"
    return "обвів по черзі: " + "; ".join(f"{i + 1}) {d}" for i, d in enumerate(names))


def _follow(specs: list[dict[str, Any]], window: str, ev: dict[str, Any]) -> None:
    """The frame follows a program window if it is moved (checks a few times a second until the frame fades)."""
    if len(specs) != 1 or specs[0].get("box") or specs[0].get("n"):
        return
    import threading

    from . import windows as W

    win = W.match_window(str(specs[0].get("what") or ""), W.windows()) if not window else None
    if not win:
        return
    h = win[0]

    def run() -> None:
        last = W.window_rect(h)
        end = time.time() + ev["ms"] / 1000
        while time.time() < end:
            time.sleep(0.35)
            try:
                now = W.window_rect(h)
            except Exception:  # noqa: BLE001 - window closed
                return
            if now != last:
                last = now
                it = dict(ev["items"][0])
                it.update(l=now[0], t=now[1], r=now[2], b=now[3])
                signal({"type": "highlight_move", "items": [it]})

    threading.Thread(target=run, daemon=True).start()


@tool("recall_place", "Де я це бачив/натискав раніше: обводить блідою «тінню» минулі місця за назвою (what), без what показує останні.",
      {"what": {"type": "string"}}, [], timeout=15, category="screen")
def recall_place(what: str = "") -> str:
    if not IS_WIN:
        raise ToolError("працює лише на Windows")
    pool = _places[-60:]
    if what:
        hits = match_elements([{"name": p["name"], "kind": p["kind"]} for p in pool], what)
        pool = [pool[i] for i in hits]
    pool = pool[-5:]
    if not pool:
        raise ToolError("такого місця не пам'ятаю")
    items = [{"l": p["l"], "t": p["t"], "r": p["r"], "b": p["b"], "note": f"{p['what']}: {p['name']}"[:40]} for p in pool]
    signal({"type": "highlight", "ms": 9000, "style": "ghost", "items": items})
    return "тіні минулих місць: " + "; ".join(f"«{p['name']}» у «{p['win']}»" for p in pool)


@tool("click_sequence", "Клікнути кілька елементів з ui_elements підряд за назвами одним викликом (напр. кнопки калькулятора).",
      {"names": {"type": "array", "items": {"type": "string"}}}, ["names"], level=SESSION, timeout=40,
      danger=_danger_sequence)
def click_sequence(names: list) -> str:
    before_action()
    items = _state["elements"] or fresh_items()
    done = []
    for name in names[:40]:
        hits = match_elements(items, str(name))
        if not hits:
            raise ToolError(f"немає елемента «{name}» (вже клікнув: {' → '.join(done) or 'нічого'})")
        it = items[hits[0]]
        _mouse(it["x"], it["y"])
        sleep(0.25)
        done.append(it["name"])
    return "клікнув: " + " → ".join(done)


@tool("click", "Клікнути мишкою в точку (x, y) на останньому screenshot. button: left/right/middle, double: подвійний клік.",
      {"x": {"type": "number"}, "y": {"type": "number"}, "button": {"type": "string", "enum": ["left", "right", "middle"]},
       "double": {"type": "boolean"}}, ["x", "y"], level=SESSION, timeout=10, danger=_danger_point)
def click(x: float, y: float, button: str = "left", double: bool = False) -> str:
    before_action()
    rx, ry = to_real(x, y)
    _mouse(rx, ry, button, double)
    sleep(0.4)
    return f"клікнув ({int(x)}, {int(y)})"


@tool("hover", "Навести мишку на точку (x, y) останнього скріну, без кліку (меню, підказки).",
      {"x": {"type": "number"}, "y": {"type": "number"}}, ["x", "y"], level=FREE, timeout=10)
def hover(x: float, y: float) -> str:
    before_action(lock=False)
    import ctypes

    px, py = to_real(x, y)
    signal({"type": "cursor", "x": px, "y": py})
    ctypes.windll.user32.SetCursorPos(px, py)  # type: ignore[attr-defined]
    sleep(0.5)
    return f"навів на ({int(x)}, {int(y)})"


@tool("drag", "Перетягнути мишкою з (x1, y1) у (x2, y2) на останньому screenshot.",
      {"x1": {"type": "number"}, "y1": {"type": "number"}, "x2": {"type": "number"}, "y2": {"type": "number"}},
      ["x1", "y1", "x2", "y2"], level=SESSION, timeout=10)
def drag(x1: float, y1: float, x2: float, y2: float) -> str:
    before_action()
    import ctypes

    u = ctypes.windll.user32  # type: ignore[attr-defined]
    a, b = to_real(x1, y1), to_real(x2, y2)
    signal({"type": "cursor", "x": a[0], "y": a[1]})
    u.SetCursorPos(*a)
    u.mouse_event(0x02, 0, 0, 0, 0)
    try:
        for i in range(1, 11):
            if STOP.is_set():
                break
            u.SetCursorPos(int(a[0] + (b[0] - a[0]) * i / 10), int(a[1] + (b[1] - a[1]) * i / 10))
            time.sleep(0.02)
    finally:
        u.mouse_event(0x04, 0, 0, 0, 0)  # never leave the button held down
    check_stop()
    return "перетягнув"


@tool("scroll", "Прокрутити коліщатком: amount > 0 вгору, < 0 вниз (1 = один крок). x, y: де (необов'язково).",
      {"amount": {"type": "integer"}, "x": {"type": "number"}, "y": {"type": "number"}}, ["amount"], level=FREE, timeout=10)
def scroll(amount: int, x: float = -1, y: float = -1) -> str:
    before_action(lock=False)
    import ctypes

    u = ctypes.windll.user32  # type: ignore[attr-defined]
    if x >= 0 and y >= 0:
        u.SetCursorPos(*to_real(x, y))
    u.mouse_event(0x0800, 0, 0, int(amount) * 120, 0)
    sleep(0.3)
    return f"прокрутив {amount}"


def pieces(text: str, size: int = 60) -> list[str]:
    """Text cut at spaces into pieces of about `size` characters (whole words), nothing lost."""
    out, cur = [], ""
    for word in re.findall(r"\S+\s*|\s+", text):
        if cur and len(cur) + len(word) > size:
            out.append(cur)
            cur = ""
        cur += word
    if cur:
        out.append(cur)
    return out


def focused_is_password() -> bool:
    if not IS_WIN:
        return False
    try:
        import uiautomation as auto  # type: ignore

        with auto.UIAutomationInitializerInThread():
            c = auto.GetFocusedControl()
            return bool(c and c.IsPassword)
    except Exception:
        return False


@tool("type_here", "Надрукувати текст туди, де зараз курсор (після кліку в поле). enter=true натискає Enter. keys=true: по словах (довгий текст, Стоп спрацює посередині).",
      {"text": {"type": "string"}, "enter": {"type": "boolean"}, "keys": {"type": "boolean"}}, ["text"],
      level=SESSION, timeout=30, danger=_danger_type)
def type_here(text: str, enter: bool = False, keys: bool = False) -> str:
    before_action()
    if focused_is_password():
        raise ToolError("це поле пароля: пароль вводить людина сама, Скайнет його не бачить і не друкує")
    from . import windows as w

    text = text.replace("\r\n", "\n")
    if keys:
        # Piece by piece through the clipboard: Stop works between pieces, and Ukrainian letters stay intact
        # (letter-by-letter key events doubled and mixed Cyrillic letters in Win11 Notepad).
        old = w._clip_get()
        try:
            for piece in pieces(text):
                check_stop()
                check_lock()
                if not w._clip_set(piece.replace("\n", "\r\n")):
                    raise ToolError("буфер обміну зайнятий")
                w._combo(w.VKEYS["ctrl"], ord("V"))
                # the app reads the clipboard a moment after Ctrl+V: setting the next piece too soon lost words
                time.sleep(0.22)
        finally:
            time.sleep(0.1)
            if old is not None:
                w._clip_set(old)
    else:
        old = w._clip_get()
        if not w._clip_set(text.replace("\n", "\r\n")):
            raise ToolError("буфер обміну зайнятий")
        try:
            check_lock()
            w._combo(w.VKEYS["ctrl"], ord("V"))
            time.sleep(0.25)
        finally:
            time.sleep(0.1)
            if old is not None:
                w._clip_set(old)
    if enter:
        check_stop()
        w._combo(w.VKEYS["enter"])
    return f"надрукував {len(text)} символів"


# ---- waiting: for a window, a word on the screen, or the screen to settle ------------------

def _thumb():
    from PIL import Image

    img, *_ = grab_image(4000)
    return img.convert("L").resize((96, 54), Image.BILINEAR)


def _diff(a, b) -> float:
    pa, pb = a.tobytes(), b.tobytes()
    return sum(abs(x - y) for x, y in zip(pa, pb)) / (len(pa) * 255)


def _screen_has(text: str) -> bool:
    import uiautomation as auto  # type: ignore

    want = text.lower()
    with auto.UIAutomationInitializerInThread():
        root = auto.GetForegroundControl()
        if root is None:
            return False
        if want in (root.Name or "").lower():
            return True
        return any(want in it["name"].lower() or want in it["value"].lower() for it in walk(auto, root, 1.5, 200))


@tool("wait", "Почекати замість поспіху: вікно (window) відкрилось, на екрані з'явився напис/кнопка (text), або екран перестав мінятись (stable=true: сторінка в Chrome догрузилась, програма запустилась). seconds: не довше за це.",
      {"window": {"type": "string"}, "text": {"type": "string"}, "stable": {"type": "boolean"},
       "seconds": {"type": "number", "minimum": 0.5, "maximum": 60}}, [], level=FREE, timeout=65)
def wait(window: str = "", text: str = "", stable: bool = False, seconds: float = 10) -> str:
    t0 = time.time()
    end = t0 + seconds
    if not (window or text or stable):
        sleep(min(seconds, 30))
        return f"почекав {min(seconds, 30):.0f} с"
    if not IS_WIN:
        raise ToolError("працює лише на Windows")
    from .windows import match_window, windows

    prev, calm = None, 0
    while True:
        check_stop()
        ok = True
        if window:
            ok = ok and match_window(window, windows()) is not None
        if ok and text:
            ok = _screen_has(text)
        if ok and stable:
            cur = _thumb()
            if prev is not None and _diff(prev, cur) < 0.004:
                calm += 1
            else:
                calm = 0
            prev = cur
            ok = calm >= 2
        if ok:
            what = ", ".join(x for x in (f"вікно «{window}»" if window else "", f"напис «{text}»" if text else "",
                                          "екран спокійний" if stable else "") if x)
            return f"готово за {time.time() - t0:.1f} с: {what}"
        if time.time() > end:
            raise ToolError(f"не дочекався за {seconds:.0f} с" + (f" вікна «{window}»" if window else "")
                            + (f" напису «{text}»" if text else "") + (" спокійного екрана" if stable else ""))
        sleep(0.5)


def settle(max_wait: float = 2.5) -> None:
    """After an action: wait until the screen stops changing (an animation, a page loading), but not long."""
    if not IS_WIN:
        return
    end = time.time() + max_wait
    prev = None
    sleep(0.2)
    while time.time() < end:
        check_stop()
        try:
            cur = _thumb()
        except Exception:
            return
        if prev is not None and _diff(prev, cur) < 0.004:
            return
        prev = cur
        sleep(0.15)
