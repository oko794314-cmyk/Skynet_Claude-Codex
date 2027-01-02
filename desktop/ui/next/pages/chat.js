"use strict";
/* Чат: відповідь агента без велетенської бульбашки, видно «думаю» й кроки, є «Зупинити», дії просять дозволу.
   У прототипі агент удаваний; під час перенесення тут стануть справжні запити. */
(() => {
  const { $, esc, uid, icon, S, save, confirmBox, pages } = SK;
  let run = null; // одна відповідь за раз; живе й тоді, коли ти пішов з чату
  const md = (s) => esc(s).replace(/`([^`]+)`/g, "<code>$1</code>").replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>").replace(/(^|\n)- ([^\n]+)/g, "$1<ul><li>$2</li></ul>").replace(/<\/ul>\n?<ul>/g, "").replace(/\n/g, "<br>").replace(/<br>(<ul>)|(<\/ul>)<br>/g, "$1$2");
  const reply = (q) => {
    const t = q.toLowerCase();
    if (/відкрий|запусти/.test(t)) return { ask: q.replace(/^\S+\s*/, "") || "програму", text: "Відкрив. Якщо треба, можу одразу розставити вікна." };
    if (/вмієш/.test(t)) return { text: "Ось що вмію:\n- відкривати програми й сайти\n- записувати нотатки й справи\n- збирати команди з блоків\n- пояснювати, що на екрані" };
    if (/погод/.test(t)) return { steps: ["Дивлюсь прогноз"], text: "Зараз **8°**, хмарно. Увечері можливий дощ, тож візьми куртку." };
    if (/день|справ/.test(t)) return { steps: ["Читаю твої справи"], text: S.tasks.filter((x) => !x.done).length ? "На сьогодні лишилось:\n" + S.tasks.filter((x) => !x.done).map((x) => "- " + x.t).join("\n") : "Усе зроблено. Вечір твій." };
    return { steps: ["Обдумую запит"], text: "Це прототип дизайну, тому відповідаю заготовкою. У справжній програмі тут буде відповідь моделі." };
  };
  const cur = () => S.chats.find((c) => c.id === S.chat);
  let paint = () => {};
  function send(text) {
    text = text.trim(); if (!text || run) return;
    let c = cur();
    if (!c) { c = { id: uid(), t: text.slice(0, 40), msgs: [] }; S.chats.unshift(c); S.chat = c.id; }
    c.msgs.push({ r: "u", t: text });
    const r = reply(text), msg = { r: "a", t: "", steps: [], state: "think" };
    c.msgs.push(msg); save();
    run = { chat: c, msg, timers: [] };
    const later = (ms, fn) => run.timers.push(setTimeout(fn, ms));
    const stream = () => { msg.state = "write"; const words = r.text.split(/(?<=\s)/); let i = 0; const next = () => { msg.t += words[i++]; paint(true); if (i < words.length) later(35, next); else done(); }; next(); };
    const work = () => { const steps = r.steps || []; let i = 0; const next = () => { if (i < steps.length) { msg.steps.push(steps[i++]); paint(); later(600, next); } else stream(); }; next(); };
    if (r.ask) later(500, () => { msg.state = "ask"; msg.ask = r.ask; run.allow = () => { msg.state = "think"; msg.steps.push("Відкриваю " + msg.ask); paint(); later(600, stream); }; run.deny = () => { msg.t = "Добре, не відкриваю."; done(); }; paint(); });
    else later(600, work);
    paint();
  }
  function done(note) {
    if (!run) return;
    run.timers.forEach(clearTimeout); const m = run.msg; m.state = note || ""; delete m.ask; run = null; save(); paint();
  }
  // якщо програму закрили посеред відповіді, повідомлення не має висіти «думаю» вічно
  S.chats.forEach((c) => c.msgs.forEach((m) => { if (["think", "write", "ask"].includes(m.state)) m.state = "stop"; }));

  const bubble = (m, last) => m.r === "u" ? `<div class="msg u ${last ? "new" : ""}">${esc(m.t)}</div>` : `<div class="msg a"><span class="orb"></span><div class="body">
    ${m.steps.map((s) => `<span class="mut sm">✓ ${esc(s)}</span>`).join("")}
    ${m.state === "think" ? '<span class="think"><i></i><i></i><i></i>думаю</span>' : ""}
    ${m.state === "ask" ? `<div class="card"><b>Відкрити ${esc(m.ask)}?</b><p class="mut sm">Агент питає, перш ніж щось робити.</p><div class="row" style="margin-top:10px"><button class="btn p" data-allow>Дозволити</button><button class="btn" data-deny>Ні</button></div></div>` : ""}
    ${m.t ? `<div>${md(m.t)}</div>` : ""}${m.state === "stop" ? '<span class="mut sm">Зупинено</span>' : ""}</div></div>`;

  pages.chat = { title: "Чат", icon: "chat", mount(el, ctx) {
    el.classList.add("full", "chatp");
    el.innerHTML = `<div class="chat"><div class="chats"></div><div class="talk"><header><button class="ib" data-list aria-label="Список чатів">${icon("list")}</button><b class="grow ell" data-title></b><button class="btn" data-new>${icon("plus")}Новий чат</button></header>
      <div class="msgs"><div class="col"></div></div><div class="compose"><div class="box"><textarea rows="1" placeholder="Напиши повідомлення" aria-label="Повідомлення" maxlength="4000"></textarea><button class="btn p" data-send></button></div></div></div></div>`;
    const col = $(".col", el), box = $(".msgs", el), ta = $("textarea", el), wrap = $(".chat", el);
    const sendBtn = () => { const b = $("[data-send]", el); b.innerHTML = icon(run ? "stop" : "send"); b.title = run ? "Зупинити" : "Надіслати"; b.setAttribute("aria-label", b.title); };
    const list = () => { $(".chats", el).innerHTML = `<b style="padding:0 11px 8px">Чати</b>` + (S.chats.map((c) => `<div class="c ${c.id === S.chat ? "on" : ""}" data-c="${c.id}" tabindex="0"><span class="grow ell">${esc(c.t)}</span><button class="ib" data-rm="${c.id}" aria-label="Видалити чат">${icon("trash")}</button></div>`).join("") || '<p class="mut sm" style="padding:0 11px">Тут з\'являться твої розмови.</p>'); $("[data-title]", el).textContent = cur() ? cur().t : "Новий чат"; };
    const starts = [["Що вмієш?", "Покажу на прикладах"], ["Яка зараз погода?", "Прогноз на сьогодні"], ["Відкрий Chrome", "Будь-яку програму на ім'я"], ["Підсумуй мій день", "Справи коротко"]];
    const msgs = () => {
      const c = cur();
      col.innerHTML = c && c.msgs.length ? c.msgs.map((m, i) => bubble(m, i === c.msgs.length - 2)).join("") : `<div class="empty"><h2>Чим займемось?</h2><p class="mut">Напиши або вибери, з чого почати.</p><div class="starts">${starts.map(([a, b]) => `<button class="card" data-q="${a}"><b>${a}</b><br><span class="mut sm">${b}</span></button>`).join("")}</div></div>`;
    };
    paint = (soft) => {
      if (!ctx.alive()) return;
      const stick = box.scrollHeight - box.scrollTop - box.clientHeight < 80;
      if (soft && run && run.chat.id === S.chat && col.lastElementChild) col.lastElementChild.outerHTML = bubble(run.msg);
      else { list(); msgs(); }
      sendBtn(); if (stick) box.scrollTop = box.scrollHeight;
    };
    const submit = () => { if (run) return; const v = ta.value; ta.value = ""; ta.style.height = ""; send(v); box.scrollTop = box.scrollHeight; };
    ta.oninput = () => { ta.style.height = "38px"; ta.style.height = Math.min(160, ta.scrollHeight) + "px"; };
    ta.onkeydown = (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); submit(); } };
    el.onclick = (e) => {
      const b = e.target.closest("button"), c = e.target.closest("[data-c]");
      if (b && "send" in b.dataset) return run ? done("stop") : submit();
      if (b && "new" in b.dataset) { S.chat = null; save(); paint(); return ta.focus(); }
      if (b && "list" in b.dataset) { if (innerWidth <= 1100) wrap.classList.toggle("list"); else wrap.classList.toggle("nolist"); return; }
      if (b && b.dataset.q) { if (run) return SK.toast("Ще відповідаю на попереднє"); return send(b.dataset.q); }
      if (b && "allow" in b.dataset) return run && run.allow && run.allow();
      if (b && "deny" in b.dataset) return run && run.deny && run.deny();
      if (b && b.dataset.rm) return confirmBox("Видалити чат?", "Розмову не вдасться повернути.", "Видалити", () => { if (run && run.chat.id === b.dataset.rm) done("stop"); S.chats = S.chats.filter((x) => x.id !== b.dataset.rm); if (S.chat === b.dataset.rm) S.chat = null; save(); paint(); });
      if (c) { S.chat = c.dataset.c; save(); paint(); box.scrollTop = box.scrollHeight; }
    };
    ctx.clean(() => { paint = () => {}; });
    paint(); box.scrollTop = box.scrollHeight; ta.focus();
    if (ctx.arg) { S.chat = null; if (run) SK.toast("Ще відповідаю на попереднє"); else send(ctx.arg); paint(); }
  } };
})();
