/* Скайнет · необруталізм: Маркетплейс за токени, переказ між картками з журналом, промокоди і Skynet Defense.
   УВАГА: це локальна симуляція. Справжні перекази, промокоди й підтвердження входу потребують сервера Skynet.
   Токени ніде не купуються за гроші: оплата не підключена. */
(() => {
  "use strict";
  const { $, $$, esc, fmt, icon, LS, Wallet, Profile, toast, modal, drag, render, go } = Neo;
  const DAY = 864e5;

  /* ---------- номер картки ---------- */
  function cardNumber() {
    if (!Wallet.s.card) { let n = "48"; for (let i = 0; i < 14; i++) n += Math.floor(Math.random() * 10); Wallet.s.card = n; Wallet.save(); }
    return Wallet.s.card;
  }
  const fmtCard = (n) => String(n).replace(/(\d{4})(?=\d)/g, "$1 ");
  const maskCard = (n) => "•••• " + String(n).slice(-4);
  if (Wallet.s && Wallet.s.proUntil && Date.now() > Wallet.s.proUntil) { Wallet.s.plan = "free"; delete Wallet.s.proUntil; Wallet.save(); }

  /* ---------- журнал переказів і підозрілі ---------- */
  const Ledger = {
    list: LS.get("ledger", []),
    save() { this.list = this.list.slice(0, 100); LS.set("ledger", this.list); },
    /* правила, за якими сервер підсвічуватиме підозріле; тут вони вже працюють на місці */
    check(card, amt, balance) {
      const why = [];
      const day = this.list.filter((t) => Date.now() - t.at < DAY && t.kind === "out");
      if (amt >= 100 && amt >= balance * 0.5) why.push("більше половини балансу");
      if (day.length >= 4) why.push("багато переказів за добу");
      if (day.filter((t) => t.card === card).length >= 2) why.push("той самий отримувач знову");
      if (!this.list.some((t) => t.card === card) && amt >= 300) why.push("великий переказ новому отримувачу");
      return why;
    },
    add(t) { this.list.unshift({ id: "t" + Date.now().toString(36), at: Date.now(), ...t }); this.save(); },
  };

  function transfer() {
    const mine = cardNumber();
    modal("Переказ токенів", `<div class="muted">Твоя картка: <b>${fmtCard(mine)}</b></div>
      <label class="muted" for="xc">Номер картки отримувача</label><input class="field" id="xc" inputmode="numeric" autocomplete="off" placeholder="0000 0000 0000 0000" maxlength="19">
      <label class="muted" for="xa">Скільки токенів (є ${fmt(Wallet.balance)})</label><input class="field" id="xa" type="number" min="1" inputmode="numeric" placeholder="50">
      <div class="note-demo">${icon("shield")}<span>Демо: переказ списується тут, але до людини не дійде, поки не буде сервера. Усі перекази потрапляють у журнал, а підозрілі підсвічуються.</span></div>
      <div class="row" style="gap:8px"><button class="btn dark grow" id="xgo">${icon("send")}Надіслати</button><button class="btn" id="xlog">${icon("clock")}Журнал</button></div>`, (m, close) => {
      const c = $("#xc", m); c.addEventListener("input", () => { c.value = fmtCard(c.value.replace(/\D/g, "").slice(0, 16)); });
      $("#xlog", m).addEventListener("click", () => { close(); journal(); });
      $("#xgo", m).addEventListener("click", () => {
        const card = c.value.replace(/\D/g, ""), amt = Math.floor(+$("#xa", m).value);
        if (card.length !== 16) return toast("Номер картки має 16 цифр");
        if (card === mine) return toast("Це твоя власна картка");
        if (!(amt >= 1)) return toast("Вкажи кількість токенів");
        if (amt > Wallet.balance) return toast("Не вистачає токенів");
        const why = Ledger.check(card, amt, Wallet.balance);
        const send = () => { Wallet.spend(amt, "Переказ на " + maskCard(card)); Ledger.add({ kind: "out", card, amt, why }); close(); toast(why.length ? "Надіслано. Переказ позначено як підозрілий" : "Надіслано " + fmt(amt) + " ток."); if (Neo.page === "account") render.account($("#view")); };
        if (why.length) { $("#xgo", m).textContent = "Усе одно надіслати"; if ($("#xgo", m).dataset.arm) return send(); $("#xgo", m).dataset.arm = "1"; toast("Підозріло: " + why[0] + ". Натисни ще раз, щоб надіслати"); return; }
        send();
      });
    });
  }
  function journal() {
    const sus = Ledger.list.filter((t) => t.why && t.why.length).length;
    modal("Журнал переказів", `<div class="row" style="gap:8px;flex-wrap:wrap"><span class="badge" style="background:var(--soft)">Усього: ${Ledger.list.length}</span><span class="badge" style="background:${sus ? "var(--peach)" : "var(--mint)"}">Підозрілих: ${sus}</span></div>
      <div class="list">${Ledger.list.length ? Ledger.list.slice(0, 30).map((t) => `<div class="li" style="background:${t.why && t.why.length ? "var(--peach)" : "var(--paper)"}"><span class="grow" style="min-width:0"><b>${t.kind === "out" ? "На " : "Від "}${maskCard(t.card)}</b><span class="muted" style="display:block">${new Date(t.at).toLocaleString("uk-UA", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}${t.why && t.why.length ? " · ⚠ " + esc(t.why.join(", ")) : ""}</span></span><b>${t.kind === "out" ? "−" : "+"}${fmt(t.amt)}</b></div>`).join("") : `<div class="empty">Переказів ще не було.</div>`}</div>
      <div class="muted">Коли з'явиться сервер, цей самий журнал бачитиме адміністратор і зможе анулювати акаунт за шахрайство.</div>`);
  }

  /* ---------- промокоди (демо-набір) ---------- */
  const CODES = {
    SKYNET7: { label: "Pro на 7 днів", apply: () => { Wallet.s.plan = "pro"; Wallet.s.proUntil = Date.now() + 7 * DAY; Wallet.save(); } },
    START50: { label: "+50 токенів", apply: () => Wallet.add(50, "Промокод START50") },
    FRIEND: { label: "+100 токенів", apply: () => Wallet.add(100, "Промокод FRIEND") },
  };
  function promo() {
    modal("Промокод", `<label class="muted" for="pc">Введи код</label><input class="field" id="pc" autocomplete="off" autocapitalize="characters" placeholder="SKYNET7">
      <button class="btn dark" id="pgo">${icon("gift")}Застосувати</button>
      <div class="note-demo">${icon("shield")}<span>Демо-коди: SKYNET7 (тиждень Pro), START50, FRIEND. Кожен діє один раз. Справжні коди перевірятиме сервер.</span></div>`, (m, close) => {
      const go2 = () => {
        const code = $("#pc", m).value.trim().toUpperCase(), c = CODES[code];
        if (!c) return toast("Такого коду немає");
        if (Wallet.s.done["promo-" + code]) return toast("Цей код уже використано");
        Wallet.s.done["promo-" + code] = true; c.apply(); close(); toast("Готово: " + c.label); if (Neo.page === "account") render.account($("#view"));
      };
      $("#pgo", m).addEventListener("click", go2); $("#pc", m).addEventListener("keydown", (e) => { if (e.key === "Enter") go2(); });
    });
  }

  /* ---------- малюнки ---------- */
  const PET_KINDS = [
    { n: "Котик", c: "#FFD6C2", ear: "tri" }, { n: "Лисичка", c: "#FFB98A", ear: "tri" },
    { n: "Жабка", c: "#C8F0DA", ear: "dot" }, { n: "Дракончик", c: "#D9CCFF", ear: "horn" }, { n: "Пінгвін", c: "#BFE3FF", ear: "dot" },
  ];
  const petSvg = (k, size = 120) => {
    const p = PET_KINDS[k % PET_KINDS.length];
    const ears = p.ear === "tri" ? `<path d="M26 40L30 14L50 32zM94 40L90 14L70 32z" fill="${p.c}" stroke="#16161D" stroke-width="4" stroke-linejoin="round"/>` : p.ear === "horn" ? `<path d="M36 34L30 12L50 28zM84 34L90 12L70 28z" fill="#FFF1A8" stroke="#16161D" stroke-width="4" stroke-linejoin="round"/>` : `<circle cx="36" cy="34" r="12" fill="${p.c}" stroke="#16161D" stroke-width="4"/><circle cx="84" cy="34" r="12" fill="${p.c}" stroke="#16161D" stroke-width="4"/>`;
    return `<svg class="pet-svg" viewBox="0 0 120 120" width="${size}" height="${size}" role="img" aria-label="${p.n}">${ears}<ellipse cx="60" cy="68" rx="40" ry="38" fill="${p.c}" stroke="#16161D" stroke-width="4"/><circle cx="46" cy="64" r="5" fill="#16161D"/><circle cx="74" cy="64" r="5" fill="#16161D"/><path d="M52 80q8 8 16 0" fill="none" stroke="#16161D" stroke-width="4" stroke-linecap="round"/><circle cx="36" cy="76" r="6" fill="#FFC8E1" opacity=".8"/><circle cx="84" cy="76" r="6" fill="#FFC8E1" opacity=".8"/></svg>`;
  };
  const eggSvg = (size = 110, crack = false) => `<svg class="egg-svg" viewBox="0 0 120 140" width="${size}" height="${size * 1.16}" role="img" aria-label="Яйце"><path d="M60 8C92 8 108 56 108 84a48 48 0 0 1-96 0C12 56 28 8 60 8z" fill="#FFF1A8" stroke="#16161D" stroke-width="4"/><circle cx="42" cy="60" r="7" fill="#FFC8E1" stroke="#16161D" stroke-width="3"/><circle cx="78" cy="86" r="9" fill="#BFE3FF" stroke="#16161D" stroke-width="3"/><circle cx="52" cy="104" r="6" fill="#C8F0DA" stroke="#16161D" stroke-width="3"/>${crack ? '<path d="M30 70l14-12 10 14 12-14 14 12" fill="none" stroke="#16161D" stroke-width="4" stroke-linejoin="round"/>' : ""}</svg>`;
  const plantSvg = (stage, size = 110) => {
    const h = [10, 26, 44, 62, 78][Math.min(4, stage)];
    const leaves = stage >= 1 ? `<ellipse cx="42" cy="${100 - h * .6}" rx="14" ry="7" transform="rotate(-25 42 ${100 - h * .6})" fill="#C8F0DA" stroke="#16161D" stroke-width="3.5"/>` : "";
    const leaves2 = stage >= 2 ? `<ellipse cx="78" cy="${100 - h * .8}" rx="14" ry="7" transform="rotate(25 78 ${100 - h * .8})" fill="#C8F0DA" stroke="#16161D" stroke-width="3.5"/>` : "";
    const flower = stage >= 4 ? `<circle cx="60" cy="${100 - h}" r="11" fill="#FFC8E1" stroke="#16161D" stroke-width="3.5"/><circle cx="60" cy="${100 - h}" r="4" fill="#FFF1A8" stroke="#16161D" stroke-width="2.5"/>` : stage >= 3 ? `<ellipse cx="60" cy="${100 - h}" rx="9" ry="12" fill="#C8F0DA" stroke="#16161D" stroke-width="3.5"/>` : "";
    return `<svg class="plant-svg" viewBox="0 0 120 120" width="${size}" height="${size}" role="img" aria-label="Рослина, етап ${stage + 1} з 5"><path d="M60 100V${100 - h}" stroke="#16161D" stroke-width="4.5" stroke-linecap="round" fill="none"/>${leaves}${leaves2}${flower}<path d="M34 100h52l-6 18H40z" fill="#FFD6C2" stroke="#16161D" stroke-width="4" stroke-linejoin="round"/></svg>`;
  };

  /* ---------- інвентар ---------- */
  const Inv = {
    s: LS.get("inv", { music: [], pets: [], plants: [] }),
    save() { LS.set("inv", this.s); },
  };
  const TRACKS = [
    { id: "rain", name: "Lofi: дощ за вікном", price: 40, bg: "var(--sky)", notes: [0, 3, 7, 10, 7, 3] },
    { id: "synth", name: "Synthwave вночі", price: 60, bg: "var(--lilac)", notes: [0, 7, 12, 7, 5, 7, 3, 7] },
    { id: "piano", name: "Піаніно ввечері", price: 50, bg: "var(--butter)", notes: [0, 4, 7, 12, 7, 4] },
  ];
  const EGG_MIN = 45, PLANT_MIN = 15;
  let actx = null, previewT = 0;
  function preview(t) {
    try {
      actx = actx || new (window.AudioContext || window.webkitAudioContext)();
      if (actx.state === "suspended") actx.resume();
      clearTimeout(previewT);
      const base = 220; let i = 0, at = actx.currentTime + .05;
      for (let r = 0; r < 2; r++) t.notes.forEach((n) => { const o = actx.createOscillator(), g = actx.createGain(); o.type = t.id === "synth" ? "sawtooth" : "sine"; o.frequency.value = base * Math.pow(2, n / 12); g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(.12, at + .03); g.gain.exponentialRampToValueAtTime(.001, at + .5); o.connect(g); g.connect(actx.destination); o.start(at); o.stop(at + .55); at += .32; i++; });
    } catch (_) { toast("Звук недоступний"); }
  }

  let mtab = LS.get("marketTab", "music");
  render.market = (view) => {
    const tabs = [["music", "Музика"], ["pets", "Улюбленці"], ["plants", "Рослини"], ["mine", "Мої речі"]];
    view.innerHTML = `<div class="row" style="margin-bottom:14px;gap:10px;flex-wrap:wrap"><div class="opts">${tabs.map(([id, n]) => `<button class="opt" data-t="${id}" aria-pressed="${mtab === id}">${n}</button>`).join("")}</div><span class="grow"></span><a class="btn sm" href="#account">${icon("card")}Картка: <b>${fmt(Wallet.balance)}</b></a></div><div id="mk"></div>`;
    $$("[data-t]", view).forEach((b) => b.addEventListener("click", () => { mtab = b.dataset.t; LS.set("marketTab", mtab); render.market(view); }));
    const box = $("#mk", view);
    const buy = (price, label, fn) => { if (Wallet.balance < price) return toast("Не вистачає токенів: треба " + price); Wallet.spend(price, label); fn(); Inv.save(); toast("Куплено: " + label.replace(/^Маркет: /, "")); render.market(view); };
    if (mtab === "music") {
      box.innerHTML = `<div class="grid g3">${TRACKS.map((t) => { const own = Inv.s.music.includes(t.id); return `<article class="card item"><div class="art" style="background:${t.bg}">${icon("music", "i big")}</div><h3>${esc(t.name)}</h3><div class="row" style="gap:8px"><button class="btn sm" data-pv="${t.id}">${icon("play")}Слухати</button>${own ? `<span class="badge" style="background:var(--mint)">є в тебе</span>` : `<button class="btn sm y" data-buy="${t.id}">${icon("coin")}${t.price}</button>`}</div></article>`; }).join("")}</div>`;
      $$("[data-pv]", box).forEach((b) => b.addEventListener("click", () => preview(TRACKS.find((x) => x.id === b.dataset.pv))));
      $$("[data-buy]", box).forEach((b) => b.addEventListener("click", () => { const t = TRACKS.find((x) => x.id === b.dataset.buy); buy(t.price, "Маркет: " + t.name, () => Inv.s.music.push(t.id)); }));
    } else if (mtab === "pets") {
      box.innerHTML = `<div class="grid g3"><article class="card item"><div class="art" style="background:var(--butter)">${eggSvg(84)}</div><h3>Яйце-сюрприз</h3><div class="muted">Вилуплюється за ${EGG_MIN} хв. Хто там буде, невідомо: котик, лисичка, жабка, дракончик чи пінгвін.</div><button class="btn sm y" data-egg>${icon("coin")}120</button></article></div>`;
      $("[data-egg]", box).addEventListener("click", () => buy(120, "Маркет: Яйце-сюрприз", () => Inv.s.pets.push({ id: "p" + Date.now().toString(36), at: Date.now(), hatchAt: Date.now() + EGG_MIN * 60000, kind: Math.floor(Math.random() * PET_KINDS.length), name: "" })));
    } else if (mtab === "plants") {
      box.innerHTML = `<div class="grid g3"><article class="card item"><div class="art" style="background:var(--mint)">${plantSvg(2, 92)}</div><h3>Насіння квітки</h3><div class="muted">Росте само: 5 етапів по ${PLANT_MIN} хв. Наприкінці розквітає.</div><button class="btn sm y" data-seed>${icon("coin")}60</button></article></div>`;
      $("[data-seed]", box).addEventListener("click", () => buy(60, "Маркет: Насіння квітки", () => Inv.s.plants.push({ id: "g" + Date.now().toString(36), at: Date.now() })));
    } else {
      const now = Date.now();
      const pets = Inv.s.pets.map((p) => { const ready = now >= p.hatchAt; const left = Math.max(0, Math.ceil((p.hatchAt - now) / 60000));
        return `<article class="card item" data-pet="${p.id}"><div class="art" style="background:var(--lilac)">${ready ? petSvg(p.kind, 96) : eggSvg(78)}</div><h3>${ready ? esc(p.name || PET_KINDS[p.kind % PET_KINDS.length].n) : "Яйце"}</h3>${ready ? `<div class="row" style="gap:8px"><button class="btn sm m" data-pat>${icon("star")}Погладити</button><button class="btn sm" data-nm>${icon("edit")}Ім'я</button></div>` : `<div class="muted">Вилупиться за ${left} хв</div>`}</article>`; }).join("");
      const plants = Inv.s.plants.map((g) => { const st = Math.min(4, Math.floor((now - g.at) / (PLANT_MIN * 60000))); return `<article class="card item"><div class="art" style="background:var(--mint)">${plantSvg(st, 96)}</div><h3>Квітка</h3><div class="muted">${st >= 4 ? "Розквітла!" : "Етап " + (st + 1) + " з 5"}</div></article>`; }).join("");
      const music = TRACKS.filter((t) => Inv.s.music.includes(t.id)).map((t) => `<article class="card item"><div class="art" style="background:${t.bg}">${icon("music", "i big")}</div><h3>${esc(t.name)}</h3><button class="btn sm" data-pv="${t.id}">${icon("play")}Слухати</button></article>`).join("");
      box.innerHTML = (pets + plants + music) ? `<div class="grid g3">${pets}${plants}${music}</div>` : `<div class="empty">Тут будуть твої покупки. Загляни в «Музика», «Улюбленці» чи «Рослини».</div>`;
      $$("[data-pv]", box).forEach((b) => b.addEventListener("click", () => preview(TRACKS.find((x) => x.id === b.dataset.pv))));
      $$("[data-pet]", box).forEach((card) => {
        const p = Inv.s.pets.find((x) => x.id === card.dataset.pet);
        const pat = $("[data-pat]", card); if (pat) pat.addEventListener("click", () => { const s = $(".pet-svg", card); s.classList.remove("bounce"); void s.getBoundingClientRect(); s.classList.add("bounce"); toast("Мур-мур! " + (p.name || PET_KINDS[p.kind % PET_KINDS.length].n) + " радий"); });
        const nm = $("[data-nm]", card); if (nm) nm.addEventListener("click", () => modal("Ім'я улюбленця", `<input class="field" id="pn" maxlength="16" value="${esc(p.name)}" placeholder="Як його звати?"><button class="btn dark" id="pok">${icon("check")}Зберегти</button>`, (m, close) => { $("#pok", m).addEventListener("click", () => { p.name = $("#pn", m).value.trim(); Inv.save(); close(); render.market(view); }); $("#pn", m).focus(); }));
      });
    }
  };

  /* ---------- Skynet Defense: QR-вхід з підтвердженням на телефоні (демо на одному пристрої) ---------- */
  function qrSvg(seed) {
    let h = 2166136261; for (const ch of seed) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); }
    const rnd = () => { h ^= h << 13; h ^= h >>> 17; h ^= h << 5; return (h >>> 0) / 4294967296; };
    const N = 25, cells = [];
    const finder = (x, y) => x < 8 && y < 8 || x > N - 9 && y < 8 || x < 8 && y > N - 9;
    const fshape = (x, y) => { const f = (a, b) => { const dx = Math.min(a, 6 - a), dy = Math.min(b, 6 - b); const d = Math.min(dx, dy); return d === 0 || d >= 2; }; const ox = x > N - 9 ? N - 7 : 0, oy = y > N - 9 ? N - 7 : 0; const a = x - ox, b = y - oy; return a >= 0 && a < 7 && b >= 0 && b < 7 && f(a, b); };
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const on = finder(x, y) ? fshape(x, y) : rnd() > .52; if (on) cells.push(`<rect x="${x}" y="${y}" width="1.02" height="1.02"/>`); }
    return `<svg viewBox="-1 -1 ${N + 2} ${N + 2}" class="qr" role="img" aria-label="Демо-QR"><rect x="-1" y="-1" width="${N + 2}" height="${N + 2}" fill="#fff"/><g fill="#16161D">${cells.join("")}</g></svg>`;
  }
  function slider(host, label, onDone) {
    host.innerHTML = `<div class="slide ok"><div class="slide-fill"></div><div class="slide-txt">${esc(label)}</div><button class="slide-knob" data-drag aria-label="${esc(label)}">${icon("check")}</button></div>`;
    const slide = $(".slide", host), knob = $(".slide-knob", host), fill = $(".slide-fill", host), txt = $(".slide-txt", host); let max = 0;
    drag(knob, {
      onStart() { max = slide.clientWidth - knob.offsetWidth - 10; knob.style.transition = fill.style.transition = "none"; },
      onMove(e, s) { const x = Math.max(0, Math.min(max, s.dx)); knob.style.transform = `translateX(${x}px)`; fill.style.width = 66 + x + "px"; },
      onEnd(e, s) { knob.style.transition = fill.style.transition = "transform .25s, width .25s"; if (s.dx >= max * .85) { knob.style.transform = `translateX(${max}px)`; fill.style.width = "100%"; txt.textContent = "Підтверджено"; setTimeout(onDone, 350); } else { knob.style.transform = ""; fill.style.width = ""; } },
    });
  }
  const Defense = { log: LS.get("defLog", []) };
  render.defense = (el) => {
    let code = "", exp = 0, step = "idle", tick = 0;
    el.innerHTML = `<div class="grid g2" style="align-items:start">
      <section class="card"><h2>${icon("lock")}ПК: вхід в акаунт</h2><div id="pcSide"></div></section>
      <section class="card"><h2>${icon("phone")}Телефон: Skynet Defense</h2><div id="phSide"></div></section>
      <section class="card" style="grid-column:1/-1"><h2>${icon("clock")}Журнал входів</h2><div class="list" id="dlog"></div>
        <div class="note-demo">${icon("shield")}<span>Це наочне демо на одному пристрої. Справжній QR, одноразовий код і підтвердження з телефона працюватимуть, коли буде сервер Skynet: тоді вхід на ПК відкриється автоматично, як у Steam Guard.</span></div></section></div>`;
    const logP = () => { const d = $("#dlog", el); if (!d) return; d.innerHTML = Defense.log.length ? Defense.log.slice(0, 6).map((l) => `<div class="li" style="background:${l.ok ? "var(--mint)" : "var(--peach)"}"><span class="ic-box" style="background:#fff">${icon(l.ok ? "check" : "x")}</span><span class="grow"><b>${l.ok ? "Вхід підтверджено" : "Вхід відхилено"}</b><span class="muted" style="display:block">${new Date(l.at).toLocaleString("uk-UA", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })} · це ПК</span></span></div>`).join("") : `<div class="empty">Входів ще не було.</div>`; };
    const addLog = (ok) => { Defense.log.unshift({ at: Date.now(), ok }); Defense.log = Defense.log.slice(0, 20); LS.set("defLog", Defense.log); logP(); };
    const paint = () => {
      const pc = $("#pcSide", el), ph = $("#phSide", el); if (!pc) return;
      if (step === "idle") { pc.innerHTML = `<div class="muted" style="margin-bottom:12px">Вхід у Skynet на цьому ПК потребує підтвердження з твого телефона.</div><button class="btn dark" id="gen">${icon("qr")}Увійти в акаунт</button>`; ph.innerHTML = `<div class="phone-mock"><div class="muted" style="text-align:center">Чекаю на вхід…</div></div>`; $("#gen", el).addEventListener("click", () => { code = String(Math.floor(100000 + Math.random() * 900000)); exp = Date.now() + 60000; step = "qr"; paint(); }); }
      else if (step === "qr") {
        pc.innerHTML = `<div class="qrbox">${qrSvg(code)}</div><div class="row" style="justify-content:space-between;margin-top:10px"><b style="font:800 20px var(--head);letter-spacing:.12em">${code.slice(0, 3)} ${code.slice(3)}</b><span class="muted" id="cd"></span></div><div class="muted">Одноразовий код. Скануй його телефоном.</div>`;
        ph.innerHTML = `<div class="phone-mock"><div class="muted" style="text-align:center">Наведи камеру на QR на екрані ПК</div><button class="btn m" id="scan">${icon("qr")}Сканувати</button></div>`;
        $("#scan", el).addEventListener("click", () => { step = "confirm"; paint(); });
      } else if (step === "confirm") {
        pc.innerHTML = `<div class="qrbox" style="opacity:.35">${qrSvg(code)}</div><div class="muted" style="margin-top:10px">Чекаю підтвердження на телефоні…</div>`;
        ph.innerHTML = `<div class="phone-mock"><b style="font:800 17px var(--head)">Це ти входиш?</b><div class="muted">ПК · Windows · зараз<br>Код ${code.slice(0, 3)} ${code.slice(3)}</div><div id="sl"></div><button class="btn sm p" id="deny">${icon("x")}Це не я</button></div>`;
        slider($("#sl", el), "Потягни, щоб підтвердити", () => { addLog(true); step = "ok"; paint(); setTimeout(() => { if ($("#pcSide", el)) { step = "idle"; paint(); } }, 2800); });
        $("#deny", el).addEventListener("click", () => { addLog(false); step = "idle"; paint(); toast("Вхід відхилено"); });
      } else if (step === "ok") {
        pc.innerHTML = `<div class="okbox">${icon("check", "i big")}<b style="font:800 20px var(--head)">Вхід підтверджено</b><span class="muted">ПК відкрився автоматично</span></div>`;
        ph.innerHTML = `<div class="phone-mock"><div class="okbox">${icon("shield", "i big")}<b>Готово</b></div></div>`;
      } else if (step === "expired") {
        pc.innerHTML = `<div class="muted" style="margin-bottom:12px">Код застарів. Створи новий.</div><button class="btn dark" id="gen">${icon("qr")}Новий код</button>`; ph.innerHTML = `<div class="phone-mock"><div class="muted" style="text-align:center">Код більше не діє</div></div>`;
        $("#gen", el).addEventListener("click", () => { code = String(Math.floor(100000 + Math.random() * 900000)); exp = Date.now() + 60000; step = "qr"; paint(); });
      }
    };
    tick = setInterval(() => {
      if (!$("#pcSide", el) || !el.isConnected) return clearInterval(tick);
      if (step === "qr" || step === "confirm") { const s = Math.ceil((exp - Date.now()) / 1000); const cd = $("#cd", el); if (cd) cd.textContent = Math.max(0, s) + " с"; if (s <= 0) { step = "expired"; paint(); } }
    }, 500);
    paint(); logP();
    return () => clearInterval(tick);
  };

  Neo.Market = { transfer, promo, journal, cardNumber, fmtCard };
})();
