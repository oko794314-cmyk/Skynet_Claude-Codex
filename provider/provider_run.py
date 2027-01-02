"""Keeps the Skynet provider up on the laptop: the key gateway, the tunnel to it, and the laptop awake.

Started hidden at logon (Startup shortcut made by install.ps1) or by provider-on.bat; one copy at a time.

- Gateway: skynet_provider.py on 127.0.0.1:8090, restarted if it dies.
- Tunnel (C:\\AI\\provider\\config.json, "tunnel"):
    "tailscale"  - Tailscale Funnel: https://<laptop>.<tailnet>.ts.net, never changes (free account, one-time login)
    "cloudflare" - named Cloudflare tunnel on your own domain: token in provider\\cf-tunnel-token.txt,
                   address in config "public_url"
    "quick"      - Cloudflare quick tunnel (*.trycloudflare.com): no account, but a new address after each restart
    "none"       - only this laptop
  The address goes to provider\\public-url.txt (keys.py url / list show it).
- Awake: while on the charger the laptop does not go to sleep ("keep_awake": "ac"; "always" / "off").
  Windows settings are not changed: it is a request that ends with this program. Closing the lid still sleeps
  unless the lid action is set to "Do nothing" in Windows.
- The model itself is not started here: the gateway wakes it with the first request, and qwen-idle.py
  unloads it after 30 idle minutes, so games get the RAM back.
"""
from __future__ import annotations

import ctypes
import json
import shutil
import socket
import subprocess
import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import keystore  # noqa: E402

AI, HOME = keystore.AI, keystore.HOME
CONFIG = HOME / "config.json"
URL_FILE = HOME / "public-url.txt"
STATUS = HOME / "status.json"
LOGS = AI / "logs"
PORT = 8090
NO_WINDOW = 0x08000000
DEFAULTS = {"tunnel": "quick", "keep_awake": "ac", "public_url": ""}


def log(msg: str) -> None:
    LOGS.mkdir(parents=True, exist_ok=True)
    with open(LOGS / "provider-run.log", "a", encoding="utf-8") as f:
        f.write(time.strftime("%Y-%m-%d %H:%M:%S ") + msg + "\n")


def config() -> dict:
    return {**DEFAULTS, **keystore.read_json(CONFIG, {})}


def port_open(port: int) -> bool:
    with socket.socket() as s:
        s.settimeout(1)
        return s.connect_ex(("127.0.0.1", port)) == 0


def running(image: str) -> bool:
    try:
        out = subprocess.run(["tasklist", "/FI", f"IMAGENAME eq {image}", "/FO", "CSV", "/NH"], capture_output=True,
                             text=True, creationflags=NO_WINDOW, timeout=10).stdout
    except (OSError, subprocess.SubprocessError):
        return False
    return image.lower() in out.lower()


def set_url(url: str) -> None:
    url = url.rstrip("/")
    if keystore.read_first(URL_FILE) != url:
        URL_FILE.write_text(url + "\n", "utf-8")
        if "trycloudflare.com" in url:
            (AI / "tunnel-url.txt").write_text(url + "\n", "ascii")  # the old scripts and the phone page read it
        log(f"address: {url}")


# ---------------------------------------------------------------- awake
class Awake:
    ES_CONTINUOUS, ES_SYSTEM_REQUIRED = 0x80000000, 0x00000001

    def __init__(self, mode: str) -> None:
        self.mode, self.on = mode, None

    @staticmethod
    def on_charger() -> bool:
        class SPS(ctypes.Structure):
            _fields_ = [("ac", ctypes.c_ubyte), ("flag", ctypes.c_ubyte), ("pct", ctypes.c_ubyte), ("saver", ctypes.c_ubyte),
                        ("life", ctypes.c_ulong), ("full", ctypes.c_ulong)]
        s = SPS()
        return bool(ctypes.windll.kernel32.GetSystemPowerStatus(ctypes.byref(s))) and s.ac == 1

    def tick(self) -> None:
        if sys.platform != "win32":
            return
        want = self.mode == "always" or (self.mode == "ac" and self.on_charger())
        if want != self.on:
            flags = self.ES_CONTINUOUS | (self.ES_SYSTEM_REQUIRED if want else 0)
            ctypes.windll.kernel32.SetThreadExecutionState(flags)  # this (main) thread holds the request
            self.on = want
            log("awake: on (charger)" if want else "awake: off, normal sleep")


