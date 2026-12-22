/* Акаунт → «Чек»: принтер друкує виписку агента — хто ти, що агент зробив, скільки витрачено токенів і покупки. */
(() => {
  "use strict";
  const esc = (x) => String(x == null ? "" : x).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const n = (v) => Math.round(v || 0).toLocaleString("uk-UA");
  const api = (p) => (window.SkBackend && window.SkBackend.api ? window.SkBackend.api(p) : Promise.reject(new Error("нема ядра")));
  const calm = () => matchMedia("(prefers-reduced-motion:reduce)").matches;

  async function facts() {
    const [u, j] = await Promise.all([api("/account/usage").catch(() => null), api("/agent/journal?limit=200").catch(() => null)]);
    return { u, j };
  }
  function lines(w, d) {
    const S = window.NvStore, p = window.SkAccount ? window.SkAccount.get() : {}, now = new Date(), out = [];
    const row = (a, b) => out.push([a, b]), cut = () => out.push(["-"]), head = (t) => out.push(["#", t]);
    row("Власник", p.name || "без імені"); if (p.user) row("Нікнейм", "@" + p.user);
    row("Картка", "•••• " + w.num); row("Надруковано", now.toLocaleString("uk-UA", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }));
    cut(); head("АГЕНТ");
    if (d.u && d.u.days) {
      const sum = (days) => { let t = 0, r = 0; for (let i = 0; i < days; i++) { const x = new Date(); x.setHours(12); x.setDate(x.getDate() - i); const v = d.u.days[S.day(+x)]; if (v) { t += v.input + v.output; r += v.requests; } } return { t, r }; };
      const today = sum(1), week = sum(7), month = sum(30);
      row("Сьогодні, токенів", n(today.t)); row("За 7 днів", n(week.t)); row("За 30 днів", n(month.t)); row("Запитів за 30 днів", n(month.r));
      const top = (d.u.models || [])[0]; if (top) row("Головна модель", top.model);
    } else row("Токени", "ядро не відповідає");
    if (d.j) { const ok = d.j.filter((x) => x.outcome === "ok").length; row("Дій на комп'ютері", n(d.j.length)); if (d.j.length) row("З них успішно", Math.round((ok / d.j.length) * 100) + "%");
      const by = {}; d.j.forEach((x) => { by[x.tool] = (by[x.tool] || 0) + 1; }); const best = Object.entries(by).sort((a, b) => b[1] - a[1])[0]; if (best) row("Улюблений інструмент", best[0]); }
    cut(); head("ОПЕРАЦІЇ");
    w.log.slice(0, 12).forEach((x) => row(new Date(x.t).toLocaleDateString("uk-UA", { day: "2-digit", month: "2-digit" }) + " " + x.n, (x.a > 0 ? "+" : "−") + n(Math.abs(x.a))));
    cut(); out.push(["!", "ЗАЛИШОК", n(w.balance)]); row("Речей у колекції", w.owned.length + " з " + S.ITEMS.length);
    return out;
  }
  const html = (rows, w) => `<h4>skynet</h4><small>виписка агента</small><hr>` + rows.map((r) => (r[0] === "-" ? "<hr>" : r[0] === "#" ? `<h5>${r[1]}</h5>` : r[0] === "!" ? `<p class="tot"><span>${r[1]}</span><b>${r[2]}</b></p>` : `<p><span>${esc(r[0])}</span><b>${esc(r[1])}</b></p>`)).join("") +
    `<hr><div class="bars">${[...String(w.num + w.code).padEnd(12, "7")].map((c) => { const k = c.charCodeAt(0); return `<i style="width:${1 + (k % 3)}px"></i><i style="width:${1 + ((k >> 2) % 3)}px"></i>`; }).join("")}</div><small>Дякуємо, що працюєш зі Skynet</small>`;
  const text = (rows) => "SKYNET · виписка агента\n" + rows.map((r) => (r[0] === "-" ? "----------------" : r[0] === "#" ? r[1] : r[0] === "!" ? r[1] + ": " + r[2] : r[0] + ": " + r[1])).join("\n");

  window.NvReceipt = (pane, w) => {
    pane._w = w;
    if (pane._nr) return;
    pane._nr = 1;
    pane.innerHTML = `<div class="nr"><div class="nr-printer"><i class="lcd">ГОТОВИЙ</i><u></u><button type="button" class="go">Надрукувати чек</button><b class="slot"></b></div><div class="nr-feed"></div><div class="nr-acts" hidden><button type="button" data-copy>Копіювати</button><button type="button" data-tear>Відірвати</button></div></div>`;
    const feed = pane.querySelector(".nr-feed"), lcd = pane.querySelector(".lcd"), go = pane.querySelector(".go"), acts = pane.querySelector(".nr-acts"), box = pane.querySelector(".nr");
    let rows = [], tick = 0;
    const idle = () => { clearInterval(tick); box.classList.remove("run"); go.disabled = false; lcd.textContent = "ГОТОВИЙ"; };
    go.addEventListener("click", async (e) => {
      e.stopPropagation(); go.disabled = true; lcd.textContent = "РАХУЮ…";
      const d = await facts(), cur = pane._w; rows = lines(cur, d);
      feed.innerHTML = `<div class="nr-paper">${html(rows, cur)}</div>`; acts.hidden = true;
      const paper = feed.firstChild, H = paper.offsetHeight, ms = calm() ? 0 : Math.min(3600, 900 + rows.length * 90);
      box.classList.add("run"); lcd.textContent = "ДРУКУЮ";
      tick = setInterval(() => { try { window.NvMusic && window.NvMusic.fx("click"); } catch (_) {} }, 110);
      feed.animate([{ height: "0px" }, { height: H + 8 + "px" }], { duration: ms, easing: `steps(${Math.max(1, rows.length + 4)})` });
      paper.animate([{ transform: `translateY(${-H}px)` }, { transform: "translateY(0)" }], { duration: ms, easing: `steps(${Math.max(1, rows.length + 4)})` });
      setTimeout(() => { idle(); go.textContent = "Ще раз"; acts.hidden = false; }, ms + 60);
    });
    acts.addEventListener("click", (e) => {
      e.stopPropagation();
      if (e.target.closest("[data-copy]")) navigator.clipboard.writeText(text(rows)).then(() => { lcd.textContent = "СКОПІЙОВАНО"; }, () => { lcd.textContent = "НЕ ВИЙШЛО"; });
      if (e.target.closest("[data-tear]")) { const p = feed.firstChild; if (!p) return; acts.hidden = true; p.animate([{ transform: "none", opacity: 1 }, { transform: "translate(40px,120px) rotate(9deg)", opacity: 0 }], { duration: calm() ? 1 : 650, easing: "cubic-bezier(.5,0,.8,.6)", fill: "forwards" }).onfinish = () => { feed.innerHTML = ""; go.textContent = "Надрукувати чек"; lcd.textContent = "ГОТОВИЙ"; }; }
    });
  };

  const css = document.createElement("style");
  css.textContent = `
.ac-log.on{display:flex;justify-content:center}
.nr{width:min(400px,100%);display:flex;flex-direction:column;align-items:center}
.nr-printer{position:relative;width:100%;display:grid;grid-template-columns:1fr auto auto;gap:12px;align-items:center;padding:18px 20px 30px;border-radius:26px 26px 18px 18px;background:linear-gradient(180deg,#4a4038,#2a231e);box-shadow:inset 0 1px 0 #ffffff30,0 18px 30px -16px #000;z-index:2}
.nr-printer .lcd{font:700 13px/1 Consolas,monospace;font-style:normal;letter-spacing:.14em;color:#9dffb0;background:#12220f;border-radius:8px;padding:10px 12px}
.nr-printer u{width:10px;height:10px;border-radius:50%;background:#56d06a;box-shadow:0 0 8px #56d06a}.nr.run u{background:#ffb13b;box-shadow:0 0 8px #ffb13b;animation:nr-bl .25s steps(1) infinite}@keyframes nr-bl{50%{opacity:.2}}
.nr.run .nr-printer{animation:nr-sh .11s linear infinite}@keyframes nr-sh{50%{translate:.8px 0}}
.nr .go{border:0;border-radius:14px;padding:11px 16px;background:var(--acc);color:#23160d;font:700 13.5px/1 inherit;cursor:pointer;transition:transform .15s}.nr .go:active{transform:scale(.94)}.nr .go:disabled{opacity:.6}
.nr .slot{position:absolute;left:26px;right:26px;bottom:8px;height:9px;border-radius:9px;background:#0d0a08;box-shadow:inset 0 2px 4px #000}
.nr-feed{width:calc(100% - 56px);overflow:hidden;margin-top:-12px;position:relative;z-index:3}
.nr-paper{padding:18px 20px 30px;background:#f6ecda;color:#2b2118;font:12.5px/1.55 Consolas,ui-monospace,monospace;text-align:left;-webkit-mask:conic-gradient(from -45deg at bottom,#0000,#000 1deg 89deg,#0000 90deg) 50%/16px 100%;mask:conic-gradient(from -45deg at bottom,#0000,#000 1deg 89deg,#0000 90deg) 50%/16px 100%}
.nr-paper h4{margin:0;text-align:center;font-size:24px;letter-spacing:.16em}.nr-paper small{display:block;text-align:center;opacity:.7}.nr-paper h5{margin:2px 0;font-size:12.5px;text-align:center;letter-spacing:.2em}
.nr-paper hr{border:0;border-top:1.5px dashed #2b211866;margin:9px 0}.nr-paper p{display:flex;justify-content:space-between;gap:12px;margin:0}.nr-paper p span{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.nr-paper p b{flex:none}
.nr-paper .tot{font-size:17px;font-weight:700}.nr-paper .bars{display:flex;justify-content:center;gap:1.5px;height:38px;margin:6px 0}.nr-paper .bars i{background:#2b2118}
.nr-acts{display:flex;gap:10px;margin-top:14px}.nr-acts[hidden]{display:none}.nr-acts button{border:1px solid var(--line);border-radius:12px;padding:9px 16px;background:color-mix(in srgb,var(--ink) 6%,transparent);color:var(--ink);font:inherit;cursor:pointer}
@media(prefers-reduced-motion:reduce){.nr.run .nr-printer,.nr.run u{animation:none}}`;
  document.head.append(css);
})();
