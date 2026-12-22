/* Skynet: вкладка «Акаунт» у налаштуваннях.
   1) Пропуск на шнурку: спереду ім'я, фото, банер і тариф, на звороті строк тарифу та пристрої (до трьох). Без входу профіль
      лишається на цьому комп'ютері (localStorage `skynet.account`), після входу зберігається в акаунті зашифрованим.
   2) Вхід, реєстрація і Skynet Defense (стан тримає skynet-session.js).
   3) «Підписки та баланс»: справжній стан підключених сервісів із backend (`/account/services`). 
   Вигляд (пропуск на шнурку) лежить нижче й у skynet-account.css. */
(() => {
  "use strict";
  { const l = document.createElement("link"); l.rel = "stylesheet"; l.href = "skynet-account.css"; document.head.append(l); }
  const KEY = "skynet.account";
  const GRADS = [
    ["Персиковий", "linear-gradient(165deg,#F9EBD6,#F0B486 55%,#8C5F6E)"],
    ["Теплий захід", "linear-gradient(135deg,#f2a65a,#b5527a 55%,#3b2a6b)"],
    ["Океан", "linear-gradient(135deg,#2b6cb0,#38b2ac 60%,#0b1f3a)"],
    ["Ліс", "linear-gradient(135deg,#2f855a,#9ae6b4 60%,#12261c)"],
    ["Ніч", "linear-gradient(135deg,#1a1033,#4c3a9a 60%,#0b0716)"],
    ["Пісок", "linear-gradient(135deg,#d6b38d,#8a5a3c 60%,#2b1d14)"],
    ["Рожевий дим", "linear-gradient(135deg,#f6a8c8,#9b6bd6 60%,#271838)"],
    ["Графіт", "linear-gradient(135deg,#4a4f57,#22252a 60%,#0d0e10)"],
    ["Колір теми", "linear-gradient(135deg,color-mix(in srgb,var(--acc,#e7b38a) 80%,#fff),color-mix(in srgb,var(--acc,#e7b38a) 55%,#000) 60%,color-mix(in srgb,var(--acc,#e7b38a) 25%,#000))"],
  ];
  const DEF = { name: "", avatar: "", banner: { kind: "gradient", value: GRADS[0][1], x: 50, y: 50, zoom: 100 } };
  const esc = (x) => String(x == null ? "" : x).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  /* ---------- сховище профілю ---------- */
  function load() {
    try { const v = JSON.parse(localStorage.getItem(KEY) || "null"); if (v && typeof v === "object") if (v.banner && String(v.banner.value).includes("#686572")) v.banner = DEF.banner; return { ...DEF, ...v, banner: { ...DEF.banner, ...(v.banner || {}) } }; } catch (_) {}
    return JSON.parse(JSON.stringify(DEF));
  }
  let P = load();
  function save(patch, remote) {
    P = { ...P, ...patch, banner: { ...P.banner, ...((patch && patch.banner) || {}) } };
    try { localStorage.setItem(KEY, JSON.stringify(P)); } catch (_) { try { toast("Не вдалося зберегти профіль: мало місця. Обери менше зображення."); } catch (_) {} }
    try { dispatchEvent(new CustomEvent("sk-account", { detail: remote ? { ...P, remote: true } : P })); } catch (_) {}
  }
  addEventListener("storage", (e) => { if (e.key === KEY) { P = load(); try { dispatchEvent(new CustomEvent("sk-account", { detail: { ...P, remote: true } })); } catch (_) {} } });
  window.SkAccount = { get: () => JSON.parse(JSON.stringify(P)), set: save };

  /* ---------- зображення ---------- */
  function readImage(file) {
    return new Promise((res, rej) => {
      if (!file || !/^image\//.test(file.type)) return rej(new Error("Обери файл зображення"));
      if (file.size > 12 * 1024 * 1024) return rej(new Error("Зображення завелике (понад 12 МБ)"));
      const u = URL.createObjectURL(file), im = new Image();
      im.onload = () => { URL.revokeObjectURL(u); res(im); };
      im.onerror = () => { URL.revokeObjectURL(u); rej(new Error("Не вдалося відкрити зображення")); };
      im.src = u;
    });
  }
  function toAvatar(im) { // квадрат по центру → 256×256
    const s = Math.min(im.naturalWidth, im.naturalHeight), c = document.createElement("canvas"); c.width = c.height = 256;
    c.getContext("2d").drawImage(im, (im.naturalWidth - s) / 2, (im.naturalHeight - s) / 2, s, s, 0, 0, 256, 256);
    return c.toDataURL("image/jpeg", 0.9);
  }
  function toBanner(im) { // не ширше 1200 і не вище 800: запас для зсуву й збільшення
    const k = Math.min(1, 1200 / im.naturalWidth, 800 / im.naturalHeight), c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(im.naturalWidth * k)); c.height = Math.max(1, Math.round(im.naturalHeight * k));
    c.getContext("2d").drawImage(im, 0, 0, c.width, c.height);
    return c.toDataURL("image/jpeg", 0.85);
  }

  /* ---------- вигляд: пропуск на шнурку ліворуч, решта праворуч ---------- */
  const X = window.SkSession, SS = X ? X.state : { signed: false, ready: true, info: {} };
  const calm = () => matchMedia("(prefers-reduced-motion:reduce)").matches;
  const svg = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
  const IC = {
    pc: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M9 20h6M12 16v4"/>', laptop: '<rect x="5" y="5" width="14" height="10" rx="2"/><path d="M3 19h18"/>',
    phone: '<rect x="7" y="3" width="10" height="18" rx="2.5"/><path d="M11 18h2"/>', web: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18"/>',
    plus: '<path d="M12 5v14M5 12h14"/>', x: '<path d="m7 7 10 10M17 7 7 17"/>', turn: '<path d="M4 12a8 8 0 0 1 14-5l2 2M20 4v5h-5M20 12a8 8 0 0 1-14 5l-2-2M4 20v-5h5"/>',
    shield: '<path d="M12 3 5 6v5c0 4.6 2.9 8.2 7 10 4.1-1.8 7-5.4 7-10V6z"/><path d="m9 12 2.2 2.2L15.5 10"/>',
  };
  const day = (t, y) => new Date(t * 1000).toLocaleDateString("uk-UA", { day: "numeric", month: "long", ...(y ? { year: "numeric" } : {}) });
  const seen = (t) => { const m = (Date.now() / 1000 - t) / 60; return m < 5 ? "у мережі щойно" : m < 60 ? Math.round(m) + " хв тому" : m < 1440 ? Math.round(m / 60) + " год тому" : day(t); };
  const view = () => `
    <div class="ac-wrap">
      <div class="ac-stage">
        <div class="ac-rig" data-rig>
          <svg class="ac-strap" viewBox="0 0 160 110" aria-hidden="true"><path d="M18-6 73 88M142-6 87 88"/><path class="st" d="M18-6 73 88M142-6 87 88"/><rect x="64" y="82" width="32" height="24" rx="7"/><rect class="slot" x="74" y="89" width="12" height="12" rx="4"/></svg>
          <div class="ac-pass" data-pass tabindex="0" role="button" aria-label="Пропуск. Натисни, щоб перевернути">
            <div class="ac-flip">
              <div class="ps ps-front">
                <i class="ac-hole"></i>
                <div class="ps-top"><div class="ps-banner" data-banner-el></div><div class="ps-ava" data-ava></div></div>
                <div class="ps-id"><b data-nm></b><span data-mail></span><em data-plan></em></div>
              </div>
              <div class="ps ps-back" aria-hidden="true" inert>
                <i class="ac-hole"></i><div class="ps-strip"></div>
                <div data-back></div>
              </div>
            </div>
          </div>
        </div>
        <div class="ac-under"><button class="ac-b" data-edit aria-expanded="false">Змінити пропуск</button><button class="ac-b ic" data-turn aria-label="Перевернути пропуск" title="Перевернути">${svg(IC.turn)}</button></div>
      </div>
      <div class="ac-side">
        <section class="ac-editor" data-editor hidden>
          <h3>Твій пропуск</h3>
          <label class="ac-row"><span>Ім'я</span><input class="ac-in" data-name maxlength="40" placeholder="Як до тебе звертатись" autocomplete="off"></label>
          <div class="ac-row"><span>Фото</span><div><button class="ac-b" data-ava-up>Обрати…</button><button class="ac-b" data-ava-del>Прибрати</button><input type="file" accept="image/*" data-ava-file hidden></div></div>
          <div class="ac-row"><span>Банер</span><div class="ac-sw">${GRADS.map(([n, g], i) => `<button title="${esc(n)}" aria-label="${esc(n)}" data-grad="${i}" style="background:${g}"></button>`).join("")}</div></div>
          <div class="ac-row"><span>Свій колір</span><div><input type="color" data-color value="#3b2a6b" aria-label="Свій колір"></div></div>
          <div class="ac-row"><span>Своя картинка</span><div><button class="ac-b" data-ban-up>Обрати…</button><input type="file" accept="image/*" data-ban-file hidden></div></div>
          <label class="ac-row" data-zoomrow><span>Масштаб</span><input type="range" min="100" max="300" step="5" data-zoom></label>
          <p class="ac-note" data-panhint>Картинку можна посунути прямо на пропуску.</p>
        </section>
        <div data-info>
          <div class="ac-fig">
            <h2 data-today>Сьогодні ще без справ</h2><p data-sub>Тут видно, що я зробив за тебе цього тижня.</p>
            <div class="ac-card ac-week"><b>Справи за тиждень</b><div class="ac-bars" data-week></div></div>
            <div class="ac-two">
              <div class="ac-card"><small>Пішло на моделі</small><strong data-u="month">0</strong><small>токенів за 30 днів</small></div>
              <button type="button" class="ac-card ac-defc" data-todef><small>Вхід захищено телефоном</small><span>${svg(IC.shield)}Skynet Defense</span><small data-defst></small></button>
            </div>
          </div>
          <div data-gate></div>
          <section><h3>Скільки токенів пішло</h3>
            <div class="ac-per"><div><span>Сьогодні</span><b data-u="today">0</b></div><div><span>7 днів</span><b data-u="week">0</b></div><div><span>30 днів</span><b data-u="month">0</b></div><div><span>Рекорд</span><b data-u="peak">0</b></div></div>
            <div class="ac-heat" data-heat role="img" aria-label="Витрати токенів за пів року"></div>
            <div data-models></div>
          </section>
          <section><h3>Підключені моделі</h3>
            <div data-svcs><div class="ac-note">Завантажую…</div></div>
          </section>
          <section data-danger hidden><h3>Безпека</h3><div class="ac-acts"><button class="ac-b" data-pass-ch>Змінити пароль</button><button class="ac-b" data-codes></button><button class="ac-b" data-log>Останні події</button><button class="ac-b" data-out>Вийти</button><button class="ac-b warn" data-del>Видалити акаунт</button></div></section>
        </div>
      </div>
    </div>`;

  function paint(el, p = P) {
    const b = p.banner || DEF.banner, ban = el.querySelector("[data-banner-el]"), ava = el.querySelector("[data-ava]");
    if (!ban) return;
    back(el);
    ban.style.background = b.kind === "image" ? `url("${b.value}") ${b.x ?? 50}% ${b.y ?? 50}% / cover no-repeat` : b.value || GRADS[0][1];
    ban.style.transform = b.kind === "image" ? `scale(${(b.zoom || 100) / 100})` : "";
    ban.style.transformOrigin = `${b.x ?? 50}% ${b.y ?? 50}%`;
    ava.innerHTML = `<img alt="" draggable="false" class="${p.avatar ? "own" : "mascot"}" src="${p.avatar ? esc(p.avatar) : "look/mascot.png"}">`;
    const nm = el.querySelector("[data-nm]"); nm.textContent = p.name || "Без імені"; nm.classList.toggle("long", nm.textContent.length > 9);
    const me = SS.signed && SS.me;
    el.querySelector("[data-mail]").textContent = me ? me.email : "ще без акаунта";
    el.querySelector("[data-plan]").textContent = me ? me.plan.title : "гість";
    el.querySelector("[data-plan]").classList.toggle("on", !!(me && me.plan.active));
  }
  function back(el) { // зворотний бік: строк тарифу й пристрої
    const box = el.querySelector("[data-back]"), me = SS.signed && SS.me;
    if (!me) { box.innerHTML = `<div class="ps-plan"><span>Тариф</span><b>гість</b></div><p class="ps-hint">Увійди, і тут будуть тариф та твої пристрої.</p>`; return; }
    const free = me.max_devices - me.devices.length;
    box.innerHTML = `<div class="ps-plan"><span>Тариф «${esc(me.plan.title)}»</span><b>${me.plan.active ? "до " + day(me.plan.until, true) : "без строку"}</b></div>
      <div class="ps-cnt"><span>Пристрої</span><b>${me.devices.length} із ${me.max_devices}</b></div>
      ${me.devices.map((d) => `<div class="ps-dev">${svg(IC[d.kind] || IC.pc)}<div><b title="${esc(d.name)}">${esc(d.name)}</b><small>${d.current ? "цей пристрій" : seen(d.seen)}</small></div>${d.current ? "" : `<button type="button" data-rm="${esc(d.id)}" aria-label="Прибрати ${esc(d.name)}" title="Прибрати">${svg(IC.x)}</button>`}</div>`).join("")}
      ${free > 0 ? `<button type="button" class="ps-add" data-add>${svg(IC.plus)}Додати пристрій</button>` : ""}
      <small class="ps-since">у Скайнеті з ${day(me.created, true)}</small>`;
  }

  /* маятник: кадри крутяться лише поки пропуск справді рухається */
  function swing(el) {
    const rig = el.querySelector("[data-rig]"), card = el.querySelector("[data-pass]");
    let a = 0, v = 0, y = 0, vy = 0, raf = 0, last = 0, drag = null, far = 0;
    const draw = () => { rig.style.transform = `translateY(${y}px) rotate(${a}deg)`; card.style.transform = `rotate(${Math.max(-7, Math.min(7, -v * 0.035))}deg)`; };
    const tick = (t) => {
      raf = 0; if (!rig.isConnected) return;
      const dt = Math.min(0.032, (t - last) / 1000 || 0.016); last = t;
      if (!drag) { v += (-38 * a - 2.1 * v) * dt; a += v * dt; vy += (-260 * y - 14 * vy) * dt; y += vy * dt; }
      draw();
      if (!drag && Math.abs(a) < 0.15 && Math.abs(v) < 1 && Math.abs(y) < 0.2 && Math.abs(vy) < 2) { a = v = y = vy = 0; draw(); return; }
      raf = requestAnimationFrame(tick);
    };
    const go = () => { if (!raf) { last = performance.now(); raf = requestAnimationFrame(tick); } };
    card.addEventListener("pointerdown", (e) => {
      if (e.button || e.target.closest("button") || (el.classList.contains("editing") && P.banner.kind === "image" && e.target.closest("[data-banner-el]"))) return;
      const r = el.querySelector(".ac-stage").getBoundingClientRect(), ax = r.left + r.width / 2, ay = r.top;
      far = 0; drag = { ax, ay, sx: e.clientX, sy: e.clientY, off: Math.atan2(e.clientX - ax, e.clientY - ay) * 180 / Math.PI + a, y0: e.clientY - y, t: performance.now() };
      card.setPointerCapture(e.pointerId); card.classList.add("held"); go();
    });
    card.addEventListener("pointermove", (e) => {
      if (!drag) return;
      far = Math.max(far, Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy)); if (far < 5) return;
      const na = Math.max(-42, Math.min(42, drag.off - Math.atan2(e.clientX - drag.ax, e.clientY - drag.ay) * 180 / Math.PI)), now = performance.now();
      v = (na - a) / Math.max(0.008, (now - drag.t) / 1000); drag.t = now; a = na;
      const dy = e.clientY - drag.y0; y = dy > 0 ? 34 * (1 - Math.exp(-dy / 60)) : Math.max(-10, dy * 0.2); go();
    });
    const up = () => { if (!drag) return; drag = null; v = Math.max(-220, Math.min(220, v)); card.classList.remove("held"); if (calm()) a = v = y = vy = 0; go(); };
    const turn = () => {
      const on = el.classList.toggle("turned"), [f, b] = [el.querySelector(".ps-front"), el.querySelector(".ps-back")];
      f.inert = on; b.inert = !on; f.setAttribute("aria-hidden", on); b.setAttribute("aria-hidden", !on);
      if (!calm()) { v += 50; go(); }
    };
    card.addEventListener("pointerup", () => { const tap = drag && far < 5; up(); if (tap && !el.classList.contains("editing")) turn(); }); card.addEventListener("pointercancel", up);
    card.addEventListener("keydown", (e) => { if (e.target === card && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); turn(); } });
    el.querySelector("[data-turn]").addEventListener("click", turn);
    if (!calm()) { a = 7; go(); }
  }

  /* ---------- витрати токенів ---------- */
  const short = (n) => (n >= 1e6 ? (n / 1e6).toFixed(1) + " млн" : n >= 1e3 ? (n / 1e3).toFixed(1) + " тис" : String(n));
  const dayKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const api = (p) => window.SkBackend.ready.then(() => window.SkBackend.api(p));
  async function usage(el) {
    let data = { days: {}, models: [] };
    try { data = await api("/account/usage"); } catch (_) {}
    const sum = (d) => (d ? d.input + d.output : 0), at = (back) => { const d = new Date(); d.setDate(d.getDate() - back); return d; };
    const last = (n) => Array.from({ length: n }, (_, i) => sum(data.days[dayKey(at(i))])).reduce((a, b) => a + b, 0);
    const all = Object.values(data.days), peak = Math.max(0, ...all.map(sum));
    const set = (k, v) => el.querySelectorAll(k).forEach((n) => (n.textContent = v));
    set('[data-u="today"]', short(last(1))); set('[data-u="week"]', short(last(7))); set('[data-u="month"]', short(last(30))); set('[data-u="peak"]', short(peak));
    const today = (new Date().getDay() + 6) % 7, cells = [];
    for (let back = 25 * 7 + today; back >= 0; back--) {
      const d = at(back), v = sum(data.days[dayKey(d)]), level = v ? Math.max(1, Math.ceil(Math.sqrt(v / peak) * 4)) : 0;
      cells.push(`<i data-l="${level}" title="${d.toLocaleDateString("uk-UA", { day: "numeric", month: "long" })}: ${short(v)} токенів"></i>`);
    }
    const heat = el.querySelector("[data-heat]"); if (heat) heat.innerHTML = cells.join("");
    const top = data.models.length ? data.models[0].input + data.models[0].output || 1 : 1, box = el.querySelector("[data-models]");
    if (box) box.innerHTML = data.models.slice(0, 5).map((m) => `<div class="ac-model"><span>${esc(m.model)}</span><b>${short(m.input + m.output)}</b><u><s style="width:${Math.round((m.input + m.output) / top * 100)}%"></s></u></div>`).join("");
  }
  async function services(el) {
    const box = el.querySelector("[data-svcs]");
    try {
      const rows = (await api("/account/services")).filter((s) => s.connected);
      box.innerHTML = (rows.map((s) => {
        const more = [s.plan && (/тариф/i.test(s.plan) ? s.plan : "тариф " + s.plan), s.balance && "баланс " + s.balance, s.renews && "оновлення " + s.renews].filter(Boolean).join(" · ");
        return `<div class="ac-svc"><b>${esc(s.name)}</b><em class="ok">${esc(more || "підключено")}</em>${s.error ? `<small class="err">${esc(s.error)}</small>` : ""}</div>`;
      }).join("") || '<p class="ac-note">Ще жодної. Без моделі Скайнет не зможе відповідати.</p>') + '<button class="ac-b" data-prov>Підключити модель</button>';
      box.querySelector("[data-prov]").addEventListener("click", () => { try { openProv(); } catch (_) {} });
    } catch (e) { box.innerHTML = `<div class="ac-note">${esc(e.message || "Не вдалося отримати дані")}</div>`; }
  }

  /* ---------- вхід і Skynet Defense ---------- */
  const F = (name, ph, extra = "") => `<input class="sd-f" name="${name}" placeholder="${ph}" ${extra}>`;
  const ERR = '<p class="sd-err" role="alert"></p>';
  let mode = "new", hold = null, stop = 0; // hold: незавершений вхід, який чекає на «так» з іншого пристрою

  const signed = (d) => { hold = null; stop++; X.entered(d); if (d.recovery) codes(d.recovery); };
  async function waitFor(d, box) { // новий пристрій показує число й питає, чи вже впустили
    const mine = ++stop; hold = d; tab(box);
    while (mine === stop && box.isConnected) {
      await new Promise((r) => setTimeout(r, 1500)); if (mine !== stop) return;
      try {
        const s = await X.api("wait", { id: d.id, secret: d.secret });
        if (mine !== stop) return;
        if (s.status === "approved") return signed(s);
        if (s.status !== "pending") throw Object.assign(new Error(s.status === "denied" ? "На іншому пристрої відповіли «ні»" : "Час вийшов. Спробуй ще раз"), { end: true });
      } catch (e) { if (e.end || e.code === "login" || e.code === "device_limit") { hold = null; stop++; tab(box, e.message); return; } }
    }
  }
  function limit(e, retry) { // місць немає: обери, який пристрій замінити
    const d = X.sheet(`<h2>Уже три пристрої</h2><p>Обери, який прибрати замість нього.</p>${e.devices.map((x) => `<button type="button" class="sd-pick" data-id="${esc(x.id)}">${svg(IC[x.kind] || IC.pc)}<span><b>${esc(x.name)}</b><small>${seen(x.seen)}</small></span></button>`).join("")}${ERR}`);
    d.querySelectorAll("[data-id]").forEach((b) => b.addEventListener("click", async () => { try { await retry(b.dataset.id); d.close(); } catch (x) { d.querySelector(".sd-err").textContent = x.message; } }));
  }
  async function enter(body, box) {
    try {
      const d = await X.api("login", body);
      if (d.pending) return void waitFor({ ...d, body }, box);
      if (d.need_recovery) { hold = { spare: true, body }; return tab(box); }
      signed(d);
    } catch (e) { if (e.code === "device_limit") return limit(e, async (id) => signed(await X.api("login", { ...body, replace: id }))); throw e; }
  }
  function tab(box, error = "") {
    const google = SS.info.google ? `<button type="button" class="sd-b wide" data-google>Увійти через Google</button><div class="sd-or">або поштою</div>` : "";
    const tabs = `<div class="ac-tabs" role="tablist"><button type="button" role="tab" data-m="new" aria-selected="${mode === "new"}">Створити акаунт</button><button type="button" role="tab" data-m="in" aria-selected="${mode !== "new"}">Увійти</button></div>`;
    let html;
    if (hold && hold.ticket) html = `<h2>Придумай пароль</h2><p>${esc(hold.email)} підтверджено. Пароль захистить акаунт, навіть якщо хтось зайде у твій Google.</p><form>${F("name", "Ім'я", `maxlength="40" value="${esc(hold.name || P.name)}"`)}${F("password", "Пароль, від 10 символів", 'type="password" autocomplete="new-password" minlength="10" required')}${ERR}<button class="sd-b p">Готово</button></form><button type="button" class="sd-link" data-cancel>Назад</button>`;
    else if (hold && hold.spare) html = `<h2>Запасний код</h2><p>Зараз немає жодного довіреного пристрою. Введи один із запасних кодів, які ти зберіг.</p><form>${F("recovery", "XXXXX-XXXXX", 'data-big autocomplete="off" required')}${ERR}<button class="sd-b p">Увійти</button></form><button type="button" class="sd-link" data-cancel>Назад</button>`;
    else if (hold) html = `<h2>Підтвердь на іншому пристрої</h2><p>Там з'явиться запитання. Вибери це число:</p><div class="ac-num">${+hold.number}</div>${hold.body ? `<form>${F("code", "або код зі Skynet Defense", 'autocomplete="one-time-code" maxlength="5" required')}${ERR}<button class="sd-b">Увійти з кодом</button></form><button type="button" class="sd-link" data-spare>Немає іншого пристрою під рукою</button>` : ERR}<button type="button" class="sd-link" data-cancel>Скасувати</button>`;
    else if (mode === "new") html = tabs + google + `<form>${F("name", "Ім'я", `maxlength="40" autocomplete="nickname" value="${esc(P.name)}"`)}${F("email", "Пошта", 'type="email" autocomplete="email" required')}${F("password", "Пароль, від 10 символів", 'type="password" autocomplete="new-password" minlength="10" required')}<div data-mail-code></div>${ERR}<button class="sd-b p">Створити</button></form>`;
    else if (mode === "link") html = tabs + `<form>${F("link", "Код або посилання з іншого пристрою", 'autocomplete="off" required')}${ERR}<button class="sd-b p">Під'єднати</button></form><button type="button" class="sd-link" data-m="in">Увійти поштою</button>`;
    else if (mode === "lost") html = tabs + `<form>${F("email", "Пошта", 'type="email" autocomplete="email" required')}${F("recovery", "Запасний код", 'autocomplete="off" required')}${F("password", "Новий пароль, від 10 символів", 'type="password" autocomplete="new-password" minlength="10" required')}${ERR}<button class="sd-b p">Задати новий пароль</button></form><button type="button" class="sd-link" data-m="in">Згадав пароль</button>`;
    else html = tabs + google + `<form>${F("email", "Пошта", 'type="email" autocomplete="email" required')}${F("password", "Пароль", 'type="password" autocomplete="current-password" required')}${ERR}<button class="sd-b p">Увійти</button></form><div class="ac-links"><button type="button" class="sd-link" data-m="link">Маю код з іншого пристрою</button><button type="button" class="sd-link" data-m="lost">Забув пароль</button></div>`;
    box.innerHTML = `<section class="ac-gate">${html}</section>${hold ? "" : `<button type="button" class="sd-link srv" data-server>${SS.server ? "Сервер: " + esc(SS.server.replace("https://", "")) : "Акаунт зберігається на цьому комп'ютері"}</button>`}`;
    const err = box.querySelector(".sd-err"); if (err) err.textContent = error;
    box.querySelectorAll("[data-m]").forEach((b) => b.addEventListener("click", () => { mode = b.dataset.m; tab(box); box.querySelector("input").focus(); }));
    const on = (s, fn) => { const n = box.querySelector(s); if (n) n.addEventListener("click", fn); };
    on("[data-cancel]", () => { hold = null; stop++; tab(box); });
    on("[data-spare]", () => { stop++; hold = { spare: true, body: hold.body }; tab(box); });
    on("[data-google]", () => google_(box)); on("[data-server]", server);
    if (!box.querySelector("form")) return;
    X.form(box, async (v) => {
      if (hold && hold.ticket) return signed(await X.api("google/finish", { ...v, ticket: hold.ticket, profile: X.profile() }));
      if (hold) return enter({ ...hold.body, ...v }, box);
      if (mode === "in") return enter(v, box);
      if (mode === "lost") return signed(await X.api("reset", v));
      if (mode === "link") {
        const m = v.link.trim().match(/^(https:\/\/[^/\s]+)\/d#([\w-]+)$/);
        if (m && m[1] !== SS.server) { await X.call("server", { method: "PUT", body: { url: m[1] } }); await X.refresh(); }
        return void waitFor(await X.api("claim", { code: m ? m[2] : v.link }), box);
      }
      const slot = box.querySelector("[data-mail-code]");
      if (SS.info.mail && !slot.firstChild) { // сервер уміє слати листи: спершу перевіряємо, що пошта справді твоя
        await X.api("mail-code", { email: v.email });
        slot.innerHTML = F("mail_code", "Код із листа", 'inputmode="numeric" autocomplete="one-time-code" maxlength="6" required'); slot.firstChild.focus(); return;
      }
      if (v.name) save({ name: v.name.trim() });
      signed(await X.api("register", { ...v, profile: X.profile() }));
    });
  }
  async function google_(box) {
    const mine = ++stop, err = box.querySelector(".sd-err");
    try {
      await X.call("google/start", { method: "POST" }); err.textContent = "Заверши вхід у браузері…";
      for (;;) {
        await new Promise((r) => setTimeout(r, 1500)); if (mine !== stop || !box.isConnected) return;
        const s = await X.call("google/status");
        if (!s.result) { if (!s.waiting) throw new Error("Час вийшов. Спробуй ще раз"); continue; }
        const d = s.result; if (d.error) throw new Error(d.error.message);
        if (d.need_password) { hold = d; return tab(box); }
        if (d.need_recovery) { mode = "in"; return tab(box, "Немає довірених пристроїв. Увійди поштою, паролем і запасним кодом"); }
        return d.pending ? void waitFor(d, box) : signed(d);
      }
    } catch (e) { tab(box, e.message); }
  }
  function server() {
    const d = X.sheet(`<h2>Де живе акаунт</h2><p>Зараз ${SS.server ? "на сервері " + esc(SS.server) : "у базі на цьому комп'ютері"}. Якщо є спільний сервер Скайнета, встав його адресу.</p><form>${F("url", "https://…", `value="${esc(SS.server)}" autocomplete="off"`)}${ERR}<button class="sd-b p">Зберегти</button></form><p class="ac-note">Порожнє поле повертає базу на цьому комп'ютері.</p>`);
    X.form(d, async (v) => { await X.call("server", { method: "PUT", body: v }); d.close(); X.refresh(); });
  }
  function codes(list) {
    const d = X.sheet(`<h2>Збережи запасні коди</h2><p>Вони повернуть акаунт, якщо забудеш пароль або загубиш пристрої. Більше ми їх не покажемо.</p><div class="sd-codes">${list.map((c) => `<code>${esc(c)}</code>`).join("")}</div><div class="sd-two"><button type="button" class="sd-b" data-copy>Скопіювати</button><button type="button" class="sd-b p" data-ok>Я зберіг</button></div>`);
    d.dataset.stay = "1";
    d.querySelector("[data-copy]").onclick = async (e) => { try { await navigator.clipboard.writeText("Запасні коди Скайнета\n" + list.join("\n")); e.target.textContent = "Скопійовано"; } catch (_) { getSelection().selectAllChildren(d.querySelector(".sd-codes")); e.target.textContent = "Виділено, тисни Ctrl+C"; } };
    d.querySelector("[data-ok]").onclick = () => d.close();
  }
  function again(title, text, label, run, warn) { // дія, для якої треба ще раз ввести пароль
    const d = X.sheet(`<h2>${title}</h2><p>${text}</p><form>${F("password", "Твій пароль", 'type="password" autocomplete="current-password" required')}${ERR}<div class="sd-two"><button type="button" class="sd-b" data-x>Скасувати</button><button class="sd-b ${warn ? "warn" : "p"}">${label}</button></div></form>`);
    d.querySelector("[data-x]").onclick = () => d.close();
    X.form(d, async (v) => { await run(v); d.close(); });
  }
  const remove = (id) => { const x = SS.me.devices.find((v) => v.id === id); if (x) again(`Прибрати «${esc(x.name)}»?`, "Він одразу вийде з акаунта.", "Прибрати", async (v) => { SS.me = await X.api(`devices/${id}/remove`, v); dispatchEvent(new CustomEvent("sk-session", { detail: SS })); }, true); };

  async function add() { // одноразовий QR
    const d = X.sheet(`<h2>Додати пристрій</h2><div data-in><p>Готую код…</p></div>${ERR}`, "add"), box = d.querySelector("[data-in]"), err = d.querySelector(".sd-err");
    let t = 0; const done = () => d.close(); addEventListener("sk-approved", done);
    d.addEventListener("close", () => { clearTimeout(t); removeEventListener("sk-approved", done); X.api("invite", null, "DELETE").catch(() => {}); });
    const show = async () => {
      err.textContent = "";
      try {
        const v = await X.api("invite", {}), link = v.url || (SS.server ? `${SS.server}/d#${v.code}` : ""); if (!d.isConnected) return;
        box.innerHTML = `${v.qr ? `<img class="sd-qr" alt="QR для підключення" src="data:image/svg+xml,${encodeURIComponent(v.qr)}">` : ""}<p>Наведи камеру телефона. Для іншого комп'ютера скопіюй посилання: Акаунт → Увійти → «Маю код».</p><div class="sd-code">${esc(v.code)}</div><div class="sd-left" style="--ttl:${v.ttl}s"><i></i></div>${link ? '<button type="button" class="sd-b" data-copy>Скопіювати посилання</button>' : ""}`;
        const c = box.querySelector("[data-copy]"); if (c) c.onclick = async () => { try { await navigator.clipboard.writeText(link); c.textContent = "Скопійовано"; } catch (_) { c.textContent = link; } };
        t = setTimeout(() => { box.innerHTML = '<p>Код згорів. Він живе дві хвилини.</p><button type="button" class="sd-b p">Новий код</button>'; box.querySelector("button").onclick = show; }, v.ttl * 1000);
      } catch (e) { box.innerHTML = ""; err.textContent = e.message; }
    };
    if (SS.server || SS.shared) return show();
    box.innerHTML = `<p>Твій акаунт живе на цьому комп'ютері. Щоб телефон його побачив, Скайнет відкриє захищену адресу через Cloudflare. Видно буде лише вхід в акаунт, до самого комп'ютера доступу немає.</p><p>Адреса діє, поки Скайнет увімкнений.</p><button type="button" class="sd-b p">Відкрити доступ</button>`;
    const b = box.querySelector("button");
    b.onclick = async () => { b.disabled = true; b.textContent = "Відкриваю…"; err.textContent = ""; try { SS.shared = (await X.call("share", { body: { on: true } })).url; show(); } catch (e) { err.textContent = e.message; b.disabled = false; b.textContent = "Спробувати ще"; } };
  }
  const EV = { created: "Створено акаунт", device_added: "Додано пристрій", device_removed: "Прибрано пристрій", logout: "Вихід", bad_code: "Невірний код", recovery_used: "Використано запасний код", recovery_new: "Нові запасні коди", password_changed: "Змінено пароль", approved: "Впущено", denied: "Відмовлено" };
  async function log() {
    try {
      const rows = await X.api("events");
      X.sheet(`<h2>Останні події</h2><div class="sd-log">${rows.map((r) => `<div class="${/bad|denied/.test(r.kind) ? "bad" : ""}"><b>${EV[r.kind] || esc(r.kind)}</b><span>${esc(r.note)}</span><time>${new Date(r.at * 1000).toLocaleString("uk-UA", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</time></div>`).join("")}</div>`);
    } catch (e) { try { toast(e.message); } catch (_) {} }
  }
  function defense(box) {
    box.innerHTML = `<section class="ac-def"><div class="df-ring"><svg viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="46"/><circle class="t" cx="50" cy="50" r="46"/></svg><b data-code>·····</b></div>
      <div><h3>${svg(IC.shield)}Skynet Defense</h3><p>Код для входу на новому пристрої. Діє один раз.</p><button type="button" class="sd-b p" data-add>Додати пристрій</button><p class="sd-err" data-prob></p></div></section>`;
    ring(box);
  }
  function ring(box) {
    const d = SS.defense, c = box.querySelector("[data-code]"), t = box.querySelector(".df-ring .t"); if (!d || !c) return;
    if (c.textContent === d.code) return; c.textContent = d.code;
    t.style.animation = "none"; void t.getBoundingClientRect(); // коло стартує з того місця, де код є насправді
    t.style.animation = `dfring ${d.step}s linear ${-(d.step - d.left + (performance.now() - d.at) / 1000)}s forwards`;
  }
  function gate(el) {
    const box = el.querySelector("[data-gate]"), dz = el.querySelector("[data-danger]"); let shown = "";
    const draw = () => {
      if (!el.isConnected) { removeEventListener("sk-session", draw); removeEventListener("sk-defense", tick); return; }
      paint(el); dz.hidden = !SS.signed; el.querySelector("[data-defst]").textContent = SS.signed ? "увімкнено для цього акаунта" : "увійди, щоб увімкнути";
      const state = !SS.ready ? "wait" : SS.signed ? "in" : "out|" + !!SS.info.google + SS.info.mail + SS.server;
      if (state !== shown && !(state.startsWith("out") && shown.startsWith("out") && box.querySelector("input:focus"))) { shown = state; el.scrollTop = 0; state === "wait" ? (box.innerHTML = "") : SS.signed ? defense(box) : tab(box); }
      if (SS.signed) {
        const p = box.querySelector("[data-prob]"); if (p) p.textContent = SS.problem;
        el.querySelector("[data-codes]").textContent = `Запасні коди: ${SS.me ? SS.me.recovery_left : ""}`;
      }
    };
    const tick = () => ring(box);
    addEventListener("sk-session", draw); addEventListener("sk-defense", tick); draw(); if (SS.signed) X.refresh();
    el.addEventListener("click", (e) => {
      const b = e.target.closest("button"); if (!b) return;
      if ("add" in b.dataset) add(); else if (b.dataset.rm) remove(b.dataset.rm);
      else if ("passCh" in b.dataset) X.password(); else if ("log" in b.dataset) log();
      else if ("codes" in b.dataset) again("Нові запасні коди", "Старі коди перестануть діяти.", "Створити", async (v) => { const r = await X.api("recovery", v); setTimeout(() => codes(r.recovery)); X.refresh(); });
      else if ("out" in b.dataset) { const d = X.sheet('<h2>Вийти з акаунта?</h2><p>Розмови на цьому комп\'ютері лишаться. Повернутися можна з паролем.</p><div class="sd-two"><button type="button" class="sd-b" data-x>Лишитись</button><button type="button" class="sd-b p" data-y>Вийти</button></div>'); d.querySelector("[data-x]").onclick = () => d.close(); d.querySelector("[data-y]").onclick = async () => { await X.sync(true); await X.api("logout", {}).catch(() => {}); d.close(); mode = "in"; X.refresh(); }; }
      else if ("del" in b.dataset) again("Видалити акаунт назавжди?", "Зникнуть пристрої, тариф і збережені в акаунті розмови. Те, що є на цьому комп'ютері, лишиться.", "Видалити", async (v) => { await X.api("delete", v); mode = "new"; X.refresh(); }, true);
    });
  }
  // профіль з акаунта важливіший за локальний, якщо в акаунті він заповнений
  if (X) addEventListener("sk-session", () => {
    const r = SS.signed && SS.me && SS.me.profile; if (!r) return;
    const next = { name: r.name || P.name, avatar: r.avatar || "", banner: r.banner || P.banner };
    if (document.querySelector("[data-skaccount].editing") || (next.name === P.name && next.avatar === P.avatar && JSON.stringify(next.banner) === JSON.stringify(P.banner))) return;
    save(next, true); document.querySelectorAll("[data-skaccount][data-m]").forEach((el) => { paint(el); el.querySelector("[data-name]").value = P.name; });
  });
  async function week(el) { // справи агента по днях, з його журналу
    let rows = [];
    try { rows = (await api("/agent/journal?limit=200")) || []; } catch (_) {}
    const days = Array.from({ length: 7 }, (_, i) => { const d = new Date(); d.setDate(d.getDate() - 6 + i); return d; });
    const stamp = (r) => { const t = r.at ?? r.ts ?? r.time ?? r.t; const d = new Date(typeof t === "number" && t < 1e12 ? t * 1000 : t); return Number.isNaN(+d) ? "" : dayKey(d); };
    const n = days.map((d) => rows.filter((r) => stamp(r) === dayKey(d)).length), max = Math.max(1, ...n), box = el.querySelector("[data-week]");
    if (!box) return;
    box.innerHTML = days.map((d, i) => `<div class="${i === 6 ? "on" : ""}"><em>${n[i]}</em><i style="--h:${n[i] / max};animation-delay:${i * 45}ms"></i><small>${i === 6 ? "сьогодні" : d.toLocaleDateString("uk-UA", { weekday: "short" })}</small></div>`).join("");
    const t = n[6], word = t % 10 === 1 && t % 100 !== 11 ? "справа" : t % 10 >= 2 && t % 10 <= 4 && (t % 100 < 10 || t % 100 > 20) ? "справи" : "справ", sum = n.reduce((a, b) => a + b, 0);
    el.querySelector("[data-today]").textContent = t ? `${t} ${word} за сьогодні` : "Сьогодні ще без справ";
    el.querySelector("[data-sub]").textContent = sum ? `За тиждень я зробив для тебе дій: ${sum}.` : "Попроси мене щось зробити, і тут з'являться стовпчики.";
  }
  /* ---------- вкладка ---------- */
  function mount(el) {
    el.dataset.m = "1"; el.classList.add("ac"); el.dataset.quiet = "";
    el.innerHTML = view();
    const $ = (s) => el.querySelector(s);
    const repaint = () => {
      paint(el);
      const img = P.banner.kind === "image";
      $("[data-zoomrow]").hidden = $("[data-panhint]").hidden = !img; $("[data-zoom]").value = P.banner.zoom || 100;
      el.querySelectorAll("[data-grad]").forEach((b) => b.setAttribute("aria-pressed", P.banner.kind === "gradient" && P.banner.value === GRADS[+b.dataset.grad][1]));
    };
    $("[data-name]").value = P.name; repaint(); swing(el); usage(el); services(el);
    if (X) gate(el);
    week(el);
    $("[data-todef]").addEventListener("click", () => $("[data-gate]").scrollIntoView({ behavior: calm() ? "auto" : "smooth" }));
    $("[data-edit]").addEventListener("click", (e) => {
      const on = el.classList.toggle("editing"); if (on && el.classList.contains("turned")) $("[data-turn]").click();
      $("[data-editor]").hidden = !on; $("[data-info]").hidden = on; el.scrollTop = 0;
      e.target.textContent = on ? "Готово" : "Змінити пропуск"; e.target.setAttribute("aria-expanded", on);
      if (on) $("[data-name]").focus({ preventScroll: true });
    });
    let nt = 0; $("[data-name]").addEventListener("input", (e) => { P.name = e.target.value; paint(el); clearTimeout(nt); nt = setTimeout(() => save({ name: e.target.value.trim() }), 300); });
    const fail = (e) => { try { toast(e.message || "Не вдалося обробити зображення"); } catch (_) {} };
    const pick = (btn, input, patch) => {
      $(btn).addEventListener("click", () => $(input).click());
      $(input).addEventListener("change", async (e) => { const f = e.target.files[0]; e.target.value = ""; if (!f) return; try { save(patch(await readImage(f))); repaint(); } catch (err) { fail(err); } });
    };
    pick("[data-ava-up]", "[data-ava-file]", (im) => ({ avatar: toAvatar(im) }));
    pick("[data-ban-up]", "[data-ban-file]", (im) => ({ banner: { kind: "image", value: toBanner(im), x: 50, y: 50, zoom: 100 } }));
    $("[data-ava-del]").addEventListener("click", () => { save({ avatar: "" }); repaint(); });
    el.querySelectorAll("[data-grad]").forEach((b) => b.addEventListener("click", () => { save({ banner: { kind: "gradient", value: GRADS[+b.dataset.grad][1] } }); repaint(); }));
    $("[data-color]").addEventListener("input", (e) => { const c = e.target.value; save({ banner: { kind: "color", value: `linear-gradient(180deg,${c},color-mix(in srgb,${c} 55%,#000))` } }); repaint(); });
    $("[data-zoom]").addEventListener("input", (e) => { P.banner.zoom = +e.target.value; paint(el); });
    $("[data-zoom]").addEventListener("change", (e) => save({ banner: { zoom: +e.target.value } }));
    // картинку на смузі можна посунути, поки відкрите редагування
    const bn = $("[data-banner-el]"); let pan = null;
    bn.addEventListener("pointerdown", (e) => { if (P.banner.kind !== "image" || !el.classList.contains("editing")) return; pan = { x: e.clientX, y: e.clientY, bx: P.banner.x, by: P.banner.y }; bn.setPointerCapture(e.pointerId); });
    bn.addEventListener("pointermove", (e) => {
      if (!pan) return; const r = bn.getBoundingClientRect();
      P.banner.x = Math.max(0, Math.min(100, pan.bx - ((e.clientX - pan.x) / r.width) * 100)); P.banner.y = Math.max(0, Math.min(100, pan.by - ((e.clientY - pan.y) / r.height) * 100)); paint(el);
    });
    const end = () => { if (!pan) return; pan = null; save({ banner: { x: P.banner.x, y: P.banner.y } }); };
    bn.addEventListener("pointerup", end); bn.addEventListener("pointercancel", end);
  }
  const scan = () => document.querySelectorAll("[data-skaccount]:not([data-m])").forEach((el) => {
    const body = el.closest(".body"); if (body) body.classList.add("flush");
    try { mount(el); } catch (e) { console.error(e); }
  });
  new MutationObserver(scan).observe(document.body, { childList: true, subtree: true });
  scan();
})();
