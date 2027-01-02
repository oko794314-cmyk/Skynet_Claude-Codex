"""The straight line (skynet_core/accounts/wire.py): a phone made of the same library looks, moves the hand and goes."""

from __future__ import annotations

import asyncio
import json
from typing import Any

import pytest

pytest.importorskip("aiortc")
np = pytest.importorskip("numpy")


def test_video_hand_and_the_end() -> None:
    import av
    from aiortc import RTCPeerConnection, RTCSessionDescription

    from skynet_core.accounts.wire import Wire

    did: list[Any] = []
    let: list[int] = []

    def hand(acts: Any) -> Any:
        did.append(acts)
        return {"clip": "x"} if acts == [{"k": "copied"}] else "слово"

    async def go() -> None:
        pc = Wire(lambda: av.VideoFrame.from_ndarray(np.full((90, 160, 3), 90, np.uint8), format="rgb24").reformat(format="yuv420p"), hand, lambda: let.append(1), stun=[])
        phone, heard, video = RTCPeerConnection(), asyncio.Queue(), asyncio.get_running_loop().create_future()  # type: ignore[var-annotated]
        line = phone.createDataChannel("hand")
        ready = asyncio.Event()
        line.on("open", ready.set)
        line.on("message", lambda m: heard.put_nowait(json.loads(m)))
        phone.on("track", video.set_result)
        phone.addTransceiver("video", direction="recvonly")
        await phone.setLocalDescription(await phone.createOffer())
        await phone.setRemoteDescription(RTCSessionDescription(await pc.answer(phone.localDescription.sdp), "answer"))
        await asyncio.wait_for(ready.wait(), 10)
        frame = await asyncio.wait_for((await video).recv(), 10)
        assert (frame.width, frame.height) == (160, 90) and pc.open
        line.send("не json")
        line.send("[1]")
        line.send(json.dumps({"n": 1, "acts": [{"k": "click"}]}))
        line.send(json.dumps({"n": 2, "acts": [{"k": "copied"}]}))
        assert await asyncio.wait_for(heard.get(), 5) == {"n": 1, "note": "слово"}
        assert await asyncio.wait_for(heard.get(), 5) == {"n": 2, "clip": "x"}
        await phone.close()
        await pc.close()
        await pc.close()
        await asyncio.sleep(.1)
        assert let == [1] and not pc.open

    asyncio.run(asyncio.wait_for(go(), 40))


def test_secret_windows_are_black_in_the_video(monkeypatch: pytest.MonkeyPatch) -> None:
    from skynet.tools import screen, windows

    reel = screen.Reel(64)
    monkeypatch.setattr(reel, "_grab", lambda: (b"\xff" * (64 * 32 * 4), 64, 32, 100, 0))
    bright = reel.next().to_ndarray(format="gray")
    assert bright.min() > 200 and reel.next() is None  # nothing has changed
    monkeypatch.setattr(screen, "IS_WIN", True)
    places = iter([[(".env", (100, 0, 116, 32))], [(".env", (116, 0, 132, 32))]])  # it is being dragged
    monkeypatch.setattr(windows, "sensitive_rects", lambda: next(places))
    half = reel.next().to_ndarray(format="gray")
    assert half[:, :30].max() < 40 and half[:, 40:].min() > 200

    def broken() -> Any:
        raise OSError

    monkeypatch.setattr(windows, "sensitive_rects", broken)
    assert reel.next().to_ndarray(format="gray").max() < 40
