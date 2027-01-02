"""The computer obeys the person's phone (skynet_core/accounts/far.py). The rules are checked on the Firebase emulator, see test_fire.py."""

from __future__ import annotations

import asyncio
import time
from dataclasses import replace
from types import SimpleNamespace
from typing import Any

import pytest
from conftest import ScriptedLLM

from skynet_core.accounts.e2e import unb64
from skynet_core.accounts.far import FRESH, Desk, Far
from skynet_core.accounts.fire import Denied
from skynet_core.desktop_api import Run
from test_fire import Pc, emulator, let_in, newcomer, run
from test_phone_fire import Phone


@emulator
def test_rules_of_the_line_between_phone_and_computer() -> None:
    async def go() -> None:
        pc, email, _ = await newcomer()
        phone, stranger = Pc("Телефон"), Pc("Чужий")
        await let_in(pc, phone, email)
        await stranger.fire.device()
        me, at = pc.state["fire"]["uid"], f"a/{pc.state['fire']['acc']}/far"
        now = {".sv": "timestamp"}

        async def no(who: Pc, method: str, path: str, body: object = None) -> None:
            with pytest.raises(Denied):
                await who.fire.db(method, f"{at}/{path}", who.fire.state, body)

        await no(phone, "PUT", f"{me}/ask/0", "x")  # the computer has not allowed it
        await pc.fire.mine("PUT", f"far/{me}/on", now)
        await phone.fire.mine("PUT", f"far/{me}/ask/0", "x")
        await no(phone, "PUT", f"{me}/ask/0", "y")  # taken: nobody's words are replaced
        for path, body in (("ask/10", "x"), ("ask/a", "x"), ("ask/1", "x" * 30_001), ("ask/1", 5), ("other", 1)):
            await no(phone, "PUT", f"{me}/{path}", body)
        for path, body in (("on", now), ("tip", 1), ("pic", "x"), ("say/1", "x")):  # only the computer speaks in its own name
            await no(phone, "PUT", f"{me}/{path}", body)
        for path, body in (("say/100", "x"), ("say/1", "x" * 30_001), ("pic", "x" * 900_001), ("on", 5), ("tip", "x")):
            await no(pc, "PUT", f"{me}/{path}", body)
        for path, body in (("tip", 1), ("pic", "x" * 900_000), ("say/1", "x"), ("ask/0", None)):
            await pc.fire.mine("PUT", f"far/{me}/{path}", body)
        assert await phone.fire.mine("GET", f"far/{me}/tip") == 1
        for method, path, body in (("GET", me, None), ("PUT", f"{me}/ask/0", "x"), ("DELETE", me, None)):
            await no(stranger, method, path, body)
        await phone.fire.mine("DELETE", f"far/{me}")
        assert await phone.fire.mine("GET", "far") is None
    run(go())


def test_the_switch_and_the_way_to_the_agent(cfg, tmp_path) -> None:
    """Off by default and only with an account in the cloud; a task from the phone runs with the model chosen in the chat."""
    from fastapi.testclient import TestClient

    from skynet_core.server import create_app

    app = create_app(replace(cfg, data_dir=tmp_path), llm=ScriptedLLM(["Привіт"] * 4), token="")
    with TestClient(app) as client:
        assert client.get("/account/far").json() == {"on": False, "can": False}
        assert client.put("/account/far", json={"on": True}).status_code == 400
        far = app.state.accounts.far
        client.put("/ui-state", json={"set": {"v2.model": '"test/m"'}})
        run_ = client.portal.call(far.desk.start, "привіт", [])
        for _ in range(100):
            if run_.status != "running":
                break
            time.sleep(.05)
        assert run_.status == "completed" and run_.model == "test/m"


