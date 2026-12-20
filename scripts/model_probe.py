r"""Raw speed of the local Qwen server: text prefill, cache reuse, decode, and screenshot prefill at several sizes.

Run on the laptop that serves Qwen (fastest, no tunnel):
    python scripts\model_probe.py
or from another PC through the provider, to see what the tunnel adds:
    python scripts\model_probe.py --base https://<address>/v1 --key sk-skynet-...

Polite to a person using Skynet at the same time: before every request it checks that the server is idle and waits
(up to 2 min) if it is busy. About 15 small requests, 1-3 minutes in all. Pictures are drawn here (fake windows with
text), nothing from the real screen is sent. Saves <home>/traces/probe-YYYYMMDD-HHMM.json."""
from __future__ import annotations

import argparse
import base64
import io
import json
import random
import sys
import time
from datetime import datetime
from pathlib import Path

import httpx

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))


def read_key(path: str) -> str:
    try:
        return Path(path).read_text("utf-8").strip()
    except OSError:
        return ""


class Probe:
    def __init__(self, base: str, key: str, model: str):
        self.base, self.model = base.rstrip("/"), model
        self.root = self.base[:-3] if self.base.endswith("/v1") else self.base
        self.h = {"Authorization": f"Bearer {key}"} if key else {}
        self.http = httpx.Client(timeout=300, headers=self.h)

    def busy(self) -> bool | None:
        """True while llama-server is working on someone's request; None when it does not say."""
        for path in ("/slots", "/v1/slots"):
            try:
                r = self.http.get(self.root + path, timeout=5)
                if r.status_code == 200 and isinstance(r.json(), list):
                    return any(s.get("is_processing") for s in r.json())
            except (httpx.HTTPError, ValueError):
                pass
        return None

    def wait_idle(self, limit: float = 120) -> bool:
        end = time.time() + limit
        while time.time() < end:
            b = self.busy()
            if not b:
                return True
            print("   сервер зайнятий (хтось користується Скайнетом), чекаю…", flush=True)
            time.sleep(5)
        return False

    def ask(self, messages: list, max_tokens: int = 16, cache: bool = True) -> dict:
        if not self.wait_idle():
            raise RuntimeError("сервер зайнятий понад 2 хв, зупиняю заміри, щоб не заважати")
        body = {"model": self.model, "messages": messages, "max_tokens": max_tokens, "temperature": 0,
                "stream": False, "cache_prompt": cache, "chat_template_kwargs": {"enable_thinking": False}}
        t0 = time.perf_counter()
        r = self.http.post(self.base + "/chat/completions", json=body)
        wall = (time.perf_counter() - t0) * 1000
        r.raise_for_status()
        j = r.json()
        t = j.get("timings") or {}
        u = j.get("usage") or {}
        return {"wall_ms": round(wall), "prompt_n": t.get("prompt_n", u.get("prompt_tokens")), "cache_n": t.get("cache_n"),
                "prompt_ms": round(t.get("prompt_ms", 0)), "predicted_n": t.get("predicted_n", u.get("completion_tokens")),
                "predicted_ms": round(t.get("predicted_ms", 0)),
                "draft_n": t.get("draft_n"), "draft_n_accepted": t.get("draft_n_accepted")}


def fake_screen(w: int, seed: int) -> str:
    """A window-like picture full of small text: close to what a screenshot costs the model."""
    from PIL import Image, ImageDraw

    h = int(w * 9 / 16)
    rnd = random.Random(seed)
    im = Image.new("RGB", (w, h), (245, 246, 250))
    d = ImageDraw.Draw(im)
    d.rectangle([0, 0, w, 34], fill=(32, 33, 40))
    d.text((12, 10), f"Документ {seed} — Блокнот", fill=(255, 255, 255))
    words = "файл правка вигляд довідка зберегти відкрити пошук налаштування скайнет задача кнопка вікно".split()
    y = 50
    while y < h - 20:
        x = 12
        while x < w - 120:
            word = rnd.choice(words)
            if rnd.random() < 0.08:
                d.rectangle([x - 4, y - 3, x + 90, y + 15], outline=(60, 90, 200), width=2)
            d.text((x, y), word, fill=(20, 20, 20))
            x += 40 + 7 * len(word)
        y += 22
    buf = io.BytesIO()
    im.save(buf, "JPEG", quality=60)
    return "data:image/jpeg;base64," + base64.b64encode(buf.getvalue()).decode()


SYSTEM = ("Ти Скайнет, помічник на ПК. " + "Інструмент: опис, аргументи, правила безпеки. " * 220).strip()


