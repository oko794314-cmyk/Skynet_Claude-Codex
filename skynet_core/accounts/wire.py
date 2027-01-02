"""The straight line between the phone and this computer: the screen as video, and the person's hand back.

Both sides find each other over the account (far.py): the offer and the answer are sealed with the account key, and they carry the
fingerprints of the certificates, so nobody in between can take a place in the line. After that nothing goes through the base: WebRTC,
encrypted, by the home network when both are in it and over the internet otherwise. When a network does not let such a line through, the phone
stays with the pictures of far.py, so every failure here is quiet.
"""

from __future__ import annotations

import asyncio
import fractions
import json
import logging
import threading
import time
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from typing import Any

log = logging.getLogger("skynet.wire")
STUN = ["stun:stun.cloudflare.com:3478", "stun:stun.l.google.com:19302"]  # they only tell each side its own address
FPS = 20
SHARPEN = 1.2  # seconds a still screen goes on being sent after a change: the encoder makes it sharp again
IDLE = 0.5  # a still screen is repeated this rarely
FIRST, TOP = 1_800_000, 5_000_000  # bits a second: text needs more than a face


def able() -> bool:
    try:
        import aiortc  # noqa: F401
    except Exception:  # noqa: BLE001 - not installed, or a library of Windows is missing
        log.info("no straight line here", exc_info=True)
        return False
    return True


def _track(frames: Callable[[], Any], dark: Callable[[bool], None]) -> Any:
    from aiortc import VideoStreamTrack
    from aiortc.mediastreams import MediaStreamError

    class Screen(VideoStreamTrack):
        """frames() gives the next picture, or None when nothing has changed. It always runs in the same thread."""

        def __init__(self) -> None:
            super().__init__()
            self.hands = ThreadPoolExecutor(1, "screen")
            self.began, self.due, self.changed, self.sent, self.last, self.blind = time.monotonic(), 0.0, 0.0, 0.0, None, False

        async def recv(self) -> Any:
            loop = asyncio.get_running_loop()
            while self.readyState == "live":
                await asyncio.sleep(max(0.0, self.due - time.monotonic()))
                now = time.monotonic()
                self.due = now + 1 / FPS
                try:
                    fresh = await loop.run_in_executor(self.hands, frames)
                    blind = False
                except RuntimeError:  # the thread is closed
                    break
                except Exception:  # noqa: BLE001 - a locked screen: it may be opened again while the person looks
                    fresh, blind = None, True
                    self.due = now + 1
                if blind != self.blind:
                    self.blind = blind
                    dark(blind)
                if fresh is not None:
                    self.last, self.changed = fresh, now
                if self.last is None or blind or fresh is None and now - self.changed > SHARPEN and now - self.sent < IDLE:
                    continue
                self.sent = now
                frame = self.last
                frame.pts, frame.time_base = round((now - self.began) * 90_000), fractions.Fraction(1, 90_000)
                return frame
            raise MediaStreamError

        def stop(self) -> None:
            super().stop()
            self.hands.shutdown(wait=False, cancel_futures=True)

    return Screen()


class Wire:
    """One phone that looks. `hand` does what its fingers did and answers with words; `let_go` releases what they still hold."""

    def __init__(self, frames: Callable[[], Any], hand: Callable[[Any], Any], let_go: Callable[[], None], stun: list[str] | None = None) -> None:
        self.frames, self.hand, self.let_go, self.stun = frames, hand, let_go, STUN if stun is None else stun
        self.pc: Any = None
        self.channel: Any = None
        self.work: asyncio.Task[None] | None = None
        self.todo: asyncio.Queue[Any] = asyncio.Queue(200)
        self.closing: set[asyncio.Task[None]] = set()

    @property
    def open(self) -> bool:
        return self.pc is not None and self.pc.connectionState == "connected"

    async def answer(self, offer: str) -> str:
        from aiortc import RTCConfiguration, RTCIceServer, RTCPeerConnection, RTCSessionDescription
        from aiortc.codecs import h264, vpx

        vpx.DEFAULT_BITRATE, vpx.MAX_BITRATE = h264.DEFAULT_BITRATE, h264.MAX_BITRATE = FIRST, TOP
        self.pc = pc = RTCPeerConnection(RTCConfiguration(iceServers=[RTCIceServer(urls=self.stun)] if self.stun else []))

        @pc.on("datachannel")
        def _(channel: Any) -> None:
            self.channel = channel
            channel.on("message", self._heard)

        @pc.on("connectionstatechange")
        def _() -> None:
            log.info("the straight line: %s", pc.connectionState)
            if pc.connectionState in ("failed", "closed"):
                task = asyncio.ensure_future(self.close())
                self.closing.add(task)
                task.add_done_callback(self.closing.discard)

        await pc.setRemoteDescription(RTCSessionDescription(offer, "offer"))
        pc.addTrack(_track(self.frames, lambda yes: self.say({"dark": yes})))
        await pc.setLocalDescription(await pc.createAnswer())
        self.work = asyncio.create_task(self._work())
        return pc.localDescription.sdp

    def say(self, what: dict[str, Any]) -> None:
        if self.channel is not None and self.channel.readyState == "open":
            self.channel.send(json.dumps(what, ensure_ascii=False))

    def _heard(self, text: Any) -> None:
        try:
            self.todo.put_nowait(json.loads(text) if isinstance(text, str) and len(text) < 20_000 else None)
        except (ValueError, asyncio.QueueFull):
            pass

    async def _work(self) -> None:
        while True:
            ask = await self.todo.get()
            if not isinstance(ask, dict):
                continue
            acts = ask.get("acts")
            while self._only_moves(acts) and not self.todo.empty() and self._only_moves((self.todo._queue[0] or {}).get("acts")):  # type: ignore[attr-defined]
                ask = self.todo.get_nowait()  # the pointer goes to the newest place at once
                acts = ask["acts"]
            got = await asyncio.to_thread(self.hand, acts)
            self.say({"n": ask.get("n"), **(got if isinstance(got, dict) else {"note": got})})

    @staticmethod
    def _only_moves(acts: Any) -> bool:
        return isinstance(acts, list) and bool(acts) and all(isinstance(a, dict) and a.get("k") == "move" for a in acts)

    async def close(self) -> None:
        pc, self.pc, self.channel = self.pc, None, None
        if self.work is not None:
            self.work.cancel()
            self.work = None
        if pc is None:
            return
        for sender in pc.getSenders():
            if sender.track is not None:
                sender.track.stop()
        threading.Thread(target=self.let_go, daemon=True).start()
        await pc.close()
