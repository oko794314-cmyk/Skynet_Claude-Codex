/* Skynet Nova: навігація і головний екран.
   Ліва колонка з підписами замість дока, що ховався. Елемент #dock той самий, тож анімації вікон (iconRect, «пилосос») працюють,
   як раніше. Клік відкриває розділ, перетягування праворуч або правий клік відкриває його окремим вікном. */
(() => {
  "use strict";
  if (typeof ST === "undefined" || typeof APPS === "undefined" || document.documentElement.classList.contains("solo")) return;
  const q = (s, r = document) => r.querySelector(s), qa = (s, r = document) => [...r.querySelectorAll(s)];
  const h = (t, c, x) => { const e = document.createElement(t); if (c) e.className = c; if (x != null) e.innerHTML = x; return e; };
  const esc = (x) => String(x ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const body = document.body, dock = q("#dock"), home = q("#home");
  const calm = () => reduce();
  body.classList.add("nv");
  { const css = h("style"); css.textContent = "#dock .nv-i{transition:height .34s cubic-bezier(.3,1.4,.5,1),opacity .22s,transform .34s cubic-bezier(.3,1.5,.5,1),color .2s}#dock .nv-i.away{height:0;min-height:0;opacity:0;transform:translateX(46px) scale(.3);pointer-events:none;overflow:hidden;margin-block:-1px}.nv-pop{position:fixed;right:14px;top:12px;z-index:60;display:none;align-items:center;gap:8px;height:32px;padding:0 13px;border:0;border-radius:11px;background:color-mix(in srgb,var(--ink) 9%,transparent);color:var(--ink);font:inherit;font-size:13px;cursor:pointer;transition:transform .3s cubic-bezier(.3,1.7,.5,1),background .2s}.nv-pop:hover{transform:translateY(-2px);background:color-mix(in srgb,var(--acc) 30%,transparent)}.nv-pop svg{width:17px;height:17px;fill:none;stroke:currentColor;stroke-width:1.7}body.nv:not(.nv-home) .nv-pop{display:flex}"; document.head.append(css); }

  /* ---------- розділи ---------- */
  if (!APP("market")) APPS.push({ id: "market", t: "Маркет", w: 900, h: 620 });
  APP("cmd").t = "Сценарії"; Object.assign(APP("cmd"), { w: 860, h: 600 });
  if (APP("chill")) Object.assign(APP("chill"), { w: 900, h: 560 });
  Object.assign(APP("me"), { w: 860, h: 620 });
  ICONS.market = "M5 8h14l-1 12H6zM9 8a3 3 0 0 1 6 0";
  /* кожна іконка має «живу» частину .a: вона рухається один раз при наведенні */
  const G = {
    home: '<path d="M4 11.2 12 4.5l8 6.7V19a1.6 1.6 0 0 1-1.6 1.6H5.6A1.6 1.6 0 0 1 4 19z"/><path class="a a-door" d="M9.7 20.6v-5.4h4.6v5.4"/>',
    chat: '<path d="M20.5 11.7a7.9 7.9 0 0 1-11.5 7L4 20l1.3-4.5A7.9 7.9 0 1 1 20.5 11.7z"/><g class="a a-dots"><path d="M8.9 11.9h.01"/><path d="M12.6 11.9h.01"/><path d="M16.3 11.9h.01"/></g>',
    notes: '<path d="M6 3.7h8.5L19 8.2v11a1.3 1.3 0 0 1-1.3 1.3H6A1.3 1.3 0 0 1 4.7 19V5A1.3 1.3 0 0 1 6 3.7z"/><path class="a a-line" d="M8.5 12h7M8.5 16h4.5"/>',
    cmd: '<circle cx="5.8" cy="6.5" r="2.3"/><circle cx="18.2" cy="12" r="2.3"/><circle cx="5.8" cy="17.5" r="2.3"/><path class="a a-line" d="M8 6.9c4.5.6 4.2 4.4 7.9 5M8 17.1c4.5-.6 4.2-4.4 7.9-5"/>',
    chill: '<path d="M5 10.5h11.5v4.7a4.8 4.8 0 0 1-4.8 4.8H9.8A4.8 4.8 0 0 1 5 15.2z"/><path d="M16.5 11.8h1.3a2.2 2.2 0 0 1 0 4.5h-1.5"/><path class="a a-steam" d="M8.7 7.3c-.9-1.2.9-1.9 0-3.2M12.6 7.3c-.9-1.2.9-1.9 0-3.2"/>',
    market: '<path d="M5.2 8.5h13.6l-1 10.8a1.4 1.4 0 0 1-1.4 1.2H7.6a1.4 1.4 0 0 1-1.4-1.2z"/><path class="a a-lift" d="M8.8 11V7.2a3.2 3.2 0 0 1 6.4 0V11"/>',
    plug: '<path d="M7 8.5h10v3.7a5 5 0 0 1-10 0z"/><path class="a a-lift" d="M9.5 8.5v-5M14.5 8.5v-5"/><path d="M12 17.2v3.3"/>',
    set: '<path d="M4 7.5h16M4 16.5h16"/><g class="a a-slide"><circle cx="15" cy="7.5" r="2.5"/></g><g class="a a-slide2"><circle cx="9" cy="16.5" r="2.5"/></g>',
    tools: '<path class="a a-lift" d="m13.2 3-7.7 10.3h6l-.9 7.7 7.9-10.5h-6z"/>',
  };
  const TOP = ["chat", "notes", "cmd", "chill", "market"], LOW = ["plug", "set"];
  const svg = (id) => `<svg viewBox="0 0 24 24" aria-hidden="true">${G[id] || `<path d="${ICONS[id]}"/>`}</svg>`;
  const mainWin = () => WINS.find((w) => w.main);
  const detached = (app) => WINS.find((w) => !w.main && w.tabIds.some((id) => (tabById(id) || {}).app === app));
  const current = () => { const m = mainWin(); if (!m || m.state !== "open" || m.active === "home") return "home"; const t = tabById(m.active); return t ? t.app : "home"; };

  dock.setAttribute("aria-label", "Розділи"); dock.classList.add("nv-rail"); dock.classList.remove("dock");
  const name = (id) => (id === "home" ? "Дім" : id === "me" ? "Акаунт" : id === "set" ? "Опції" : id === "tools" ? "Швидке" : id === "chill" ? "Чіл" : APP(id).t);
  const full = (id) => (id === "home" ? "Головна" : id === "tools" ? "Швидкі інструменти: календар, музика, фокус, калькулятор" : id === "set" ? "Налаштування" : APP(id).t);
  const btn = (id, key) => `<button class="nv-i" ${id === "home" || id === "tools" ? `data-nv="${id}"` : `data-id="${id}"`} aria-label="${full(id)}" title="${full(id)}${key ? ` · Ctrl+${key}` : ""}">${svg(id)}<span>${name(id)}</span></button>`;
  function build() {
    dock.innerHTML = `<i class="nv-mark"></i><div class="nv-g">${btn("home", 1)}${TOP.map((a, i) => btn(a, i + 2)).join("")}</div><i class="nv-sp"></i><div class="nv-g">${btn("tools")}${LOW.map((a, i) => btn(a, i + 2 + TOP.length)).join("")}<button class="nv-i nv-me" data-id="me" aria-label="Акаунт" title="Акаунт"><b class="nv-ava"></b><span class="nv-bal"></span></button></div>`;
    face(); balance(); sync(true);
  }
  function face() {
    const a = window.SkAccount ? window.SkAccount.get() : {}, el = q(".nv-ava", dock); if (!el) return;
    el.style.backgroundImage = a.avatar ? `url("${a.avatar}")` : ""; el.textContent = a.avatar ? "" : (a.name || "S").trim().charAt(0).toUpperCase();
  }
  let shown = null;
  function balance() {
    const el = q(".nv-bal", dock); if (!el || !window.NvStore) return;
    const to = NvStore.wallet().balance, from = shown == null ? to : shown; shown = to;
    if (from === to || calm()) { el.textContent = NvStore.fmt(to); return; }
    const t0 = performance.now(); el.parentElement.classList.add("nv-bump"); setTimeout(() => el.parentElement.classList.remove("nv-bump"), 600);
    (function step(t) { const p = Math.min(1, (t - t0) / 600); el.textContent = NvStore.fmt(from + (to - from) * (1 - (1 - p) ** 3)); if (p < 1) requestAnimationFrame(step); })(t0);
  }
  addEventListener("sk-account", face); if (window.NvStore) NvStore.on((w) => { if (w === "wallet") balance(); });

  /* маркер активного розділу: тягнеться краплею до нового місця */
  let at = null;
  function sync(jump) {
    const cur = current(), el = q(cur === "home" ? '[data-nv="home"]' : `[data-id="${cur}"]`, dock), mark = q(".nv-mark", dock);
    qa(".nv-i", dock).forEach((b) => { const id = b.dataset.id, d = id && detached(id); b.classList.toggle("on", b === el); b.classList.toggle("pop", !!d); b.classList.toggle("away", !!d && d.state === "open"); if (b === el) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current"); });
    body.classList.toggle("nv-home", cur === "home"); body.dataset.nvApp = cur;
    if (!el || !mark) return;
    const y = el.offsetTop + (el.offsetParent === dock ? 0 : el.offsetParent.offsetTop), hh = el.offsetHeight;
    if (at && at.y === y && at.h === hh) return;
    if (!jump && at && !calm()) {
      const lo = Math.min(at.y, y), hi = Math.max(at.y + at.h, y + hh);
      mark.animate([{ top: at.y + "px", height: at.h + "px" }, { top: lo + "px", height: hi - lo + "px", borderRadius: "26px", offset: 0.4 }, { top: y + "px", height: hh + "px" }], { duration: 420, easing: "cubic-bezier(.3,.8,.25,1)" });
    }
    mark.style.top = y + "px"; mark.style.height = hh + "px"; at = { y, h: hh };
  }
  renderDock = function () { try { sync(); } catch (_) {} };
  { const base = renderMain; renderMain = function (w) { const r = base.apply(this, arguments); try { sync(); if (w.main && w.active === "home") paintHome(); } catch (_) {} return r; }; }

  function goHome() { const m = ensureMain(); if (m.state !== "open") restoreWin(m); m.active = "home"; renderMain(m); renderDock(); }
  function go(app) {
    const d = detached(app); if (d) { if (d.state === "min") restoreWin(d); else { focusWin(d); if (!calm()) d.el.animate([{ transform: "scale(1)" }, { transform: "scale(1.015)" }, { transform: "scale(1)" }], { duration: 260 }); } return; }
    if (ST.navMode === "win") { float(app, innerWidth / 2, 110); return; }
    if (current() === app) return;
    openApp(app);
  }
  dockToggle = go;
  Object.assign(APP("set") || {}, { w: 840, h: 600 }); Object.assign(APP("notes") || {}, { w: 820, h: 600 }); Object.assign(APP("plug") || {}, { w: 840, h: 600 });
  // розділ, витягнутий у вікно, зникає з колонки; згортання чи закриття повертає його назад
  dock.addEventListener("transitionend", (e) => { if (e.propertyName === "height" && e.target.classList.contains("nv-i")) { at = null; sync(true); } });
  // кнопка «Вікном» на повному розділі: той самий розділ стає окремим вікном поверх головного екрана
  const popBtn = h("button", "nv-pop", '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="8" width="12.5" height="12" rx="3"/><path d="M9 4h8a3 3 0 0 1 3 3v8"/></svg><span>Вікном</span>');
  popBtn.type = "button"; popBtn.title = "Відкрити цей розділ окремим вікном"; body.append(popBtn);
  popBtn.addEventListener("click", () => {
    const app = current(), m = mainWin(); if (app === "home" || !m) return;
    const id = m.tabIds.find((x) => (tabById(x) || {}).app === app); if (id) closeTabById(id);
    goHome(); setTimeout(() => float(app, innerWidth / 2 + 90, 110), 60);
  });
  window.NvNav = { home: goHome, go, current };

  /* ---------- кліки, перетягування, меню ---------- */
  let dg = null;
  const stop = (e) => { e.stopImmediatePropagation(); };
  dock.parentElement.addEventListener("pointerdown", (e) => { if (!e.target.closest || !e.target.closest("#dock")) return; stop(e); hideMenu();
    const b = e.target.closest(".nv-i"); if (!b || e.button) return; dg = { b, app: b.dataset.id, x: e.clientX, y: e.clientY, g: null }; }, true);
  addEventListener("pointermove", (e) => {
    if (!dg || !dg.app) return; if (e.buttons === 0) { if (dg.g) dg.g.remove(); dg = null; return; }
    if (!dg.g && e.clientY < innerHeight - 100 && Math.hypot(e.clientX - dg.x, e.clientY - dg.y) > 14) { dg.g = h("div", "nv-ghost", `${svg(dg.app === "me" ? "set" : dg.app)}<b>${esc(full(dg.app))}</b><small>Відпусти, щоб відкрити вікном</small>`); body.append(dg.g); }
    if (dg.g) { dg.g.style.transform = `translate(${e.clientX - 90}px,${e.clientY - 24}px)`; dg.g.classList.toggle("no", e.clientY > innerHeight - 100); }
  }, { passive: true });
  addEventListener("pointerup", (e) => {
    const d = dg; dg = null; if (!d) return;
    if (d.g) { const r = d.g.getBoundingClientRect(); d.g.remove(); if (e.clientY < innerHeight - 100) float(d.app, e.clientX, e.clientY, r); return; }
  });
  function float(app, x, y, from) {
    const had = detached(app); if (had) { focusWin(had); return; }
    const w = windowWithTab(app, { x, y }); if (from) fromRect(w.el, from, dur(320)); const m = mainWin(); if (m) renderMain(m); sync();
  }
  dock.addEventListener("click", (e) => {
    const b = e.target.closest(".nv-i"); if (!b) return;
    if (b.dataset.nv === "home") goHome(); else if (b.dataset.nv === "tools") toggleTools(); else go(b.dataset.id);
  });
  const menu = h("div"); menu.id = "nvMenu"; menu.setAttribute("role", "menu"); body.append(menu);
  const hideMenu = () => menu.classList.remove("on");
  dock.addEventListener("contextmenu", (e) => {
    const b = e.target.closest(".nv-i[data-id]"); if (!b) return; e.preventDefault(); const app = b.dataset.id, d = detached(app), m = mainWin(), tid = m && m.tabIds.find((id) => (tabById(id) || {}).app === app);
    const items = [[d ? "Повернути в розділ" : "Відкрити окремим вікном", () => { if (d) { closeWin(d); setTimeout(() => openApp(app), 280); } else float(app, innerWidth / 2, 120, b.getBoundingClientRect()); }]];
    if (window.SkPopout && window.SkPopout.can(app)) items.push(["Винести на робочий стіл", () => { if (!tid) openApp(app); const mm = mainWin(), id = mm.tabIds.find((x) => (tabById(x) || {}).app === app); if (id) window.SkPopout.out(id); }]);
    if (tid || d) items.push(["Закрити розділ", () => { if (d) closeWin(d); else closeTabById(tid); sync(); }]);
    menu.innerHTML = items.map((x, i) => `<button role="menuitem" data-m="${i}">${x[0]}</button>`).join("");
    menu.onclick = (ev) => { const k = ev.target.closest("[data-m]"); if (!k) return; hideMenu(); items[+k.dataset.m][1](); };
    const r = b.getBoundingClientRect(); menu.style.left = Math.max(8, Math.min(innerWidth - 230, r.left - 80)) + "px"; menu.style.top = Math.max(8, r.top - items.length * 36 - 24) + "px"; menu.classList.add("on");
  });
  document.addEventListener("pointerdown", (e) => { if (!e.target.closest("#nvMenu")) hideMenu(); }, true);
  addEventListener("blur", hideMenu);

  /* ---------- швидкі інструменти (календар, музика, фокус…): поруч із навігацією, а не за невидимим краєм ---------- */
  function toggleTools(on) { const v = on == null ? !body.classList.contains("nv-tools") : on; body.classList.toggle("nv-tools", v); q('[data-nv="tools"]', dock).classList.toggle("lit", v); if (!v) { const o = q("#skPop.on"); if (o) dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })); } }
  document.addEventListener("pointerdown", (e) => { if (body.classList.contains("nv-tools") && !e.target.closest("#skRail,#skPop,#dock")) toggleTools(false); }, true);
  { const R = q("#skRail"), P = q("#skPop"); if (window.SkRail && R) { const open = window.SkRail.open; window.SkRail.open = (id) => { toggleTools(true); open(id); }; } void P; }

  addEventListener("keydown", (e) => {
    if (e.key === "Escape") { hideMenu(); if (body.classList.contains("nv-tools")) toggleTools(false); return; }
    if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return;
    const n = +e.key; if (!(n >= 1 && n <= 8)) return; e.preventDefault();
    const id = ["home", ...TOP, ...LOW][n - 1]; if (id === "home") goHome(); else if (id) go(id);
  });
  addEventListener("resize", () => { at = null; requestAnimationFrame(() => sync(true)); });

  /* ---------- головний екран ---------- */
  const hero = h("section", "nv-hero"); hero.setAttribute("aria-label", "Головна");
  hero.innerHTML = `<div class="nv-clock" role="timer"></div><button class="nv-line" type="button"></button><h1 class="nv-hi"></h1><div class="nv-ask"></div><button class="nv-more" type="button" hidden></button>`;
  home.append(hero); q(".nv-ask", hero).append(q("#home .start"), q("#quick"));
  { const a = q("#ask"); a.placeholder = "Що зробити?"; const t = q("#quick"); t.innerHTML = '<button data-nq="gaming">Ігровий режим</button><button data-nq="think">Записати думку</button><button data-q="розклад на сьогодні">Мій день</button><button data-nq="chill">Перепочити</button>'; }
  document.addEventListener("click", (e) => {
    const b = e.target.closest && e.target.closest("[data-nq]"); if (!b) return; const k = b.dataset.nq;
    if (k === "chill") go("chill"); else if (k === "gaming") { go("cmd"); dispatchEvent(new CustomEvent("nv-scenario", { detail: "gaming" })); }
    else if (k === "think") { if (window.NvIdea) window.NvIdea.open(); else go("notes"); }
  });
  const digit = (n) => `<span class="nv-d" data-v="${n}"><i>${n}</i></span>`;
  function clock() {
    const d = new Date(), s = String(d.getHours()).padStart(2, "0") + String(d.getMinutes()).padStart(2, "0"), el = q(".nv-clock", hero);
    if (!el.children.length) el.innerHTML = digit(s[0]) + digit(s[1]) + '<em></em>' + digit(s[2]) + digit(s[3]);
    qa(".nv-d", el).forEach((x, i) => { if (x.dataset.v === s[i]) return; const old = x.firstElementChild, nu = h("i", "", s[i]); x.dataset.v = s[i]; x.append(nu);
      if (calm() || document.hidden) { old.remove(); return; }
      nu.animate([{ transform: "translateY(70%) rotateX(-70deg)", opacity: 0 }, { transform: "none", opacity: 1 }], { duration: 520, easing: "cubic-bezier(.2,1.2,.3,1)" });
      old.animate([{ transform: "none", opacity: 1 }, { transform: "translateY(-70%) rotateX(70deg)", opacity: 0 }], { duration: 360, easing: "ease-in", fill: "forwards" }).onfinish = () => old.remove(); });
    el.setAttribute("aria-label", s.slice(0, 2) + ":" + s.slice(2));
  }
  const WD = ["неділя", "понеділок", "вівторок", "середа", "четвер", "п’ятниця", "субота"], MN = ["січня", "лютого", "березня", "квітня", "травня", "червня", "липня", "серпня", "вересня", "жовтня", "листопада", "грудня"];
  function next() { // найближча справа зі «Шторки дня» та з планувальника агента
    const now = new Date(), m = now.getHours() * 60 + now.getMinutes(), out = [];
    const DEMO = "Пошта і плани|Дзвінок команді|Обід|Тренування|Перерва від екрана"; // вбудований приклад розкладу: не показуємо його як справжню подію
    (ST.day || []).forEach((e) => { if (DEMO.includes(e.x)) return; const k = /^(\d{1,2}):(\d{2})/.exec(e.t || ""); if (k && !e.d) out.push([+k[1] * 60 + +k[2], e.x]); });
    try { window.SkTasks && window.SkTasks.today().forEach((t) => { const k = /^(\d{1,2}):(\d{2})/.exec(t.time || ""); if (k && !t.done) out.push([+k[1] * 60 + +k[2], t.text]); }); } catch (_) {}
    return out.filter((x) => x[0] >= m).sort((a, b) => a[0] - b[0])[0] || null;
  }
  window.NvNext = next;
  function paintHome() {
    clock();
    const d = new Date(), H = d.getHours(), n = (window.SkAccount && window.SkAccount.get().name || "").split(" ")[0];
    q(".nv-hi", hero).textContent = (H < 5 ? "Доброї ночі" : H < 11 ? "Доброго ранку" : H < 18 ? "Добрий день" : "Добрий вечір") + (n ? ", " + n : "");
    const w = (ST.wxcache || {})[ST.wcity || "vas"], nx = next(), mm = d.getHours() * 60 + d.getMinutes();
    const soon = nx ? (nx[0] - mm < 60 ? `через ${nx[0] - mm} хв` : `о ${String(Math.floor(nx[0] / 60)).padStart(2, "0")}:${String(nx[0] % 60).padStart(2, "0")}`) : "";
    const s = `<span>${WD[d.getDay()]}, ${d.getDate()} ${MN[d.getMonth()]}</span>${w && w.t ? `<span>${esc(w.t)} ${esc(w.d)}</span>` : ""}${nx ? `<span class="nx"><i></i>${esc(nx[1])} ${soon}</span>` : ""}`, el = q(".nv-line", hero);
    if (el.dataset.s !== s) { el.dataset.s = s; el.innerHTML = s; }
    sky();
  }
  q(".nv-line", hero).addEventListener("click", () => { if (window.SkRail) window.SkRail.open("calendar"); });
  { const c = q("#clock"); if (c) c.addEventListener("pointerdown", (e) => e.stopImmediatePropagation(), true); }
  window.NvHero = {
    rect() { const r = hero.getBoundingClientRect(); return r.width ? { l: r.left, t: r.top, r: r.right, b: r.bottom } : null; },
    hidden(n) { const m = q(".nv-more", hero); m.hidden = !n; m.textContent = n === 1 ? "Ще 1 віджет чекає на більше вікно" : `Ще ${n} віджети чекають на більше вікно`; },
  };

  /* небо: сонце й місяць стоять там, де вони зараз насправді; зорі лише вночі. Перемальовується раз на п'ять хвилин. */
  const scene = q(".scene"), skyEl = h("div"); skyEl.id = "nvSky"; if (scene) scene.prepend(skyEl);
  let skyAt = "";
  function sky() {
    const d = new Date(), t = d.getHours() + d.getMinutes() / 60, code = ((ST.wxcache || {})[ST.wcity || "vas"] || {}).d || "", k = Math.floor(t * 12) + code + ST.desk; if (k === skyAt) return; skyAt = k;
    const mo = d.getMonth(), half = 4 + 4.3 * Math.sin(((mo - 2.2) / 12) * 2 * Math.PI) * 0.5 + 2, rise = 12.6 - half, set = 12.6 + half; // довжина дня за місяцем, широта Києва
    const isDay = t > rise && t < set, p = isDay ? (t - rise) / (set - rise) : ((t - set + 24) % 24) / (24 - (set - rise));
    const x = 12 + p * 76, y = 78 - Math.sin(p * Math.PI) * 60, edge = isDay ? Math.min(p, 1 - p) * 4 : 1, warm = isDay && edge < 0.6;
    let st = ""; if (!isDay) { let s = 7; const r = () => ((s = (s * 9301 + 49297) % 233280) / 233280); for (let i = 0; i < 70; i++) st += `<circle cx="${(r() * 1600).toFixed(0)}" cy="${(r() * 560).toFixed(0)}" r="${(0.5 + r() * 1.3).toFixed(1)}" opacity="${(0.2 + r() * 0.6).toFixed(2)}"/>`; }
    const cloud = /хмар|дощ|сніг|мряк|злив|туман|гроз/.test(code) ? `<g class="cl"><path d="M250 250q20-60 90-50 40-60 110-20 70-10 80 50 50 10 30 50H240q-40-10 10-30z"/><path d="M1080 170q16-46 70-38 30-46 84-16 54-8 62 38 38 8 24 38h-250q-30-8 10-22z"/></g>` : "";
    skyEl.innerHTML = `<svg viewBox="0 0 1600 900" preserveAspectRatio="xMidYMid slice"><g fill="var(--ink)">${st}</g>${cloud}</svg><b class="${isDay ? "sun" : "moon"}${warm ? " warm" : ""}" style="left:${x.toFixed(1)}%;top:${y.toFixed(1)}%"></b>`;
    body.classList.toggle("nv-day", isDay);
  }

  let last = "";
  setInterval(() => { if (document.hidden || current() !== "home") return; const n = new Date(), k = n.getHours() + ":" + n.getMinutes(); if (k !== last) { last = k; paintHome(); } }, 1000);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) paintHome(); });
  addEventListener("sk-account", paintHome); addEventListener("sk-tasks", paintHome);

  build(); paintHome(); renderDock();
  requestAnimationFrame(() => { sync(true); dispatchEvent(new Event("nv-hero")); });
})();