class Agent:
    """Stands in for the runs of desktop_api: does what the test says, one event after another."""

    def __init__(self) -> None:
        self.asked: list[tuple[str, list[dict[str, str]]]] = []
        self.answers: list[tuple[str, bool]] = []
        self.shots = 0
        self.go = asyncio.Event()
        self.run: Run | None = None

    async def start(self, text: str, past: list[dict[str, str]]) -> Run:
        self.asked.append((text, list(past)))
        self.go.clear()
        r = self.run = Run(id="run1", model="m")
        r.emit("tool.started", {"label": "Відкриваю Telegram"})
        r.emit("tool.finished", {"label": "Відкриваю Telegram", "ok": True})

        async def rest() -> None:
            r.emit("approval.requested", {"id": "a1", "tool": "pay" if "оплати" in text else "send", "label": "Надіслати", "args": {"текст": "Привіт"}, "always_confirm": True})
            await self.go.wait()
            r.emit("approval.resolved", {"id": "a1"})
            r.emit("message.completed", {"text": f"Готово: {text}"})
            r.status = "completed"
            r.emit("run.status", {"status": r.status})
        r.task = asyncio.create_task(rest())
        return r

    async def cancel(self, rid: str) -> None:
        assert self.run and self.run.task
        self.run.task.cancel()
        self.run.status = "cancelled"
        self.run.emit("run.status", {"status": "cancelled"})

    async def answer(self, rid: str, call: str, yes: bool) -> None:
        self.answers.append((call, yes))
        self.go.set()

    def shot(self) -> bytes:
        self.shots += 1
        return b"jpeg" * 50_000


def desk_of(pc: Pc) -> tuple[Far, Agent]:
    async def firebase() -> Any:
        return pc.fire
    agent = Agent()
    client = SimpleNamespace(state={"token": "firebase"}, firebase=firebase, save=lambda: None)
    return Far(client, Desk(agent.start, agent.cancel, agent.answer, agent.shot)), agent