# ---------------------------------------------------------------- tunnels
class Tunnel:
    def __init__(self, cfg: dict) -> None:
        self.mode = cfg["tunnel"]
        self.cfg = cfg
        self.proc: subprocess.Popen | None = None
        self.next_check = 0.0

    def cloudflared(self) -> str:
        return str(AI / "cloudflared.exe") if (AI / "cloudflared.exe").exists() else (shutil.which("cloudflared") or "")

    def tick(self) -> None:
        if self.mode == "quick":
            self.quick()
        elif self.mode == "cloudflare":
            self.named()
        elif self.mode == "tailscale":
            self.tailscale()

    def quick(self) -> None:
        if self.proc and self.proc.poll() is None:
            return
        if self.proc is None and running("cloudflared.exe") and keystore.read_first(AI / "tunnel-url.txt"):
            set_url(keystore.read_first(AI / "tunnel-url.txt"))  # a tunnel already up keeps its address
            return
        exe = self.cloudflared()
        if not exe:
            return log("no cloudflared.exe in C:\\AI")
        logf = LOGS / "cloudflared.log"
        logf.unlink(missing_ok=True)
        self.proc = subprocess.Popen([exe, "tunnel", "--no-autoupdate", "--url", f"http://127.0.0.1:{PORT}", "--logfile", str(logf)],
                                     creationflags=NO_WINDOW, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        import re

        for _ in range(60):
            time.sleep(1)
            m = re.search(r"https://[a-z0-9-]+\.trycloudflare\.com", logf.read_text("utf-8", "replace")) if logf.exists() else None
            if m:
                return set_url(m.group(0))
        log("quick tunnel gave no address yet, see logs\\cloudflared.log")

    def named(self) -> None:
        if self.proc and self.proc.poll() is None:
            return
        exe, token = self.cloudflared(), HOME / "cf-tunnel-token.txt"
        if not exe or not token.exists():
            return log("cloudflare mode needs cloudflared.exe and provider\\cf-tunnel-token.txt")
        self.proc = subprocess.Popen([exe, "tunnel", "--no-autoupdate", "--logfile", str(LOGS / "cloudflared.log"), "run",
                                      "--token-file", str(token)], creationflags=NO_WINDOW,
                                     stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        if self.cfg.get("public_url"):
            set_url(self.cfg["public_url"])

    def tailscale(self) -> None:
        if time.time() < self.next_check:
            return
        self.next_check = time.time() + 300
        exe = shutil.which("tailscale") or r"C:\Program Files\Tailscale\tailscale.exe"
        if not Path(exe).exists() and not shutil.which("tailscale"):
            return log("tailscale mode: Tailscale is not installed")
        try:
            st = json.loads(subprocess.run([exe, "status", "--json"], capture_output=True, text=True, timeout=20,
                                           creationflags=NO_WINDOW).stdout or "{}")
            dns = ((st.get("Self") or {}).get("DNSName") or "").rstrip(".")
            if not dns:
                return log("tailscale: not logged in (run: tailscale up)")
            subprocess.run([exe, "funnel", "--bg", str(PORT)], capture_output=True, timeout=30, creationflags=NO_WINDOW)
            set_url(f"https://{dns}")
        except (OSError, subprocess.SubprocessError, ValueError) as e:
            log(f"tailscale: {e}")

    def stop(self) -> None:
        if self.proc and self.proc.poll() is None:
            self.proc.terminate()


# ---------------------------------------------------------------- main
def main() -> None:
    lock = socket.socket()
    try:
        lock.bind(("127.0.0.1", 8098))  # one supervisor at a time
    except OSError:
        print("Провайдер уже працює.")
        return
    HOME.mkdir(parents=True, exist_ok=True)
    if not CONFIG.exists():
        keystore.write_json(CONFIG, DEFAULTS)
    cfg = config()
    log(f"start: tunnel={cfg['tunnel']} keep_awake={cfg['keep_awake']}")
    awake, tunnel, gw = Awake(cfg["keep_awake"]), Tunnel(cfg), None
    py = Path(sys.executable)
    pyw = py.with_name("pythonw.exe") if py.with_name("pythonw.exe").exists() else py
    try:
        while True:
            if not port_open(PORT) and (gw is None or gw.poll() is not None):
                if gw is not None:
                    log(f"gateway stopped (code {gw.returncode}), restarting")
                LOGS.mkdir(parents=True, exist_ok=True)
                gw = subprocess.Popen([str(pyw), "-I", str(HERE / "skynet_provider.py")], creationflags=NO_WINDOW,
                                      stdout=subprocess.DEVNULL, stderr=open(LOGS / "provider.log", "a", encoding="utf-8"))
                time.sleep(2)
            tunnel.tick()
            awake.tick()
            keystore.write_json(STATUS, {"time": keystore.now_iso(), "gateway": port_open(PORT), "tunnel": tunnel.mode,
                                         "url": keystore.read_first(URL_FILE), "awake": bool(awake.on)})
            time.sleep(15)
    finally:
        tunnel.stop()


if __name__ == "__main__":
    main()
