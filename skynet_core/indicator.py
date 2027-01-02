"""A small always-on-top bar "Агент керує ПК" with a Stop button. Shown only while the agent works.

tkinter ships with Python on Windows. The window lives in its own thread and polls the control state, so the
agent loop never touches the UI. It is only a view: Stop itself is a flag in control.py (also bound to a hotkey and
POST /stop), which keeps working if this window is missing or hidden. Needs a display.
"""

from __future__ import annotations

import logging
import threading

from .control import CONTROL, Control

log = logging.getLogger(__name__)


def start_indicator(hotkey: str = "", control: Control = CONTROL) -> bool:
    ready = threading.Event()
    ok: list[bool] = []

    def run() -> None:
        try:
            import tkinter as tk

            root = tk.Tk()
        except Exception as e:  # noqa: BLE001 - no tkinter or no display
            log.info("indicator off: %s", e)
            ok.append(False)
            ready.set()
            return
        root.overrideredirect(True)
        root.attributes("-topmost", True)
        root.configure(bg="#10131a")
        frame = tk.Frame(root, bg="#10131a", highlightbackground="#4aa3ff", highlightthickness=2)
        frame.pack()
        label = tk.Label(frame, text="", fg="#e8eefc", bg="#10131a", font=("Segoe UI", 11, "bold"), padx=12, pady=6)
        label.pack(side="left")
        tk.Button(frame, text="СТОП" + (f"  ({hotkey})" if hotkey else ""), command=control.stop, fg="white", bg="#c62828",
                  activebackground="#8e0000", font=("Segoe UI", 10, "bold"), relief="flat", padx=10).pack(side="left", padx=6, pady=4)
        root.withdraw()
        shown = {"v": False}

        def tick() -> None:
            st = control.state()
            want = st["controlling"] or st["stopped"]
            if st["stopped"]:
                label.config(text="Зупинено", fg="#ff8a80")
            else:
                label.config(text="Агент керує ПК", fg="#e8eefc")
            if want and not shown["v"]:
                root.update_idletasks()
                x = (root.winfo_screenwidth() - root.winfo_reqwidth()) // 2
                root.geometry(f"+{x}+8")
                root.deiconify()
                shown["v"] = True
            elif not want and shown["v"]:
                root.withdraw()
                shown["v"] = False
            root.after(150, tick)

        ok.append(True)
        ready.set()
        tick()
        root.mainloop()

    threading.Thread(target=run, name="skynet-indicator", daemon=True).start()
    ready.wait(3)
    return bool(ok and ok[0])
