"""Photos, marked pictures, links and tables of the chat."""
from __future__ import annotations

import io
import os
import tempfile

import pytest

os.environ.setdefault("SKYNET_HOME", tempfile.mkdtemp())

from PIL import Image  # noqa: E402

from skynet import agent as agent_mod  # noqa: E402
from skynet import llm, pictures, runguard  # noqa: E402
from skynet.tools import base, screen, show, video  # noqa: E402
from skynet_core.desktop_api import MessageIn, Run  # noqa: E402
from tests.test_full_engine import FakeModel, engine, events  # noqa: E402,F401


def png(w=1200, h=800, color=(20, 120, 200), kind="PNG") -> bytes:
    b = io.BytesIO()
    Image.new("RGB", (w, h), color).save(b, kind)
    return b.getvalue()


@pytest.fixture(autouse=True)
def folder(tmp_path, monkeypatch):
    d = tmp_path / "uploads"
    d.mkdir()
    monkeypatch.setattr(pictures, "FOLDER", d)
    base.STOP.clear()
    return d


def test_only_pictures_of_the_chat_are_read(folder, tmp_path):
    (folder / "a.png").write_bytes(png(4000, 1000))
    (folder / "broken.jpg").write_bytes(b"not a picture")
    (tmp_path / "secret.png").write_bytes(png())
    assert pictures.find(str(tmp_path / "secret.png")) is None and pictures.find("../secret.png") is None
    got = pictures.for_model([str(folder / "a.png"), "broken.jpg", "../secret.png"])
    assert len(got) == 1 and Image.open(io.BytesIO(got[0])).size == (1568, 392)


async def test_model_sees_the_photo_and_marks_come_back(engine, folder):  # noqa: F811
    (folder / "shot.png").write_bytes(png())
    model = FakeModel([("show_picture", {"source": "photo", "title": "Де Wi-Fi", "marks": [{"box": [800, 100, 900, 160], "note": "Натисни тут"}]}),
                       "Натисни 1."])
    engine.agent.model_factory = lambda cfg: model
    run = Run(id="r", model="m", title="t")
    msg = MessageIn(role="user", content="куди тут натиснути?\nФото: shot.png", images=["shot.png"])
    engine.follow_chat([msg])
    await engine.execute(run, msg.content, {"chat_model": "x", "task_model": "x"}, msg.images)
    first = [m for m in model.calls[0]["history"] if m["role"] == "user"][-1]
    assert len(first["images"]) == 1 and "Ти їх бачиш" in first["text"]
    card = next(d for k, d in events(run) if k == "card")
    mark = card["marks"][0]
    assert card["kind"] == "picture" and mark["note"] == "Натисни тут" and pictures.find(card["file"])
    # the picture is cut around the mark, and the mark still stands on the same place of it
    x = card["w"] * mark["x"] + (1200 - card["w"])
    assert card["w"] < 1200 and abs(x - 960) < 3
    check = model.calls[1]["history"][-1]["results"][0]["image"]
    assert Image.open(io.BytesIO(check)).size[0] == 1024  # the whole photo, not the cut one
    assert run.status == "completed"
    # the provider formats carry it
    sent = llm.to_openai("s", [first])[1]["content"]
    assert sent[0]["type"] == "text" and sent[1]["image_url"]["url"].startswith("data:image/jpeg;base64,")
    engine.agent.save_checkpoint("t", open_=True)  # bytes never reach the JSON file


def test_gemini_gets_the_photo():
    pytest.importorskip("google.genai")
    c = llm.to_gemini([{"role": "user", "text": "що це", "images": [png(kind="JPEG")]}])[0]
    assert c.parts[1].inline_data.mime_type == "image/jpeg"


async def test_blind_model_says_so(engine, folder):  # noqa: F811
    (folder / "a.png").write_bytes(png())

    class Blind(FakeModel):
        async def stream(self, *a):
            if any(m.get("images") for m in a[3]):
                raise llm.ModelError("404 No endpoints found that support image input")
            async for e in super().stream(*a):
                yield e

    model = Blind(["Ця модель не бачить фото."])
    engine.agent.model_factory = lambda cfg: model
    run = Run(id="r", model="m", title="t")
    await engine.execute(run, "що це", {"chat_model": "x"}, ["a.png"])
    assert run.status == "completed" and "НЕ бачив" in model.calls[0]["history"][-1]["text"]


