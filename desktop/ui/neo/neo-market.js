/* Скайнет · необруталізм: Маркетплейс, переказ між картками, промокоди, Skynet Defense.
   Усе працює через ядро (/wallet, /market, /inventory, /promo, /defense): ядро веде журнал і ключі.
   Оплата грошима не підключена: токени приходять із заробітку, промокодів і переказів. */
(() => {
  "use strict";
  const { $, $$, esc, fmt, icon, LS, api, post, Wallet, toast, modal, drag, render } = Neo;

  const fmtCard = (n) => String(n || "").replace(/(\d{4})(?=\d)/g, "$1 ");
  const cardNumber = () => (Wallet.s ? Wallet.s.card : "");
  const FLAG = { half_balance: "більше половини балансу", many_24h: "багато переказів за добу", repeat_recipient: "той самий отримувач знову", new_recipient_big: "великий переказ новому отримувачу", new_account: "отримувач зовсім новий" };
  const flagText = (f) => String(f || "").split(",").filter(Boolean).map((x) => FLAG[x] || x).join("; ");
  const offline = (view) => { view.innerHTML = `<div class="card"><div class="empty">Це працює через ядро Скайнета. Запусти Скайнет на ПК, і картка, маркет та Defense оживуть.</div></div>`; };

  /* ---------- переказ ---------- */
  async function transfer() {
    if (!Wallet.s) await Wallet.refresh();
    if (!Wallet.s) return toast("Немає зв'язку з ядром");
    modal("Переказ токенів", `<div class="muted">Твоя картка: <b>${fmtCard(cardNumber())}</b></div>
      <label class="muted" for="xc">Номер картки отримувача</label><input class="field" id="xc" inputmode="numeric" autocomplete="off" placeholder="0000 0000 0000 0000" maxlength="19">
      <label class="muted" for="xa">Скільки токенів (є ${fmt(Wallet.balance)})</label><input class="field" id="xa" type="number" min="1" inputmode="numeric" placeholder="50">
      <div class="note-demo">${icon("shield")}<span>Кожен переказ потрапляє в журнал ядра. Підозрілі (великі, часті, новому отримувачу) підсвічуються, і оператор може анулювати акаунт за шахрайство.</span></div>
      <div class="row" style="gap:8px"><button class="btn dark grow" id="xgo">${icon("send")}Надіслати</button><button class="btn" id="xlog">${icon("clock")}Журнал</button></div>`, (m, close) => {
      const c = $("#xc", m); c.addEventListener("input", () => { c.value = fmtCard(c.value.replace(/\D/g, "").slice(0, 16)); });
      $("#xlog", m).addEventListener("click", () => { close(); journal(); });
      $("#xgo", m).addEventListener("click", async () => {
        const card = c.value.replace(/\D/g, ""), amt = Math.floor(+$("#xa", m).value);
        if (card.length !== 16) return toast("Номер картки має 16 цифр");
        if (!(amt >= 1)) return toast("Вкажи кількість токенів");
        try { const r = await post("/wallet/transfer", { card, amount: amt }); close(); await Wallet.refresh(); toast(r.flags && r.flags.length ? "Надіслано. Переказ позначено як підозрілий" : "Надіслано"); if (Neo.page === "account") render.account($("#view")); }
        catch (e) { toast(e.message); }
      });
    });
  }
  async function journal() {
    await Wallet.refresh();
    const list = Wallet.tx.filter((t) => t.kind === "transfer"), sus = list.filter((t) => t.flags).length;
    modal("Журнал переказів", `<div class="row" style="gap:8px;flex-wrap:wrap"><span class="badge" style="background:var(--soft)">Усього: ${list.length}</span><span class="badge" style="background:${sus ? "var(--peach)" : "var(--mint)"}">Підозрілих: ${sus}</span></div>
      <div class="list">${list.length ? list.slice(0, 40).map((t) => `<div class="li" style="background:${t.flags ? "var(--peach)" : "var(--paper)"}"><span class="grow" style="min-width:0"><b>${esc(t.label)}</b><span class="muted" style="display:block">${new Date(t.at).toLocaleString("uk-UA", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}${t.flags ? " · " + esc(flagText(t.flags)) : ""}</span></span><b>${t.amt > 0 ? "+" : "−"}${fmt(Math.abs(t.amt))}</b></div>`).join("") : `<div class="empty">Переказів ще не було</div>`}</div>`);
  }

  /* ---------- промокод ---------- */
  function promo() {
    modal("Промокод", `<label class="muted" for="pc">Введи код</label><input class="field" id="pc" autocomplete="off" autocapitalize="characters" placeholder="КОД">
      <button class="btn dark" id="pgo">${icon("gift")}Застосувати</button>
      <div class="muted">Коди (токени або демо Pro на тиждень) створює оператор у ядрі. Кожен код діє один раз на акаунт.</div>`, (m, close) => {
      const go2 = async () => {
        const code = $("#pc", m).value.trim(); if (!code) return;
        try { const r = await post("/promo/redeem", { code }); close(); await Wallet.refresh(); toast("Готово: " + r.message); if (Neo.page === "account") render.account($("#view")); }
        catch (e) { toast(e.message); }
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


  /* ---------- маркет: музика зі Spotify, улюбленці, рослини ---------- */
  const spEmbed = (id) => `<iframe class="sp" src="https://open.spotify.com/embed/track/${esc(id)}" height="152" allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture" loading="lazy" title="Spotify"></iframe>`;
  const KIND = { cat: 0, fox: 1, frog: 2, dragon: 3, penguin: 4 };
  let mtab = LS.get("marketTab", "music");

  render.market = async (view) => {
    if (!(await Neo.ready)) return offline(view);
    if (!Wallet.s) await Wallet.refresh();
    let mk, inv;
    try { [mk, inv] = await Promise.all([api("/market"), api("/inventory")]); } catch (e) { return offline(view); }
    const tabs = [["music", "Музика"], ["pets", "Улюбленці"], ["plants", "Рослини"], ["mine", "Мої речі"]];
    view.innerHTML = `<div class="row" style="margin-bottom:14px;gap:10px;flex-wrap:wrap"><div class="opts">${tabs.map(([id, n]) => `<button class="opt" data-t="${id}" aria-pressed="${mtab === id}">${n}</button>`).join("")}</div><span class="grow"></span><a class="btn sm" href="#account">${icon("card")}<b id="mkBal">${fmt(Wallet.balance)}</b></a></div><div id="mk"></div>`;
    $$("[data-t]", view).forEach((b) => b.addEventListener("click", () => { mtab = b.dataset.t; LS.set("marketTab", mtab); render.market(view); }));
    const box = $("#mk", view);
    const again = () => render.market(view);
    const buy = async (kind, item, name) => {
      try { await post("/market/buy", { kind, item }); toast("Куплено: " + name); await Wallet.refresh(); again(); } catch (e) { toast(e.message); }
    };
    if (mtab === "music") {
      const add = mk.owner ? `<section class="card" style="margin-bottom:14px"><h2>${icon("plus")}Додати трек зі Spotify</h2><div class="row" style="gap:8px;flex-wrap:wrap"><input class="field grow" id="spUrl" placeholder="https://open.spotify.com/track/…" style="min-width:220px"><input class="field" id="spPr" type="number" min="0" value="20" style="width:90px" aria-label="Ціна"><button class="btn dark" id="spAdd">Додати</button></div><div class="muted">Каталог веде власник Скайнета: встав посилання на трек. Грає офіційний програвач Spotify, без завантаження файлів.</div></section>` : "";
      box.innerHTML = add + (mk.tracks.length ? `<div class="grid g3">${mk.tracks.map((t) => `<article class="card item"><div class="art" style="background:var(--sky)">${t.thumb ? `<img src="${esc(t.thumb)}" alt="" style="width:100%;height:100%;object-fit:cover">` : icon("music", "i big")}</div><h3>${esc(t.title)}</h3><div class="row" style="gap:8px;flex-wrap:wrap"><button class="btn sm" data-pv="${esc(t.spotify_id)}">${icon("play")}Послухати</button>${t.owned ? `<span class="badge" style="background:var(--mint)">Твій</span>` : `<button class="btn sm y" data-buy="${t.id}" data-n="${esc(t.title)}">${icon("coin")}${t.price}</button>`}${mk.owner ? `<button class="btn sm" data-del="${t.id}" aria-label="Прибрати з каталогу">${icon("trash")}</button>` : ""}</div><div data-sp="${esc(t.spotify_id)}"></div></article>`).join("")}</div>` : `<div class="empty">У каталозі ще немає треків.${mk.owner ? " Додай перший посиланням зі Spotify вище." : " Власник скоро додасть."}</div>`);
      $$("[data-pv]", box).forEach((b) => b.addEventListener("click", () => { const h = $(`[data-sp="${b.dataset.pv}"]`, box); h.innerHTML = h.innerHTML ? "" : spEmbed(b.dataset.pv); }));
      $$("[data-buy]", box).forEach((b) => b.addEventListener("click", () => buy("track", b.dataset.buy, b.dataset.n)));
      $$("[data-del]", box).forEach((b) => b.addEventListener("click", async () => { try { await api("/market/tracks/" + b.dataset.del, { method: "DELETE" }); again(); } catch (e) { toast(e.message); } }));
      const ad = $("#spAdd", box); if (ad) ad.addEventListener("click", async () => { try { await post("/market/tracks", { url: $("#spUrl", box).value.trim(), price: +$("#spPr", box).value || 0 }); toast("Додано"); again(); } catch (e) { toast(e.message); } });
    } else if (mtab === "pets") {
      box.innerHTML = `<div class="grid g3"><article class="card item"><div class="art" style="background:var(--butter)">${eggSvg(84)}</div><h3>Яйце-сюрприз</h3><div class="muted">Вилуплюється за ${Math.round(mk.hatch_s / 60)} хв. Хто там буде, ніхто не знає.</div><button class="btn sm y" data-egg>${icon("coin")}${mk.egg}</button></article></div>`;
      $("[data-egg]", box).addEventListener("click", () => buy("egg", "egg", "Яйце-сюрприз"));
    } else if (mtab === "plants") {
      box.innerHTML = `<div class="grid g3"><article class="card item"><div class="art" style="background:var(--mint)">${plantSvg(2, 92)}</div><h3>Насіння квітки</h3><div class="muted">Росте само: 5 етапів по ${Math.round(mk.hatch_s / 180)} хв.</div><button class="btn sm y" data-seed>${icon("coin")}${mk.seed}</button></article></div>`;
      $("[data-seed]", box).addEventListener("click", () => buy("seed", "seed", "Насіння квітки"));
    } else {
      const cards = inv.map((p) => {
        if (p.kind === "egg") return `<article class="card item" data-pet="${p.id}"><div class="art" style="background:var(--lilac)">${p.ready ? petSvg(KIND[p.species] || 0, 96) : eggSvg(78)}</div><h3>${p.ready ? esc(p.name || PET_KINDS[KIND[p.species] || 0].n) : "Яйце"}</h3>${p.ready ? `<div class="row" style="gap:8px"><button class="btn sm" data-pat>${icon("star")}Погладити</button><button class="btn sm" data-nm>${icon("edit")}Ім'я</button></div>` : `<div class="muted">Вилупиться через ~${Math.ceil(p.left / 60)} хв</div>`}</article>`;
        if (p.kind === "seed") return `<article class="card item"><div class="art" style="background:var(--mint)">${plantSvg(p.stage, 96)}</div><h3>Квітка</h3><div class="muted">${p.stage >= 4 ? "Розквітла!" : "Етап " + (p.stage + 1) + " з 5"}</div></article>`;
        return `<article class="card item"><div class="art" style="background:var(--sky)">${p.thumb ? `<img src="${esc(p.thumb)}" alt="" style="width:100%;height:100%;object-fit:cover">` : icon("music", "i big")}</div><h3>${esc(p.title || "Трек")}</h3><button class="btn sm" data-pv="${esc(p.spotify_id)}">${icon("play")}Грати</button><div data-sp="${esc(p.spotify_id)}"></div></article>`;
      }).join("");
      box.innerHTML = cards ? `<div class="grid g3">${cards}</div>` : `<div class="empty">Тут будуть твої покупки. Загляни в «Музика», «Улюбленці» чи «Рослини».</div>`;
      $$("[data-pv]", box).forEach((b) => b.addEventListener("click", () => { const h = $(`[data-sp="${b.dataset.pv}"]`, box); h.innerHTML = h.innerHTML ? "" : spEmbed(b.dataset.pv); }));
      $$("[data-pet]", box).forEach((card) => {
        const p = inv.find((x) => String(x.id) === card.dataset.pet);
        const pat = $("[data-pat]", card); if (pat) pat.addEventListener("click", () => { const s = $(".pet-svg", card); s.classList.remove("bounce"); void s.getBoundingClientRect(); s.classList.add("bounce"); toast("Мур-мур!"); });
        const nm = $("[data-nm]", card); if (nm) nm.addEventListener("click", () => modal("Ім'я улюбленця", `<input class="field" id="pn" maxlength="16" value="${esc(p.name)}" placeholder="Як його звати?"><button class="btn dark" id="pok">Зберегти</button>`, (m, close) => { $("#pok", m).addEventListener("click", async () => { try { await post("/inventory/" + p.id, { name: $("#pn", m).value.trim() }, "PATCH"); close(); again(); } catch (e) { toast(e.message); } }); }));
      });
    }
  };

  function slider(host, label, onDone) {
    host.innerHTML = `<div class="slide ok"><div class="slide-fill"></div><div class="slide-txt">${esc(label)}</div><button class="slide-knob" data-drag aria-label="${esc(label)}">${icon("check")}</button></div>`;
    const slide = $(".slide", host), knob = $(".slide-knob", host), fill = $(".slide-fill", host), txt = $(".slide-txt", host); let max = 0;
    drag(knob, {
      onStart() { max = slide.clientWidth - knob.offsetWidth - 10; knob.style.transition = fill.style.transition = "none"; },
      onMove(e, s) { const x = Math.max(0, Math.min(max, s.dx)); knob.style.transform = `translateX(${x}px)`; fill.style.width = 66 + x + "px"; },
      onEnd(e, s) { knob.style.transition = fill.style.transition = "transform .25s, width .25s"; if (s.dx >= max * .85) { knob.style.transform = `translateX(${max}px)`; fill.style.width = "100%"; txt.textContent = "Підтверджено"; setTimeout(onDone, 350); } else { knob.style.transform = ""; fill.style.width = ""; } },
    });
  }
  /* ---------- Skynet Defense: справжній QR, код, підтвердження з телефона ---------- */
  /* камера для сканування: BarcodeDetector, якщо є; інакше вводиш 6 цифр з екрана ПК */
  async function camScan(host, onCode) {
    if (!("BarcodeDetector" in window) || !navigator.mediaDevices) return false;
    let stream;
    try { stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } }); } catch (_) { return false; }
    const v = document.createElement("video"); v.playsInline = true; v.muted = true; v.srcObject = stream; v.className = "scanv"; host.prepend(v); await v.play();
    const det = new BarcodeDetector({ formats: ["qr_code"] }); let on = true;
    const stop = () => { on = false; stream.getTracks().forEach((t) => t.stop()); v.remove(); };
    (async function loop() { while (on && v.isConnected) { try { const r = await det.detect(v); if (r[0]) { stop(); onCode(r[0].rawValue); return; } } catch (_) {} await new Promise((r) => setTimeout(r, 250)); } stop(); })();
    return stop;
  }
  /* бік телефона: ввести/відсканувати → підтвердити слайдером */
  function phoneSide(ph, onLog) {
    ph.innerHTML = `<div class="phone-mock"><div class="muted" style="text-align:center">Скануй QR з екрана ПК або введи 6 цифр</div><div id="cam"></div><input class="field" id="pcode" inputmode="numeric" maxlength="6" placeholder="000000" style="text-align:center;letter-spacing:.2em"><div class="row" style="gap:8px"><button class="btn m grow" id="scan">${icon("qr")}Сканувати</button><button class="btn dark" id="pok">Далі</button></div></div>`;
    const confirm = (r) => {
      ph.innerHTML = `<div class="phone-mock"><b style="font:800 17px var(--head)">Це ти входиш?</b><div class="muted">${esc(r.device)}<br>Діє ще ${r.expires_in} с</div><div id="sl"></div><button class="btn sm p" id="deny">Це не я</button></div>`;
      slider($("#sl", ph), "Потягни, щоб підтвердити", async () => { try { await post("/defense/approve", { id: r.id, approve: true }); ph.innerHTML = `<div class="phone-mock"><div class="okbox">${icon("shield", "i big")}<b>Готово</b></div></div>`; onLog && onLog(); } catch (e) { toast(e.message); phoneSide(ph, onLog); } });
      $("#deny", ph).addEventListener("click", async () => { try { await post("/defense/approve", { id: r.id, approve: false }); } catch (_) {} toast("Вхід відхилено"); phoneSide(ph, onLog); onLog && onLog(); });
    };
    const submit = async (payload) => { try { confirm(await post("/defense/scan", { payload })); } catch (e) { toast(e.message); } };
    $("#pok", ph).addEventListener("click", () => submit($("#pcode", ph).value));
    $("#scan", ph).addEventListener("click", async () => { const ok = await camScan($("#cam", ph), submit); if (!ok) toast("Камеру не відкрито: введи 6 цифр"); });
  }
  /* бік ПК: показує QR і чекає рішення. done(true|false|null) */
  async function pcSide(pc, done) {
    let s; try { s = await post("/defense/start", { device: "Skynet на ПК" }); } catch (e) { pc.innerHTML = `<div class="empty">${esc(e.message)}</div>`; return () => {}; }
    pc.innerHTML = `<div class="qrbox">${s.qr}</div><div class="row" style="justify-content:space-between;margin-top:10px"><b style="font:800 20px var(--head);letter-spacing:.12em">${s.code.slice(0, 3)} ${s.code.slice(3)}</b><span class="muted" id="cd"></span></div><div class="muted" id="dst">Чекаю телефон…</div>`;
    let live = true;
    (async () => {
      while (live && pc.isConnected) {
        await new Promise((r) => setTimeout(r, 1000)); if (!live || !pc.isConnected) return;
        let st; try { st = await api("/defense/status/" + s.id); } catch (_) { continue; }
        const cd = $("#cd", pc); if (cd) cd.textContent = st.expires_in + " с";
        const d = $("#dst", pc); if (d && st.status === "scanned") d.textContent = "Телефон відсканував. Чекаю підтвердження…";
        if (st.status === "approved") { live = false; pc.innerHTML = `<div class="okbox">${icon("check", "i big")}<b style="font:800 20px var(--head)">Вхід підтверджено</b></div>`; return done(true); }
        if (st.status === "denied") { live = false; pc.innerHTML = `<div class="empty">Вхід відхилено на телефоні.</div>`; return done(false); }
        if (st.status === "expired") { live = false; pc.innerHTML = `<div class="empty">Код застарів.</div>`; return done(null); }
      }
    })();
    return () => { live = false; };
  }

  render.defense = async (el) => {
    if (!(await Neo.ready)) return offline(el);
    let cfg = { enabled: false }; try { cfg = await api("/defense/config"); } catch (_) {}
    el.innerHTML = `<div class="grid g2" style="align-items:start">
      <section class="card"><h2>${icon("lock")}Захист входу</h2>
        <label class="li" style="cursor:pointer"><span class="grow"><b>Підтверджувати запуск телефоном</b><span class="muted" style="display:block">Без підтвердження Скайнет на цьому ПК не відкриється</span></span><input type="checkbox" id="defOn" ${cfg.enabled ? "checked" : ""} class="sw-in" aria-label="Вимагати підтвердження телефоном"></label>
        <div id="pcSide" style="margin-top:12px"><button class="btn dark" id="gen">${icon("qr")}Перевірити вхід зараз</button></div></section>
      <section class="card"><h2>${icon("phone")}Телефон: Skynet Defense</h2><div id="phSide"></div>
        <div class="note-demo">${icon("shield")}<span>Телефон має відкрити Skynet за адресою цього ядра зі своїм ключем акаунта. На одному пристрої можна перевірити обидві сторони.</span></div></section>
      <section class="card" style="grid-column:1/-1"><h2>${icon("clock")}Журнал входів</h2><div class="list" id="dlog"></div></section></div>`;
    const logP = async () => {
      const d = $("#dlog", el); if (!d) return; let l = []; try { l = await api("/defense/log"); } catch (_) {}
      const T = { approved: ["Підтверджено", "var(--mint)"], denied: ["Відхилено", "var(--peach)"], expired: ["Застарів", "var(--soft)"], pending: ["Очікує", "var(--soft)"], scanned: ["Відскановано", "var(--butter)"] };
      d.innerHTML = l.length ? l.slice(0, 8).map((x) => { const t = T[x.status] || [x.status, "var(--soft)"]; return `<div class="li" style="background:${t[1]}"><span class="grow"><b>${t[0]}</b><span class="muted" style="display:block">${esc(x.device)} · ${new Date(x.created * 1000).toLocaleString("uk-UA", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}</span></span></div>`; }).join("") : `<div class="empty">Входів ще не було</div>`;
    };
    phoneSide($("#phSide", el), logP); logP();
    $("#defOn", el).addEventListener("change", async (e) => { try { await post("/defense/config", { enabled: e.target.checked }, "PUT"); sessionStorage.setItem("defOk", "1"); toast(e.target.checked ? "Захист увімкнено" : "Захист вимкнено"); } catch (x) { toast(x.message); e.target.checked = !e.target.checked; } });
    let stop = () => {};
    $("#gen", el).addEventListener("click", async () => { stop(); stop = await pcSide($("#pcSide", el), () => logP()); });
    return () => stop();
  };

  /* екран-замок при старті, якщо захист увімкнено і цей запуск ще не підтверджено */
  const Defense = {
    async lock() {
      if (sessionStorage.getItem("defOk")) return;
      let cfg; try { cfg = await api("/defense/config"); } catch (_) { return; }
      if (!cfg.enabled) return;
      const bg = document.createElement("div"); bg.className = "lockscr";
      bg.innerHTML = `<div class="lockbox card"><h2>${icon("lock")}Підтверди вхід на телефоні</h2><div id="lk"></div><div class="muted">Відкрий Skynet Defense на телефоні, скануй QR або введи код.</div><button class="btn sm" id="lkOff">Немає телефона</button></div>`;
      document.body.appendChild(bg);
      const run = async () => { await pcSide($("#lk", bg), (ok) => { if (ok) { sessionStorage.setItem("defOk", "1"); bg.remove(); toast("Вхід підтверджено"); } else setTimeout(run, 1200); }); };
      $("#lkOff", bg).addEventListener("click", () => modal("Вимкнути захист?", `<div class="muted">Напиши ВИМКНУТИ, щоб вимкнути підтвердження телефоном на цьому ядрі.</div><input class="field" id="off" autocomplete="off"><button class="btn dark" id="offGo">Вимкнути</button>`, (m, close) => { $("#offGo", m).addEventListener("click", async () => { if ($("#off", m).value.trim().toUpperCase() !== "ВИМКНУТИ") return; try { await post("/defense/config", { enabled: false }, "PUT"); sessionStorage.setItem("defOk", "1"); close(); bg.remove(); } catch (e) { toast(e.message); } }); }));
      run();
    },
  };

  Neo.Market = { transfer, promo, journal, cardNumber, fmtCard };
  Neo.Defense = Defense;
})();
