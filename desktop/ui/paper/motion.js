/* Скайнет · рух. Ідеї з бібліотеки 21st.dev, переписані без бібліотек у паперовому стилі:
   Limelight Nav (світлова плашка, що їздить за активним пунктом), Shimmer Button, Spotlight Card,
   плавна поява тексту, друкований плейсхолдер (AI Input), лічильник токенів, Background Paths
   і очі сфери Скайнета, що стежать за курсором. Хто просить менше руху, отримує спокійну версію. */
(() => {
  "use strict";
  const calm = matchMedia("(prefers-reduced-motion:reduce)").matches;
  const fine = matchMedia("(hover:hover) and (pointer:fine)").matches;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];

  /* ---------- Limelight: плашка під активним пунктом меню і нижньої панелі ---------- */
  const lime = { nav: null, tab: null };
  function placeLime(box, key, vertical) {
    if (!box) return;
    const on = $(".on", box);
    let ind = $(".lime", box);
    if (!on) { if (ind) ind.style.opacity = "0"; return; }
    if (!ind) { ind = document.createElement("span"); ind.className = "lime"; ind.setAttribute("aria-hidden", "true"); box.prepend(ind); }
    const r = vertical ? { a: on.offsetTop, s: on.offsetHeight, w: on.offsetWidth } : { a: on.offsetLeft, s: on.offsetWidth, h: on.offsetHeight };
    const from = lime[key];
    const to = vertical ? `translateY(${r.a}px)` : `translateX(${r.a}px)`;
    if (vertical) { ind.style.height = r.s + "px"; ind.style.width = r.w + "px"; } else { ind.style.width = r.s + "px"; ind.style.height = r.h + "px"; ind.style.top = on.offsetTop + "px"; }
    ind.style.opacity = "1";
    if (from && from !== to && !calm) { ind.style.transition = "none"; ind.style.transform = from; void ind.offsetWidth; ind.style.transition = ""; }
    ind.style.transform = to;
    lime[key] = to;
  }
  const relime = () => { placeLime($("#nav"), "nav", true); placeLime($("#tabbar"), "tab", false); };
  ["#nav", "#tabbar"].forEach((s) => { const el = $(s); if (el) new MutationObserver(() => requestAnimationFrame(relime)).observe(el, { childList: true }); });
  addEventListener("resize", () => { lime.nav = lime.tab = null; relime(); });

  /* ---------- Spotlight: м'яке світло за курсором на картках ---------- */
  if (fine) document.addEventListener("pointermove", (e) => {
    const c = e.target.closest && e.target.closest(".qa,.fold,.sug,.task,.set-item,.pal-row,.li,.today-row,.nf-grid");
    if (!c) return;
    const r = c.getBoundingClientRect();
    c.style.setProperty("--mx", (e.clientX - r.left) + "px"); c.style.setProperty("--my", (e.clientY - r.top) + "px");
  }, { passive: true });

  /* ---------- очі сфери дивляться на курсор ---------- */
  if (fine && !calm) {
    let px = innerWidth / 2, py = innerHeight / 2, raf = 0;
    document.addEventListener("pointermove", (e) => { px = e.clientX; py = e.clientY; if (!raf) raf = requestAnimationFrame(look); }, { passive: true });
    function look() {
      raf = 0;
      $$(".orb,.masc").forEach((o) => {
        const r = o.getBoundingClientRect(); if (!r.width) return;
        const dx = px - (r.left + r.width / 2), dy = py - (r.top + r.height / 2), d = Math.hypot(dx, dy) || 1, m = Math.min(1, d / 260) * r.width * 0.07;
        o.style.setProperty("--ex", (dx / d * m).toFixed(1) + "px"); o.style.setProperty("--ey", (dy / d * m).toFixed(1) + "px");
      });
    }
  }

  /* ---------- лічильник токенів: число «докручується» ---------- */
  let tokShown = null, tokBusy = false;
  function tick(pill) {
    if (tokBusy) return;
    const span = $("span", pill); if (!span) return;
    const target = parseInt(span.textContent.replace(/\D/g, ""), 10); if (isNaN(target)) return;
    if (tokShown === null || calm) { tokShown = target; return; }
    if (target === tokShown) return;
    const from = tokShown, t0 = performance.now(), dur = 700; tokShown = target; pill.classList.add("bump");
    const step = (t) => { const k = Math.min(1, (t - t0) / dur), v = Math.round(from + (target - from) * (1 - Math.pow(1 - k, 3)));
      tokBusy = true; const s = $("span", pill); if (s) s.textContent = v.toLocaleString("uk-UA"); tokBusy = false;
      if (k < 1) requestAnimationFrame(step); else setTimeout(() => pill.classList.remove("bump"), 200); };
    requestAnimationFrame(step);
  }
  const pill = $("#tokPill"); if (pill) { new MutationObserver(() => tick(pill)).observe(pill, { childList: true, subtree: true, characterData: true }); setTimeout(() => tick(pill), 50); }

  /* ---------- під час переходу між розділами ---------- */
  function reveal(el) {
    if (!el || calm || el.dataset.rv) return;
    el.dataset.rv = 1;
    const esc1 = (w) => w.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]));
    let i = 0; const out = [];
    el.childNodes.forEach((n) => {
      if (n.nodeType === 3) n.textContent.split(/\s+/).filter(Boolean).forEach((w) => out.push(`<span class="rv" style="--i:${i++}">${esc1(w)}</span>`));
      else if (n.nodeType === 1) out.push(`<span class="rv" style="--i:${i++}">${n.outerHTML}</span>`);
    });
    el.innerHTML = out.join(" ").replace(/ (<span class="rv"[^>]*><em>)/g, " $1");
  }
  const HINTS = ["відкрий YouTube і знайди лофі", "зроби таблицю витрат за грудень", "нагадай о 18:00 про реферат", "запусти робочий протокол", "знайди сеанси в кіно сьогодні"];
  let typer = 0;
  function typePlaceholder(inp) {
    clearTimeout(typer);
    if (!inp || calm) return;
    let h = 0, c = 0, back = false;
    const run = () => {
      if (!inp.isConnected) return;
      if (document.activeElement === inp || inp.value) { inp.placeholder = "Що зробити?"; typer = setTimeout(run, 600); return; }
      const word = HINTS[h];
      if (!back) { c++; inp.placeholder = "Напр.: " + word.slice(0, c) + "▍"; if (c >= word.length) { back = true; typer = setTimeout(run, 1800); return; } typer = setTimeout(run, 45 + Math.random() * 40); }
      else { c -= 2; inp.placeholder = "Напр.: " + word.slice(0, Math.max(0, c)) + "▍"; if (c <= 0) { back = false; c = 0; h = (h + 1) % HINTS.length; typer = setTimeout(run, 300); return; } typer = setTimeout(run, 22); }
    };
    run();
  }
  function paths(host) {
    if (!host || calm || $(".bg-paths", host)) return;
    const svg = `<svg class="bg-paths" viewBox="0 0 600 260" preserveAspectRatio="none" aria-hidden="true">${[0, 1, 2, 3, 4, 5].map((i) =>
      `<path style="--d:${i}" d="M${-40 + i * 10} ${210 - i * 18} C ${140 + i * 12} ${40 + i * 14}, ${300 - i * 8} ${250 - i * 10}, ${640} ${60 + i * 22}"/>`).join("")}</svg>`;
    host.insertAdjacentHTML("afterbegin", svg);
  }
  function onRoute() {
    const t = $("#title"); if (t && !calm) { t.classList.remove("ttl-in"); void t.offsetWidth; t.classList.add("ttl-in"); }
    requestAnimationFrame(() => {
      const hi = $(".hello h2.hi"); if (hi) reveal(hi);
      relime();
    });
  }
  addEventListener("hashchange", () => setTimeout(onRoute, 0));
  addEventListener("load", () => setTimeout(onRoute, 0));
  setTimeout(onRoute, 0);

  /* ---------- галочка: коротка «вибухова» анімація ---------- */
  document.addEventListener("click", (e) => {
    const b = e.target.closest && e.target.closest(".chk");
    if (!b || calm) return;
    const r = b.getBoundingClientRect(), burst = document.createElement("span");
    burst.className = "burst"; burst.style.left = r.left + r.width / 2 + "px"; burst.style.top = r.top + r.height / 2 + "px";
    burst.innerHTML = "<i></i>".repeat(8); document.body.appendChild(burst); setTimeout(() => burst.remove(), 600);
    document.body.classList.add("yay"); clearTimeout(window.__yay); window.__yay = setTimeout(() => document.body.classList.remove("yay"), 1600);
  }, true);
})();
