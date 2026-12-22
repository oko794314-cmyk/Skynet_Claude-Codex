/* Skynet: міст між інтерфейсом і локальним backend.
   Ключі провайдерів живуть лише в backend (Windows Credential Manager) — у браузерному сховищі їх немає.
   Відповіді моделі приходять потоком через Run і SSE-події backend. */
(() => {
  "use strict";
  if (typeof ST === "undefined") return;

  const MARK = "__BACKEND__";
  const tauri = window.__TAURI__ && window.__TAURI__.core;
  const S = { url: "", token: "", error: "" };

  /* Звідки брати адресу й токен: у застосунку — від Tauri; у браузері під час розробки — з ?api=&token= */
  async function info() {
    // Інтерфейс, який віддає сам backend (/ui/…): адреса й токен приходять у #-фрагменті від оболонки і живуть у sessionStorage
    const h = new URLSearchParams(location.hash.replace(/^#/, ""));
    if (h.get("skapi") && h.get("sktoken")) {
      sessionStorage.setItem("skynet.served", JSON.stringify({ url: h.get("skapi"), token: h.get("sktoken") }));
      history.replaceState(null, "", location.pathname + location.search);
    }
    try {
      const served = location.pathname.startsWith("/ui/") && JSON.parse(sessionStorage.getItem("skynet.served") || "null");
      if (served) { S.url = served.url; S.token = served.token; return; }
    } catch (_) {}
    if (tauri) {
      const i = await tauri.invoke("backend_info");
      S.url = i.url; S.token = i.token; S.error = i.error || "";
      return;
    }
    const q = new URLSearchParams(location.search);
    if (q.get("api")) localStorage.setItem("skynet.dev.api", q.get("api"));
    if (q.get("token")) localStorage.setItem("skynet.dev.token", q.get("token"));
    S.url = localStorage.getItem("skynet.dev.api") || "http://127.0.0.1:8765";
    S.token = localStorage.getItem("skynet.dev.token") || "";
  }

  async function raw(path, opts = {}) {
    return fetch(S.url + path, {
      ...opts,
      headers: { Authorization: "Bearer " + S.token, ...(opts.body ? { "Content-Type": "application/json" } : {}), ...(opts.headers || {}) },
    });
  }
  const ready = (async () => {
    await info();
    if (S.error) throw new Error(S.error);
    for (let i = 0; i < 60; i++) { // backend стартує кілька секунд
      try { const r = await raw("/health"); if (r.ok) return; if (r.status === 401) throw new Error("Невірний токен backend"); } catch (e) { if (String(e.message).includes("токен")) throw e; }
      await new Promise((r) => setTimeout(r, 500));
    }
    throw new Error("Backend не відповідає");
  })();

  async function api(path, opts = {}) {
    await ready;
    let r;
    try { r = await raw(path, opts); } catch (_) { throw new Error("Немає зв'язку з backend"); }
    const body = await r.json().catch(() => null);
    if (!r.ok) { const e = new Error((body && body.error && body.error.message) || "Помилка backend " + r.status); e.code = body && body.error && body.error.code; throw e; }
    return body;
  }
  async function blob(path) {
    await ready;
    const r = await raw(path);
    if (!r.ok) throw new Error("Помилка backend " + r.status);
    return r.blob();
  }
  window.SkBackend = { api, blob, ready, state: S, pendingImages: [], run: null,
    // зупинка відповіді: і текстова, і голосова (бекенд перериває Run, озвучка замовкає)
    async cancelRun() { const r = window.SkBackend.run; if (window.SkVoice) window.SkVoice.reset(); if (r) { try { await api("/runs/" + r.id + "/cancel", { method: "POST" }); } catch (_) {} } } };

  /* --- стан провайдера в інтерфейсі --- */
  function purgePlainKeys() {
    // Старі версії дизайну тримали ключі у localStorage — прибираємо їх.
    const p = ST.providers || {};
    let changed = false;
    Object.keys(p).forEach((id) => { if (p[id] && p[id].key && p[id].key !== MARK) { delete p[id]; changed = true; } }); // відкриті ключі зі старих версій
    ST.providers = p;
    if (ST.amodel && !p[ST.amodel.p]) { ST.amodel = null; changed = true; }
    if (changed) try { save(); } catch (_) {}
  }
  function applyModels(models) {
    // моделі всіх підключених провайдерів: кожен — у своїй групі; чат спершу питає провайдера, потім модель
    const by = {};
    models.forEach((m) => { const pid = m.provider || "openrouter"; (by[pid] = by[pid] || []).push({ id: m.id, name: m.name, reasoning: m.reasoning, levels: m.reasoning_levels || [], vision: m.vision }); });
    ST.providers = {};
    Object.keys(by).forEach((pid) => { ST.providers[pid] = { key: MARK, ok: true, models: by[pid], at: Date.now() }; });
    const am = ST.amodel;
    if (!am || !ST.providers[am.p] || !ST.providers[am.p].models.some((m) => m.id === am.m)) { const first = Object.keys(by)[0]; ST.amodel = first ? { p: first, m: by[first][0].id } : null; }
    try { save(); } catch (_) {}
    try { refreshChats(); } catch (_) {}
    try { refreshSetChats(); } catch (_) {}
  }
  function markDisconnected() {
    ST.providers = {}; ST.amodel = null;
    try { save(); refreshChats(); refreshSetChats(); } catch (_) {}
  }
  async function syncProvider() {
    try {
      const list = await api("/providers");
      fillProvs(list);
      if (list.some((p) => p.connected)) applyModels(await api("/models"));
      else markDisconnected();
    } catch (e) {
      try { toast(e.message); } catch (_) {}
    }
  }
  /* список провайдерів у діалозі «Провайдери» — з backend: OpenRouter і всі інші в одному місці, можна кілька одночасно */
  function fillProvs(list) {
    try {
      const ph = { openrouter: "sk-or-v1-…", openai: "sk-…", anthropic: "sk-ant-…", gemini: "AIza…", xai: "xai-…", coarena: "coa_…" };
      PROVS.splice(0, PROVS.length, ...list.map((p) => ({ id: p.id, n: p.name, ph: ph[p.id] || (p.key_required ? "API-ключ" : "ключ не потрібен"), hint: p.base_url, keyless: !p.key_required })),
        { id: "__custom", n: "＋ Свій провайдер", ph: "API-ключ", hint: "Будь-який сервіс з OpenAI-сумісним API: назва, адреса й ключ" });
    } catch (_) {}
  }
  purgePlainKeys();
  syncProvider();
  window.SkBackend.syncProvider = syncProvider;

  /* --- діалог провайдерів: усі в одному списку, ключ іде в backend (Windows Credential Manager) --- */
  if (typeof window.openProv === "function") {
    const base = window.openProv;
    window.openProv = function (sel) {
      base(sel);
      const m = document.querySelector("#prov"); if (!m) return;
      m.style.maxHeight = "78vh"; m.style.overflow = "auto";
      m.querySelectorAll("[data-prov]").forEach((c) => { // статус із backend, а не з локального сховища
        const on = !!(ST.providers || {})[c.dataset.prov]; const dot = c.querySelector(".pdot"); if (dot) dot.classList.toggle("on", on);
        const sm = c.querySelector("small"); if (sm) sm.textContent = c.dataset.prov === "__custom" ? "будь-який OpenAI-сумісний API" : on ? "підключено" : "не підключено";
      });
      const k = m.querySelector("#pvKey");
      if (k && k.value === MARK) { k.value = ""; k.placeholder = "Ключ збережено в Windows · введи новий, щоб замінити"; }
      if (sel === "__custom") {
        const row = k && k.closest(".svrow");
        if (row) row.insertAdjacentHTML("beforebegin", '<div class="svrow"><div class="lbl">Назва</div><input class="fin" id="pvName" placeholder="Напр. Мій сервіс" autocomplete="off"></div><div class="svrow"><div class="lbl">Адреса API</div><input class="fin" id="pvUrl" placeholder="https://api.example.com/v1" autocomplete="off"></div>');
      } else if (sel === "qwen" && k) { // локальний Qwen: адреса (цей ПК або тунель ноута) і токен лише для тунелю
        const meta = PROVS.find((p) => p.id === sel) || {};
        const row = k.closest(".svrow");
        if (row && !m.querySelector("#pvUrl")) row.insertAdjacentHTML("beforebegin", '<div class="svrow"><div class="lbl">Адреса</div><input class="fin" id="pvUrl" autocomplete="off" spellcheck="false"></div>');
        const u = m.querySelector("#pvUrl"); if (u) { u.value = meta.hint || "http://127.0.0.1:8080/v1"; u.placeholder = "http://127.0.0.1:8080/v1 або адреса провайдера на ноуті …/v1"; }
        k.placeholder = "API-ключ sk-skynet-… (ярлик «Skynet - новий ключ» на ноуті; для Qwen на цьому ПК не потрібен)";
      } else if (sel && k) {
        const meta = PROVS.find((p) => p.id === sel);
        if (meta && meta.keyless) { k.placeholder = "Ключ не потрібен — просто натисни «Перевірити»"; }
      }
    };
  }
  window.provCheck = async function (id, button) {
    const m = document.querySelector("#prov"), input = m && m.querySelector("#pvKey"), stat = m && m.querySelector("#pvStat");
    const key = ((input && input.value) || "").trim();
    const say = (cls, text) => { if (stat) { stat.className = "pvstat " + cls; stat.textContent = text; } };
    const meta = PROVS.find((p) => p.id === id) || {};
    if (!key && !meta.keyless) return say("err", "Введи ключ");
    let pid = id, body = { api_key: key };
    if (id === "__custom") {
      const name = ((m.querySelector("#pvName") || {}).value || "").trim(), url = ((m.querySelector("#pvUrl") || {}).value || "").trim();
      if (!name || !url) return say("err", "Вкажи назву й адресу API");
      pid = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 28) || "custom";
      body = { api_key: key, base_url: url, name };
    } else if (id === "qwen") {
      body = { api_key: key, base_url: ((m.querySelector("#pvUrl") || {}).value || "").trim() };
    }
    button.disabled = true; const label = button.textContent; button.textContent = "Перевіряю…";
    try {
      const r = await api("/providers/" + encodeURIComponent(pid), { method: "PUT", body: JSON.stringify(body) });
      await syncProvider();
      say("ok", r.note ? `Підключено ✓ · ${r.note}` : `Підключено ✓ · моделей: ${r.models}`);
      if (input) input.value = "";
      setTimeout(() => { try { openProv(); } catch (_) {} }, 700);
    } catch (e) {
      say("err", e.message);
    } finally { button.disabled = false; button.textContent = label; }
  };
  // «Відключити» прибирає провайдера локально — видаляємо ключ і в backend.
  document.addEventListener("click", (e) => {
    const b = e.target.closest && e.target.closest("[data-rmprov],[data-rmprov2]");
    if (!b) return;
    const id = b.dataset.rmprov || b.dataset.rmprov2;
    e.stopPropagation(); e.preventDefault();
    api("/providers/" + encodeURIComponent(id), { method: "DELETE" }).then(() => syncProvider()).then(() => { try { openProv(); } catch (_) {} }).catch((err) => { try { toast(err.message); } catch (_) {} });
  }, true);

  /* --- відповідь моделі: Run + потік подій --- */
  async function* events(runId) {
    let after = 0;
    for (let attempt = 0; attempt < 4; attempt++) {
      let res;
      try { res = await raw(`/runs/${runId}/events?after=${after}`); } catch (_) { await new Promise((r) => setTimeout(r, 400)); continue; }
      if (!res.ok || !res.body) throw new Error("Не вдалося отримати відповідь backend");
      const reader = res.body.getReader(), dec = new TextDecoder();
      let buf = "";
      try {
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          buf += dec.decode(value, { stream: true });
          let i;
          while ((i = buf.indexOf("\n\n")) >= 0) {
            const block = buf.slice(0, i); buf = buf.slice(i + 2);
            const ev = { id: 0, type: "message", data: null };
            block.split("\n").forEach((line) => {
              if (line.startsWith("id: ")) ev.id = +line.slice(4);
              else if (line.startsWith("event: ")) ev.type = line.slice(7);
              else if (line.startsWith("data: ")) ev.data = JSON.parse(line.slice(6));
            });
            after = ev.id || after;
            yield ev;
          }
        }
        return; // потік завершився штатно
      } catch (_) { /* обрив — перепідключаємося з after */ }
    }
    throw new Error("З'єднання з backend обірвалося");
  }

  /* Рівень міркування: лише для моделей, що його справді приймають (backend віддає reasoning_levels). Вибір запам'ятовується для кожної моделі. */
  window.SkEffort = {
    levels(modelId) {
      for (const pid of Object.keys(ST.providers || {})) { const m = ((ST.providers[pid] || {}).models || []).find((x) => x.id === modelId); if (m) return m.levels || []; }
      return [];
    },
    current(modelId) {
      const lv = this.levels(modelId); if (!lv.length) return null;
      const saved = (ST.efforts || {})[modelId];
      return lv.includes(saved) ? saved : lv.includes("medium") ? "medium" : lv[0];
    },
    next(modelId) {
      const lv = this.levels(modelId); if (!lv.length) return null;
      const n = lv[(lv.indexOf(this.current(modelId)) + 1) % lv.length];
      ST.efforts = ST.efforts || {}; ST.efforts[modelId] = n; try { save(); } catch (_) {}
      return n;
    },
  };
  // Назву нового чату придумує агент. Свою (перейменовану людиною) не чіпаємо: міняємо лише ту, що взята з тексту повідомлення.
  function nameChat(history, title) {
    try {
      const t = String(title || "").trim().slice(0, 48), first = (history || []).find((h) => h && h[0] === "u" && h[1]); if (!t || !first) return;
      const c = chatList().find((x) => { const u = (x.msgs || []).find((m) => m[0] === "u"); return u && u[1] === first[1]; });
      if (!c || (c.t && c.t !== "Новий чат" && c.t !== userTitle(first[1]).slice(0, 28))) return;
      c.t = t; save();
      const paint = () => { if (window.SkBackend.run) return setTimeout(paint, 500); try { WINS.forEach((w) => { const tab = tabById(w.active); if (tab && tab.app === "chat") renderWin(w); }); } catch (_) {} };
      setTimeout(paint, 600);
    } catch (_) {}
  }
  window.aiChat = async function (provider, model, _key, history, onDelta, agent) {
    if (!provider) throw new Error("Провайдер не вибрано");
    const messages = (history || []).filter((h) => h && h[1]).slice(-40).map((h) => ({ role: h[0] === "u" ? "user" : "assistant", content: String(h[1]) }));
    try { const p = personaText(); if (p) messages.unshift({ role: "system", content: p }); } catch (_) {}
    // зображення з поля вводу йдуть разом з останнім повідомленням користувача
    const imgs = window.SkBackend.pendingImages || [];
    window.SkBackend.pendingImages = [];
    const lastUser = [...messages].reverse().find((m) => m.role === "user");
    if (lastUser && imgs.length) lastUser.images = imgs;
    const body = { model, messages, tools: true };
    { const eff = window.SkEffort.current(model); if (eff) body.effort = eff; } // лише для моделей із керованим рівнем
    const run = await api("/runs", { method: "POST", body: JSON.stringify(body) });
    if (window.SkVoice) { if (window.SkVoice.begin) window.SkVoice.begin(run.id); else window.SkVoice.reset(); } // озвучка прив'язана до запуску: пізні події старої відповіді її не озвучують
    window.SkBackend.run = { id: run.id }; dispatchEvent(new Event("sk-run"));
    let full = "", err = "";
    try {
    for await (const ev of events(run.id)) {
      if (agent) { try { agent.handle({ type: ev.type, data: ev.data, runId: run.id }); } catch (_) {} }
      if (ev.type === "message.delta") { full += ev.data.text; if (agent) agent.done(); if (window.SkVoice) window.SkVoice.feed(full, false, run.id); if (typeof onDelta === "function") onDelta(ev.data.text, full); }
      else if (ev.type === "error") err = ev.data.message;
      else if (ev.type === "chat.title") nameChat(history, ev.data.title);
      else if (ev.type === "run.status") {
        if (ev.data.status === "failed") throw new Error(err || (ev.data.error && ev.data.error.message) || "Модель не відповіла");
        if (ev.data.status === "cancelled") throw new Error("Скасовано");
        if (ev.data.status === "completed") { if (agent) agent.done(); if (window.SkVoice) window.SkVoice.feed(full, true, run.id); return full; }
      }
    }
    if (full) return full;
    throw new Error(err || "Модель не відповіла");
    } finally { window.SkBackend.run = null; dispatchEvent(new Event("sk-run")); }
  };

  ready.catch((e) => { try { toast("Backend: " + e.message); } catch (_) {} console.error("[skynet] backend:", e); });
})();
