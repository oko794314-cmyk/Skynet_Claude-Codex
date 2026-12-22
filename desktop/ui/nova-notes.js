/* Нотатки: швидкий запис у вибрану папку, пошук і аркушики з тим, що вже записано. Коробка з папками лишається. */
(() => {
  "use strict";
  if (typeof NB === "undefined" || typeof openSheet !== "function") return;
  const esc = (x) => String(x == null ? "" : x).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const text = (f) => String(f.x || "").replace(/<br\s*\/?>/gi, "\n").replace(/<\/(div|p)>/gi, "\n").replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&").trim();
  const COL = ["#f0b487", "#f2d27a", "#a8d8a0", "#97c9ec", "#c9a9ea", "#ee9fb0", "#8ed6cd", "#d9c3a5"];
  let target = 0, query = "";

  function cards(box) {
    const q = query.trim().toLowerCase();
    const list = NB.map((f, i) => ({ f, i, t: text(f) })).filter((n) => (q ? (n.f.t + " " + n.t).toLowerCase().includes(q) : n.t));
    box.innerHTML = list.length ? list.map((n, k) => `<button type="button" class="nn-card" data-nn-open="${n.i}" style="--c:${COL[n.i % COL.length]};--r:${[-1.6, 1.1, -0.6, 1.7][k % 4]}deg;--d:${k * 45}ms"><b>${n.f.s ? "★ " : ""}${esc(n.f.t)}</b><span>${esc(n.t.slice(-140) || "порожньо")}</span></button>`).join("")
      : `<p class="nn-none">${q ? "Нічого не знайдено" : "Тут з'являтимуться аркушики з твоїми записами"}</p>`;
  }
  const chips = (box) => { if (target >= NB.length) target = 0; box.innerHTML = NB.map((f, i) => `<button type="button" data-nn-to="${i}" class="${i === target ? "on" : ""}" style="--c:${COL[i % COL.length]}">${esc(f.t)}</button>`).join(""); };

  function build(host) {
    if (host.querySelector(".nn-top")) return;
    const top = document.createElement("div"); top.className = "nn-top";
    top.innerHTML = `<div class="nn-row"><input class="nn-in" placeholder="Запиши думку і натисни Enter" aria-label="Швидкий запис"><input class="nn-find" type="search" placeholder="Пошук" aria-label="Пошук у нотатках" value="${esc(query)}"></div><div class="nn-chips"></div>`;
    const list = document.createElement("div"); list.className = "nn-list";
    host.prepend(top); host.append(list);
    chips(top.querySelector(".nn-chips")); cards(list);
    for (const part of [top, list]) for (const type of ["pointerdown", "mousedown", "dblclick", "wheel"]) part.addEventListener(type, (e) => e.stopPropagation());
    top.addEventListener("keydown", (e) => {
      e.stopPropagation();
      const el = e.target; if (e.key !== "Enter" || !el.classList.contains("nn-in") || !el.value.trim()) return;
      const f = NB[target], line = el.value.trim();
      const add = esc(line);
      f.x = f.x ? f.x + "\n" + line : line;
      if (f.h) f.h += `<div>${add}</div>`;
      saveNB(); el.value = "";
      // перемалювати вікно нотаток, щоб рядок з'явився і на самій папці в коробці
      try { WINS.forEach((w) => { const t = tabById(w.active); if (t && t.app === "notes") renderWin(w); }); } catch (_) {}
      setTimeout(() => { const next = document.querySelector(".notesHost .nn-in"); if (next) next.focus(); document.querySelector(`.notesHost [data-nn-open="${target}"]`)?.classList.add("new"); }, 30);
      try { if (typeof renderHomeWidgets === "function") renderHomeWidgets(); } catch (_) {}
    });
    top.addEventListener("input", (e) => { if (e.target.classList.contains("nn-find")) { query = e.target.value; cards(list); } });
    top.addEventListener("click", (e) => { e.stopPropagation(); const b = e.target.closest("[data-nn-to]"); if (!b) return; target = +b.dataset.nnTo; chips(top.querySelector(".nn-chips")); top.querySelector(".nn-in").focus(); });
    list.addEventListener("click", (e) => { e.stopPropagation(); const b = e.target.closest("[data-nn-open]"); if (b) openSheet(+b.dataset.nnOpen, host.querySelector(".rfm")); });
    // після редагування аркуша його прибирають з DOM: тоді оновлюємо аркушики
    new MutationObserver((ms) => { if (ms.some((m) => [...m.removedNodes].some((n) => n.classList && n.classList.contains("sheet")))) { chips(top.querySelector(".nn-chips")); cards(list); } }).observe(host, { childList: true });
  }
  let queued = false;
  new MutationObserver(() => { if (queued) return; queued = true; queueMicrotask(() => { queued = false; document.querySelectorAll(".notesHost").forEach(build); }); }).observe(document.body, { childList: true, subtree: true });
  addEventListener("sk-notes", () => document.querySelectorAll(".notesHost .nn-list").forEach(cards));

  const css = document.createElement("style");
  css.textContent = `
.notesHost .nn-top{flex:none;width:min(820px,100%);margin:0 auto;display:flex;flex-direction:column;gap:9px;position:relative;z-index:3}
.nn-row{display:flex;gap:9px}
.notesHost .nn-top input{font:inherit;font-size:14px;color:var(--ink);background:color-mix(in srgb,var(--ink) 6%,transparent);border:1px solid var(--line);border-radius:16px;padding:12px 16px;min-width:0;color-scheme:dark;transition:border-color .2s,background .2s}
.notesHost .nn-top input:focus{outline:0;border-color:var(--acc);background:color-mix(in srgb,var(--acc) 9%,transparent)}
.nn-in{flex:1}.nn-find{width:180px}
.nn-chips{display:flex;gap:6px;flex-wrap:wrap}
.nn-chips button{font:inherit;font-size:12.5px;display:flex;align-items:center;gap:6px;border:0;border-radius:99px;padding:5px 11px;background:color-mix(in srgb,var(--ink) 7%,transparent);color:var(--ink);cursor:pointer;transition:transform .3s cubic-bezier(.3,1.7,.5,1)}
.nn-chips button::before{content:"";width:8px;height:8px;border-radius:50%;background:var(--c)}
.nn-chips button:hover{transform:translateY(-2px)}.nn-chips button.on{background:var(--c);color:#23170f;font-weight:600}.nn-chips button.on::before{background:#23170f}
.notesHost .nn-list{flex:none;width:100%;display:flex;gap:12px;overflow-x:auto;padding:8px 6px 6px;justify-content:safe center;scrollbar-width:thin}
.nn-card{flex:none;width:176px;height:108px;display:flex;flex-direction:column;gap:5px;text-align:left;font:inherit;border:0;border-radius:6px 6px 18px 6px;padding:11px 13px;background:var(--c);color:#2a1d12;cursor:pointer;overflow:hidden;box-shadow:0 8px 18px #0006;rotate:var(--r);transition:rotate .3s,translate .3s cubic-bezier(.3,1.7,.5,1);animation:nn-in .4s var(--d) cubic-bezier(.3,1.6,.5,1) backwards}
.nn-card:hover{rotate:0deg;translate:0 -6px}.nn-card b{font-size:13px}.nn-card span{font-size:12px;line-height:1.35;white-space:pre-line;overflow:hidden}
.nn-card.new{animation:nn-in .5s cubic-bezier(.3,2,.5,1) both}
@keyframes nn-in{from{opacity:0;transform:translateY(-22px) scale(.8)}}
.nn-none{margin:0;color:var(--mut);font-size:13px;padding:14px}
.notesHost .sheet{z-index:5}
@media(max-height:700px){.notesHost .nn-list{display:none}}
@media(prefers-reduced-motion:reduce){.nn-card{animation:none}}`;
  document.head.append(css);
})();
