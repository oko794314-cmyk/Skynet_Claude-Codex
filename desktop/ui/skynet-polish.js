/* Skynet · шар покращень поверх затвердженого дизайну.
   Працює з тим самим станом (ST, save, paint, selectDesk) і нічого не підміняє у вкладках. */
(() => {
  const q = (s, r = document) => r.querySelector(s);
  const qa = (s, r = document) => [...r.querySelectorAll(s)];
  const h = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
  const esc = (x) => String(x).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const svg = (d) => `<svg viewBox="0 0 24 24">${d}</svg>`;
  const pad = (n) => String(n).padStart(2, "0");
  const dkey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const body = document.body;
  window.SkState = () => ST; // острів (окремий фрейм) читає той самий стан

  /* ================= 1. Шторка справа ================= */
  { const sh = h("div"); sh.id = "skSideHandle"; body.append(sh); }
  { const side = q("#side"); if (side) { let n = 11; const r = () => ((n = (n * 9301 + 49297) % 233280) / 233280); const pts = []; for (let i = 0; i <= 64; i++) pts.push(`${(4 + r() * 13).toFixed(1)}px ${((i / 64) * 100).toFixed(2)}%`); side.style.setProperty("--sk-torn", `polygon(100% 0, ${pts.join(", ")}, 100% 100%)`); } }

  /* Кольори стола. Стандартна тепла тема лишається; власний колір стола має справді діяти,
     тому ставимо його поверх теми (вона задана через !important). */
  const root = document.documentElement, VARS = ["--acc", "--bgt", "--bgb", "--m1", "--m2", "--m3", "--surf", "--mut", "--line"];
  function tint() {
    const d = (ST.desks || [])[ST.desk] || {}, set = (k, v) => (v == null ? root.style.removeProperty(k) : root.style.setProperty(k, v, "important"));
    const a = d.acc, b = d.bg;
    set("--acc", a == null ? null : `hsl(${a} 72% 73%)`); if (a == null) root.style.removeProperty("--sk-paper"); else root.style.setProperty("--sk-paper", `hsl(${a} 70% 72%)`); set("--line", a == null ? null : `hsl(${a} 60% 90% / .12)`);
    const m = b == null ? {} : { "--bgt": `hsl(${b} 14% 6%)`, "--bgb": `hsl(${b} 24% 11%)`, "--m1": `hsl(${b} 22% 15%)`, "--m2": `hsl(${b} 20% 10%)`, "--m3": `hsl(${b} 16% 6%)`, "--surf": `hsl(${b} 16% 8.5%)`, "--mut": `hsl(${b} 12% 62%)` };
    ["--bgt", "--bgb", "--m1", "--m2", "--m3", "--surf", "--mut"].forEach((k) => set(k, m[k]));
    set("--sk-bg1", b == null ? null : `hsl(${b} 32% 17%)`); set("--sk-bg2", b == null ? null : `hsl(${b} 22% 8%)`); set("--sk-bg3", b == null ? null : `hsl(${b} 16% 5%)`);
    try { const f = q(".approved-island-frame"); if (f && f.contentDocument) { const r = f.contentDocument.documentElement; VARS.forEach((k) => { const v = root.style.getPropertyValue(k); if (v) r.style.setProperty("--sk" + k.slice(1), v); else r.style.removeProperty("--sk" + k.slice(1)); }); } } catch (_) {}
  }
  { const fr = q(".approved-island-frame"); if (fr) fr.addEventListener("load", () => { try { tint(); } catch (_) {} }); }
  try { const base = paint; paint = function () { const r = base.apply(this, arguments); try { tint(); } catch (_) {} try { ifaceCard(); } catch (_) {} return r; }; tint(); } catch (_) {}

  /* ================= 2. Столи ================= */
  const tag = h("div"); tag.id = "skDeskTag"; body.append(tag);
  let tagT = 0;
  function showDeskTag() {
    tag.innerHTML = `<span class="sk-dots">${ST.desks.map((_, i) => `<i class="${i === ST.desk ? "on" : ""}"></i>`).join("")}</span><span>${esc(ST.desks[ST.desk].n)}</span>`;
    tag.classList.add("on"); clearTimeout(tagT); tagT = setTimeout(() => tag.classList.remove("on"), 1400);
  }
  let deskLock = 0;
  function goDesk(i, dir) {
    const n = ST.desks.length, to = ((i % n) + n) % n;
    if (to === ST.desk) return;
    selectDesk(to, dir);
    body.classList.remove("sk-desk-fwd", "sk-desk-bwd"); void body.offsetWidth;
    body.classList.add(dir > 0 ? "sk-desk-fwd" : "sk-desk-bwd");
    setTimeout(() => body.classList.remove("sk-desk-fwd", "sk-desk-bwd"), 720);
    showDeskTag(); railBadge(); drawDesks();
  }
  // прокрутка на вільному місці столу — наступний / попередній стіл
  addEventListener("wheel", (e) => {
    if (body.classList.contains("sk-full") || desksEl.classList.contains("on")) return;
    const t = e.target;
    if (!(t instanceof Element) || t.closest(".win,.hw,#dock,#skRail,#skPop,#side,.dmodal,#dgal,#skwGal,#skwCtx,#skwBar,#skwDlg,.external-chat-panel,.skw,input,textarea,iframe")) return;
    if (Math.abs(e.deltaY) < 12 || Date.now() < deskLock) return;
    deskLock = Date.now() + 520; goDesk(ST.desk + (e.deltaY > 0 ? 1 : -1), e.deltaY > 0 ? 1 : -1);
  }, { passive: true });

  const DEF_BG = 25, DEF_ACC = 26;
  function wall(i) { const d = ST.desks[i] || {}, own = d.bg != null, bg = own ? d.bg : DEF_BG, s = own ? 26 : 16, ac = d.acc == null ? DEF_ACC : d.acc, f = (l, a) => `hsl(${bg} ${s}% ${l}%${a ? " / " + a : ""})`;
    const top = `<rect width="230" height="140" fill="${f(9)}"/><circle cx="176" cy="34" r="11" fill="hsl(${ac} 72% 73%)"/>`;
    return `<svg viewBox="0 0 230 140" preserveAspectRatio="xMidYMid slice">${top}${(d.bgm || ST.bgMode) === "waves" ? `<path d="M0 84Q30 70 60 84T120 84T180 84T240 84V140H0Z" fill="${f(15)}"/><path d="M0 102Q30 90 60 102T120 102T180 102T240 102V140H0Z" fill="${f(20)}"/><path d="M0 120Q30 110 60 120T120 120T180 120T240 120V140H0Z" fill="${f(26)}"/>` : `<path d="M0 96 36 62 66 88 104 40 146 90 182 64 230 98V140H0Z" fill="${f(15)}"/><path d="M0 116 42 90 76 112 118 82 160 114 200 94 230 112V140H0Z" fill="${f(20)}"/><path d="M0 132 50 116 98 130 146 118 194 132 230 122V140H0Z" fill="${f(26)}"/>`}</svg>`; }
  const BG = [215, 200, 165, 150, 120, 300, 320, 280, 250, 45, 25, 0];
  const ACC = [230, 210, 190, 165, 150, 120, 80, 48, 34, 20, 335, 300];
  const desksEl = h("div"); desksEl.id = "skDesks"; body.append(desksEl);
  const widgetNames = (i) => ((ST.deskWidgets || {})[i] || []).map((w) => { try { return hwName(w); } catch (_) { return w; } });
  const chips = (i) => { const w = widgetNames(i); return w.length ? w.slice(0, 4).map((x) => `<span>${esc(x)}</span>`).join("") + (w.length > 4 ? `<span>+${w.length - 4}</span>` : "") : `<span class="mute">Порожній стіл</span>`; };
  const swatches = (list, key, css) => `<button data-${key}="-1" style="--c:${css[0]}" aria-label="Стандартний" title="Стандартний"></button>` + list.map((c) => `<button data-${key}="${c}" style="--c:${css[1](c)}" aria-label="Колір"></button>`).join("");

  /* свій колір: смуга відтінків із живим попереднім переглядом; значення — той самий відтінок (0–360), що й у готових кольорів */
  const hue = (key, tpl) => {
    const stops = Array.from({ length: 13 }, (_, i) => tpl.replace("H", i * 30)).join(",");
    return `<div class="sk-hue" data-huekey="${key}"><span>Свій колір</span><input type="range" min="0" max="360" step="1" data-hue="${key}" aria-label="Свій колір" style="--track:linear-gradient(90deg,${stops})"><i class="dotc"></i></div>`;
  };
  function buildDesks() {
    const n = ST.desks.length;
    desksEl.innerHTML = `<button class="sk-nav l" data-nav="-1" aria-label="Попередній стіл">‹</button><button class="sk-nav r" data-nav="1" aria-label="Наступний стіл">›</button>
      <div class="sk-sheet"><div class="sk-stage" id="skStage">${ST.desks.map((x, i) => `<div class="sk-desk" data-i="${i}"><div class="pv" data-pv="${i}">${wall(i)}<div class="wchips">${chips(i)}</div>${n > 1 ? `<button class="del" data-del="${i}" aria-label="Прибрати стіл">✕</button>` : ""}</div></div>`).join("")}${n < 5 ? `<div class="sk-desk add" data-add="1"><div class="pv"><span>+</span><small>Новий стіл</small></div></div>` : ""}</div>
      <div class="sk-name"><input id="skName" maxlength="14" aria-label="Назва столу"><div class="sk-dots" id="skDots"></div></div>
      <div class="sk-cfg"><label>Фон</label><div class="sk-seg"><button class="sk-mini" data-bgm="mount">Гори</button><button class="sk-mini" data-bgm="waves">Хвилі</button></div>
        <label>Колір фону</label><div class="sk-cell"><div class="sk-sw" id="skSwBg">${swatches(BG, "bg", ["hsl(25 16% 20%)", (c) => `hsl(${c} 30% 34%)`])}</div>${hue("bg", "hsl(H 30% 34%)")}</div>
        <label>Колір інтерфейсу</label><div class="sk-cell"><div class="sk-sw" id="skSwAcc">${swatches(ACC, "acc", ["hsl(26 77% 73%)", (c) => `hsl(${c} 60% 68%)`])}</div>${hue("acc", "hsl(H 60% 68%)")}</div>
        <div class="sk-end"><button class="sk-mini" data-widget="1">+ Віджет на цей стіл</button><button class="sk-mini on" data-done="1">Готово</button></div></div></div>`;
    refreshDesks(true);
  }
  /* позиції карток у каруселі + стан налаштувань; без перебудови, щоб працювала анімація */
  function refreshDesks(first) {
    const n = ST.desks.length, m = n + (n < 5 ? 1 : 0), cards = qa(".sk-desk", desksEl);
    cards.forEach((c) => {
      const idx = c.dataset.add ? n : +c.dataset.i; let o = idx - ST.desk;
      while (o > m / 2) o -= m; while (o <= -m / 2) o += m;
      const a = Math.abs(o);
      c.style.setProperty("--o", o); c.style.setProperty("--a", a);
      c.style.zIndex = 20 - a * 5; c.style.opacity = a > 2 ? 0 : a > 1 ? 0.45 : 1; c.style.pointerEvents = a > 2 ? "none" : "";
      c.classList.toggle("on", o === 0);
      if (first) c.style.transition = "none";
    });
    if (first) { void desksEl.offsetWidth; cards.forEach((c) => (c.style.transition = "")); }
    const d = ST.desks[ST.desk], nm = q("#skName", desksEl);
    if (nm && document.activeElement !== nm) nm.value = d.n;
    const dots = q("#skDots", desksEl); if (dots) dots.innerHTML = ST.desks.map((_, i) => `<i class="${i === ST.desk ? "on" : ""}"></i>`).join("");
    const bgm = d.bgm || ST.bgMode || "mount";
    qa("[data-bgm]", desksEl).forEach((b) => b.classList.toggle("on", b.dataset.bgm === bgm));
    qa("#skSwBg button", desksEl).forEach((b) => b.classList.toggle("on", +b.dataset.bg === (d.bg == null ? -1 : d.bg)));
    [["bg", d.bg, DEF_BG, "hsl(H 30% 34%)"], ["acc", d.acc, DEF_ACC, "hsl(H 60% 68%)"]].forEach(([k, v, def, tpl]) => {
      const inp = q(`[data-hue="${k}"]`, desksEl); if (!inp) return;
      const val = v == null ? def : v; if (document.activeElement !== inp) inp.value = val;
      const wrap = inp.parentElement; wrap.classList.toggle("on", v != null && !(k === "bg" ? BG : ACC).includes(v));
      wrap.style.setProperty("--cur", tpl.replace("H", inp.value));
    });
    qa("#skSwAcc button", desksEl).forEach((b) => b.classList.toggle("on", +b.dataset.acc === (d.acc == null ? -1 : d.acc)));
  }
  const drawDesks = () => { if (desksEl.classList.contains("on")) refreshDesks(); };
  const openDesks = () => { buildDesks(); desksEl.classList.add("on"); hidePop(true); };
  const closeDesks = () => desksEl.classList.remove("on");
  const applyDesk = () => {
    save(); paint(); try { renderSide(); } catch (_) {}
    const pv = q(`[data-pv="${ST.desk}"] svg`, desksEl); if (pv) pv.outerHTML = wall(ST.desk);
    refreshDesks(); railBadge();
  };
  const step = (k) => goDesk(ST.desk + k, k);

  desksEl.addEventListener("input", (e) => {
    const r = e.target.closest("[data-hue]"); if (!r) return;
    const d = ST.desks[ST.desk]; d[r.dataset.hue] = +r.value; applyDesk();
  });
  desksEl.addEventListener("click", (e) => {
    if (swiped) return;
    const t = e.target;
    if (t === desksEl || t.closest("[data-done]")) return closeDesks();
    const d = ST.desks[ST.desk];
    const nav = t.closest("[data-nav]"); if (nav) return step(+nav.dataset.nav);
    const del = t.closest("[data-del]");
    if (del) {
      const i = +del.dataset.del; if (ST.desks.length <= 1) return;
      if (!confirm(`Прибрати стіл «${ST.desks[i].n}» разом з його віджетами?`)) return;
      ST.desks.splice(i, 1);
      const w = {}, p = {};
      Object.keys(ST.deskWidgets || {}).forEach((k) => { k = +k; if (k !== i) w[k > i ? k - 1 : k] = ST.deskWidgets[k]; });
      Object.keys(ST.dpos || {}).forEach((k) => { if (k[0] !== "d") { p[k] = ST.dpos[k]; return; } const n = +k.slice(1); if (n !== i) p["d" + (n > i ? n - 1 : n)] = ST.dpos[k]; });
      ST.deskWidgets = w; ST.dpos = p; ST.desk = Math.min(ST.desk, ST.desks.length - 1);
      if (ST.skw) { const k = {}; Object.keys(ST.skw).forEach((x) => { x = +x; if (x !== i) k[x > i ? x - 1 : x] = ST.skw[x]; }); ST.skw = k; }
      save(); paint(); renderHomeWidgets(true); buildDesks(); railBadge(); return;
    }
    if (t.closest("[data-add]")) { ST.desks.push({ n: "Стіл " + (ST.desks.length + 1) }); save(); selectDesk(ST.desks.length - 1, 1); showDeskTag(); buildDesks(); railBadge(); const nm = q("#skName", desksEl); if (nm) { nm.focus(); nm.select(); } return; }
    const card = t.closest(".sk-desk[data-i]");
    if (card) { const i = +card.dataset.i; if (i !== ST.desk) goDesk(i, i > ST.desk ? 1 : -1); return; }
    const b = t.closest("button"); if (!b) return;
    if (b.dataset.bgm) { d.bgm = b.dataset.bgm; applyDesk(); }
    else if (b.dataset.bg != null) { d.bg = +b.dataset.bg < 0 ? null : +b.dataset.bg; applyDesk(); }
    else if (b.dataset.acc != null) { d.acc = +b.dataset.acc < 0 ? null : +b.dataset.acc; applyDesk(); }
    else if (b.dataset.widget) { closeDesks(); try { openGallery(); } catch (_) {} }
  });
  desksEl.addEventListener("input", (e) => { if (e.target.id !== "skName") return; ST.desks[ST.desk].n = e.target.value.slice(0, 14) || "Стіл"; save(); railBadge(); });
  desksEl.addEventListener("keydown", (e) => { if (e.key === "Enter" && e.target.matches("input")) e.target.blur(); });
  desksEl.addEventListener("wheel", (e) => { if (Date.now() < deskLock || Math.abs(e.deltaY) < 8) return; deskLock = Date.now() + 420; step(e.deltaY > 0 ? 1 : -1); }, { passive: true });
  // свайп мишею по каруселі
  let swiped = false;
  desksEl.addEventListener("pointerdown", (e) => {
    if (!e.target.closest(".sk-stage") || e.button) return;
    const x0 = e.clientX; swiped = false;
    const up = (u) => { removeEventListener("pointerup", up); const dx = u.clientX - x0; if (Math.abs(dx) > 60) { swiped = true; step(dx < 0 ? 1 : -1); setTimeout(() => (swiped = false), 80); } };
    addEventListener("pointerup", up);
  });
  addEventListener("keydown", (e) => {
    if (e.key === "Escape") { closeDesks(); hidePop(true); }
    if (desksEl.classList.contains("on") && !e.target.matches?.("input")) { if (e.key === "ArrowRight") step(1); if (e.key === "ArrowLeft") step(-1); }
  });

  /* ===== Налаштування → Інтерфейс: кольори поточного стола (як у каруселі столів) ===== */
  const U = () => (window.SkUpdate ? window.SkUpdate.state : {});
  const updText = () => { const u = U(), i = u.info || {}; return u.busy ? (u.msg || "Оновлюю…") : u.err ? u.err : u.available ? (i.switch ? "Гілку злито — є оновлення в main" : "Нових змін: " + i.behind) : (u.msg || (i.current ? "Версія " + i.current + " · " + (i.branch || "") : "Остання версія")); };
  function ifaceCard() {
    const pane = q("#spane-iface"); if (!pane || !pane.offsetParent) return;
    let box = q(".sk-iface", pane);
    if (!box) {
      qa(".setgrid .sg, .interface-study .design-card", pane).forEach((sec) => {
        const t = ((q("h4,h3", sec) || {}).textContent || "").trim();
        if (/^(Тема|Фон|Акцентний колір|Колір фону|Затемнення вікон)$/i.test(t)) sec.classList.add("sk-hidden");
      });
      box = h("section", "design-card sk-iface");
      const host = q(".interface-study", pane) || pane, head = q(".interface-study > h2", pane);
      host.insertBefore(box, head ? head.nextSibling : host.firstChild);
    }
    const d = ST.desks[ST.desk] || {}, ev = (() => { try { return eveEff(); } catch (_) { return !!ST.evening; } })(), bgm = d.bgm || ST.bgMode || "mount";
    const sig = JSON.stringify([d.n, d.bg, d.acc, bgm, ev, ST.idleDim, updText(), U().available, U().busy, window.SkIslandDesk ? window.SkIslandDesk.enabled : 1]);
    if (box.dataset.sig === sig) return;
    box.dataset.sig = sig;
    box.innerHTML = `<h3>Вигляд стола «${esc(d.n || "")}»</h3><p>У кожного стола свої кольори й фон. Інші столи — у каруселі столів.</p>
      <div class="sk-irow"><label>Тема</label><div class="sk-seg"><button class="sk-mini${ev ? "" : " on"}" data-ith="0">Звичайна</button><button class="sk-mini${ev ? " on" : ""}" data-ith="1">Вечірня</button></div></div>
      <div class="sk-irow"><label>Фон</label><div class="sk-seg"><button class="sk-mini${bgm === "mount" ? " on" : ""}" data-ibgm="mount">Гори</button><button class="sk-mini${bgm === "waves" ? " on" : ""}" data-ibgm="waves">Хвилі</button></div></div>
      <div class="sk-irow"><label>Тьмяніти без дії</label><div class="sk-seg">${[[0, "Ніколи"], [10000, "10 с"], [20000, "20 с"], [60000, "1 хв"], [300000, "5 хв"]].map(([v, l]) => `<button class="sk-mini${(ST.idleDim == null ? 20000 : ST.idleDim) === v ? " on" : ""}" data-iidle="${v}">${l}</button>`).join("")}</div></div>
      <div class="sk-irow"><label>Острівець на робочому столі</label><div class="sk-seg"><button class="sk-mini${window.SkIslandDesk && !window.SkIslandDesk.enabled ? "" : " on"}" data-iisl="1">Увімкнено</button><button class="sk-mini${window.SkIslandDesk && !window.SkIslandDesk.enabled ? " on" : ""}" data-iisl="0">Вимкнено</button></div></div>
      <div class="sk-irow"><label>Колір фону</label><div class="sk-sw">${swatches(BG, "bg", ["hsl(25 16% 20%)", (c) => `hsl(${c} 30% 34%)`])}</div></div>
      <div class="sk-irow"><label>Колір інтерфейсу</label><div class="sk-sw">${swatches(ACC, "acc", ["hsl(26 77% 73%)", (c) => `hsl(${c} 60% 68%)`])}</div></div>
      <div class="sk-irow"><label></label><button class="sk-mini" data-idesks>Усі столи…</button></div>
      <div class="sk-irow sk-updrow"><label>Оновлення</label><div class="sk-seg" style="align-items:center;gap:8px"><span class="sk-updst">${esc(updText())}</span><button class="sk-mini" data-iupd="check"${U().busy ? " disabled" : ""}>Перевірити</button>${U().available && !U().busy ? '<button class="sk-mini on" data-iupd="install">Встановити</button>' : ""}</div></div>`;
    qa("[data-bg]", box).forEach((x) => x.classList.toggle("on", +x.dataset.bg === (d.bg == null ? -1 : d.bg)));
    qa("[data-acc]", box).forEach((x) => x.classList.toggle("on", +x.dataset.acc === (d.acc == null ? -1 : d.acc)));
  }
  const box_refresh = () => { const b = q(".sk-iface"); if (b) { b.dataset.sig = ""; ifaceCard(); } };
  document.addEventListener("click", (e) => {
    const t = e.target.closest && e.target.closest(".sk-iface button"); if (!t) return;
    const d = ST.desks[ST.desk], ds = t.dataset;
    if (ds.ith != null) { try { setEvening(ds.ith === "1"); } catch (_) {} }
    else if (ds.iisl != null) { if (window.SkIslandDesk) window.SkIslandDesk.set(ds.iisl === "1"); box_refresh(); }
    else if (ds.ibgm) { d.bgm = ds.ibgm; applyDesk(); }
    else if (ds.iidle != null) { ST.idleDim = +ds.iidle; save(); try { document.querySelectorAll(".win.idle").forEach((w) => w.classList.remove("idle")); } catch (_) {} box_refresh(); }
    else if (ds.bg != null) { d.bg = +ds.bg < 0 ? null : +ds.bg; applyDesk(); }
    else if (ds.acc != null) { d.acc = +ds.acc < 0 ? null : +ds.acc; applyDesk(); }
    else if (ds.iupd) { const u = window.SkUpdate; if (u) (ds.iupd === "install" ? u.install() : u.check(true)); return; }
    else if (ds.idesks != null) { openDesks(); return; }
    ifaceCard();
  });
  { let t = 0; new MutationObserver(() => { if (t) return; t = requestAnimationFrame(() => { t = 0; ifaceCard(); }); }).observe(body, { childList: true, subtree: true, attributes: true, attributeFilter: ["style"] }); }

  /* ================= 3. Бокове меню ================= */
  const ICON = {
    desks: '<rect x="3" y="4" width="18" height="13" rx="2.5"/><path d="M8 21h8M12 17v4"/>',
    weather: '<circle cx="8" cy="9" r="3.2"/><path d="M8 2.8v1.4M2.8 9h1.4M3.9 4.9l1 1M12.1 4.9l-1 1M9 19h8.5a3.5 3.5 0 0 0 .4-7 5 5 0 0 0-9.4 1.3A3 3 0 0 0 9 19z"/>',
    calendar: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M8 3v4M16 3v4M3 10h18"/>',
    news: '<path d="M4 5h13v14H6a2 2 0 0 1-2-2zM17 9h3v8a2 2 0 0 1-2 2M8 9h5M8 13h5M8 16h3"/>',
    music: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="3.2"/><path d="M12 3a9 9 0 0 1 9 9" opacity=".5"/>',
    notes: '<path d="M5 4h11l3 3v13H5z"/><path d="M8 11h8M8 15h5"/>',
    world: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>',
    calc: '<rect x="5" y="3" width="14" height="18" rx="3"/><path d="M8.5 7.5h7M9 12h.01M12 12h.01M15 12h.01M9 16h.01M12 16h.01M15 16h.01"/>',
    actions: '<path d="m13 2-8 12h7l-1 8 8-12h-7z"/>',
    update: '<path d="M12 3v12m0 0-4.5-4.5M12 15l4.5-4.5M5 20h14"/>',
    focus: '<circle cx="12" cy="13" r="7.5"/><path d="M12 9v4l2.5 1.5M9.5 3h5"/>',
    events: '<path d="M6 21V4M6 5h11l-2 3.5 2 3.5H6"/>',
    github: '<circle cx="6" cy="6" r="2.5"/><circle cx="6" cy="18" r="2.5"/><circle cx="18" cy="8" r="2.5"/><path d="M6 8.5v7M18 10.5c0 4-6 3-11 6.5"/>',
    messengers: '<path d="M4 5h16v11H9l-5 4z"/>',
  };
  const TITLE = { desks: "Столи", weather: "Погода", calendar: "Календар", news: "Новини", music: "Музика", notes: "Швидка нотатка", world: "Світовий час і курс", calc: "Калькулятор", actions: "Швидкі дії", update: "Є оновлення", focus: "Фокус-таймер", events: "Важливі події", github: "GitHub-проєкт", messengers: "Месенджери" };
  const DEF = ["desks", "calendar", "events", "news", "music", "world", "focus", "github", "calc", "actions"]; // погода — в острівці й віджеті
  const order = () => { const o = (ST.railOrder || []).filter((x) => DEF.includes(x)); DEF.forEach((x) => { if (!o.includes(x)) o.push(x); }); return o; };
  const rail = h("nav"); rail.id = "skRail"; rail.setAttribute("aria-label", "Швидкий доступ"); body.append(rail);
  const pop = h("aside"); pop.id = "skPop"; body.append(pop);
  let cur = null, popT = 0, hideT = 0;

  function drawRail() {
    const upd = window.SkUpdate && window.SkUpdate.state.available ? '<button data-r="update" class="upd" aria-label="Є оновлення">' + svg(ICON.update) + "</button>" : "";
    rail.innerHTML = order().map((id) => `<button data-r="${id}" aria-label="${TITLE[id]}">${svg(ICON[id])}</button>`).join("") + upd; railBadge();
  }
  /* панель швидкого доступу ховається за лівим краєм і виїжджає, коли підводиш курсор до краю */
  const zone = h("div"); zone.id = "skRailZone"; zone.innerHTML = "<i></i>"; body.append(zone);
  let railHideT = 0, railHeld = 0;
  const railShow = () => { clearTimeout(railHideT); body.classList.add("rail-on"); };
  const railHide = (ms = 650) => {
    clearTimeout(railHideT);
    railHideT = setTimeout(() => {
      if (rail.matches(":hover") || zone.matches(":hover") || pop.matches(":hover") || pop.classList.contains("on") || railHeld || rail.querySelector(".drag")) return railHide(900);
      body.classList.remove("rail-on");
    }, ms);
  };
  addEventListener("pointermove", (e) => { if (e.clientX < 40 && e.clientY > innerHeight * 0.1 && e.clientY < innerHeight * 0.9) railShow(); else if (body.classList.contains("rail-on") && e.clientX > 340) railHide(); }, { passive: true });
  zone.addEventListener("pointerenter", railShow); zone.addEventListener("pointerleave", () => railHide());
  rail.addEventListener("pointerenter", railShow); rail.addEventListener("pointerleave", () => railHide());
  document.addEventListener("click", (e) => { // «хрестик» у режимі вкладки закриває поточну вкладку (і повертає на головну), а не знищує вікно
    const x = e.target.closest && e.target.closest(".win.main .wb [data-act=\"close\"]"); if (!x) return;
    e.stopPropagation(); e.preventDefault();
    const w = WINS.find((m) => m.main); if (!w) return;
    const btn = w.el.querySelector(`[data-close-tab="${w.active}"]`) || w.el.querySelector("[data-close-tab]");
    if (btn) btn.click();
  }, true);
  addEventListener("keydown", (e) => { if (e.altKey && e.key.toLowerCase() === "q") { body.classList.toggle("rail-on"); } });
  /* зміна треку: стара платівка від'їжджає вліво й гасне, нова виїжджає справа й крутиться */
  window.SkDiscSwap = function (oldEl, newEl) {
    try {
      if (!oldEl || !newEl || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
      const host = newEl.parentElement; if (!host) return;
      const ghost = oldEl.cloneNode(true);
      if (getComputedStyle(host).position === "static") host.style.position = "relative";
      Object.assign(ghost.style, { position: "absolute", left: newEl.offsetLeft + "px", top: newEl.offsetTop + "px", width: newEl.offsetWidth + "px", height: newEl.offsetHeight + "px", margin: "0", pointerEvents: "none", zIndex: 3 });
      ghost.classList.add("disc-out"); host.append(ghost); setTimeout(() => ghost.remove(), 700);
      clearTimeout(newEl._di); newEl.classList.remove("disc-in"); void newEl.offsetWidth; newEl.classList.add("disc-in");
      newEl._di = setTimeout(() => newEl.classList.remove("disc-in"), 1050); // після в'їзду клас знімаємо: інакше він назавжди перекриває обертання
    } catch (_) {}
  };
  window.SkRail = { iface: () => { try { box_refresh(); } catch (_) {} }, open: (id) => { railShow(); showPop(id); railHide(4000); }, redraw: () => drawRail(), refill: () => { if (pop.dataset.p === "update" && pop.classList.contains("on")) fill("update"); } };
  function railBadge() {
    const c = q('[data-r="calendar"]', rail); if (c) c.innerHTML = `<span class="num">${new Date().getDate()}</span>${tasksOf(dkey(new Date())).some((t) => !t.done) ? '<i class="badge"></i>' : ""}`;
    const m = q('[data-r="music"]', rail); if (m) { const n = current(), pl = !!(n && n.playing); m.classList.toggle("spin", pl); const b = q(".badge", m); if (pl) { if (!b) m.append(h("i", "badge")); } else if (b) b.remove(); }
  }

  /* --- дані --- */
  const DAILY = "skynet.design.daily-tasks"; // той самий список, що «Задачі на день» у шторці
  const remoteOn = (key) => (window.SkTasks ? window.SkTasks.on(key) : []); // задачі агента з бекенду (до року вперед)
  function localOf(key) {
    if (key === dkey(new Date())) { try { const a = JSON.parse(localStorage.getItem(DAILY) || "[]"); return Array.isArray(a) ? a : []; } catch (_) { return []; } }
    return ((ST.cal || {})[key] || []);
  }
  function tasksOf(key) { return [...localOf(key), ...remoteOn(key).map((t) => ({ text: t.text + (t.time ? " · " + t.time : ""), done: t.done, remote: t.id }))]; }
  function setTasks(key, list) {
    list = list.filter((t) => !t.remote);
    if (key === dkey(new Date())) { localStorage.setItem(DAILY, JSON.stringify(list)); dispatchEvent(new Event("sk-daily")); }
    else { ST.cal = ST.cal || {}; if (list.length) ST.cal[key] = list; else delete ST.cal[key]; save(); }
    railBadge();
  }

  const NEWS_URL = "https://suspilne.media/rss/all.rss"; // Суспільне: відкрита стрічка, дозволяє читання зі сторінки
  const news = { at: 0, items: null, err: false };
  async function loadNews() {
    if (news.items && Date.now() - news.at < 10 * 60e3) return;
    try {
      const r = await fetch(ST.newsUrl || NEWS_URL); if (!r.ok) throw 0;
      const x = new DOMParser().parseFromString(await r.text(), "text/xml");
      news.items = qa("item", x).slice(0, 12).map((it) => ({ t: (q("title", it) || {}).textContent || "", u: (q("link", it) || {}).textContent || "", d: new Date((q("pubDate", it) || {}).textContent || Date.now()) })).filter((n) => n.t && /^https?:/.test(n.u));
      news.at = Date.now(); news.err = false;
    } catch (_) { news.err = true; }
  }
  const ago = (d) => { const m = Math.max(1, Math.round((Date.now() - d) / 60e3)); return m < 60 ? m + " хв тому" : m < 1440 ? Math.round(m / 60) + " год тому" : d.toLocaleDateString("uk-UA", { day: "numeric", month: "short" }); };

  /* ===== Музика: свій плеєр + стан із системи (лише в застосунку Windows) ===== */
  const fmtT = (s) => { s = Math.max(0, Math.floor(s || 0)); return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0"); };
  const sys = { now: null, ok: false, miss: 0 };
  const player = { list: [], i: -1, audio: new Audio(), vol: Math.min(1, Math.max(0, parseFloat(localStorage.getItem("skynet.volume") ?? "0.7") || 0.7)) };
  player.audio.volume = player.vol; player.audio.preload = "metadata";
  const sysCover = { key: "", url: "" };

  /* теги MP3 (ID3v2): назва, виконавець, обкладинка */
  async function readTags(file) {
    const out = {};
    try {
      const buf = await file.slice(0, 3 * 1024 * 1024).arrayBuffer(), v = new DataView(buf), u8 = new Uint8Array(buf);
      if (String.fromCharCode(u8[0], u8[1], u8[2]) !== "ID3") return out;
      const ver = u8[3], size = ((u8[6] & 127) << 21) | ((u8[7] & 127) << 14) | ((u8[8] & 127) << 7) | (u8[9] & 127);
      const idLen = ver === 2 ? 3 : 4, hLen = ver === 2 ? 6 : 10, end = Math.min(10 + size, buf.byteLength);
      const dec = (enc, a) => { try { return new TextDecoder(enc === 1 ? "utf-16" : enc === 2 ? "utf-16be" : enc === 3 ? "utf-8" : "windows-1251").decode(a).replace(/\0+$/g, "").replace(/^﻿/, ""); } catch (_) { return ""; } };
      let p = 10;
      while (p + hLen < end) {
        const id = String.fromCharCode(...u8.slice(p, p + idLen)); if (!/^[A-Z0-9]+$/.test(id)) break;
        let fs; if (ver === 2) fs = (u8[p + 3] << 16) | (u8[p + 4] << 8) | u8[p + 5]; else if (ver === 4) fs = ((u8[p + 4] & 127) << 21) | ((u8[p + 5] & 127) << 14) | ((u8[p + 6] & 127) << 7) | (u8[p + 7] & 127); else fs = v.getUint32(p + 4);
        const d = u8.subarray(p + hLen, p + hLen + fs);
        if (id === "TIT2" || id === "TT2") out.title = dec(d[0], d.subarray(1));
        else if (id === "TPE1" || id === "TP1") out.artist = dec(d[0], d.subarray(1));
        else if (id === "APIC" || id === "PIC") {
          const enc = d[0]; let q2 = 1;
          if (id === "APIC") { while (d[q2] !== 0) q2++; q2++; } else q2 += 3;
          q2++; // тип зображення
          if (enc === 1 || enc === 2) { while (!(d[q2] === 0 && d[q2 + 1] === 0)) q2 += 2; q2 += 2; } else { while (d[q2] !== 0) q2++; q2++; }
          const img = d.subarray(q2); if (img.length > 200) { const mime = img[0] === 0x89 ? "image/png" : "image/jpeg"; out.cover = URL.createObjectURL(new Blob([img], { type: mime })); }
        }
        if (fs <= 0) break; p += hLen + fs;
      }
    } catch (_) {}
    return out;
  }
  async function addFiles(files) {
    const ok = [...files].filter((f) => f.type.startsWith("audio/") || /\.(mp3|m4a|aac|flac|ogg|opus|wav|webm)$/i.test(f.name));
    if (!ok.length) return;
    const start = player.list.length;
    ok.forEach((f) => player.list.push({ title: f.name.replace(/\.[^.]+$/, ""), artist: "", cover: null, url: URL.createObjectURL(f) }));
    if (player.i < 0 || player.audio.paused) playIdx(start);
    paintPlayer();
    ok.forEach(async (f, k) => { const t = await readTags(f), it = player.list[start + k]; if (!it) return; if (t.title) it.title = t.title; if (t.artist) it.artist = t.artist; if (t.cover) it.cover = t.cover; paintPlayer(); postIsland(); });
  }
  function playIdx(i) {
    if (!player.list.length) return;
    player.i = (i + player.list.length) % player.list.length;
    player.audio.src = player.list[player.i].url; player.audio.play().catch(() => {}); paintPlayer(); postIsland();
  }
  const current = () => {
    const localPlaying = player.i >= 0 && !player.audio.paused && !player.audio.ended;
    if (!localPlaying && sys.ok && sys.now && sys.now.title) {
      const n = sys.now, dt = n.playing ? (Date.now() - n.at) / 1000 : 0;
      return { ...n, src: "system", position: Math.min(n.duration || Infinity, n.position + dt) };
    }
    const it = player.list[player.i]; if (!it) return null;
    const a = player.audio; return { src: "local", title: it.title, artist: it.artist, cover: it.cover, playing: !a.paused && !a.ended, position: a.currentTime || 0, duration: isFinite(a.duration) ? a.duration : 0, volume: a.volume };
  };
  async function mediaCtl(action, value) {
    const n = current();
    if (n && n.src === "system") {
      const call = (p, o) => window.SkBackend.api(p, o);
      if (["toggle", "play", "pause"].includes(action)) { // миттєва реакція: стан підтверджується наступним опитуванням, а не повертається «назад»
        const want = action === "play" ? true : action === "pause" ? false : !n.playing;
        sys.expect = { playing: want, until: Date.now() + 2500 };
        if (sys.now) { sys.now.playing = want; sys.now.position = n.position; sys.now.at = Date.now(); }
        paintPlayer(); railBadge(); postIsland();
      }
      try {
        if (action === "seek") await call("/system/media-seek", { method: "POST", body: JSON.stringify({ position_s: Math.max(0, value * (n.duration || 0)) }) });
        else if (action === "volume") { const v = await call("/system/volume", { method: "PUT", body: JSON.stringify({ level: value, muted: value <= 0.001 }) }); sys.volume = v.muted ? 0 : v.level; }
        else if (["toggle", "play", "pause", "next", "prev"].includes(action)) await call("/system/media/" + action, { method: "POST" });
      } catch (e) { sys.expect = null; try { toast(e.message); } catch (_) {} }
      setTimeout(pollMedia, 200); setTimeout(pollMedia, 900); return;
    }
    const a = player.audio;
    if (action === "toggle") { if (player.i < 0) return; if (a.paused) a.play().catch(() => {}); else a.pause(); }
    else if (action === "next") playIdx(player.i + 1);
    else if (action === "prev") { if (a.currentTime > 3) a.currentTime = 0; else playIdx(player.i - 1); }
    else if (action === "seek") { if (isFinite(a.duration)) a.currentTime = value * a.duration; }
    else if (action === "volume") { a.volume = Math.min(1, Math.max(0, value)); player.vol = a.volume; try { localStorage.setItem("skynet.volume", String(a.volume)); } catch (_) {} }
    paintPlayer(); postIsland();
  }
  ["play", "pause", "ended", "loadedmetadata"].forEach((ev) => player.audio.addEventListener(ev, () => { if (ev === "ended") playIdx(player.i + 1); paintPlayer(); railBadge(); postIsland(); }));
  let mediaBusy = false;
  async function pollMedia() {
    if (mediaBusy) return; mediaBusy = true;
    try { await pollMediaOnce(); } finally { mediaBusy = false; }
  }
  async function pollMediaOnce() {
    if (!window.SkBackend) return;
    try {
      const n = await window.SkBackend.api("/system/media");
      if (n) {
        const key = [n.title, n.artist, n.app].join("|");
        if (sysCover.key !== key) {
          sysCover.key = key; sysCover.tries = 0; sysCover.since = Date.now(); sysCover.next = 0;
          if (sysCover.url) URL.revokeObjectURL(sysCover.url);
          sysCover.url = "";
        }
        // браузер віддає обкладинку із запізненням — пробуємо ще кілька разів, а не лише раз на трек
        const now = Date.now();
        if (!sysCover.url && now >= (sysCover.next || 0) && (n.has_cover || now - sysCover.since < 8000) && now - sysCover.since < 120e3) {
          sysCover.next = now + 2500; // браузер віддає обкладинку із запізненням — пробуємо кожні 2,5 с, поки не з'явиться
          try { sysCover.url = URL.createObjectURL(await window.SkBackend.blob("/system/media-cover")); } catch (_) {}
        }
        sys.now = { title: n.title, artist: n.artist, app: n.app, playing: n.playing, position: n.position_s, duration: n.duration_s, cover: sysCover.url, volume: sys.volume, at: Date.now() };
        if (sys.expect) { if (Date.now() < sys.expect.until && n.playing !== sys.expect.playing) sys.now.playing = sys.expect.playing; else sys.expect = null; }
        sys.miss = 0;
      } else if (++sys.miss >= 3) sys.now = null; // поодинокий порожній відгук не гасить віджет
      sys.ok = true;
      try { sys.vt = (sys.vt || 0) + 1; if (sys.vt % 5 !== 1 && sys.volume != null) throw 0; const v = await window.SkBackend.api("/system/volume"); sys.volume = v.muted ? 0 : v.level; if (sys.now) sys.now.volume = sys.volume; } catch (_) {}
      sys.err = "";
    } catch (e) { sys.err = (e && e.code === "unavailable" && e.message) || ""; if (++sys.miss >= 3) { sys.ok = false; sys.now = null; } }
    railBadge(); paintPlayer(); postIsland();
  }
  function postIsland() {
    try { const f = q(".approved-island-frame"), n = current(); if (f) f.classList.toggle("sk-islwave", !!(n && n.title && n.playing)); if (f && f.contentWindow) f.contentWindow.postMessage({ type: "skynet-media", now: n, ok: !!n || sys.ok }, location.origin); } catch (_) {}
  }
  window.SkMedia = { current, control: mediaCtl, addFiles, get error() { return sys.err || ""; } };
  addEventListener("message", (e) => { if (e.origin === location.origin && e.data && e.data.type === "skynet-media-control") mediaCtl(e.data.action); });
  setInterval(() => { if (!document.hidden) pollMedia(); }, 2500); setTimeout(pollMedia, 150); addEventListener("focus", pollMedia); document.addEventListener("visibilitychange", () => { if (!document.hidden) pollMedia(); });
  setInterval(() => { if (player.i >= 0 && !player.audio.paused) { paintPlayer(); } }, 500);
  setInterval(() => { if (player.i >= 0 && !player.audio.paused) postIsland(); }, 1500);
  const audioIn = h("input"); audioIn.type = "file"; audioIn.accept = "audio/*"; audioIn.multiple = true; audioIn.hidden = true; body.append(audioIn);
  audioIn.addEventListener("change", () => { addFiles(audioIn.files); audioIn.value = ""; });
  let seeking = false;

  function playerHTML() {
    const eq = Array.from({ length: 30 }, (_, i) => { const r = Math.abs(Math.sin(i * 12.9898) * 43758.5453) % 1; return `<i style="--m:${(0.3 + r * 0.7).toFixed(2)};animation-duration:${(0.7 + ((i * 7) % 10) / 9).toFixed(2)}s;animation-delay:${(-r * 1.4).toFixed(2)}s"></i>`; }).join("");
    return `<div class="sk-eq" aria-hidden="true">${eq}</div><div class="sk-deck"><div class="sk-disc"><div class="sk-vinyl"><div class="label"></div></div><div class="sheen"></div></div>
      <svg class="sk-arm" viewBox="0 0 60 150" aria-hidden="true"><circle cx="44" cy="16" r="10"/><path d="M44 16 L44 100 L20 134"/><rect x="10" y="128" width="20" height="12" rx="3"/></svg></div>
      <div class="sk-track"><div><b data-t></b><span data-a></span></div></div>
      <div class="sk-seek"><span data-cur>0:00</span><input class="sk-range" type="range" data-seek min="0" max="1000" value="0" aria-label="Перемотка"><span data-dur>0:00</span></div>
      <div class="sk-ctl2"><div class="sk-vol"><button data-m="mute" aria-label="Гучність"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9v6h4l5 4V5L8 9z"/><path data-w d="M16 9a4 4 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11"/></svg></button><input class="sk-range" type="range" data-vol min="0" max="100" aria-label="Гучність"></div>
        <div class="sk-btns"><button data-m="prev" aria-label="Попередній">${svg('<path d="M7 5v14M19 5l-9 7 9 7z"/>')}</button><button class="main" data-m="toggle" aria-label="Грати або пауза"></button><button data-m="next" aria-label="Наступний">${svg('<path d="M17 5v14M5 5l9 7-9 7z"/>')}</button></div></div>
      <div class="sk-list"></div>
      <button class="sk-mini sk-add" data-addmusic="1">+ Додати музику</button>`;
  }
  const setRange = (el, frac) => { el.style.setProperty("--v", Math.round(frac * 100) + "%"); };
  function paintPlayer() {
    const box = q("#skMusic", pop); if (!box) return;
    if (!box.dataset.built) { box.dataset.built = "1"; box.innerHTML = playerHTML(); }
    const n = current(), on = !!n, playing = !!(n && n.playing);
    const vin = q(".sk-vinyl", box), lab = q(".label", box), deck = q(".sk-deck", box);
    const trackKey = n ? n.title + "|" + n.artist : "";
    if (box.dataset.track !== undefined && box.dataset.track !== trackKey && trackKey && box.dataset.track) {
      const old = vin.cloneNode(true); old.style.backgroundImage = ""; const ol = q(".label", old); if (ol) ol.style.backgroundImage = lab.dataset.c || "";
      window.SkDiscSwap(old, vin);
    }
    box.dataset.track = trackKey;
    vin.classList.toggle("play", playing); deck.classList.toggle("play", playing); box.classList.toggle("playing", playing);
    const cov = n && n.cover ? `url("${String(n.cover).replace(/"/g, "%22")}")` : "";
    if (lab.dataset.c !== cov) { lab.dataset.c = cov; lab.style.backgroundImage = cov; }
    q("[data-t]", box).textContent = on ? n.title : "Нічого не грає";
    q("[data-a]", box).textContent = on ? (n.artist || (n.src === "system" ? n.app || "Система" : "Мій плеєр")) : "Додай музику з комп’ютера";
    const main = q(".main", box), ic = playing ? '<path d="M6 5h4v14H6zM14 5h4v14h-4z"/>' : '<path d="M8 5l11 7-11 7z"/>';
    if (main.dataset.i !== (playing ? "p" : "s")) { main.dataset.i = playing ? "p" : "s"; main.innerHTML = svg(ic); }
    const sk = q("[data-seek]", box), dur = on ? n.duration : 0;
    if (!seeking) { const f = dur ? n.position / dur : 0; sk.value = Math.round(f * 1000); setRange(sk, f); }
    q("[data-cur]", box).textContent = on ? fmtT(n.position) : "0:00"; q("[data-dur]", box).textContent = dur ? fmtT(dur) : "0:00";
    const vo = q("[data-vol]", box), vv = on && n.volume != null ? n.volume : player.vol;
    if (document.activeElement !== vo) { vo.value = Math.round(vv * 100); setRange(vo, vv); }
    q("[data-w]", box).style.opacity = vv < 0.01 ? 0 : 1;
    const sig = player.list.map((x) => x.title + "|" + x.artist).join("§") + "#" + player.i;
    const list = q(".sk-list", box);
    if (list.dataset.s !== sig) {
      list.dataset.s = sig;
      list.innerHTML = player.list.map((x, i) => `<button class="sk-row${i === player.i ? " on" : ""}" data-pl="${i}"><span class="nm">${esc(x.title)}</span><small>${esc(x.artist || "")}</small></button>`).join("");
      list.style.display = player.list.length ? "" : "none";
    }
  }
  /* бігунки: перемотка та гучність */
  pop.addEventListener("input", (e) => {
    const t = e.target;
    if (t.matches("[data-seek]")) { seeking = true; setRange(t, t.value / 1000); const n = current(); if (n && n.duration) q("[data-cur]", pop).textContent = fmtT((t.value / 1000) * n.duration); }
    if (t.matches("[data-vol]")) { setRange(t, t.value / 100); mediaCtl("volume", t.value / 100); }
  });
  pop.addEventListener("change", (e) => { if (e.target.matches("[data-seek]")) { mediaCtl("seek", e.target.value / 1000); seeking = false; } });
  pop.addEventListener("click", (e) => {
    const b = e.target.closest("[data-addmusic],[data-pl],[data-m=mute]"); if (!b) return;
    if (b.dataset.addmusic) audioIn.click();
    else if (b.dataset.pl != null) playIdx(+b.dataset.pl);
    else if (b.dataset.m === "mute") { const n = current(), v = n && n.volume != null ? n.volume : player.vol; if (v > 0) { player._v = v; mediaCtl("volume", 0); } else mediaCtl("volume", player._v || 0.7); }
  });
  ["dragover", "dragenter"].forEach((ev) => pop.addEventListener(ev, (e) => { if (cur === "music") { e.preventDefault(); pop.classList.add("drop"); } }));
  pop.addEventListener("dragleave", () => pop.classList.remove("drop"));
  pop.addEventListener("drop", (e) => { if (cur !== "music") return; e.preventDefault(); pop.classList.remove("drop"); addFiles(e.dataTransfer.files); });

  /* --- вміст міні-вікон --- */
  let calMonth = new Date(), calSel = dkey(new Date());
  const PANE = {
    desks() {
      return `<div class="sk-h"><b>Столи</b><button class="sk-mini" data-a="desks">Налаштувати</button></div>` +
        ST.desks.map((d, i) => `<button class="sk-mini${i === ST.desk ? " on" : ""}" data-desk="${i}" style="display:flex;width:100%;height:38px;align-items:center;margin-top:6px;animation:skPane .3s var(--sk-ease) ${i * 35}ms both">${esc(d.n)}</button>`).join("");
    },
    weather() {
      const city = ST.wcity || "vas", c = (ST.wxcache || {})[city];
      const head = `<div class="sk-h"><b>Погода</b>${[["vas", "Васильків"], ["kyiv", "Київ"]].map(([k, n]) => `<button class="sk-mini${city === k ? " on" : ""}" data-city="${k}">${n}</button>`).join("")}</div>`;
      if (!c) return head + `<div class="sk-empty">Немає зв’язку з сервісом погоди</div>`;
      return head + `<div class="sk-wx-now"><span class="t">${esc(c.t)}</span><span class="d"><b>${esc(c.d)}</b><span>вітер ${c.w ?? "—"} км/год · вологість ${c.h ?? "—"}%</span></span></div>` +
        `<div class="sk-wx-days">${(c.fc || []).map((f) => `<div><small>${esc(f[0])}</small><i>${f[2]}</i><b>${f[1]}°</b></div>`).join("")}</div>`;
    },
    calendar() {
      const y = calMonth.getFullYear(), m = calMonth.getMonth(), days = new Date(y, m + 1, 0).getDate(), first = (new Date(y, m, 1).getDay() + 6) % 7, today = dkey(new Date());
      let g = ["пн", "вт", "ср", "чт", "пт", "сб", "нд"].map((w) => `<span class="wd">${w}</span>`).join("") + "<span></span>".repeat(first);
      for (let d = 1; d <= days; d++) { const k = `${y}-${pad(m + 1)}-${pad(d)}`; g += `<span data-d="${k}" class="${k === today ? "today " : ""}${k === calSel ? "sel " : ""}${tasksOf(k).length ? "has" : ""}">${d}</span>`; }
      const list = tasksOf(calSel), sd = new Date(calSel + "T12:00:00");
      return `<div class="sk-h"><b>${calMonth.toLocaleDateString("uk-UA", { month: "long", year: "numeric" })}</b><button class="sk-mini" data-mon="-1" aria-label="Попередній місяць">‹</button><button class="sk-mini" data-mon="1" aria-label="Наступний місяць">›</button></div><div class="sk-cal">${g}</div>` +
        `<div class="sk-tasks"><div class="sk-h" style="margin-bottom:6px"><b>${calSel === today ? "Сьогодні" : sd.toLocaleDateString("uk-UA", { day: "numeric", month: "long" })}</b></div>${list.map((t, i) => `<div class="sk-task${t.done ? " done" : ""}"><button class="ck" data-ck="${i}" aria-label="Виконано"></button><span>${esc(t.text)}</span><button class="rm" data-rm="${i}" aria-label="Видалити">×</button></div>`).join("") || `<div class="sk-empty" style="padding:8px 0">Задач немає</div>`}</div><input class="sk-in" data-new="1" placeholder="Нова задача, Enter" maxlength="80">`;
    },
    news() {
      const head = `<div class="sk-h"><b>Новини · Суспільне</b></div>`;
      if (news.err && !news.items) return head + `<div class="sk-empty">Не вдалося завантажити новини.<br>Перевір з’єднання.</div>`;
      if (!news.items) return head + `<div class="sk-empty">Завантажую…</div>`;
      return head + `<div class="sk-news">${news.items.map((n, i) => `<a href="${esc(n.u)}" target="_blank" rel="noopener noreferrer" style="animation-delay:${Math.min(i, 8) * 30}ms">${esc(n.t)}<small>${ago(n.d)}</small></a>`).join("")}</div>`;
    },
    music() { return `<div class="sk-h"><b>Музика</b></div><div id="skMusic"></div>`; },
    update() { return window.SkUpdate ? window.SkUpdate.html() : ""; },
  };
  /* ===== Додаткові міні-вікна: нотатка, світовий час і курс, калькулятор, швидкі дії ===== */
  const LS = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch (_) { return d; } };
  const LSset = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (_) {} };
  const ZONES = [["Київ", "Europe/Kyiv"], ["Лондон", "Europe/London"], ["Нью-Йорк", "America/New_York"], ["Токіо", "Asia/Tokyo"]];
  const rates = { at: 0, items: LS("skynet.rates", { items: [] }).items || [], err: false };
  async function loadRates(force) {
    if (!force && rates.items.length && Date.now() - rates.at < 30 * 60e3) return;
    try {
      const r = await fetch("https://bank.gov.ua/NBUStatService/v1/statdirectory/exchange?json"); if (!r.ok) throw 0;
      const all = await r.json(); rates.items = ["USD", "EUR", "PLN", "GBP"].map((c) => all.find((x) => x.cc === c)).filter(Boolean).map((x) => ({ cc: x.cc, rate: x.rate, date: x.exchangedate }));
      rates.at = Date.now(); rates.err = false; LSset("skynet.rates", { items: rates.items });
    } catch (_) { rates.err = true; }
    if (cur === "world") paintRates();
  }
  function paintRates() {
    const box = q("#skRates", pop); if (!box) return;
    if (!rates.items.length) { box.innerHTML = `<div class="sk-empty" style="padding:8px 0">${rates.err ? "Не вдалося отримати курс" : "Завантажую…"}</div>`; return; }
    box.innerHTML = rates.items.map((x) => `<div><small>${x.cc}</small><b>${x.rate.toFixed(2)} ₴</b></div>`).join("") + `<small class="mute full">Офіційний курс НБУ на ${esc(rates.items[0].date)}</small>`;
  }
  function tickWorld() {
    const now = new Date(), here = now.toLocaleDateString("en-CA");
    qa("[data-tz]", pop).forEach((e) => {
      const tz = e.dataset.tz; e.textContent = now.toLocaleTimeString("uk-UA", { timeZone: tz, hour: "2-digit", minute: "2-digit" });
      const d = now.toLocaleDateString("en-CA", { timeZone: tz }), s = q(`[data-off="${tz}"]`, pop);
      if (s) s.textContent = d === here ? "сьогодні" : d > here ? "завтра" : "вчора";
    });
  }
  setInterval(() => { if (cur === "world" && pop.classList.contains("on")) tickWorld(); }, 1000);

  const QN = "skynet.quick-notes", QD = "skynet.quick-draft";
  const quickNotes = () => LS(QN, []);
  const drawQuick = () => { const box = q("#skQ", pop); if (!box) return; const L = quickNotes(); box.innerHTML = L.length ? L.slice(0, 8).map((n, i) => `<div class="sk-q"><span>${esc(n.text)}</span><small>${new Date(n.t).toLocaleString("uk-UA", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</small><button data-qrm="${i}" aria-label="Видалити">×</button></div>`).join("") : `<div class="sk-empty" style="padding:10px 0">Збережених нотаток ще немає</div>`; };
  function saveQuick() { const ta = q("[data-qn]", pop); if (!ta || !ta.value.trim()) return; const L = quickNotes(); L.unshift({ text: ta.value.trim(), t: Date.now() }); LSset(QN, L.slice(0, 50)); ta.value = ""; localStorage.removeItem(QD); drawQuick(); }

  const CH = "skynet.calc-history";
  function calcEval(s) {
    let e = String(s).replace(/,/g, ".").replace(/\^/g, "**").replace(/×/g, "*").replace(/÷/g, "/").replace(/(\d+(?:\.\d+)?)\s*%/g, "($1/100)");
    if (!e.trim() || !/^[\d+\-*/().\s]+$/.test(e) || /[+\-*/]\s*$/.test(e)) return null;
    try { const v = Function('"use strict";return (' + e + ")")(); return typeof v === "number" && isFinite(v) ? +v.toPrecision(12) : null; } catch (_) { return null; }
  }
  const drawCalcHist = () => { const box = q("#skCH", pop); if (!box) return; box.innerHTML = LS(CH, []).slice(0, 5).map((x) => `<button class="sk-hrow" data-ch="${esc(String(x.r))}"><span>${esc(x.e)}</span><b>= ${esc(String(x.r))}</b></button>`).join(""); };

  Object.assign(PANE, {
    notes() { return `<div class="sk-h"><b>Швидка нотатка</b></div><textarea class="sk-in sk-ta" data-qn placeholder="Думка, ідея, список…" maxlength="2000">${esc(localStorage.getItem(QD) || "")}</textarea><div class="sk-row2"><small class="mute">Ctrl+Enter — зберегти</small><button class="sk-mini on" data-qsave="1">Зберегти</button></div><div class="sk-qlist" id="skQ"></div>`; },
    world() { return `<div class="sk-h"><b>Світовий час</b></div>${ZONES.map(([n, tz]) => `<div class="sk-clk"><span>${n}</span><small data-off="${tz}"></small><b data-tz="${tz}">--:--</b></div>`).join("")}<div class="sk-h" style="margin-top:16px"><b>Курс НБУ</b><button class="sk-mini" data-rates="1" aria-label="Оновити">↻</button></div><div class="sk-rates" id="skRates"></div>`; },
    calc() { return `<div class="sk-h"><b>Калькулятор</b></div><input class="sk-in sk-calc" data-calc placeholder="2+2*5, 15%, (12-3)/4…" autocomplete="off" spellcheck="false"><div class="sk-res" data-res>&nbsp;</div><div class="sk-hist" id="skCH"></div>`; },
    actions() {
      const ev = (() => { try { return eveEff(); } catch (_) { return false; } })();
      const i = (d) => svg(d);
      return `<div class="sk-h"><b>Швидкі дії</b></div><div class="sk-acts">
        <button data-act="chat">${i('<path d="M4 5h16v11H9l-5 4z"/>')}Новий чат</button>
        <button data-act="evening" class="${ev ? "on" : ""}">${i('<path d="M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5z"/>')}Вечірній режим</button>
        <button data-act="show">${i('<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8"/>')}Показати стіл</button>
        <button data-act="fs">${i('<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>')}На весь екран</button>
        <button data-act="desk">${i('<path d="M12 5v14M5 12h14"/>')}Новий стіл</button></div>`;
    },
  });

  /* Робочі панелі (GitHub, події, фокус, месенджери): вміст малює skynet-widgets-work.js — той самий, що у віджетах столу */
  const WORK = { focus: ["Фокус-таймер", "focus"], events: ["Важливі події", "events"], github: ["GitHub-проєкт", "gh"], messengers: ["Месенджери", "messengers"] };
  Object.keys(WORK).forEach((id) => { PANE[id] = () => `<div class="sk-h"><b>${WORK[id][0]}</b></div><div class="skw-b" data-wkhost style="min-height:90px"></div>`; });
  const mountWork = (id) => { const host = q("[data-wkhost]", pop); if (host && window.SkWork) window.SkWork.mount(host, WORK[id][1]); else if (host) host.innerHTML = '<div class="sk-empty">Панель ще завантажується…</div>'; };

  pop.addEventListener("click", (e) => {
    const t = e.target.closest("[data-qsave],[data-qrm],[data-rates],[data-ch],[data-act]"); if (!t) return; const d = t.dataset;
    if (d.qsave) return saveQuick();
    if (d.qrm != null) { const L = quickNotes(); L.splice(+d.qrm, 1); LSset(QN, L); return drawQuick(); }
    if (d.rates) { rates.at = 0; paintRates(); return loadRates(true); }
    if (d.ch != null) { const i = q("[data-calc]", pop); if (i) { i.value = d.ch; i.dispatchEvent(new Event("input")); i.focus(); } return; }
    const a = d.act;
    if (a === "chat") { hidePop(true); openApp("chat"); setTimeout(() => { const b = q(".win [data-newchat]"); if (b) b.click(); }, 160); }
    else if (a === "evening") { try { setEvening(!eveEff()); } catch (_) {} fill("actions"); }
    else if (a === "show") { hidePop(true); WINS.forEach((w) => { if (w.state === "open") minimizeWin(w); }); }
    else if (a === "fs") { hidePop(true); if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen().catch(() => {}); }
    else if (a === "desk") { if (ST.desks.length >= 5) { try { toast("Максимум 5 столів"); } catch (_) {} return; } hidePop(true); openDesks(); setTimeout(() => { const b = q("[data-add]", desksEl); if (b) b.click(); }, 80); }
  });
  pop.addEventListener("input", (e) => {
    const t = e.target;
    if (t.matches("[data-qn]")) localStorage.setItem(QD, t.value);
    if (t.matches("[data-calc]")) { const r = calcEval(t.value), box = q("[data-res]", pop); box.textContent = r == null ? " " : "= " + r.toLocaleString("uk-UA", { maximumFractionDigits: 10 }); box.dataset.r = r == null ? "" : r; }
  });
  pop.addEventListener("keydown", (e) => {
    const t = e.target;
    if (t.matches("[data-qn]") && e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); saveQuick(); }
    if (t.matches("[data-calc]") && e.key === "Enter") { const r = calcEval(t.value); if (r == null) return; const L = LS(CH, []); L.unshift({ e: t.value.trim(), r }); LSset(CH, L.slice(0, 20)); t.value = ""; const box = q("[data-res]", pop); box.textContent = "= " + r.toLocaleString("uk-UA", { maximumFractionDigits: 10 }); drawCalcHist(); }
  });

  function fill(id) {
    pop.innerHTML = `<div class="pane">${PANE[id]()}</div>`;
    pop.dataset.p = id;
    if (id === "music") paintPlayer();
    if (id === "notes") drawQuick();
    if (id === "world") { tickWorld(); paintRates(); loadRates(); }
    if (WORK[id]) mountWork(id);
    if (id === "calc") { drawCalcHist(); const ci = q("[data-calc]", pop); if (ci) setTimeout(() => ci.focus(), 60); }
    if (id === "news" && !news.items) loadNews().then(() => { if (cur === "news") fill("news"); });
  }
  function place(btn) { const r = btn.getBoundingClientRect(), ph = pop.offsetHeight; pop.style.top = Math.max(16, Math.min(innerHeight - ph - 16, r.top + r.height / 2 - Math.min(ph / 2, 120))) + "px"; pop.style.left = rail.getBoundingClientRect().right + 12 + "px"; }
  function showPop(id) {
    const btn = q(`[data-r="${id}"]`, rail); if (!btn) return;
    clearTimeout(hideT);
    if (cur !== id || !pop.classList.contains("on")) { cur = id; fill(id); }
    qa("button", rail).forEach((b) => b.classList.toggle("on", b === btn));
    place(btn); pop.classList.add("on");
  }
  function hidePop(now) { clearTimeout(popT); clearTimeout(hideT); const f = () => { pop.classList.remove("on"); qa("button", rail).forEach((b) => b.classList.remove("on")); }; if (now) f(); else hideT = setTimeout(f, 280); }
  rail.addEventListener("pointerover", (e) => { const b = e.target.closest("[data-r]"); if (!b || dragging) return; clearTimeout(popT); clearTimeout(hideT); popT = setTimeout(() => showPop(b.dataset.r), pop.classList.contains("on") ? 60 : 160); });
  rail.addEventListener("pointerleave", () => hidePop());
  pop.addEventListener("pointerenter", () => clearTimeout(hideT));
  pop.addEventListener("pointerleave", () => { if (!pop.contains(document.activeElement) || document.activeElement === body) hidePop(); });
  addEventListener("pointerdown", (e) => { if (pop.classList.contains("on") && !e.target.closest("#skPop,#skRail")) hidePop(true); }, true);
  rail.addEventListener("click", (e) => { const b = e.target.closest("[data-r]"); if (!b || moved) return; if (b.dataset.r === "desks") openDesks(); else showPop(b.dataset.r); });

  pop.addEventListener("click", (e) => {
    const t = e.target.closest("button,[data-d]"); if (!t) return; const ds = t.dataset;
    if (ds.a === "desks") return openDesks();
    if (ds.desk != null) { const i = +ds.desk; goDesk(i, i > ST.desk ? 1 : -1); return fill("desks"); }
    if (ds.city) { ST.wcity = ds.city; save(); try { const c = ST.wxcache[ds.city] || {}; q("#wxT").textContent = c.t || "—"; q("#wxD").textContent = c.d || ""; q("#wx .k").textContent = ds.city === "kyiv" ? "Київ" : "Васильків"; renderHomeWidgets(); } catch (_) {} return fill("weather"); }
    if (ds.mon) { calMonth = new Date(calMonth.getFullYear(), calMonth.getMonth() + +ds.mon, 1); return fill("calendar"); }
    if (ds.d) { calSel = ds.d; return fill("calendar"); }
    if (ds.ck != null) {
      const l = tasksOf(calSel).slice(), x = l[+ds.ck];
      if (x && x.remote) { window.SkTasks.toggle(x.remote, !x.done); return; }
      l[+ds.ck] = { ...x, done: !x.done }; setTasks(calSel, l); return fill("calendar");
    }
    if (ds.rm != null) {
      const l = tasksOf(calSel).slice(), x = l[+ds.rm];
      if (x && x.remote) { window.SkTasks.remove(x.remote); return; }
      l.splice(+ds.rm, 1); setTasks(calSel, l); return fill("calendar");
    }
    if (ds.upd === "install") return window.SkUpdate && window.SkUpdate.install();
    if (ds.upd === "check") return window.SkUpdate && window.SkUpdate.check(true);
    if (ds.m) return mediaCtl(ds.m);
  });
  pop.addEventListener("keydown", (e) => { const t = e.target; if (e.key !== "Enter" || !t.dataset.new || !t.value.trim()) return; const title = t.value.trim(); t.value = ""; if (window.SkBackend) api("/tasks", { method: "POST", body: JSON.stringify({ title, date: calSel }) }).then(() => window.SkTasks && window.SkTasks.refresh()).catch(() => { setTasks(calSel, [...localOf(calSel), { text: title, done: false }]); fill("calendar"); }); else setTasks(calSel, [...localOf(calSel), { text: title, done: false }]); fill("calendar"); const n = q("[data-new]", pop); if (n) n.focus(); });

  // іконки меню можна міняти місцями: потягни вгору чи вниз
  let dragging = null, moved = false;
  rail.addEventListener("pointerdown", (e) => {
    const b = e.target.closest("[data-r]"); if (!b || e.button) return; moved = false;
    const y0 = e.clientY, step = b.offsetHeight + 8; let shift = 0;
    const mv = (m) => {
      const dy = m.clientY - y0;
      if (!dragging && Math.abs(dy) > 7) { dragging = b; moved = true; b.classList.add("drag"); hidePop(true); b.setPointerCapture(e.pointerId); }
      if (!dragging) return;
      const kids = qa("[data-r]", rail), i = kids.indexOf(b), want = Math.max(0, Math.min(kids.length - 1, i + Math.round((dy - shift) / step)));
      if (want !== i) { const other = kids[want]; other.animate([{ transform: `translateY(${(want > i ? 1 : -1) * step}px)` }, { transform: "none" }], { duration: 260, easing: "cubic-bezier(.2,.8,.2,1)" }); if (want > i) other.after(b); else other.before(b); shift += (want - i) * step; }
      b.style.transform = `translateY(${dy - shift}px) scale(1.06)`;
    };
    const up = () => {
      removeEventListener("pointermove", mv); removeEventListener("pointerup", up);
      if (dragging) { b.classList.remove("drag"); b.style.transform = ""; ST.railOrder = qa("[data-r]", rail).map((x) => x.dataset.r); save(); dragging = null; setTimeout(() => (moved = false), 60); }
    };
    addEventListener("pointermove", mv); addEventListener("pointerup", up);
  });
  drawRail(); setInterval(railBadge, 60e3); addEventListener("sk-daily", railBadge);
  addEventListener("sk-tasks", () => { if (pop.dataset.p === "calendar" && !document.activeElement?.dataset?.new) fill("calendar"); });

  /* ================= 4. Вкладка на весь екран ================= */
  const eb = h("div"); eb.id = "skEdgeB"; const el = h("div"); el.id = "skEdgeL"; body.append(eb, el);
  const isFull = () => WINS.some((w) => w.state === "open" && (w.main ? w.active !== "home" : w.el.classList.contains("full")));
  let wasFull = false;
  const syncFull = () => { body.classList.toggle("sk-idle", !WINS.some((w) => w.state === "open")); const f = isFull(); if (f !== wasFull) { wasFull = f; body.classList.toggle("sk-full", f); if (!f) body.classList.remove("sk-dock-show", "sk-rail-show"); hidePop(true); } };
  new MutationObserver(syncFull).observe(body, { childList: true, subtree: true, attributes: true, attributeFilter: ["class", "style"] });
  let dockT = 0, railT = 0;
  addEventListener("pointermove", (e) => {
    if (!wasFull) return;
    const nearB = e.clientY > innerHeight - 72 && Math.abs(e.clientX - innerWidth / 2) < innerWidth * 0.3, inDock = !!e.target.closest?.("#dock");
    if (nearB || inDock) { clearTimeout(dockT); dockT = 0; body.classList.add("sk-dock-show"); }
    else if (body.classList.contains("sk-dock-show") && !dockT) dockT = setTimeout(() => { body.classList.remove("sk-dock-show"); dockT = 0; }, 500);
    const nearL = e.clientX < 56 && e.clientY > innerHeight * 0.1 && e.clientY < innerHeight * 0.9, inRail = !!e.target.closest?.("#skRail,#skPop");
    if (nearL || inRail) { clearTimeout(railT); railT = 0; body.classList.add("sk-rail-show"); }
    else if (body.classList.contains("sk-rail-show") && !railT) railT = setTimeout(() => { body.classList.remove("sk-rail-show"); railT = 0; }, 500);
  }, { passive: true });
  syncFull();

  /* ================= 5. Анімації вікон і вкладок ================= */
  try {
    const baseTo = toRect, baseFrom = fromRect;
    const origin = (el, ms) => { el.style.transformOrigin = "0 0"; clearTimeout(el._skO); el._skO = setTimeout(() => (el.style.transformOrigin = ""), (ms || 400) + 120); };
    toRect = function (el, to, ms) { origin(el, ms); return baseTo(el, to, ms); };
    fromRect = function (el, from, ms) { origin(el, Math.max(ms || 0, 420)); return baseFrom(el, from, ms); };
  } catch (_) {}
  new MutationObserver((ms) => ms.forEach((m) => m.addedNodes.forEach((n) => { if (n.nodeType === 1 && n.classList.contains("win")) { n.classList.add("sk-in"); setTimeout(() => n.classList.remove("sk-in"), 600); } }))).observe(body, { childList: true });
  try {
    const base = renderMain; const last = new WeakMap();
    renderMain = function (w) { const r = base.apply(this, arguments); try { if (last.get(w) !== w.active) { last.set(w, w.active); const b = q(".body", w.el); if (b) { b.classList.remove("sk-tab"); void b.offsetWidth; b.classList.add("sk-tab"); setTimeout(() => b.classList.remove("sk-tab"), 520); } } } catch (_) {} return r; };
  } catch (_) {}

  const say = (m) => { try { toast(m); } catch (_) {} };
  /* ================= 7. Поле вводу чату — за зразком PromptInput (відео) =================
     Згорнуте: пігулка 320×48 з підказкою. Розгорнуте: картка до 480 px, висота росте з текстом
     (пружина 0.4s), знизу — модель, міркування, «+». Кнопка дії: мікрофон → стрілка → стоп. */
  const EFFN = { minimal: "Мінімальне", low: "Низьке", medium: "Середнє", high: "Високе" };
  const effModel = () => (ST.amodel ? ST.amodel.m : "");
  const effLevels = () => (window.SkEffort ? window.SkEffort.levels(effModel()) : []);
  const effCur = () => (window.SkEffort ? window.SkEffort.current(effModel()) : null);
  const provs = () => Object.entries(ST.providers || {}).filter(([, v]) => v && v.models && v.models.length).map(([id, v]) => ({ id, name: ((typeof PROVS !== "undefined" ? PROVS : []).find((p) => p.id === id) || {}).n || id, models: v.models }));
  const models = () => provs().flatMap((p) => p.models);
  const shortName = (m) => { const n = (m && (m.name || m.id)) || ""; return n.includes(" · ") ? n.split(" · ").pop().trim() : n.includes(":") ? n.split(":").pop().trim() : n.split("::").pop().split("/").pop(); };
  const modelNow = () => { const am = ST.amodel; if (!am) return null; const p = (ST.providers || {})[am.p]; return ((p && p.models) || []).find((m) => m.id === am.m) || { id: am.m, name: am.m }; };

  /* Знаки провайдерів: локальні SVG-плитки (без мережі). Невідомий вендор — літера на плитці з відтінком. */
  const LOGOS = {
    anthropic: ["#d97757", '<path d="M8.2 18 12 6l3.8 12M9.6 14h4.8" />'],
    openai: ["#10a37f", '<path d="M12 5.5l5.2 3v6L12 17.5l-5.2-3v-6z"/><path d="M12 5.5v12M6.8 8.5l10.4 6M17.2 8.5l-10.4 6" opacity=".55"/>'],
    google: ["#4f8df7", '<path d="M12 4c.6 4.4 2.6 6.4 7 7-4.4.6-6.4 2.6-7 7-.6-4.4-2.6-6.4-7-7 4.4-.6 6.4-2.6 7-7z" fill="currentColor" stroke="none"/>'],
    "meta-llama": ["#2f7bf5", '<path d="M3.5 15.5c0-3.5 2-7 4-7s3 3 4.5 4.5 2.5 2.5 4.5 2.5 3.5-2 3.5-4.5c0-2-1.2-3-2.8-3-2.3 0-3.4 3-5.2 5.5S9.7 17 8 17s-4.5-.2-4.5-1.5z"/>'],
    mistralai: ["#fa7a21", '<path d="M5 6h3v12H5zM16 6h3v12h-3zM8 6h3v6H8zM13 6h3v6h-3zM10.5 12h3v6h-3z" fill="currentColor" stroke="none"/>'],
    deepseek: ["#4d6bfe", '<path d="M5 13c2-5 7-7 12-4-3 0-4 2-3 3.5S17.500 14 19 12c0 4-3 7-7.500 6.500C8 18 6 16 5 13z" fill="currentColor" stroke="none"/><circle cx="14.500" cy="11" r=".9" fill="#0b0f0e" stroke="none"/>'],
    qwen: ["#7b61ff", '<path d="M12 5a7 7 0 1 0 0 14 7 7 0 0 0 0-14z"/><path d="M13.500 14.500l3.500 3.500"/>'],
    "x-ai": ["#9aa4a0", '<path d="M6 6l12 12M18 6L6 18"/>'],
    cohere: ["#39594d", '<circle cx="9" cy="12" r="3.500"/><circle cx="15.500" cy="12" r="2.200" fill="currentColor" stroke="none"/>'],
    perplexity: ["#20b8cd", '<path d="M12 4v16M6.500 8.500L12 12l5.500-3.500v7L12 12l-5.500 3.500z"/>'],
    nvidia: ["#76b900", '<path d="M4.500 12s3-5 7.500-5 7.500 5 7.500 5-3 5-7.500 5-7.500-5-7.500-5z"/><circle cx="12" cy="12" r="2.200" fill="currentColor" stroke="none"/>'],
    microsoft: ["#00a4ef", '<path d="M5 5h6.500v6.500H5zM12.500 5H19v6.500h-6.500zM5 12.500h6.500V19H5zM12.500 12.500H19V19h-6.500z" fill="currentColor" stroke="none"/>'],
    moonshotai: ["#8f9bff", '<path d="M15.500 5.500a7 7 0 1 0 3 11.500 6 6 0 0 1-3-11.500z" fill="currentColor" stroke="none"/>'],
    "z-ai": ["#7aa2ff", '<path d="M6 7h12L6 17h12"/>'],
  };
  const vendorLogo = (id) => {
    const v = String(id).split("/")[0], L = LOGOS[v];
    if (L) return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" style="color:${L[0]}">${L[1]}</svg>`;
    return `<b>${esc((v[0] || "?").toUpperCase())}</b>`;
  };
  const vendorHue = (id) => [...String(id).split("/")[0]].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 360, 11);
  const I = {
    up: '<svg width="12" height="12" viewBox="0 0 14 14" fill="none"><path d="M7 12V2M7 2L2.5 6.5M7 2L11.5 6.5" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    mic: '<svg width="13" height="13" viewBox="0 0 14 14" fill="none"><rect x="5" y="1" width="4" height="7" rx="2" stroke="currentColor" stroke-width="1.5"/><path d="M2.75 6.5V7a4.25 4.25 0 0 0 8.5 0v-.5M7 11.25V13" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>',
    stop: '<svg width="14" height="14" viewBox="0 0 14 14" fill="none"><rect x="3.5" y="3.5" width="7" height="7" rx="1.5" fill="currentColor"/></svg>',
    plus: '<svg width="14" height="14" viewBox="0 0 14 14" fill="none"><path d="M7 2.5V11.5M2.5 7H11.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>',
    x: '<svg width="9" height="9" viewBox="0 0 14 14" fill="none"><path d="M2.5 2.5L11.5 11.5M11.5 2.5L2.5 11.5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
    bars: (i) => `<svg width="14" height="14" viewBox="0 0 14 14" fill="none"><rect x="1.5" y="8" width="2.5" height="4.5" rx="1" fill="currentColor"/><rect x="5.75" y="5" width="2.5" height="7.5" rx="1" fill="currentColor" opacity="${i >= 1 ? 1 : 0.3}"/><rect x="10" y="2" width="2.5" height="10.5" rx="1" fill="currentColor" opacity="${i >= 2 ? 1 : 0.3}"/></svg>`,
  };
  const TEXT_EXT = /\.(txt|md|json|csv|tsv|js|ts|jsx|tsx|py|html|css|xml|yml|yaml|log|sql|sh|ini|toml|c|cpp|h|java|go|rs|php|rb)$/i;

  /* текст, що плавно змінює ширину (MorphingText) */
  function morph(slot, text) {
    if (slot.dataset.t === text) return;
    slot.dataset.t = text;
    const ghost = q(".gh", slot); ghost.textContent = text;
    slot.style.width = ghost.offsetWidth + "px";
    const old = q(".tx", slot), nu = h("span", "tx"); nu.textContent = text;
    if (old) { old.classList.add("out"); setTimeout(() => old.remove(), 280); }
    slot.append(nu);
  }

  // чернетка переживає перемальовування чату (чат інколи рендериться заново цілком)
  const draft = { text: "", focus: false };
  function wireComposer(chat, c) {
    const card = q(".sk-card", c), ta = q("textarea", card), ph = q(".sk-ph", card), act = q(".sk-act", card);
    const tools = q(".sk-tools", card), menu = q(".sk-menu", card), list = q(".sk-mlist", menu), search = q(".sk-msearch", menu);
    const attWrap = q(".sk-att", c), att = q(".sk-att-in", c), picker = q("input[type=file]", c), wave = qa(".sk-wave i", card);
    const fadeTop = q(".sk-fade.top", card), fadeBot = q(".sk-fade.bot", card), win = chat.closest(".win");
    let files = [], rec = null, th = 68;
    const value = () => ta.value;
    const has = () => value().trim() !== "" || files.length > 0;
    const isOpen = () => c.classList.contains("open");

    const paintAct = () => {
      const running = !!(window.SkBackend && window.SkBackend.run);
      const mode = running || rec ? "stop" : has() ? "up" : "mic";
      act.dataset.mode = mode;
      act.setAttribute("aria-label", mode === "up" ? "Надіслати" : running ? "Зупинити відповідь" : mode === "stop" ? "Завершити голосовий чат" : "Голосовий ввід");
    };
    const fades = () => {
      const { scrollTop, scrollHeight, clientHeight } = ta;
      fadeTop.style.opacity = Math.min(scrollTop / 20, 1);
      fadeBot.style.opacity = Math.min(Math.max(scrollHeight - clientHeight - scrollTop - 16, 0) / 10, 1);
      fadeBot.style.top = th - 32 + "px";
    };
    const size = () => {
      const cur = ta.style.height; ta.style.transition = "none"; ta.style.height = "0px";
      const sh = ta.scrollHeight; ta.style.height = cur; void ta.offsetHeight; ta.style.transition = "";
      th = Math.max(68, Math.min(sh, 160));
      ta.style.height = th + "px"; ta.classList.toggle("scroll", sh > 160);
      card.style.height = isOpen() ? Math.max(116, th + 48) + "px" : "48px";
      setTimeout(fades, 0);
    };
    const open = (smooth) => {
      c.classList.toggle("smooth", !!smooth);
      if (!isOpen()) { c.classList.add("open"); if (win) win.classList.add("composer-active"); }
      size();
    };
    const close = () => {
      if (has() || rec) return;
      c.classList.remove("smooth", "open", "menu"); card.style.height = "48px";
      if (win) win.classList.remove("composer-active");
    };
    const syncChips = () => {
      const m = modelNow();
      morph(q("[data-mpick] .sk-morph", card), m ? shortName(m) : "Підключити модель");
      { const d = q("[data-mpick] .dot", card); d.style.setProperty("--h", m ? vendorHue(m.id) : 0); d.innerHTML = m ? vendorLogo(m.id) : ""; }
      q("[data-mpick]", card).classList.toggle("warn", !m);
      { // «рівень міркування» лише там, де модель його справді приймає, і саме з її рівнів
        const lv = effLevels(), chip = q("[data-eff]", card);
        chip.style.display = lv.length ? "" : "none";
        if (lv.length) { const cur = effCur(), e = Math.round((lv.indexOf(cur) * 2) / Math.max(1, lv.length - 1)); q(".bars", chip).innerHTML = I.bars(e); morph(q(".sk-morph", chip), EFFN[cur] || cur); chip.title = "Рівень міркування: " + lv.map((x) => EFFN[x] || x).join(" / "); }
      }
    };
    c._sync = syncChips;

    /* --- вкладення: зображення (для моделей із vision) і текстові файли --- */
    const drawFiles = () => {
      att.innerHTML = files.map((f, i) => `<button type="button" class="sk-thumb${f.url ? "" : " doc"}" data-i="${i}" style="animation-delay:${i * 35}ms" aria-label="${esc(f.file.name)}">${f.url ? `<img src="${f.url}" alt="" draggable="false">` : `<span>${esc(f.file.name.split(".").pop().slice(0, 4))}</span>`}<i class="rm" data-rm="${i}">${I.x}</i></button>`).join("");
      c.classList.toggle("has-att", files.length > 0);
      q(".sk-plus", card).disabled = files.length >= 6;
      paintAct(); open(true);
    };
    const addFiles = (list) => {
      [...list].slice(0, 6 - files.length).forEach((file) => {
        if (file.type.startsWith("image/")) files.push({ file, url: URL.createObjectURL(file) });
        else if (file.size > 25 * 1024 * 1024) say(`«${file.name}» завеликий (максимум 25 МБ)`);
        else files.push({ file, url: "" }); // будь-який файл: текст іде в повідомлення, решта завантажується, і агент працює з ним на диску
      });
      drawFiles();
    };
    att.addEventListener("mousedown", (e) => e.preventDefault());
    att.addEventListener("click", (e) => {
      const rm = e.target.closest("[data-rm]");
      if (rm) { const f = files.splice(+rm.dataset.rm, 1)[0]; if (f && f.url) URL.revokeObjectURL(f.url); return drawFiles(); }
      const t = e.target.closest(".sk-thumb"); if (t && files[+t.dataset.i] && files[+t.dataset.i].url) gallery(t, files[+t.dataset.i]);
    });
    picker.addEventListener("change", () => { addFiles(picker.files); picker.value = ""; });
    card.addEventListener("dragover", (e) => { e.preventDefault(); card.classList.add("drop"); });
    card.addEventListener("dragleave", () => card.classList.remove("drop"));
    card.addEventListener("drop", (e) => { e.preventDefault(); card.classList.remove("drop"); open(); addFiles(e.dataTransfer.files); });

    /* --- надсилання --- */
    const readText = (f) => new Promise((res) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = () => res(""); r.readAsText(f); });
    const readData = (f) => new Promise((res) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = () => res(""); r.readAsDataURL(f); });
    async function send() {
      if (!has()) return;
      const inp = q("[data-chat]", chat), btn = q("[data-send]", chat); if (!inp || !btn) return;
      let msg = value().trim(); const images = [], names = [];
      for (const f of files) {
        if (f.url) { if (f.file.size > 8 * 1024 * 1024) { say(`«${f.file.name}» завеликий`); continue; } images.push(await readData(f.file)); names.push(f.file.name); }
        else if ((f.file.type.startsWith("text/") || TEXT_EXT.test(f.file.name)) && f.file.size <= 200 * 1024) msg += `\n\n--- ${f.file.name} ---\n` + (await readText(f.file));
        else {
          try { const it = await window.SkFiles.upload(f.file); msg += `${msg ? "\n\n" : ""}[вкладено файл: ${it.path}]`; }
          catch (err) { say(err.message); }
        }
      }
      if (names.length) msg += (msg ? "\n\n" : "") + `[зображення: ${names.join(", ")}]`;
      if (window.SkBackend) window.SkBackend.pendingImages = images;
      files.forEach((f) => f.url && URL.revokeObjectURL(f.url)); files = []; drawFiles();
      ta.value = ""; draft.text = ""; c.classList.remove("open", "menu"); size(); paintAct();
      inp.value = msg; inp.dispatchEvent(new Event("input", { bubbles: true })); btn.click();
    }

    /* --- голос: запис мікрофона, справжній візуалізатор, розпізнавання в backend --- */
    const muteBtn = q(".sk-mute", card);
    const keyName = (code) => String(code).replace(/^Control(Right|Left)$/, (m, s) => (s === "Right" ? "праву Ctrl" : "ліву Ctrl")).replace(/^Key/, "").replace(/^Digit/, "").replace("Space", "Пробіл").replace(/^Ctrl\+/, "Ctrl+");
    const paintMute = (m) => { if (!muteBtn) return; muteBtn.classList.toggle("muted", !!m); muteBtn.setAttribute("aria-pressed", m ? "true" : "false"); const t = m ? "Увімкнути мікрофон" : "Заглушити мікрофон"; muteBtn.title = t; muteBtn.setAttribute("aria-label", t); };
    if (muteBtn) muteBtn.addEventListener("click", (e) => { e.preventDefault(); e.stopPropagation(); if (window.SkVoice) window.SkVoice.toggleMute(); });
    const voiceHooks = {
      say: (t) => say(t),
      box: () => q("[data-msgs]", chat),
      level: (a) => wave.forEach((b, i) => { b.style.height = Math.max(4, (a[i] || 0) * 42) + "px"; }),
      phase: (p, x) => { c.dataset.vs = p; q(".sk-vs", card).textContent = { listening: "Слухаю…", hearing: "Чую тебе…", recognizing: "Обробляю…", reconnecting: "З'єднуюсь…", muted: "Мікрофон вимкнено", ptt: "Тримай " + keyName((x && x.ptt) || "ControlRight"), thinking: "Думаю…", speaking: "Говорю…" }[p] || ""; },
      muted: (m) => paintMute(m),
      interrupt: () => { if (window.SkBackend) window.SkBackend.cancelRun(); },
      submit: async (text) => {
        const B = window.SkBackend; if (B && B.run) { await B.cancelRun(); for (let i = 0; i < 20 && B.run; i++) await new Promise((r) => setTimeout(r, 80)); } // стара відповідь має завершитись, інакше «Надіслати» стане «Зупинити»
        const inp = q("[data-chat]", chat) || q("[data-chat]", document), btn = q("[data-send]", chat) || q("[data-send]", document); if (!inp || !btn) return;
        const send = () => { inp.value = text; inp.dispatchEvent(new Event("input", { bubbles: true })); btn.click(); };
        send(); setTimeout(() => { if (inp.isConnected && inp.value === text && !(B && B.run)) send(); }, 1400); // не пішло — одна повторна спроба
      },
    };
    // чат перемальовується цілком під час відповіді, а голосова сесія живе далі: підхоплюємо її в новому композері
    if (window.SkVoice && window.SkVoice.active) { rec = { voice: true }; c.classList.add("rec"); window.SkVoice.rebind(voiceHooks); paintAct(); open(); }
    // рація й ключова фраза запускають/зупиняють голосовий чат через цей композер
    if (window.SkVoice && window.SkVoice.register) window.SkVoice.register({ hooks: voiceHooks, start: () => startRec(), stop: () => stopRec(), on: () => !!rec, alive: () => c.isConnected });
    paintMute(window.SkVoice && window.SkVoice.muted);
    async function startRec() {
      if (window.SkVoice) { // голосовий чат: безперервне слухання, текст іде в чат, пауза — відправка агентові
        if (await window.SkVoice.start(voiceHooks)) { rec = { voice: true }; c.classList.add("rec"); open(); paintAct(); }
        return;
      }
      let stream;
      try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); }
      catch (_) { say("Немає доступу до мікрофона"); return; }
      const ctx = new (window.AudioContext || window.webkitAudioContext)(), an = ctx.createAnalyser(); an.fftSize = 64;
      ctx.createMediaStreamSource(stream).connect(an);
      const data = new Uint8Array(an.frequencyBinCount), chunks = [];
      const mr = new MediaRecorder(stream, { mimeType: MediaRecorder.isTypeSupported("audio/webm;codecs=opus") ? "audio/webm;codecs=opus" : "" });
      mr.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      rec = { stream, ctx, mr, chunks, raf: 0 };
      const tick = () => { an.getByteFrequencyData(data); const step = Math.floor(data.length / 5); wave.forEach((b, i) => { let s = 0; for (let j = 0; j < step; j++) s += data[i * step + j]; b.style.height = Math.max(4, (s / step / 255) * 24) + "px"; }); rec && (rec.raf = requestAnimationFrame(tick)); };
      tick(); mr.start(); c.classList.add("rec"); open(); paintAct();
    }
    async function stopRec() {
      if (!rec) return;
      if (rec.voice) { rec = null; window.SkVoice.stop(); c.classList.remove("rec"); delete c.dataset.vs; q(".sk-vs", card).textContent = ""; wave.forEach((b) => (b.style.height = "4px")); paintAct(); return; }
      const r = rec; rec = null; cancelAnimationFrame(r.raf);
      const blob = await new Promise((res) => { r.mr.onstop = () => res(new Blob(r.chunks, { type: r.mr.mimeType || "audio/webm" })); r.mr.stop(); });
      r.stream.getTracks().forEach((t) => t.stop()); r.ctx.close().catch(() => {});
      c.classList.remove("rec"); wave.forEach((b) => (b.style.height = "4px")); paintAct();
      if (!window.SkBackend) return;
      c.classList.add("busy");
      try {
        await window.SkBackend.ready;
        const st = window.SkBackend.state, res = await fetch(st.url + "/voice/transcribe?language=uk", { method: "POST", headers: { Authorization: "Bearer " + st.token, "Content-Type": blob.type || "audio/webm" }, body: blob });
        const j = await res.json().catch(() => null);
        if (!res.ok) throw new Error((j && j.error && j.error.message) || "Розпізнавання недоступне");
        if (j.text) { ta.value = (value() ? value() + " " : "") + j.text; draft.text = ta.value; open(true); paintAct(); ta.focus(); }
        else say("Нічого не розпізнано");
      } catch (e) { say(e.message); }
      finally { c.classList.remove("busy"); }
    }

    /* --- модель і міркування --- */
    let pickProv = null; // null — перший крок (провайдери), інакше id провайдера, чиї моделі показуємо
    const drawModels = () => {
      const qv = search.value.trim().toLowerCase(), cur = ST.amodel && ST.amodel.m, ps = provs();
      if (!ps.length) { list.innerHTML = `<button class="sk-mi" data-connect><span class="dot" style="--h:30"></span>Підключити провайдера…</button>`; return; }
      if (pickProv && !ps.some((p) => p.id === pickProv)) pickProv = null;
      if (!pickProv && ps.length === 1) pickProv = ps[0].id; // єдиний провайдер — одразу його моделі
      if (!pickProv) {
        search.placeholder = "Пошук провайдера…";
        list.innerHTML = ps.filter((p) => !qv || p.name.toLowerCase().includes(qv)).map((p) => `<button class="sk-mi${ST.amodel && ST.amodel.p === p.id ? " cur" : ""}" data-pickprov="${esc(p.id)}"><span class="dot" style="--h:${vendorHue(p.id)}">${vendorLogo(p.id)}</span><span class="nm">${esc(p.name)}</span><small>${p.models.length}</small><small>›</small></button>`).join("") || '<div class="sk-mempty">Нічого не знайдено</div>';
        return;
      }
      const prov = ps.find((p) => p.id === pickProv); search.placeholder = "Пошук моделі…";
      const vis = prov.models.filter((m) => !qv || (m.id + " " + (m.name || "")).toLowerCase().includes(qv)).slice(0, 150);
      const back = ps.length > 1 ? `<button class="sk-mi sk-mback" data-back><span class="nm">‹ ${esc(prov.name)}</span></button>` : "";
      list.innerHTML = back + vis.map((m) => `<button class="sk-mi${m.id === cur ? " cur" : ""}" data-model="${esc(m.id)}"><span class="dot" style="--h:${vendorHue(m.id)}">${vendorLogo(m.id)}</span><span class="nm">${esc(shortName(m))}</span>${m.reasoning ? '<small title="Уміє міркувати">✦</small>' : ""}</button>`).join("") || '<div class="sk-mempty">Нічого не знайдено</div>';
    };
    const toggleMenu = (on) => {
      c.classList.toggle("menu", on);
      if (on) { search.value = ""; pickProv = null; drawModels(); setTimeout(() => { const cur = q(".sk-mi.cur", list); if (cur) cur.scrollIntoView({ block: "nearest" }); search.focus(); }, 30); }
    };
    q("[data-mpick]", card).addEventListener("click", (e) => { e.stopPropagation(); toggleMenu(!c.classList.contains("menu")); });
    search.addEventListener("input", drawModels);
    search.addEventListener("keydown", (e) => { e.stopPropagation(); if (e.key === "Escape") { toggleMenu(false); ta.focus(); } if (e.key === "Enter") { const f = q(".sk-mi", list); if (f) f.click(); } });
    list.addEventListener("click", (e) => {
      const b = e.target.closest(".sk-mi"); if (!b) return; e.stopPropagation();
      if (b.dataset.connect != null) { toggleMenu(false); try { openProv(); } catch (_) { ST.settab = "agent"; save(); try { openApp("set"); } catch (__) {} } return; }
      if (b.dataset.pickprov) { pickProv = b.dataset.pickprov; search.value = ""; drawModels(); search.focus(); return; }
      if (b.dataset.back != null) { pickProv = null; search.value = ""; drawModels(); search.focus(); return; }
      ST.amodel = { p: pickProv || (ST.amodel && ST.amodel.p) || "openrouter", m: b.dataset.model }; save();
      syncChips(); toggleMenu(false); ta.focus();
    });
    q("[data-eff]", card).addEventListener("click", (e) => { e.stopPropagation(); if (window.SkEffort) window.SkEffort.next(effModel()); syncChips(); });
    q(".sk-plus", card).addEventListener("click", (e) => { e.stopPropagation(); picker.click(); });
    [menu, tools, act].forEach((el) => el.addEventListener("mousedown", (e) => { if (!e.target.closest(".sk-msearch")) e.preventDefault(); }));

    /* --- розгортання, ввід, клавіші --- */
    ph.addEventListener("click", () => { open(); setTimeout(() => ta.focus(), 50); });
    card.addEventListener("mousedown", (e) => { if (isOpen() && e.target !== ta && !rec && !e.target.closest(".sk-menu")) { e.preventDefault(); ta.focus(); } });
    ta.addEventListener("input", () => { draft.text = ta.value; open(true); paintAct(); });
    ta.addEventListener("focus", () => (draft.focus = true));
    ta.addEventListener("blur", () => setTimeout(() => (draft.focus = c.isConnected ? document.activeElement === ta : draft.focus), 0));
    ta.addEventListener("scroll", fades);
    ta.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); }
      if (e.key === "Escape") { if (c.classList.contains("menu")) toggleMenu(false); else if (!has()) { ta.blur(); close(); } }
    });
    c.addEventListener("focusout", (e) => { if (!c.contains(e.relatedTarget)) setTimeout(() => { if (!c.contains(document.activeElement)) { toggleMenu(false); close(); } }, 120); });
    act.addEventListener("click", (e) => {
      e.preventDefault();
      if (window.SkBackend && window.SkBackend.run) { window.SkBackend.cancelRun(); return; } // квадратик під час відповіді — перервати її (голосовий чат лишається)
      if (rec) stopRec(); else if (has()) send(); else startRec();
    });
    const onRun = () => { if (!c.isConnected) return removeEventListener("sk-run", onRun); paintAct(); };
    addEventListener("sk-run", onRun);
    syncChips(); paintAct(); size();
    if (draft.text) { ta.value = draft.text; open(); paintAct(); if (draft.focus) setTimeout(() => { ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); }, 30); }
  }

  /* розгортання зображення з мініатюри (shared element) */
  function gallery(thumb, f) {
    const r = thumb.getBoundingClientRect(), img = new Image();
    img.onload = () => {
      const s = Math.min(Math.min(innerWidth * 0.86, 560) / img.naturalWidth, Math.min(innerHeight * 0.78, 720) / img.naturalHeight, 1.6);
      const w = img.naturalWidth * s, hh = img.naturalHeight * s;
      const box = h("div", "sk-gal"); box.innerHTML = `<div class="bg"></div><div class="pic" style="top:${r.top}px;left:${r.left}px;width:${r.width}px;height:${r.height}px"><img src="${f.url}" alt=""></div>`;
      body.append(box);
      const pic = q(".pic", box);
      requestAnimationFrame(() => requestAnimationFrame(() => { box.classList.add("on"); Object.assign(pic.style, { top: (innerHeight - hh) / 2 + "px", left: (innerWidth - w) / 2 + "px", width: w + "px", height: hh + "px", borderRadius: "20px" }); }));
      const shut = () => { box.classList.remove("on"); box.classList.add("closing"); Object.assign(pic.style, { top: r.top + "px", left: r.left + "px", width: r.width + "px", height: r.height + "px", borderRadius: "12px" }); setTimeout(() => box.remove(), 320); removeEventListener("keydown", key); };
      const key = (e) => { if (e.key === "Escape") shut(); };
      box.addEventListener("click", shut); addEventListener("keydown", key);
    };
    img.src = f.url;
  }

  function mountComposer() {
    qa(".chat-v7").forEach((chat) => {
      qa("iframe.composer-preview", chat).forEach((f) => { const d = h("div", "composer-preview"); d.hidden = true; f.replaceWith(d); });
      if (!q(".composer-preview", chat)) { const d = h("div", "composer-preview"); d.hidden = true; chat.append(d); }
      if (q(".sk-cmp", chat)) return;
      const c = h("div", "sk-cmp");
      c.innerHTML = `<div class="sk-att"><div class="sk-att-in"></div></div>
        <div class="sk-card">
          <textarea rows="1" placeholder="Напиши або скажи…" aria-label="Повідомлення"></textarea>
          <div class="sk-fade top"></div><div class="sk-fade bot"></div>
          <button type="button" class="sk-ph">Напиши або скажи…</button>
          <div class="sk-tools">
            <div class="sk-mwrap"><button type="button" class="sk-chip" data-mpick><span class="dot"></span><span class="sk-morph"><span class="gh"></span></span></button>
              <div class="sk-menu"><input class="sk-msearch" placeholder="Пошук моделі…" autocomplete="off" spellcheck="false"><div class="sk-mlist"></div></div></div>
            <button type="button" class="sk-chip" data-eff><span class="bars"></span><span class="sk-morph"><span class="gh"></span></span></button>
            <button type="button" class="sk-plus" aria-label="Додати файл">${I.plus}</button>
          </div>
          <span class="sk-vs" aria-live="polite"></span><div class="sk-wave" aria-hidden="true">${"<i></i>".repeat(14)}</div>
          <button type="button" class="sk-mute" aria-label="Заглушити мікрофон" title="Заглушити мікрофон" aria-pressed="false"><svg class="off" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg><svg class="on" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 3l18 18M9 9v2a3 3 0 0 0 5 2.2M15 9.3V6a3 3 0 0 0-5.7-1.3M5 11a7 7 0 0 0 11.2 5.6M19 11a7 7 0 0 1-.6 2.8M12 18v3"/></svg></button>
          <button type="button" class="sk-act"><span class="i ic-up">${I.up}</span><span class="i ic-mic">${I.mic}</span><span class="i ic-stop">${I.stop}</span></button>
        </div>
        <input type="file" multiple hidden>`;
      chat.append(c); wireComposer(chat, c);
    });
  }
  let mcT = 0;
  new MutationObserver(() => { if (mcT) return; mcT = requestAnimationFrame(() => { mcT = 0; mountComposer(); }); }).observe(body, { childList: true, subtree: true });
  setInterval(() => qa(".sk-cmp").forEach((c) => c._sync && c._sync()), 1500);
  mountComposer();
})();

