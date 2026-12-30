"""How loud the computer plays right now (the edge of the island moves with it) and the volume of the player alone."""

from __future__ import annotations

import re
import sys
import threading
import time
from typing import Any

from ..quick.win import QuickError

IS_WIN = sys.platform == "win32"
STEP_S = 0.04
ALIASES = {"308046b0af4a39cb": "firefox", "msedge": "msedge", "microsoftedge": "msedge", "zunemusic": "microsoft.media.player", "music.ui": "microsoft.media.player"}


def belongs(app: str, process: str) -> bool:
    """Does this process belong to the player the media keys talk to? `app` is what Windows calls it: «Spotify.exe»,
    «Chrome», «SpotifyAB.SpotifyMusic_zpd…!Spotify»."""
    a, p = app.lower(), process.lower().removesuffix(".exe")
    if not a or len(p) < 3:
        return False
    if any(k in a and v == p for k, v in ALIASES.items()):
        return True
    return bool(re.search(rf"(^|[^a-z0-9]){re.escape(p)}($|[^a-z0-9])", a)) or p in re.split(r"[!_.\\/ ]", a) or a.split("!")[-1] == p


def _sessions(app: str) -> list[Any]:
    if not IS_WIN:
        raise QuickError("Це працює лише на Windows")
    import comtypes

    comtypes.CoInitialize()
    from pycaw.pycaw import AudioUtilities

    every = [s for s in AudioUtilities.GetAllSessions() if s.Process]
    mine = [s for s in every if belongs(app, s.Process.name())]
    if not mine:
        playing = [s for s in every if s.State == 1]  # one program plays: it is the one
        mine = playing if len({s.Process.name() for s in playing}) == 1 else []
    if not mine:
        raise QuickError("Цей плеєр не дає міняти свою гучність окремо")
    return mine


def player(app: str, level: float | None = None) -> dict[str, float]:
    found = _sessions(app)
    if level is not None:
        for s in found:
            s.SimpleAudioVolume.SetMasterVolume(min(1.0, max(0.0, level)), None)
    return {"level": round(float(found[0].SimpleAudioVolume.GetMasterVolume()), 3)}


class Pulse:
    """One thread reads the meter while somebody looks, and ends when nobody does."""

    def __init__(self) -> None:
        self.value = 0.0
        self._looking = 0
        self._lock = threading.Lock()
        self._thread: threading.Thread | None = None

    def enter(self) -> None:
        with self._lock:
            self._looking += 1
            if IS_WIN and (self._thread is None or not self._thread.is_alive()):
                self._thread = threading.Thread(target=self._read, name="skynet-pulse", daemon=True)
                self._thread.start()

    def leave(self) -> None:
        with self._lock:
            self._looking -= 1

    def _read(self) -> None:
        import comtypes

        comtypes.CoInitialize()
        try:
            while True:
                with self._lock:
                    if self._looking <= 0:
                        self._thread = None
                        return
                try:
                    meter, until = self._meter(), time.monotonic() + 5  # other headphones: another meter
                    while self._looking > 0 and time.monotonic() < until:
                        self.value = float(meter.GetPeakValue())
                        time.sleep(STEP_S)
                    del meter
                except Exception:  # noqa: BLE001 - no output at all, or it has just been unplugged
                    self.value = 0.0
                    time.sleep(1)
        finally:
            self.value = 0.0
            comtypes.CoUninitialize()

    @staticmethod
    def _meter() -> Any:
        from comtypes import CLSCTX_ALL
        from pycaw.pycaw import AudioUtilities, IAudioMeterInformation

        speakers = AudioUtilities.GetSpeakers()
        device = getattr(speakers, "_dev", speakers)  # newer pycaw wraps the device
        # never ctypes.cast a COM pointer: both copies release the object and Python dies with an access violation
        return device.Activate(IAudioMeterInformation._iid_, CLSCTX_ALL, None).QueryInterface(IAudioMeterInformation)
