/* Skynet · віджети столу: лише корисні, з реальними даними.
   Час, Погода, Задачі, Нотатки, Музика (що грає в Windows), Курс валют (НБУ), Біткоїн (CoinGecko),
   GitHub (вхід через GitHub або токен), Додатки (запуск із меню «Пуск»).
   Розміри S / M / L, розстановка лише в режимі редагування — інакше віджети не рухаються. */
(() => {
  "use strict";
  if (typeof ST === "undefined") return;
  const q = (s, r = document) => r.querySelector(s);
  const qa = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = (x) => String(x ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const pad = (n) => String(n).padStart(2, "0");
  const api = (p, o) => (window.SkBackend ? window.SkBackend.api(p, o) : Promise.reject(new Error("Backend недоступний")));
  const LS = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch (_) { return d; } };
  const LSset = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (_) {} };
  const say = (m) => { try { toast(m); } catch (_) {} };
  const ic = (d, w = 18) => `<svg viewBox="0 0 24 24" width="${w}" height="${w}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
  const SIZES = { s: [230, 160], m: [320, 210], l: [420, 300] };
  const VW = () => innerWidth - (parseFloat(document.documentElement.style.getPropertyValue("--side")) || 0); // бокова панель забирає частину ширини
  const TIERS = { sm: { s: [210, 160], m: [250, 210], l: [330, 290] }, md: { s: [230, 160], m: [320, 210], l: [420, 300] }, lg: { s: [260, 180], m: [360, 236], l: [470, 336] } };
  let tier = "";
  function fitSizes() { // тісне вікно — вужчі віджети, щоб не налазили на годинник; великий екран — трохи більші
    const k = VW() < 1300 ? "sm" : VW() >= 1800 ? "lg" : "md", changed = k !== tier; tier = k;
    if (changed) Object.keys(TIERS[k]).forEach((s) => { SIZES[s] = TIERS[k][s]; });
    return changed;
  }
  fitSizes();
  /* Положення віджета зберігається ЧАСТКОЮ вільного місця (fx, fy від 0 до 1), а не пікселями: розставлений у малому вікні
     віджет у повноекранному лишається на тому ж відносному місці, а не «злипається» до центру. */
  const X0 = 70, Y0 = 56, RX = 10, RY = 80;
  const spanOf = (w) => { const [ww, hh] = sizeXY(w); return [Math.max(1, VW() - ww - X0 - RX), Math.max(1, innerHeight - hh - Y0 - RY)]; };
  const clamp01 = (v) => Math.min(1, Math.max(0, v));
  // Розмір картки: у рівній розстановці колонка сама задає ширину й висоту (aw, ah), інакше — звичайний S/M/L.
  const sizeXY = (w) => (w.aw ? [w.aw, w.ah] : SIZES[w.s]);
  const pinned = () => !!(ST.skwPin || {})[ST.desk]; // людина сама розставила віджети цього стола
  /* Рівна розстановка: дві колонки дзеркально від годинника, що самі підлаштовуються під вікно. Годинник і поле вгорі
     лишаються вільні за будь-якої ширини. Діє, поки віджети не пересунули руками. */
  function columns(list) {
    const W = VW(), H = innerHeight, mid = W < 1240 ? Math.max(380, W * 0.42) : 600, side = W < 1240 ? 26 : Math.max(48, Math.round(W * 0.05)), gap = 18;
    document.documentElement.style.setProperty("--home-mid", Math.round(mid - 40) + "px");
    const cw = Math.round(Math.min(W >= 1800 ? 360 : 320, (W - mid) / 2 - side - 8)), top0 = 72, bottom = 104;
    const rank = { time: 0, weather: 1, tasks: 2, music: 3 }, sorted = [...list].sort((a, b) => (rank[a.t] ?? 9) - (rank[b.t] ?? 9));
    const cols = [[], []]; sorted.forEach((w, i) => cols[i % 2].push(w));
    cols.forEach((col, c) => {
      const n = col.length; if (!n) return;
      const hh = Math.max(120, Math.min(W >= 1800 ? 236 : 210, Math.floor((H - top0 - bottom - gap * (n - 1)) / n)));
      const y0 = Math.max(top0, Math.round((H - bottom + top0 - (hh * n + gap * (n - 1))) / 2) - 20);
      col.forEach((w, i) => { w.aw = cw; w.ah = hh; w.x = c ? W - side - cw : side; w.y = y0 + i * (hh + gap); });
    });
  }
  function frac(w) { const [sx, sy] = spanOf(w); w.fx = +clamp01((w.x - X0) / sx).toFixed(4); w.fy = +clamp01((w.y - Y0) / sy).toFixed(4); }
  function layout(w) { if (w.fx == null || w.fy == null) frac(w); const [sx, sy] = spanOf(w); w.x = Math.round(X0 + clamp01(w.fx) * sx); w.y = Math.round(Y0 + clamp01(w.fy) * sy); }

  /* ---------------- джерела даних ---------------- */
  const cache = {};
  async function cached(key, ttl, load) {
    const c = cache[key];
    if (c && Date.now() - c.at < ttl) return c.v;
    if (c && c.p) return c.p;
    const p = load().then((v) => { cache[key] = { v, at: Date.now() }; return v; }, (e) => { cache[key] = c ? { ...c, p: null } : undefined; throw e; });
    cache[key] = { ...(c || {}), p };
    return p;
  }
  const rates = () => cached("rates", 30 * 60e3, async () => {
    const r = await fetch("https://bank.gov.ua/NBUStatService/v1/statdirectory/exchange?json"); if (!r.ok) throw new Error("НБУ недоступний");
    const all = await r.json();
    return { date: (all[0] || {}).exchangedate || "", items: ["USD", "EUR", "PLN", "GBP"].map((c) => all.find((x) => x.cc === c)).filter(Boolean).map((x) => ({ cc: x.cc, rate: x.rate })) };
  });
  const btc = () => cached("btc", 60e3, async () => {
    const [p, ch] = await Promise.all([
      fetch("https://api.coingecko.com/api/v3/simple/price?ids=bitcoin&vs_currencies=usd&include_24hr_change=true&include_24hr_vol=true&include_market_cap=true").then((r) => r.json()),
      fetch("https://api.coingecko.com/api/v3/coins/bitcoin/market_chart?vs_currency=usd&days=1").then((r) => r.json()),
    ]);
    const b = p.bitcoin || {}; const series = (ch.prices || []).map((x) => x[1]);
    if (!b.usd) throw new Error("CoinGecko недоступний");
    return { usd: b.usd, change: b.usd_24h_change || 0, cap: b.usd_market_cap || 0, vol: b.usd_24h_vol || 0, series, hi: Math.max(...series), lo: Math.min(...series) };
  });
  const ghStatus = () => cached("ghs", 30e3, () => api("/integrations/github"));
  const ghSummary = () => cached("ghsum", 5 * 60e3, () => api("/github/summary"));
  const appsList = () => cached("apps", 5 * 60e3, () => api("/system/apps"));
  const DAILY = "skynet.design.daily-tasks", QN = "skynet.quick-notes";
  const localTasks = () => LS(DAILY, []);
  // «Сьогодні»: власні + задачі агента з бекенду (лише на сьогодні — календар показує далі)
  const tasks = () => [...localTasks(), ...(window.SkTasks ? window.SkTasks.today() : []).map((t) => ({ text: t.text + (t.time ? " · " + t.time : ""), done: t.done, remote: t.id }))];
  const setTasks = (l) => { LSset(DAILY, l.filter((t) => !t.remote)); dispatchEvent(new Event("sk-daily")); };

  /* ---------------- каталог віджетів ---------------- */
  const TYPES = {
    time: { name: "Час", desc: "Годинник, дата, світовий час", icon: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>' },
    weather: { name: "Погода", desc: "Зараз і на 5 днів", icon: '<circle cx="8" cy="9" r="3.2"/><path d="M9 19h8.5a3.5 3.5 0 0 0 .4-7 5 5 0 0 0-9.4 1.3A3 3 0 0 0 9 19z"/>' },
    tasks: { name: "Задачі", desc: "Справи на сьогодні", icon: '<path d="M9 6h11M9 12h11M9 18h11"/><path d="m3.5 6 1.5 1.5L7.5 5M3.5 12l1.5 1.5L7.5 11M3.5 18l1.5 1.5 2.5-2.5"/>' },
    notes: { name: "Нотатки", desc: "Швидкі думки під рукою", icon: '<path d="M5 4h11l3 3v13H5z"/><path d="M8 11h8M8 15h5"/>' },
    music: { name: "Музика", desc: "Що грає на комп'ютері, керування й гучність", icon: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="3"/>' },
    rates: { name: "Курс валют", desc: "Офіційний курс НБУ і конвертер", icon: '<path d="M4 7h13l-3-3M20 17H7l3 3"/>' },
    btc: { name: "Біткоїн", desc: "Ціна, зміна за добу, графік", icon: '<path d="M9 4v16M13 4v3M13 17v3M7 7h7a3 3 0 0 1 0 5H7m0 0h8a3 3 0 0 1 0 6H7"/>' },
    github: { name: "GitHub", desc: "Активність, внески, сповіщення", icon: '<path d="M9 19c-4 1.5-4-2-6-2.5M15 21v-3.5c0-1 .1-1.4-.5-2 2.8-.3 5.5-1.4 5.5-6a4.6 4.6 0 0 0-1.3-3.2 4.3 4.3 0 0 0-.1-3.2s-1-.3-3.5 1.3a12 12 0 0 0-6.2 0C6.5 2.8 5.4 3.1 5.4 3.1a4.3 4.3 0 0 0-.1 3.2A4.6 4.6 0 0 0 4 9.5c0 4.6 2.7 5.7 5.5 6-.6.6-.6 1.2-.5 2V21"/>' },
    apps: { name: "Додатки", desc: "Закріплені програми в один клік", icon: '<rect x="4" y="4" width="7" height="7" rx="2"/><rect x="13" y="4" width="7" height="7" rx="2"/><rect x="4" y="13" width="7" height="7" rx="2"/><path d="M16.5 13v7M13 16.5h7"/>' },
  };

  /* ---------------- стан розстановки ---------------- */
  const deskList = () => {
    ST.skw = ST.skw || {};
    // один раз: стандартний набір із чотирьох віджетів переставляємо рівно; стара розстановка лишається в ST.skwBackup
    const old = ST.skw[ST.desk];
    if (old && !ST.skwEven && old.map((x) => x.t).sort().join() === "music,tasks,time,weather") {
      const even = balanced();
      if (even) { ST.skwBackup = old; ST.skw[ST.desk] = even; ST.skwEven = 1; persist(); }
    }
    if (!ST.skw[ST.desk]) ST.skw[ST.desk] = defaults();
    return ST.skw[ST.desk];
  };
  const uid = () => Math.random().toString(36).slice(2, 9);
  // Рівна розстановка: дві однакові колонки по боках від годинника, дзеркально. Лише коли вікно досить широке.
  function balanced() {
    const [ww, hh] = SIZES.m, gap = 20, side = Math.max(70, Math.round(VW() * 0.05));
    if (VW() < 2 * (ww + side) + 600 || innerHeight < 2 * hh + gap + 140) return null;
    const top = Math.max(70, Math.round((innerHeight - 2 * hh - gap) / 2) - 40), right = VW() - ww - side;
    return [["time", side, top], ["tasks", side, top + hh + gap], ["weather", right, top], ["music", right, top + hh + gap]]
      .map(([t, x, y]) => { const w = { id: uid(), t, s: "m", x, y }; frac(w); return w; });
  }
  function defaults() {
    const even = balanced();
    if (even) return even;
    const out = [];
    [["weather", "m"], ["music", "m"], ["time", "s"], ["tasks", "s"]].forEach(([t, s]) => { const p = spot(s, out); const w = { id: uid(), t, s, x: p[0], y: p[1] }; frac(w); out.push(w); });
    return out;
  }
  function rectOf(w) { const [ww, hh] = sizeXY(w); return { l: w.x, t: w.y, r: w.x + ww, b: w.y + hh }; }
  function spot(size, list) {
    const [w, h] = SIZES[size], W = VW(), H = innerHeight, cx = W / 2, taken = list.map(rectOf);
    const free = (x, y) => !taken.some((r) => x < r.r + 14 && x + w > r.l - 14 && y < r.b + 14 && y + h > r.t - 14);
    for (const gap of [320, 215, 0]) { // спершу широка вільна зона навколо годинника й поля старту, у тісному вікні — вужча
      const avoidCenter = gap > 0;
      for (let x = W - w - 40; x >= 100; x -= 20) {
        for (let y = 80; y <= H - h - 110; y += 20) {
          if (avoidCenter && x < cx + gap && x + w > cx - gap && y < 580) continue;
          if (free(x, y)) return [x, y];
        }
      }
    }
    const n = list.length; // місця немає зовсім — сходинкою, щоб нічого не сховалось повністю
    return [Math.min(W - w - 20, 120 + n * 28), Math.min(H - h - 90, 90 + n * 28)];
  }
  const persist = () => { try { save(); } catch (_) {} };

  /* ---------------- рендер ---------------- */
  const root = () => q("#homeWidgets");
  let editing = false;

  function cardHTML(w, i) {
    const T = TYPES[w.t], [ww, hh] = sizeXY(w);
    return `<div class="skw sz-${w.s}" data-id="${w.id}" data-t="${w.t}" style="left:${w.x}px;top:${w.y}px;width:${ww}px;height:${hh}px;--d:${i * 55}ms">
      <div class="skw-in"><div class="skw-h">${ic(T.icon, 14)}<span>${T.name}</span><i class="sp"></i><span class="skw-x" data-x></span></div><div class="skw-b"></div></div>
      <div class="skw-edit"><button data-size="s" class="${w.s === "s" ? "on" : ""}">S</button><button data-size="m" class="${w.s === "m" ? "on" : ""}">M</button><button data-size="l" class="${w.s === "l" ? "on" : ""}">L</button><button data-rm aria-label="Прибрати">${ic('<path d="M6 6l12 12M18 6 6 18"/>', 13)}</button></div></div>`;
  }
  /* Позиції з часток під поточний розмір вікна. Якщо віджети через тісноту наклались — пізніший тимчасово відсувається
     на вільне місце; збережені частки (fx, fy) при цьому не змінюються, тож у більшому вікні все повертається на місце. */
  function arrange(list) {
    if (!pinned()) return columns(list);
    document.documentElement.style.removeProperty("--home-mid");
    list.forEach((w) => { delete w.aw; delete w.ah; layout(w); });
    const overlap = (p, r) => p.l < r.r + 10 && p.r > r.l - 10 && p.t < r.b + 10 && p.b > r.t - 10;
    list.forEach((w, i) => { const prev = list.slice(0, i); if (prev.some((o) => overlap(rectOf(w), rectOf(o)))) { const p = spot(w.s, prev); w.x = p[0]; w.y = p[1]; } });
  }
  function reflow() { // зміна розміру вікна: лише переставляємо наявні картки, без перемальовування вмісту
    if (fitSizes()) return renderAll(false);
    const L = root(); if (!L) return;
    const list = deskList(); arrange(list);
    qa(".skw", L).forEach((el) => { const w = list.find((x) => x.id === el.dataset.id); if (w) { const [ww, hh] = sizeXY(w); Object.assign(el.style, { left: w.x + "px", top: w.y + "px", width: ww + "px", height: hh + "px" }); } });
  }
  function renderAll(anim) {
    const L = root(); if (!L) return;
    const list = deskList();
    arrange(list);
    persist();
    L.innerHTML = list.filter((w) => TYPES[w.t]).map(cardHTML).join(""); // невідомий тип (ще не завантажився додатковий віджет) пропускаємо
    L.classList.toggle("sk-anim", !!anim);
    qa(".skw", L).forEach((el) => fill(el));
  }
  window.renderHomeWidgets = function (anim) { renderAll(anim); };

  function fill(el, light) {
    const w = deskList().find((x) => x.id === el.dataset.id); if (!w) return;
    const b = q(".skw-b", el);
    try { W[w.t](b, w.s, el, light); } catch (e) { b.innerHTML = `<div class="skw-empty">${esc(e.message)}</div>`; }
  }
  const refreshType = (t, light) => qa(`.skw[data-t="${t}"]`, root() || document).forEach((el) => fill(el, light));
  const set = (b, sig, html) => { if (b.dataset.sig !== sig) { b.dataset.sig = sig; b.innerHTML = html; return true; } return false; };
  const loading = (b) => { if (!b.dataset.sig) b.innerHTML = '<div class="skw-load"><i></i><i></i><i></i></div>'; };
  const failed = (b, msg, retry) => set(b, "err:" + msg, `<div class="skw-empty">${esc(msg)}${retry ? `<button class="skw-btn" data-retry="${retry}">Ще раз</button>` : ""}</div>`);

  /* ---------------- віджети ---------------- */
  const W = {
    time(b, s) {
      const d = new Date(), hm = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
      const date = d.toLocaleDateString("uk-UA", { weekday: "long", day: "numeric", month: "long" });
      const prog = ((d.getHours() * 60 + d.getMinutes()) / 1440) * 100;
      const zones = [["Лондон", "Europe/London"], ["Нью-Йорк", "America/New_York"], ["Токіо", "Asia/Tokyo"]];
      const world = s === "l" ? `<div class="skw-zones">${zones.map(([n, tz]) => `<div><small>${n}</small><b>${d.toLocaleTimeString("uk-UA", { timeZone: tz, hour: "2-digit", minute: "2-digit" })}</b></div>`).join("")}</div>` : "";
      set(b, "t" + hm + s, `<div class="skw-time"><b>${hm}</b>${s !== "s" ? `<em data-sec>${pad(d.getSeconds())}</em>` : ""}</div><div class="skw-sub">${date}</div>${s !== "s" ? `<div class="skw-bar" title="Минуло доби"><i style="width:${prog.toFixed(1)}%"></i></div>` : ""}${world}`);
      const sec = q("[data-sec]", b); if (sec) sec.textContent = pad(d.getSeconds());
    },
    weather(b, s) {
      const c = (ST.wxcache || {})[ST.wcity || "vas"];
      if (!c) { loading(b); try { loadWeather(); } catch (_) {} return; }
      const city = (ST.wcity || "vas") === "kyiv" ? "Київ" : "Васильків";
      const days = (c.fc || []).slice(0, s === "s" ? 0 : 5);
      set(b, "w" + JSON.stringify(c) + s, `<div class="skw-wx"><b>${esc(c.t)}</b><div><strong>${esc(c.d)}</strong><span>${city}${s === "l" ? ` · вітер ${c.w ?? "—"} км/год · вологість ${c.h ?? "—"}%` : ""}</span></div></div>${days.length ? `<div class="skw-days">${days.map((f) => `<div><small>${esc(f[0])}</small><i>${f[2]}</i><b>${f[1]}°</b></div>`).join("")}</div>` : ""}${s === "l" ? `<div class="skw-row2"><button class="skw-btn" data-city="vas">Васильків</button><button class="skw-btn" data-city="kyiv">Київ</button></div>` : ""}`);
    },
    tasks(b, s) {
      const l = tasks(), done = l.filter((t) => t.done).length, max = s === "s" ? 3 : s === "m" ? 4 : 8;
      set(b, "k" + JSON.stringify(l) + s, `<div class="skw-count"><b>${done}</b><span>/ ${l.length} виконано</span></div><div class="skw-list">${l.slice(0, max).map((t, i) => `<label class="skw-task${t.done ? " done" : ""}"><input type="checkbox" data-task="${i}" ${t.done ? "checked" : ""}><span>${esc(t.text)}</span></label>`).join("") || '<div class="skw-muted">Справ немає — додай першу</div>'}</div>${s !== "s" ? '<input class="skw-in2" data-addtask placeholder="Нова задача, Enter" maxlength="80">' : ""}`);
    },
    notes(b, s) {
      const l = LS(QN, []);
      if (s === "s") return set(b, "n" + JSON.stringify(l[0] || null), l[0] ? `<p class="skw-note">${esc(l[0].text)}</p><div class="skw-muted">${new Date(l[0].t).toLocaleString("uk-UA", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</div>` : '<div class="skw-muted">Нотаток ще немає</div>');
      set(b, "n" + JSON.stringify(l.slice(0, 6)) + s, `<textarea class="skw-in2 skw-ta" data-note placeholder="Думка… Ctrl+Enter — зберегти" maxlength="2000"></textarea><div class="skw-list">${l.slice(0, s === "m" ? 2 : 5).map((n, i) => `<div class="skw-nrow"><span>${esc(n.text)}</span><button data-rmnote="${i}" aria-label="Видалити">×</button></div>`).join("")}</div>`);
    },
    music(b, s, el) {
      const M = window.SkMedia, n = M && M.current();
      const prevDisc = q(".skw-disc", b), prevTrack = b.dataset.track, trackKey = n ? n.title + "|" + n.artist : "";
      const prevClone = prevDisc ? prevDisc.cloneNode(true) : null;
      setTimeout(() => { // після перемальовування: якщо трек інший — стара платівка від'їжджає, нова приїжджає
        if (prevClone && prevTrack && trackKey && prevTrack !== trackKey) { const nd = q(".skw-disc", b); if (nd && window.SkDiscSwap) window.SkDiscSwap(prevClone, nd); }
        b.dataset.track = trackKey;
      }, 0);
      const cover = n && n.cover ? `style="background-image:url('${String(n.cover).replace(/'/g, "%27")}')"` : "";
      const sig = n ? [n.src, n.title, n.artist, n.cover || "", s].join("|") : "none" + s;
      const disc = `<div class="skw-disc${n && n.playing ? " play" : ""}"><div class="lbl" ${cover}></div></div>`;
      if (!n) {
        set(b, sig, `<div class="skw-mus">${disc}<div class="meta"><b>Нічого не грає</b><span>Увімкни музику в будь-якому плеєрі</span>${s !== "s" ? '<button class="skw-btn" data-ownmusic>Свої файли</button>' : ""}</div></div>`);
      } else {
        set(b, sig, `<div class="skw-mus">${disc}<div class="meta"><b>${esc(n.title)}</b><span>${esc(n.artist || n.app || "")}</span>
          <div class="skw-ctl"><button data-m="prev" aria-label="Попередній">${ic('<path d="M7 5v14M19 5l-9 7 9 7z" fill="currentColor"/>', 14)}</button><button class="main" data-m="toggle" aria-label="Грати або пауза"></button><button data-m="next" aria-label="Наступний">${ic('<path d="M17 5v14M5 5l9 7-9 7z" fill="currentColor"/>', 14)}</button></div></div></div>
          ${s !== "s" ? `<div class="skw-seek"><span data-pos>0:00</span><input type="range" class="sk-range" data-seek min="0" max="1000" aria-label="Перемотка"><span data-dur>0:00</span></div>` : ""}
          ${s === "l" ? `<div class="skw-vol">${ic('<path d="M4 9v6h4l5 4V5L8 9z"/><path d="M16 9a4 4 0 0 1 0 6"/>', 16)}<input type="range" class="sk-range" data-vol min="0" max="100" aria-label="Гучність"><small>${esc(n.app || "")}</small></div>` : ""}`);
      }
      if (!n) return;
      const disk = q(".skw-disc", b); disk.classList.toggle("play", !!n.playing);
      const main = q(".main", b), want = n.playing ? "p" : "s";
      if (main.dataset.i !== want) { main.dataset.i = want; main.innerHTML = ic(n.playing ? '<path d="M7 5h3v14H7zM14 5h3v14h-3z" fill="currentColor"/>' : '<path d="M8 5l11 7-11 7z" fill="currentColor"/>', 15); }
      const fmt = (x) => { x = Math.max(0, Math.floor(x || 0)); return Math.floor(x / 60) + ":" + pad(x % 60); };
      const sk = q("[data-seek]", b);
      if (sk && document.activeElement !== sk && !el.dataset.seeking) { const f = n.duration ? n.position / n.duration : 0; sk.value = Math.round(f * 1000); sk.style.setProperty("--v", (f * 100).toFixed(1) + "%"); }
      const pe = q("[data-pos]", b); if (pe) pe.textContent = fmt(n.position);
      const de = q("[data-dur]", b); if (de) de.textContent = fmt(n.duration);
      const vo = q("[data-vol]", b); if (vo && document.activeElement !== vo && n.volume != null) { vo.value = Math.round(n.volume * 100); vo.style.setProperty("--v", Math.round(n.volume * 100) + "%"); }
    },
    rates(b, s) {
      rates().then((r) => {
        const items = r.items.slice(0, s === "s" ? 2 : 4);
        set(b, "r" + JSON.stringify(r) + s, `<div class="skw-rates">${items.map((x) => `<div><small>${x.cc}</small><b>${x.rate.toFixed(2)}</b><span>₴</span></div>`).join("")}</div>${s === "l" ? `<div class="skw-conv"><input class="skw-in2" data-conv type="number" min="0" value="100" aria-label="Сума"><select class="skw-in2" data-convcc>${r.items.map((x) => `<option>${x.cc}</option>`).join("")}</select><b data-convres></b></div>` : ""}<div class="skw-muted">НБУ на ${esc(r.date)}</div>`);
        convert(b, r);
      }, () => failed(b, "Курс недоступний", "rates"));
      loading(b);
    },
    btc(b, s) {
      btc().then((d) => {
        const up = d.change >= 0, path = spark(d.series, s === "l" ? 360 : s === "m" ? 270 : 190, s === "l" ? 120 : s === "m" ? 70 : 40);
        const money = (v) => "$" + Math.round(v).toLocaleString("en-US");
        set(b, "b" + d.usd + s, `<div class="skw-btc"><b>${money(d.usd)}</b><span class="${up ? "up" : "down"}">${up ? "▲" : "▼"} ${Math.abs(d.change).toFixed(2)}%</span></div>
          <svg class="skw-spark ${up ? "up" : "down"}" viewBox="0 0 ${path.w} ${path.h}" preserveAspectRatio="none"><defs><linearGradient id="g${s}" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="currentColor" stop-opacity=".35"/><stop offset="1" stop-color="currentColor" stop-opacity="0"/></linearGradient></defs><path d="${path.area}" fill="url(#g${s})"/><path d="${path.line}" fill="none" stroke="currentColor" stroke-width="1.8"/></svg>
          ${s !== "s" ? `<div class="skw-row2 skw-muted"><span>мін ${money(d.lo)}</span><span>макс ${money(d.hi)}</span>${s === "l" ? `<span>обіг ${(d.vol / 1e9).toFixed(1)} млрд</span>` : ""}</div>` : ""}`);
      }, () => failed(b, "CoinGecko недоступний", "btc"));
      loading(b);
    },
    github(b, s) {
      ghStatus().then((st) => {
        if (!st.connected) return set(b, "gh-off" + s, `<div class="skw-empty"><span>GitHub не підключено</span><button class="skw-btn main" data-ghconnect>Підключити</button></div>`);
        ghSummary().then((g) => {
          const weeks = s === "s" ? 10 : s === "m" ? 16 : 22, days = g.days.slice(-weeks * 7);
          const cells = days.map((d) => `<i class="l${d.level}" title="${esc(d.date)}: ${d.count}"></i>`).join("");
          const ev = s === "s" ? [] : g.events.slice(0, s === "m" ? 1 : 4);
          set(b, "gh" + JSON.stringify([g.total_contributions, g.events[0], g.notifications]) + s, `<div class="skw-gh"><img src="${esc(g.user.avatar_url)}" alt=""><div><b>${esc(g.user.login)}</b><span>${g.total_contributions} внесків за рік</span></div>${g.notifications != null ? `<em class="skw-badge" title="Сповіщення">${g.notifications}</em>` : ""}</div>
            <div class="skw-heat" style="--w:${weeks}">${cells}</div>${ev.map((e) => `<a class="skw-ev" data-href="${esc(e.url)}"><b>${esc(e.repo.split("/")[1] || e.repo)}</b><span>${esc(e.title)}</span></a>`).join("")}`);
        }, (e) => failed(b, e.message, "github"));
      }, (e) => failed(b, e.message, "github"));
      loading(b);
    },
    apps(b, s) {
      const pinned = ST.skApps || [];
      const max = s === "s" ? 4 : s === "m" ? 6 : 12;
      set(b, "a" + JSON.stringify(pinned) + s, `<div class="skw-apps">${pinned.slice(0, max).map((a) => `<button class="skw-app" data-launch="${esc(a.id)}" title="${esc(a.name)}"><i style="--h:${hue(a.name)}">${esc(a.name.trim()[0] || "?")}</i><span>${esc(a.name)}</span></button>`).join("")}<button class="skw-app add" data-pickapps title="Закріпити додатки"><i>+</i><span>Додати</span></button></div>`);
    },
  };
  const hue = (s) => [...s].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 360, 7);
  function spark(series, w, h) {
    if (series.length < 2) return { w, h, line: "", area: "" };
    const lo = Math.min(...series), hi = Math.max(...series), k = (hi - lo) || 1, step = w / (series.length - 1);
    const pts = series.map((v, i) => [i * step, h - 4 - ((v - lo) / k) * (h - 8)]);
    const line = "M" + pts.map((p) => p[0].toFixed(1) + " " + p[1].toFixed(1)).join(" L");
    return { w, h, line, area: line + ` L${w} ${h} L0 ${h} Z` };
  }
  function convert(b, r) {
    const a = q("[data-conv]", b), c = q("[data-convcc]", b), o = q("[data-convres]", b); if (!a || !c || !o) return;
    const x = r.items.find((i) => i.cc === c.value), v = parseFloat(a.value) || 0;
    o.textContent = x ? `= ${(v * x.rate).toLocaleString("uk-UA", { maximumFractionDigits: 2 })} ₴` : "";
  }

  /* ---------------- події всередині віджетів ---------------- */
  document.addEventListener("click", async (e) => {
    const t = e.target.closest && e.target.closest("#homeWidgets [data-retry],#homeWidgets [data-city],#homeWidgets [data-m],#homeWidgets [data-ownmusic],#homeWidgets [data-ghconnect],#homeWidgets [data-launch],#homeWidgets [data-pickapps],#homeWidgets [data-rmnote],#homeWidgets [data-href],#homeWidgets [data-size],#homeWidgets [data-rm]");
    if (!t) return;
    const card = t.closest(".skw"), d = t.dataset;
    if (d.retry) { delete cache[d.retry === "github" ? "ghs" : d.retry]; delete cache.ghsum; refreshType(d.retry); }
    else if (d.city) { ST.wcity = d.city; persist(); refreshType("weather"); }
    else if (d.m && window.SkMedia) { t.classList.add("tap"); setTimeout(() => t.classList.remove("tap"), 300); await window.SkMedia.control(d.m); setTimeout(() => refreshType("music"), 350); }
    else if (d.ownmusic != null) { const inp = Object.assign(document.createElement("input"), { type: "file", accept: "audio/*", multiple: true }); inp.onchange = () => window.SkMedia && window.SkMedia.addFiles(inp.files); inp.click(); }
    else if (d.ghconnect != null) openGitHub();
    else if (d.launch) { t.classList.add("tap"); setTimeout(() => t.classList.remove("tap"), 400); try { await api(`/system/apps/${encodeURIComponent(d.launch)}/launch`, { method: "POST" }); } catch (err) { say(err.message); } }
    else if (d.pickapps != null) openAppPicker();
    else if (d.rmnote != null) { const l = LS(QN, []); l.splice(+d.rmnote, 1); LSset(QN, l); refreshType("notes"); }
    else if (d.href) openExternal(d.href);
    else if (d.size && card) { const w = deskList().find((x) => x.id === card.dataset.id); if (w) { w.s = d.size; persist(); resizeCard(card, w); } }
    else if (d.rm != null && card) { const list = deskList(), i = list.findIndex((x) => x.id === card.dataset.id); if (i >= 0) { list.splice(i, 1); persist(); card.classList.add("bye"); setTimeout(() => card.remove(), 320); } }
  });
  document.addEventListener("change", (e) => {
    const t = e.target;
    if (t.matches("#homeWidgets [data-task]")) { const l = tasks(); const x = l[+t.dataset.task]; if (x && x.remote) window.SkTasks.toggle(x.remote, t.checked); else if (x) { x.done = t.checked; setTasks(l); } }
    if (t.matches("#homeWidgets [data-convcc]")) rates().then((r) => convert(t.closest(".skw-b"), r));
    if (t.matches("#homeWidgets [data-seek]")) { const card = t.closest(".skw"); delete card.dataset.seeking; window.SkMedia && window.SkMedia.control("seek", t.value / 1000); }
  });
  document.addEventListener("input", (e) => {
    const t = e.target;
    if (t.matches("#homeWidgets [data-conv]")) rates().then((r) => convert(t.closest(".skw-b"), r));
    if (t.matches("#homeWidgets [data-seek]")) { t.closest(".skw").dataset.seeking = "1"; t.style.setProperty("--v", t.value / 10 + "%"); }
    if (t.matches("#homeWidgets [data-vol]")) { t.style.setProperty("--v", t.value + "%"); window.SkMedia && window.SkMedia.control("volume", t.value / 100); }
  });
  document.addEventListener("keydown", (e) => {
    const t = e.target;
    if (t.matches && t.matches("#homeWidgets [data-addtask]") && e.key === "Enter" && t.value.trim()) { setTasks([...localTasks(), { text: t.value.trim(), done: false }]); t.value = ""; }
    if (t.matches && t.matches("#homeWidgets [data-note]") && e.key === "Enter" && (e.ctrlKey || e.metaKey) && t.value.trim()) { const l = LS(QN, []); l.unshift({ text: t.value.trim(), t: Date.now() }); LSset(QN, l.slice(0, 50)); t.value = ""; refreshType("notes"); }
  });
  addEventListener("sk-daily", () => refreshType("tasks"));
  addEventListener("storage", (e) => { if (e.key === QN) refreshType("notes"); if (e.key === DAILY) refreshType("tasks"); });

  /* ---------------- розстановка: перетягування й розмір ---------------- */
  function resizeCard(card, w) {
    if (!pinned()) { (ST.skwPin = ST.skwPin || {})[ST.desk] = 1; deskList().forEach((x) => { delete x.aw; delete x.ah; frac(x); }); persist(); reflow(); }
    const [ww, hh] = SIZES[w.s];
    layout(w);
    Object.assign(card.style, { width: ww + "px", height: hh + "px", left: w.x + "px", top: w.y + "px" });
    card.className = card.className.replace(/sz-[sml]/, "sz-" + w.s);
    qa("[data-size]", card).forEach((b) => b.classList.toggle("on", b.dataset.size === w.s));
    delete q(".skw-b", card).dataset.sig; setTimeout(() => fill(card), 180);
  }
  document.addEventListener("pointerdown", (e) => {
    if (e.button) return;
    const card = e.target.closest && e.target.closest("#homeWidgets .skw"); if (!card || e.target.closest(".skw-edit,.skw-x")) return;
    if (!editing && !e.target.closest(".skw-h")) return; // поза режимом розстановки тягнемо за заголовок
    e.preventDefault();
    const w = deskList().find((x) => x.id === card.dataset.id); if (!w) return;
    const sx = e.clientX, sy = e.clientY, ox = w.x, oy = w.y, [ww, hh] = sizeXY(w);
    card.classList.add("drag"); card.setPointerCapture(e.pointerId);
    const mv = (m) => {
      w.x = Math.round(Math.max(X0, Math.min(VW() - ww - RX, ox + m.clientX - sx)) / 10) * 10;
      w.y = Math.round(Math.max(Y0, Math.min(innerHeight - hh - RY, oy + m.clientY - sy)) / 10) * 10;
      card.style.left = w.x + "px"; card.style.top = w.y + "px";
    };
    const up = () => { card.removeEventListener("pointermove", mv); card.removeEventListener("pointerup", up); card.classList.remove("drag"); if (w.x === ox && w.y === oy) return; const pin = !pinned(); if (pin) (ST.skwPin = ST.skwPin || {})[ST.desk] = 1; deskList().forEach((x) => { if (pin || x === w) { delete x.aw; delete x.ah; frac(x); } }); persist(); if (pin) reflow(); };
    card.addEventListener("pointermove", mv); card.addEventListener("pointerup", up);
  });
  const bar = document.createElement("div"); bar.id = "skwBar";
  bar.innerHTML = `<span>Перетягуй віджети · S / M / L — розмір</span><button class="skw-btn" data-wadd>+ Віджет</button><button class="skw-btn main" data-wdone>Готово</button>`;
  document.body.append(bar);
  bar.addEventListener("click", (e) => { if (e.target.closest("[data-wdone]")) setEdit(false); if (e.target.closest("[data-wadd]")) openGallery(); });
  function setEdit(on) { editing = on; document.body.classList.toggle("sk-wedit", on); if (!on) persist(); }
  /* ---------------- правий клік: меню столу ---------------- */
  const cm = document.createElement("div"); cm.id = "skwCtx"; document.body.append(cm);
  const hideCtx = () => cm.classList.remove("on");
  const showCtx = (x, y, items) => {
    cm.innerHTML = items.map((it) => it === "-" ? "<hr>" : `<button data-c="${it[0]}"${it[2] ? ' class="on"' : ""}>${it[1]}</button>`).join("");
    cm.classList.add("on");
    const r = cm.getBoundingClientRect();
    cm.style.left = Math.min(x, innerWidth - r.width - 8) + "px"; cm.style.top = Math.min(y, innerHeight - r.height - 8) + "px";
  };
  let ctxCard = null;
  document.addEventListener("contextmenu", (e) => {
    const t = e.target; if (!t.closest) return;
    if (document.body.classList.contains("sk-full") || t.closest(".win,#dock,.approved-island-frame,#skwGal,#skwBar,#notch,#skwCtx,input,textarea,.sk-cmp,.sk-menu")) return;
    const card = t.closest("#homeWidgets .skw");
    if (!card && !t.closest("#home,#homeWidgets,.scene,body")) return;
    e.preventDefault(); ctxCard = card;
    const w = card && deskList().find((x) => x.id === card.dataset.id);
    showCtx(e.clientX, e.clientY, [
      ...(w ? [["size-s", "Розмір S", w.s === "s"], ["size-m", "Розмір M", w.s === "m"], ["size-l", "Розмір L", w.s === "l"], ["rm", "Прибрати віджет"], "-"] : []),
      ["add", "Додати віджет…"], ["edit", editing ? "Завершити розстановку" : "Розставити віджети"],
      ...(pinned() ? [["even", "Вирівняти як було"]] : []),
    ]);
  });
  document.addEventListener("pointerdown", (e) => { if (!e.target.closest("#skwCtx")) hideCtx(); }, true);
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") hideCtx(); });
  addEventListener("blur", hideCtx);
  cm.addEventListener("click", (e) => {
    const b = e.target.closest("[data-c]"); if (!b) return; const c = b.dataset.c; hideCtx();
    if (c === "add") openGallery();
    else if (c === "edit") setEdit(!editing);
    else if (c === "even") { delete ST.skwPin[ST.desk]; persist(); renderAll(true); }
    else if (ctxCard) {
      const list = deskList(), i = list.findIndex((x) => x.id === ctxCard.dataset.id); if (i < 0) return;
      if (c === "rm") { list.splice(i, 1); persist(); renderAll(false); }
      else if (c.startsWith("size-")) { list[i].s = c.slice(5); persist(); resizeCard(ctxCard, list[i]); }
    }
  });

  /* ---------------- каталог: компактна панель збоку, екран лишається видно ---------------- */
  const gal = document.createElement("div"); gal.id = "skwGal"; document.body.append(gal);
  const sizeOf = (t) => (TYPES[t] && TYPES[t].size) || (["music", "github", "btc", "weather"].includes(t) ? "m" : "s");
  function paintGallery() {
    const on = new Map(deskList().map((w) => [w.t, w]));
    gal.innerHTML = `<div class="skw-tray"><div class="skw-th"><b>Віджети</b><i class="sp"></i><button class="skw-btn" data-gedit title="Перетягувати й міняти розмір">Розставити</button><button class="skw-btn" data-gclose aria-label="Закрити">✕</button></div>
      <div class="skw-tl">${Object.entries(TYPES).map(([t, T]) => `<button class="skw-pv${on.has(t) ? " on" : ""}" data-gadd="${t}"><span class="pv" data-pv="${t}"></span><span class="nm">${T.name}</span><em>${on.has(t) ? "На столі · прибрати" : "Додати"}</em></button>`).join("")}</div></div>`;
    qa("[data-pv]", gal).forEach((box) => {
      const t = box.dataset.pv, size = sizeOf(t), [ww, hh] = SIZES[size];
      const card = document.createElement("div"); card.className = "skw sz-" + size + " skw-static"; card.style.cssText = `width:${ww}px;height:${hh}px`;
      card.innerHTML = `<div class="skw-in"><div class="skw-h">${ic(TYPES[t].icon, 14)}<span>${TYPES[t].name}</span></div><div class="skw-b"></div></div>`;
      box.append(card); box.style.setProperty("--k", (160 / ww).toFixed(3)); box.style.height = Math.round(hh * (160 / ww)) + "px";
      try { W[t](q(".skw-b", card), size, card, true); } catch (_) { q(".skw-b", card).innerHTML = `<div class="skw-empty">${esc(TYPES[t].desc)}</div>`; }
    });
  }
  window.openGallery = function () { paintGallery(); gal.classList.add("on"); };
  window.closeGallery = () => gal.classList.remove("on");
  gal.addEventListener("click", (e) => {
    if (e.target.closest("[data-gclose]")) return closeGallery();
    if (e.target.closest("[data-gedit]")) { closeGallery(); setEdit(true); return; }
    const add = e.target.closest("[data-gadd]"); if (!add) return;
    const t = add.dataset.gadd, list = deskList(), have = list.findIndex((w) => w.t === t);
    if (have >= 0) { list.splice(have, 1); persist(); renderAll(false); paintGallery(); return; }
    const s = sizeOf(t), p = spot(s, list), id = uid();
    const nw = { id, t, s, x: p[0], y: p[1] }; frac(nw); list.push(nw); persist(); renderAll(false);
    const el = q(`#homeWidgets .skw[data-id="${id}"]`);
    if (el) { el.classList.add("born"); el.classList.add("skw-flash"); setTimeout(() => el.classList.remove("skw-flash"), 1400); }
    dispatchEvent(new CustomEvent("skw-added", { detail: t }));
    paintGallery();
  });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && gal.classList.contains("on")) closeGallery(); });

  /* ---------------- GitHub: підключення ---------------- */
  const dlg = document.createElement("div"); dlg.id = "skwDlg"; document.body.append(dlg);
  const closeDlg = () => dlg.classList.remove("on");
  dlg.addEventListener("click", (e) => { if (e.target === dlg || e.target.closest("[data-dclose]")) closeDlg(); });
  let polling = 0;
  async function openGitHub() {
    let st = {}; try { st = await ghStatus(); } catch (_) {}
    dlg.innerHTML = `<div class="skw-sheet small"><div class="skw-gh2"><b>Підключити GitHub</b><i class="sp"></i><button class="skw-btn" data-dclose>Закрити</button></div>
      <section><h4>Вхід через GitHub</h4><p class="skw-muted">Підтверджуєш вхід на github.com — пароль Skynet не бачить.${st.device_flow ? "" : " Потрібен Client ID OAuth-застосунку (GitHub → Settings → Developer settings → OAuth Apps, увімкни Device Flow)."}</p>
        ${st.device_flow ? "" : '<input class="skw-in2" data-cid placeholder="Client ID OAuth-застосунку" autocomplete="off">'}
        <button class="skw-btn main" data-device>Увійти через GitHub</button><div class="skw-code" data-code></div></section>
      <section><h4>Або токен доступу</h4><p class="skw-muted">GitHub → Settings → Developer settings → Personal access tokens. Достатньо прав на читання профілю; для сповіщень — «notifications».</p>
        <input class="skw-in2" data-token type="password" placeholder="ghp_… або github_pat_…" autocomplete="off"><button class="skw-btn" data-savetoken>Зберегти токен</button>
        <a class="skw-link" data-href="https://github.com/settings/tokens">Відкрити сторінку токенів</a></section>
      <div class="skw-stat" data-gstat></div></div>`;
    dlg.classList.add("on");
  }
  dlg.addEventListener("click", async (e) => {
    const stat = q("[data-gstat]", dlg), sayStat = (cls, m) => { stat.className = "skw-stat " + cls; stat.textContent = m; };
    if (e.target.closest("[data-href]")) return openExternal(e.target.closest("[data-href]").dataset.href);
    if (e.target.closest("[data-savetoken]")) {
      const v = (q("[data-token]", dlg).value || "").trim(); if (!v) return sayStat("err", "Встав токен");
      try { const r = await api("/integrations/github", { method: "PUT", body: JSON.stringify({ token: v }) }); sayStat("ok", `Підключено: ${r.login}`); done(); } catch (err) { sayStat("err", err.message); }
    }
    if (e.target.closest("[data-device]")) {
      const cidEl = q("[data-cid]", dlg), body = cidEl ? { client_id: cidEl.value.trim() } : {};
      try {
        const c = await api("/integrations/github/device", { method: "POST", body: JSON.stringify(body) });
        q("[data-code]", dlg).innerHTML = `<span>Введи код на github.com:</span><b>${esc(c.user_code)}</b><button class="skw-btn" data-href="${esc(c.verification_uri)}">Відкрити github.com/login/device</button><small class="skw-muted">Чекаю підтвердження…</small>`;
        openExternal(c.verification_uri);
        clearTimeout(polling);
        const tick = async (iv) => {
          try {
            const r = await api("/integrations/github/device/poll", { method: "POST" });
            if (r.status === "connected") { sayStat("ok", `Підключено: ${r.login}`); return done(); }
            polling = setTimeout(() => tick(r.status === "slow_down" ? iv + 5 : iv), iv * 1000);
          } catch (err) { sayStat("err", err.message); }
        };
        polling = setTimeout(() => tick(c.interval || 5), (c.interval || 5) * 1000);
      } catch (err) { sayStat("err", err.message); }
    }
  });
  function done() { delete cache.ghs; delete cache.ghsum; setTimeout(closeDlg, 900); refreshType("github"); }

  /* ---------------- Додатки: вибір закріплених ---------------- */
  async function openAppPicker() {
    dlg.innerHTML = `<div class="skw-sheet small"><div class="skw-gh2"><b>Закріплені додатки</b><i class="sp"></i><button class="skw-btn main" data-dclose>Готово</button></div><input class="skw-in2" data-appq placeholder="Пошук програм…" autocomplete="off"><div class="skw-applist"><div class="skw-load"><i></i><i></i><i></i></div></div></div>`;
    dlg.classList.add("on");
    let all = [];
    try { all = await appsList(); } catch (err) { q(".skw-applist", dlg).innerHTML = `<div class="skw-empty">${esc(err.message)}</div>`; return; }
    const draw = () => {
      const qv = (q("[data-appq]", dlg).value || "").toLowerCase(), pinned = new Set((ST.skApps || []).map((a) => a.id));
      q(".skw-applist", dlg).innerHTML = all.filter((a) => a.name.toLowerCase().includes(qv)).slice(0, 80).map((a) => `<label class="skw-arow"><input type="checkbox" data-pin="${esc(a.id)}" data-name="${esc(a.name)}" ${pinned.has(a.id) ? "checked" : ""}><i style="--h:${hue(a.name)}">${esc(a.name[0])}</i><span>${esc(a.name)}</span></label>`).join("") || '<div class="skw-empty">Нічого не знайдено</div>';
    };
    draw();
    q("[data-appq]", dlg).addEventListener("input", draw);
    q(".skw-applist", dlg).addEventListener("change", (e) => {
      const c = e.target.closest("[data-pin]"); if (!c) return;
      ST.skApps = (ST.skApps || []).filter((a) => a.id !== c.dataset.pin);
      if (c.checked) ST.skApps.push({ id: c.dataset.pin, name: c.dataset.name });
      persist(); refreshType("apps");
    });
  }

  /* ---------------- зовнішні посилання: у системний браузер ---------------- */
  function openExternal(url) {
    if (!/^https:\/\//.test(url)) return;
    if (window.SkBackend && window.__TAURI__) api("/system/open-url", { method: "POST", body: JSON.stringify({ url }) }).catch((e) => say(e.message));
    else window.open(url, "_blank", "noopener");
  }
  window.SkOpenExternal = openExternal;
  document.addEventListener("click", (e) => {
    const a = e.target.closest && e.target.closest('a[target="_blank"][href^="https://"]');
    if (a && window.__TAURI__) { e.preventDefault(); openExternal(a.href); }
  }, true);

  /* ---------------- оновлення ---------------- */
  setInterval(() => { refreshType("time"); refreshType("music"); }, 1000);
  setInterval(() => { refreshType("weather"); refreshType("rates"); refreshType("btc"); }, 60e3);
  setInterval(() => { delete cache.ghsum; refreshType("github"); }, 5 * 60e3);
  { let raf = 0; addEventListener("resize", () => { if (raf) return; raf = requestAnimationFrame(() => { raf = 0; reflow(); }); }); }

  // перехід зі старих віджетів: старі дані більше не використовуються
  if (ST.deskWidgets && Object.keys(ST.deskWidgets).length && !ST.skwMigrated) { ST.deskWidgets = {}; ST.skwMigrated = 1; persist(); }
  // публічний API для додаткових віджетів (skynet-widgets-extra.js)
  window.SkWidgets = { TYPES, W, set, esc, refreshType, api, LS, LSset, openExternal, persist };
  window.dispatchEvent(new Event("skw-ready"));
  renderAll(true);
})();