/* Острівець «тягнеться» до курсора: коли курсор поруч (але не на ньому) — зсув на кілька пікселів, плавно. */
(() => {
  const frame = () => document.querySelector(".approved-island-frame");
  let on = false;
  addEventListener("pointermove", (e) => {
    const f = frame(); if (!f) return;
    if (f.classList.contains("island-frame-open") || matchMedia("(prefers-reduced-motion: reduce)").matches) { if (on) { f.style.transform = ""; on = false; } return; }
    const cx = innerWidth / 2, dx = e.clientX - cx, dy = e.clientY - 22, d = Math.hypot(dx, dy), R = 190;
    if (d > R || d < 1) { if (on) { f.style.transform = ""; on = false; } return; }
    const k = (1 - d / R) ** 2 * 0.07; // сила зростає ближче до курсора, максимум ≈ 7 % відстані
    f.style.transform = `translate(${(dx * k).toFixed(1)}px, ${Math.max(0, dy * k * 0.6).toFixed(1)}px)`;
    on = true;
  }, { passive: true });
  document.addEventListener("pointerleave", () => { const f = frame(); if (f && on) { f.style.transform = ""; on = false; } });
  const st = document.createElement("style");
  st.textContent = ".approved-island-frame{transition:height .28s cubic-bezier(.2,.8,.2,1),filter .6s,transform .35s cubic-bezier(.2,.8,.2,1)!important}";
  document.head.append(st);
})();
