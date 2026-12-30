"""«Авто»: the person's own free keys as one model. The services are made up, the code between them is real."""
import asyncio
import json
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import pytest

pytest.importorskip("google.genai")
from fastapi.testclient import TestClient

from skynet import auto, llm
from skynet_core import desktop_api, full_engine
from skynet_core.server import create_app

GEM, QWEN, OSS, OPEN = "gemini-3.5-flash-lite", "wgroq/qwen/qwen3.8-27b", "wgroq/openai/gpt-oss-120b", "wopenrouter/openrouter/free"


class Desk(BaseHTTPRequestHandler):
    """An OpenAI-style service: `refuse` maps a model to the status it answers with."""
    refuse: dict[str, int] = {}
    asked: list[dict] = []

    def do_POST(self) -> None:
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        self.asked.append(body)
        code = self.refuse.get(body["model"], 200)
        self.send_response(code)
        self.end_headers()
        if code == 200:
            self.wfile.write(b'data: {"choices":[{"delta":{"content":"' + body["model"].encode() + b'"}}]}\n\ndata: [DONE]\n\n')

    def log_message(self, *a) -> None:
        pass


@pytest.fixture
def desk(monkeypatch):
    s = ThreadingHTTPServer(("127.0.0.1", 0), Desk)
    threading.Thread(target=s.serve_forever, daemon=True).start()
    monkeypatch.setenv("NO_PROXY", "127.0.0.1")
    monkeypatch.setitem(llm.PROVIDERS, "wgroq", ("wgroq_key", "wgroq_base"))
    monkeypatch.setitem(llm.PROVIDERS, "wopenrouter", ("wopenrouter_key", "wopenrouter_base"))
    Desk.refuse, Desk.asked = {}, []
    auto._rest.clear()
    at = f"http://127.0.0.1:{s.server_port}/v1"
    yield {"wgroq_key": "g", "wgroq_base": at, "wopenrouter_key": "o", "wopenrouter_base": at}
    auto._rest.clear()
    s.shutdown()


def ask(cfg, history=None, model=auto.LIGHT, system="s"):
    async def go():
        out = [ev async for ev in llm.Router(cfg).stream(model, None, system, history or [{"role": "user", "text": "привіт"}], [])]
        return out[-1]["turn"], [e["reason"] for e in out if e["type"] == "retry"]
    return asyncio.run(go())


def test_a_limit_moves_to_the_next_service_and_is_remembered(desk) -> None:
    Desk.refuse = {"qwen/qwen3.8-27b": 429, "openai/gpt-oss-120b": 429}
    t0 = time.monotonic()
    turn, notes = ask(desk)
    assert turn.model == OPEN and turn.text == "openrouter/free" and turn.raw is None
    assert len(notes) == 2 and time.monotonic() - t0 < 2  # no patience with a full service
    assert ask(desk)[1] == [] and len(Desk.asked) == 4  # the resting ones are not asked again
    Desk.refuse = {}
    for who in auto._rest:
        auto._rest[who] = (0, 1)
    assert ask(desk)[0].model == QWEN


def test_the_rest_grows_when_the_limit_comes_back(desk) -> None:
    Desk.refuse = {"qwen/qwen3.8-27b": 429}
    who = (QWEN, "g")
    for wanted in (60, 600, 3600, 3600):
        ask(desk)
        assert wanted - 5 < auto._rest[who][0] - time.monotonic() <= wanted
        auto._rest[who] = (0, auto._rest[who][1])


def test_pictures_and_long_talks_find_a_model_that_fits(desk) -> None:
    look = [{"role": "user", "text": "що тут?", "images": [b"x"]}]
    Desk.refuse = {"qwen/qwen3.8-27b": 503}
    assert ask(desk, look)[0].model == OPEN  # gpt-oss has no eyes
    Desk.refuse["openrouter/free"] = 429
    turn, _ = ask(desk, look)
    said = json.dumps(Desk.asked[-1], ensure_ascii=False)
    assert turn.model == OSS and "не бачиш" in said and "image_url" not in said and look[0]["images"]
    auto._rest.clear()
    Desk.refuse = {}
    assert ask(desk, system="д" * 40_000)[0].model == OPEN  # more than Groq takes in a minute


def test_everything_used_up_is_said_plainly(desk, monkeypatch) -> None:
    Desk.refuse = {"qwen/qwen3.8-27b": 429, "openai/gpt-oss-120b": 429, "openrouter/free": 401}
    monkeypatch.setattr(auto, "WAIT", 0)
    with pytest.raises(llm.ModelError, match="вичерпані"):
        ask(desk)
    monkeypatch.setattr(auto, "WAIT", 65)
    auto._rest[(QWEN, "g")] = (time.monotonic() + 0.4, 1)  # a limit a minute: waited for, the task goes on
    Desk.refuse = {}
    turn, notes = ask(desk)
    assert turn.model == QWEN and "чекаю" in notes[0]
    with pytest.raises(llm.ModelError, match="ключ"):
        ask({})


def test_gemini_first_for_a_talk_and_stronger_for_work(desk, monkeypatch) -> None:
    used = []

    async def stream(self, model, *a):
        used.append((model, self.tries))
        yield {"type": "done", "turn": llm.Turn(text="ок")}
    monkeypatch.setattr(llm.Gemini, "stream", stream)
    ask({**desk, "gemini_key": "k"})
    ask({**desk, "gemini_key": "k"}, model=auto.WORK)
    assert used == [(GEM, 0), ("gemini-3.8-flash", 0)]


def test_the_window_offers_it_and_runs_it(cfg, monkeypatch, tmp_path, desk) -> None:
    monkeypatch.setenv("SKYNET_HOME", str(tmp_path))
    monkeypatch.delenv("SKYNET_ENGINE", raising=False)
    for p in desktop_api.PROVIDERS:
        if p.key_env:
            monkeypatch.delenv(p.key_env, raising=False)
    monkeypatch.delenv("SKYNET_UI_LOCAL_PROVIDERS", raising=False)
    monkeypatch.setitem(full_engine.OPENAI_BASES, "groq", desk["wgroq_base"])

    async def names(p, key, base=""):
        return [p.default_model]
    monkeypatch.setattr(desktop_api, "fetch_models", names)
    with TestClient(create_app(cfg, token="")) as client:
        assert client.get("/models").json() == []
        monkeypatch.setenv("GROQ_API_KEY", "g")
        assert [m["id"] for m in client.get("/models").json()] == ["auto/free", "groq/openai/gpt-oss-120b"]
        assert {p["id"] for p in client.get("/providers").json() if p.get("auto")} == set(desktop_api.AUTO)
        run = client.post("/runs", json={"model": "auto/free", "messages": [{"role": "user", "content": "привіт"}]}).json()
        said = client.get(f"/runs/{run['id']}/events").text
        assert '"completed"' in said and "qwen/qwen3.8-27b" in said, said
        monkeypatch.setenv("DEEPSEEK_API_KEY", "d")  # a paid model of the person's own stays the first
        assert client.get("/models").json()[-1]["id"] == "auto/free"
