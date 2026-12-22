/* Skynet Nova: розділи «Маркет» і «Акаунт», підключення нової чіл-зони. */
(() => {
  "use strict";
  if (typeof bodyFor !== "function" || !window.NvStore || !window.NvArt) return;
  const S = NvStore, A = NvArt, f = S.fmt, q = (s, r = document) => r.querySelector(s), qa = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = (x) => String(x ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const calm = () => { try { return reduce(); } catch (_) { return false; } }, note = (t) => { try { toast(t); } catch (_) {} };
  if (!APPS.some((a) => a.id === "market")) APPS.push({ id: "market", t: "Маркет", w: 900, h: 620 });

  const base = bodyFor, wire = wireBody;
  bodyFor = function (t) {
    if (t && t.app === "chill") return '<iframe src="nova-chill.html" title="Чіл-зона" allow="autoplay" class="nv-chillf"></iframe>';
    if (t && t.app === "market") return '<div class="nv-room nv-mk" data-nvmarket></div>';
    if (t && t.app === "me") return '<div class="nv-room nv-ac" data-nvacc></div>';
    return base.apply(this, arguments);
  };
  wireBody = function (t, b) {
    const m = q("[data-nvmarket]", b), a = q("[data-nvacc]", b);
    if (m) { b.dataset.tid = t.id; market(m); } else if (a) { b.dataset.tid = t.id; account(a); } else if (t && t.app === "chill") b.dataset.tid = t.id; else return wire.apply(this, arguments);
  };
  const live = new Set(); // відкриті сторінки, які треба перемалювати; прибрані з DOM випадають самі
  const watch = (el, fn) => live.add({ el, fn });
  S.on((w) => live.forEach((o) => (o.el.isConnected ? o.fn(w) : live.delete(o))));
  addEventListener("sk-account", () => live.forEach((o) => (o.el.isConnected ? o.fn("account") : live.delete(o))));

  /* ================= Маркет: полиці з речами і подіум ================= */
  let pick = "pl-lavender", trial = 0;
  function market(el) {
    el.innerHTML = `<aside class="mk-pod" aria-live="polite"></aside><div class="mk-sh"><header><h2>Маркет</h2><button class="mk-gift" type="button"></button><b class="mk-bal"></b></header><nav class="mk-nav">${Object.entries(S.KIND).map(([k, n]) => `<button data-k="${k}">${n}</button>`).join("")}</nav>
      ${Object.entries(S.KIND).map(([k, n]) => `<section data-sec="${k}"><h3>${n}</h3><div class="mk-row k-${k}">${S.ITEMS.filter((i) => i.kind === k).sort((a, b) => a.price - b.price).map((i) => `<button class="mk-i" data-it="${i.id}" aria-label="${esc(i.name)}, ${i.price ? i.price + " токенів" : "безкоштовно"}"><span class="mk-art">${A.item(i)}</span><span class="mk-tag"></span></button>`).join("")}</div><i class="mk-plank"></i></section>`).join("")}</div>`;
    const pod = q(".mk-pod", el);
    const tags = () => { const w = S.wallet(); qa(".mk-i", el).forEach((b) => { const i = S.byId(b.dataset.it), own = w.owned.includes(i.id), t = q(".mk-tag", b), s = own ? (S.placed(i.id) ? (i.kind === "screen" ? "на екрані" : "у кімнаті") : "твоє") : f(i.price); if (t.textContent !== s) t.textContent = s; b.classList.toggle("own", own); b.classList.toggle("poor", !own && w.balance < i.price); b.classList.toggle("on", i.id === pick); }); q(".mk-bal", el).textContent = f(w.balance); const g = q(".mk-gift", el); g.hidden = !S.giftReady(); g.innerHTML = '<svg viewBox="0 0 40 40"><path d="M6 17h28v17H6z" fill="var(--acc)"/><path d="M17 17h6v17h-6z" fill="#2b1d12" opacity=".35"/><g class="lid"><path d="M4 11h32v7H4z" fill="var(--acc)"/><path d="M17 11h6v7h-6zM20 11c-9 0-11-8-5-8 3 0 5 4 5 8zm0 0c9 0 11-8 5-8-3 0-5 4-5 8z" fill="#2b1d12" opacity=".45"/></g></svg>Подарунок дня'; };
    function show(anim) {
      const i = S.byId(pick), w = S.wallet(), own = w.owned.includes(i.id), on = S.placed(i.id), lack = i.price - w.balance;
      pod.innerHTML = `<div class="mk-stage k-${i.kind}">${i.kind === "record" ? `<button class="mk-try" data-try aria-label="Послухати">${A.sleeve(i.tone, i.name)}</button>` : A.item(i)}</div><i class="mk-disc"></i><h3>${esc(i.name)}${i.rare ? "<em>рідкісне</em>" : ""}</h3><p>${esc(i.note)}</p>
        ${i.kind === "record" ? '<button class="mk-lis" data-try>Послухати 12 секунд</button>' : ""}
        ${own ? `<button class="mk-buy put" data-put>${i.kind === "screen" ? (on ? "Зняти з екрана" : "Повісити на екран") : on ? (i.kind === "pet" || i.kind === "view" ? "Уже в кімнаті" : i.kind === "record" ? "Стоїть на програвачі" : "Прибрати з кімнати") : i.kind === "record" ? "Є в твоїй колекції" : "Поставити в кімнату"}</button>` : `<button class="mk-buy" data-hold ${lack > 0 ? "disabled" : ""}><i></i><span>${lack > 0 ? `Бракує ${f(lack)}` : `Утримуй, щоб купити за ${f(i.price)}`}</span></button>`}`;
      const put = q("[data-put]", pod); if (put && ((on && (i.kind === "pet" || i.kind === "view")) || i.kind === "record")) put.disabled = true;
      if (put) put.onclick = () => S.place(i.id, !on);
      const hold = q("[data-hold]", pod); if (hold) holdBuy(hold, i);
      qa("[data-try]", pod).forEach((b) => { b.onclick = () => listen(i.id, pod); });
      if (anim && !calm()) q(".mk-stage", pod).animate([{ transform: "translateY(-26px) scale(.86)", opacity: 0 }, { transform: "none", opacity: 1 }], { duration: 460, easing: "cubic-bezier(.3,1.5,.5,1)" });
      if (i.kind === "pet" && !calm()) setTimeout(() => { const s = q(".nv-pet", pod); if (s) { s.classList.add("hop", "happy"); setTimeout(() => s.classList.remove("happy", "hop"), 1300); } }, 420);
      if (i.kind === "decor") { const s = q(".nv-dec", pod); s && s.classList.add("lit"); }
    }
    function holdBuy(b, i) {
      let t = 0; const go = () => { if (t || b.disabled) return; b.classList.add("hold"); t = setTimeout(() => { t = 0; const from = q(".mk-stage", pod).getBoundingClientRect(), r = S.buy(i.id); if (!r.ok) return note(r.why); if (window.NvMusic) NvMusic.fx("coin"); fly(i, from); show(); tags(); }, 750); }, no = () => { clearTimeout(t); t = 0; b.classList.remove("hold"); };
      b.onpointerdown = go; b.onpointerup = b.onpointerleave = b.onpointercancel = no; b.onkeydown = (e) => { if ((e.key === "Enter" || e.key === " ") && !e.repeat) { e.preventDefault(); go(); } }; b.onkeyup = no; b.onblur = no;
    }
    q(".mk-sh", el).addEventListener("click", (e) => {
      const b = e.target.closest("[data-it]"), k = e.target.closest("[data-k]"); if (b) { pick = b.dataset.it; stopTry(); show(true); tags(); } else if (k) to(k.dataset.k);
    });
    const to = (k) => { const s = q(`[data-sec="${k}"]`, el), sh = q(".mk-sh", el); if (s) sh.scrollTo({ top: s.offsetTop - q("header", el).offsetHeight - q(".mk-nav", el).offsetHeight - 10, behavior: calm() ? "auto" : "smooth" }); };
    q(".mk-gift", el).onclick = (e) => { const g = e.currentTarget, a = S.gift(); if (!a) return; if (window.NvMusic) NvMusic.fx("coin"); note(`+${a} токенів. Завтра буде новий подарунок`); g.hidden = false; g.classList.add("open"); setTimeout(() => { g.classList.remove("open"); g.hidden = true; }, 900); };
    show(); tags(); watch(el, () => { show(); if (!q(".mk-gift.open", el)) tags(); });
    if (window.NvMarketAt) { const k = window.NvMarketAt; window.NvMarketAt = ""; setTimeout(() => to(k), 380); }
  }
  function stopTry() { clearTimeout(trial); if (trial && window.NvMusic) NvMusic.stop(); trial = 0; }
  function listen(id, pod) { if (!window.NvMusic) return; const b = q(".mk-lis", pod); if (trial) { stopTry(); b.textContent = "Послухати 12 секунд"; q(".mk-stage", pod).classList.remove("play"); return; } NvMusic.play(id); b.textContent = "Зупинити"; q(".mk-stage", pod).classList.add("play"); trial = setTimeout(() => { stopTry(); if (b.isConnected) { b.textContent = "Послухати 12 секунд"; q(".mk-stage", pod).classList.remove("play"); } }, 12000); }
  function fly(i, from) { // куплене летить у «Чіл» на лівій колонці
    const to = q('#dock [data-id="chill"]'); if (!to || calm()) return; const r = to.getBoundingClientRect(), g = document.createElement("div"); g.className = "mk-fly"; g.innerHTML = A.item(i); g.style.cssText = `left:${from.left}px;top:${from.top}px;width:${from.width}px;height:${from.height}px`; document.body.append(g);
    const dx = r.left + r.width / 2 - from.left - from.width / 2, dy = r.top + r.height / 2 - from.top - from.height / 2;
    g.animate([{ transform: "none" }, { transform: `translate(${dx * 0.45}px,${dy * 0.5 - 130}px) scale(.62) rotate(-10deg)`, offset: 0.5 }, { transform: `translate(${dx}px,${dy}px) scale(.08)`, opacity: 0.6 }], { duration: 820, easing: "cubic-bezier(.4,0,.5,1)" }).onfinish = () => { g.remove(); to.animate([{ transform: "scale(1)" }, { transform: "scale(1.2)" }, { transform: "scale(1)" }], { duration: 340, easing: "cubic-bezier(.3,1.6,.5,1)" }); };
  }

  /* ================= Акаунт ================= */
  let range = 30, tab = "col";
  const short = (n) => (n >= 1e6 ? (n / 1e6).toFixed(1).replace(".0", "") + " млн" : n >= 1e4 ? Math.round(n / 1e3) + " тис" : f(n));
  const SKINS = [["peach", "Персик"], ["night", "Ніч"], ["moss", "Мох"], ["holo", "Голограма"], ["steel", "Чорна сталь"]];
  const FRAMES = [["none", "Без рамки"], ["ring", "Кільце"], ["dash", "Орбіта"], ["sun", "Сонце"], ["duo", "Два кольори"]];
  const TABS = [["col", "Колекція"], ["use", "Витрати"], ["log", "Чек"], ["key", "Сервіси та ключі"]];
  function account(el) {
    const X = window.SkAccount, P = () => X.get(); let data = null, want = "avatar";
    el.innerHTML = `<div class="ac-in">
      <section class="ac-hero"><div class="ac-bi"></div><button class="ac-dress" data-dress aria-expanded="false">Оформити</button>
        <div class="ac-who"><button class="ac-ava" data-ava aria-label="Змінити аватар"><i></i><span></span></button><div><input class="ac-name" maxlength="40" placeholder="Твоє ім’я" aria-label="Ім’я" spellcheck="false"><label class="ac-user">@<input maxlength="24" placeholder="нікнейм" aria-label="Нікнейм" spellcheck="false"></label></div></div>
        <div class="ac-draw" hidden><h4>Банер</h4><div class="ac-sw">${(X.GRADS || []).map((g, i) => `<button data-acg="${i}" title="${esc(g[0])}" aria-label="${esc(g[0])}" style="background:${g[1]}"></button>`).join("")}<button class="im" data-img>Своє фото</button></div>
          <h4>Рамка аватара</h4><div class="ac-fr">${FRAMES.map((x) => `<button data-acfr="${x[0]}" title="${x[1]}" aria-label="${x[1]}"><span class="ac-ava fr-${x[0]}"><i></i></span></button>`).join("")}</div>
          <h4>Картка</h4><div class="ac-sk">${SKINS.map((x) => `<button data-acsk="${x[0]}" class="sk-${x[0]}" title="${x[1]}" aria-label="${x[1]}"></button>`).join("")}</div></div>
        <input type="file" accept="image/*" hidden></section>
      <div class="ac-row">
        <button class="ac-card" type="button" aria-label="Картка токенів: перевернути"><span class="cd"><span class="cf"><i class="wv"></i><b class="lg">skynet</b><i class="chip"></i><span class="bal"></span><small>токенів</small><span class="num"></span><span class="cown"></span></span><span class="cb"><i class="mag"></i><span class="sg"><em></em><b class="cvv"></b></span><small>Код безпеки. Нікому його не показуй.</small><span class="nw" data-new>Оновити код</span></span></span></button>
        <section class="ac-st"><header><h3></h3><p></p></header><div class="ac-days"></div><button class="ac-get" data-gift></button></section>
      </div>
      <nav class="ac-tabs" role="tablist"><i class="ind"></i>${TABS.map((x) => `<button role="tab" data-actab="${x[0]}">${x[1]}</button>`).join("")}</nav>
      <div class="ac-pane" data-acpane="col"></div>
      <div class="ac-pane ac-use" data-acpane="use"><header><div class="ac-sum"></div><div class="ac-rg" role="group" aria-label="Період">${[7, 30, 90].map((n) => `<button data-acr="${n}">${n} днів</button>`).join("")}</div></header><div class="ac-ch"></div><div class="ac-md"></div></div>
      <div class="ac-pane ac-log" data-acpane="log"><div class="rc"></div></div>
      <div class="ac-pane ac-old" data-acpane="key"></div></div>`;
    const card = q(".ac-card", el), file = q('input[type="file"]', el), nm = q(".ac-name", el), us = q(".ac-user input", el), draw = q(".ac-draw", el), hero = q(".ac-hero", el);
    function paint() {
      const p = P(), b = p.banner, bi = q(".ac-bi", el), av = q(".ac-who .ac-ava", el), w = S.wallet(), fr = w.frame || "ring", sk = w.skin || "peach";
      bi.style.background = b.kind === "image" ? `${b.x}% ${b.y}% / cover no-repeat url("${b.value}")` : b.value;
      av.className = "ac-ava fr-" + fr; const face = q("span", av); face.style.backgroundImage = p.avatar ? `url("${p.avatar}")` : ""; face.textContent = p.avatar ? "" : (p.name || "S").trim().charAt(0).toUpperCase();
      if (document.activeElement !== nm) nm.value = p.name; if (document.activeElement !== us) us.value = p.user || "";
      card.className = "ac-card sk-" + sk + (card.classList.contains("flip") ? " flip" : "");
      q(".bal", card).textContent = f(w.balance); q(".num", card).textContent = "•••• •••• •••• " + w.num; q(".cown", card).textContent = p.name || "Без імені"; q(".cvv", card).textContent = w.code; q(".sg em", card).textContent = p.name || "";
      qa("[data-acfr]", el).forEach((x) => x.setAttribute("aria-pressed", x.dataset.acfr === fr)); qa("[data-acsk]", el).forEach((x) => x.setAttribute("aria-pressed", x.dataset.acsk === sk));
      streak(w); shelf(w); ledger(w);
    }
    function streak(w) { // сім днів у ряд: щоденний подарунок росте разом із серією
      const ready = S.giftReady(), alive = w.gift === S.day() || w.gift === S.day(Date.now() - 864e5), n = alive ? w.streak || 0 : 0, done = n ? ((n - 1) % 7) + 1 : 0, shown = ready && done === 7 ? 0 : done, next = 40 + Math.min(6, ready ? n : n - 1) * 10;
      q(".ac-st h3", el).textContent = n ? `${n} ${n % 10 === 1 && n % 100 !== 11 ? "день" : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? "дні" : "днів"} поспіль` : "Серія ще не почалась";
      q(".ac-st p", el).textContent = ready ? "Подарунок на сьогодні чекає" : "Повертайся завтра, буде більше";
      q(".ac-days", el).innerHTML = Array.from({ length: 7 }, (_, i) => `<i class="${i < shown ? "on" : ready && i === shown ? "next" : ""}">${40 + i * 10}</i>`).join("");
      const g = q(".ac-get", el); g.disabled = !ready; g.textContent = ready ? `Забрати ${next} токенів` : "Забрано";
    }
    function shelf(w) {
      const box = q('[data-acpane="col"]', el), got = S.ITEMS.filter((x) => w.owned.includes(x.id)).length;
      box.innerHTML = `<div class="ac-prog"><b>${got} з ${S.ITEMS.length}</b><i><s style="width:${(got / S.ITEMS.length) * 100}%"></s></i></div>` + Object.entries(S.KIND).map(([k, name]) => `<div class="ac-kind"><h4>${name}</h4><div>${S.ITEMS.filter((x) => x.kind === k).map((x) => { const mine = w.owned.includes(x.id), on = mine && S.placed(x.id); return `<button class="ac-it${mine ? "" : " lock"}${on ? " on" : ""}" data-acit="${x.id}" title="${esc(x.note)}"><span class="pic">${A.item(x)}</span><b>${esc(x.name)}</b><small>${mine ? (on ? "у кімнаті" : "поставити") : f(x.price)}</small></button>`; }).join("")}</div></div>`).join("");
    }
    function ledger(w) { // виписка у вигляді чека
      if (window.NvReceipt) return window.NvReceipt(q('[data-acpane="log"]', el), w);
      q(".rc", el).innerHTML = `<h4>skynet</h4><small>Виписка по картці •••• ${w.num}</small><hr>` + w.log.slice(0, 30).map((x) => `<p><time>${new Date(x.t).toLocaleDateString("uk-UA", { day: "2-digit", month: "2-digit" })}</time><span>${esc(x.n)}</span><b>${x.a > 0 ? "+" : "−"}${f(Math.abs(x.a))}</b></p>`).join("") + `<hr><p class="tot"><time></time><span>Залишок</span><b>${f(w.balance)}</b></p>`;
    }
    function go(t) {
      tab = t; qa("[data-actab]", el).forEach((b) => b.setAttribute("aria-selected", b.dataset.actab === t)); qa("[data-acpane]", el).forEach((p) => p.classList.toggle("on", p.dataset.acpane === t));
      const b = q(`[data-actab="${t}"]`, el), ind = q(".ind", el); ind.style.width = b.offsetWidth + "px"; ind.style.transform = `translateX(${b.offsetLeft}px)`;
      if (t === "key") { const o = q(".ac-old", el); if (!o.firstChild) o.innerHTML = "<div data-skaccount></div>"; }
      if (t === "use") chart();
    }
    let ty = 0; const later = (k, v) => { clearTimeout(ty); ty = setTimeout(() => X.set({ [k]: v }), 350); };
    nm.oninput = () => later("name", nm.value.trim()); us.oninput = () => { us.value = us.value.replace(/[^\p{L}\p{N}_.]/gu, "").toLowerCase(); later("user", us.value); };
    const drawer = (on) => { draw.hidden = !on; q("[data-dress]", el).setAttribute("aria-expanded", on); q("[data-dress]", el).textContent = on ? "Готово" : "Оформити"; };
    el.addEventListener("click", (e) => {
      const t = (s) => e.target.closest(s); let x;
      if (t("[data-dress]")) drawer(draw.hidden);
      else if ((x = t("[data-acg]"))) X.set({ banner: { kind: "gradient", value: X.GRADS[+x.dataset.acg][1] } });
      else if (t("[data-img]")) { want = "banner"; file.click(); }
      else if ((x = t("[data-acfr]"))) S.style({ frame: x.dataset.acfr });
      else if ((x = t("[data-acsk]"))) S.style({ skin: x.dataset.acsk });
      else if (t(".ac-who [data-ava]")) { want = "avatar"; file.click(); }
      else if ((x = t("[data-actab]"))) go(x.dataset.actab);
      else if ((x = t("[data-acr]"))) { range = +x.dataset.acr; chart(); }
      else if (t("[data-gift]")) { const a = S.gift(); if (a) { card.classList.add("got"); setTimeout(() => card.classList.remove("got"), 900); note(`+${a} токенів на картку`); if (window.NvMusic) NvMusic.fx("coin"); } }
      else if ((x = t("[data-acit]"))) { const it = S.byId(x.dataset.acit); if (!S.wallet().owned.includes(it.id)) { window.NvMarketAt = it.id; window.NvNav && NvNav.go("market"); } else if (it.kind === "record") { window.NvNav && NvNav.go("chill"); } else S.place(it.id, it.kind === "pet" ? true : !S.placed(it.id)); }
    });
    addEventListener("keydown", (e) => { if (e.key === "Escape" && el.isConnected && !draw.hidden) drawer(false); });
    file.onchange = async () => { const x = file.files[0]; file.value = ""; if (!x) return; try { const im = await X.readImage(x); if (want === "avatar") X.set({ avatar: X.toAvatar(im) }); else X.set({ banner: { kind: "image", value: X.toBanner(im), x: 50, y: 50, zoom: 100 } }); } catch (err) { note(err.message || "Не вдалося відкрити зображення"); } };
    card.onclick = (e) => { if (e.target.closest("[data-new]")) { S.newCode(); return; } card.classList.toggle("flip"); };
    card.onpointermove = (e) => { if (calm()) return; const r = card.getBoundingClientRect(); card.style.setProperty("--rx", ((0.5 - (e.clientY - r.top) / r.height) * 16).toFixed(1) + "deg"); card.style.setProperty("--ry", (((e.clientX - r.left) / r.width - 0.5) * 20).toFixed(1) + "deg"); card.style.setProperty("--gx", (((e.clientX - r.left) / r.width) * 100).toFixed(0) + "%"); };
    card.onpointerleave = () => { card.style.setProperty("--rx", "0deg"); card.style.setProperty("--ry", "0deg"); };
    hero.onpointermove = (e) => { if (calm()) return; const r = hero.getBoundingClientRect(); hero.style.setProperty("--px", ((e.clientX - r.left) / r.width - 0.5).toFixed(3)); hero.style.setProperty("--py", ((e.clientY - r.top) / r.height - 0.5).toFixed(3)); };
    hero.onpointerleave = () => { hero.style.setProperty("--px", 0); hero.style.setProperty("--py", 0); };
    function chart() {
      const box = q(".ac-ch", el), sum = q(".ac-sum", el), md = q(".ac-md", el), D = data || { days: {}, models: [] }; qa("[data-acr]", el).forEach((b) => { b.classList.toggle("on", +b.dataset.acr === range); b.setAttribute("aria-pressed", +b.dataset.acr === range); });
      const rows = Array.from({ length: range }, (_, i) => { const d = new Date(); d.setHours(12); d.setDate(d.getDate() - (range - 1 - i)); const u = D.days[S.day(+d)] || { input: 0, output: 0, requests: 0 }; return { d, v: u.input + u.output, i: u.input, o: u.output, r: u.requests }; });
      const tot = rows.reduce((a, x) => a + x.v, 0), req = rows.reduce((a, x) => a + x.r, 0), max = Math.max(1, ...rows.map((x) => x.v)), dl = (d) => d.toLocaleDateString("uk-UA", { day: "numeric", month: "short" });
      sum.innerHTML = `<b>${short(tot)}</b><span>токенів моделей, запитів ${f(req)}</span>`;
      const W = 760, HH = 170, st = W / range, bw = Math.max(2, Math.min(24, st - 2));
      box.innerHTML = `<svg viewBox="0 0 ${W} ${HH + 20}" role="img" aria-label="Токени за днями, найбільше ${tot ? short(max) : 0}"><path d="M0 ${HH}H${W}M0 ${HH / 2}H${W}M0 .5H${W}" class="gr"/>${rows.map((x, i) => { const hh = x.v ? Math.max(3, (x.v / max) * (HH - 4)) : 0, X0 = i * st + (st - bw) / 2, r = Math.min(4, bw / 2, hh); return `<g data-i="${i}" style="--i:${i}"><rect x="${i * st}" y="0" width="${st}" height="${HH}" fill="transparent"/>${hh ? `<path class="br" d="M${X0} ${HH}v${-(hh - r)}q0 ${-r} ${r} ${-r}h${bw - 2 * r}q${r} 0 ${r} ${r}v${hh - r}z"/>` : ""}</g>`; }).join("")}<text x="0" y="${HH + 16}">${dl(rows[0].d)}</text><text x="${W}" y="${HH + 16}" text-anchor="end">сьогодні</text></svg>${tot ? `<span class="mx">${short(max)}</span>` : `<p class="ac-em">${data ? "Тут виросте перший стовпчик, щойно напишеш щось у чат." : "Дані з’являться, коли підключиться ядро."}</p>`}<div class="tp" hidden></div>`;
      const tp = q(".tp", box); box.onpointermove = (e) => { const g = e.target.closest("[data-i]"); if (!g || !tot) { tp.hidden = true; return; } const x = rows[+g.dataset.i], r = box.getBoundingClientRect(); tp.hidden = false; tp.innerHTML = `<b>${f(x.v)}</b> токенів<br>${dl(x.d)}, запитів ${x.r}<br>запит ${short(x.i)}, відповідь ${short(x.o)}`; tp.style.left = Math.max(0, Math.min(r.width - 170, e.clientX - r.left - 80)) + "px"; }; box.onpointerleave = () => { tp.hidden = true; };
      const all = D.models.reduce((a, m) => a + m.input + m.output, 0) || 1; md.innerHTML = D.models.length ? `<h4>Моделі за весь час</h4>` + D.models.slice(0, 5).map((m) => { const v = m.input + m.output; return `<p><span title="${esc(m.model)}">${esc(m.model)}</span><i><s style="width:${Math.max(1, (v / all) * 100)}%"></s></i><b>${short(v)}</b></p>`; }).join("") : "";
    }
    paint(); watch(el, paint); requestAnimationFrame(() => go(tab));
    if (window.SkBackend) window.SkBackend.api("/account/usage").then((d) => { data = d; if (el.isConnected) chart(); }, () => {});
  }
  try { WINS.forEach((w) => { const t = tabById(w.active); if (t && /^(chill|market|me)$/.test(t.app)) renderMain(w); }); } catch (_) {}
})();