@emulator
def test_phone_runs_the_computer() -> None:
    async def go() -> None:
        pc, email, _ = await newcomer()
        phone = Phone("Телефон")
        await let_in(pc, phone, email)
        me = pc.state["fire"]["uid"]
        far, agent = desk_of(pc)
        assert [(d["name"], d["allowed"]) for d in await phone.go("GET", "far")] == [("ПК", False)]
        assert (await phone.go("POST", "far/tell", {"pc": me, "do": "screen"}, ok=False))["code"] == "far"
        assert await far.switch(True) == {"on": True, "can": True}
        tip = 0

        async def hear(want: Any) -> dict[str, Any]:
            nonlocal tip
            for _ in range(80):
                got = await phone.go("POST", "far/hear", {"pc": me, "tip": tip})
                tip = got["tip"]
                for say in got["says"]:
                    if want(say):
                        return say
                await asyncio.sleep(.1)
            raise AssertionError("the computer is silent")

        for _ in range(50):
            if (await phone.go("GET", "far"))[0]["online"]:
                break
            await asyncio.sleep(.1)
        await phone.go("POST", "far/tell", {"pc": me, "do": "screen"})
        say = await hear(lambda s: s["status"] == "done")
        pic = await phone.go("POST", "far/screen", {"pc": me})
        assert pic["id"] == say["pic"] and unb64(pic["jpeg"]) == b"jpeg" * 50_000

        await phone.go("POST", "far/tell", {"pc": me, "do": "task", "text": "Підготуй ПК до роботи"})
        say = await hear(lambda s: s.get("approval"))
        assert say["steps"] == [{"label": "Відкриваю Telegram", "ok": True}] and say["approval"]["args"] == "текст: Привіт"
        await phone.go("POST", "far/tell", {"pc": me, "do": "task", "text": "ще одне"})
        assert "попереднє" in (await hear(lambda s: s["status"] == "failed"))["error"]
        await phone.go("POST", "far/tell", {"pc": me, "do": "answer", "task": say["id"], "call": "a1", "yes": True})
        done = await hear(lambda s: s["status"] == "done" and s["id"] == say["id"])
        assert done["text"] == "Готово: Підготуй ПК до роботи" and "approval" not in done and agent.answers == [("a1", True)]

        # the live picture: comes by itself while the phone looks, is not sent again when nothing moves, and ends
        n = agent.shots
        await phone.go("POST", "far/tell", {"pc": me, "do": "live", "fresh": True})
        for _ in range(60):
            pic = await phone.go("POST", "far/screen", {"pc": me})
            if pic.get("live") and agent.shots > n + 1:
                break
            await asyncio.sleep(.1)
        assert pic["live"] and unb64(pic["jpeg"]) == b"jpeg" * 50_000 and agent.shots > n + 1
        assert (await phone.go("POST", "far/screen", {"pc": me}))["id"] == pic["id"]
        await phone.go("POST", "far/tell", {"pc": me, "do": "live", "on": False})
        for _ in range(40):
            if far.watch and far.watch.done():
                break
            await asyncio.sleep(.1)
        assert far.watch and far.watch.done()

        # the person's own hand: in order, an old touch is thrown away, the answer of the computer comes with the picture
        acts: list[Any] = []
        far.desk.hand = lambda got: acts.extend(got) or ("Відмовлено" if got[0]["k"] == "lock" else "")  # type: ignore[union-attr,func-returns-value]
        for n in range(4):
            await phone.go("POST", "far/tell", {"pc": me, "do": "hand", "acts": [{"k": "key", "t": str(n)}]})
        for _ in range(40):
            if len(acts) == 4:
                break
            await asyncio.sleep(.05)
        assert [x["t"] for x in acts] == ["0", "1", "2", "3"]
        await phone.go("POST", "far/tell", {"pc": me, "do": "hand", "acts": [{"k": "lock"}]})
        for _ in range(60):
            pic = await phone.go("POST", "far/screen", {"pc": me})
            if pic.get("note"):
                break
            await asyncio.sleep(.05)
        assert pic["note"] == "Відмовлено" and pic["jpeg"]
        at = far._at(pc.fire, "ask")
        late = pc.fire.keys.seal({"id": "late", "do": "hand", "acts": [{"k": "key", "t": "late"}], "at": pc.fire.now() - 30}, at, True)
        await far._take(pc.fire, "9", late)
        assert "запізнився" in (far.note or "запізнився") and acts[-1] == {"k": "lock"}
        far.desk.glance = lambda: 1 / 0  # type: ignore[union-attr,assignment,return-value]
        far.tell("")
        for _ in range(60):
            pic = await phone.go("POST", "far/screen", {"pc": me})
            if pic.get("dark"):
                break
            await asyncio.sleep(.05)
        assert pic["dark"] and "jpeg" not in pic

        # money: «yes» from the phone is not enough, «stop» works
        await phone.go("POST", "far/tell", {"pc": me, "do": "task", "text": "оплати"})
        say = await hear(lambda s: s.get("approval"))
        assert agent.asked[-1][1][-1] == {"role": "assistant", "content": "Готово: Підготуй ПК до роботи"}
        await phone.go("POST", "far/tell", {"pc": me, "do": "answer", "task": say["id"], "call": "a1", "yes": True})
        await phone.go("POST", "far/tell", {"pc": me, "do": "stop"})
        await hear(lambda s: s["status"] == "stopped" and s["id"] == say["id"])
        assert agent.answers == [("a1", True)]

        # what Google sees says nothing; a repeated or an old order is not obeyed
        fire, at, n = pc.fire, f"far/{me}/ask", len(agent.asked)
        raw = str(await fire.mine("GET", f"far/{me}"))
        assert "Telegram" not in raw and "Готово" not in raw
        order = {"id": "same", "at": time.time(), "do": "task", "text": "раз"}
        for x in (order, order, {**order, "id": "old", "at": time.time() - FRESH - 5}):
            await fire.mine("PUT", f"{at}/5", fire.keys.seal(x, at, pack=True))
            await asyncio.sleep(.6)
        await fire.mine("PUT", f"{at}/6", fire.keys.seal({**order, "id": "moved"}, "far/other/ask", pack=True))
        await asyncio.sleep(.5)
        assert len(agent.asked) == n + 1 and not await fire.mine("GET", at)

        await far.switch(False)
        assert await fire.mine("GET", "far") is None and not (await phone.go("GET", "far"))[0]["allowed"]
        phone.reader.cancel()
    run(go())