def test_reopened_chat_sees_its_photos_again(engine, folder):  # noqa: F811
    for n in range(6):
        (folder / f"{n}.png").write_bytes(png())
    talk = []
    for n in range(6):
        talk += [MessageIn(role="user", content=f"ось {n}", images=[f"{n}.png"]), MessageIn(role="assistant", content="бачу")]
    engine.follow_chat(talk + [MessageIn(role="user", content="а там?")])
    seen = [h["text"] for h in engine.agent.history if h.get("images")]
    assert seen == ["ось 2", "ось 3", "ось 4", "ось 5"] and all("from" not in h for h in engine.agent.history)


def test_old_photos_leave_the_history():
    a = agent_mod.Agent(lambda cfg: None)
    a.history = [{"role": "user", "text": str(i), "images": [b"x"]} for i in range(6)]
    a._limit_photos()
    assert [bool(m.get("images")) for m in a.history] == [False, False, True, True, True, True]


async def tool(name, extra=None, **args):
    ctx = base.Context(cfg={}, extra=extra or {})
    return await base.run(base.REGISTRY[name], args, ctx), ctx.extra.get("cards", [])


async def test_picture_refuses_what_it_cannot_show(tmp_path):
    with pytest.raises(base.ToolError, match="не надсилала"):
        await tool("show_picture", source="photo")
    with pytest.raises(base.ToolError, match="0 до 1000"):
        await tool("show_picture", {"photos": [png()]}, source="photo", marks=[{"box": [10, 10, 1500, 20]}])
    own = tmp_path / "мій.png"
    own.write_bytes(png())
    out, cards = await tool("show_picture", source=str(own))
    assert isinstance(out, str) and cards[0]["from"] == "file"  # shown to the person, no copy for the model
    with pytest.raises(base.ToolError, match="не бачу"):
        await tool("show_picture", source=str(own), marks=[{"box": [1, 1, 50, 50]}])


async def test_screen_marks_use_the_real_places(monkeypatch):
    monkeypatch.setattr(screen, "IS_WIN", True)
    monkeypatch.setattr(screen, "leave_own_window", lambda: None)
    from skynet.tools import windows

    monkeypatch.setattr(windows, "guard_foreground", lambda: None)
    monkeypatch.setattr(screen, "_target", lambda sp, w: ({"l": 1700, "t": 900, "r": 1800, "b": 940, "note": ""}, "кнопка"))
    monkeypatch.setattr(screen, "look", lambda max_w, window_only=False: (Image.new("RGB", (1920, 1080)), 1.0, 0, 0, False, []))
    out, cards = await tool("show_picture", source="screen", marks=[{"what": "Зберегти", "note": "Збережи"}])
    c, m = cards[0], cards[0]["marks"][0]
    assert isinstance(out, str) and (c["w"], c["h"]) == (960, 540)
    assert abs(m["x"] * 960 + 960 - 1700) < 1 and abs(m["y"] * 540 + 540 - 900) < 1


PAGE = '<html><head><title>x</title><meta content="Навушники &amp; кейс" property="og:title"><meta name="description" content="Опис"><meta property="og:image" content="/p.jpg"></head>'


@pytest.fixture
def web(monkeypatch):
    async def get(url, limit=0, whole=False):
        if url.endswith("p.jpg"):
            return 200, url, "image/jpeg", png(kind="JPEG")
        if "gone" in url:
            return 404, url, "text/html", b""
        if "shy" in url:
            return 403, url, "text/html", b"<title>Attention Required</title>"
        return 200, url, "text/html", PAGE.encode()
    monkeypatch.setattr(show, "get", get)


async def test_links_are_checked_before_they_are_shown(web):
    out, cards = await tool("show_links", title="Навушники", items=[{"url": "https://shop.ua/1", "note": "тихі"}, {"url": "https://gone.ua/2"}, {"url": "https://shy.ua/3"}])
    a, b = cards[0]["items"]
    assert a["title"] == "Навушники & кейс" and a["note"] == "тихі" and pictures.find(a["file"])
    assert b["title"] == "shy.ua" and "file" not in b and "gone.ua" in out
    with pytest.raises(base.ToolError, match="жодне"):
        await tool("show_links", items=[{"url": "https://gone.ua/2"}])


