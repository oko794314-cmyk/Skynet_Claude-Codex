"""The computer for far.js: joins the account by a code, then obeys the phone with an agent that only pretends. One JSON line in, one out."""
import asyncio
import io
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(ROOT), str(ROOT / "tests")]

from PIL import Image  # noqa: E402
from test_far import desk_of  # noqa: E402
from test_fire import Pc  # noqa: E402

from skynet_core.desktop_api import Run  # noqa: E402

STEPS = ("Відкриваю Telegram", "Відкриваю макет клієнта", "Відкриваю пошту")


def say(**what: object) -> None:
    print(json.dumps(what, ensure_ascii=False), flush=True)


def screen(color: str) -> bytes:
    out = io.BytesIO()
    Image.new("RGB", (1280, 720), color).save(out, "JPEG")
    return out.getvalue()


async def main() -> None:
    pc = Pc("Домашній")
    far, agent = desk_of(pc)
    pictures = [Path(p).read_bytes() for p in sys.argv[1:3]] or [screen("#36506e"), screen("#c98a6a")]

    async def start(text: str, past: list[dict[str, str]]) -> Run:
        r = agent.run = Run(id="run1", model="m")
        agent.go.clear()

        async def rest() -> None:
            for t in STEPS:
                r.emit("tool.started", {"label": t})
                await asyncio.sleep(1.2)
                r.emit("tool.finished", {"label": t, "ok": True})
            if "напиши" in text.lower():
                r.emit("approval.requested", {"id": "a1", "tool": "send", "label": "Надіслати повідомлення в Telegram",
                                              "args": {"кому": "Олег", "текст": "Буду о 18:30, макет готовий"}, "always_confirm": True})
                await agent.go.wait()
                r.emit("approval.resolved", {"id": "a1"})
            await asyncio.sleep(.5)
            r.emit("message.completed", {"text": "Готово. Telegram, макет і пошта відкриті, можна сідати й працювати."})
            r.status = "completed"
            r.emit("run.status", {"status": r.status})
        r.task = asyncio.create_task(rest())
        return r

    far.desk.start = start  # type: ignore[union-attr]
    far.desk.shot = lambda: pictures[agent.run is not None and len(agent.run.events) > 3]  # type: ignore[union-attr]
    acts: list[dict[str, object]] = []

    let: list[int] = []

    def reel():  # type: ignore[no-untyped-def]  # a square that runs over the screen
        import av
        import numpy as np
        n = 0

        def frame():  # type: ignore[no-untyped-def]
            nonlocal n
            n += 1
            a = np.full((720, 1280, 3), 60, np.uint8)
            x = n * 20 % 1100
            a[300:420, x:x + 120] = (240, 180, 40)
            return av.VideoFrame.from_ndarray(a, format="rgb24").reformat(format="yuv420p")
        return frame

    def hand(got: list[dict[str, object]]) -> object:
        acts.extend(got)
        if got == [{"k": "copied"}]:
            return {"clip": "Адреса з ПК"}
        return "ПК заблоковано. Відкрити його можна лише за ним самим" if got[-1]["k"] == "lock" else ""

    far.desk.hand = hand  # type: ignore[union-attr]
    far.desk.let_go = lambda: let.append(1)  # type: ignore[union-attr]
    far.desk.glance = far.desk.shot  # type: ignore[union-attr]
    while line := await asyncio.get_running_loop().run_in_executor(None, sys.stdin.readline):
        ask = json.loads(line)
        if ask["do"] == "claim":
            held = await pc.go("POST", "claim", {"code": ask["code"]})
            say(number=held["number"])
            while (got := await pc.go("POST", "wait", held))["status"] == "pending":
                await asyncio.sleep(.3)
            say(status=got["status"])
        elif ask["do"] == "switch":
            say(on=(await far.switch(ask["on"]))["on"])
        elif ask["do"] == "reel":
            far.desk.reel = reel  # type: ignore[union-attr]
        elif ask["do"] == "wired":
            say(wired=bool(far.wire and far.wire.open), let=let)
        elif ask["do"] == "acts":
            say(acts=acts[:])
            acts.clear()
        else:
            say(answers=agent.answers)


asyncio.run(main())
