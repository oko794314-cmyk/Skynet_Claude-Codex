/* Скайнет · папір: Головна, Чат, Задачі, Екран і миша, Протоколи, Моделі й токени, Доступи. */
(() => {
  "use strict";
  const { $, $$, esc, fmt, icon, today, LS, api, events, B, Models, Wallet, Profile, toast, modal, drag, render, go } = Neo;

  /* ================= ГОЛОВНА ================= */
  const NOTE_DEF = {
    today: { x: 0, y: 24, r: -1.5, w: 280, h: 190 },
    protos: { x: 310, y: 14, r: 1, w: 280, h: 190 },
    wallet: { x: 620, y: 28, r: -1, w: 250, h: 170 },
    status: { x: 0, y: 250, r: 1, w: 280, h: 170 },
    pro: { x: 310, y: 250, r: -1.5, w: 280, h: 170 },
  };
  const DIAL = [{ id: "chat", label: "Чат" }, { id: "tasks", label: "Задачі" }, { id: "protocols", label: "Протоколи" }, { id: "chill", label: "Chill" }];

  render.home = (view) => {
    const hour = new Date().getHours();
    const hi = hour < 6 ? "Доброї ночі" : hour < 12 ? "Доброго ранку" : hour < 18 ? "Добрий день" : "Добрий вечір";
    const d = new Date().toLocaleDateString("uk-UA", { weekday: "long", day: "numeric", month: "long" });
    view.innerHTML = `
      <div class="hello">
        <section class="sheet-hero">
          <div class="hero-masc">${Neo.orb("xl")}<span class="say" id="heroSay"></span></div>
          <div class="eyebrow"><span>${esc(d)}</span><span class="state" id="heroState"></span></div>
          <h2 class="hi">${hi}, <em>${esc(Profile.s.name)}</em></h2>
          <p class="lead">Скажи або напиши, що зробити. Я покажу кожен крок.</p>
          <form class="ask" id="ask">
            <label class="sr" for="askIn">Що зробити</label>
            <input class="field" id="askIn" placeholder="Що зробити?" autocomplete="off">
            <button class="btn dark send-o" type="submit" aria-label="Поїхали">${icon("send")}</button>
          </form>
          <div class="quick-acts">${(Neo.QUICK || []).map((a) => `<button class="qa" data-act="${a.id}">${icon(a.icon)}<span>${esc(a.short || a.label)}</span></button>`).join("")}</div>
        </section>
        ${Neo.Look.s.dial ? `<div class="dial-wrap">
          <div class="dial" id="dial">
            <div class="dial-tick"></div>
            <div class="dial-ring" id="ring" tabindex="0" role="slider" aria-label="Обери режим: крути кільце" aria-valuetext="Чат">
              ${DIAL.map((d, i) => `<span class="dial-lab" data-i="${i}">${esc(d.label)}</span>`).join("")}
            </div>
            <button class="dial-core" id="dialGo" aria-label="Відкрити режим"><span><span style="font:800 10px var(--body);opacity:.75">ВІДКРИТИ</span><br><span id="dialName" style="font-size:15px">Чат</span></span></button>
          </div>
          <div class="muted">Покрути кільце</div>
        </div>` : ""}
      </div>
      <div class="home-grid"><div class="widgets" id="board"></div><aside class="day-card" id="dayCard" aria-label="Твій день"></aside></div>`;
    const st = () => {
      const el = $("#heroState", view); if (el) el.innerHTML = `<span class="dot ${B.status}"></span><span>${B.online ? "на зв'язку" : B.status === "wait" ? "шукаю ПК…" : "демо"}</span>`;
      const s = $("#heroSay", view); if (s) s.textContent = B.online ? "Я на зв'язку з ПК" : B.status === "wait" ? "Шукаю твій ПК…" : "Я в демо-режимі";
    };
    dayCard($("#dayCard", view));
    st(); Neo.onConn(st);
    const ask = $("#ask", view);
    ask.addEventListener("submit", (e) => { e.preventDefault(); const t = $("#askIn", view).value.trim(); if (t) { Neo.Chat.pending = t; go("chat"); } });
    $$("[data-q]", view).forEach((b) => b.addEventListener("click", () => { Neo.Chat.pending = b.dataset.q; go("chat"); }));
    $$("[data-act]", view).forEach((b) => b.addEventListener("click", () => Neo.act && Neo.act(b.dataset.act)));
    $$("[data-find]", view).forEach((b) => b.addEventListener("click", () => Neo.palette && Neo.palette()));
    setupDial(view);
    buildBoard($("#board", view));
  };

  /* «Твій день»: три великі числа й смужка прогресу */
  async function dayCard(box) {
    if (!box) return;
    const all = await Tasks.load().catch(() => []);
    if (!box.isConnected) return;
    const todayL = all.filter((t) => t.schedule && t.schedule.start <= today());
    const done = todayL.filter((t) => t.done).length, left = todayL.length - done, pct = todayL.length ? Math.round(done / todayL.length * 100) : 0;
    box.innerHTML = `<div class="dc-h"><span>Твій день</span><span class="dc-pct">${pct}%</span></div>
      <div class="dc-bar"><i style="--p:${pct}%"></i></div>
      <div class="dc-stats">
        <a href="#tasks"><b>${left}</b><small>${left === 1 ? "задача" : left > 1 && left < 5 ? "задачі" : "задач"} лишилось</small></a>
        <a href="#tasks"><b>${done}</b><small>виконано</small></a>
        <a href="#account"><b>${fmt(Wallet.balance)}</b><small>токенів</small></a>
      </div>
      <p class="dc-tip">${Neo.orb("sm")}<span>${left ? "Почни з найменшої задачі, далі піде легше." : "Усе зроблено. Можна й відпочити."}</span></p>`;
  }

  function setupDial(view) {
    const ring = $("#ring", view); if (!ring) return;
    let rot = LS.get("dial", 0);
    const labs = $$(".dial-lab", ring);
    const sel = () => ((Math.round(-rot / 90) % 4) + 4) % 4;
    const paint = () => {
      ring.style.transform = `rotate(${rot}deg)`;
      labs.forEach((l, i) => { const a = i * 90; l.style.transform = `rotate(${a}deg) translateY(-90px) rotate(${-a - rot}deg)`; l.classList.toggle("on", i === sel()); });
      const d = DIAL[sel()]; $("#dialName", view).textContent = d.label; ring.setAttribute("aria-valuetext", d.label);
    };
    paint();
    const center = () => { const r = ring.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; };
    let a0 = 0, r0 = 0;
    drag(ring, {
      onStart(e) { const [cx, cy] = center(); a0 = Math.atan2(e.clientY - cy, e.clientX - cx) * 180 / Math.PI; r0 = rot; ring.classList.add("drag"); ring.style.transition = "none"; },
      onMove(e) { const [cx, cy] = center(); const a = Math.atan2(e.clientY - cy, e.clientX - cx) * 180 / Math.PI; let d = a - a0; if (d > 180) d -= 360; if (d < -180) d += 360; rot = r0 + d; a0 = a; r0 = rot; paint(); },
      onEnd() { ring.classList.remove("drag"); ring.style.transition = "transform .25s cubic-bezier(.2,.9,.3,1.3)"; rot = Math.round(rot / 90) * 90; paint(); LS.set("dial", rot); },
    });
    ring.addEventListener("keydown", (e) => { if (e.key === "ArrowRight" || e.key === "ArrowLeft") { e.preventDefault(); ring.style.transition = "transform .25s"; rot += e.key === "ArrowRight" ? -90 : 90; paint(); LS.set("dial", rot); } if (e.key === "Enter") go(DIAL[sel()].id); });
    $("#dialGo", view).addEventListener("click", () => go(DIAL[sel()].id));
  }

  /* віджети: рівні аркуші в сітці, без перетягування й поворотів (спокійніше і на ПК, і на телефоні) */
  function buildBoard(board) {
    const notes = [
      { id: "today", title: "Сьогодні", ico: "tasks", href: "#tasks" },
      { id: "protos", title: "Протоколи", ico: "proto", href: "#protocols" },
      { id: "wallet", title: "Токени", ico: "coin", href: "#account" },
      { id: "status", title: "Агент", ico: "brain", href: "#models" },
      { id: "pro", title: "Скайнет Pro", ico: "crown", href: "#account" },
    ];
    notes.filter((n) => Neo.Look.s.widgets[n.id]).forEach((n) => {
      const el = document.createElement("article");
      el.className = "card wcard"; el.dataset.id = n.id;
      el.innerHTML = `<h2>${icon(n.ico)}<span>${esc(n.title)}</span><a class="more" href="${n.href}" aria-label="Відкрити: ${esc(n.title)}">${icon("out")}</a></h2><div class="note-body" data-body></div>`;
      board.appendChild(el);
      fillNote(n.id, $("[data-body]", el));
    });
    if (!$(".wcard", board)) board.insertAdjacentHTML("beforeend", `<div class="empty">Тут порожньо. Увімкни віджети в Налаштуваннях → Вигляд.</div>`);
  }

  async function fillNote(id, body) {
    if (id === "wallet") {
      body.innerHTML = `<div class="big">${fmt(Wallet.balance)}</div><div class="muted">токенів на картці</div><div class="row" style="margin-top:auto"><a class="btn sm l" href="#account">${icon("card")}Картка</a><button class="btn sm y" data-bonus>${icon("gift")}Бонус</button></div>`;
      const b = $("[data-bonus]", body); const got = Wallet.s.done["daily-" + today()];
      if (got) { b.disabled = true; b.textContent = "Бонус узято"; }
      b.addEventListener("click", () => { if (Wallet.s.done["daily-" + today()]) return; Wallet.s.done["daily-" + today()] = true; Wallet.add(10, "Щоденний вхід"); toast("+10 токенів"); fillNote(id, body); });
    } else if (id === "pro") {
      body.innerHTML = `<b style="font:800 18px var(--head)">У 3 рази швидше</b><div class="muted">Сильні моделі без черги, 25 000 токенів щомісяця, свій голос.</div><a class="btn sm dark" href="#account" style="margin-top:auto;align-self:flex-start">${icon("bolt")}Глянути Pro</a>`;
    } else if (id === "status") {
      const paint = () => { body.innerHTML = `<div class="row"><span class="badge" style="background:${B.online ? "var(--mint)" : "var(--peach)"}">${B.online ? "на зв'язку" : "демо"}</span><span class="muted">${esc(B.note)}</span></div>
        <div class="muted">Модель</div><b>${esc(Models.name(Models.current()))}</b>
        <div class="row" style="margin-top:auto"><a class="btn sm" href="#models">${icon("models")}Модель</a></div>`; };
      paint(); Neo.onConn(() => { if (body.isConnected) paint(); });
    } else if (id === "today") {
      body.innerHTML = `<div class="muted">Завантажую…</div>`;
      const list = (await Tasks.load()).filter((t) => !t.done && t.schedule.start <= today()).slice(0, 4);
      body.innerHTML = list.length ? list.map((t) => `<div class="row today-row"><button class="chk" role="checkbox" aria-checked="false" aria-label="Виконано: ${esc(t.title)}" data-done="${esc(t.id)}"></button><span style="font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(t.title)}</span>${t.schedule.time ? `<span class="muted" style="margin-left:auto">${esc(t.schedule.time)}</span>` : ""}</div>`).join("") + `<a class="btn sm" href="#tasks" style="margin-top:auto;align-self:flex-start">Усі задачі</a>`
        : `<div class="muted">На сьогодні пусто. Час для Chill?</div><a class="btn sm" href="#tasks" style="margin-top:auto;align-self:flex-start">${icon("plus")}Додати</a>`;
    } else if (id === "protos") {
      const list = (await Protos.load()).slice(0, 3);
      body.innerHTML = list.length ? list.map((p) => `<button class="li" style="padding:8px 10px;text-align:left" data-run="${esc(p.id)}">${icon("play")}<span class="grow" style="font-weight:800;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(p.name)}</span></button>`).join("")
        : `<div class="muted">Ще немає протоколів.</div>`;
      $$("[data-run]", body).forEach((b) => b.addEventListener("click", () => Protos.run(b.dataset.run)));
    }
    if (id === "today") {
      $$("[data-done]", body).forEach((b) => b.addEventListener("click", async () => { b.setAttribute("aria-checked", "true"); b.innerHTML = icon("check"); try { await Tasks.setDone(b.dataset.done, true); toast("Готово! +2 токени"); } catch (e) { toast(e.message); } setTimeout(() => fillNote("today", body), 500); }));
    }
  }

  /* чат живе в neo-chat.js; тут лише журнал дій для «Екран і миша» */
  Neo.activity = Neo.activity || LS.get("activity", []);
  const logActivity = (text, ok) => Neo.logActivity(text, ok);

  /* ================= ЗАДАЧІ ================= */
  const Tasks = Neo.Tasks = {
    list: [],
    demo() { return LS.get("demoTasks", [
      { id: "d1", title: "Дописати реферат з історії", done: false, schedule: { start: today(), time: "18:00" } },
      { id: "d2", title: "Протокол «Робота» о 9:00", done: false, schedule: { start: today(), time: "09:00" } },
      { id: "d3", title: "Купити квитки в кіно", done: false, schedule: { start: "2099-01-01", time: null } },
      { id: "d4", title: "Полити вазон у Chill", done: true, schedule: { start: today(), time: null } },
    ]); },
    async load() { try { this.list = await api("/tasks?done=true"); } catch (_) { this.list = this.demo(); } return this.list; },
    async add(title, date, time) {
      try { await api("/tasks", { method: "POST", body: JSON.stringify({ title, date: date || null, time: time || null }) }); }
      catch (e) { if (B.online) throw e; const l = this.demo(); l.push({ id: "d" + Date.now(), title, done: false, schedule: { start: date || today(), time: time || null } }); LS.set("demoTasks", l); }
    },
    async setDone(id, done) {
      try { await api("/tasks/" + encodeURIComponent(id), { method: "PATCH", body: JSON.stringify({ done }) }); }
      catch (e) { if (B.online) throw e; LS.set("demoTasks", this.demo().map((t) => t.id === id ? { ...t, done } : t)); }
      if (done) { const k = "task-" + id; if (!Wallet.s.done[k]) { Wallet.s.done[k] = true; Wallet.add(2, "Задачу виконано"); } }
    },
    async setDate(id, date) {
      try { await api("/tasks/" + encodeURIComponent(id), { method: "PATCH", body: JSON.stringify({ date }) }); }
      catch (e) { if (B.online) throw e; LS.set("demoTasks", this.demo().map((t) => t.id === id ? { ...t, schedule: { ...t.schedule, start: date } } : t)); }
    },
    /* перенести в колонку: now — на сьогодні, later — на завтра (або лишити майбутню дату), done — виконано */
    async move(t, lane) {
      if (lane === "done") { if (!t.done) { await this.setDone(t.id, true); toast("Готово! +2 токени"); } return; }
      if (t.done) await this.setDone(t.id, false);
      const tmr = new Date(Date.now() + 864e5).toISOString().slice(0, 10);
      const date = lane === "now" ? today() : (t.schedule.start > today() ? t.schedule.start : tmr);
      if (date !== t.schedule.start) await this.setDate(t.id, date);
      toast(lane === "now" ? "Перенесено на сьогодні" : "Перенесено на пізніше");
    },
    async del(id) {
      try { await api("/tasks/" + encodeURIComponent(id), { method: "DELETE" }); }
      catch (e) { if (B.online) throw e; LS.set("demoTasks", this.demo().filter((t) => t.id !== id)); }
    },
  };

  render.tasks = (view) => {
    view.innerHTML = `<form class="addtask" id="addT">
        <div class="add-row">
          <label class="sr" for="tTitle">Нова задача</label><input id="tTitle" placeholder="Додати задачу…" required maxlength="300" autocomplete="off">
          <button class="btn dark ico" type="submit" aria-label="Додати задачу">${icon("plus")}</button>
        </div>
        <div class="add-more">
          <label>${icon("clock")}<span class="sr">Дата</span><input id="tDate" type="date" value="${today()}"></label>
          <label><span class="sr">Час</span><input id="tTime" type="time"></label>
          <span class="muted hide-m">Enter — додати</span>
        </div>
      </form>
      <div class="kanban" id="kb"></div>
      <p class="muted tip"><span class="hide-m">Тягни задачу мишею між колонками або відкрий її меню праворуч. </span><span class="show-m">Натисни на задачу, щоб перенести її. </span>+2 токени за кожну виконану.</p>`;
    $("#addT", view).addEventListener("submit", async (e) => {
      e.preventDefault(); const t = $("#tTitle", view).value.trim(); if (!t) return;
      try { await Tasks.add(t, $("#tDate", view).value, $("#tTime", view).value); $("#tTitle", view).value = ""; paintKanban(); } catch (err) { toast(err.message); }
    });
    paintKanban();
  };
  async function paintKanban() {
    const kb = $("#kb"); if (!kb) return;
    const list = await Tasks.load();
    const lanes = [
      { id: "now", title: "Сьогодні", empty: "На сьогодні нічого. Можна видихнути.", bg: "var(--butter)", items: list.filter((t) => !t.done && t.schedule.start <= today()) },
      { id: "later", title: "Пізніше", empty: "Нічого не заплановано.", bg: "var(--sky)", items: list.filter((t) => !t.done && t.schedule.start > today()) },
      { id: "done", title: "Готово", empty: "Тут з'являться виконані задачі.", bg: "var(--mint)", items: list.filter((t) => t.done) },
    ];
    kb.innerHTML = lanes.map((l) => `<section class="lane" data-lane="${l.id}"><div class="lane-h">${l.title}<span class="n">${l.items.length}</span></div>
      ${l.items.map((t) => `<div class="task ${t.done ? "done" : ""}" data-id="${esc(t.id)}"><button class="chk" role="checkbox" aria-checked="${t.done}" aria-label="Виконано" data-chk>${t.done ? icon("check") : ""}</button>
        <div class="grow"><b>${esc(t.title)}</b><span class="muted">${t.schedule.start === today() ? "сьогодні" : t.schedule.start > "2090" ? "колись" : esc(t.schedule.start)}${t.schedule.time ? " · " + esc(t.schedule.time) : ""}</span></div>
        <button class="x tmenu" aria-label="Перенести або видалити" data-menu>${icon("grip")}</button></div>`).join("") || `<div class="lane-empty">${l.empty}</div>`}</section>`).join("");
    $$(".task", kb).forEach((el) => {
      const id = el.dataset.id, t = list.find((x) => x.id === id);
      $("[data-chk]", el).addEventListener("click", async () => { try { await Tasks.setDone(id, !t.done); paintKanban(); } catch (e) { toast(e.message); } });
      const menu = () => taskMenu(t);
      $("[data-menu]", el).addEventListener("click", menu);
      $(".grow", el).addEventListener("click", () => { if (!fine()) menu(); });
      let ghost = null, over = null;
      drag(el, {
        onStart(e) { if (!fine()) return false; const r = el.getBoundingClientRect(); ghost = el.cloneNode(true); ghost.classList.add("task-float"); ghost.style.width = r.width + "px"; ghost.style.left = r.left + "px"; ghost.style.top = r.top + "px"; document.body.appendChild(ghost); el.classList.add("ghost"); ghost._r = r; },
        onMove(e, s) { ghost.style.left = ghost._r.left + s.dx + "px"; ghost.style.top = ghost._r.top + s.dy + "px"; ghost.hidden = true; const hit = document.elementFromPoint(e.clientX, e.clientY); ghost.hidden = false; const l = hit && hit.closest("[data-lane]"); if (over !== l) { over && over.classList.remove("over"); over = l; over && over.classList.add("over"); } },
        async onEnd(e, s) { ghost.remove(); el.classList.remove("ghost"); over && over.classList.remove("over"); if (Math.abs(s.dx) + Math.abs(s.dy) < 6 || !over) return; try { await Tasks.move(t, over.dataset.lane); } catch (err) { toast(err.message); } paintKanban(); },
      });
    });
  }
  /* на ПК задачу можна тягнути мишею; на телефоні — дотик відкриває меню, щоб сторінка спокійно гортається */
  const fine = () => matchMedia("(hover:hover) and (pointer:fine)").matches;
  function taskMenu(t) {
    const lane = t.done ? "done" : t.schedule.start > today() ? "later" : "now";
    const opt = (id, ic, label, sub) => `<button class="li ${lane === id ? "cur" : ""}" data-to="${id}" ${lane === id ? 'aria-current="true"' : ""}>${icon(ic)}<span class="grow"><b>${label}</b><span class="muted">${sub}</span></span>${lane === id ? icon("check", "i ok") : ""}</button>`;
    modal(t.title, `<div class="list move-list">
        ${opt("now", "clock", "Сьогодні", "Зробити сьогодні")}
        ${opt("later", "tasks", "Пізніше", "Перенести на завтра чи пізніше")}
        ${opt("done", "check", "Готово", "Позначити виконаною, +2 токени")}
      </div>
      <button class="btn del-task" data-rm>${icon("trash")}Видалити задачу</button>`, (m, close) => {
      $$("[data-to]", m).forEach((b) => b.addEventListener("click", async () => { close(); if (b.dataset.to === lane) return; try { await Tasks.move(t, b.dataset.to); } catch (e) { toast(e.message); } paintKanban(); }));
      $("[data-rm]", m).addEventListener("click", async () => { close(); try { await Tasks.del(t.id); toast("Задачу видалено"); } catch (e) { toast(e.message); } paintKanban(); });
    });
  }

  /* ================= ЕКРАН І МИША ================= */
  render.screen = (view) => {
    view.innerHTML = `<div class="ctrl-hero">
      <section class="card col" style="gap:16px">
        <div class="screen-state"><div class="monitor" id="mon"><svg class="cur" viewBox="0 0 24 24"><path d="M5 3l13 8-6 1.5L9 19z" fill="#fff" stroke="#16161D" stroke-width="2" stroke-linejoin="round"/></svg></div>
          <div class="col" style="gap:4px"><span class="muted">Зараз</span><h2 id="ctrlTxt" style="font-size:22px;margin:0"></h2><span class="muted" id="ctrlSub"></span></div></div>
        <div class="slide" id="slide"><div class="slide-fill" id="sfill"></div><div class="slide-txt" id="stxt">Потягни, щоб зупинити</div><button class="slide-knob" id="knob" aria-label="Зупинити агента" data-drag>${icon("stop")}</button></div>
        <div class="row muted" style="flex-wrap:wrap">Або <span class="kbd">Ctrl</span>+<span class="kbd">Alt</span>+<span class="kbd">S</span> будь-де, або мишу в лівий верхній кут.</div>
      </section>
      <section class="card"><h2>${icon("shield")}Правила безпеки</h2><div class="list">
        ${[["card", "Оплата, надсилання, видалення", "завжди питаю тебе"], ["eye", "Після кожної дії дивлюсь на екран", "перевіряю, що вийшло"], ["lock", "Паролі й ключі", "зафарбовую, моделі не бачать"], ["hand", "Вікно змінилось", "не друкую в чуже вікно"]].map((r) => `<div class="li" style="background:var(--paper)"><span class="ic-box" style="background:var(--soft)">${icon(r[0])}</span><div class="grow"><b>${r[1]}</b><span class="muted">${r[2]}</span></div></div>`).join("")}
      </div></section></div>
      <section class="card" style="margin-top:16px"><h2>${icon("clock")}Останні дії агента<button class="more" id="clr">Очистити</button></h2><div class="list log" id="log"></div></section>`;
    const paint = () => {
      const on = Neo.controlling || !!Neo.run;
      $("#mon").classList.toggle("on", on);
      $("#ctrlTxt").textContent = on ? "Скайнет керує ПК" : "Скайнет відпочиває";
      $("#ctrlSub").textContent = B.online ? (on ? "Натисни Стоп будь-коли" : "Миша й клавіатура твої") : "Демо: ядро не запущене";
      const log = $("#log");
      log.innerHTML = Neo.activity.length ? Neo.activity.slice(0, 12).map((a) => `<div class="li"><span class="badge" style="background:${a.ok === false ? "var(--peach)" : a.ok ? "var(--mint)" : "var(--sky)"}">${a.ok === false ? "збій" : a.ok ? "ок" : "іде"}</span><span class="grow">${esc(a.text)}</span><span class="muted">${new Date(a.at).toLocaleTimeString("uk-UA", { hour: "2-digit", minute: "2-digit" })}</span></div>`).join("") : `<div class="empty">Тут з'являться кліки, введення й переходи, які робить Скайнет.</div>`;
    };
    paint();
    $("#clr").addEventListener("click", () => { Neo.activity = []; LS.set("activity", []); paint(); });
    const slide = $("#slide"), knob = $("#knob"), fill = $("#sfill"), txt = $("#stxt");
    let max = 0;
    drag(knob, {
      onStart() { max = slide.clientWidth - knob.offsetWidth - 10; knob.style.transition = fill.style.transition = "none"; },
      onMove(e, s) { const x = Math.max(0, Math.min(max, s.dx)); knob.style.transform = `translateX(${x}px)`; fill.style.width = 66 + x + "px"; },
      async onEnd(e, s) {
        const done = s.dx >= max * 0.85;
        knob.style.transition = fill.style.transition = "transform .25s, width .25s";
        if (done) { slide.classList.add("done"); txt.textContent = "Зупинено"; await Neo.stopAgent(); paint(); setTimeout(() => { slide.classList.remove("done"); txt.textContent = "Потягни, щоб зупинити"; knob.style.transform = ""; fill.style.width = ""; }, 1600); }
        else { knob.style.transform = ""; fill.style.width = ""; }
      },
    });
    knob.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); Neo.stopAgent(); } });
    const h = () => paint();
    addEventListener("neo-state", h); addEventListener("neo-stop", h);
    return () => { removeEventListener("neo-state", h); removeEventListener("neo-stop", h); };
  };

  /* ================= ПРОТОКОЛИ ================= */
  const Protos = Neo.Protos = {
    list: [],
    demo: [
      { id: "demo-work", name: "Робота", description: "Відкриває всі робочі програми й сайти", triggers: { phrases: ["робочий протокол"], hotkeys: ["Ctrl+Alt+W"] }, nodes: [{ name: "Telegram" }, { name: "Chrome: пошта" }, { name: "VS Code" }, { name: "Музика" }] },
      { id: "demo-game", name: "Ігровий вечір", description: "Steam, Discord, тиша сповіщень", triggers: { phrases: ["граємо"], hotkeys: [] }, nodes: [{ name: "Steam" }, { name: "Discord" }, { name: "Не турбувати" }] },
      { id: "demo-study", name: "Уроки", description: "Таймер 25 хв, підручник, без YouTube", triggers: { phrases: ["час уроків"], hotkeys: [] }, nodes: [{ name: "Таймер 25 хв" }, { name: "Підручник PDF" }, { name: "Блок сайтів" }] },
    ],
    async load() { try { this.list = await api("/scenarios"); } catch (_) { this.list = this.demo; } return this.list; },
    async run(id) {
      const p = this.list.find((x) => x.id === id);
      if (!B.online || id.startsWith("demo-")) { toast(`Демо: «${p ? p.name : id}» запуститься, коли ядро на зв'язку`); return; }
      try { await api(`/scenarios/${encodeURIComponent(id)}/run`, { method: "POST", body: JSON.stringify({ text: "" }) }); toast(`Запускаю «${p ? p.name : ""}»`); logActivity("Протокол «" + (p ? p.name : id) + "»", null); }
      catch (e) { toast(e.message); }
    },
  };
  /* ================= НАЛАШТУВАННЯ ================= */
  /* налаштування по групах: на ПК ліворуч список груп, на телефоні спершу список, а вкладка відкривається окремим екраном */
  const SET_G = [
    ["Скайнет", [["agent", "Агент", "brain", "Як говорить і що вміє"], ["models", "Моделі", "models", "Яка модель відповідає"], ["voice", "Голос", "mic", "Голос і розпізнавання"]]],
    ["Керування ПК", [["access", "Доступи", "access", "Що можна без дозволу"], ["screen", "Екран і миша", "screen", "Керування та журнал дій"], ["defense", "Захист", "lock", "Вхід і безпека"]]],
    ["Вигляд", [["look", "Вигляд", "wand", "Тема, кольори, головна"]]],
    ["Розширення", [["integrations", "Інтеграції", "globe", "Сервіси й акаунти"], ["plugins", "Плагіни", "plug", "Готові навички"]]],
  ];
  const TABS = SET_G.flatMap(([, l]) => l);
  Neo.SET_G = SET_G;
  render.settings = (view) => {
    const mob = matchMedia("(max-width:760px)").matches;
    let tab = Neo.setTab || (mob ? null : LS.get("setTab", "agent")); Neo.setTab = null;
    if (!TABS.some((t) => t[0] === tab)) tab = mob ? null : "agent";
    const item = ([id, l, ic, sub]) => `<button class="set-item ${id === tab ? "on" : ""}" data-tab="${id}" ${id === tab ? 'aria-current="page"' : ""}><span class="ic-box">${icon(ic)}</span><span class="grow"><b>${l}</b><small>${sub}</small></span>${icon("right", "i chev")}</button>`;
    const groups = SET_G.map(([g, list]) => `<div class="set-g">${g}</div>${list.map(item).join("")}`).join("");
    if (!tab) {
      view.innerHTML = `<div class="set-list card">${groups}</div>`;
      $$("[data-tab]", view).forEach((b) => b.addEventListener("click", () => { Neo.setTab = b.dataset.tab; render.settings(view); }));
      return;
    }
    LS.set("setTab", tab);
    const cur = TABS.find((t) => t[0] === tab);
    view.innerHTML = `<div class="set-wrap">${mob ? `<button class="set-back" id="setBack">${icon("back")}<span>Усі налаштування</span></button><h2 class="set-title">${cur[1]}</h2>` : `<nav class="set-nav" aria-label="Групи налаштувань">${groups}</nav>`}<div id="tabBody" class="set-body"></div></div>`;
    $$("[data-tab]", view).forEach((b) => b.addEventListener("click", () => { Neo.setTab = b.dataset.tab; render.settings(view); }));
    const back = $("#setBack", view); if (back) back.addEventListener("click", () => { Neo.setTab = null; render.settings(view); });
    const body = $("#tabBody", view);
    return (render[tab] || render.look)(body);
  };

  const SW = { accent: ["#F6E1D5", "#F8ECC4", "#DDF0E3", "#DDEAF5", "#E6E0F6", "#F6DFE6", "#E2EDB8", "#F3D2A8"], bg: ["#F3F1EA", "#FAF8F3", "#EEF1EC", "#EFF1F5", "#F4EFF2", "#FFFFFF"] };
  const PRESETS = [
    { name: "Папір", accent: "#F6E1D5", accent2: "#E6E0F6", bg: "#F3F1EA", pattern: "plain", theme: "light", corners: "round", shadow: "hard" },
    { name: "Зошит", accent: "#DDEAF5", accent2: "#F8ECC4", bg: "#FAF8F3", pattern: "grid", theme: "light", corners: "round", shadow: "hard" },
    { name: "Мʼята", accent: "#DDF0E3", accent2: "#F6E1D5", bg: "#EEF1EC", pattern: "plain", theme: "light", corners: "sharp", shadow: "hard" },
    { name: "Ніч", accent: "#E2EDB8", accent2: "#E6E0F6", bg: "#F3F1EA", pattern: "plain", theme: "dark", corners: "round", shadow: "hard" },
    { name: "Тиша", accent: "#F8ECC4", accent2: "#F6E1D5", bg: "#FFFFFF", pattern: "plain", theme: "light", corners: "round", shadow: "none" },
  ];
  render.look = (el) => {
    const L = Neo.Look, s = L.s;
    const opts = (k, list) => `<div class="opts">${list.map(([v, t]) => `<button class="opt" data-k="${k}" data-v="${v}" aria-pressed="${String(s[k]) === String(v)}">${t}</button>`).join("")}</div>`;
    const sw = (k, list) => `<div class="opts">${list.map((c) => `<button class="swatch" style="background:${c}" data-k="${k}" data-v="${c}" aria-pressed="${s[k] === c}" aria-label="${c}"></button>`).join("")}</div>`;
    const tg = (label, on, attr) => `<div class="set-row" style="padding:8px 0"><b style="flex:1">${label}</b><button class="toggle" aria-pressed="${!!on}" ${attr}></button></div>`;
    el.innerHTML = `<div class="grid g2" style="align-items:start">
      <section class="card set-sec"><h2>${icon("wand")}Стиль</h2>
        <div class="set-row"><b>Готові теми</b><div class="opts">${PRESETS.map((p, i) => `<button class="opt" data-pre="${i}" style="background:${p.accent};color:#16161D">${p.name}</button>`).join("")}</div></div>
        <div class="set-row"><b>Тема</b>${opts("theme", [["light", "Світла"], ["dark", "Темна"]])}</div>
        <div class="set-row"><b>Акцент</b>${sw("accent", SW.accent)}</div>
        <div class="set-row"><b>Другий колір</b>${sw("accent2", SW.accent)}</div>
        <div class="set-row"><b>Тло</b>${sw("bg", SW.bg)}</div>
        <div class="set-row"><b>Візерунок</b>${opts("pattern", [["plain", "Чисте"], ["grid", "Клітинка"], ["dots", "Крапки"], ["stripes", "Смужки"]])}</div>
      </section>
      <div class="col" style="gap:16px">
        <section class="card set-sec"><h2>${icon("home")}Головна</h2>
          ${tg("Кільце режимів", s.dial, 'data-dial')}
          ${[["today", "Сьогодні"], ["protos", "Протоколи"], ["wallet", "Токени"], ["status", "Агент"], ["pro", "Скайнет Pro"]].map(([k, t]) => tg("Віджет «" + t + "»", s.widgets[k], `data-w="${k}"`)).join("")}
        </section>
        <section class="card set-sec"><h2>${icon("grip")}Меню</h2>
          ${[["protocols", "Протоколи"], ["chill", "Chill"]].map(([k, t]) => tg("Показувати «" + t + "»", !s.hide[k], `data-h="${k}"`)).join("")}
        </section>
        <div class="row" style="flex-wrap:wrap"><button class="btn sm" id="lookReset">Скинути вигляд</button></div>
      </div></div>`;
    $$("[data-pre]", el).forEach((b) => b.addEventListener("click", () => { const p = PRESETS[+b.dataset.pre]; Object.keys(p).forEach((k) => { if (k !== "name") s[k] = p[k]; }); L.set("theme", p.theme); render.look(el); toast("Тема «" + p.name + "»"); }));
    $$("[data-k]", el).forEach((b) => b.addEventListener("click", () => { const k = b.dataset.k; L.set(k, k === "size" ? +b.dataset.v : b.dataset.v); render.look(el); }));
    const flip = (b) => { const on = b.getAttribute("aria-pressed") !== "true"; b.setAttribute("aria-pressed", on); return on; };
    $("[data-dial]", el).addEventListener("click", (e) => L.set("dial", flip(e.currentTarget)));
    $$("[data-w]", el).forEach((b) => b.addEventListener("click", () => { const w = { ...s.widgets, [b.dataset.w]: flip(b) }; L.set("widgets", w); }));
    $$("[data-h]", el).forEach((b) => b.addEventListener("click", () => { const h = { ...s.hide, [b.dataset.h]: !flip(b) }; L.set("hide", h); }));
    $("#lookReset", el).addEventListener("click", () => { L.reset(); render.look(el); toast("Вигляд скинуто"); });
  };

  /* ================= МОДЕЛІ Й ТОКЕНИ ================= */
  render.models = async (view) => {
    view.innerHTML = `<div class="grid g2" style="align-items:start">
      <section class="card"><h2>${icon("brain")}Модель для чату</h2><div class="list" id="ml"><div class="empty">Завантажую…</div></div>
        <div class="row muted" style="margin-top:12px;flex-wrap:wrap;gap:8px"><span class="mult free">×0</span> свій Qwen безкоштовно <span class="mult">×1</span> звичайні <span class="mult x5">×5</span> найсильніші</div></section>
      <div class="col" style="gap:16px">
        <section class="card"><h2>${icon("chart")}Витрати<a class="more" href="#account">Більше</a></h2><div id="mini"></div></section>
        <section class="card"><h2>${icon("key")}Провайдери</h2><div class="list" id="pl"><div class="empty">Завантажую…</div></div></section>
      </div></div>`;
    paintModels();
    Neo.Account.miniChart($("#mini"));
    let provs = [];
    try { provs = await api("/providers"); } catch (_) {
      provs = [{ id: "qwen", name: "Свій Qwen (ноут)", connected: false, key_required: false }, { id: "gemini", name: "Google Gemini", connected: false, key_required: true }, { id: "openrouter", name: "OpenRouter", connected: false, key_required: true }, { id: "groq", name: "Groq", connected: false, key_required: true }];
    }
    const pl = $("#pl"); if (!pl) return;
    pl.innerHTML = provs.map((p) => `<div class="prov"><div class="prov-h"><span class="ic-box" style="width:34px;height:34px;background:${p.connected ? "var(--mint)" : "var(--soft)"}">${icon(p.connected ? "check" : "key")}</span><b>${esc(p.name || p.id)}</b>
      ${p.connected ? `<button class="btn sm" data-off="${esc(p.id)}">Відключити</button>` : `<button class="btn sm y" data-on="${esc(p.id)}">Підключити</button>`}</div></div>`).join("");
    $$("[data-on]", pl).forEach((b) => b.addEventListener("click", () => connectProv(provs.find((p) => p.id === b.dataset.on))));
    $$("[data-off]", pl).forEach((b) => b.addEventListener("click", async () => { try { await api("/providers/" + encodeURIComponent(b.dataset.off), { method: "DELETE" }); await Models.load(); go("models"); } catch (e) { toast(e.message); } }));
  };
  async function paintModels() {
    const ml = $("#ml"); if (!ml) return;
    const list = B.online ? await Models.load() : [];
    if (!list.length) { ml.innerHTML = `<div class="empty">${B.online ? "Підключи провайдера праворуч, і тут з'являться моделі." : "Демо без ядра: моделі з'являться, коли Скайнет запущено на ПК."}</div>`; return; }
    const cur = Models.current();
    ml.innerHTML = list.slice(0, 40).map((m) => { const x = Models.mult(m.id); return `<button class="model ${m.id === cur ? "on" : ""}" data-m="${esc(m.id)}"><span class="ic-box" style="width:34px;height:34px;background:${x === 0 ? "var(--mint)" : x === 5 ? "var(--peach)" : "var(--lilac)"}">${icon(x === 5 ? "crown" : x === 0 ? "home" : "bolt")}</span><span class="grow" style="flex:1;min-width:0"><b style="display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(m.name || m.id)}</b><span class="muted">${esc(m.provider || "")}${m.vision ? " · бачить картинки" : ""}</span></span><span class="mult ${x === 0 ? "free" : x === 5 ? "x5" : ""}">×${x}</span></button>`; }).join("");
    $$("[data-m]", ml).forEach((b) => b.addEventListener("click", () => { Models.choose(b.dataset.m); paintModels(); toast("Модель: " + Models.name(b.dataset.m)); }));
  }
  function connectProv(p) {
    modal("Підключити " + (p.name || p.id), `<label class="muted" for="pk">${p.key_required === false ? "Ключ потрібен лише для тунелю ноута" : "API-ключ"}</label><input class="field" id="pk" type="password" autocomplete="off" placeholder="${p.id === "qwen" ? "sk-skynet-…" : "вставь ключ"}">
      ${p.id === "qwen" ? `<label class="muted" for="pu">Адреса</label><input class="field" id="pu" value="${esc(p.base_url || "http://127.0.0.1:8080/v1")}">
      <div class="muted" style="font-size:12.5px;line-height:1.45">На ноуті, де працює Qwen: адреса <b>http://127.0.0.1:8080/v1</b>, ключ не потрібен.<br>З іншого ПК: адреса з ноута (ярлик провайдера або <b>keys.py url</b>, з /v1 в кінці) і ключ <b>sk-skynet-…</b> з ярлика «Skynet - новий ключ».</div>` : ""}
      <div class="muted">Ключ зберігається тільки на цьому ПК.</div><button class="btn dark" id="pgo">Перевірити й підключити</button>`, (m, close) => {
      $("#pgo", m).addEventListener("click", async (e) => {
        const body = { api_key: $("#pk", m).value.trim() }; if ($("#pu", m)) body.base_url = $("#pu", m).value.trim();
        e.target.disabled = true; e.target.textContent = "Перевіряю…";
        try { await api("/providers/" + encodeURIComponent(p.id), { method: "PUT", body: JSON.stringify(body) }); close(); toast("Підключено"); await Models.load(); go("models"); }
        catch (err) { toast(err.message); e.target.disabled = false; e.target.textContent = "Перевірити й підключити"; }
      });
    });
  }

})();
