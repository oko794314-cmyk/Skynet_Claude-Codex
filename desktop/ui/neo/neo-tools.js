/* Скайнет · необруталізм: Нотатки, Протоколи (з редактором вузлів класичного вікна) і Плагіни.
   Нотатки лежать там само, де й у класичному вікні (localStorage «sk-notes8»), тож старі записи на місці. */
(() => {
  "use strict";
  const { $, $$, esc, icon, LS, api, B, toast, modal, render, go } = Neo;
  const PCOL = ["var(--butter)", "var(--lilac)", "var(--mint)", "var(--sky)", "var(--peach)", "var(--pink)"];

  /* ================= НОТАТКИ ================= */
  const NB_KEY = "sk-notes8";
  const Notes = Neo.Notes = {
    list: (() => { try { const v = JSON.parse(localStorage.getItem(NB_KEY) || "null"); if (Array.isArray(v) && v.length) return v; } catch (_) {} return ["Загальне", "Ідеї", "Справи", "Робота", "Дім", "Покупки", "Читати", "Особисте"].map((t) => ({ t, x: "" })); })(),
    cur: LS.get("noteCur", 0), q: "",
    save() { try { localStorage.setItem(NB_KEY, JSON.stringify(this.list)); } catch (_) { toast("Не вдалося зберегти нотатку"); } LS.set("noteCur", this.cur); },
  };
  /* дозволяємо лише просте форматування: жодних скриптів, стилів чи посилань на чуже */
  const OK_TAGS = new Set(["B", "STRONG", "I", "EM", "U", "S", "STRIKE", "BR", "P", "DIV", "UL", "OL", "LI", "H3", "H4", "BLOCKQUOTE", "SPAN", "INPUT", "CODE", "PRE"]);
  function clean(html) {
    const tpl = document.createElement("template"); tpl.innerHTML = String(html || "");
    const walk = (node) => {
      [...node.childNodes].forEach((n) => {
        if (n.nodeType === 3) return;
        if (n.nodeType !== 1 || !OK_TAGS.has(n.tagName)) { if (n.nodeType === 1 && !/^(SCRIPT|STYLE|IFRAME|OBJECT|EMBED)$/.test(n.tagName)) { walk(n); n.replaceWith(...n.childNodes); } else n.remove(); return; }
        const keepCheck = n.tagName === "INPUT" && n.getAttribute("type") === "checkbox";
        if (n.tagName === "INPUT" && !keepCheck) { n.remove(); return; }
        const checked = keepCheck && (n.hasAttribute("checked") || n.checked);
        [...n.attributes].forEach((a) => n.removeAttribute(a.name));
        if (keepCheck) { n.setAttribute("type", "checkbox"); if (checked) n.setAttribute("checked", ""); }
        walk(n);
      });
    };
    walk(tpl.content);
    return tpl.innerHTML;
  }
  const plain = (html) => { const d = document.createElement("div"); d.innerHTML = clean(html); return d.textContent || ""; };
  const MK = ["var(--butter)", "var(--lilac)", "var(--mint)", "var(--sky)", "var(--peach)", "var(--pink)"];

  render.notes = (view) => {
    if (Notes.cur >= Notes.list.length) Notes.cur = 0;
    view.innerHTML = `<div class="notes ${LS.get("noteOpen", false) ? "open" : ""}">
      <aside class="card nb-side">
        <div class="row"><label class="search grow"><span class="sr">Пошук у нотатках</span>${icon("search")}<input id="nq" placeholder="Пошук" value="${esc(Notes.q)}"></label><button class="btn sm y ico" id="nAdd" aria-label="Нова папка" title="Нова папка">${icon("plus")}</button></div>
        <div class="nb-list" id="nbList"></div>
      </aside>
      <section class="card paper">
        <header class="paper-h">
          <button class="btn sm ico show-m" id="nBack" aria-label="До списку">${icon("list")}</button>
          <input class="paper-t" id="nTitle" aria-label="Назва папки" maxlength="40">
          <span class="grow"></span>
          <span class="muted saved" id="nSaved"></span>
          <button class="btn sm ico" id="nStar" aria-label="Закріпити" title="Закріпити">${icon("star")}</button>
          <button class="btn sm ico" id="nAsk" aria-label="Спитати Скайнет про нотатку" title="Спитати Скайнет">${icon("chat")}</button>
          <button class="btn sm ico" id="nDel" aria-label="Видалити папку" title="Видалити папку">${icon("trash")}</button>
        </header>
        <div class="tools" role="toolbar" aria-label="Форматування">
          <button class="tb" data-cmd="bold" title="Жирний (Ctrl+B)"><b>Ж</b></button>
          <button class="tb" data-cmd="italic" title="Курсив (Ctrl+I)"><i>К</i></button>
          <button class="tb" data-cmd="strikeThrough" title="Закреслити"><s>З</s></button>
          <button class="tb" data-cmd="h" title="Заголовок">H</button>
          <button class="tb" data-cmd="insertUnorderedList" title="Список">${icon("list")}</button>
          <button class="tb" data-cmd="check" title="Пункт з галочкою">${icon("check")}</button>
        </div>
        <div class="paper-body" id="nBody" contenteditable="true" spellcheck="true" aria-label="Текст нотатки"></div>
      </section></div>`;
    const body = $("#nBody", view), title = $("#nTitle", view), wrap = $(".notes", view);
    let saveT = 0;
    const saveSoon = () => { $("#nSaved", view).textContent = "…"; clearTimeout(saveT); saveT = setTimeout(() => { const n = Notes.list[Notes.cur]; if (!n) return; n.x = clean(body.innerHTML); n.at = Date.now(); Notes.save(); $("#nSaved", view).textContent = "збережено"; paintNbList(); }, 400); };
    const openN = (i) => {
      Notes.cur = i; Notes.save(); const n = Notes.list[i];
      title.value = n.t; body.innerHTML = clean(n.x);
      $("#nStar", view).classList.toggle("y", !!n.s);
      $("#nSaved", view).textContent = "";
      paintNbList();
    };
    function paintNbList() {
      const q = Notes.q.trim().toLowerCase();
      const idx = Notes.list.map((n, i) => i).filter((i) => !q || Notes.list[i].t.toLowerCase().includes(q) || plain(Notes.list[i].x).toLowerCase().includes(q))
        .sort((a, b) => (Notes.list[b].s ? 1 : 0) - (Notes.list[a].s ? 1 : 0));
      $("#nbList", view).innerHTML = idx.length ? idx.map((i) => { const n = Notes.list[i]; const pv = plain(n.x).trim().slice(0, 70);
        return `<button class="nb ${i === Notes.cur ? "on" : ""}" data-n="${i}" style="--tab:${MK[i % MK.length]}"><span class="nb-tab"></span><span class="nb-txt"><b>${n.s ? "★ " : ""}${esc(n.t)}</b><small>${pv ? esc(pv) : "порожньо"}</small></span></button>`; }).join("")
        : `<div class="muted" style="padding:10px">Нічого не знайшов</div>`;
      $$("[data-n]", view).forEach((b) => b.addEventListener("click", () => { openN(+b.dataset.n); wrap.classList.add("open"); LS.set("noteOpen", true); }));
    }
    body.addEventListener("input", saveSoon);
    body.addEventListener("click", (e) => { if (e.target.matches("input[type=checkbox]")) { e.target.toggleAttribute("checked", e.target.checked); saveSoon(); } });
    body.addEventListener("paste", (e) => { e.preventDefault(); const t = (e.clipboardData || window.clipboardData).getData("text/plain"); document.execCommand("insertText", false, t); });
    title.addEventListener("input", () => { const n = Notes.list[Notes.cur]; n.t = title.value.trim() || "Без назви"; Notes.save(); paintNbList(); });
    $("#nq", view).addEventListener("input", (e) => { Notes.q = e.target.value; paintNbList(); });
    $("#nAdd", view).addEventListener("click", () => { Notes.list.unshift({ t: "Нова папка", x: "", at: Date.now() }); openN(0); wrap.classList.add("open"); title.focus(); title.select(); });
    $("#nStar", view).addEventListener("click", () => { const n = Notes.list[Notes.cur]; n.s = !n.s; Notes.save(); openN(Notes.cur); });
    $("#nDel", view).addEventListener("click", () => {
      if (Notes.list.length <= 1) return toast("Остання папка лишається");
      const i = Notes.cur, n = Notes.list.splice(i, 1)[0]; Notes.save(); openN(Math.max(0, i - 1));
      toast(`«${n.t}» видалено`, { label: "Повернути", fn: () => { Notes.list.splice(i, 0, n); Notes.save(); openN(i); } });
    });
    $("#nAsk", view).addEventListener("click", () => { const n = Notes.list[Notes.cur]; const t = plain(n.x).trim(); if (!t) return toast("Нотатка порожня"); Neo.Chat.pending = `Ось моя нотатка «${n.t}»:\n\n${t.slice(0, 6000)}\n\nДопоможи з нею: підсумуй і запропонуй, що зробити далі.`; go("chat"); });
    $("#nBack", view).addEventListener("click", () => { wrap.classList.remove("open"); LS.set("noteOpen", false); });
    $$("[data-cmd]", view).forEach((b) => b.addEventListener("mousedown", (e) => e.preventDefault()));
    $$("[data-cmd]", view).forEach((b) => b.addEventListener("click", () => {
      body.focus(); const c = b.dataset.cmd;
      if (c === "h") document.execCommand("formatBlock", false, document.queryCommandValue("formatBlock") === "h3" ? "div" : "h3");
      else if (c === "check") { const sel = getSelection(); const line = sel.focusNode && (sel.focusNode.nodeType === 3 ? sel.focusNode.parentNode : sel.focusNode); if (line && line !== body && (line.textContent || "").trim()) document.execCommand("insertParagraph"); document.execCommand("insertHTML", false, '<input type="checkbox">&nbsp;'); }
      else document.execCommand(c);
      saveSoon();
    }));
    openN(Notes.cur);
    return () => { clearTimeout(saveT); const n = Notes.list[Notes.cur]; if (n && body.isConnected) { n.x = clean(body.innerHTML); Notes.save(); } };
  };

  /* ================= ПРОТОКОЛИ ================= */
  /* редактор вузлів класичного вікна працює тут же: даємо йому той самий зв'язок з ядром */
  window.SkBackend = window.SkBackend || { api: (p, o) => api(p, o), get state() { return { url: B.url, token: B.token }; }, ready: Neo.ready };
  window.toast = window.toast || ((m) => toast(m));
  let nodesP = null;
  function loadNodes() {
    if (window.SkNodes) return Promise.resolve(window.SkNodes);
    if (!nodesP) nodesP = new Promise((res, rej) => { const s = document.createElement("script"); s.src = "../skynet-nodes.js"; s.onload = () => res(window.SkNodes); s.onerror = () => { nodesP = null; rej(new Error("Редактор не завантажився")); }; document.body.appendChild(s); });
    return nodesP;
  }
  async function editor(fn) {
    if (!B.online) return toast("Редактор працює, коли ядро на зв'язку");
    try { const N = await loadNodes(); await fn(N); } catch (e) { toast(e.message); }
  }
  const WDN = ["пн", "вт", "ср", "чт", "пт", "сб", "нд"];
  function trig(p) {
    const t = p.triggers || {}, out = [];
    (t.hotkeys || []).forEach((h) => out.push(`<span class="kbd">${esc(h)}</span>`));
    (t.phrases || []).slice(0, 2).forEach((h) => out.push(`<span class="say">«${esc(h)}»</span>`));
    (t.schedule || []).slice(0, 1).forEach((r) => out.push(`<span class="chip" style="height:26px;font-size:12px">${icon("clock")}${r.time ? esc(r.time) : r.every ? "кожні " + r.every + (r.unit === "hour" ? " год" : " хв") : "за розкладом"}${r.weekdays && r.weekdays.length && r.weekdays.length < 7 ? " · " + r.weekdays.map((i) => WDN[i]).join(",") : ""}</span>`));
    return out.join("") || `<span class="muted">лише вручну</span>`;
  }
  let protoFilter = "all", protoPoll = 0;
  render.protocols = (view) => {
    view.innerHTML = `<div class="row" style="margin-bottom:16px;flex-wrap:wrap;gap:10px">
        <div class="opts"><button class="opt" aria-pressed="${protoFilter === "all"}" data-f="all">Усі</button><button class="opt" aria-pressed="${protoFilter === "hk"}" data-f="hk">Хоткеї</button><button class="opt" aria-pressed="${protoFilter === "on"}" data-f="on">Увімкнені</button></div>
        <span class="grow"></span>
        <button class="btn" id="pHk">${icon("key")}Хоткей</button>
        <button class="btn y" id="pNew">${icon("plus")}Новий протокол</button></div>
      <div class="muted" style="margin:-6px 0 14px;font-size:14px">Твої ланцюжки дій без ШІ: безкоштовно і миттєво. Запуск кнопкою, фразою в чаті, клавішами або за розкладом.</div>
      <div class="grid g3" id="pg"><div class="empty">Завантажую…</div></div>`;
    $$("[data-f]", view).forEach((b) => b.addEventListener("click", () => { protoFilter = b.dataset.f; render.protocols(view); }));
    $("#pNew", view).addEventListener("click", () => editor((N) => N.create()));
    $("#pHk", view).addEventListener("click", () => editor((N) => N.createHotkey()));
    const paint = async () => {
      const all = await Neo.Protos.load(); const pg = $("#pg"); if (!pg) return;
      const list = all.filter((p) => protoFilter === "all" || (protoFilter === "hk" ? ((p.triggers || {}).hotkeys || []).length : p.enabled));
      pg.innerHTML = list.length ? list.map((p, i) => { const lr = p.last_run; const demo = String(p.id).startsWith("demo-");
        return `<article class="card proto ${p.running ? "running" : ""} ${p.enabled === false ? "off" : ""}" data-sid="${esc(p.id)}">
        <div class="top-row"><span class="ic-box" style="background:${PCOL[i % PCOL.length]}">${icon(["bolt", "proto", "star", "wand"][i % 4])}</span><h3>${esc(p.name)}</h3>
          ${demo ? "" : `<button class="toggle" data-tg aria-pressed="${!!p.enabled}" aria-label="Тригери ${esc(p.name)}" title="Тригери увімк./вимк."></button>`}</div>
        ${p.description ? `<div class="muted">${esc(p.description)}</div>` : ""}
        <div class="steps-mini">${(p.nodes || []).filter((n) => n.type !== "start" && (n.name || n.type)).slice(0, 5).map((n) => `<span class="chip" style="height:26px;font-size:12px">${esc(n.name || String(n.type).replace(/^tool:/, ""))}</span>`).join("")}${(p.nodes || []).length > 6 ? `<span class="muted">+${p.nodes.length - 6}</span>` : ""}</div>
        <div class="trig">${trig(p)}</div>
        ${lr ? `<div class="muted" style="font-size:12px">${lr.ok ? "✓" : "✕"} ${esc(lr.at ? new Date(lr.at * (lr.at < 1e12 ? 1000 : 1)).toLocaleString("uk-UA", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "")}${lr.error ? " · " + esc(String(lr.error).slice(0, 60)) : ""}</div>` : ""}
        <div class="act"><button class="btn sm dark" data-run>${icon("play")}${p.running ? "Іде…" : "Запустити"}</button>${demo ? "" : `<button class="btn sm" data-ed>${icon("edit")}Змінити</button><button class="btn sm ico" data-del aria-label="Видалити">${icon("trash")}</button>`}</div>
      </article>`; }).join("") : `<div class="empty" style="grid-column:1/-1">${protoFilter === "all" ? "Ще немає протоколів. Створи перший: наприклад «Робота» відкриє всі робочі програми." : "Тут поки пусто."}</div>`;
      $$("[data-sid]", pg).forEach((card) => {
        const sid = card.dataset.sid, sc = all.find((x) => x.id === sid);
        card.querySelector("[data-run]").addEventListener("click", async () => { await Neo.Protos.run(sid); clearTimeout(protoPoll); protoPoll = setTimeout(paint, 1500); });
        const tg = card.querySelector("[data-tg]"); if (tg) tg.addEventListener("click", async () => { try { await api("/scenarios/" + encodeURIComponent(sid), { method: "PATCH", body: JSON.stringify({ enabled: !sc.enabled }) }); paint(); } catch (e) { toast(e.message); } });
        const ed = card.querySelector("[data-ed]"); if (ed) ed.addEventListener("click", () => editor((N) => N.open(sc)));
        const del = card.querySelector("[data-del]"); if (del) del.addEventListener("click", async () => {
          if (!del.dataset.arm) { del.dataset.arm = "1"; del.classList.add("r"); toast("Натисни ще раз, щоб видалити"); setTimeout(() => { delete del.dataset.arm; del.classList.remove("r"); }, 2500); return; }
          try { await api("/scenarios/" + encodeURIComponent(sid), { method: "DELETE" }); toast(`«${sc.name}» видалено`); paint(); } catch (e) { toast(e.message); }
        });
      });
      if (all.some((p) => p.running)) { clearTimeout(protoPoll); protoPoll = setTimeout(paint, 2000); }
    };
    paint();
    const onCh = () => paint(); addEventListener("sk-scenarios", onCh);
    return () => { clearTimeout(protoPoll); removeEventListener("sk-scenarios", onCh); };
  };

  /* ================= ПЛАГІНИ (вкладка Налаштувань) ================= */
  render.plugins = async (el) => {
    el.innerHTML = `<div class="muted" style="margin-bottom:12px">Плагіни дають Скайнету готові дії для програм. Кожен показує, до чого має доступ.</div><div class="grid g3" id="plg"><div class="empty">Завантажую…</div></div>`;
    let list = [];
    try { list = await api("/plugins"); } catch (e) { $("#plg", el).innerHTML = `<div class="empty" style="grid-column:1/-1">${B.online ? esc(e.message) : "Плагіни видно, коли ядро на зв'язку."}</div>`; return; }
    const paint = () => {
      $("#plg", el).innerHTML = list.map((p, i) => `<article class="card plug ${p.installed ? "" : "ghost"}" data-pid="${esc(p.id)}">
        <div class="top-row"><span class="ic-box" style="background:${PCOL[i % PCOL.length]};font:800 15px var(--head)">${esc(p.letter || p.name[0])}</span><h3>${esc(p.name)}</h3>
        ${p.installed ? `<button class="toggle" data-en aria-pressed="${!!p.enabled}" aria-label="Увімкнути ${esc(p.name)}"></button>` : ""}</div>
        <div class="muted">${esc(p.description || "")}</div>
        <div class="steps-mini">${(p.permissions || []).map((x) => `<span class="chip" style="height:24px;font-size:11px">${icon("lock")}${esc(x)}</span>`).join("")}</div>
        <div class="act">${p.installed ? `<button class="btn sm ico" data-rm aria-label="Видалити">${icon("trash")}</button>` : `<button class="btn sm y" data-in>${icon("plus")}Встановити</button>`}</div></article>`).join("");
      $$("[data-pid]", el).forEach((c) => {
        const pid = c.dataset.pid;
        const act = async (path, opts, msg) => { try { await api(path, opts); list = await api("/plugins"); paint(); toast(msg); Neo.Protos.list = []; } catch (e) { toast(e.message); } };
        const i = c.querySelector("[data-in]"); if (i) i.addEventListener("click", () => act(`/plugins/${encodeURIComponent(pid)}/install`, { method: "POST" }, "Встановлено"));
        const en = c.querySelector("[data-en]"); if (en) en.addEventListener("click", () => { const p = list.find((x) => x.id === pid); act(`/plugins/${encodeURIComponent(pid)}/enabled`, { method: "PUT", body: JSON.stringify({ enabled: !p.enabled }) }, p.enabled ? "Вимкнено" : "Увімкнено"); });
        const rm = c.querySelector("[data-rm]"); if (rm) rm.addEventListener("click", () => act(`/plugins/${encodeURIComponent(pid)}`, { method: "DELETE" }, "Видалено"));
      });
    };
    paint();
  };
})();
