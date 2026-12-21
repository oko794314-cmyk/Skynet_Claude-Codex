/* Швидкий пошук (Ctrl K або «/»): усі розділи, вкладки налаштувань і дії в одному списку, по групах.
   Тут же швидкі дії для головної. Стрілки вгору/вниз обирають, Enter відкриває, Esc закриває. */
(() => {
  "use strict";
  const { $, $$, esc, icon, go, PAGES, GROUPS, Look, toast } = Neo;

  /* дочекатися, доки розділ намалюється, і зробити крок у ньому */
  function after(page, sel, fn) {
    go(page);
    let n = 0;
    const tick = () => { const el = $(sel); if (el) fn(el); else if (n++ < 30) setTimeout(tick, 40); };
    setTimeout(tick, 30);
  }
  const ACTS = [
    { id: "chat", label: "Новий чат", short: "Новий чат", icon: "chat", run: () => after("chat", "#newChat", (b) => b.click()) },
    { id: "task", label: "Нова задача", short: "Задача", icon: "plus", run: () => after("tasks", "#tTitle", (i) => i.focus()) },
    { id: "note", label: "Нова нотатка", short: "Нотатка", icon: "note", run: () => after("notes", "#nNew, [data-add]", (b) => b.click()) },
    { id: "proto", label: "Запустити протокол", short: "Протокол", icon: "play", run: () => go("protocols") },
    { id: "newproto", label: "Створити протокол", icon: "proto", run: () => after("protocols", "#pNew", (b) => b.click()) },
    { id: "topup", label: "Поповнити токени", icon: "coin", run: () => after("account", "#topup", (b) => b.click()) },
    { id: "theme", label: "Перемкнути світлу / темну тему", icon: "eye", run: () => { Look.set("theme", Look.s.theme === "dark" ? "light" : "dark"); toast(Look.s.theme === "dark" ? "Темна тема" : "Світла тема"); } },
    { id: "stop", label: "Зупинити Скайнета", icon: "stop", run: () => Neo.stopAgent() },
  ];
  Neo.QUICK = ACTS.filter((a) => a.short);
  Neo.act = (id) => { const a = ACTS.find((x) => x.id === id); if (a) a.run(); };

  function entries() {
    const list = [];
    GROUPS.forEach(([g, label]) => PAGES.filter((p) => p.g === g && !(p.opt && Look.s.hide[p.id])).forEach((p) =>
      list.push({ grp: "Розділи", label: p.label, sub: label, icon: p.icon, run: () => go(p.id) })));
    (Neo.SET_G || []).forEach(([g, tabs]) => tabs.forEach(([id, l, ic, sub]) =>
      list.push({ grp: "Налаштування", label: l, sub: g + " · " + sub, icon: ic, run: () => { Neo.setTab = id; go("settings"); } })));
    ACTS.forEach((a) => list.push({ grp: "Дії", label: a.label, sub: "", icon: a.icon, run: a.run }));
    return list;
  }

  Neo.palette = () => {
    if ($(".pal-bg")) return;
    const all = entries();
    const bg = document.createElement("div"); bg.className = "pal-bg";
    bg.innerHTML = `<div class="pal" role="dialog" aria-modal="true" aria-label="Швидкий пошук">
      <label class="pal-in">${icon("search")}<input id="palQ" placeholder="Куди перейти або що зробити?" autocomplete="off" aria-label="Пошук"><kbd class="hide-m">Esc</kbd></label>
      <div class="pal-list" id="palL" role="listbox"></div>
      <div class="pal-foot hide-m"><span><kbd>↑</kbd><kbd>↓</kbd> вибір</span><span><kbd>Enter</kbd> відкрити</span><span><kbd>Ctrl K</kbd> будь-де</span></div></div>`;
    document.body.appendChild(bg);
    const q = $("#palQ", bg), L = $("#palL", bg);
    let shown = [], sel = 0;
    const close = () => { bg.remove(); removeEventListener("keydown", key, true); };
    const pick = (i) => { const e = shown[i]; if (!e) return; close(); e.run(); };
    const paint = () => {
      const t = q.value.trim().toLowerCase();
      shown = all.filter((e) => !t || (e.label + " " + e.sub + " " + e.grp).toLowerCase().includes(t));
      sel = Math.min(sel, Math.max(0, shown.length - 1));
      let last = "", i = 0;
      L.innerHTML = shown.length ? shown.map((e) => { const h = e.grp !== last ? `<div class="pal-g">${esc(e.grp)}</div>` : ""; last = e.grp; const k = i++;
        return h + `<button class="pal-row ${k === sel ? "on" : ""}" role="option" aria-selected="${k === sel}" data-i="${k}"><span class="ic-box">${icon(e.icon)}</span><span class="grow"><b>${esc(e.label)}</b>${e.sub ? `<small>${esc(e.sub)}</small>` : ""}</span>${icon("right", "i chev")}</button>`; }).join("")
        : `<div class="empty">Нічого не знайшов. Спробуй інше слово.</div>`;
      const on = $(".pal-row.on", L); if (on) on.scrollIntoView({ block: "nearest" });
    };
    const key = (e) => {
      if (e.key === "Escape") { e.preventDefault(); close(); }
      else if (e.key === "ArrowDown") { e.preventDefault(); sel = Math.min(shown.length - 1, sel + 1); paint(); }
      else if (e.key === "ArrowUp") { e.preventDefault(); sel = Math.max(0, sel - 1); paint(); }
      else if (e.key === "Enter") { e.preventDefault(); pick(sel); }
    };
    addEventListener("keydown", key, true);
    q.addEventListener("input", () => { sel = 0; paint(); });
    L.addEventListener("click", (e) => { const b = e.target.closest("[data-i]"); if (b) pick(+b.dataset.i); });
    bg.addEventListener("click", (e) => { if (e.target === bg) close(); });
    paint(); q.focus();
  };

  addEventListener("keydown", (e) => {
    const typing = e.target.closest && e.target.closest("input,textarea,[contenteditable=true],[contenteditable='']");
    if ((e.ctrlKey || e.metaKey) && !e.altKey && (e.key === "k" || e.key === "K" || e.code === "KeyK")) { e.preventDefault(); Neo.palette(); }
    else if (e.key === "/" && !typing && !$(".pal-bg") && !$(".modal-bg")) { e.preventDefault(); Neo.palette(); }
  });
  document.addEventListener("click", (e) => { if (e.target.closest("#findBtn,#findSide")) Neo.palette(); });
})();
