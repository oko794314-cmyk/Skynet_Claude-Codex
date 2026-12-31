from __future__ import annotations

import base64
import io
import json

import pytest
from conftest import ScriptedLLM
from fastapi.testclient import TestClient
from PIL import Image

from skynet_core.llm import Reply
from skynet_core.zone import Region, ZoneService, is_local_model, normalize_region

SCREEN = Region(-1920, 0, 4480, 1440)  # two monitors: one to the left of the primary


class FakeGrabber:
    """A virtual screen: left monitor red, right monitor blue, with a green 'neighbour window' next to the target."""

    def __init__(self):
        self.grabbed: list[Region] = []
        self.order: list[str] = []

    def bounds(self):
        return SCREEN

    def grab(self, region):
        self.order.append("grab")
        self.grabbed.append(region)
        full = Image.new("RGB", (SCREEN.width, SCREEN.height), "blue")
        full.paste(Image.new("RGB", (1920, 1440), "red"), (0, 0))
        full.paste(Image.new("RGB", (300, 300), "green"), (2500, 100))  # neighbour window
        x, y = region.left - SCREEN.left, region.top - SCREEN.top
        return full.crop((x, y, x + region.width, y + region.height))


def sent_image(llm: ScriptedLLM, call: int = 0) -> Image.Image:
    url = llm.calls[call]["messages"][0]["content"][1]["image_url"]["url"]
    return Image.open(io.BytesIO(base64.b64decode(url.split(",", 1)[1])))


def test_region_normalizing_two_monitors_any_drag_direction():
    assert normalize_region(500, 400, 100, 100, SCREEN) == Region(100, 100, 400, 300)  # dragged up-left
    assert normalize_region(-2500, 10, -1800, 110, SCREEN) == Region(-1920, 10, 120, 100)  # clipped at the left edge
    assert isinstance(normalize_region(10, 10, 14, 14, SCREEN), str)  # too small
    assert isinstance(normalize_region(5000, 0, 5200, 100, SCREEN), str)  # off screen
    assert isinstance(normalize_region(0, 0, 4400, 1400, Region(0, 0, 9000, 9000)), str)  # too big


def test_local_models():
    assert is_local_model("ollama_chat/qwen2.5vl:3b") and is_local_model("lm_studio/x")
    assert not is_local_model("gemini/gemini-3.5-flash") and not is_local_model("openrouter/x")


async def test_only_the_selected_area_reaches_the_model_and_nothing_is_saved(tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)
    from pathlib import Path

    def no_write(*a, **k):
        raise AssertionError("the fragment must not be written to a file")

    monkeypatch.setattr(Path, "write_bytes", no_write)
    monkeypatch.setattr(Path, "write_text", no_write)
    g = FakeGrabber()
    llm = ScriptedLLM([Reply(content="Написано: «Привіт»")])
    z = ZoneService(g, llm, "gemini/gemini-3.5-flash")
    hid: list[str] = []
    out = await z.ask(Region(600, 120, 100, 60), "Що тут написано?", before_grab=lambda: (hid.append("hide"), g.order.append("hide")))
    assert out == "Написано: «Привіт»" and g.order == ["hide", "grab"]  # overlay hidden before the frame is taken
    img = sent_image(llm)
    assert img.size == (100, 60)
    assert img.getpixel((50, 30))[1] > 100 and img.getpixel((50, 30))[0] < 100  # green: only the neighbour area was selected
    other = ZoneService(g, ScriptedLLM([Reply(content="ok")]), "x/y")
    await other.ask(Region(1000, 500, 200, 200), "що це?")
    px = sent_image(other.vision).getpixel((100, 100))
    assert px[2] > 150 and px[0] < 100  # blue: the green window next door and the red monitor are not in this frame
    assert list(tmp_path.iterdir()) == []  # no files anywhere near


async def test_clipboard_and_memory_are_not_used(monkeypatch):
    import skynet_core.zone as zone_mod

    assert not any(n in dir(zone_mod) for n in ("pyperclip", "clipboard", "Store"))
    g = FakeGrabber()
    z = ZoneService(g, ScriptedLLM([Reply(content="ok")]), "x/y")
    await z.ask(Region(0, 0, 50, 50), "")
    assert z.vision.calls[0]["messages"][0]["content"][0]["text"].startswith("Що тут зображено?")


async def test_local_only_never_sends_to_a_cloud_model():
    g = FakeGrabber()
    llm = ScriptedLLM([])
    z = ZoneService(g, llm, "gemini/gemini-3.5-flash", local_only=True)
    out = await z.ask(Region(0, 0, 100, 100), "що це?")
    assert out.startswith("Не надіслано") and not g.grabbed and not llm.calls
    assert z.destination().startswith("ЗАБЛОКОВАНО")
    local = ZoneService(g, ScriptedLLM([Reply(content="кіт")]), "ollama_chat/qwen2.5vl:3b", local_only=True)
    assert await local.ask(Region(0, 0, 100, 100), "що це?") == "кіт" and "нікуди не надсилається" in local.destination()
    assert "надіслано провайдеру" in ZoneService(g, llm, "gemini/x").destination()


