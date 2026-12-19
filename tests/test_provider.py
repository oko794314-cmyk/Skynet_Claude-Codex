"""The laptop's Skynet provider: API keys (make, check, revoke, limits) and the gateway in front of llama-server."""
from __future__ import annotations

import importlib
import json
import sys
import threading
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import pytest

PROVIDER = Path(__file__).resolve().parent.parent / "provider"


@pytest.fixture()
def prov(tmp_path, monkeypatch):
    monkeypatch.setenv("SKYNET_AI_DIR", str(tmp_path))
    monkeypatch.setenv("SKYNET_PROVIDER_HOME", str(tmp_path / "provider"))
    monkeypatch.syspath_prepend(str(PROVIDER))
    for m in ("keystore", "keys", "skynet_provider"):
        sys.modules.pop(m, None)
    ks = importlib.import_module("keystore")
    keys = importlib.import_module("keys")
    yield ks, keys, tmp_path
    for m in ("keystore", "keys", "skynet_provider"):
        sys.modules.pop(m, None)


def test_key_is_shown_once_and_only_its_hash_is_stored(prov):
    ks, _, tmp = prov
    key = ks.new_key("pc-home")
    assert key.startswith("sk-skynet-") and len(key) > 40
    stored = (tmp / "provider" / "keys.json").read_text("utf-8")
    assert key not in stored and ks.digest(key) in stored
    entry, why = ks.Keys().check(key)
    assert entry["name"] == "pc-home" and why == ""


def test_wrong_and_revoked_keys_fail_at_once(prov):
    ks, _, _ = prov
    live = ks.Keys()
    key = ks.new_key("pc-home")
    assert live.check("sk-skynet-nope")[0] is None
    assert live.check(key)[1] == ""
    assert ks.revoke("pc-home")
    entry, why = live.check(key)
    assert entry is None and "відкликано" in why
    with pytest.raises(ValueError):
        ks.new_key("bad name with spaces")
    ks.new_key("pc-home")  # a revoked name can be used again


def test_old_tunnel_token_works_until_revoked(prov):
    ks, _, tmp = prov
    (tmp / "gateway-token.txt").write_text("old-token\n", "utf-8")
    live = ks.Keys()
    assert live.check("old-token")[0]["name"] == ks.LEGACY_NAME
    ks.revoke(ks.LEGACY_NAME)
    assert live.check("old-token")[0] is None


def test_limits_per_minute_and_per_day(prov):
    ks, _, _ = prov
    key = ks.new_key("phone", rpm=2, daily_tokens=100)
    assert ks.DEFAULT_LIMITS["daily_tokens"] == 0  # tokens are not capped unless asked
    live = ks.Keys()
    assert live.check(key)[1] == "" and live.check(key)[1] == ""
    assert "за хвилину" in live.check(key)[1]
    live.hits.clear()
    live.count("phone", requests=1, tokens=150)
    assert "токенів" in live.check(key)[1]
    ks.set_limits("phone", daily_tokens=0)  # 0 = no limit
    assert live.check(key)[1] == ""


def test_cli_new_save_list_revoke(prov, capsys):
    ks, keys, tmp = prov
    out = tmp / "pc" / "qwen-token.txt"
    assert keys.main(["new", "pc-home", "--save", str(out)]) == 0
    key = out.read_text("utf-8")
    assert key.startswith("sk-skynet-") and "\n" not in key
    keys.main(["list"])
    listing = capsys.readouterr().out
    assert "pc-home" in listing and key not in listing
    assert keys.main(["revoke", "pc-home"]) == 0
    assert ks.Keys().check(key)[0] is None


# ---------------------------------------------------------------- gateway end to end
class FakeLlama(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def do_GET(self):
        body = b'{"status":"ok"}' if self.path == "/health" else b'{"data":[{"id":"qwen4-35b"}]}'
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_POST(self):
        data = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        if data.get("stream"):
            self.send_response(200)
            self.send_header("Content-Type", "text/event-stream")
            self.end_headers()
            self.wfile.write(b'data: {"choices":[{"delta":{"content":"hi"}}]}\n\n')
            self.wfile.write(b'data: {"choices":[],"usage":{"prompt_tokens":7,"completion_tokens":3}}\n\ndata: [DONE]\n\n')
            return
        body = json.dumps({"choices": [{"message": {"content": "hi"}}], "model": data["model"],
                           "usage": {"prompt_tokens": 5, "completion_tokens": 2}}).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


def serve(handler):
    srv = ThreadingHTTPServer(("127.0.0.1", 0), handler)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv


def call(port, path, key=None, body=None):
    req = urllib.request.Request(f"http://127.0.0.1:{port}{path}", data=json.dumps(body).encode() if body else None,
                                 headers={"Content-Type": "application/json", **({"Authorization": f"Bearer {key}"} if key else {})})
    try:
        with urllib.request.urlopen(req, timeout=10) as r:
            return r.status, r.read().decode()
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode()


def test_gateway_keys_usage_and_revoke(prov):
    ks, _, _ = prov
    gw = importlib.import_module("skynet_provider")
    llama = serve(FakeLlama)
    gw.UPSTREAM = ("127.0.0.1", llama.server_address[1])
    srv = serve(gw.Handler)
    port = srv.server_address[1]
    try:
        key = ks.new_key("pc-home")
        assert call(port, "/health")[0] == 401
        assert call(port, "/health", "sk-skynet-wrong")[0] == 401
        code, text = call(port, "/health", key)
        assert code == 200 and json.loads(text)["model"] == "up"
        code, text = call(port, "/v1/chat/completions", key, {"model": "x", "messages": [{"role": "user", "content": "привіт"}]})
        assert code == 200 and json.loads(text)["model"] == "qwen4-35b"
        code, text = call(port, "/v1/chat/completions", key, {"messages": [{"role": "user", "content": "hi"}], "stream": True})
        assert code == 200 and '"hi"' in text
        me = json.loads(call(port, "/v1/key", key)[1])
        assert me["name"] == "pc-home" and me["today"] == {"requests": 2, "tokens": 17}
        gw.KEYS.flush()
        assert json.loads(ks.USAGE_FILE.read_text("utf-8"))["pc-home"][ks.today()]["tokens"] == 17
        ks.revoke("pc-home")
        code, text = call(port, "/v1/models", key)
        assert code == 401 and "відкликано" in text
    finally:
        srv.shutdown()
        llama.shutdown()
