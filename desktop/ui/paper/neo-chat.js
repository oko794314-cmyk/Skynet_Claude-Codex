/* Скайнет · необруталізм: Чат.
   Кілька чатів (список, пошук, перейменування, видалення), розмітка відповідей з кодом,
   фото й файли (перетягни, встав або скріпка), вибір моделі, голос (запис → ядро), озвучка відповіді,
   кроки агента й запити дозволу. Усе через те саме ядро, що й у класичному вікні. */
(() => {
  "use strict";
  const { $, $$, esc, icon, LS, api, raw, events, B, Models, Wallet, toast, modal, render, go } = Neo;

  /* ---------- журнал дій (його показує «Екран і миша») ---------- */
  Neo.activity = Neo.activity || LS.get("activity", []);
  Neo.logActivity = (text, ok) => { Neo.activity.unshift({ at: Date.now(), text, ok }); Neo.activity = Neo.activity.slice(0, 40); LS.set("activity", Neo.activity); };

  /* ---------- сховище чатів ---------- */
  const uid = () => "c" + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
  const Chat = Neo.Chat = { pending: "", busy: false, list: LS.get("chats", null), cur: LS.get("chatCur", null), q: "", files: [] };

  function migrate() {
    const list = [];
    const one = LS.get("chat", null); // перша версія нового вигляду: один чат
    if (Array.isArray(one) && one.length) list.push({ id: uid(), t: titleOf(one), at: Date.now(), msgs: one });
    try { // чати класичного вікна (ST.chats у sk-desk3): переносимо, нічого не губимо
      const st = JSON.parse(localStorage.getItem("sk-desk3") || "{}");
      (st.chats || []).forEach((c) => {
        if (!c || !Array.isArray(c.msgs) || !c.msgs.length) return;
        const msgs = c.msgs.filter((m) => Array.isArray(m) && m[1]).map((m) => ({ role: m[0] === "u" ? "me" : "ai", text: String(m[1]) }));
        if (msgs.length) list.push({ id: "old-" + c.id, t: c.t || titleOf(msgs), at: c.at || 0, msgs });
      });
    } catch (_) {}
    return list;
  }
  if (!Array.isArray(Chat.list)) { Chat.list = migrate(); }
  function titleOf(msgs) { const u = msgs.find((m) => m.role === "me" && m.text); return u ? u.text.replace(/\s+/g, " ").slice(0, 40) : "Новий чат"; }
  Chat.get = () => Chat.list.find((c) => c.id === Chat.cur) || null;
  Chat.save = () => {
    Chat.list.sort((a, b) => (b.at || 0) - (a.at || 0));
    const slim = Chat.list.slice(0, 80).map((c) => ({ ...c, msgs: c.msgs.slice(-80).map((m) => ({ ...m, steps: (m.steps || []).slice(-10), approval: null, status: "" })) }));
    try { localStorage.setItem("neo.chats", JSON.stringify(slim)); }
    catch (_) { // місце скінчилося: прибираємо мініатюри фото в старих чатах
      slim.slice(10).forEach((c) => c.msgs.forEach((m) => { delete m.imgs; }));
      try { localStorage.setItem("neo.chats", JSON.stringify(slim)); } catch (_) { toast("Мало місця для історії чатів"); }
    }
    LS.set("chatCur", Chat.cur);
  };
  Chat.newChat = () => { const c = { id: uid(), t: "Новий чат", at: Date.now(), msgs: [] }; Chat.list.unshift(c); Chat.cur = c.id; Chat.save(); return c; };
  Chat.open = (id) => { if (Chat.busy) { toast("Зачекай, поки я відповім, або натисни Стоп"); return; } Chat.cur = id; Chat.save(); Chat.paint(true); };
  Chat.remove = (id) => {
    const c = Chat.list.find((x) => x.id === id); if (!c) return;
    Chat.list = Chat.list.filter((x) => x.id !== id);
    LS.set("chatTrash", [c, ...LS.get("chatTrash", [])].slice(0, 20));
    if (Chat.cur === id) Chat.cur = Chat.list[0] ? Chat.list[0].id : null;
    Chat.save(); Chat.paint(true);
    toast("Чат у кошику", { label: "Повернути", fn: () => { const t = LS.get("chatTrash", []); const i = t.findIndex((x) => x.id === id); if (i < 0) return; Chat.list.push(t.splice(i, 1)[0]); LS.set("chatTrash", t); Chat.cur = id; Chat.save(); Chat.paint(true); } });
  };

  /* ---------- розмітка: безпечна (спершу екрануємо), без сторонніх бібліотек ---------- */
  function inline(s) {
    return s
      .replace(/`([^`\n]+)`/g, (_, c) => `<code>${c}</code>`)
      .replace(/\*\*([^*\n]+)\*\*/g, "<b>$1</b>")
      .replace(/(^|[\s(])\*([^*\n]+)\*(?=[\s).,!?:;]|$)/g, "$1<i>$2</i>")
      .replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>')
      .replace(/(^|[\s(])(https?:\/\/[^\s<)]+)/g, '$1<a href="$2" target="_blank" rel="noopener">$2</a>');
  }
  function md(text) {
    const codes = [];
    let s = esc(text).replace(/```([\w+-]*)\n?([\s\S]*?)(```|$)/g, (_, lang, code) => { codes.push({ lang, code: code.replace(/\n$/, "") }); return `\u0000${codes.length - 1}\u0000`; });
    const out = []; let list = null;
    const close = () => { if (list) { out.push(`</${list}>`); list = null; } };
    s.split("\n").forEach((line) => {
      let m;
      if ((m = line.match(/^\u0000(\d+)\u0000$/))) { close(); const c = codes[+m[1]]; out.push(`<div class="code"><div class="code-h"><span>${c.lang || "код"}</span><button type="button" class="code-copy" data-copy="${m[1]}">${icon("copy")}Копіювати</button></div><pre><code>${c.code}</code></pre></div>`); return; }
      if ((m = line.match(/^(#{1,4})\s+(.*)/))) { close(); out.push(`<h4>${inline(m[2])}</h4>`); return; }
      if ((m = line.match(/^\s*[-*•]\s+(.*)/))) { if (list !== "ul") { close(); out.push("<ul>"); list = "ul"; } out.push(`<li>${inline(m[1])}</li>`); return; }
      if ((m = line.match(/^\s*\d+[.)]\s+(.*)/))) { if (list !== "ol") { close(); out.push("<ol>"); list = "ol"; } out.push(`<li>${inline(m[1])}</li>`); return; }
      if ((m = line.match(/^&gt;\s?(.*)/))) { close(); out.push(`<blockquote>${inline(m[1])}</blockquote>`); return; }
      close();
      out.push(line.trim() ? `<p>${inline(line).replace(/\u0000(\d+)\u0000/g, (_, i) => `<code>${codes[+i].code}</code>`)}</p>` : "");
    });
    close();
    return { html: out.join(""), codes };
  }

  /* ---------- вкладення ---------- */
  const TEXT_EXT = /\.(txt|md|csv|json|js|ts|py|html|css|xml|yml|yaml|ini|log|bat|ps1|sh|c|cpp|h|java|rs|go|sql)$/i;
  const fsize = (n) => n < 1024 ? n + " Б" : n < 1048576 ? Math.round(n / 1024) + " КБ" : (n / 1048576).toFixed(1) + " МБ";
  function shrink(file, max, q) { // фото → JPEG потрібного розміру (менше токенів і місця)
    return new Promise((res) => {
      const url = URL.createObjectURL(file), im = new Image();
      im.onload = () => { const k = Math.min(1, max / Math.max(im.width, im.height)); const c = document.createElement("canvas"); c.width = Math.round(im.width * k); c.height = Math.round(im.height * k); c.getContext("2d").drawImage(im, 0, 0, c.width, c.height); URL.revokeObjectURL(url); res(c.toDataURL("image/jpeg", q)); };
      im.onerror = () => { URL.revokeObjectURL(url); res(""); };
      im.src = url;
    });
  }
  async function addFiles(list) {
    for (const f of list) {
      if (Chat.files.length >= 8) { toast("Не більше 8 вкладень за раз"); break; }
      if (f.size > 50 * 1048576) { toast(`«${f.name}» більший за 50 МБ`); continue; }
      const it = { file: f, name: f.name || "фото.png", size: f.size, img: f.type.startsWith("image/") };
      if (it.img) it.thumb = await shrink(f, 220, 0.7);
      Chat.files.push(it);
    }
    paintFiles();
  }
  function paintFiles() {
    const box = $("#att"); if (!box) return;
    box.hidden = !Chat.files.length;
    box.innerHTML = Chat.files.map((f, i) => `<span class="att">${f.thumb ? `<img src="${f.thumb}" alt="">` : `<span class="att-ic">${icon("file")}</span>`}<span class="att-n">${esc(f.name)}<small>${fsize(f.size)}</small></span><button type="button" class="att-x" data-rm="${i}" aria-label="Прибрати ${esc(f.name)}">${icon("x")}</button></span>`).join("");
    $$("[data-rm]", box).forEach((b) => b.addEventListener("click", () => { Chat.files.splice(+b.dataset.rm, 1); paintFiles(); }));
  }
  const readText = (f) => new Promise((res) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = () => res(""); r.readAsText(f); });
  async function upload(f) {
    const r = await raw("/attachments/upload?name=" + encodeURIComponent(f.name), { method: "POST", body: f.file });
    const j = await r.json().catch(() => null);
    if (!r.ok) throw new Error((j && j.detail && j.detail.message) || "Не вдалося завантажити файл");
    return j;
  }
  /* збирає текст, фото для моделі та картки для показу; так само, як класичне вікно ([вкладено файл: шлях]) */
  async function packFiles(text) {
    let msg = text; const images = [], imgs = [], cards = [];
    for (const f of Chat.files) {
      if (f.img) { const big = await shrink(f.file, 1600, 0.85); if (big) { images.push(big); imgs.push(f.thumb); } continue; }
      cards.push({ name: f.name, size: f.size });
      if ((f.file.type.startsWith("text/") || TEXT_EXT.test(f.name)) && f.size <= 200 * 1024) { msg += `\n\n--- ${f.name} ---\n` + (await readText(f.file)); continue; }
      if (B.online) { try { const it = await upload(f); msg += `${msg ? "\n\n" : ""}[вкладено файл: ${it.path}]`; } catch (e) { toast(e.message); } }
    }
    Chat.files = []; paintFiles();
    return { msg, images, imgs, cards };
  }

  /* ---------- сторінка ---------- */
  render.chat = (view) => {
    if (!Chat.get()) { if (Chat.list[0]) Chat.cur = Chat.list[0].id; else Chat.newChat(); }
    view.innerHTML = `<div class="chatwrap ${LS.get("chatSide", true) ? "" : "noside"}">
      <aside class="card chatside" id="chatSide" aria-label="Чати">
        <div class="row"><button class="btn sm y grow" id="newChat">${icon("plus")}Новий чат</button></div>
        <label class="search"><span class="sr">Пошук у чатах</span>${icon("search")}<input id="chatQ" placeholder="Пошук" value="${esc(Chat.q)}"></label>
        <div class="chatlist" id="chatList"></div>
      </aside>
      <section class="card chat" id="chatBox">
        <header class="chat-h">
          <button class="btn sm ico" id="sideT" aria-label="Список чатів" title="Список чатів">${icon("list")}</button>
          <button class="chat-t" id="chatT" title="Перейменувати"></button>
          <span class="grow"></span>
          <div class="mpick"><button class="btn sm" id="mBtn" aria-haspopup="true">${icon("models")}<span id="mName"></span>${icon("down")}</button></div>
          <button class="btn sm ico" id="chatDel" aria-label="Видалити чат" title="Видалити чат">${icon("trash")}</button>
        </header>
        <div class="msgs" id="msgs" aria-live="polite"></div>
        <div class="atts" id="att" hidden></div>
        <form class="composer" id="comp">
          <input type="file" id="pick" multiple hidden>
          <button type="button" class="btn ico l" id="clipBtn" aria-label="Додати файл або фото" title="Файл або фото">${icon("clip")}</button>
          <button type="button" class="btn ico m mic" id="mic" aria-label="Голос" title="Голос">${icon("mic")}</button>
          <label class="sr" for="draft">Повідомлення</label>
          <textarea class="field" id="draft" rows="1" placeholder="Напиши Скайнету…"></textarea>
          <button class="btn dark send-o" type="submit" id="sendBtn" aria-label="Надіслати">${icon("send")}</button>
        </form>
        <div class="dropzone" id="drop">${icon("clip")}Кидай сюди файли чи фото</div>
      </section></div>`;
    view.style.overflow = "hidden";
    const ta = $("#draft", view), box = $("#chatBox", view);
    const grow = () => { ta.style.height = "auto"; ta.style.height = Math.min(180, ta.scrollHeight) + "px"; };
    ta.addEventListener("input", grow);
    ta.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); $("#comp", view).requestSubmit(); } });
    ta.addEventListener("paste", (e) => { const fs = [...(e.clipboardData && e.clipboardData.files || [])]; if (fs.length) { e.preventDefault(); addFiles(fs); } });
    $("#comp", view).addEventListener("submit", (e) => { e.preventDefault(); if (Chat.busy) { Neo.stopAgent(); return; } const t = ta.value.trim(); if (!t && !Chat.files.length) return; ta.value = ""; grow(); send(t); });
    $("#mic", view).addEventListener("click", () => voice($("#mic", view), ta));
    $("#clipBtn", view).addEventListener("click", () => $("#pick", view).click());
    $("#pick", view).addEventListener("change", (e) => { addFiles([...e.target.files]); e.target.value = ""; });
    let dragN = 0;
    box.addEventListener("dragenter", (e) => { if (e.dataTransfer && [...e.dataTransfer.types].includes("Files")) { dragN++; box.classList.add("dropping"); } });
    box.addEventListener("dragleave", () => { if (--dragN <= 0) { dragN = 0; box.classList.remove("dropping"); } });
    box.addEventListener("dragover", (e) => e.preventDefault());
    box.addEventListener("drop", (e) => { e.preventDefault(); dragN = 0; box.classList.remove("dropping"); addFiles([...e.dataTransfer.files]); });
    $("#newChat", view).addEventListener("click", () => { if (Chat.busy) return toast("Зачекай на відповідь або натисни Стоп"); const c = Chat.get(); if (c && !c.msgs.length) { ta.focus(); return; } Chat.newChat(); Chat.paint(true); closeSideM(); ta.focus(); });
    $("#chatQ", view).addEventListener("input", (e) => { Chat.q = e.target.value; paintList(); });
    $("#sideT", view).addEventListener("click", () => {
      if (matchMedia("(max-width:760px)").matches) { $("#chatSide").classList.toggle("open"); return; }
      const w = $(".chatwrap", view); w.classList.toggle("noside"); LS.set("chatSide", !w.classList.contains("noside"));
    });
    $("#chatT", view).addEventListener("click", rename);
    $("#chatDel", view).addEventListener("click", () => { const c = Chat.get(); if (c) Chat.remove(c.id); });
    $("#mBtn", view).addEventListener("click", modelMenu);
    paintFiles();
    Chat.paint(true);
    if (Chat.pending) { const t = Chat.pending; Chat.pending = ""; const c = Chat.get(); if (c && c.msgs.length) Chat.newChat(); Chat.paint(true); send(t); } else if (!matchMedia("(max-width:760px)").matches) ta.focus();
    return () => { view.style.overflow = ""; };
  };
  const closeSideM = () => { const s = $("#chatSide"); if (s) s.classList.remove("open"); };

  function rename() {
    const c = Chat.get(); if (!c) return;
    modal("Назва чату", `<label class="sr" for="cn">Назва</label><input class="field" id="cn" maxlength="60" value="${esc(c.t)}"><div class="row" style="justify-content:flex-end;margin-top:14px"><button class="btn dark" id="cnOk">${icon("check")}Зберегти</button></div>`, (m, close) => {
      const i = $("#cn", m); i.focus(); i.select();
      const ok = () => { const v = i.value.trim(); if (v) { c.t = v; c.named = true; Chat.save(); Chat.paint(); } close(); };
      $("#cnOk", m).addEventListener("click", ok); i.addEventListener("keydown", (e) => { if (e.key === "Enter") ok(); });
    });
  }

  /* ---------- вибір моделі прямо в чаті ---------- */
  function modelMenu(e) {
    e.stopPropagation();
    const old = $(".mmenu"); if (old) { old.remove(); return; }
    const host = $(".mpick"); const cur = Models.current();
    const list = Models.list.length ? Models.list : (cur ? [{ id: cur, name: Models.name(cur), provider: "ядро" }] : []);
    const groups = {}; list.forEach((m) => { (groups[m.provider || "інше"] = groups[m.provider || "інше"] || []).push(m); });
    const menu = document.createElement("div"); menu.className = "mmenu card"; menu.setAttribute("role", "menu");
    menu.innerHTML = (list.length ? Object.keys(groups).map((g) => `<div class="mgroup">${esc(g === "qwen" ? "Свій Qwen" : g)}</div>` + groups[g].slice(0, 30).map((m) => {
      const x = Models.mult(m.id);
      return `<button role="menuitemradio" aria-checked="${m.id === cur}" class="mitem ${m.id === cur ? "on" : ""}" data-m="${esc(m.id)}"><span class="grow">${esc(m.name || m.id)}</span><span class="badge" style="background:${x === 0 ? "var(--mint)" : x > 1 ? "var(--peach)" : "var(--sky)"}">${x === 0 ? "free" : "×" + x}</span></button>`;
    }).join("")).join("") : `<div class="muted" style="padding:8px">Моделей ще немає: підключи свій Qwen.</div>`)
      + `<a class="mitem" href="#models">${icon("key")}<span class="grow">Підключити або змінити…</span></a>`;
    host.appendChild(menu);
    $$("[data-m]", menu).forEach((b) => b.addEventListener("click", () => { Models.choose(b.dataset.m); menu.remove(); paintHead(); toast("Модель: " + Models.name(b.dataset.m)); }));
    const off = (ev) => { if (!menu.contains(ev.target)) { menu.remove(); document.removeEventListener("click", off); } };
    setTimeout(() => document.addEventListener("click", off), 0);
  }
  Neo.onConn(() => paintHead());

  /* ---------- малювання ---------- */
  function paintHead() {
    const c = Chat.get(); const t = $("#chatT"); if (t && c) t.textContent = c.t;
    const n = $("#mName"); if (n) { const m = Models.current(); const x = Models.mult(m); n.textContent = (m ? Models.name(m) : "Модель") + (m ? (x === 0 ? " · free" : " · ×" + x) : ""); }
  }
  function paintList() {
    const box = $("#chatList"); if (!box) return;
    const q = Chat.q.trim().toLowerCase();
    const items = Chat.list.filter((c) => !q || c.t.toLowerCase().includes(q) || c.msgs.some((m) => (m.text || "").toLowerCase().includes(q)));
    const day = (t) => { const d = new Date(t || 0), n = new Date(); const diff = Math.floor((new Date(n.toDateString()) - new Date(d.toDateString())) / 864e5); return diff <= 0 ? "Сьогодні" : diff === 1 ? "Учора" : diff < 7 ? "Цього тижня" : "Раніше"; };
    let last = "";
    box.innerHTML = items.length ? items.map((c) => { const d = day(c.at); const h = d !== last ? `<div class="mgroup">${d}</div>` : ""; last = d; return h + `<button class="citem ${c.id === Chat.cur ? "on" : ""}" data-c="${esc(c.id)}"><span>${esc(c.t)}</span><small>${c.msgs.length} пов.</small></button>`; }).join("")
      : `<div class="muted" style="padding:10px">${q ? "Нічого не знайшов" : "Чатів ще немає"}</div>`;
    $$("[data-c]", box).forEach((b) => b.addEventListener("click", () => { Chat.open(b.dataset.c); closeSideM(); }));
  }
  Chat.paint = (full) => { if (full) { paintList(); paintHead(); } paintMsgs(); };

  function paintMsgs() {
    const box = $("#msgs"); if (!box) return;
    const c = Chat.get(); const msgs = c ? c.msgs : [];
    const btn = $("#sendBtn"); if (btn) { btn.innerHTML = Chat.busy ? icon("stop") : icon("send"); btn.setAttribute("aria-label", Chat.busy ? "Стоп" : "Надіслати"); btn.className = Chat.busy ? "btn r send-o" : "btn dark send-o"; }
    if (!msgs.length) {
      const SUG = [["globe", "Відкрий YouTube і знайди лофі", "Керую браузером за тебе"], ["list", "Зроби таблицю витрат", "Excel з формулами"], ["clock", "Нагадай о 18:00 про реферат", "Задача з нагадуванням"], ["star", "Що ти вмієш?", "Коротко про мої можливості"]];
      box.innerHTML = `<div class="chat-empty">${Neo.orb("mid")}<div class="ce-kicker">Скай на зв'язку</div><h2>Чим допомогти, <em>${esc(Neo.Profile.s.name)}</em>?</h2>
        <div class="suggest">${SUG.slice(0, 3).map(([ic, t, s]) => `<button class="sug" data-s="${esc(t)}"><span class="sug-ic">${icon(ic)}</span><b>${esc(t)}</b><small>${esc(s)}</small></button>`).join("")}</div></div>`;
      $$("[data-s]", box).forEach((b) => b.addEventListener("click", () => send(b.dataset.s)));
      return;
    }
    const nearBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 90;
    const allCodes = [];
    const lastAi = msgs.map((m) => m.role).lastIndexOf("ai");
    box.innerHTML = msgs.map((m, i) => {
      const ai = m.role.startsWith("ai");
      const steps = (m.steps || []).length ? `<div class="steps">${m.steps.map((s) => `<span class="step ${s.done ? "done" : ""} ${s.ok === false ? "bad" : ""}">${icon(s.done ? (s.ok === false ? "x" : "check") : "bolt")}${esc(s.label)}</span>`).join("")}</div>` : "";
      const ap = m.approval ? `<div class="approve ${m.approval.hot ? "hot" : ""}"><b>${icon(m.approval.hot ? "card" : "shield")} Дозволити: ${esc(m.approval.label)}?</b>${m.approval.hot ? '<span class="muted">Гроші, надсилання чи видалення: завжди питаю тебе.</span>' : ""}
        <div class="row"><button class="btn sm m" data-ap="${i}" data-ok="1">${icon("check")}Так</button><button class="btn sm" data-ap="${i}" data-ok="1" data-rem="1">Так, завжди</button><button class="btn sm p" data-ap="${i}" data-ok="0">${icon("x")}Ні</button></div></div>` : "";
      let body = "";
      if (m.text) {
        if (ai) { const r = md(m.text); const off = allCodes.length; allCodes.push(...r.codes); body = `<div class="bub md">${r.html.replace(/data-copy="(\d+)"/g, (_, n) => `data-copy="${+n + off}"`)}</div>`; }
        else body = `<div class="bub">${esc(m.text)}</div>`;
      } else if (ai && Chat.busy && i === msgs.length - 1) body = `<div class="typing"><i></i><i></i><i></i></div>`;
      const imgs = (m.imgs || []).length ? `<div class="mimgs">${m.imgs.map((s) => `<img src="${s}" alt="фото">`).join("")}</div>` : "";
      const cards = (m.cards || []).length ? `<div class="mimgs">${m.cards.map((f) => `<span class="att">${`<span class="att-ic">${icon("file")}</span>`}<span class="att-n">${esc(f.name)}<small>${fsize(f.size)}</small></span></span>`).join("")}</div>` : "";
      const meta = m.role === "ai" && (m.cost != null || m.model) ? `${m.model ? `<span>${esc(Models.name(m.model))}</span>` : ""}${m.cost != null ? `<span>${m.cost ? "−" + m.cost + " ток." : "безкоштовно"}</span>` : ""}` : "";
      const done = !(Chat.busy && i === msgs.length - 1);
      const acts = m.text && done ? `<span class="macts">
          <button type="button" data-act="copy" data-i="${i}" title="Копіювати" aria-label="Копіювати">${icon("copy")}</button>
          ${ai ? `<button type="button" data-act="say" data-i="${i}" title="Озвучити" aria-label="Озвучити">${icon("sound")}</button>` : `<button type="button" data-act="edit" data-i="${i}" title="Змінити" aria-label="Змінити">${icon("edit")}</button>`}
          ${ai && i === lastAi && !Chat.busy ? `<button type="button" data-act="retry" data-i="${i}" title="Ще раз" aria-label="Відповісти ще раз">${icon("redo")}</button>` : ""}</span>` : "";
      const who = ai && (i === 0 || !msgs[i - 1].role.startsWith("ai")) ? `<div class="who">${Neo.orb("sm" + (Chat.busy && i === msgs.length - 1 ? " think" : ""))}<b>Скай</b></div>` : "";
      return `<div class="msg ${m.role}">${who}${m.status ? `<span class="muted">${esc(m.status)}</span>` : ""}${steps}${imgs}${cards}${body}${ap}${meta || acts ? `<div class="meta">${meta}${acts}</div>` : ""}</div>`;
    }).join("");
    $$("[data-ap]", box).forEach((b) => b.addEventListener("click", () => answerApproval(+b.dataset.ap, b.dataset.ok === "1", !!b.dataset.rem)));
    $$("[data-copy]", box).forEach((b) => b.addEventListener("click", () => copy(decode(allCodes[+b.dataset.copy].code), b)));
    $$("[data-act]", box).forEach((b) => b.addEventListener("click", () => act(b.dataset.act, +b.dataset.i, b)));
    $$(".mimgs img", box).forEach((im) => im.addEventListener("click", () => modal("Фото", `<img src="${im.src}" alt="" style="max-width:100%;border:var(--b);border-radius:12px">`)));
    if (nearBottom || Chat.busy) box.scrollTop = box.scrollHeight;
  }
  let paintT = 0;
  const paintSoon = () => { if (!paintT) paintT = requestAnimationFrame(() => { paintT = 0; paintMsgs(); }); };
  const decode = (h) => { const t = document.createElement("textarea"); t.innerHTML = h; return t.value; };
  async function copy(text, b) { try { await navigator.clipboard.writeText(text); } catch (_) { const t = document.createElement("textarea"); t.value = text; document.body.appendChild(t); t.select(); document.execCommand("copy"); t.remove(); } if (b) { b.classList.add("ok"); setTimeout(() => b.classList.remove("ok"), 900); } toast("Скопійовано"); }

  let audio = null;
  async function act(kind, i, b) {
    const c = Chat.get(); const m = c && c.msgs[i]; if (!m) return;
    if (kind === "copy") return copy(m.text, b);
    if (kind === "edit") { if (Chat.busy) return; const ta = $("#draft"); ta.value = m.text; ta.dispatchEvent(new Event("input")); c.msgs = c.msgs.slice(0, i); Chat.save(); paintMsgs(); ta.focus(); return; }
    if (kind === "retry") { if (Chat.busy) return; const u = c.msgs.slice(0, i).map((x) => x.role).lastIndexOf("me"); if (u < 0) return; const prev = c.msgs[u]; c.msgs = c.msgs.slice(0, u); send(prev.text, prev); return; }
    if (kind === "say") {
      if (audio) { audio.pause(); audio = null; return; }
      if (!B.online) return toast("Озвучка працює, коли ядро на зв'язку");
      try {
        const r = await raw("/voice/speak", { method: "POST", body: JSON.stringify({ text: m.text.replace(/```[\s\S]*?```/g, " ").slice(0, 4000), voice: LS.get("voice", "male") }), headers: { "Content-Type": "application/json" } });
        if (!r.ok) { const j = await r.json().catch(() => null); throw new Error((j && j.detail && j.detail.message) || "Озвучка недоступна"); }
        audio = new Audio(URL.createObjectURL(await r.blob())); audio.onended = () => { audio = null; }; audio.play();
      } catch (e) { toast(e.message); }
    }
  }

  async function answerApproval(i, ok, remember) {
    const c = Chat.get(); const m = c && c.msgs[i]; if (!m || !m.approval) return;
    const a = m.approval; m.approval = null; paintMsgs();
    try { await api(`/runs/${a.run}/approvals/${a.id}`, { method: "POST", body: JSON.stringify({ approved: ok, remember: !!remember }) }); } catch (e) { toast(e.message); }
  }

  /* ---------- надсилання в ядро ---------- */
  async function send(text, again) {
    if (Chat.busy) return;
    let c = Chat.get() || Chat.newChat();
    const packed = again ? { msg: again.send || again.text, images: again.images || [], imgs: again.imgs, cards: again.cards } : await packFiles(text);
    const me = { role: "me", text: text || (packed.imgs && packed.imgs.length ? "Глянь на фото" : "Глянь на файл"), imgs: packed.imgs && packed.imgs.length ? packed.imgs : undefined, cards: packed.cards && packed.cards.length ? packed.cards : undefined };
    if (packed.msg !== me.text) me.send = packed.msg;
    if (!packed.msg) packed.msg = me.text;
    c.msgs.push(me);
    if (!c.named && (c.t === "Новий чат" || c.msgs.length <= 2)) c.t = titleOf(c.msgs);
    const model = Models.current();
    const ai = { role: "ai", text: "", steps: [], model };
    c.msgs.push(ai); c.at = Date.now(); Chat.busy = true; Chat.save(); Chat.paint(true);
    const finish = () => { ai.status = ""; ai.approval = null; Chat.busy = false; Neo.run = null; Neo.paintStop(); c.at = Date.now(); Chat.save(); Chat.paint(true); };
    if (!(await Neo.ready)) {
      await new Promise((r) => setTimeout(r, 400));
      ai.text = "Ядро зараз не запущене, тому я не можу відповісти по-справжньому. Запусти Скайнет на ПК, і чат запрацює."; ai.role = "ai err"; ai.cost = 0;
      return finish();
    }
    if (!model) { ai.role = "ai err"; ai.text = "Спершу підключи модель: Налаштування → Моделі."; ai.cost = 0; return finish(); }
    const hist = c.msgs.slice(0, -1).filter((m) => m.text).slice(-30);
    const persona = (LS.get("persona", "") || "").trim();
    const messages = (persona ? [{ role: "system", content: persona.slice(0, 1800), images: [] }] : []).concat(hist.map((m, i) => ({ role: m.role === "me" ? "user" : "assistant", content: m.send || m.text, images: i === hist.length - 1 ? packed.images : [] })));
    try {
      const run = await api("/runs", { method: "POST", body: JSON.stringify({ model, messages, tools: true }) });
      const runId = run.id; Neo.run = runId; Neo.paintStop();
      for await (const ev of events(runId)) {
        const d = ev.data || {};
        if (ev.type === "message.delta") { ai.text += d.text || ""; ai.status = ""; paintSoon(); }
        else if (ev.type === "tool.started") { ai.steps.push({ label: d.label || "дія", done: false }); ai.status = ""; Neo.logActivity(d.label || "дія", null); paintSoon(); }
        else if (ev.type === "tool.finished") {
          const s = [...ai.steps].reverse().find((x) => !x.done && x.label === d.label) || [...ai.steps].reverse().find((x) => !x.done);
          if (s) { s.done = true; s.ok = d.ok !== false; } else ai.steps.push({ label: d.label, done: true, ok: d.ok !== false });
          if (Neo.activity[0]) Neo.activity[0].ok = d.ok !== false; LS.set("activity", Neo.activity); paintSoon();
        }
        else if (ev.type === "agent.status") { ai.status = d.label || ""; paintSoon(); }
        else if (ev.type === "approval.requested") { ai.approval = { id: d.id, run: runId, label: d.label || d.tool || "дія", hot: !!d.always_confirm || d.risk === "high" || d.risk === "critical" }; paintMsgs(); notify(ai.approval.label); }
        else if (ev.type === "approval.resolved") { if (ai.approval && ai.approval.id === d.id) { ai.approval = null; paintSoon(); } }
        else if (ev.type === "error") { ai.err = d.message; }
        else if (ev.type === "run.status") {
          if (d.status === "failed") throw new Error(ai.err || (d.error && d.error.message) || "Модель не відповіла");
          if (d.status === "cancelled") { ai.text = ai.text || "Зупинено."; break; }
          if (d.status === "completed") break;
        }
      }
      if (!ai.text) ai.text = ai.err || "Готово.";
      ai.cost = Wallet.spend(Wallet.cost(messages.reduce((n, m) => n + m.content.length, 0) / 4 + ai.text.length, model), "Чат · " + Models.name(model));
    } catch (e) {
      ai.role = "ai err"; ai.text = (ai.text ? ai.text + "\n\n" : "") + "Помилка: " + e.message; ai.cost = 0;
    }
    finish();
  }
  addEventListener("neo-stop", () => { if (Chat.busy) { const c = Chat.get(); const ai = c && c.msgs[c.msgs.length - 1]; if (ai) ai.status = "Зупиняю…"; paintSoon(); } });
  function notify(label) { if (document.hidden && "Notification" in window && Notification.permission === "granted") { try { new Notification("Скайнет питає дозволу", { body: label }); } catch (_) {} } }

  /* ---------- голос: запис у браузері → /voice/transcribe (Whisper або Groq у ядрі) ---------- */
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
      try {
        const r = await raw("/voice/transcribe?language=" + encodeURIComponent(LS.get("sttLang", "uk")), { method: "POST", body: blob });
        const j = await r.json().catch(() => null);
        if (j && j.text) { ta.value = (ta.value ? ta.value + " " : "") + j.text; ta.dispatchEvent(new Event("input")); ta.focus(); if (LS.get("voiceAutoSend", false)) $("#comp").requestSubmit(); }
        else toast((j && j.detail && j.detail.message) || "Не розчув");
      } catch (_) { toast("Не вдалося розпізнати"); }
    };
    rec.start(); btn.classList.add("rec"); toast("Слухаю… натисни ще раз, щоб завершити");
  }
})();
