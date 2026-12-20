r"""Where Skynet's time goes, from the traces the agent writes by itself (skynet/trace.py).

    .venv\Scripts\python.exe scripts\trace_report.py            normal use, last 7 days
    .venv\Scripts\python.exe scripts\trace_report.py --tag bench50 --days 1
    .venv\Scripts\python.exe scripts\trace_report.py --json      the same numbers for a script

Only reads files; starts no model and touches no window."""
from __future__ import annotations

import argparse
import json
import statistics
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from skynet import trace  # noqa: E402


def med(xs: list[float]) -> float:
    return statistics.median(xs) if xs else 0.0


def p90(xs: list[float]) -> float:
    if not xs:
        return 0.0
    xs = sorted(xs)
    return xs[min(len(xs) - 1, int(round(0.9 * (len(xs) - 1))))]


def summarize(recs: list[dict]) -> dict:
    out: dict = {"requests": len(recs), "routes": {}, "share": {}, "local": {}, "slowest": []}
    if not recs:
        return out
    by: dict[str, list[float]] = {}
    for r in recs:
        by.setdefault(r.get("route") or "модель", []).append(r.get("ms", 0) / 1000)
    out["routes"] = {k: {"n": len(v), "median_s": round(med(v), 1), "p90_s": round(p90(v), 1)} for k, v in by.items()}

    total = sum(r.get("ms", 0) for r in recs) or 1
    s = {k: sum((r.get("sum") or {}).get(k, 0) for r in recs) for k in
         ("model_ms", "prefill_ms", "decode_ms", "tools_ms", "approve_ms", "look_ms")}
    llama = s["prefill_ms"] + s["decode_ms"]
    parts = {
        "обробка запиту моделлю (prefill)": s["prefill_ms"],
        "генерація відповіді (decode)": s["decode_ms"],
        "модель: мережа, черга, хмара": max(0, s["model_ms"] - llama),
        "інструменти": s["tools_ms"],
        "огляд екрана після дії": s["look_ms"],
        "чекання дозволу людини": s["approve_ms"],
    }
    parts["інше (пам'ять, журнал, запуск)"] = max(0, total - sum(parts.values()))
    out["share"] = {k: round(100 * v / total, 1) for k, v in parts.items()}

    calls = [m for r in recs for m in r.get("model", []) if m.get("prompt_ms") is not None]
    if calls:
        pn = sum(m.get("prompt_n", 0) for m in calls)
        cn = sum(m.get("cache_n", 0) for m in calls)
        pms = sum(m.get("prompt_ms", 0) for m in calls) or 1
        dn = sum(m.get("predicted_n", 0) for m in calls)
        dms = sum(m.get("predicted_ms", 0) for m in calls) or 1
        img = [m["prompt_ms"] / 1000 for m in calls if m.get("images")]
        txt = [m["prompt_ms"] / 1000 for m in calls if not m.get("images")]
        drafted = sum(m.get("draft_n", 0) for m in calls)
        out["local"] = {
            "calls": len(calls),
            "prefill_tok_s": round(pn / pms * 1000),
            "decode_tok_s": round(dn / dms * 1000, 1),
            "cache_hit_pct": round(100 * cn / ((cn + pn) or 1)),
            "prefill_s_with_image_median": round(med(img), 1),
            "prefill_s_text_median": round(med(txt), 1),
            "calls_with_images": len(img),
        }
        if drafted:
            out["local"]["draft_accept_pct"] = round(100 * sum(m.get("draft_n_accepted", 0) for m in calls) / drafted)
    every = [m for r in recs for m in r.get("model", [])]
    sky_calls = [m for m in every if str(m.get("model", "")).startswith("hands/")]
    if sky_calls:  # Sky 1.0: how often the small Qwen was enough, and why the big one took over
        brain = [m for m in every if str(m.get("model", "")).startswith("local/")]
        why: dict[str, int] = {}
        for m in brain:
            why[m.get("why") or "без Sky"] = why.get(m.get("why") or "без Sky", 0) + 1
        out["sky"] = {"hands": len(sky_calls), "brain": len(brain),
                      "hands_pct": round(100 * len(sky_calls) / ((len(sky_calls) + len(brain)) or 1)),
                      "dropped": sum(1 for m in sky_calls if m.get("dropped")),
                      "hands_median_s": round(med([m.get("ms", 0) / 1000 for m in sky_calls]), 1),
                      "brain_median_s": round(med([m.get("ms", 0) / 1000 for m in brain]), 1), "why": why}
    out["thinking_calls"] = sum(1 for m in every if m.get("thinking") in ("medium", "high"))
    worst = sorted(recs, key=lambda r: r.get("ms", 0), reverse=True)[:5]
    out["slowest"] = [{"s": round(r.get("ms", 0) / 1000, 1), "text": r.get("text", ""), "steps": len(r.get("steps", [])),
                       "model_calls": len(r.get("model", []))} for r in worst]
    return out


def show(s: dict) -> str:
    if not s["requests"]:
        return "Записів ще немає. Попрацюй зі Скайнетом (або запусти bench_skynet50.py) і спробуй знову."
    lines = [f"Запитів: {s['requests']}", "", "Скільки триває (медіана / 9 з 10 швидші за):"]
    for k, v in sorted(s["routes"].items(), key=lambda kv: -kv[1]["n"]):
        lines.append(f"  {k:<16} {v['n']:>4} шт   {v['median_s']:>6.1f} с / {v['p90_s']:>6.1f} с")
    lines += ["", "Куди йде час:"]
    for k, v in sorted(s["share"].items(), key=lambda kv: -kv[1]):
        if v >= 0.5:
            lines.append(f"  {v:5.1f}%  {'█' * int(v // 4):<25} {k}")
    if s["local"]:
        L = s["local"]
        lines += ["", f"Локальна модель ({L['calls']} викликів):",
                  f"  обробка запиту {L['prefill_tok_s']} ток/с, відповідь {L['decode_tok_s']} ток/с, з кешу {L['cache_hit_pct']}%",
                  f"  prefill з картинкою: {L['prefill_s_with_image_median']} с ({L['calls_with_images']} викл.), "
                  f"без картинки: {L['prefill_s_text_median']} с"]
        if "draft_accept_pct" in L:
            lines.append(f"  спекуляція: прийнято {L['draft_accept_pct']}% вгаданих токенів")
    if s.get("sky"):
        k = s["sky"]
        lines += ["", f"Sky 1.0: малий Qwen {k['hands']} викл. ({k['hands_pct']}%, медіана {k['hands_median_s']} с), "
                      f"великий {k['brain']} (медіана {k['brain_median_s']} с), відкинуто відповідей малого: {k['dropped']}",
                  "  чому великий: " + ", ".join(f"{w} {n}" for w, n in sorted(k["why"].items(), key=lambda kv: -kv[1]))]
    lines += ["", "Найдовші:"] + [f"  {x['s']:>6.1f} с  {x['model_calls']} викл. моделі, {x['steps']} кроків  «{x['text']}»"
                                   for x in s["slowest"]]
    return "\n".join(lines)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--days", type=int, default=7)
    ap.add_argument("--tag", default="", help="bench50 = only bench runs; empty = normal use")
    ap.add_argument("--json", action="store_true")
    a = ap.parse_args()
    s = summarize(trace.read(a.days, a.tag))
    print(json.dumps(s, ensure_ascii=False, indent=1) if a.json else show(s))


if __name__ == "__main__":
    main()
