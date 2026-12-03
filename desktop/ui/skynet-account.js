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
@media(prefers-reduced-motion:reduce){.acc-bimg{transition:none}}`;
  document.head.append(css);

  /* ---------- вкладка ---------- */
  function mount(el) {
    el.dataset.m = "1";
    el.innerHTML = `<div class="acc"><h2>Акаунт</h2>
      ${profileCardHTML()}
      <div class="acc-sec"><h4>Профіль</h4>
        <p class="sub">Ім'я й зображення зберігаються лише на цьому комп'ютері й нікуди не надсилаються.</p>
        <div class="acc-r"><label>Ім'я</label><input class="acc-in" data-name maxlength="40" placeholder="Як до тебе звертатись" autocomplete="off"></div>
        <div class="acc-r"><label>Аватар</label><button class="acc-b on" data-ava-up>Обрати зображення…</button><button class="acc-b" data-ava-del>Прибрати</button><input type="file" accept="image/*" data-ava-file hidden></div>
      </div>
      <div class="acc-sec"><h4>Банер за аватаром</h4>
        <p class="sub">Банер — лише фон картки профілю. Для власного зображення перетягуй банер, щоб зсунути, і змінюй масштаб повзунком.</p>
        <div class="acc-r"><label>Градієнт</label><div class="acc-sw" data-grads>${GRADS.map(([n, g], i) => `<button title="${esc(n)}" data-grad="${i}" style="background:${g}"></button>`).join("")}</div></div>
        <div class="acc-r"><label>Колір</label><input type="color" data-color value="#3b2a6b" style="width:46px;height:32px;border:0;background:none;padding:0"><button class="acc-b" data-color-set>Застосувати колір</button></div>
        <div class="acc-r"><label>Зображення</label><button class="acc-b on" data-ban-up>Обрати зображення…</button><input type="file" accept="image/*" data-ban-file hidden></div>
        <div class="acc-r" data-zoomrow><label>Масштаб</label><input class="acc-range" type="range" min="100" max="300" step="5" data-zoom></div>
      </div>
      <div class="acc-sec"><h4>Підписки та баланс</h4>
        <p class="acc-note">Skynet — локальний застосунок: власних тарифів і оплати в ньому немає. Нижче — справжній стан сервісів, які ти підключив своїми ключами.</p>
        <div data-svcs><div class="acc-note">Завантажую…</div></div>
        <div class="acc-r"><button class="acc-b" data-svc-refresh>Оновити</button><span class="acc-note" data-svc-when></span></div>
      </div></div>`;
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
