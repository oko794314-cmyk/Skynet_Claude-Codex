"""PC status for the window widget: CPU, memory, disk, NVIDIA GPU (nvidia-smi), network latency. No extra dependencies.
(Adapted from the Skynet5 backend.)"""

from __future__ import annotations

import asyncio
import ctypes
import shutil
import socket
import subprocess
import time
from ctypes import wintypes
from typing import Any


class _MemStatus(ctypes.Structure):
    _fields_ = (
        ("dwLength", wintypes.DWORD), ("dwMemoryLoad", wintypes.DWORD), ("ullTotalPhys", ctypes.c_ulonglong),
        ("ullAvailPhys", ctypes.c_ulonglong), ("ullTotalPageFile", ctypes.c_ulonglong), ("ullAvailPageFile", ctypes.c_ulonglong),
        ("ullTotalVirtual", ctypes.c_ulonglong), ("ullAvailVirtual", ctypes.c_ulonglong), ("sullAvailExtendedVirtual", ctypes.c_ulonglong),
    )


class _FileTime(ctypes.Structure):
    _fields_ = (("lo", wintypes.DWORD), ("hi", wintypes.DWORD))


def _ticks(ft: _FileTime) -> int:
    return (ft.hi << 32) | ft.lo


class WindowsStats:
    def __init__(self) -> None:
        self._prev: tuple[int, int, int] | None = None
        self._gpu_at = 0.0
        self._gpu: dict[str, Any] | None = None
        self._ping_at = 0.0
        self._ping: int | None = None

    def _cpu(self) -> float:
        idle, kern, user = _FileTime(), _FileTime(), _FileTime()
        ctypes.windll.kernel32.GetSystemTimes(ctypes.byref(idle), ctypes.byref(kern), ctypes.byref(user))  # type: ignore[attr-defined]
        cur = (_ticks(idle), _ticks(kern), _ticks(user))
        prev, self._prev = self._prev, cur
        if prev is None:
            return 0.0
        d_idle, d_total = cur[0] - prev[0], (cur[1] - prev[1]) + (cur[2] - prev[2])
        return max(0.0, min(100.0, 100.0 * (1 - d_idle / d_total))) if d_total > 0 else 0.0

    def _ram(self) -> dict[str, float]:
        m = _MemStatus()
        m.dwLength = ctypes.sizeof(_MemStatus)
        ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(m))  # type: ignore[attr-defined]
        return {"used_gb": (m.ullTotalPhys - m.ullAvailPhys) / 2**30, "total_gb": m.ullTotalPhys / 2**30, "percent": float(m.dwMemoryLoad)}

    def _gpu_info(self) -> dict[str, Any] | None:
        if time.monotonic() - self._gpu_at < 2.0:
            return self._gpu
        self._gpu_at = time.monotonic()
        try:
            out = subprocess.run(  # noqa: S603
                ["nvidia-smi", "--query-gpu=name,utilization.gpu,memory.used,memory.total,temperature.gpu", "--format=csv,noheader,nounits"],
                capture_output=True, text=True, timeout=3, creationflags=0x08000000, check=False,
            ).stdout.strip().splitlines()
            name, util, used, total, temp = [x.strip() for x in out[0].split(",")]
            self._gpu = {"name": name, "percent": float(util), "mem_used_gb": float(used) / 1024, "mem_total_gb": float(total) / 1024, "temp_c": float(temp)}
        except (OSError, subprocess.SubprocessError, IndexError, ValueError):
            self._gpu = None
        return self._gpu

    def _latency(self) -> int | None:
        if time.monotonic() - self._ping_at < 5.0:
            return self._ping
        self._ping_at = time.monotonic()
        t = time.perf_counter()
        try:
            with socket.create_connection(("1.1.1.1", 443), timeout=1.2):
                self._ping = round((time.perf_counter() - t) * 1000)
        except OSError:
            self._ping = None
        return self._ping

    def _snapshot(self) -> dict[str, Any]:
        disk = shutil.disk_usage("C:\\")
        return {
            "cpu_percent": self._cpu(), "ram": self._ram(),
            "disk": {"used_gb": disk.used / 2**30, "total_gb": disk.total / 2**30, "percent": 100.0 * disk.used / disk.total},
            "gpu": self._gpu_info(), "ping_ms": self._latency(),
        }

    async def snapshot(self) -> dict[str, Any]:
        return await asyncio.to_thread(self._snapshot)
