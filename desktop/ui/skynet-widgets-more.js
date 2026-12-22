/* Skynet: впорядкування каталогу віджетів — без повторів із швидким доступом, плюс нові різні віджети:
   активність агента, швидкий пошук. */
(() => {
  "use strict";
  const start = () => {
    const { TYPES, W, set, esc, refreshType, api, LS, LSset, openExternal } = window.SkWidgets;
    const add = (id, def, render) => { TYPES[id] = def; W[id] = render; };

    /* Те, що вже є в панелі швидкого доступу (календар, калькулятор, новини, нотатки), у віджетах не дублюємо.
       Раніше розставлені такі віджети прибираємо зі столів, щоб не лишилось порожніх карток. */
    const DROP = ["calendar", "calc", "news", "notes", "habits", "water", "mood", "sleep"]; // трекерів звичок і води більше немає
    try { ["skynet.w.habits", "skynet.w.water"].forEach((k) => localStorage.removeItem(k)); } catch (_) {}
    DROP.forEach((id) => { delete TYPES[id]; delete W[id]; });
    if (TYPES.ghwork) { TYPES.ghwork.name = "GitHub: PR та issues"; TYPES.ghwork.desc = "Відкриті pull request-и та issues, де ти автор чи виконавець (активність і внески — у віджеті GitHub)"; }
    try {
      let changed = false;
      Object.keys(ST.skw || {}).forEach((k) => {
        const before = ST.skw[k].length;
        ST.skw[k] = ST.skw[k].filter((w) => !DROP.includes(w.t));
        if (ST.skw[k].length !== before) changed = true;
      });
      if (changed) save();
    } catch (_) {}

    const css = document.createElement("style");
    css.textContent = `
.skm-list{display:flex;flex-direction:column;gap:5px;overflow:auto;min-height:0;scrollbar-width:thin}
.skm-act{display:grid;grid-template-columns:16px 1fr auto;gap:7px;align-items:center;font-size:12px;animation:skmIn .3s ease both}
.skm-act i{width:7px;height:7px;border-radius:50%;background:#7bc88f;justify-self:center}.skm-act i.bad{background:#e5736b}.skm-act i.none{background:var(--mut);opacity:.6}
.skm-act span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.skm-act small{color:var(--mut);font-size:10.5px}
.skm-hb{display:grid;grid-template-columns:1fr auto;gap:8px;align-items:center;font-size:12.5px;animation:skmIn .3s ease both}
.skm-hb small{display:block;color:var(--mut);font-size:10.5px}
.skm-dots{display:flex;gap:3px}.skm-dots u{width:9px;height:9px;border-radius:3px;background:color-mix(in srgb,var(--ink) 10%,transparent);text-decoration:none}.skm-dots u.on{background:var(--acc)}
.skm-ck{width:24px;height:24px;border-radius:8px;border:1.5px solid var(--line);background:none;color:var(--ink);cursor:pointer;display:grid;place-items:center;transition:background .2s,transform .15s}
.skm-ck:active{transform:scale(.9)}.skm-ck.on{background:var(--acc);border-color:transparent;color:#1a1410}
.skm-search{display:flex;gap:6px}.skm-search input{flex:1;min-width:0}
@keyframes skmIn{from{opacity:0;transform:translateY(4px)}to{opacity:1;transform:none}}`;
    document.head.append(css);

    /* ---- Активність агента ---- */
    let journal = null;
    add("agentlog", { name: "Дії агента", desc: "Що агент робив останнім і чи підтвердились результати", size: "m",
      icon: '<path d="M4 6h16M4 12h10M4 18h13"/><circle cx="19" cy="14" r="2"/>' }, (b, s) => {
      if (journal === null) { if (!b.dataset.sig) b.innerHTML = '<div class="skw-load"><i></i><i></i><i></i></div>'; return; }
      const rows = journal.slice(-(s === "s" ? 3 : s === "m" ? 5 : 9)).reverse();
      set(b, "j" + JSON.stringify(rows.map((r) => [r.tool, r.outcome, r.verified])) + s, rows.length
        ? `<div class="skm-list">${rows.map((r) => `<div class="skm-act"><i class="${r.outcome !== "ok" ? "bad" : r.verified === false ? "bad" : r.verified === true ? "" : "none"}"></i><span>${esc(r.tool)}</span><small>${r.outcome === "ok" ? (r.verified === true ? "перевірено" : "виконано") : esc(r.outcome)}</small></div>`).join("")}</div>`
        : '<div class="skw-muted">Агент ще нічого не робив</div>');
    });
    async function loadJournal() { try { journal = await api("/agent/journal?limit=12"); } catch (_) { journal = journal || []; } refreshType("agentlog"); }
    setInterval(loadJournal, 6000); setTimeout(loadJournal, 1500);

    const day = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    const back = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return day(d); };

    /* ---- Швидкий пошук ---- */
    add("websearch", { name: "Пошук", desc: "Швидкий пошук у Google, YouTube або на GitHub", size: "s", icon: '<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4 4"/>' }, (b) => {
      set(b, "ws", `<div class="skm-search"><input class="skw-in2" data-wsq placeholder="Що шукаємо?" maxlength="120"></div>
        <div class="skx-row" style="margin-top:8px"><button class="skx-btn on" data-ws="g">Google</button><button class="skx-btn" data-ws="y">YouTube</button><button class="skx-btn" data-ws="h">GitHub</button></div>`);
    });
    const SITES = { g: "https://www.google.com/search?q=", y: "https://www.youtube.com/results?search_query=", h: "https://github.com/search?q=" };

    /* ---- Швидкі команди агенту: кнопки з готовими запитами, натиснув — і чат стартує ---- */
    const QK = "skynet.w.quick";
    const QDEF = ["Що в мене сьогодні?", "Згорни все й увімкни музику", "Знайди новини про AI", "Зроби підсумок моїх нотаток"];
    add("quickcmd", { name: "Команди агенту", desc: "Свої запити одним натиском: чат запускається сам", size: "m", icon: '<path d="m13 2-8 12h7l-1 8 8-12h-7z"/>' }, (b, sz) => {
      const l = LS(QK, QDEF);
      set(b, "q" + JSON.stringify(l) + sz, `<div class="skm-list">${l.slice(0, sz === "s" ? 2 : 6).map((t, i) => `<button class="skx-btn skm-q" data-qrun="${i}" title="${esc(t)}">${esc(t)}</button>`).join("")}</div>${sz !== "s" ? '<input class="skw-in2" data-qadd placeholder="Новий запит, Enter" maxlength="120">' : ""}`);
    });

    /* ---- Список покупок / дрібні справи ---- */
    const SK = "skynet.w.shop";
    add("shopping", { name: "Покупки", desc: "Швидкий список: продукти, дрібні справи", size: "m", icon: '<path d="M6 6h15l-2 9H8zM6 6 5 3H2"/><circle cx="9" cy="20" r="1.5"/><circle cx="18" cy="20" r="1.5"/>' }, (b, sz) => {
      const l = LS(SK, []);
      set(b, "s" + JSON.stringify(l) + sz, `<div class="skm-list">${l.slice(0, sz === "s" ? 3 : 8).map((x, i) => `<label class="skw-task${x.done ? " done" : ""}"><input type="checkbox" data-shop="${i}" ${x.done ? "checked" : ""}><span>${esc(x.t)}</span></label>`).join("") || '<div class="skw-muted">Порожньо</div>'}</div>
        <input class="skw-in2" data-shopadd placeholder="Додати, Enter" maxlength="60">${l.some((x) => x.done) ? '<button class="skx-btn" data-shopclear>Прибрати куплене</button>' : ""}`);
    });

    /* ---- Генератор паролів ---- */
    let pw = "";
    const genPw = (len, sym) => { const a = "abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789" + (sym ? "!@#$%^&*-_=+?" : ""), r = crypto.getRandomValues(new Uint32Array(len)); return Array.from(r, (x) => a[x % a.length]).join(""); };
    add("password", { name: "Паролі", desc: "Надійний випадковий пароль одним натиском", size: "s", icon: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>' }, (b) => {
      if (!pw) pw = genPw(16, true);
      set(b, "p" + pw, `<div class="skm-pw" title="Клік — скопіювати" data-pwcopy>${esc(pw)}</div><div class="skx-row"><button class="skx-btn on" data-pwnew="1">Новий</button><button class="skx-btn" data-pwnew="0">Без символів</button></div>`);
    });

    /* ---- Конвертер одиниць ---- */
    const UK = "skynet.w.conv";
    const CONV = { "км → милі": (v) => v * 0.621371, "милі → км": (v) => v / 0.621371, "кг → фунти": (v) => v * 2.20462, "фунти → кг": (v) => v / 2.20462, "°C → °F": (v) => v * 9 / 5 + 32, "°F → °C": (v) => (v - 32) * 5 / 9, "см → дюйми": (v) => v / 2.54, "дюйми → см": (v) => v * 2.54, "л → галони": (v) => v * 0.264172 };
    add("convert", { name: "Конвертер", desc: "Довжина, вага, температура, об'єм", size: "s", icon: '<path d="M7 4 3 8l4 4M3 8h14M17 20l4-4-4-4M21 16H7"/>' }, (b) => {
      const c = LS(UK, { k: Object.keys(CONV)[0], v: "" }), v = parseFloat(String(c.v).replace(",", ".")), res = isFinite(v) ? Math.round(CONV[c.k](v) * 1000) / 1000 : "—";
      set(b, "c" + c.k + "|" + c.v, `<select class="skw-in2" data-convk>${Object.keys(CONV).map((k) => `<option${k === c.k ? " selected" : ""}>${k}</option>`).join("")}</select>
        <input class="skw-in2" data-convv value="${esc(c.v)}" placeholder="Число" inputmode="decimal"><div class="skx-big" style="font-size:26px">${res}</div>`);
    });

    const cssMore = document.createElement("style");
    cssMore.textContent = `.skm-q{text-align:left;height:auto;min-height:28px;padding:6px 11px;white-space:normal;line-height:1.3;width:100%;justify-content:flex-start}
.skm-pw{font:600 14px ui-monospace,Consolas,monospace;word-break:break-all;padding:8px 10px;border-radius:10px;background:color-mix(in srgb,var(--ink) 7%,transparent);cursor:pointer;transition:background .2s}.skm-pw:hover{background:color-mix(in srgb,var(--ink) 12%,transparent)}`;
    document.head.append(cssMore);

    /* запит у чат: з віджета «Команди агенту» і з вузла «Запит агенту» в редакторі команд */
    window.SkRunPrompt = (text) => {
      if (!text) return;
      try { openApp("chat"); } catch (_) {}
      setTimeout(() => { const inp = document.querySelector("[data-chat]") || document.querySelector("#ask"), go = document.querySelector("[data-send]") || document.querySelector("#go"); if (inp && go) { inp.value = text; inp.dispatchEvent(new Event("input", { bubbles: true })); go.click(); } }, 500);
    };
    addEventListener("message", (e) => { if (e.origin === location.origin && e.data && e.data.type === "skynet-run-prompt") window.SkRunPrompt(String(e.data.text || "")); });

    document.addEventListener("click", (e) => {
      const t = e.target.closest && e.target.closest("#homeWidgets [data-qrun],#homeWidgets [data-shop],#homeWidgets [data-shopclear],#homeWidgets [data-pwnew],#homeWidgets [data-pwcopy]"); if (!t) return;
      const d = t.dataset;
      if (d.qrun != null) {
        const text = LS(QK, QDEF)[+d.qrun]; if (!text) return;
        try { openApp("chat"); } catch (_) {}
        setTimeout(() => { const inp = document.querySelector("[data-chat]") || document.querySelector("#ask"), go = document.querySelector("[data-send]") || document.querySelector("#go"); if (inp && go) { inp.value = text; inp.dispatchEvent(new Event("input", { bubbles: true })); go.click(); } }, 500);
      } else if (d.shop != null) { const l = LS(SK, []); if (l[+d.shop]) { l[+d.shop].done = t.checked; LSset(SK, l); refreshType("shopping"); } }
      else if (d.shopclear != null) { LSset(SK, LS(SK, []).filter((x) => !x.done)); refreshType("shopping"); }
      else if (d.pwnew != null) { pw = genPw(16, d.pwnew === "1"); refreshType("password"); }
      else if (d.pwcopy != null) { try { navigator.clipboard.writeText(pw); toast("Пароль скопійовано"); } catch (_) {} }
    });
    document.addEventListener("input", (e) => {
      const t = e.target; if (!t.matches) return;
      if (t.matches("#homeWidgets [data-convv]")) { const c = LS(UK, { k: Object.keys(CONV)[0] }); LSset(UK, { ...c, v: t.value }); clearTimeout(window.__convT); window.__convT = setTimeout(() => refreshType("convert"), 450); }
    });
    document.addEventListener("change", (e) => { const t = e.target; if (t.matches && t.matches("#homeWidgets [data-convk]")) { const c = LS(UK, { v: "" }); LSset(UK, { ...c, k: t.value }); refreshType("convert"); } });
    document.addEventListener("keydown", (e) => {
      const t = e.target; if (!t.matches || e.key !== "Enter" || !String(t.value || "").trim()) return;
      if (t.matches("#homeWidgets [data-qadd]")) { const l = LS(QK, QDEF); l.push(t.value.trim()); LSset(QK, l.slice(-10)); refreshType("quickcmd"); }
      if (t.matches("#homeWidgets [data-shopadd]")) { const l = LS(SK, []); l.push({ t: t.value.trim(), done: false }); LSset(SK, l.slice(-30)); refreshType("shopping"); }
    });

    document.addEventListener("click", (e) => {
      const t = e.target.closest && e.target.closest("#homeWidgets [data-ws]"); if (!t) return;
      const q = t.closest(".skw-b").querySelector("[data-wsq]").value.trim();
      if (q) openExternal(SITES[t.dataset.ws] + encodeURIComponent(q));
    });
    document.addEventListener("keydown", (e) => {
      const t = e.target; if (!t.matches || e.key !== "Enter") return;
      if (t.matches("#homeWidgets [data-wsq]") && t.value.trim()) openExternal(SITES.g + encodeURIComponent(t.value.trim()));
    });
    if (window.renderHomeWidgets) window.renderHomeWidgets(false);
  };
  const go = () => { if (window.SkWidgets && window.SkWidgets.TYPES && window.SkWidgets.TYPES.sysmon) start(); else setTimeout(go, 150); };
  if (window.SkWidgets) go(); else addEventListener("skw-ready", go, { once: true });
})();
