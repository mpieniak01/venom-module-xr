"""Foreground-only Windows key sampler for the manual Quest Rider panel."""

import ctypes
import json
import queue
import sys
import threading
import time
import tkinter as tk

keys = {32: "Space", 37: "ArrowLeft", 38: "ArrowUp", 39: "ArrowRight", 40: "ArrowDown"}
user = ctypes.windll.user32
messages = queue.SimpleQueue()
active = False
root = tk.Tk()
root.title("Venom XR  ·  Quest 3 USB  →  Rider-Pi")
root.configure(bg="#09182b", padx=25, pady=20)
root.attributes("-topmost", True)


def send(code):
    print(json.dumps({"code": code, "at": time.time_ns() // 1_000_000}), flush=True)


def read_status():
    for line in sys.stdin:
        messages.put(json.loads(line))
    messages.put(None)


def start():
    global active
    if not active:
        begin.configure(state="disabled")
        status.configure(text="Wybudzam Questa…  Puść wszystkie klawisze.")
        root.focus_set()
        active = True
        send("start")


def stop(*_):
    global active
    if active:
        active = False
        send(None)
        status.configure(text="STOP · zamykam sesję")


def tick():
    while not messages.empty():
        msg = messages.get()
        if msg is None:
            root.destroy()
            return
        if isinstance(msg, dict):
            global active
            active = False
            begin.configure(state="normal")
            status.configure(text=msg["end"])
        elif active:
            status.configure(text=msg)
    if active:
        held = [key for key in (*keys, 27, 66, 81) if user.GetAsyncKeyState(key) & 0x8000]
        if (not root.focus_displayof() or len(held) > 1 or (held and held[0] not in keys)):
            stop()
        else:
            send(keys[held[0]] if held else "F13")
    root.after(20, tick)


def label(text, color="#eaf4ff", size=12):
    widget = tk.Label(root, text=text, fg=color, bg="#09182b", font=("Segoe UI", size),
                      justify="left", wraplength=560)
    widget.pack(anchor="w", pady=6)
    return widget


label("Rider-Pi   /   napęd fizyczny", "#ffcb81", 18)
label("Patrz na robota. Tylko na wolnej podłodze i w zasięgu ręki.\n"
      "Po włączeniu podglądu poczekaj na komunikat USB.")
status = label("Gotowy do otwarcia podglądu", "#5ce6cc", 15)
label("1    SPACJA przez 1 s i puść  ·  włącza jazdę\n"
      "2    Po „Gotowy”  ↑ przód   ↓ tył   ← obrót L   → obrót P\n"
      "      Pojedynczo, do 350 ms. Puść i poczekaj na postój.\n"
      "3    B lub Esc  ·  STOP i wyjście")
begin = tk.Button(root, text="Otwórz podgląd Questa", command=start, takefocus=False,
                  font=("Segoe UI", 13), bg="#67e4d7")
begin.pack(fill="x", pady=8)
tk.Button(root, text="STOP   ·   B", command=stop, takefocus=False, bg="#b52243",
          fg="white", font=("Segoe UI", 15, "bold")).pack(fill="x")
root.bind("<Escape>", stop)
root.bind("<FocusOut>", lambda _: root.after_idle(lambda: not root.focus_displayof() and stop()))
root.protocol("WM_DELETE_WINDOW", lambda: (stop(), root.destroy()))
threading.Thread(target=read_status, daemon=True).start()
tick()
root.mainloop()