async def test_links_never_lead_home(monkeypatch):
    for url in ("http://127.0.0.1:8770/chats", "http://192.168.0.1/", "file:///etc/passwd"):
        with pytest.raises(base.ToolError):
            await tool("show_links", items=[{"url": url}])
        with pytest.raises((base.ToolError)):
            await show.web_picture(url)
    assert video._public


def test_the_model_is_offered_them():
    names = {t["name"] for t in agent_mod.tool_schemas(agent_mod.pick_groups("дай посилання на навушники", []))}
    assert {"show_picture", "show_links"} <= names
    assert "show_picture" not in {t["name"] for t in agent_mod.tool_schemas(set())}
    assert runguard.needs_screen("куди тиснути, щоб змінити фон?", [])


async def test_made_file_becomes_a_card(tmp_path, monkeypatch):
    pytest.importorskip("openpyxl")
    from skynet import config

    monkeypatch.setattr(config, "documents_dir", lambda cfg: tmp_path)
    _, cards = await tool("make_spreadsheet", {"open_files": False}, title="Ціни", headers=["Що", "Скільки"], rows=[["Кава", "80"]])
    assert cards[0]["kind"] == "file" and cards[0]["name"] == "Ціни.xlsx" and cards[0]["size"] > 0


# ---- «покажи, куди натиснути» is always shown ----

@pytest.mark.parametrize("said", [
    "куди тут натиснути?", "покажи на фото куди нажимати", "а що мені тут тиснути", "де ця кнопка", "де тут налаштування",
    "покажи де тут звук", "яку кнопку натиснути щоб зберегти", "обведи на скріні кнопку", "куди клацнути, щоб вийти", "покажи мені кнопку входу"])
def test_asks_to_see_the_place(said):
    assert runguard.wants_showing(said), said


@pytest.mark.parametrize("said", [
    "натисни кнопку зберегти", "покажи фото котів", "де поїсти біля мене", "куди поїхати влітку", "покажи погоду", "що робити ввечері",
    "покажи, як виглядає ейфелева вежа", "що ти думаєш про тиск у шинах", "яка погода завтра"])
def test_other_requests_are_left_alone(said):
    assert not runguard.wants_showing(said), said


def test_howto_about_programs_only():
    for said in ("як увімкнути темну тему в дискорді", "де змінити мову в стім", "як тут додати сторінку"):
        assert runguard.wants_howto(said), said
    for said in ("як зварити борщ", "як справи", "куди поїхати влітку", "як змінити колесо"):
        assert not runguard.wants_howto(said), said


async def ask(engine, script, text, images=()):  # noqa: F811
    model = FakeModel(script)
    engine.agent.model_factory = lambda cfg: model
    run = Run(id="r", model="m", title="t")
    await engine.execute(run, text, {"chat_model": "x", "task_model": "x"}, list(images))
    return model, events(run)


async def test_words_instead_of_a_picture_are_sent_back(engine, folder):  # noqa: F811
    (folder / "a.png").write_bytes(png())
    model, ev = await ask(engine, ["Кнопка справа вгорі.", ("show_picture", {"source": "photo", "marks": [{"box": [800, 100, 900, 160], "note": "Сюди"}]}),
                                   "Натисни 1."], "де тут кнопка входу?", ["a.png"])
    first = model.calls[0]["history"][-1]["text"]
    assert "ПОКАЗАТИ" in first and "Це розмова" not in first
    assert "лише словами" in model.calls[1]["history"][-1]["text"]
    assert [d for k, d in ev if k == "card"]
    assert "справа вгорі" not in "".join(d.get("text", "") for k, d in ev if k == "message.delta")


async def test_asked_to_show_only_once(engine, folder):  # noqa: F811
    (folder / "a.png").write_bytes(png())
    model, ev = await ask(engine, ["Її тут нема.", "На цьому фото входу не видно."], "де тут кнопка входу?", ["a.png"])
    assert len(model.calls) == 2 and [d for k, d in ev if k == "message.completed"][-1]["text"].startswith("На цьому фото")


async def test_no_screen_no_photo_answers_in_words(engine, monkeypatch):  # noqa: F811
    monkeypatch.setattr(screen, "IS_WIN", False)
    model, _ = await ask(engine, ["У меню Файл."], "де кнопка зберегти?")
    assert len(model.calls) == 1 and "ПОКАЗАТИ" not in model.calls[0]["history"][-1]["text"]
