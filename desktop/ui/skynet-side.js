/* Бокова панель як у Notion: усе, що є в Skynet, в одному місці. Згорнута стає смужкою значків; доку знизу немає. */
(() => {
  "use strict";
  if (/\/(island|toast|zone|overlay)\.html$/.test(location.pathname) || !document.getElementById("dock")) return;
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const I = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
  const P = {
    home: "M4 11l8-7 8 7M6 10v9h12v-9", chat: "M5 5h14v11H10l-5 4z", notes: "M7 3h10v18H7zM10 8h4M10 12h4", cmd: "M5 5h6v6H5zM13 13h6v6h-6zM8 11v3a2 2 0 0 0 2 2h3",
    plug: "M9 3v5M15 3v5M7 8h10v3a5 5 0 0 1-10 0zM12 16v5", morning: "M4 17h16M7 17a5 5 0 0 1 10 0M12 5v3M5 9l2 2M19 9l-2 2", feed: "M5 6h14M5 12h14M5 18h9",
    evening: "M20 14A8 8 0 1 1 10 4a7 7 0 0 0 10 10z", bubbles: "M8 6a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM17 11a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM16 3a2 2 0 1 0 0 4 2 2 0 0 0 0-4z",
    mode: "M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM12 12l4-4", tidy: "M4 7h6l2 2h8v10H4z", set: "M4 8h9M17 8h3M4 16h3M11 16h9M15 5v6M9 13v6", search: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4",
    music: "M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM12 10.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3z", watch: "M4 10h16v9H4zM4 10l-.6-3 15.400-3 .6 3zM9 6.800l2 2.800M14 5.800l2 2.800",
    focus: "M12 3c1 4 6 5 6 11a6 6 0 0 1-12 0c0-3 2-4 2-6 2 1 3 2 3 3 1-2 1-5 1-8z", week: "M5 6h14v14H5zM5 10h14M9 4v4M15 4v4", capsule: "M7 4h10M7 20h10M8 4c0 5 8 6 8 8s-8 3-8 8M16 4c0 5-8 6-8 8s8 3 8 8",
    memory: "M12 5v14M12 5a3 3 0 0 0-5 1.500 3 3 0 0 0-2 5 3 3 0 0 0 2 5 3 3 0 0 0 5 2.500M12 5a3 3 0 0 1 5 1.500 3 3 0 0 1 2 5 3 3 0 0 1-2 5 3 3 0 0 1-5 2.500", show: "M3 7h12v10H3zM15 11l6-4v10l-6-4", lens: "M10 4a6 6 0 1 0 0 12 6 6 0 0 0 0-12zM14.500 14.500 20 20",
    fold: "M5 5v14M19 12H9M13 8l-4 4 4 4", open: "M19 5v14M5 12h10M11 8l4 4-4 4", add: "M12 5v14M5 12h14", more: "M9 6l6 6-6 6",
  };
  const tab = (id) => { if (window.SkViews) SkViews.close(); openApp(id); };
  const closeNodes = () => { if (document.querySelector(".skn.on")) SkNodes.close(); };
  const home = () => { if (window.SkViews) SkViews.close(); const w = WINS.find((x) => x.main); if (w) { w.active = "home"; renderWin(w); } };
  const view = (k) => () => { closeNodes(); SkViews.open(k); };
  const mood = (k, name) => ({ id: k, name, go: () => { closeNodes(); if (window.SkViews) SkViews.close(); window.SkMood.open(k); } });
  const later = (fn) => setTimeout(fn, 320);
  const scenarios = () => window.SkBackend.api("/scenarios").catch(() => []);
  const ITEMS = [
    ["Робоче", [
      { id: "home", name: "Головна", go: home },
      { id: "chat", name: "Чат", go: () => tab("chat"), kids: async () => [
        { name: "Новий чат", icon: "add", go: () => { tab("chat"); later(() => { const t = TABS.find((x) => x.app === "chat"); if (t) newChatIn(t.id); }); } },
        ...chatList().filter((c) => (c.msgs || []).length).slice(0, 5).map((c) => ({ name: c.t || c.title || "Чат", go: () => { tab("chat"); later(() => { const t = TABS.find((x) => x.app === "chat"); if (t) openChatIn(t.id, c.id); }); } })),
        { name: "Сховати чи показати список", icon: "search", go: () => { tab("chat"); document.body.classList.toggle("sd-nochats"); dispatchEvent(new Event("resize")); } },
      ] },
      { id: "notes", name: "Нотатки", go: () => tab("notes"), kids: async () => NB.map((n, i) => ({ name: n.t, dot: !!String(n.x || "").trim(), go: () => { tab("notes"); later(() => { const b = document.querySelector(`.nt-back[data-n="${i}"]`); if (b) b.click(); }); } })) },
      { id: "cmd", name: "Команди", go: () => tab("cmd"), kids: async () => [
        { name: "Новий сценарій", icon: "add", go: () => { if (window.SkSentence) SkSentence.reset(); tab("cmd"); } },
        ...(await scenarios()).map((s) => ({ name: s.name, go: () => { tab("cmd"); later(() => SkNodes.open(s)); } })),
      ] },
      { id: "plug", name: "Плагіни", go: () => tab("plug") },
    ]],
    ["Під настрій", [
      mood("music", "Музика"), mood("watch", "Що глянути"), mood("focus", "Зосередитись"), mood("week", "Тиждень"), mood("capsule", "Капсула часу"),
      { id: "morning", name: "Брифінг", go: view("morning") }, { id: "feed", name: "Стрічка дня", go: view("feed") }, { id: "evening", name: "Я вдома", go: view("evening") },
      { id: "bubbles", name: "Програми", go: view("bubbles") }, { id: "mode", name: "Режими", go: () => { if (window.SkViews) SkViews.close(); openApp("mode"); } }, { id: "tidy", name: "Прибрати стіл", go: view("tidy") },
    ]],
    ["Скайнет", [mood("memory", "Пам'ять"), mood("show", "Покажи раз"), mood("lens", "Лінза"), { id: "set", name: "Налаштування", go: () => tab("set") }]],
  ];
  const ALL = ITEMS.flatMap((g) => g[1]);
  const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch (_) { return d; } };
  let opened = read("skynet.side.open", []), shown = read("skynet.side", true), query = "", kids = {};

  const side = document.createElement("aside"); side.id = "skSide"; side.setAttribute("aria-label", "Бокова панель");
  side.innerHTML = `<header><img src="look/mascot.png" alt=""><b>SkyNet</b><button data-fold aria-label="Згорнути панель" title="Згорнути (Ctrl+\\)">${I(P.fold)}</button></header>
    <label class="sd-find">${I(P.search)}<input type="search" placeholder="Знайти сторінку" autocomplete="off" aria-label="Знайти сторінку"></label><nav></nav>
    <button class="sd-me" data-me><span></span><div><b></b><small>Пропуск у Skynet</small></div>${I(P.more)}</button>`;
  document.body.append(side);
  const nav = side.querySelector("nav"), find = side.querySelector("input");

  const match = (s) => !query || String(s).toLowerCase().includes(query);
  function draw() {
    nav.innerHTML = ITEMS.map(([group, items]) => {
      const rows = items.map((it) => {
        const sub = kids[it.id] || [], hit = sub.map((k, i) => [k, i]).filter(([k]) => query && match(k.name)), isOpen = query ? hit.length > 0 : opened.includes(it.id);
        if (!match(it.name) && !hit.length) return "";
        const list = !isOpen ? "" : `<div class="sd-kids">${(query ? hit : sub.map((k, i) => [k, i])).map(([k, i]) => `<button data-kid="${it.id}:${i}">${k.icon ? I(P[k.icon]) : ""}<span>${esc(k.name)}</span>${k.dot ? "<i></i>" : ""}</button>`).join("")}</div>`;
        return `<div class="sd-row" data-row="${it.id}"><button data-go="${it.id}" title="${it.name}">${I(P[it.id])}<span>${it.name}</span></button>${it.kids ? `<button class="sd-more" data-more="${it.id}" aria-expanded="${isOpen}" aria-label="Розгорнути ${it.name}">${I(P.more)}</button>` : ""}</div>${list}`;
      }).join("");
      return rows ? `${group ? `<h6>${group}</h6>` : "<hr>"}${rows}` : "";
    }).join("") || `<p>Такої сторінки немає</p>`;
    mark();
  }
  async function load(id) { const it = ALL.find((x) => x.id === id); try { kids[id] = await it.kids(); } catch (_) { kids[id] = []; } draw(); }
  function current() {
    if (window.SkMood && SkMood.now()) return SkMood.now();
    const v = document.querySelector(".lv-view:not(.out)"); if (v) return v.classList[1];
    const w = WINS.find((x) => x.main); if (!w || w.active === "home") return "home";
    const t = tabById(w.active); return t ? t.app : "home";
  }
  function mark() {
    const now = current();
    nav.querySelectorAll("[data-row]").forEach((r) => r.classList.toggle("on", r.dataset.row === now));
    const p = window.SkAccount ? SkAccount.get() : {}, name = (p.name || "").trim();
    side.querySelector(".sd-me b").textContent = name || "Без імені"; side.querySelector(".sd-me span").textContent = (name || "S").charAt(0).toUpperCase();
  }
  function show(v) { // v — широка панель чи смужка значків
    shown = v; localStorage.setItem("skynet.side", JSON.stringify(v));
    document.body.classList.add("has-side"); document.body.classList.toggle("side-min", !v); document.documentElement.style.setProperty("--side", v ? "268px" : "88px");
    const fold = side.querySelector("[data-fold]"); fold.innerHTML = I(v ? P.fold : P.open); fold.title = (v ? "Згорнути" : "Розгорнути") + " (Ctrl+\\)"; fold.setAttribute("aria-label", fold.title);
    dispatchEvent(new Event("resize"));
  }
  side.addEventListener("click", (e) => {
    const b = e.target.closest("button"); if (!b) return;
    const d = b.dataset;
    if (window.SkMood && (d.go || d.kid || "me" in d)) SkMood.close();
    if ("fold" in d) return show(!shown);
    if ("me" in d) { tab("me"); return setTimeout(mark, 80); }
    if (d.go && !shown) b.blur();
    if (d.more) { opened = opened.includes(d.more) ? opened.filter((x) => x !== d.more) : [...opened, d.more]; localStorage.setItem("skynet.side.open", JSON.stringify(opened)); return opened.includes(d.more) ? load(d.more) : draw(); }
    if (d.kid) { const [id, i] = d.kid.split(":"); closeNodes(); kids[id][+i].go(); }
    else if (d.go) { closeNodes(); ALL.find((x) => x.id === d.go).go(); }
    query = ""; find.value = ""; setTimeout(() => (d.kid ? load(d.kid.split(":")[0]) : draw()), 700);
  });
  find.addEventListener("input", async () => { query = find.value.trim().toLowerCase(); if (query) await Promise.all(ALL.filter((x) => x.kids && !kids[x.id]).map(async (x) => { kids[x.id] = await x.kids().catch(() => []); })); draw(); });
  find.addEventListener("keydown", (e) => {
    if (e.key === "Enter") { const first = nav.querySelector("[data-go], [data-kid]"); if (first) first.click(); }
  });
  // раніше за інші обробники Esc: інакше пошук лишався з набраним словом
  addEventListener("keydown", (e) => { if (e.key === "Escape" && e.target === find) { e.preventDefault(); e.stopImmediatePropagation(); find.value = query = ""; find.blur(); draw(); } }, true);
  addEventListener("keydown", (e) => { if (e.ctrlKey && e.code === "Backslash") { e.preventDefault(); show(!shown); } });
  show(shown);
  draw();
  setTimeout(() => opened.forEach(load), 1200);
  setInterval(() => { if (!document.hidden) mark(); }, 500);
})();
