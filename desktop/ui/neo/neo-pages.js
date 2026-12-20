/* Скайнет · необруталізм: Головна, Чат, Задачі, Екран і миша, Протоколи, Моделі й токени, Доступи. */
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
    view.innerHTML = `
      <div class="hello">
        <section class="card" style="position:relative;overflow:hidden">
          <h2 class="hi">${hi}, ${esc(Profile.s.name)}!</h2>
          <div class="muted" style="font-size:15px">Скажи або напиши, що зробити. Я покажу кожен крок.</div>
          <form class="ask" id="ask">
            <label class="sr" for="askIn">Що зробити</label>
            <input class="field" id="askIn" placeholder="Напр.: відкрий YouTube і знайди лофі" autocomplete="off">
            <button class="btn dark" type="submit">${icon("send")}<span class="hide-m">Поїхали</span></button>
          </form>
          <div class="row" style="margin-top:12px;flex-wrap:wrap;gap:8px">
            ${["Що ти вмієш?", "Запусти робочий протокол"].map((t) => `<button class="chip" data-q="${esc(t)}">${esc(t)}</button>`).join("")}
          </div>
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
      <div class="board" id="board">
        <span class="board-hint">Тягни, крути, розтягуй</span>
        <div class="board-tools"><a class="btn sm" href="#look">${icon("wand")}Віджети</a><button class="btn sm" id="tidy">Впорядкувати</button></div>
      </div>`;
    const ask = $("#ask", view);
    ask.addEventListener("submit", (e) => { e.preventDefault(); const t = $("#askIn", view).value.trim(); if (t) { Neo.Chat.pending = t; go("chat"); } });
    $$("[data-q]", view).forEach((b) => b.addEventListener("click", () => { Neo.Chat.pending = b.dataset.q; go("chat"); }));
    setupDial(view);
    buildBoard($("#board", view));
  };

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

  function buildBoard(board) {
    const saved = LS.get("board", {});
    const notes = [
      { id: "today", title: "Сьогодні", ico: "tasks", bg: "var(--butter)" },
      { id: "wallet", title: "Токени", ico: "coin", bg: "var(--lilac)" },
      { id: "protos", title: "Протоколи", ico: "proto", bg: "var(--mint)" },
      { id: "status", title: "Агент", ico: "brain", bg: "var(--sky)" },
      { id: "pro", title: "Скайнет Pro", ico: "crown", bg: "var(--pink)" },
    ];
    notes.filter((n) => Neo.Look.s.widgets[n.id]).forEach((n) => {
      const g = { ...NOTE_DEF[n.id], ...(saved[n.id] || {}) };
      const el = document.createElement("article");
      el.className = "note"; el.dataset.id = n.id;
      el.style.cssText = `left:${g.x}px;top:${g.y}px;width:${g.w}px;min-height:${g.h}px;transform:rotate(${g.r}deg)`;
      el.innerHTML = `<div class="note-h" style="background:${n.bg};border:2px solid var(--line)"><span class="ic-box" style="width:30px;height:30px;border-width:2px;background:#fff">${icon(n.ico)}</span><b>${esc(n.title)}</b><span class="grip">${icon("grip")}</span></div>
        <div class="note-body" data-body></div>
        <button class="rot" aria-label="Повернути" data-drag>${icon("rotate")}</button><button class="rsz" aria-label="Змінити розмір" data-drag>${icon("resize")}</button>`;
      board.appendChild(el);
      fillNote(n.id, $("[data-body]", el));
      const store = () => { const s = LS.get("board", {}); s[n.id] = g; LS.set("board", s); };
      const mobile = () => matchMedia("(max-width:760px)").matches;
      let base;
      drag(el, { handle: $(".note-h", el),
        onStart() { if (mobile()) return false; base = { x: g.x, y: g.y }; el.classList.add("drag"); board.appendChild(el); },
        onMove(e, s) { g.x = Math.max(-20, base.x + s.dx); g.y = Math.max(-10, base.y + s.dy); el.style.left = g.x + "px"; el.style.top = g.y + "px"; },
        onEnd() { el.classList.remove("drag"); store(); } });
      let cx, cy, a0, r0;
      drag(el, { handle: $(".rot", el),
        onStart(e) { const r = el.getBoundingClientRect(); cx = r.left + r.width / 2; cy = r.top + r.height / 2; a0 = Math.atan2(e.clientY - cy, e.clientX - cx); r0 = g.r; el.classList.add("drag"); },
        onMove(e) { g.r = Math.max(-25, Math.min(25, r0 + (Math.atan2(e.clientY - cy, e.clientX - cx) - a0) * 180 / Math.PI)); el.style.transform = `rotate(${g.r}deg)`; },
        onEnd() { el.classList.remove("drag"); store(); } });
      let w0, h0;
      drag(el, { handle: $(".rsz", el),
        onStart() { w0 = g.w; h0 = el.offsetHeight; el.classList.add("drag"); },
        onMove(e, s) { g.w = Math.max(200, Math.min(520, w0 + s.dx)); g.h = Math.max(130, Math.min(420, h0 + s.dy)); el.style.width = g.w + "px"; el.style.minHeight = g.h + "px"; },
        onEnd() { el.classList.remove("drag"); store(); } });
    });
    if (!$(".note", board)) board.insertAdjacentHTML("beforeend", `<div class="empty" style="margin:40px">Дошка порожня. Увімкни віджети в Налаштуваннях.</div>`);
    const fit = () => { const h = Math.max(260, ...$$(".note", board).map((n) => n.offsetTop + n.offsetHeight + 30)); board.style.minHeight = h + "px"; };
    fit();
    $("#tidy").addEventListener("click", () => { LS.set("board", {}); render.home($("#view")); toast("Дошку впорядковано"); });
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
      body.innerHTML = list.length ? list.map((t) => `<div class="row" style="gap:8px"><span class="chk" style="width:20px;height:20px;border-width:2px;border-radius:6px"></span><span style="font-weight:750;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(t.title)}</span>${t.schedule.time ? `<span class="muted" style="margin-left:auto">${esc(t.schedule.time)}</span>` : ""}</div>`).join("") + `<a class="btn sm" href="#tasks" style="margin-top:auto;align-self:flex-start">Усі задачі</a>`
        : `<div class="muted">На сьогодні пусто. Час для Chill?</div><a class="btn sm" href="#tasks" style="margin-top:auto;align-self:flex-start">${icon("plus")}Додати</a>`;
    } else if (id === "protos") {
      const list = (await Protos.load()).slice(0, 3);
      body.innerHTML = list.length ? list.map((p) => `<button class="li" style="padding:8px 10px;text-align:left" data-run="${esc(p.id)}">${icon("play")}<span class="grow" style="font-weight:800;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(p.name)}</span></button>`).join("")
        : `<div class="muted">Ще немає протоколів.</div>`;
      $$("[data-run]", body).forEach((b) => b.addEventListener("click", () => Protos.run(b.dataset.run)));
    }
  }

  /* ================= ЧАТ ================= */
  const Chat = Neo.Chat = { msgs: LS.get("chat", []), pending: "", busy: false };
  Chat.save = () => LS.set("chat", Chat.msgs.slice(-60).map((m) => ({ ...m, steps: (m.steps || []).slice(-8), approval: null })));
  Neo.activity = LS.get("activity", []);
  function logActivity(text, ok) { Neo.activity.unshift({ at: Date.now(), text, ok }); Neo.activity = Neo.activity.slice(0, 40); LS.set("activity", Neo.activity); }

  render.chat = (view) => {
    view.innerHTML = `<section class="card chat">
      <div class="msgs" id="msgs" aria-live="polite"></div>
      <form class="composer" id="comp">
        <button type="button" class="btn ico m mic" id="mic" aria-label="Голос">${icon("mic")}</button>
        <label class="sr" for="draft">Повідомлення</label>
        <textarea class="field" id="draft" rows="1" placeholder="Напиши або скажи, що зробити…"></textarea>
        <button class="btn dark" type="submit" id="sendBtn">${icon("send")}<span class="hide-m">Надіслати</span></button>
      </form></section>`;
    view.style.overflow = "hidden";
    const ta = $("#draft", view);
    const grow = () => { ta.style.height = "auto"; ta.style.height = Math.min(160, ta.scrollHeight) + "px"; };
    ta.addEventListener("input", grow);
    ta.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); $("#comp", view).requestSubmit(); } });
    $("#comp", view).addEventListener("submit", (e) => { e.preventDefault(); if (Chat.busy) { Neo.stopAgent(); return; } const t = ta.value.trim(); if (!t) return; ta.value = ""; grow(); send(t); });
    $("#mic", view).addEventListener("click", () => voice($("#mic", view), ta));
    paintChat();
    if (Chat.pending) { const t = Chat.pending; Chat.pending = ""; send(t); } else ta.focus();
    return () => { view.style.overflow = ""; };
  };

  function paintChat() {
    const box = $("#msgs"); if (!box) return;
    const btn = $("#sendBtn"); if (btn) btn.innerHTML = Chat.busy ? `${icon("stop")}<span class="hide-m">Стоп</span>` : `${icon("send")}<span class="hide-m">Надіслати</span>`;
    if (btn) btn.className = Chat.busy ? "btn r" : "btn dark";
    if (!Chat.msgs.length) {
      box.innerHTML = `<div class="chat-empty"><span class="logo-mark">S</span><h2 style="font-size:22px">Чим допомогти?</h2><div class="muted">Я можу шукати в інтернеті, керувати ПК, робити презентації й таблиці.</div>
        <div class="suggest">${["Що ти вмієш?", "Відкрий YouTube і знайди лофі", "Зроби таблицю витрат", "Знайди сеанси в кіно сьогодні"].map((t) => `<button class="chip" data-s="${esc(t)}">${esc(t)}</button>`).join("")}</div></div>`;
      $$("[data-s]", box).forEach((b) => b.addEventListener("click", () => send(b.dataset.s)));
      return;
    }
    const nearBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 80;
    box.innerHTML = Chat.msgs.map((m, i) => {
      const steps = (m.steps || []).length ? `<div class="steps">${m.steps.map((s) => `<span class="step ${s.done ? "done" : ""}">${icon(s.done ? "check" : "bolt")}${esc(s.label)}</span>`).join("")}</div>` : "";
      const ap = m.approval ? `<div class="approve ${m.approval.hot ? "hot" : ""}"><b>${icon(m.approval.hot ? "card" : "shield")} Дозволити: ${esc(m.approval.label)}?</b>${m.approval.hot ? '<span class="muted">Гроші, надсилання чи видалення: завжди питаю тебе.</span>' : ""}
        <div class="row"><button class="btn sm m" data-ap="${i}" data-ok="1">${icon("check")}Так</button><button class="btn sm p" data-ap="${i}" data-ok="0">${icon("x")}Ні</button></div></div>` : "";
      const body = m.text ? `<div class="bub">${esc(m.text)}</div>` : (m.role === "ai" && Chat.busy && i === Chat.msgs.length - 1 ? `<div class="typing"><i></i><i></i><i></i></div>` : "");
      const meta = m.role === "ai" && (m.cost != null || m.model) ? `<div class="meta">${m.model ? `<span>${esc(Models.name(m.model))}</span>` : ""}${m.cost != null ? `<span>${m.cost ? "−" + m.cost + " ток." : "безкоштовно"}</span>` : ""}</div>` : "";
      return `<div class="msg ${m.role}">${m.status ? `<span class="muted">${esc(m.status)}</span>` : ""}${steps}${body}${ap}${meta}</div>`;
    }).join("");
    $$("[data-ap]", box).forEach((b) => b.addEventListener("click", () => answerApproval(+b.dataset.ap, b.dataset.ok === "1")));
    if (nearBottom || Chat.busy) box.scrollTop = box.scrollHeight;
  }
  let paintT = 0;
  const paintSoon = () => { if (!paintT) paintT = requestAnimationFrame(() => { paintT = 0; paintChat(); }); };

  async function answerApproval(i, ok) {
    const m = Chat.msgs[i]; if (!m || !m.approval) return;
    const a = m.approval; m.approval = null; paintChat();
    try { await api(`/runs/${a.run}/approvals/${a.id}`, { method: "POST", body: JSON.stringify({ approved: ok, remember: false }) }); } catch (e) { toast(e.message); }
  }

  async function send(text) {
    if (Chat.busy) return;
    const model = Models.current();
    Chat.msgs.push({ role: "me", text });
    const ai = { role: "ai", text: "", steps: [], model };
    Chat.msgs.push(ai); Chat.busy = true; paintChat();
    if (!(await Neo.ready)) {
      await new Promise((r) => setTimeout(r, 500));
      ai.text = demoReply(text); ai.cost = Wallet.spend(Wallet.cost(text.length + ai.text.length, "demo"), "Чат (демо)");
      Chat.busy = false; Chat.save(); paintChat(); return;
    }
    const history = Chat.msgs.slice(0, -1).filter((m) => m.text).slice(-30).map((m) => ({ role: m.role === "me" ? "user" : "assistant", content: m.text }));
    if (!model) { ai.role = "ai err"; ai.text = "Спершу підключи модель у розділі «Моделі й токени»."; ai.cost = 0; Chat.busy = false; Chat.save(); paintChat(); return; }
    const body = { model, messages: history, tools: true };
    let runId = null;
    try {
      const run = await api("/runs", { method: "POST", body: JSON.stringify(body) });
      runId = run.id; Neo.run = runId; Neo.paintStop();
      for await (const ev of events(runId)) {
        const d = ev.data || {};
        if (ev.type === "message.delta") { ai.text += d.text || ""; ai.status = ""; paintSoon(); }
        else if (ev.type === "tool.started") { ai.steps.push({ label: d.label || "дія", done: false }); ai.status = ""; logActivity(d.label || "дія", null); paintSoon(); }
        else if (ev.type === "tool.finished") { const s = [...ai.steps].reverse().find((x) => !x.done && x.label === d.label) || [...ai.steps].reverse().find((x) => !x.done); if (s) s.done = true; else ai.steps.push({ label: d.label, done: true }); if (Neo.activity[0]) Neo.activity[0].ok = d.ok !== false; LS.set("activity", Neo.activity); paintSoon(); }
        else if (ev.type === "agent.status") { ai.status = d.label || ""; paintSoon(); }
        else if (ev.type === "approval.requested") { ai.approval = { id: d.id, run: runId, label: d.label || d.tool || "дія", hot: !!d.always_confirm || d.risk === "high" || d.risk === "critical" }; paintChat(); }
        else if (ev.type === "approval.resolved") { if (ai.approval && ai.approval.id === d.id) { ai.approval = null; paintSoon(); } }
        else if (ev.type === "error") { ai.err = d.message; }
        else if (ev.type === "run.status") {
          if (d.status === "failed") throw new Error(ai.err || (d.error && d.error.message) || "Модель не відповіла");
          if (d.status === "cancelled") { ai.text = ai.text || "Зупинено."; break; }
          if (d.status === "completed") break;
        }
      }
      if (!ai.text) ai.text = ai.err || "Готово.";
    } catch (e) {
      ai.role = "ai err"; ai.text = (ai.text ? ai.text + "\n\n" : "") + "Помилка: " + e.message;
    } finally {
      ai.status = ""; ai.approval = null;
      ai.cost = ai.role === "ai err" ? 0 : Wallet.spend(Wallet.cost(history.reduce((n, m) => n + m.content.length, 0) / 4 + ai.text.length, model), "Чат · " + Models.name(model));
      Chat.busy = false; Neo.run = null; Neo.paintStop(); Chat.save(); paintChat();
    }
  }
  addEventListener("neo-stop", () => { if (Chat.busy) { const ai = Chat.msgs[Chat.msgs.length - 1]; if (ai) ai.status = "Зупиняю…"; paintSoon(); } });

  function demoReply(t) {
    const s = t.toLowerCase();
    if (s.includes("вмієш")) return "Шукаю в інтернеті, відкриваю сайти й програми, керую мишею та клавіатурою, роблю презентації й таблиці, ставлю нагадування і запускаю твої протоколи.\n\nЗараз це демо без ядра: запусти Скайнет на ПК, і я зроблю все по-справжньому.";
    if (s.includes("кіно") || s.includes("сеанс")) return "Знайшов би сеанси поруч і дав вибрати час. Без ядра це лише демо.";
    return "Зрозумів. Ядро зараз не запущене, тому це демо-відповідь. Запусти Скайнет на ПК, і я зроблю це по-справжньому.";
  }

  /* голос: запис у браузері → /voice/transcribe (Whisper або Groq у ядрі) */
  let rec = null;
  async function voice(btn, ta) {
    if (rec) { rec.stop(); return; }
    if (!B.online) { toast("Голос працює, коли ядро на зв'язку"); return; }
    let stream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch (_) { toast("Немає доступу до мікрофона"); return; }
    const chunks = []; rec = new MediaRecorder(stream);
    rec.ondataavailable = (e) => chunks.push(e.data);
    rec.onstop = async () => {
      stream.getTracks().forEach((t) => t.stop()); rec = null; btn.classList.remove("rec");
      const blob = new Blob(chunks, { type: chunks[0] ? chunks[0].type : "audio/webm" });
      try { const r = await fetch(B.url + "/voice/transcribe?language=uk", { method: "POST", body: blob, headers: { Authorization: "Bearer " + B.token } }); const j = await r.json(); if (j && j.text) { ta.value = j.text; ta.dispatchEvent(new Event("input")); ta.focus(); } else toast("Не розчув"); } catch (_) { toast("Не вдалося розпізнати"); }
    };
    rec.start(); btn.classList.add("rec"); toast("Слухаю… натисни ще раз, щоб завершити");
  }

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
    async del(id) {
      try { await api("/tasks/" + encodeURIComponent(id), { method: "DELETE" }); }
      catch (e) { if (B.online) throw e; LS.set("demoTasks", this.demo().filter((t) => t.id !== id)); }
    },
  };

  render.tasks = (view) => {
    view.innerHTML = `<form class="addtask" id="addT">
        <label class="sr" for="tTitle">Нова задача</label><input class="field" id="tTitle" placeholder="Нова задача…" required maxlength="300">
        <label class="sr" for="tDate">Дата</label><input class="field" id="tDate" type="date" value="${today()}">
        <label class="sr" for="tTime">Час</label><input class="field" id="tTime" type="time">
        <button class="btn y" type="submit">${icon("plus")}Додати</button>
      </form>
      <div class="kanban" id="kb"></div>
      <p class="muted" style="margin-top:14px">Тягни картку в «Готово». +2 токени за кожну.</p>`;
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
      { id: "now", title: "Сьогодні", bg: "var(--butter)", items: list.filter((t) => !t.done && t.schedule.start <= today()) },
      { id: "later", title: "Пізніше", bg: "var(--sky)", items: list.filter((t) => !t.done && t.schedule.start > today()) },
      { id: "done", title: "Готово", bg: "var(--mint)", items: list.filter((t) => t.done) },
    ];
    kb.innerHTML = lanes.map((l) => `<section class="lane" data-lane="${l.id}"><div class="lane-h"><span class="ic-box" style="width:30px;height:30px;border-width:2px;background:${l.bg}">${icon(l.id === "done" ? "check" : l.id === "now" ? "clock" : "tasks")}</span>${l.title}<span class="n">${l.items.length}</span></div>
      ${l.items.map((t) => `<div class="task ${t.done ? "done" : ""}" data-id="${esc(t.id)}"><button class="chk" role="checkbox" aria-checked="${t.done}" aria-label="Виконано" data-chk>${t.done ? icon("check") : ""}</button>
        <div class="grow"><b>${esc(t.title)}</b><span class="muted">${t.schedule.start === today() ? "сьогодні" : t.schedule.start > "2090" ? "колись" : esc(t.schedule.start)}${t.schedule.time ? " · " + esc(t.schedule.time) : ""}</span></div>
        <button class="x" aria-label="Видалити" data-del>${icon("trash")}</button></div>`).join("") || `<div class="empty">Порожньо</div>`}</section>`).join("");
    $$(".task", kb).forEach((el) => {
      const id = el.dataset.id, t = list.find((x) => x.id === id);
      $("[data-chk]", el).addEventListener("click", async () => { try { await Tasks.setDone(id, !t.done); paintKanban(); } catch (e) { toast(e.message); } });
      $("[data-del]", el).addEventListener("click", async () => { try { await Tasks.del(id); paintKanban(); } catch (e) { toast(e.message); } });
      let ghost = null, over = null;
      drag(el, {
        onStart(e) { const r = el.getBoundingClientRect(); ghost = el.cloneNode(true); ghost.classList.add("task-float"); ghost.style.width = r.width + "px"; ghost.style.left = r.left + "px"; ghost.style.top = r.top + "px"; document.body.appendChild(ghost); el.classList.add("ghost"); ghost._r = r; },
        onMove(e, s) { ghost.style.left = ghost._r.left + s.dx + "px"; ghost.style.top = ghost._r.top + s.dy + "px"; const lane = document.elementFromPoint(e.clientX, e.clientY); const l = lane && lane.closest("[data-lane]"); if (over !== l) { over && over.classList.remove("over"); over = l; over && over.classList.add("over"); } },
        async onEnd(e, s) { ghost.remove(); el.classList.remove("ghost"); over && over.classList.remove("over"); if (Math.abs(s.dx) + Math.abs(s.dy) < 6 || !over) return; const toDone = over.dataset.lane === "done"; if (toDone !== !!t.done) { try { await Tasks.setDone(id, toDone); if (toDone) toast("Готово! +2 токени"); } catch (err) { toast(err.message); } } paintKanban(); },
      });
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
  const PCOL = ["var(--butter)", "var(--lilac)", "var(--mint)", "var(--sky)", "var(--peach)", "var(--pink)"];
  render.protocols = async (view) => {
    view.innerHTML = `<div class="row" style="margin-bottom:16px;flex-wrap:wrap"><div class="muted grow" style="flex:1;min-width:220px;font-size:14px">Протоколи: твої ланцюжки дій без ШІ. Безкоштовно і миттєво. Запуск кнопкою, фразою або клавішею.</div>
      <a class="btn y" href="../index.html?classic=1#nodes">${icon("plus")}Новий протокол</a></div><div class="grid g3" id="pg"><div class="empty">Завантажую…</div></div>`;
    const list = await Protos.load();
    const pg = $("#pg"); if (!pg) return;
    pg.innerHTML = list.length ? list.map((p, i) => `<article class="card proto ${p.running ? "running" : ""}" style="transform:rotate(${[-1, .8, -.5, 1.2][i % 4]}deg)">
      <div class="top-row"><span class="ic-box" style="background:${PCOL[i % PCOL.length]}">${icon(["bolt", "proto", "star", "wand"][i % 4])}</span><h3>${esc(p.name)}</h3>${p.running ? '<span class="badge" style="background:#fff">іде</span>' : ""}</div>
      ${p.description ? `<div class="muted">${esc(p.description)}</div>` : ""}
      <div class="steps-mini">${(p.nodes || []).filter((n) => n.name || n.type).slice(0, 5).map((n) => `<span class="chip" style="height:26px;font-size:12px">${esc(n.name || String(n.type).replace(/^tool:/, ""))}</span>`).join("")}</div>
      ${(p.triggers && p.triggers.phrases && p.triggers.phrases[0]) ? `<div class="say">«${esc(p.triggers.phrases[0])}»</div>` : ""}
      <div class="act"><button class="btn sm dark" data-run="${esc(p.id)}">${icon("play")}Запустити</button>${(p.triggers && p.triggers.hotkeys && p.triggers.hotkeys[0]) ? `<span class="kbd" style="align-self:center">${esc(p.triggers.hotkeys[0])}</span>` : ""}</div>
    </article>`).join("") : `<div class="empty" style="grid-column:1/-1">Ще немає протоколів. Створи перший: наприклад «Робота» відкриє всі робочі програми.</div>`;
    $$("[data-run]", pg).forEach((b) => b.addEventListener("click", () => Protos.run(b.dataset.run)));
  };

  /* ================= НАЛАШТУВАННЯ ================= */
  const TABS = [["look", "Вигляд", "wand"], ["models", "Моделі", "models"], ["access", "Доступи", "access"], ["screen", "Екран і миша", "screen"]];
  render.settings = (view) => {
    const tab = Neo.setTab || LS.get("setTab", "look"); Neo.setTab = null; LS.set("setTab", tab);
    view.innerHTML = `<div class="tabs" role="tablist">${TABS.map(([id, l, ic]) => `<button class="opt" role="tab" aria-pressed="${id === tab}" data-tab="${id}">${l}</button>`).join("")}</div><div id="tabBody"></div>`;
    $$("[data-tab]", view).forEach((b) => b.addEventListener("click", () => { Neo.setTab = b.dataset.tab; render.settings(view); }));
    const body = $("#tabBody", view);
    return (render[tab] || render.look)(body);
  };

  const SW = { accent: ["#FFF1A8", "#C8F0DA", "#FFC8E1", "#BFE3FF", "#FFD6C2", "#D9CCFF", "#B8F06A", "#FFB86B"], bg: ["#EEF0FF", "#FFF6E6", "#E8F8EF", "#FFEFF5", "#EAF5FF", "#F3F3F3"] };
  const PRESETS = [
    { name: "Лимонад", accent: "#FFF1A8", accent2: "#D9CCFF", bg: "#EEF0FF", pattern: "dots", theme: "light", corners: "round", shadow: "hard" },
    { name: "Бабл-гам", accent: "#FFC8E1", accent2: "#BFE3FF", bg: "#FFEFF5", pattern: "blobs", theme: "light", corners: "round", shadow: "big" },
    { name: "Мʼята", accent: "#C8F0DA", accent2: "#FFD6C2", bg: "#E8F8EF", pattern: "grid", theme: "light", corners: "sharp", shadow: "hard" },
    { name: "Ніч", accent: "#B8F06A", accent2: "#D9CCFF", bg: "#EEF0FF", pattern: "dots", theme: "dark", corners: "round", shadow: "hard" },
    { name: "Тиша", accent: "#FFD6C2", accent2: "#FFF1A8", bg: "#F3F3F3", pattern: "plain", theme: "light", corners: "round", shadow: "none" },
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
        <div class="set-row"><b>Візерунок</b>${opts("pattern", [["dots", "Крапки"], ["grid", "Клітинка"], ["stripes", "Смужки"], ["blobs", "Плями"], ["plain", "Чисте"]])}</div>
        <div class="set-row"><b>Розмір</b>${opts("size", [["0.9", "Менший"], ["1", "Звичайний"], ["1.1", "Більший"]])}</div>
        <div class="set-row"><b>Кути</b>${opts("corners", [["round", "Круглі"], ["sharp", "Гострі"]])}</div>
        <div class="set-row"><b>Тіні</b>${opts("shadow", [["hard", "Різкі"], ["big", "Великі"], ["none", "Без"]])}</div>
        <div class="set-row"><b>Рамки</b>${opts("border", [["bold", "Товсті"], ["thin", "Тонкі"]])}</div>
      </section>
      <div class="col" style="gap:16px">
        <section class="card set-sec"><h2>${icon("home")}Головна</h2>
          ${tg("Кільце режимів", s.dial, 'data-dial')}
          ${[["today", "Сьогодні"], ["protos", "Протоколи"], ["wallet", "Токени"], ["status", "Агент"], ["pro", "Скайнет Pro"]].map(([k, t]) => tg("Віджет «" + t + "»", s.widgets[k], `data-w="${k}"`)).join("")}
        </section>
        <section class="card set-sec"><h2>${icon("grip")}Меню</h2>
          ${[["protocols", "Протоколи"], ["chill", "Chill"]].map(([k, t]) => tg("Показувати «" + t + "»", !s.hide[k], `data-h="${k}"`)).join("")}
        </section>
        <div class="row" style="flex-wrap:wrap"><button class="btn sm p" id="lookReset">Скинути вигляд</button><a class="btn sm" href="../index.html?classic=1">Класичний вигляд</a></div>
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
      ${p.id === "qwen" ? `<label class="muted" for="pu">Адреса</label><input class="field" id="pu" value="http://127.0.0.1:8080/v1">` : ""}
      <div class="muted">Ключ зберігається тільки на цьому ПК.</div><button class="btn dark" id="pgo">Перевірити й підключити</button>`, (m, close) => {
      $("#pgo", m).addEventListener("click", async (e) => {
        const body = { api_key: $("#pk", m).value.trim() }; if ($("#pu", m)) body.base_url = $("#pu", m).value.trim();
        e.target.disabled = true; e.target.textContent = "Перевіряю…";
        try { await api("/providers/" + encodeURIComponent(p.id), { method: "PUT", body: JSON.stringify(body) }); close(); toast("Підключено"); await Models.load(); go("models"); }
        catch (err) { toast(err.message); e.target.disabled = false; e.target.textContent = "Перевірити й підключити"; }
      });
    });
  }

  /* ================= ДОСТУПИ ================= */
  render.access = async (view) => {
    const MODES = [
      { id: "ask", title: "Питати завжди", ico: "hand", bg: "var(--butter)", txt: "Перед кожною дією на ПК питаю дозволу." },
      { id: "smart", title: "Розумно", ico: "brain", bg: "var(--lilac)", txt: "Прості дії роблю сам, ризиковані питаю." },
      { id: "trusted", title: "Довіряю", ico: "star", bg: "var(--mint)", txt: "На час і для вибраних речей: без питань." },
    ];
    view.innerHTML = `<div class="grid g3" id="modes"></div>
      <div class="grid g2" style="margin-top:16px;align-items:start">
        <section class="card"><h2>${icon("lock")}Завжди питаю</h2><div class="list">${["Оплата й покупки", "Надіслати повідомлення людям", "Видалити файли", "Вхід в акаунти"].map((t) => `<div class="li" style="background:var(--paper)"><span class="ic-box" style="background:var(--peach)">${icon("lock")}</span><b class="grow">${t}</b><span class="badge" style="background:var(--peach)">завжди</span></div>`).join("")}</div>
          <div class="muted" style="margin-top:10px">Ці правила не вимикаються навіть у режимі «Довіряю».</div></section>
        <section class="card"><h2>${icon("folder")}Папки й захист</h2><div class="list" id="fl"></div></section>
      </div>`;
    let st = { mode: "ask" };
    try { st = await api("/agent/permissions"); } catch (_) { st = { mode: LS.get("demoMode", "smart") }; }
    const paint = () => {
      const box = $("#modes"); if (!box) return;
      box.innerHTML = MODES.map((m) => `<button class="mode ${st.mode === m.id ? "on" : ""}" data-mode="${m.id}" aria-pressed="${st.mode === m.id}"><span class="ic-box" style="background:${m.bg}">${icon(m.ico)}</span><b>${m.title}</b><span class="muted">${m.txt}</span>${st.mode === m.id ? `<span class="badge on-mark" style="background:#fff">${icon("check")}зараз</span>` : ""}</button>`).join("");
      $$("[data-mode]", box).forEach((b) => b.addEventListener("click", async () => {
        const mode = b.dataset.mode;
        if (mode === "trusted" && B.online) { toast("«Довіряю» налаштовується з обмеженнями: відкриваю повну форму"); location.href = "../index.html?classic=1"; return; }
        try { st = await api("/agent/permissions", { method: "PUT", body: JSON.stringify({ mode }) }); } catch (e) { if (B.online) { toast(e.message); return; } st = { mode }; LS.set("demoMode", mode); }
        paint(); toast("Режим: " + MODES.find((x) => x.id === mode).title);
      }));
    };
    paint();
    let folders = [];
    try { const f = await api("/agent/folders"); folders = Array.isArray(f) ? f : (f && (f.folders || f.items)) || []; } catch (_) { folders = ["Документи", "Завантаження", "Робочий стіл"]; }
    const sec = LS.get("sec", { qr: true, newdev: true, mask: true });
    const fl = $("#fl"); if (!fl) return;
    fl.innerHTML = folders.slice(0, 6).map((f) => `<div class="li" style="background:var(--paper)"><span class="ic-box" style="background:var(--sky)">${icon("folder")}</span><span class="grow" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:750">${esc(typeof f === "string" ? f : f.path || f.name || JSON.stringify(f))}</span></div>`).join("")
      + [["qr", "Skynet Defense: вхід через QR"], ["newdev", "Сповіщати про нові пристрої"], ["mask", "Зафарбовувати секрети на скріншотах"]].map(([k, t]) => `<div class="li"><b class="grow">${t}</b><button class="toggle" aria-pressed="${!!sec[k]}" aria-label="${t}" data-sec="${k}"></button></div>`).join("");
    $$("[data-sec]", fl).forEach((b) => b.addEventListener("click", () => { const k = b.dataset.sec; if (k === "mask" && sec.mask) { toast("Секрети ховаються завжди: це не вимикається"); return; } sec[k] = !sec[k]; LS.set("sec", sec); b.setAttribute("aria-pressed", sec[k]); }));
  };
})();
