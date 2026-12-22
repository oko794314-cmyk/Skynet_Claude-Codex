"""Skynet Lab: the simplest possible window to test the agent before its changes go into the main app.

Starts its own Skynet core on a free local port and opens a light chat window (Edge app mode, no blur, no animations).
Every step of the agent is shown with its time, approvals are answered inline, and each finished task is saved as a
log in ~/.skynet/lab-logs so a failure can be studied later. The lab stops by itself a little after its window closes.

Run: lab.bat (or `.venv\\Scripts\\python.exe -m lab` from the repository root).
"""

from __future__ import annotations

import json
import logging
import os
import shutil
import socket
import subprocess
import sys
import threading
import time
import webbrowser
from datetime import datetime
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
HERE = Path(__file__).resolve().parent
DATA = Path.home() / ".skynet"
LOGS = DATA / "lab-logs"

os.environ.setdefault("PYTHONUTF8", "1")
os.chdir(ROOT)  # the core reads .env and its tools from the repository root, the same as when the window starts it
sys.path.insert(0, str(ROOT))

logging.basicConfig(filename=str(DATA / "lab.log"), level=logging.INFO, encoding="utf-8",
                    format="%(asctime)s %(levelname)s %(name)s: %(message)s")
for noisy in ("httpx", "httpcore", "LiteLLM", "litellm"):  # their INFO lines carry request URLs with API keys
    logging.getLogger(noisy).setLevel(logging.WARNING)
log = logging.getLogger("skynet.lab")

_last_ping = [0.0]


def free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def build_app() -> Any:
    from fastapi import Request
    from fastapi.responses import FileResponse, JSONResponse

    from skynet_core.server import create_app

    app = create_app(token="")  # the core listens on 127.0.0.1 only

    @app.get("/lab")
    async def page() -> FileResponse:
        return FileResponse(HERE / "index.html", headers={"Cache-Control": "no-store"})

    @app.post("/lab/ping")
    async def ping() -> dict[str, Any]:
        _last_ping[0] = time.monotonic()
        return {"ok": True}

    @app.post("/lab/log")
    async def save_log(request: Request) -> JSONResponse:
        data = await request.json()
        LOGS.mkdir(parents=True, exist_ok=True)
        name = datetime.now().strftime("%Y-%m-%d_%H-%M-%S") + ".json"
        (LOGS / name).write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8")
        return JSONResponse({"ok": True, "file": str(LOGS / name)})

    return app


def open_window(url: str) -> None:
    """A chromeless Edge window with its own profile, so it never mixes with the person's browser tabs."""
    candidates = [shutil.which("msedge"),
                  os.path.expandvars(r"%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe"),
                  os.path.expandvars(r"%ProgramFiles%\Microsoft\Edge\Application\msedge.exe")]
    edge = next((c for c in candidates if c and Path(c).exists()), None)
    if edge is None:
        webbrowser.open(url)
        return
    subprocess.Popen([edge, f"--app={url}", f"--user-data-dir={DATA / 'lab-window'}", "--no-first-run",
                      "--window-size=900,900", "--disable-features=Translate"])


def watchdog(server: Any) -> None:
    """Stops the lab ~40 s after the window stopped pinging (closed), or after 3 min if it never opened."""
    started = time.monotonic()
    while not server.should_exit:
        time.sleep(5)
        last = _last_ping[0]
        if (last and time.monotonic() - last > 40) or (not last and time.monotonic() - started > 180):
            log.info("window closed, stopping the lab")
            server.should_exit = True


def main() -> None:
    import uvicorn

    DATA.mkdir(parents=True, exist_ok=True)
    port = free_port()
    server = uvicorn.Server(uvicorn.Config(build_app(), host="127.0.0.1", port=port, log_level="warning",
                                           log_config=None))
    url = f"http://127.0.0.1:{port}/lab"

    def when_ready() -> None:
        while not server.started and not server.should_exit:
            time.sleep(0.2)
        if server.started:
            log.info("lab at %s", url)
            open_window(url)

    threading.Thread(target=when_ready, daemon=True).start()
    threading.Thread(target=watchdog, args=(server,), daemon=True).start()
    server.run()


if __name__ == "__main__":
    main()
