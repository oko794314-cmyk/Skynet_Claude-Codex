/* Skynet: вкладка «Акаунт» у налаштуваннях.
   1) Локальний профіль: ім'я, аватар (круг, ~256 px) і банер за аватаром, як у профілях TikTok/Discord. Усе лишається на цьому
      комп'ютері (localStorage `skynet.account`), нікуди не вивантажується.
   2) «Підписки та баланс»: справжній стан підключених сервісів із backend (`/account/services`). У Skynet власних тарифів немає.
   Вигляд (пропуск на шнурку) лежить нижче й у skynet-account.css. */
(() => {
  "use strict";
  { const l = document.createElement("link"); l.rel = "stylesheet"; l.href = "skynet-account.css"; document.head.append(l); }
  const KEY = "skynet.account";
  const GRADS = [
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
    try { const v = JSON.parse(localStorage.getItem(KEY) || "null"); if (v && typeof v === "object") return { ...DEF, ...v, banner: { ...DEF.banner, ...(v.banner || {}) } }; } catch (_) {}
    return JSON.parse(JSON.stringify(DEF));
  }
  let P = load();
  function save(patch) {
    P = { ...P, ...patch, banner: { ...P.banner, ...((patch && patch.banner) || {}) } };
    try { localStorage.setItem(KEY, JSON.stringify(P)); } catch (_) { try { toast("Не вдалося зберегти профіль: мало місця. Обери менше зображення."); } catch (_) {} }
    try { dispatchEvent(new CustomEvent("sk-account", { detail: P })); } catch (_) {}
  }
  addEventListener("storage", (e) => { if (e.key === KEY) { P = load(); try { dispatchEvent(new CustomEvent("sk-account", { detail: P })); } catch (_) {} } });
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

  /* ---------- вигляд: пропуск на шнурку ліворуч, цифри праворуч ---------- */
  const calm = () => matchMedia("(prefers-reduced-motion:reduce)").matches;
  const letter = (p) => (p.name || "S").trim().charAt(0).toUpperCase() || "S";
  const view = () => `
    <div class="ac-wrap">
      <div class="ac-stage">
        <div class="ac-rig" data-rig>
          <svg class="ac-strap" viewBox="0 0 120 96" aria-hidden="true"><path d="M20 0 56 78M100 0 64 78"/><rect x="50" y="74" width="20" height="13" rx="4"/><path class="ac-ring" d="M60 87v9"/></svg>
          <div class="ac-pass" data-pass tabindex="0" role="button" aria-label="Пропуск: потягни, і він гойднеться">
            <i class="ac-hole"></i>
            <div class="ac-banner" data-banner-el></div>
            <div class="ac-ava" data-ava></div>
            <b class="ac-name" data-nm></b>
            <span class="ac-role">пропуск у Скайнет</span>
            <div class="ac-nums"><div><b data-s="total">0</b><span>токенів</span></div><div><b data-s="req">0</b><span>запитів</span></div><div><b data-s="streak">0</b><span>днів поспіль</span></div></div>
            <i class="ac-code" aria-hidden="true"></i>
          </div>
        </div>
        <button class="ac-b" data-edit aria-expanded="false">Змінити пропуск</button>
      </div>
      <div class="ac-side">
        <section class="ac-editor" data-editor hidden>
          <h3>Твій пропуск</h3>
          <label class="ac-row"><span>Ім'я</span><input class="ac-in" data-name maxlength="40" placeholder="Як до тебе звертатись" autocomplete="off"></label>
          <div class="ac-row"><span>Фото</span><div><button class="ac-b" data-ava-up>Обрати…</button><button class="ac-b" data-ava-del>Прибрати</button><input type="file" accept="image/*" data-ava-file hidden></div></div>
          <div class="ac-row"><span>Смуга</span><div class="ac-sw">${GRADS.map(([n, g], i) => `<button title="${esc(n)}" aria-label="${esc(n)}" data-grad="${i}" style="background:${g}"></button>`).join("")}</div></div>
          <div class="ac-row"><span>Свій колір</span><div><input type="color" data-color value="#3b2a6b" aria-label="Свій колір"></div></div>
          <div class="ac-row"><span>Своя картинка</span><div><button class="ac-b" data-ban-up>Обрати…</button><input type="file" accept="image/*" data-ban-file hidden></div></div>
          <label class="ac-row" data-zoomrow><span>Масштаб</span><input type="range" min="100" max="300" step="5" data-zoom></label>
          <p class="ac-note" data-panhint>Картинку можна посунути прямо на пропуску.</p>
          <p class="ac-note">Профіль зберігається лише на цьому комп'ютері.</p>
        </section>
        <div data-info>
          <section><h3>Скільки токенів пішло</h3>
            <div class="ac-per"><div><span>Сьогодні</span><b data-u="today">0</b></div><div><span>7 днів</span><b data-u="week">0</b></div><div><span>30 днів</span><b data-u="month">0</b></div><div><span>Рекорд за день</span><b data-u="peak">0</b></div></div>
            <div class="ac-heat" data-heat role="img" aria-label="Витрати токенів за пів року"></div>
            <div data-models></div>
          </section>
          <section><h3>Підключені сервіси</h3>
            <div data-svcs><div class="ac-note">Завантажую…</div></div>
            <button class="ac-b" data-svc-refresh>Оновити</button>
          </section>
        </div>
      </div>
    </div>`;

  function paint(el, p = P) {
    const b = p.banner || DEF.banner, ban = el.querySelector("[data-banner-el]"), ava = el.querySelector("[data-ava]");
    if (!ban) return;
    ban.style.background = b.kind === "image" ? `url("${b.value}") ${b.x ?? 50}% ${b.y ?? 50}% / cover no-repeat` : b.value || GRADS[0][1];
    ban.style.transform = b.kind === "image" ? `scale(${(b.zoom || 100) / 100})` : "";
    ban.style.transformOrigin = `${b.x ?? 50}% ${b.y ?? 50}%`;
    ava.innerHTML = p.avatar ? `<img alt="" draggable="false" src="${esc(p.avatar)}">` : `<span>${esc(letter(p))}</span>`;
    el.querySelector("[data-nm]").textContent = p.name || "Без імені";
  }

  /* маятник: кадри крутяться лише поки пропуск справді рухається */
  function swing(el) {
    const rig = el.querySelector("[data-rig]"), card = el.querySelector("[data-pass]");
    let a = 0, v = 0, y = 0, vy = 0, raf = 0, last = 0, drag = null;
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
      if (e.button || (el.classList.contains("editing") && P.banner.kind === "image" && e.target.closest("[data-banner-el]"))) return;
      const r = el.querySelector(".ac-stage").getBoundingClientRect(), ax = r.left + r.width / 2, ay = r.top;
      drag = { ax, ay, off: Math.atan2(e.clientX - ax, e.clientY - ay) * 180 / Math.PI + a, y0: e.clientY - y, t: performance.now() };
      card.setPointerCapture(e.pointerId); card.classList.add("held"); go();
    });
    card.addEventListener("pointermove", (e) => {
      if (!drag) return;
      const na = Math.max(-42, Math.min(42, drag.off - Math.atan2(e.clientX - drag.ax, e.clientY - drag.ay) * 180 / Math.PI)), now = performance.now();
      v = (na - a) / Math.max(0.008, (now - drag.t) / 1000); drag.t = now; a = na;
      const dy = e.clientY - drag.y0; y = dy > 0 ? 34 * (1 - Math.exp(-dy / 60)) : Math.max(-10, dy * 0.2); go();
    });
    const up = () => { if (!drag) return; drag = null; v = Math.max(-220, Math.min(220, v)); card.classList.remove("held"); if (calm()) a = v = y = vy = 0; go(); };
    card.addEventListener("pointerup", up); card.addEventListener("pointercancel", up);
    card.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); v += 90; go(); } });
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
    let streak = 0; while (data.days[dayKey(at(streak))]) streak++;
    const set = (k, v) => { const n = el.querySelector(k); if (n) n.textContent = v; };
    set('[data-s="total"]', short(all.reduce((a, d) => a + sum(d), 0))); set('[data-s="req"]', short(all.reduce((a, d) => a + d.requests, 0))); set('[data-s="streak"]', streak);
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
    const box = el.querySelector("[data-svcs]"), btn = el.querySelector("[data-svc-refresh]");
    btn.disabled = true;
    try {
      const rows = await api("/account/services");
      box.innerHTML = rows.map((s) => {
        const more = [s.plan && (/тариф/i.test(s.plan) ? s.plan : "тариф " + s.plan), s.balance && "баланс " + s.balance, s.renews && "оновлення " + s.renews, s.detail].filter(Boolean).join(" · ");
        return `<div class="ac-svc"><b>${esc(s.name)}</b><em class="${s.connected ? "ok" : ""}">${s.connected ? "підключено" : "не підключено"}</em>${s.connected && more ? `<small>${esc(more)}</small>` : ""}${s.error ? `<small class="err">${esc(s.error)}</small>` : ""}</div>`;
      }).join("") || '<div class="ac-note">Поки нічого не підключено.</div>';
    } catch (e) { box.innerHTML = `<div class="ac-note">${esc(e.message || "Не вдалося отримати дані")}</div>`; }
    btn.disabled = false;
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
    $("[data-edit]").addEventListener("click", (e) => {
      const on = el.classList.toggle("editing");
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
    $("[data-svc-refresh]").addEventListener("click", () => services(el));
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
