/* Скайнет · необруталізм: Акаунт. Профіль, картка з токенами, аналітика витрат, новини й тарифи.
   Токени й покупки тут: локальна симуляція. Справжні платежі не підключені (лише з окремого дозволу власника). */
(() => {
  "use strict";
  const { $, $$, esc, fmt, icon, today, LS, api, B, Models, Wallet, Profile, avatarSvg, avatarHtml, AVA, toast, modal, render } = Neo;

  const PLANS = [
    { id: "free", name: "Free", price: "0 ₴", per: "назавжди", bg: "var(--paper)", feats: ["500 токенів на старті + 10 щодня", "Свій Qwen без ліміту (×0)", "Чат, задачі, протоколи", "Керування ПК з підтвердженням"] },
    { id: "pro", name: "Pro", price: "149 ₴", per: "/міс", bg: "var(--butter)", hot: true, feats: ["25 000 токенів щомісяця", "Сильні моделі без черги", "Голос Скайнета й швидкий режим", "Протоколи за розкладом", "Skynet Defense на всіх ПК"] },
    { id: "ultra", name: "Ultra", price: "399 ₴", per: "/міс", bg: "var(--lilac)", feats: ["100 000 токенів щомісяця", "Власна модель Sky 1.0", "Агент на телефоні 24/7", "Пріоритетна підтримка"] },
  ];
  const NEWS = [
    { tag: "Новинка", title: "Pro: Скайнет утричі швидший", text: "Сильні моделі без черги і швидкий режим для простих задач.", cta: "Спробувати Pro", act: "pro", bg: "var(--butter)", art: "bolt" },
    { tag: "-30%", title: "Пакет 10 000 токенів дешевше", text: "Лише цього тижня: більше задач за ті самі гроші.", cta: "Глянути пакети", act: "topup", bg: "var(--pink)", art: "coin" },
    { tag: "Скоро", title: "Sky 1.0: своя модель", text: "Малий Qwen для швидких відповідей + великий для складного. В Ultra першим.", cta: "Про Ultra", act: "ultra", bg: "var(--lilac)", art: "crown" },
    { tag: "Протокол", title: "«Робочий ранок» за 1 клік", text: "Пошта, Telegram, музика й план дня: усе відкривається само.", cta: "Відкрити", act: "protocols", bg: "var(--mint)", art: "proto" },
    { tag: "Бонус", title: "Запроси друга: +200", text: "Друг отримає 300 токенів, ти 200, коли він увійде.", cta: "Заробити", act: "earn", bg: "var(--sky)", art: "gift" },
  ];
  const EARN = [
    ["daily", "Щоденний вхід", "Раз на день", 10, true],
    ["learn", "Пройти навчання", "5 коротких кроків", 50],
    ["proto", "Створити свій протокол", "Ланцюжок дій без ШІ", 80],
    ["rate", "Оцінити 10 відповідей", "Допомагає агенту вчитись", 30],
    ["friend", "Запросити друга", "Коли друг увійде", 200],
  ];
  const PACKS = [["500", "Старт", "49 ₴"], ["2 000", "Щодня", "149 ₴"], ["10 000", "Робота", "499 ₴"]];
  const MCOL = ["#D9CCFF", "#FFF1A8", "#C8F0DA", "#FFD6C2", "#BFE3FF", "#FFC8E1"];

  /* ---------- дані для аналітики: з ядра (реальні токени моделей) або з гаманця; порожньо — так і показуємо ---------- */
  async function usage() {
    let days = {}, models = [], real = false;
    try {
      const u = await api("/account/usage");
      Object.entries(u.days || {}).forEach(([d, v]) => { days[d] = Math.ceil(((v.input || 0) + (v.output || 0)) / 1000); });
      models = (u.models || []).map((m) => ({ name: Models.name(m.model), v: Math.ceil(((m.input || 0) + (m.output || 0)) / 1000) })).filter((m) => m.v > 0);
      real = Object.values(days).some((v) => v > 0);
    } catch (_) {}
    if (!real) {
      days = { ...(Wallet.s.spent || {}) };
      real = Object.values(days).some((v) => v > 0);
    }
    const out = [];
    for (let i = 13; i >= 0; i--) { const d = new Date(Date.now() - i * 864e5).toISOString().slice(0, 10); out.push({ d, v: days[d] || 0 }); }
    const sample = false;
    if (!models.length) models = [{ name: Models.name(Models.current()), v: out.reduce((n, x) => n + x.v, 0) }];
    return { days: out, models, sample };
  }
  function barsHtml(days) {
    const max = Math.max(1, ...days.map((x) => x.v));
    return `<div class="bars">${days.map((x) => `<div class="bar ${x.d === today() ? "today" : ""}" style="height:${Math.max(3, Math.round(x.v / max * 100))}%" data-v="${fmt(x.v)} ток."></div>`).join("")}</div>
      <div class="bar-l">${days.map((x, i) => `<span>${i % 2 ? "" : x.d.slice(8)}</span>`).join("")}</div>`;
  }
  function donut(models) {
    const total = models.reduce((n, m) => n + m.v, 0) || 1; let a = 0;
    const segs = models.map((m, i) => { const f = m.v / total; const s = `<circle r="15.9" cx="18" cy="18" fill="none" stroke="${MCOL[i % MCOL.length]}" stroke-width="6" stroke-dasharray="${(f * 100).toFixed(2)} ${(100 - f * 100).toFixed(2)}" stroke-dashoffset="${(25 - a).toFixed(2)}"/>`; a += f * 100; return s; }).join("");
    return `<svg viewBox="-3 -3 42 42" width="140" height="140" style="flex-shrink:0" role="img" aria-label="Витрати за моделями"><circle r="15.9" cx="18" cy="18" fill="none" stroke="#16161D" stroke-width="8.5"/>${segs}<circle r="12.6" cx="18" cy="18" fill="#fff" stroke="#16161D" stroke-width=".9"/><circle r="19.2" cx="18" cy="18" fill="none" stroke="#16161D" stroke-width=".9"/></svg>`;
  }

  async function miniChart(el) {
    const u = await usage(); if (!el.isConnected) return;
    const week = u.days.slice(-7).reduce((n, x) => n + x.v, 0);
    el.innerHTML = `<div class="kpis" style="grid-template-columns:1fr 1fr"><div class="kpi"><b>${fmt(week)}</b><span>за 7 днів${u.sample ? " · приклад" : ""}</span></div><div class="kpi"><b>${fmt(Wallet.balance)}</b><span>на картці</span></div></div>${barsHtml(u.days)}`;
  }

  /* ---------- сторінка ---------- */
  /* bento: велика темна картка з рівнем і три світлі з активністю, днями й задачами */
  /* bento: велика темна картка з рівнем і три світлі: справжня активність з ядра, дні разом, виконані задачі */
  function bento(lvl, done, days) {
    return `<section class="bento" aria-label="Твоя статистика">
      <article class="bn-big"><span class="bn-pill">Рівень ${lvl.n}</span><b class="bn-num">${lvl.pct}<small>%</small></b><p>шляху до рівня ${lvl.n + 1}. Ще ${fmt(lvl.left)} XP: виконуй задачі й заходь щодня.</p></article>
      <article class="bn-act" id="bnAct"><div><span class="bn-k">Активність</span><b>…</b><small>рахую</small></div><span class="bn-bars" aria-hidden="true"></span></article>
      <article class="bn-days"><b>${days}</b><span class="bn-k">${days === 1 ? "день" : days < 5 ? "дні" : "днів"} разом</span></article>
      <article class="bn-rate"><span class="bn-star">${icon("check")}</span><div><b>${done} ${done === 1 ? "задача" : done > 1 && done < 5 ? "задачі" : "задач"}</b><small>виконано, +2 токени за кожну</small></div></article>
    </section>`;
  }
  async function fillBento() {
    const el = $("#bnAct"); if (!el) return;
    const u = await usage(); if (!el.isConnected) return;
    const vals = u.days.slice(-12).map((x) => x.v), sum = vals.reduce((a, b) => a + b, 0), max = Math.max(...vals, 1);
    el.innerHTML = `<div><span class="bn-k">Активність</span><b>${sum ? fmt(sum) : "0"}</b><small>${sum ? "тис. токенів моделей за 12 днів" : "за 12 днів ще нічого: напиши Скаю"}</small></div>
      <span class="bn-bars" aria-hidden="true">${vals.map((v, i) => `<i style="--h:${v ? Math.max(8, Math.round(v / max * 100)) : 4}%;--k:${i}"${v ? "" : ' class="z"'}></i>`).join("")}</span>`;
  }
  render.account = (view) => {
    const pro = Wallet.s.plan === "pro" || Wallet.s.plan === "ultra";
    const done = Object.keys(Wallet.s.done).filter((k) => k.startsWith("task-")).length;
    const xp = Wallet.s.tx.reduce((n, t) => n + Math.abs(t.amt), 0) - 500 + done * 20 + 40;
    const lvl = { n: 1 + Math.floor(Math.max(0, xp) / 150) }; lvl.left = 150 - (Math.max(0, xp) % 150); lvl.pct = Math.round((150 - lvl.left) / 150 * 100);
    const days = Math.max(1, Math.round((Date.now() - new Date(Profile.s.since).getTime()) / 864e5) + 1);
    view.innerHTML = `<div class="acc">
      <section class="card profile">
        <button class="ava" id="avaBtn" aria-label="Змінити аватарку">${avatarHtml()}</button>
        <div class="col" style="gap:4px;min-width:0">
          <div class="row" style="flex-wrap:wrap;gap:8px"><h2>${esc(Profile.s.name)}</h2><span class="badge" style="background:${pro ? "var(--accent)" : "var(--soft)"}">${icon(pro ? "crown" : "star")}${pro ? esc(Wallet.s.plan.toUpperCase()) : "FREE"}</span></div>
          <button class="uname" id="unameBtn">@${esc(Profile.s.user)} ${icon("edit")}</button>
          <div class="row" style="margin-top:12px;gap:8px;flex-wrap:wrap"><button class="btn sm ${pro ? "" : "dark"}" id="plansBtn">${icon("crown")}${pro ? "Мій тариф" : "Тарифи"}</button><a class="btn sm" href="#look">${icon("wand")}Вигляд</a></div>
          <div class="xp"><div class="row" style="justify-content:space-between"><b style="font:800 13px var(--head)">Рівень ${lvl.n}</b><span class="muted">ще ${fmt(lvl.left)} XP до ${lvl.n + 1}</span></div><div class="xp-bar"><i style="width:${lvl.pct}%"></i></div></div>
        </div>
      </section>

      <section class="wallet">
        <div class="card3d" id="c3d" tabindex="0" role="button" aria-label="Картка Скайнета: натисни, щоб перевернути">
          <div class="card3d-in" id="c3in">
            <div class="bank ${pro ? "pro" : ""}">
              <span class="wave"></span><span class="wave2"></span>
              <div class="row" style="justify-content:space-between"><b style="font:900 17px var(--head)">SKYNET${pro ? " PRO" : " CARD"}</b><span class="chipc"></span></div>
              <div><div style="font-size:12px;font-weight:850;letter-spacing:.08em">БАЛАНС ТОКЕНІВ</div><div class="bal" id="bal">${fmt(Wallet.balance)}</div></div>
              <div class="row" style="justify-content:space-between"><span class="num">SKY •••• ${Neo.Market ? Neo.Market.cardNumber().slice(-4) : "0000"}</span><b style="font:800 14px var(--head);text-transform:uppercase">${esc(Profile.s.user)}</b></div>
            </div>
            <div class="bank back">
              <div class="stripe"></div>
              <div class="row" style="justify-content:space-between"><span style="font-size:13px;font-weight:700;opacity:.8">Токени не виводяться в гроші: лише на роботу агента</span><span class="cvv">S-${String(Wallet.balance % 1000).padStart(3, "0")}</span></div>
              <div class="row" style="justify-content:space-between"><span style="font-size:12px;font-weight:800">${icon("shield")} Захищено Skynet Defense</span><span style="font:800 12px var(--head)">1 ток. ≈ 1 000 токенів моделі</span></div>
            </div>
          </div>
        </div>
        <div class="wallet-btns">
          <button class="btn dark" id="topup">${icon("plus")}Поповнити</button>
          <button class="btn" id="earn">${icon("gift")}Заробити</button>
          <button class="btn" id="hist">${icon("clock")}Історія</button>
          <button class="btn" id="moreW">${icon("grip")}Ще</button>
        </div>
      </section>
      ${bento(lvl, done, days)}
    </div>

    <section class="card" style="margin-top:18px"><h2>${icon("chart")}Витрати токенів<span class="badge" id="smp" hidden style="margin-left:auto;background:var(--soft)">приклад</span></h2><div id="an"><div class="empty">Рахую…</div></div></section>
    <section class="card" style="margin-top:18px"><h2>${icon("key")}Мої сервіси ШІ<a class="more" href="#models">Керувати</a></h2><div class="grid g3" id="svc"><div class="empty">Завантажую…</div></div></section>`;

    $("#avaBtn").addEventListener("click", avatarModal);
    $("#unameBtn").addEventListener("click", nameModal);
    $("#topup").addEventListener("click", topupModal);
    $("#earn").addEventListener("click", earnModal);
    $("#hist").addEventListener("click", histModal);
    $("#moreW").addEventListener("click", () => modal("Токени", `<div class="list">
        <button class="li" data-w="xfer">${icon("swap")}<span class="grow"><b>Переказ</b><span class="muted">Надіслати токени іншому користувачу</span></span></button>
        <button class="li" data-w="promo">${icon("gift")}<span class="grow"><b>Промокод</b><span class="muted">Ввести код на токени чи знижку</span></span></button>
        <a class="li" href="#market" data-close>${icon("shop")}<span class="grow"><b>Маркет</b><span class="muted">Теми, улюбленці й захист</span></span></a>
      </div>`, (m, close) => m.querySelectorAll("[data-w]").forEach((b) => b.addEventListener("click", () => { close(); b.dataset.w === "xfer" ? Neo.Market.transfer() : Neo.Market.promo(); }))));
    $("#plansBtn").addEventListener("click", plansModal);
    $$("[data-act]").forEach((b) => b.addEventListener("click", () => { const a = b.dataset.act; if (a === "pro" || a === "ultra") planModal(a); else if (a === "topup") topupModal(); else if (a === "earn") earnModal(); else location.hash = a; }));
    setupCard($("#c3d"), $("#c3in"));
    analytics();
    services();
  };

  /* справжні підключення з ядра: які провайдери підключені, тариф і баланс, якщо сервіс їх віддає */
  async function services() {
    const box = $("#svc"); if (!box) return;
    if (!(await Neo.ready)) { box.innerHTML = `<div class="empty" style="grid-column:1/-1">Видно, коли Скайнет запущено на ПК.</div>`; return; }
    let list = []; try { list = await api("/account/services"); } catch (e) { box.innerHTML = `<div class="empty" style="grid-column:1/-1">${esc(e.message)}</div>`; return; }
    const on = list.filter((x) => x.connected), off = list.filter((x) => !x.connected);
    box.innerHTML = (on.length ? on : []).map((x) => `<div class="li" style="background:var(--mint)"><span class="ic-box" style="background:#fff">${icon("check")}</span><span class="grow" style="min-width:0"><b style="display:block">${esc(x.name)}</b><span class="muted">${esc([x.plan, x.balance != null ? "баланс " + x.balance : "", x.detail, x.error].filter(Boolean).join(" · ") || "підключено")}</span></span></div>`).join("")
      + (on.length ? "" : `<div class="empty" style="grid-column:1/-1">Ще жодного: підключи Qwen або ключ у «Моделі». Доступні: ${off.slice(0, 6).map((x) => esc(x.name.split(" (")[0])).join(", ")}.</div>`);
  }

  function artPath(n) {
    return { bolt: "M13 2L4 14h7l-1 8 9-12h-7z", coin: "M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z", crown: "M2 8l5 4.5L12 4l5 8.5L22 8l-2.5 12h-15z", proto: "M3 3h7v7H3zM14 3h7v7h-7zM8.5 14h7v7h-7z", gift: "M2 8h20v5H2zM4 13h16v9H4z" }[n];
  }

  function setupCard(wrap, inner) {
    let flip = false, raf = 0, rx = 0, ry = 0;
    const apply = () => { raf = 0; inner.style.transform = `rotateY(${(flip ? 180 : 0) + ry}deg) rotateX(${rx}deg)`; };
    const fine = matchMedia("(hover:hover) and (pointer:fine)").matches && !matchMedia("(prefers-reduced-motion:reduce)").matches;
    if (fine) {
      wrap.addEventListener("pointermove", (e) => { const r = wrap.getBoundingClientRect(); ry = ((e.clientX - r.left) / r.width - .5) * 16; rx = -((e.clientY - r.top) / r.height - .5) * 12; inner.style.transition = "transform .08s"; if (!raf) raf = requestAnimationFrame(apply); });
      wrap.addEventListener("pointerleave", () => { rx = ry = 0; inner.style.transition = ""; apply(); });
    }
    const toggle = () => { flip = !flip; inner.style.transition = ""; apply(); };
    wrap.addEventListener("click", toggle);
    wrap.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); toggle(); } });
  }
  function setupNews(box) {
    let x0 = 0, s0 = 0, down = false, moved = false;
    box.addEventListener("pointerdown", (e) => { if (e.pointerType !== "mouse" || e.target.closest("button")) return; down = true; moved = false; x0 = e.clientX; s0 = box.scrollLeft; box.classList.add("drag"); });
    addEventListener("pointermove", (e) => { if (!down) return; const d = e.clientX - x0; if (Math.abs(d) > 3) moved = true; box.scrollLeft = s0 - d; });
    addEventListener("pointerup", () => { if (!down) return; down = false; box.classList.remove("drag"); });
    box.addEventListener("click", (e) => { if (moved) { e.stopPropagation(); e.preventDefault(); moved = false; } }, true);
  }
  function histModal() { modal("Історія токенів", `<div class="list" id="txl"></div>`, () => paintTx()); }
  function plansModal() {
    modal("Тарифи", `<div class="plans" style="grid-template-columns:1fr">${PLANS.map((p) => `<div class="plan" style="background:${p.bg};transform:none"><div class="row" style="justify-content:space-between"><b style="font:800 18px var(--head)">${p.name}</b><div class="price" style="font-size:22px">${p.price} <small>${p.per}</small></div></div>
      <ul>${p.feats.slice(0, 3).map((f) => `<li>${icon("check")}<span>${esc(f)}</span></li>`).join("")}</ul>
      ${(Wallet.s.plan || "free") === p.id ? `<button class="btn sm" disabled>Твій тариф</button>` : `<button class="btn sm ${p.hot ? "dark" : ""}" data-plan="${p.id}">${p.id === "free" ? "Повернутись" : "Обрати " + p.name}</button>`}</div>`).join("")}</div>
      <div class="muted">Ціни попередні. Оплата ще не підключена.</div>`, (m, close) => { $$("[data-plan]", m).forEach((b) => b.addEventListener("click", () => { close(); planModal(b.dataset.plan); })); });
  }
  function paintTx() {
    const l = $("#txl"); if (!l) return;
    l.innerHTML = Wallet.s.tx.slice(0, 8).map((t) => `<div class="tx"><span class="ic-box" style="width:32px;height:32px;border-width:2px;background:${t.amt > 0 ? "var(--mint)" : "var(--lilac)"}">${icon(t.amt > 0 ? "plus" : "chat")}</span><span style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(t.label)}<span class="muted" style="display:block">${new Date(t.at).toLocaleString("uk-UA", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}</span></span><span class="amt ${t.amt > 0 ? "plus" : "minus"}">${t.amt > 0 ? "+" : "−"}${fmt(Math.abs(t.amt))}</span></div>`).join("") || `<div class="empty">Поки порожньо</div>`;
  }
  async function analytics() {
    fillBento();
    const el = $("#an"); const u = await usage(); if (!el.isConnected) return;
    $("#smp").hidden = !u.sample;
    const week = u.days.slice(-7).reduce((n, x) => n + x.v, 0), avg = week / 7;
    const left = avg ? Math.floor(Wallet.balance / avg) : 0;
    el.innerHTML = `<div class="kpis" style="grid-template-columns:1fr 1fr"><div class="kpi"><b>${fmt(week)}</b><span>за тиждень</span></div><div class="kpi" style="background:${left < 7 ? "var(--peach)" : "var(--mint)"}"><b>${left ? "~" + fmt(left) : "∞"}</b><span>днів вистачить</span></div></div>
      <div class="row" style="gap:22px;align-items:flex-end;flex-wrap:wrap"><div style="flex:2;min-width:260px">${barsHtml(u.days)}</div>
      <div class="row" style="flex:1;min-width:240px;gap:14px">${donut(u.models)}<div class="legend" style="flex:1;min-width:120px">${u.models.slice(0, 6).map((m, i) => `<div class="row" style="gap:8px"><span class="sw" style="background:${MCOL[i % MCOL.length]}"></span><span style="flex:1;font-weight:750">${esc(m.name)}</span><b>${fmt(m.v)}</b></div>`).join("")}</div></div></div>
      ${left && left < 7 ? `<div class="approve" style="margin-top:14px;flex-direction:row;align-items:center"><span style="flex:1;font-weight:800">Токенів вистачить лише на ${left} дн. Pro дає 25 000 щомісяця.</span><button class="btn sm dark" data-goPro>Pro</button></div>` : ""}`;
    const g = $("[data-goPro]", el); if (g) g.addEventListener("click", () => planModal("pro"));
  }

  /* ---------- модальні вікна ---------- */
  function avatarModal() {
    modal("Аватарка", `<div class="avas">${AVA.map((_, i) => `<button data-a="${i}" class="${!Profile.s.img && Profile.s.ava === i ? "on" : ""}" aria-label="Аватар ${i + 1}">${avatarSvg(i)}</button>`).join("")}</div>
      <label class="btn" style="cursor:pointer">${icon("plus")}Завантажити своє фото<input type="file" accept="image/*" id="upl" class="sr"></label>`, (m, close) => {
      $$("[data-a]", m).forEach((b) => b.addEventListener("click", () => { Profile.s.ava = +b.dataset.a; Profile.s.img = ""; Profile.save(); close(); render.account($("#view")); }));
      $("#upl", m).addEventListener("change", (e) => {
        const f = e.target.files[0]; if (!f) return;
        const img = new Image(); const url = URL.createObjectURL(f);
        img.onload = () => { const c = document.createElement("canvas"); c.width = c.height = 160; const s = Math.min(img.width, img.height); c.getContext("2d").drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, 160, 160); Profile.s.img = c.toDataURL("image/jpeg", .85); URL.revokeObjectURL(url); Profile.save(); close(); render.account($("#view")); };
        img.src = url;
      });
    });
  }
  function nameModal() {
    modal("Профіль", `<label class="muted" for="nm">Ім'я</label><input class="field" id="nm" maxlength="30" value="${esc(Profile.s.name)}">
      <label class="muted" for="un">Юзернейм</label><div class="row"><span style="font:800 18px var(--head)">@</span><input class="field" id="un" maxlength="20" value="${esc(Profile.s.user)}"></div>
      <div class="muted" id="unErr">Латиниця, цифри й _, від 3 символів</div><button class="btn dark" id="sv">Зберегти</button>`, (m, close) => {
      $("#sv", m).addEventListener("click", () => {
        const n = $("#nm", m).value.trim(), u = $("#un", m).value.trim().toLowerCase();
        if (!n) return; if (!/^[a-z0-9_]{3,20}$/.test(u)) { $("#unErr", m).style.color = "#B0322A"; return; }
        Profile.s.name = n; Profile.s.user = u; Profile.save(); close(); render.account($("#view")); toast("Збережено");
      });
    });
  }
  function topupModal() {
    let pick = 1;
    modal("Поповнити картку", `<div class="packs">${PACKS.map((p, i) => `<button class="pack ${i === pick ? "on" : ""}" data-p="${i}"><b>${p[0]}</b><span class="muted">${p[1]}</span><div style="font:800 15px var(--head);margin-top:6px">${p[2]}</div></button>`).join("")}</div>
      <button class="btn dark" disabled>${icon("card")}Оплатити</button><div class="muted">Оплата ще не підключена. Це макет: справжні платежі з'являться після окремого рішення.</div>`, (m) => {
      $$("[data-p]", m).forEach((b) => b.addEventListener("click", () => { pick = +b.dataset.p; $$("[data-p]", m).forEach((x) => x.classList.toggle("on", x === b)); }));
    });
  }
  function earnModal() {
    const paint = (m) => {
      $("#earnL", m).innerHTML = EARN.map(([k, t, sub, amt, daily]) => { const key = daily ? k + "-" + today() : k; const d = !!Wallet.s.done[key]; return `<div class="li" style="background:${d ? "var(--mint)" : "var(--soft)"}"><div class="grow"><b>${t}</b><span class="muted">${sub}</span></div><button class="btn sm ${d ? "" : "y"}" data-k="${k}" ${d ? "disabled" : ""}>${d ? "Готово" : "+" + amt}</button></div>`; }).join("");
      $$("[data-k]", m).forEach((b) => b.addEventListener("click", () => { const e = EARN.find((x) => x[0] === b.dataset.k); const key = e[4] ? e[0] + "-" + today() : e[0]; if (Wallet.s.done[key]) return; Wallet.s.done[key] = true; Wallet.add(e[3], e[1]); toast("+" + e[3] + " токенів"); paint(m); refresh(); }));
    };
    modal("Заробити токени", `<div class="list" id="earnL"></div><div class="muted">Демо: бали нараховуються одразу. Ліміт ~100 на день з'явиться разом зі справжнім акаунтом.</div>`, (m) => paint(m));
  }
  function planModal(id) {
    const p = PLANS.find((x) => x.id === id) || PLANS[1];
    if (id === "free") { Wallet.s.plan = "free"; Wallet.save(); refresh(); toast("Тариф Free"); return; }
    modal("Скайнет " + p.name, `<div class="plan hot" style="transform:none;background:${p.bg}"><div class="price">${p.price} <small>${p.per}</small></div><ul>${p.feats.map((f) => `<li>${icon("check")}<span>${esc(f)}</span></li>`).join("")}</ul></div>
      <button class="btn dark" disabled>${icon("card")}Оплатити ${p.price}</button>
      <button class="btn y" id="trial">${icon("star")}Спробувати 7 днів (демо)</button>
      <div class="muted">Оплата ще не підключена. «Спробувати» лише вмикає вигляд ${p.name} у цьому вікні.</div>`, (m, close) => {
      $("#trial", m).addEventListener("click", () => { Wallet.s.plan = id; if (!Wallet.s.done["trial-" + id]) { Wallet.s.done["trial-" + id] = true; Wallet.add(id === "ultra" ? 1000 : 500, "Пробний " + p.name); } Wallet.save(); close(); refresh(); toast(p.name + " увімкнено (демо)"); });
    });
  }
  function refresh() { if (Neo.page === "account") render.account($("#view")); Neo.paintTop(); }

  Neo.Account = { miniChart, usage };
})();
