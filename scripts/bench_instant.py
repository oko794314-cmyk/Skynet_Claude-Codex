"""How long plain commands take inside SkyNet, from the request to the action and to «готово».

    python scripts/bench_instant.py           the actions are made up (0 ms): only SkyNet's own share, on any system
    python scripts/bench_instant.py --real    Windows: really does them (sound, brightness, screenshot; puts sound and brightness back)

«дія» = the tool starts, «відповідь» = the person sees the result, «вільний» = the next request may start.
"""
from __future__ import annotations

import os
import statistics
import sys
import tempfile
import time
from pathlib import Path

REAL = "--real" in sys.argv
if not REAL:
    os.environ["SKYNET_HOME"] = tempfile.mkdtemp()
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from fastapi.testclient import TestClient  # noqa: E402

from skynet.tools import base, pc  # noqa: E402
from skynet_core import desktop_api  # noqa: E402
from skynet_core.config import Config  # noqa: E402
from skynet_core.server import create_app  # noqa: E402

SAID = ["зроби скріншот", "гучність 40", "зроби тихіше", "вимкни звук", "увімкни звук", "яскравість 70", "пауза", "згорни все", "відкрий калькулятор"]
SAFE = ["зроби скріншот", "гучність 40", "зроби тихіше", "вимкни звук", "увімкни звук", "яскравість 70"]  # with --real
TIMES = 5


def main() -> None:
    at: dict[str, dict[str, float]] = {}
    emit = desktop_api.Run.emit

    def timed(self, kind, data):
        at.setdefault(self.id, {}).setdefault(kind, time.perf_counter())
        at[self.id]["last"] = time.perf_counter()
        emit(self, kind, data)

    desktop_api.Run.emit = timed
    if not REAL:
        pc._index, pc._index_time = {f"program {i}": "x" for i in range(300)} | {"калькулятор": "c"}, time.time()

        async def fake(t, args, ctx):
            return "гучність 40%"

        base.run = fake
    rows: dict[str, list[tuple[float, float, float]]] = {}
    with TestClient(create_app(Config(workspace=Path(tempfile.mkdtemp())), token="")) as http:
        time.sleep(3)  # the start-up work
        for _ in range(TIMES):
            for text in SAFE if REAL else SAID:
                t0 = time.perf_counter()
                run = http.post("/runs", json={"model": "gemini/gemini-3.1-flash-lite", "messages": [{"role": "user", "content": text}]}).json()
                body = http.get(f"/runs/{run['id']}/events").text
                got = at[run["id"]]
                for _ in range(100):
                    if "run.status" in got:
                        break
                    time.sleep(0.005)
                if "run.status" not in got or "message.completed" not in got:
                    print("не вийшло:", text, body[-300:])
                    continue
                rows.setdefault(text, []).append(tuple((got[k] - t0) * 1000 for k in ("tool.started", "message.completed", "last")))
    print(f"{'команда':<24}{'дія':>10}{'відповідь':>12}{'вільний':>10}   мс, середина з {TIMES} (перший раз)")
    for text, got in rows.items():
        mid = [statistics.median(x) for x in zip(*got)]
        print(f"{text:<24}{mid[0]:>10.1f}{mid[1]:>12.1f}{mid[2]:>10.1f}   ({got[0][1]:.0f})")


if __name__ == "__main__":
    main()