def run(p: Probe, sizes: list[int]) -> dict:
    res: dict = {"time": datetime.now().isoformat(timespec="seconds"), "base": p.base, "busy_api": p.busy() is not None}
    tag = random.randint(0, 10**9)
    print("1/4 короткий текст і відповідь 128 токенів…", flush=True)
    res["short"] = p.ask([{"role": "user", "content": f"[{tag}] Порахуй від 1 до 60 словами."}], max_tokens=128)
    print("2/4 довгий системний промпт (як у Скайнета): холодний, потім з кешу…", flush=True)
    msgs = [{"role": "system", "content": f"[{tag}] " + SYSTEM}, {"role": "user", "content": "привіт"}]
    res["long_cold"] = p.ask(msgs)
    msgs[1]["content"] = "як справи?"
    res["long_cached"] = p.ask(msgs)
    print("3/4 скріншоти різного розміру…", flush=True)
    res["images"] = {}
    for w in sizes:
        img = fake_screen(w, tag + w)
        m = [{"role": "user", "content": [{"type": "image_url", "image_url": {"url": img}},
                                          {"type": "text", "text": "Яка назва вікна? Коротко."}]}]
        res["images"][str(w)] = p.ask(m)
        print(f"   {w}px: {res['images'][str(w)]['prompt_n']} ток, {res['images'][str(w)]['prompt_ms'] / 1000:.1f} с", flush=True)
    print("4/4 повтор того самого скріншота (чи кешується картинка)…", flush=True)
    w = sizes[len(sizes) // 2]
    img = fake_screen(w, tag + w)
    m = [{"role": "user", "content": [{"type": "image_url", "image_url": {"url": img}},
                                      {"type": "text", "text": "Яка назва вікна? Одним словом."}]}]
    res["image_repeat"] = p.ask(m)
    return res


def show(r: dict) -> str:
    def tps(n, ms):
        return f"{(n or 0) / ms * 1000:.0f}" if ms else "?"
    s, lc, lw = r["short"], r["long_cold"], r["long_cached"]
    out = [f"Сервер: {r['base']}",
           f"Відповідь: {tps(s['predicted_n'], s['predicted_ms'])} ток/с (короткий запит, весь час {s['wall_ms'] / 1000:.1f} с)",
           f"Довгий промпт холодний: {lc['prompt_n']} ток за {lc['prompt_ms'] / 1000:.1f} с ({tps(lc['prompt_n'], lc['prompt_ms'])} ток/с)",
           f"Той самий промпт з кешу: обраховано {lw['prompt_n']} ток, з кешу {lw['cache_n']}, {lw['prompt_ms'] / 1000:.1f} с",
           "Скріншоти:"]
    for w, x in r["images"].items():
        out.append(f"  {w:>5}px  {x['prompt_n']:>5} ток  prefill {x['prompt_ms'] / 1000:5.1f} с  весь запит {x['wall_ms'] / 1000:5.1f} с")
    ir = r["image_repeat"]
    out.append(f"Повтор скріншота: обраховано {ir['prompt_n']} ток, з кешу {ir['cache_n']}, {ir['prompt_ms'] / 1000:.1f} с")
    if s.get("draft_n"):
        out.append(f"Спекуляція: прийнято {s['draft_n_accepted']}/{s['draft_n']} вгаданих токенів")
    return "\n".join(out)


def main() -> None:
    try:
        from skynet import config, trace

        cfg, out_dir = config.load(), trace.folder()
    except ImportError:  # copied alone onto the laptop that serves Qwen: no Skynet package there
        cfg, out_dir = {"local_key_file": r"C:\AI\llama-key.txt"}, Path(__file__).resolve().parent
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", default=cfg.get("local_base", "http://127.0.0.1:8080/v1"))
    ap.add_argument("--key", default="")
    ap.add_argument("--model", default="qwen4-35b")
    ap.add_argument("--sizes", default="512,768,1024,1366,1920")
    a = ap.parse_args()
    key = a.key or cfg.get("local_key") or read_key(cfg.get("local_key_file", ""))
    p = Probe(a.base, key, a.model)
    res = run(p, [int(x) for x in a.sizes.split(",")])
    path = out_dir / f"probe-{datetime.now():%Y%m%d-%H%M}.json"
    path.write_text(json.dumps(res, ensure_ascii=False, indent=1), "utf-8")
    print("\n" + show(res) + f"\n\nЗбережено: {path}")


if __name__ == "__main__":
    main()
