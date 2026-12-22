/* Skynet: вкладка «Акаунт» у налаштуваннях.
   1) Локальний профіль: ім'я, аватар (круг, ~256 px) і банер за аватаром, як у профілях TikTok/Discord. Усе лишається на цьому
      комп'ютері (localStorage `skynet.account`), нікуди не вивантажується.
   2) «Підписки та баланс»: справжній стан підключених сервісів із backend (`/account/services`). У Skynet власних тарифів немає.
   Картка профілю — окрема функція `profileCardHTML`/`paintCard` на CSS-змінних, щоб дизайн можна було замінити, не чіпаючи решту. */
(() => {
  "use strict";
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
  window.SkAccount = { get: () => JSON.parse(JSON.stringify(P)), set: save, GRADS, readImage: (f) => readImage(f), toAvatar: (i) => toAvatar(i), toBanner: (i) => toBanner(i) };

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

  /* ---------- картка профілю (замінна частина) ---------- */
  function profileCardHTML() {
    return `<div class="acc-card"><div class="acc-banner"><div class="acc-bimg"></div></div>
      <div class="acc-row"><div class="acc-ava"></div><div class="acc-meta"><b class="acc-name"></b><span class="acc-sub">Локальний профіль Skynet</span></div></div></div>`;
  }
  function paintCard(card, p = P) {
    const b = p.banner || DEF.banner, img = card.querySelector(".acc-bimg"), ava = card.querySelector(".acc-ava");
    card.dataset.kind = b.kind;
    card.style.setProperty("--banner-x", (b.x == null ? 50 : b.x) + "%"); card.style.setProperty("--banner-y", (b.y == null ? 50 : b.y) + "%"); card.style.setProperty("--banner-zoom", String((b.zoom || 100) / 100));
    img.style.background = b.kind === "image" ? `center / cover no-repeat url("${b.value}")` : b.value || GRADS[0][1];
    if (b.kind === "image") img.style.backgroundPosition = "var(--banner-x) var(--banner-y)";
    ava.innerHTML = p.avatar ? `<img alt="" src="${esc(p.avatar)}">` : `<span>${esc((p.name || "S").trim().charAt(0).toUpperCase() || "S")}</span>`;
    card.querySelector(".acc-name").textContent = p.name || "Без імені";
  }

  /* ---------- стилі ---------- */
  const css = document.createElement("style");
  css.textContent = `
/* розкладка налаштувань ховає вміст панелей, поки його не дозволено явно (як для «Інтерфейсу») */
.win .body .set-page > #spane-account::before,.win .body .set-page > #spane-account::after{display:none!important}
.win .body #spane-account > [data-skaccount]{display:block!important}
.acc h2{font-size:20px;margin:0}
.acc{display:grid;gap:14px;max-width:640px}
.acc-card{position:relative;border:1px solid var(--line);border-radius:20px;overflow:hidden;background:var(--surf,#15120f);--banner-x:50%;--banner-y:50%;--banner-zoom:1}
.acc-banner{height:132px;overflow:hidden;position:relative;touch-action:none}
.acc-card[data-kind="image"] .acc-banner{cursor:grab}.acc-card[data-kind="image"] .acc-banner.drag{cursor:grabbing}
.acc-bimg{position:absolute;inset:0;transform:scale(var(--banner-zoom));transform-origin:var(--banner-x) var(--banner-y);transition:transform .15s}
.acc-banner::after{content:"";position:absolute;inset:auto 0 0 0;height:46px;background:linear-gradient(to top,color-mix(in srgb,var(--surf,#15120f) 85%,transparent),transparent);pointer-events:none}
.acc-row{display:flex;align-items:flex-end;gap:14px;padding:0 18px 16px;margin-top:-38px;position:relative}
.acc-ava{width:84px;height:84px;border-radius:50%;flex:none;overflow:hidden;border:4px solid var(--surf,#15120f);background:color-mix(in srgb,var(--acc,#e7b38a) 30%,#000);display:grid;place-items:center;font-size:32px;font-weight:700;color:var(--ink,#fff);box-shadow:0 6px 18px rgba(0,0,0,.35)}
.acc-ava img{width:100%;height:100%;object-fit:cover;display:block}
.acc-meta{display:grid;gap:2px;padding-bottom:6px;min-width:0}.acc-name{font-size:18px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.acc-sub{font-size:12px;color:var(--mut)}
.acc-sec{border:1px solid var(--line);border-radius:16px;padding:14px 16px;display:grid;gap:10px;background:color-mix(in srgb,var(--ink,#fff) 3%,transparent)}
.acc-sec h4{margin:0;font-size:14px}.acc-sec p.sub{margin:0;font-size:12.5px;color:var(--mut);line-height:1.45}
.acc-r{display:flex;align-items:center;gap:10px;flex-wrap:wrap}.acc-r>label{min-width:86px;font-size:12.5px;color:var(--mut)}
.acc-in{flex:1;min-width:140px;height:34px;border-radius:10px;border:1px solid var(--line);background:color-mix(in srgb,var(--ink,#fff) 5%,transparent);color:var(--ink);padding:0 11px;font:inherit;font-size:13px;outline:none}
.acc-in:focus{border-color:color-mix(in srgb,var(--acc) 60%,transparent)}
.acc-b{height:32px;padding:0 13px;border-radius:10px;border:1px solid var(--line);background:none;color:var(--ink);font:inherit;font-size:12.5px;cursor:pointer;transition:background .15s,border-color .15s}
.acc-b:hover{background:color-mix(in srgb,var(--ink) 7%,transparent);border-color:color-mix(in srgb,var(--acc) 45%,transparent)}.acc-b.on{background:var(--acc);color:#1a1410;border-color:transparent;font-weight:600}.acc-b:disabled{opacity:.5}
.acc-sw{display:flex;gap:8px;flex-wrap:wrap}.acc-sw button{width:46px;height:30px;border-radius:9px;border:2px solid transparent;cursor:pointer;padding:0;outline:1px solid var(--line)}.acc-sw button.on{border-color:var(--ink,#fff)}
.acc-range{flex:1;min-width:140px;accent-color:var(--acc)}
.acc-svc{display:grid;grid-template-columns:1fr auto;gap:2px 12px;padding:10px 0;border-top:1px solid var(--line)}.acc-svc:first-of-type{border-top:0}
.acc-svc b{font-size:13.5px}.acc-svc .st{font-size:11.5px;padding:2px 9px;border-radius:99px;border:1px solid var(--line);color:var(--mut);align-self:start;white-space:nowrap}.acc-svc .st.ok{color:var(--acc);border-color:color-mix(in srgb,var(--acc) 45%,transparent)}
.acc-svc .dt{grid-column:1/-1;font-size:12.5px;color:var(--mut);line-height:1.5}.acc-svc .dt em{font-style:normal;color:var(--ink)}.acc-svc .er{grid-column:1/-1;font-size:12.5px;color:#e8836f}
.acc-note{font-size:12px;color:var(--mut);line-height:1.5}
@media(prefers-reduced-motion:reduce){.acc-bimg{transition:none}}
/* профіль як у TikTok: великий аватар по центру, ім'я, три числа, одна кнопка */
.acc{max-width:720px;margin:0 auto}
.acc .acc-banner{height:170px}
.acc .acc-row{flex-direction:column;align-items:center;text-align:center;gap:8px;margin-top:-62px;padding-bottom:18px}
.acc .acc-ava{width:120px;height:120px;font-size:44px;border:0;padding:3px;background:linear-gradient(135deg,var(--acc,#e7b38a),#b5527a 55%,#5b46a8);box-shadow:0 12px 34px rgba(0,0,0,.5)}
.acc .acc-ava>*{width:100%;height:100%;border-radius:50%;border:3px solid var(--surf,#15120f);background:#2a2018;display:grid;place-items:center;box-sizing:border-box;object-fit:cover}
.acc .acc-meta{justify-items:center;padding:0}.acc .acc-name{font-size:23px;letter-spacing:-.01em}
.acc-stats{display:grid;grid-template-columns:repeat(3,1fr);text-align:center}
.acc-stats div{display:grid;gap:2px}.acc-stats div+div{border-left:1px solid var(--line)}
.acc-stats b{font-size:22px;font-variant-numeric:tabular-nums}.acc-stats span{font-size:12px;color:var(--mut)}
.acc-edit{justify-self:center;height:38px;padding:0 34px;font-weight:600}
.acc [data-editor]{display:grid}.acc [data-editor][hidden]{display:none}
.acc-nums{display:grid;grid-template-columns:repeat(4,1fr);gap:8px}
.acc-nums div{display:grid;gap:4px;padding:10px 12px;border-radius:12px;border:1px solid var(--line)}
.acc-nums span{font-size:11.5px;color:var(--mut)}.acc-nums b{font-size:17px;font-variant-numeric:tabular-nums}
.acc-heat{display:grid;grid-auto-flow:column;grid-template-rows:repeat(7,1fr);grid-auto-columns:1fr;gap:3px}
.acc-heat i,.acc-legend i{aspect-ratio:1;border-radius:3px;background:color-mix(in srgb,var(--ink,#fff) 7%,transparent)}
.acc [data-l="1"]{background:color-mix(in srgb,var(--acc,#e7b38a) 28%,transparent)}.acc [data-l="2"]{background:color-mix(in srgb,var(--acc,#e7b38a) 50%,transparent)}
.acc [data-l="3"]{background:color-mix(in srgb,var(--acc,#e7b38a) 74%,transparent)}.acc [data-l="4"]{background:var(--acc,#e7b38a)}
.acc-legend{display:flex;justify-content:flex-end;align-items:center;gap:4px;font-size:11px;color:var(--mut)}.acc-legend i{width:11px}
.acc-model{display:grid;grid-template-columns:1fr auto;gap:5px 12px;font-size:12.5px;padding:6px 0}.acc-model span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.acc-model u{grid-column:1/-1;height:5px;border-radius:9px;background:color-mix(in srgb,var(--ink,#fff) 7%,transparent);overflow:hidden}.acc-model s{display:block;height:100%;background:var(--acc,#e7b38a)}`;
  document.head.append(css);

  /* ---------- витрати токенів ---------- */
  const short = (n) => (n >= 1e6 ? (n / 1e6).toFixed(1) + " млн" : n >= 1e3 ? (n / 1e3).toFixed(1) + " тис" : String(n));
  const dayKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  async function usage(el) {
    let data = { days: {}, models: [] };
    try { if (window.SkBackend) data = await window.SkBackend.api("/account/usage"); } catch (_) {}
    const sum = (d) => (d ? d.input + d.output : 0), at = (back) => { const d = new Date(); d.setDate(d.getDate() - back); return d; };
    const last = (n) => Array.from({ length: n }, (_, i) => sum(data.days[dayKey(at(i))])).reduce((a, b) => a + b, 0);
    const all = Object.values(data.days), peak = Math.max(0, ...all.map(sum));
    let streak = 0; while (data.days[dayKey(at(streak))]) streak++;
    const set = (k, v) => { const n = el.querySelector(k); if (n) n.textContent = v; };
    set('[data-s="total"]', short(all.reduce((a, d) => a + sum(d), 0))); set('[data-s="req"]', short(all.reduce((a, d) => a + d.requests, 0))); set('[data-s="streak"]', streak);
    set('[data-u="today"]', short(last(1))); set('[data-u="week"]', short(last(7))); set('[data-u="month"]', short(last(30))); set('[data-u="peak"]', short(peak));
    // сітка: 26 тижнів, стовпець — тиждень (понеділок зверху), яскравість — частка від найбільшого дня
    const today = (new Date().getDay() + 6) % 7, cells = [];
    for (let back = 25 * 7 + today; back >= 0; back--) {
      const d = at(back), v = sum(data.days[dayKey(d)]), level = v ? Math.max(1, Math.ceil(Math.sqrt(v / peak) * 4)) : 0;
      cells.push(`<i data-l="${level}" title="${d.toLocaleDateString("uk-UA", { day: "numeric", month: "long" })}: ${short(v)} токенів"></i>`);
    }
    const heat = el.querySelector("[data-heat]"); if (heat) heat.innerHTML = cells.join("");
    const top = data.models.length ? data.models[0].input + data.models[0].output || 1 : 1;
    const box = el.querySelector("[data-models]");
    if (box) box.innerHTML = data.models.slice(0, 5).map((m) => `<div class="acc-model"><span>${esc(m.model)}</span><b>${short(m.input + m.output)}</b><u><s style="width:${Math.round((m.input + m.output) / top * 100)}%"></s></u></div>`).join("");
  }

  /* ---------- вкладка ---------- */
  function mount(el) {
    el.dataset.m = "1";
    el.innerHTML = `<div class="acc">
      ${profileCardHTML()}
      <div class="acc-stats"><div><b data-s="total">0</b><span>токенів</span></div><div><b data-s="req">0</b><span>запитів</span></div><div><b data-s="streak">0</b><span>днів поспіль</span></div></div>
      <button class="acc-b acc-edit" data-edit aria-expanded="false">Редагувати профіль</button>
      <div data-editor hidden>
      <div class="acc-sec"><h4>Профіль</h4>
        <p class="sub">Усе зберігається лише на цьому комп'ютері.</p>
        <div class="acc-r"><label>Ім'я</label><input class="acc-in" data-name maxlength="40" placeholder="Як до тебе звертатись" autocomplete="off"></div>
        <div class="acc-r"><label>Аватар</label><button class="acc-b on" data-ava-up>Обрати зображення…</button><button class="acc-b" data-ava-del>Прибрати</button><input type="file" accept="image/*" data-ava-file hidden></div>
        <div class="acc-r"><label>Градієнт</label><div class="acc-sw" data-grads>${GRADS.map(([n, g], i) => `<button title="${esc(n)}" data-grad="${i}" style="background:${g}"></button>`).join("")}</div></div>
        <div class="acc-r"><label>Колір</label><input type="color" data-color value="#3b2a6b" style="width:46px;height:32px;border:0;background:none;padding:0"><button class="acc-b" data-color-set>Застосувати колір</button></div>
        <div class="acc-r"><label>Банер</label><button class="acc-b" data-ban-up>Своє зображення…</button><input type="file" accept="image/*" data-ban-file hidden></div>
        <div class="acc-r" data-zoomrow><label>Масштаб</label><input class="acc-range" type="range" min="100" max="300" step="5" data-zoom></div>
      </div></div>
      <div class="acc-sec acc-use"><h4>Витрати токенів</h4>
        <div class="acc-nums"><div><span>Сьогодні</span><b data-u="today">0</b></div><div><span>За 7 днів</span><b data-u="week">0</b></div><div><span>За 30 днів</span><b data-u="month">0</b></div><div><span>Найбільше за день</span><b data-u="peak">0</b></div></div>
        <div class="acc-heat" data-heat role="img" aria-label="Карта витрат токенів за пів року"></div>
        <div class="acc-legend"><span>менше</span><i></i><i data-l="1"></i><i data-l="2"></i><i data-l="3"></i><i data-l="4"></i><span>більше</span></div>
        <div data-models></div>
        <p class="acc-note">Рахується з відповідей моделей, починаючи з цього оновлення.</p>
      </div>
      <div class="acc-sec"><h4>Підключені сервіси</h4>
        <div data-svcs><div class="acc-note">Завантажую…</div></div>
        <div class="acc-r"><button class="acc-b" data-svc-refresh>Оновити</button><span class="acc-note" data-svc-when></span></div>
      </div></div>`;
    el.querySelector("[data-edit]").addEventListener("click", (e) => {
      const box = el.querySelector("[data-editor]"); box.hidden = !box.hidden;
      e.target.textContent = box.hidden ? "Редагувати профіль" : "Готово"; e.target.setAttribute("aria-expanded", String(!box.hidden));
    });
    usage(el);
    const card = el.querySelector(".acc-card"), $ = (s) => el.querySelector(s);
    const repaint = () => { paintCard(card); $("[data-zoomrow]").style.display = P.banner.kind === "image" ? "" : "none"; $("[data-zoom]").value = P.banner.zoom || 100; el.querySelectorAll("[data-grad]").forEach((b) => b.classList.toggle("on", P.banner.kind === "gradient" && P.banner.value === GRADS[+b.dataset.grad][1])); };
    $("[data-name]").value = P.name; repaint();

    let nt = 0; $("[data-name]").addEventListener("input", (e) => { P.name = e.target.value; paintCard(card); clearTimeout(nt); nt = setTimeout(() => save({ name: e.target.value.trim() }), 300); });
    const fail = (e) => { try { toast(e.message || "Не вдалося обробити зображення"); } catch (_) {} };
    $("[data-ava-up]").addEventListener("click", () => $("[data-ava-file]").click());
    $("[data-ava-file]").addEventListener("change", async (e) => { const f = e.target.files[0]; e.target.value = ""; if (!f) return; try { save({ avatar: toAvatar(await readImage(f)) }); repaint(); } catch (err) { fail(err); } });
    $("[data-ava-del]").addEventListener("click", () => { save({ avatar: "" }); repaint(); });
    el.querySelectorAll("[data-grad]").forEach((b) => b.addEventListener("click", () => { save({ banner: { kind: "gradient", value: GRADS[+b.dataset.grad][1] } }); repaint(); }));
    $("[data-color-set]").addEventListener("click", () => { const c = $("[data-color]").value; save({ banner: { kind: "color", value: `linear-gradient(180deg,${c},color-mix(in srgb,${c} 55%,#000))` } }); repaint(); });
    $("[data-ban-up]").addEventListener("click", () => $("[data-ban-file]").click());
    $("[data-ban-file]").addEventListener("change", async (e) => { const f = e.target.files[0]; e.target.value = ""; if (!f) return; try { save({ banner: { kind: "image", value: toBanner(await readImage(f)), x: 50, y: 50, zoom: 100 } }); repaint(); } catch (err) { fail(err); } });
    $("[data-zoom]").addEventListener("input", (e) => { P.banner.zoom = +e.target.value; paintCard(card); });
    $("[data-zoom]").addEventListener("change", (e) => save({ banner: { zoom: +e.target.value } }));

    // перетягування банера-зображення: зсуває точку фокуса
    const bn = card.querySelector(".acc-banner"); let drag = null;
    bn.addEventListener("pointerdown", (e) => { if (P.banner.kind !== "image") return; drag = { x: e.clientX, y: e.clientY, bx: P.banner.x, by: P.banner.y }; bn.classList.add("drag"); bn.setPointerCapture(e.pointerId); });
    bn.addEventListener("pointermove", (e) => {
      if (!drag) return; const r = bn.getBoundingClientRect();
      P.banner.x = Math.max(0, Math.min(100, drag.bx - ((e.clientX - drag.x) / r.width) * 100)); P.banner.y = Math.max(0, Math.min(100, drag.by - ((e.clientY - drag.y) / r.height) * 100)); paintCard(card);
    });
    const end = () => { if (!drag) return; drag = null; bn.classList.remove("drag"); save({ banner: { x: P.banner.x, y: P.banner.y } }); };
    bn.addEventListener("pointerup", end); bn.addEventListener("pointercancel", end);

    // стан підключених сервісів
    const box = $("[data-svcs]"), when = $("[data-svc-when]");
    async function services(force) {
      const B = window.SkBackend; if (!B) { box.innerHTML = '<div class="acc-note">Backend недоступний.</div>'; return; }
      const btn = $("[data-svc-refresh]"); btn.disabled = true;
      try {
        const now = Date.now(); if (force || !services.cache || now - services.cache.at > 20000) services.cache = { at: now, rows: await B.api("/account/services") };
        const rows = services.cache.rows;
        box.innerHTML = rows.map((s) => `<div class="acc-svc"><b>${esc(s.name)}</b><span class="st${s.connected ? " ok" : ""}">${s.connected ? "Підключено" : "Не підключено"}</span>
          ${s.connected ? `<div class="dt">${s.plan ? `Тариф: <em>${esc(s.plan)}</em>` : ""}${s.balance ? `${s.plan ? " · " : ""}Баланс: <em>${esc(s.balance)}</em>` : ""}${s.renews ? ` · Оновлення: <em>${esc(s.renews)}</em>` : ""}${s.detail ? `<br>${esc(s.detail)}` : ""}</div>` : '<div class="dt">Підключи ключ у налаштуваннях (Агент або Голос).</div>'}
          ${s.error ? `<div class="er">${esc(s.error)}</div>` : ""}</div>`).join("");
        when.textContent = "Оновлено " + new Date().toLocaleTimeString("uk-UA", { hour: "2-digit", minute: "2-digit" });
      } catch (err) { box.innerHTML = `<div class="acc-note">${esc(err.message || "Не вдалося отримати дані")}</div>`; }
      btn.disabled = false;
    }
    $("[data-svc-refresh]").addEventListener("click", () => services(true));
    services(false);
  }
  const scan = () => document.querySelectorAll("[data-skaccount]:not([data-m])").forEach((el) => { try { mount(el); } catch (_) {} });
  new MutationObserver(scan).observe(document.body, { childList: true, subtree: true });
  scan();
})();