async def test_breed_question_asks_for_guesses_not_certainty():
    llm = ScriptedLLM([Reply(content="Імовірно лабрадор або ретривер (припущення).")])
    await ZoneService(FakeGrabber(), llm, "x/y").ask(Region(0, 0, 100, 100), "Яка це порода?")
    prompt = llm.calls[0]["messages"][0]["content"][0]["text"]
    assert "імовірних варіантів" in prompt and "припущення" in prompt


async def test_product_search_sends_only_text_to_the_agent():
    desc = {"category": "кросівки", "brand": "Nike", "model": "Air Max 90", "text_on_item": "AIR MAX", "features": ["білі"]}
    llm = ScriptedLLM([Reply(content="```json\n" + json.dumps(desc, ensure_ascii=False) + "\n```")])
    tasks: list[str] = []

    async def agent_task(text: str) -> str:
        tasks.append(text)
        return "ПІДТВЕРДЖЕНИЙ ЗБІГ: ... СХОЖІ: ..."

    z = ZoneService(FakeGrabber(), llm, "x/y", agent_task=agent_task)
    out = await z.ask(Region(0, 0, 100, 100), "Знайди таке саме на Amazon")
    assert out.startswith("ПІДТВЕРДЖЕНИЙ")
    assert "Nike" in tasks[0] and "Нічого не купуй" in tasks[0] and "ПІДТВЕРДЖЕНИЙ ЗБІГ" in tasks[0] and "data:image" not in tasks[0]
    assert len(llm.calls) == 1  # one look at the frame; the agent got text only


def test_http_zone_needs_cloud_confirmation(cfg):
    from skynet_core.server import create_app

    llm = ScriptedLLM([Reply(content="текст")])
    app = create_app(cfg, llm)
    with TestClient(app) as c:
        assert c.get("/zone/destination").json() == {"available": False}
        app.state.agent.zone = ZoneService(FakeGrabber(), llm, "gemini/x")
        d = c.get("/zone/destination").json()
        assert d["available"] and not d["local"] and "надіслано провайдеру" in d["destination"]
        body = {"left": 0, "top": 0, "width": 100, "height": 80, "question": "що тут?"}
        first = c.post("/zone", json=body).json()
        assert first["ok"] is False and "allow_cloud" in first["answer"] and not llm.calls
        assert c.post("/zone", json={**body, "allow_cloud": True}).json() == {"ok": True, "answer": "текст"}
        assert c.post("/zone", json={**body, "width": 2, "allow_cloud": True}).json()["ok"] is False


async def test_live_zone_looks_only_when_the_picture_changes():
    import asyncio

    from skynet_core.zone import LiveWatch

    class Frames:
        def __init__(self):
            self.n = 0

        def bounds(self):
            return SCREEN

        def grab(self, region):
            self.n += 1
            colour = "white" if self.n < 4 else "black"  # same picture three times, then it changes
            return Image.new("RGB", (region.width, region.height), colour)

    llm = ScriptedLLM([Reply(content="біле"), Reply(content="тепер чорне")])
    z = ZoneService(Frames(), llm, "ollama_chat/qwen3-vl:2b")
    events: list[dict] = []
    z.subscribe(events.append)
    await z.start_live(Region(0, 0, 100, 80), "що тут?", interval=0.4)
    for _ in range(60):
        await asyncio.sleep(0.05)
        if sum(e.get("state") == "answer" for e in events) >= 2:
            break
    assert z.live_state()["running"]
    assert await z.stop_live()
    answers = [e["text"] for e in events if e.get("state") == "answer"]
    assert answers == ["біле", "тепер чорне"]
    assert len(llm.calls) == 2  # unchanged frames were not sent
    assert "біле" in llm.calls[1]["messages"][0]["content"][0]["text"]  # the model knows its previous answer
    assert events[-1]["state"] == "stopped" and not z.live_state()["running"]
    assert isinstance(LiveWatch, type)


def test_http_live_zone_refuses_cloud_without_confirmation(cfg):
    from skynet_core.server import create_app

    llm = ScriptedLLM([])
    app = create_app(cfg, llm)
    with TestClient(app) as c:
        app.state.agent.zone = ZoneService(FakeGrabber(), llm, "gemini/x")
        body = {"left": 0, "top": 0, "width": 100, "height": 80, "question": "що тут?"}
        r = c.post("/zone/live", json=body).json()
        assert r["ok"] is False and "allow_cloud" in r["answer"]
        assert c.get("/zone/live").json() == {"running": False}
        assert c.post("/zone/live/stop").json() == {"ok": True, "stopped": False}


