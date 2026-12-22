/* Скайнет · необруталізм: ядро інтерфейсу.
   Зв'язок з backend (той самий, що й у класичному вікні), сховище, гаманець токенів (з ядра),
   маршрути, іконки, тости й модальні вікна. Без фреймворків: швидко стартує навіть на слабкому ПК. */
(() => {
  "use strict";
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = (v) => String(v == null ? "" : v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const fmt = (n) => Math.round(n).toLocaleString("uk-UA");
  const today = () => new Date().toISOString().slice(0, 10);

  /* ---------- іконки (контурні, 24×24) ---------- */
  const P = {
    home: "M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z",
    chat: "M4 5h16v11H9l-5 4z",
    tasks: "M9 6h11M9 12h11M9 18h11M4 6l1 1 2-2M4 12l1 1 2-2M4 18l1 1 2-2",
    screen: "M3 4h18v12H3zM8 20h8M12 16v4M13 8l4 3-2 .5L16 14l-1 .5-1-2.5-1.5 1.5z",
    proto: "M5 4h4v4H5zM15 4h4v4h-4zM10 16h4v4h-4zM7 8v3h10V8M12 11v5",
    models: "M12 3l8 4.5v9L12 21l-8-4.5v-9zM12 12l8-4.5M12 12v9M12 12L4 7.5",
    access: "M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6zM9 12l2 2 4-4",
    chill: "M17 8h1a3 3 0 0 1 0 6h-1M3 8h14v6a5 5 0 0 1-5 5H8a5 5 0 0 1-5-5zM7 2v3M11 2v3",
    account: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0",
    card: "M3 6h18v12H3zM3 10h18M7 15h4",
    mic: "M9 3h6v11H9zM5 11a7 7 0 0 0 14 0M12 18v3",
    send: "M4 12l16-8-6 16-2-7z",
    stop: "M6 6h12v12H6z",
    plus: "M12 5v14M5 12h14",
    check: "M5 12.5l4.5 4.5L19 7.5",
    x: "M6 6l12 12M18 6L6 18",
    play: "M7 4l13 8-13 8z",
    grip: "M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01",
    rotate: "M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7",
    resize: "M21 15v6h-6M21 21l-7-7M3 9V3h6M3 3l7 7",
    search: "M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM21 21l-5-5",
    globe: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18",
    bolt: "M13 2L4 14h7l-1 8 9-12h-7z",
    gift: "M3 9h18v4H3zM5 13h14v8H5zM12 9v12M12 9c-2-4-6-4-6-1s6 1 6 1c2-4 6-4 6-1s-6 1-6 1",
    star: "M12 3l2.8 5.8 6.2.9-4.5 4.4 1 6.3L12 17.5 6.5 20.4l1-6.3L3 9.7l6.2-.9z",
    crown: "M3 8l4.5 4L12 5l4.5 7L21 8l-2 11H5z",
    chart: "M4 20V10M10 20V4M16 20v-7M22 20H2",
    clock: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3 2",
    brain: "M9 4a3 3 0 0 0-3 3 3 3 0 0 0-2 5 3 3 0 0 0 2 5 3 3 0 0 0 6 1V5a3 3 0 0 0-3-1zM15 4a3 3 0 0 1 3 3 3 3 0 0 1 2 5 3 3 0 0 1-2 5 3 3 0 0 1-6 1",
    folder: "M3 6h6l2 2h10v11H3z",
    key: "M14 10a4 4 0 1 1-8 0 4 4 0 0 1 8 0zM13 12l8 8M17 16l2-2M19 18l2-2",
    eye: "M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z",
    lock: "M5 11h14v10H5zM8 11V7a4 4 0 0 1 8 0v4",
    hand: "M8 13V5a1.5 1.5 0 0 1 3 0v6M11 11V4a1.5 1.5 0 0 1 3 0v7M14 11V5.5a1.5 1.5 0 0 1 3 0V14a7 7 0 0 1-7 7 6 6 0 0 1-5-3l-2.5-4.5a1.5 1.5 0 0 1 2.5-1.5L8 15",
    edit: "M4 20h4L20 8l-4-4L4 16zM14 6l4 4",
    trash: "M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3",
    out: "M14 4h6v6M20 4l-9 9M18 14v6H4V6h6",
    coin: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM9 9.5c0-1.4 1.3-2 3-2s3 .8 3 2-1.3 1.7-3 2-3 .8-3 2 1.3 2 3 2 3-.6 3-2M12 6v1.5M12 16.5V18",
    shield: "M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z",
    wand: "M15 4V2M15 10V8M11 6h2M17 6h2M4 20L14 10M18 13l1 1M12 8l1 1",
    clip: "M20 11l-8.5 8.5a5 5 0 0 1-7-7L13 4a3.5 3.5 0 0 1 5 5l-8.5 8.5a2 2 0 0 1-3-3L14 7",
    copy: "M9 9h11v11H9zM5 15H4V4h11v1",
    redo: "M4 12a8 8 0 0 1 14-5.3L20 9M20 4v5h-5M20 12a8 8 0 0 1-14 5.3L4 15M4 20v-5h5",
    sound: "M4 9h4l5-4v14l-5-4H4zM17 9a4 4 0 0 1 0 6M19.5 6.5a8 8 0 0 1 0 11",
    list: "M4 6h16M4 12h16M4 18h10",
    note: "M6 3h9l4 4v14H6zM14 3v5h5M9 13h7M9 17h5",
    plug: "M9 3v5M15 3v5M7 8h10v4a5 5 0 0 1-10 0zM12 17v4",
    file: "M6 3h8l5 5v13H6zM14 3v5h5",
    down: "M6 9l6 6 6-6",
    music: "M9 18V5l11-2v13M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0zM20 16a3 3 0 1 1-6 0 3 3 0 0 1 6 0z",
    qr: "M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2v2h-2zM18 14h2v6h-6v-2M14 18h2",
    phone: "M8 3h8a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zM11 18h2",
    shop: "M4 8h16l-1 12H5zM8 8a4 4 0 0 1 8 0",
    swap: "M7 4l-4 4 4 4M3 8h14M17 20l4-4-4-4M21 16H7",
  };
  const icon = (n, cls = "i") => `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true"><path d="${P[n] || P.star}"/></svg>`;

  /* ---------- сховище ---------- */
  const LS = {
    get(k, d) { try { const v = localStorage.getItem("neo." + k); return v == null ? d : JSON.parse(v); } catch (_) { return d; } },
    set(k, v) { try { localStorage.setItem("neo." + k, JSON.stringify(v)); } catch (_) {} },
  };

  /* ---------- backend ---------- */
  const tauri = window.__TAURI__ && window.__TAURI__.core;
  const B = { url: "", token: "", online: false, status: "wait", note: "Підключаюсь…", listeners: [] };
  async function info() {
    const h = new URLSearchParams(location.hash.replace(/^#/, "").split("&").filter((x) => /^sk(api|token)=/.test(x)).join("&"));
    if (h.get("skapi") && h.get("sktoken")) {
      sessionStorage.setItem("skynet.served", JSON.stringify({ url: h.get("skapi"), token: h.get("sktoken") }));
      history.replaceState(null, "", location.pathname + location.search + "#home");
    }
    try {
      const served = location.pathname.includes("/ui/") && JSON.parse(sessionStorage.getItem("skynet.served") || "null");
      if (served) { B.url = served.url; B.token = served.token; return; }
    } catch (_) {}
    if (tauri) { try { const i = await tauri.invoke("backend_info"); B.url = i.url; B.token = i.token; return; } catch (_) {} }
    const q = new URLSearchParams(location.search);
    if (q.get("api")) localStorage.setItem("skynet.dev.api", q.get("api"));
    if (q.get("token")) localStorage.setItem("skynet.dev.token", q.get("token"));
    if (q.get("demo") != null || !/^(127\.0\.0\.1|localhost|)$/.test(location.hostname)) { B.url = ""; return; } // чужий сайт (прев'ю, телефон без тунелю): одразу демо
    B.url = localStorage.getItem("skynet.dev.api") || (location.protocol.startsWith("http") && location.port === "8770" ? location.origin : "http://127.0.0.1:8770");
    B.token = localStorage.getItem("skynet.dev.token") || "";
  }
  function setConn(status, note) {
    B.status = status; B.note = note; B.online = status === "ok";
    const c = $("#conn"); if (c) { c.className = "dot " + status; c.title = note; }
    B.listeners.forEach((f) => { try { f(); } catch (_) {} });
  }
  function raw(path, opts = {}) {
    return fetch(B.url + path, { ...opts, headers: { Authorization: "Bearer " + B.token, ...(opts.body && typeof opts.body === "string" ? { "Content-Type": "application/json" } : {}), ...(opts.headers || {}) } });
  }
  const ready = (async () => {
    await info();
    if (!B.url) { setConn("off", "Демо без ядра"); return false; }
    for (let i = 0; i < 40; i++) {
      try { const r = await raw("/health"); if (r.ok) { try { const h = await r.json(); B.defaultModel = h && h.model; } catch (_) {} setConn("ok", "Ядро на зв'язку"); return true; } if (r.status === 401) { setConn("off", "Невірний токен"); return false; } } catch (_) {}
      if (i === 3) setConn("wait", "Чекаю ядро…");
      await new Promise((r) => setTimeout(r, i < 6 ? 400 : 1000));
    }
    setConn("off", "Демо без ядра"); return false;
  })();
  async function api(path, opts = {}) {
    if (!(await ready)) throw new Error("Ядро не запущене");
    let r; try { r = await raw(path, opts); } catch (_) { throw new Error("Немає зв'язку з ядром"); }
    if (r.status === 204) return null;
    const body = await r.json().catch(() => null);
    if (!r.ok) { const d = body && (body.detail || body.error); throw new Error((d && (d.message || (typeof d === "string" ? d : ""))) || "Помилка ядра " + r.status); }
    return body;
  }
  async function* events(runId) {
    let after = 0;
    for (let attempt = 0; attempt < 4; attempt++) {
      let res; try { res = await raw(`/runs/${runId}/events?after=${after}`); } catch (_) { await new Promise((r) => setTimeout(r, 400)); continue; }
      if (!res.ok || !res.body) throw new Error("Не вдалося отримати відповідь ядра");
      const reader = res.body.getReader(), dec = new TextDecoder(); let buf = "";
      try {
        for (;;) {
          const { value, done } = await reader.read(); if (done) break;
          buf += dec.decode(value, { stream: true }); let i;
          while ((i = buf.indexOf("\n\n")) >= 0) {
            const block = buf.slice(0, i); buf = buf.slice(i + 2);
            const ev = { id: 0, type: "message", data: null };
            block.split("\n").forEach((l) => { if (l.startsWith("id: ")) ev.id = +l.slice(4); else if (l.startsWith("event: ")) ev.type = l.slice(7); else if (l.startsWith("data: ")) { try { ev.data = JSON.parse(l.slice(6)); } catch (_) {} } });
            after = ev.id || after; yield ev;
          }
        }
        return;
      } catch (_) { /* обрив — перепідключення з after */ }
    }
    throw new Error("З'єднання з ядром обірвалося");
  }

  /* ---------- модель ---------- */
  const Models = {
    list: [], chosen: LS.get("model", null),
    mult(id) {
      const s = String(id || "").toLowerCase();
      if (!s) return 1;
      if (s.startsWith("local/") || s.includes("qwen") && !s.includes("/qwen-max") || s.includes("ollama") || s.includes("llama.cpp")) return 0;
      if (/(opus|gpt-5(?!-mini|-nano)|o3|sonnet|gemini-[0-9.]+-pro|grok-4|ultra|deepseek-r)/.test(s)) return 5;
      return 1;
    },
    name(id) { const m = this.list.find((x) => x.id === id); return m ? (m.name || m.id) : (id ? String(id).split("/").pop() : "Скайнет Авто"); },
    current() { return this.chosen && this.list.some((m) => m.id === this.chosen) ? this.chosen : (this.list[0] && this.list[0].id) || this.chosen || B.defaultModel || null; },
    choose(id) { this.chosen = id; LS.set("model", id); paintTop(); },
    async load() { try { this.list = (await api("/models")) || []; } catch (_) { this.list = []; } paintTop(); return this.list; },
  };

  /* ---------- гаманець токенів: локальна кеш з ядра (реальних платежів немає) ---------- */
  /* Гаманець живе в ядрі (SQLite, /wallet): тут лише кеш для малювання. Без ядра баланс невідомий ("—"). */
  const post = (path, obj, method = "POST") => api(path, { method, body: JSON.stringify(obj || {}) });
  const Wallet = {
    s: null, tx: [],
    async refresh() {
      try {
        const [w, l] = await Promise.all([api("/wallet"), api("/wallet/ledger?limit=300")]);
        this.s = w; this.tx = l.map((x) => ({ id: x.id, at: x.at * 1000, amt: x.amount, label: x.label, kind: x.kind, flags: x.flags, peer: x.peer }));
      } catch (_) { this.s = null; this.tx = []; }
      paintTop(); dispatchEvent(new Event("neo-wallet")); return this.s;
    },
    get balance() { return this.s ? this.s.balance : 0; },
    get plan() { return this.s ? this.s.plan : "free"; },
    async spend(amt, label) {
      if (!this.s || amt <= 0) return 0;
      const n = Math.min(amt, this.s.balance); if (n <= 0) { toast("Токени закінчились: поповни картку або вибери свій Qwen"); return 0; }
      try { this.s = await post("/wallet/charge", { amount: n, label }); } catch (e) { toast(e.message); return 0; }
      this.refresh(); return n;
    },
    async earn(kind, ref) {
      try { const r = await post("/wallet/earn", { kind, ref }); this.refresh(); return r.earned || 0; } catch (_) { return 0; }
    },
    /* 1 токен Скайнета ≈ 1000 токенів дешевої хмарної моделі; локальний Qwen безкоштовний, сильні моделі ×5 */
    cost(chars, model) { const m = Models.mult(model); if (!m) return 0; return Math.max(1, Math.ceil((chars / 4 / 1000) * m)); },
  };

  /* ---------- тост і модальне вікно ---------- */
  let toastT = 0;
  function toast(text, action) {
    let t = $(".toast"); if (!t) { t = document.createElement("div"); t.className = "toast"; t.setAttribute("role", "status"); document.body.appendChild(t); }
    t.textContent = text; t.hidden = false; clearTimeout(toastT);
    if (action) { const b = document.createElement("button"); b.className = "toast-a"; b.textContent = action.label; b.addEventListener("click", () => { t.hidden = true; action.fn(); }); t.appendChild(b); }
    toastT = setTimeout(() => { t.hidden = true; }, action ? 5000 : 2600);
  }
  function modal(title, html, onMount) {
    const bg = document.createElement("div"); bg.className = "modal-bg";
    bg.innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-label="${esc(title)}"><h2>${esc(title)}<button class="x" data-close aria-label="Закрити">${icon("x")}</button></h2>${html}</div>`;
    const close = () => { bg.remove(); document.removeEventListener("keydown", onKey); };
    const onKey = (e) => { if (e.key === "Escape") close(); };
    bg.addEventListener("click", (e) => { if (e.target === bg || e.target.closest("[data-close]")) close(); });
    document.addEventListener("keydown", onKey);
    document.body.appendChild(bg);
    const first = bg.querySelector("input,button:not([data-close])"); if (first) first.focus();
    if (onMount) onMount(bg.querySelector(".modal"), close);
    return close;
  }

  /* ---------- перетягування (pointer events, рух лише через transform) ---------- */
  function drag(el, { onStart, onMove, onEnd, handle } = {}) {
    (handle || el).addEventListener("pointerdown", (e) => {
      if (e.button !== 0 || e.target.closest("button:not([data-drag]),input,a,textarea,select")) return;
      const st = { x: e.clientX, y: e.clientY, dx: 0, dy: 0 };
      if (onStart && onStart(e, st) === false) return;
      e.preventDefault();
      const id = e.pointerId; try { (handle || el).setPointerCapture(id); } catch (_) {}
      let raf = 0, last = e;
      const move = (ev) => { if (ev.pointerId !== id) return; last = ev; if (!raf) raf = requestAnimationFrame(() => { raf = 0; st.dx = last.clientX - st.x; st.dy = last.clientY - st.y; onMove && onMove(last, st); }); };
      const up = (ev) => { if (ev.pointerId !== id) return; cancelAnimationFrame(raf); raf = 0; st.dx = ev.clientX - st.x; st.dy = ev.clientY - st.y; window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); window.removeEventListener("pointercancel", up); onEnd && onEnd(ev, st); };
      window.addEventListener("pointermove", move); window.addEventListener("pointerup", up); window.addEventListener("pointercancel", up);
    });
  }

  /* ---------- профіль ---------- */
  const Profile = {
    s: LS.get("profile", null),
    init() { if (!this.s) this.s = { name: "Свят", user: "svat", ava: 0, img: "", since: today() }; },
    save() { LS.set("profile", this.s); paintSide(); },
  };
  const AVA = [
    ["#C8F0DA", "#16161D", "#FFC8E1"], ["#D9CCFF", "#16161D", "#FFF1A8"], ["#FFF1A8", "#16161D", "#BFE3FF"], ["#FFD6C2", "#16161D", "#C8F0DA"],
    ["#BFE3FF", "#16161D", "#FFD6C2"], ["#FFC8E1", "#16161D", "#D9CCFF"], ["#16161D", "#C8F0DA", "#FFC8E1"], ["#4B3BBF", "#FFF1A8", "#FFC8E1"],
  ];
  function avatarSvg(i) {
    const [bg, ink, ch] = AVA[i % AVA.length];
    const eyes = [`<circle cx="22" cy="28" r="3.2" fill="${ink}"/><circle cx="42" cy="28" r="3.2" fill="${ink}"/>`, `<path d="M18 28h8M38 28h8" stroke="${ink}" stroke-width="3.2" stroke-linecap="round"/>`, `<rect x="16" y="23" width="12" height="9" rx="2" fill="none" stroke="${ink}" stroke-width="3"/><rect x="36" y="23" width="12" height="9" rx="2" fill="none" stroke="${ink}" stroke-width="3"/><path d="M28 27h8" stroke="${ink}" stroke-width="3"/>`, `<path d="M18 30q4-5 8 0M38 30q4-5 8 0" stroke="${ink}" stroke-width="3" fill="none" stroke-linecap="round"/>`][i % 4];
    const mouth = [`<path d="M24 42q8 7 16 0" stroke="${ink}" stroke-width="3" fill="none" stroke-linecap="round"/>`, `<path d="M26 43h12" stroke="${ink}" stroke-width="3" stroke-linecap="round"/>`, `<circle cx="32" cy="43" r="4" fill="${ink}"/>`, `<path d="M24 41q8 9 16 0z" fill="${ink}"/>`][(i >> 1) % 4];
    const hat = i % 3 === 0 ? `<path d="M14 16l18-9 18 9-18 6z" fill="${ch}" stroke="${ink}" stroke-width="2.5" stroke-linejoin="round"/>` : i % 3 === 1 ? `<circle cx="50" cy="12" r="7" fill="${ch}" stroke="${ink}" stroke-width="2.5"/>` : `<path d="M10 20q22-16 44 0" fill="none" stroke="${ch}" stroke-width="6" stroke-linecap="round"/>`;
    return `<svg viewBox="0 0 64 64" aria-hidden="true"><rect width="64" height="64" fill="${bg}"/>${hat}<circle cx="14" cy="38" r="4" fill="${ch}" opacity=".9"/><circle cx="50" cy="38" r="4" fill="${ch}" opacity=".9"/>${eyes}${mouth}</svg>`;
  }
  const avatarHtml = () => Profile.s.img ? `<img src="${esc(Profile.s.img)}" alt="">` : avatarSvg(Profile.s.ava || 0);


  /* ---------- вигляд: кастомізація (зберігається на цьому пристрої) ---------- */
  const LOOK0 = { accent: "#FFF1A8", accent2: "#D9CCFF", bg: "#EEF0FF", pattern: "dots", theme: "light", size: 1, corners: "round", shadow: "hard", border: "bold",
    widgets: { today: true, protos: true, wallet: true, status: false, pro: false }, dial: true, hide: {} };
  const Look = {
    s: { ...LOOK0, ...LS.get("look", {}) },
    set(k, v) { this.s[k] = v; LS.set("look", this.s); this.apply(); },
    reset() { this.s = JSON.parse(JSON.stringify(LOOK0)); LS.set("look", this.s); this.apply(); },
    apply() {
      const s = this.s, b = document.body, r = document.documentElement.style;
      s.widgets = { ...LOOK0.widgets, ...(s.widgets || {}) }; s.hide = s.hide || {};
      r.setProperty("--accent", s.accent); r.setProperty("--accent2", s.accent2);
      if (s.theme !== "dark") r.setProperty("--bg", s.bg); else r.removeProperty("--bg");
      b.style.setProperty("--zoom", s.size);
      b.className = s.pattern === "dots" ? "dots" : "bg-" + s.pattern;
      if (s.theme === "dark") b.classList.add("dark");
      if (s.corners === "sharp") b.classList.add("sharp");
      if (s.shadow === "none") b.classList.add("sh-none"); if (s.shadow === "big") b.classList.add("sh-big");
      if (s.border === "thin") b.classList.add("thin");
      const tc = document.querySelector('meta[name=theme-color]'); if (tc) tc.content = s.theme === "dark" ? "#1E1E29" : s.bg;
      paintSide();
    },
  };

  /* ---------- маршрути ---------- */
  const PAGES = [
    { id: "home", label: "Головна", icon: "home" },
    { id: "chat", label: "Чат", icon: "chat" },
    { id: "tasks", label: "Задачі", icon: "tasks" },
    { id: "notes", label: "Нотатки", icon: "note", opt: true },
    { id: "protocols", label: "Протоколи", icon: "proto", opt: true },
    { id: "chill", label: "Chill", icon: "chill", opt: true },
    { id: "settings", label: "Налаштування", icon: "wand" },
    { id: "account", label: "Акаунт", icon: "account", hidden: true },
    { id: "market", label: "Маркет", icon: "shop", hidden: true },
  ];
  const ALIAS = { screen: "screen", models: "models", access: "access", look: "look", plugins: "plugins", agent: "agent", voice: "voice", integrations: "integrations", defense: "defense" }; // старі адреси → вкладки Налаштувань
  const TAB_M = ["home", "chat", "tasks", "account"];
  const render = {};
  let cur = "", cleanup = null;
  function go(id) { if (location.hash !== "#" + id) location.hash = id; else route(); }
  function route() {
    let id = (location.hash.replace(/^#/, "").split(/[&?]/)[0]) || "home";
    if (id === "more") { moreSheet(); return; }
    if (ALIAS[id]) { Neo.setTab = ALIAS[id]; id = "settings"; }
    if (!PAGES.some((p) => p.id === id)) id = "home";
    const sheet = $(".sheet"); if (sheet) sheet.remove();
    if (cleanup) { try { cleanup(); } catch (_) {} cleanup = null; }
    cur = id;
    const page = PAGES.find((p) => p.id === id);
    $("#title").textContent = id === "home" ? "Скайнет" : page.label;
    document.title = page.label + " · Скайнет";
    paintSide();
    const view = $("#view"); view.innerHTML = ""; view.scrollTop = 0;
    try { cleanup = (render[id] || (() => {}))(view) || null; } catch (e) { view.innerHTML = `<div class="card"><h2>Ой</h2><p class="muted">${esc(e.message)}</p></div>`; console.error(e); }
  }
  function moreSheet() {
    if ($(".sheet")) { $(".sheet").remove(); history.back(); return; }
    const s = document.createElement("div"); s.className = "sheet";
    s.innerHTML = PAGES.filter((p) => !TAB_M.includes(p.id) && !(p.opt && Look.s.hide[p.id])).map((p) => `<a href="#${p.id}">${icon(p.icon)}${esc(p.label)}</a>`).join("");
    document.body.appendChild(s);
  }
  function paintSide() {
    const nav = $("#nav");
    if (nav) nav.innerHTML = PAGES.filter((p) => !p.hidden && !(p.opt && Look.s.hide[p.id])).map((p) => `<a class="nav ${cur === p.id ? "on" : ""}" href="#${p.id}" ${cur === p.id ? 'aria-current="page"' : ""}>${icon(p.icon)}<span>${esc(p.label)}</span>${p.id === "settings" && Neo.controlling ? '<span class="tag">керує</span>' : ""}</a>`).join("");
    const me = $("#meChip");
    if (me && Profile.s) me.innerHTML = `<span class="ava">${avatarHtml()}</span><span style="min-width:0"><b>${esc(Profile.s.name)}</b><small>@${esc(Profile.s.user)} · ${Wallet.plan === "pro" || Wallet.plan === "ultra" ? Wallet.plan.toUpperCase() : "Free"}</small></span>`;
    const tb = $("#tabbar");
    if (tb) tb.innerHTML = TAB_M.map((id) => { const p = PAGES.find((x) => x.id === id); return `<a href="#${id}" class="${cur === id ? "on" : ""}">${icon(p.icon)}${esc(id === "account" ? "Акаунт" : p.label)}</a>`; }).join("") + `<a href="#more" class="${!TAB_M.includes(cur) ? "on" : ""}">${icon("grip")}Ще</a>`;
  }
  function paintTop() {
    const t = $("#tokPill"); if (t) t.innerHTML = `${icon("coin")}<span>${Wallet.s ? fmt(Wallet.balance) : "—"}</span>`;
    if (Profile.s) paintSide();
  }

  /* ---------- стан керування ПК і кнопка Стоп ---------- */
  async function stopAgent() {
    try { if (Neo.run) await api("/runs/" + Neo.run + "/cancel", { method: "POST" }); } catch (_) {}
    try { await api("/stop", { method: "POST" }); } catch (_) {}
    Neo.controlling = false; paintStop(); toast("Зупинено. Скайнет нічого не робить до нового запиту.");
    dispatchEvent(new Event("neo-stop"));
  }
  function paintStop() { const s = $("#stopPill"); if (s) s.hidden = !(Neo.controlling || Neo.run); paintSide(); }
  let pollT = 0;
  async function pollState() {
    clearTimeout(pollT);
    if (document.hidden || !B.online) { pollT = setTimeout(pollState, 4000); return; }
    try { const st = await api("/state"); const c = !!(st && st.controlling); if (c !== Neo.controlling) { Neo.controlling = c; paintStop(); dispatchEvent(new Event("neo-state")); } } catch (_) {}
    pollT = setTimeout(pollState, cur === "screen" ? 1500 : 4000);
  }

  window.Neo = {
    $, $$, esc, fmt, icon, today, LS, api, raw, events, ready, B, Models, Wallet, post, Profile, avatarSvg, avatarHtml, AVA, toast, modal, drag, render, go, PAGES, Look,
    controlling: false, run: null, stopAgent, paintStop, paintTop, paintSide,
    get page() { return cur; },
    onConn(f) { B.listeners.push(f); },
    start() {
      Profile.init(); Look.apply(); paintTop();
      $("#stopPill").addEventListener("click", stopAgent);
      document.addEventListener("keydown", (e) => { if (e.ctrlKey && e.altKey && (e.key === "s" || e.key === "S" || e.code === "KeyS")) { e.preventDefault(); stopAgent(); } });
      addEventListener("hashchange", route);
      route();
      ready.then((ok) => { if (ok) { Models.load(); pollState(); Wallet.refresh().then(() => Neo.Defense && Neo.Defense.lock()); } });
    },
  };
})();