# ---- the model of the chat ----

class Eyes:
    """What the core hands the zone: the model that is chosen in the chat at this moment."""

    name = ""

    def __init__(self, chosen: list[str], said: str = "") -> None:
        self.chosen, self.said, self.seen = chosen, said, []

    async def refresh(self) -> str:
        self.name = self.chosen[-1]
        return self.name

    async def chat(self, messages, tools=None):
        self.seen.append((await self.refresh(), messages))
        return Reply(content=self.said)


AREA = {"left": 580, "top": 100, "width": 300, "height": 200}


def zone_app(cfg, eyes, local_only=False):
    from skynet_core.server import create_app

    old = ScriptedLLM([])  # the model from the old settings: must never be asked again
    app = create_app(cfg, old)
    zone = ZoneService(FakeGrabber(), old, "ollama_chat/qwen2.5vl:3b", local_only)
    zone.look_with(eyes)
    return app, zone, old


def test_text_from_the_screen_is_read_by_the_model_of_the_chat(cfg, monkeypatch):
    copied = []
    monkeypatch.setattr("skynet_core.isle.shot.copy_text", copied.append)
    eyes = Eyes(["gemini/first"], "```\nРахунок № 184\nДо сплати: 1 240 грн\n```")
    app, zone, old = zone_app(cfg, eyes)
    with TestClient(app) as c:
        app.state.agent.zone = zone
        assert c.get("/zone/destination").json()["model"] == "gemini/first"
        eyes.chosen.append("openrouter/second")  # another model picked in the chat
        assert c.get("/zone/destination").json()["model"] == "openrouter/second"
        assert c.post("/zone/text", json=AREA).json()["ok"] is False and not eyes.seen  # the window has to say yes to the cloud
        got = c.post("/zone/text", json={**AREA, "allow_cloud": True}).json()
        assert got["ok"] and got["text"] == "Рахунок № 184\nДо сплати: 1 240 грн" and copied == [got["text"]]
    assert [name for name, _ in eyes.seen] == ["openrouter/second"] and not old.calls


def test_a_photo_for_the_chat_has_only_the_area(cfg):
    from pathlib import Path

    app, zone, _ = zone_app(cfg, Eyes(["gemini/x"]))
    with TestClient(app) as c:
        app.state.agent.zone = zone
        assert c.post("/zone/photo", json=AREA).json()["ok"] is False  # nothing is written before the yes
        assert not list((cfg.workspace / "uploads").glob("*"))
        got = c.post("/zone/photo", json={**AREA, "allow_cloud": True}).json()
    path = Path(got["path"])
    assert got["ok"] and path.parent == cfg.workspace / "uploads" and got["size"] == path.stat().st_size
    with Image.open(path) as img:
        assert img.size == (300, 200)
        assert {img.convert("RGB").getpixel(p) for p in ((5, 5), (295, 195))} <= {(0, 128, 0), (0, 127, 0), (0, 128, 1)}


def test_local_only_keeps_the_screen_at_home(cfg):
    eyes = Eyes(["gemini/x"], "текст")
    app, zone, _ = zone_app(cfg, eyes, local_only=True)
    with TestClient(app) as c:
        app.state.agent.zone = zone
        for path in ("/zone/photo", "/zone/text", "/zone/translate"):
            assert c.post(path, json={**AREA, "allow_cloud": True}).json()["ok"] is False
    assert not eyes.seen


async def test_chat_eyes_follow_the_choice_and_explain_a_blind_model(monkeypatch):
    from skynet import llm as chat_llm
    from skynet_core import eyes as mod

    asked, chosen = [], [""]

    async def ask(cfg, system, text, images=None, **k):
        asked.append((cfg["model"], text, images))
        if cfg["model"].endswith("blind"):
            raise chat_llm.ModelError("this model does not support image input")
        return "бачу"

    async def listed():
        return [{"id": "gemini/default"}]

    async def extra(name):
        return {}

    monkeypatch.setattr(mod.notes, "ask", ask)
    monkeypatch.setattr(mod.notes, "settings", lambda name: {"model": name})
    e = mod.ChatEyes(lambda: chosen[0], listed, extra)
    look = [{"role": "user", "content": [{"type": "text", "text": "що тут?"}, {"type": "image_url", "image_url": {"url": "data:image/png;base64," + base64.b64encode(b"pic").decode()}}]}]
    assert (await e.chat(look)).content == "бачу" and asked[-1] == ("gemini/default", "що тут?", [b"pic"])
    chosen[0] = "openrouter/blind"
    with pytest.raises(mod.EyesError, match="не бачить картинок"):
        await e.chat(look)
