/* Серцевина: дані, переходи між сторінками, шари. Сторінка = функція mount(root, ctx); усе, що вона запустила,
   ctx сам прибирає під час переходу, тому швидкі перемикання нічого не ламають. */
"use strict";
const SK = (() => {
  const $ = (s, el = document) => el.querySelector(s), $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const uid = () => Math.random().toString(36).slice(2, 9);
  const P = {
    home: "M4 11l8-7 8 7M6 10v9h12v-9", chat: "M5 5h14v11H10l-5 4z", notes: "M7 3h10v18H7zM10 8h4M10 12h4", flow: "M8 3h8v5H8zM8 16h8v5H8zM12 8v8", web: "M12 12m-2.5 0a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0-5 0M12 3v6M12 15v6M4 7l6 3.5M14 13.500l6 3.500M4 17l6-3.500M14 10.500L20 7",
    memory: "M6 3h8l4 4v14H6zM14 3v4h4M9 12h6M9 16h4", morning: "M4 17h16M7 17a5 5 0 0 1 10 0M12 5v3M5 9l2 2M19 9l-2 2", feed: "M5 6h14M5 12h14M5 18h9", evening: "M20 14A8 8 0 1 1 10 4a7 7 0 0 0 10 10z",
    apps: "M5 5h5v5H5zM14 5h5v5h-5zM5 14h5v5H5zM14 14h5v5h-5z", mode: "M12 4a8 8 0 1 0 0 16a8 8 0 1 0 0-16M12 12l4-4", tidy: "M4 7h6l2 2h8v10H4z", set: "M4 8h9M17 8h3M4 16h3M11 16h9M15 5v6M9 13v6", search: "M11 4a7 7 0 1 0 0 14a7 7 0 1 0 0-14M20 20l-4-4",
    fold: "M5 5v14M19 12H9M13 8l-4 4 4 4", plus: "M12 5v14M5 12h14", x: "M6 6l12 12M18 6L6 18", play: "M8 5l11 7-11 7z", pause: "M8 5v14M16 5v14", send: "M12 19V6M6 11l6-6 6 6", stop: "M7 7h10v10H7z",
    trash: "M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13", game: "M7 8h10a4 4 0 0 1 4 4v1a3 3 0 0 1-5 2l-1-1H9l-1 1a3 3 0 0 1-5-2v-1a4 4 0 0 1 4-4zM8 11v3M6.500 12.500h3", check: "M5 7l2 2 3-4M5 16l2 2 3-4M13 7h6M13 16h6",
    clock: "M12 4a8 8 0 1 0 0 16a8 8 0 1 0 0-16M12 8v4l3 2", cpu: "M7 7h10v10H7zM10 3v4M14 3v4M10 17v4M14 17v4M3 10h4M3 14h4M17 10h4M17 14h4", note: "M9 18V5l10-2v13M9 18a3 3 0 1 1-6 0a3 3 0 1 1 6 0M19 16a3 3 0 1 1-6 0a3 3 0 1 1 6 0",
    vol: "M4 9v6h4l5 4V5L8 9zM17 9c1.500 2 1.500 4 0 6", say: "M4 5h16v11H9l-5 4zM8 10h8", globe: "M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18", list: "M4 6h16M4 12h16M4 18h16",
  };
  const icon = (k) => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="${P[k]}"/></svg>`;
  /* значки програм: впізнавана форма й кольорова обводка самої програми */
  const APPS = {
    chrome: ["Chrome", "#E8B23C", '<circle cx="12" cy="12" r="9" fill="none" stroke="#DB4437" stroke-width="2"/><path d="M4.500 17A9 9 0 0 0 11 21l3-5.500" fill="none" stroke="#0F9D58" stroke-width="2"/><path d="M21 12a9 9 0 0 1-10 9" fill="none" stroke="#F4B400" stroke-width="2"/><circle cx="12" cy="12" r="3.500" fill="#4285F4"/>'],
    blender: ["Blender", "#EA7600", '<circle cx="14" cy="13.500" r="6.500" fill="none" stroke="#EA7600" stroke-width="2.200"/><circle cx="14" cy="13.500" r="2.600" fill="#3D7FC4"/><path d="M3 15.500L12 8H6M9 4l6 4" fill="none" stroke="#EA7600" stroke-width="2.200" stroke-linecap="round"/>'],
    code: ["VS Code", "#3AA0E8", '<path d="M16.500 3L21 5v14l-4.500 2L7 12zM16.500 8L11 12l5.500 4zM7 12l-3.500 3M7 12L3.500 9" fill="none" stroke="#3AA0E8" stroke-width="2" stroke-linejoin="round"/>'],
    cs2: ["Counter-Strike 2", "#E8A33D", '<circle cx="14" cy="5" r="2.300" fill="#E8A33D"/><path d="M4 9.500l7-1 4 2 5-1.500M11 9l1 6-4 6M12 15l4 2 1 4" fill="none" stroke="#E8A33D" stroke-width="2.300" stroke-linecap="round" stroke-linejoin="round"/>'],
    discord: ["Discord", "#5865F2", '<path d="M7 6c3-1.500 7-1.500 10 0c2.500 3.500 3.500 7 3 11c-1.500 1.200-3 2-4.500 2l-1-2c-1.500.4-3.500.4-5 0l-1 2c-1.500 0-3-.8-4.500-2c-.5-4 .5-7.500 3-11z" fill="#5865F2"/><circle cx="9.200" cy="12.500" r="1.600" fill="#1D1815"/><circle cx="14.800" cy="12.500" r="1.600" fill="#1D1815"/>'],
    telegram: ["Telegram", "#2AABEE", '<path d="M3 11.500L20 5l-3 14-5-4-3 3v-5l8-6-10 5z" fill="#2AABEE"/>'],
    steam: ["Steam", "#66C0F4", '<circle cx="12" cy="12" r="9" fill="none" stroke="#66C0F4" stroke-width="2"/><circle cx="15" cy="9" r="3" fill="none" stroke="#66C0F4" stroke-width="1.800"/><circle cx="8.500" cy="15" r="2.200" fill="#66C0F4"/><path d="M10 14l3-3" stroke="#66C0F4" stroke-width="2"/>'],
    figma: ["Figma", "#A259FF", '<path d="M9 3h3v6H9a3 3 0 0 1 0-6z" fill="#F24E1E"/><path d="M12 3h3a3 3 0 0 1 0 6h-3z" fill="#FF7262"/><path d="M9 9h3v6H9a3 3 0 0 1 0-6z" fill="#A259FF"/><circle cx="15" cy="12" r="3" fill="#1ABCFE"/><path d="M9 15h3v3a3 3 0 1 1-3-3z" fill="#0ACF83"/>'],
    excel: ["Excel", "#21A366", '<path d="M8 3h11v18H8z" fill="none" stroke="#21A366" stroke-width="2"/><path d="M3 7h9v10H3z" fill="#21A366"/><path d="M5.500 9.500l4 5M9.500 9.500l-4 5" stroke="#fff" stroke-width="1.700"/>'],
    git: ["Git", "#F05033", '<path d="M12 2.500l9.500 9.500-9.500 9.500L2.500 12z" fill="#F05033"/><path d="M9 7l6 6M11 9v7" stroke="#fff" stroke-width="1.600"/><circle cx="11" cy="16" r="1.600" fill="#fff"/><circle cx="15" cy="13" r="1.600" fill="#fff"/>'],
  };
  const app = (id, cls = "") => { const a = APPS[id] || ["?", "#A69789", ""]; return `<span class="app-ic ${cls}" style="--c:${a[1]}"><svg viewBox="0 0 24 24" aria-hidden="true">${a[2]}</svg></span>`; };

  /* дані прототипу живуть окремо від справжніх даних Skynet */
  const KEY = "skn2";
  const DEF = () => ({
    side: false, accent: "#F0B486", calm: false, autonomy: 0, tour: false, widgets: ["games", "tasks", "focus", "pc", "music"],
    tasks: [{ id: uid(), t: "Подзвонити Олегу о 18:30", done: false }, { id: uid(), t: "Доробити макет", done: true }],
    notes: ["Загальне", "Ідеї", "Справи", "Робота", "Дім", "Покупки", "Читати", "Особисте"].map((t, i) => ({ id: uid(), t, lines: i === 5 ? [{ c: false, t: "Хліб" }, { c: true, t: "Кава" }] : [{ t: "" }] })),
    chats: [], chat: null, mode: "work", warm: 0, volume: 40,
  });
  let S;
  try { S = Object.assign(DEF(), JSON.parse(localStorage.getItem(KEY) || "{}")); } catch (_) { S = DEF(); }
  let st = 0;
  const flush = () => { clearTimeout(st); try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (_) {} };
  const save = () => { clearTimeout(st); st = setTimeout(flush, 200); };
  addEventListener("pagehide", flush);

  const pages = {}, MENU = [["", ["home", "chat", "notes", "flow", "web", "memory"]], ["Під настрій", ["morning", "feed", "evening", "bubbles", "mode", "tidy"]], ["", ["set"]]];
  let now = null, cleanups = [];
  function go(id, arg) {
    if (!pages[id]) id = "home";
    closeLayer(); cleanups.splice(0).forEach((f) => { try { f(); } catch (e) { console.error(e); } });
    now = id;
    const main = $("#main"), root = document.createElement("section");
    const ctx = {
      arg, every: (ms, fn) => { const t = setInterval(fn, ms); cleanups.push(() => clearInterval(t)); return t; },
      later: (ms, fn) => { const t = setTimeout(fn, ms); cleanups.push(() => clearTimeout(t)); return t; },
      clean: (fn) => cleanups.push(fn), alive: () => root.isConnected,
    };
    root.className = "page"; main.replaceChildren(root);
    try { pages[id].mount(root, ctx); }
    catch (e) { console.error(e); root.innerHTML = `<div class="empty"><h2>Щось пішло не так</h2><p class="mut">${esc(e.message)}</p></div>`; }
    side();
  }
  function side() {
    const el = $("#side"); el.classList.toggle("min", S.side);
    if (!el.firstChild) {
      el.innerHTML = `<div class="top"><b>SkyNet</b><button class="ib" data-fold title="Згорнути (Ctrl+\\)" aria-label="Згорнути або розгорнути панель">${icon("fold")}</button></div>
        <button class="find" data-find title="Пошук (Ctrl+K)">${icon("search")}<span>Знайти сторінку</span><kbd>Ctrl K</kbd></button>
        <nav>${MENU.map(([g, ids]) => `${g ? `<h6>${g}</h6>` : ""}<hr>${ids.map((id) => `<button class="it" data-go="${id}" title="${pages[id].title}">${icon(pages[id].icon)}<span class="nm">${pages[id].title}</span></button>`).join("")}`).join("")}</nav>
        <button class="me" data-go="me" title="Акаунт"><span class="ava">Т</span><span class="nm"><b>Твоє ім'я</b><br><span class="mut sm">Пропуск у SkyNet</span></span></button>`;
      el.onclick = (e) => {
        const b = e.target.closest("button"); if (!b) return;
        if (b.dataset.go) go(b.dataset.go);
        else if ("fold" in b.dataset) { S.side = !S.side; save(); el.classList.toggle("min", S.side); }
        else if ("find" in b.dataset) palette();
      };
    }
    $$("[data-go]", el).forEach((b) => (b.dataset.go === now ? b.setAttribute("aria-current", "page") : b.removeAttribute("aria-current")));
  }

  /* один шар на все: нове вікно замінює попереднє, Esc і клік поза ним закривають */
  function closeLayer() { $("#layer").replaceChildren(); }
  function modal(html, cls = "") {
    const s = document.createElement("div"); s.className = "scrim " + cls;
    s.innerHTML = `<div class="modal ${cls === "pal" ? "pal" : ""}" role="dialog" aria-modal="true">${html}</div>`;
    s.addEventListener("pointerdown", (e) => { if (e.target === s) closeLayer(); });
    $("#layer").replaceChildren(s);
    return s.firstChild;
  }
  function confirmBox(title, text, yes, fn) {
    const m = modal(`<h3>${esc(title)}</h3><p class="mut">${esc(text)}</p><div class="row" style="justify-content:flex-end;margin-top:18px"><button class="btn" data-n>Скасувати</button><button class="btn p" data-y>${esc(yes)}</button></div>`);
    $("[data-n]", m).onclick = closeLayer; $("[data-y]", m).onclick = () => { closeLayer(); fn(); };
  }
  function toast(text, action, fn) {
    const t = document.createElement("div"); t.className = "toast"; t.innerHTML = `<span>${esc(text)}</span>${action ? `<button>${esc(action)}</button>` : ""}`;
    const box = $("#toasts"); box.append(t); while (box.children.length > 3) box.firstChild.remove();
    const off = () => { t.classList.add("out"); setTimeout(() => t.remove(), 300); };
    if (action) t.querySelector("button").onclick = () => { fn(); t.remove(); };
    setTimeout(off, action ? 6000 : 2800);
  }
  function palette() {
    const all = [...MENU.flatMap((g) => g[1]), "me"];
    const m = modal(`<input placeholder="Куди перейти?" aria-label="Пошук сторінки"><div></div>`, "pal"), q = $("input", m), list = m.lastChild;
    let sel = 0, hit = [];
    const draw = () => { hit = all.filter((id) => pages[id].title.toLowerCase().includes(q.value.trim().toLowerCase())); sel = Math.min(sel, Math.max(0, hit.length - 1));
      list.innerHTML = hit.map((id, i) => `<button class="it ${i === sel ? "on" : ""}" data-id="${id}">${icon(pages[id].icon)}${pages[id].title}</button>`).join("") || '<p class="mut" style="padding:8px">Нічого не знайшлось</p>'; };
    q.oninput = () => { sel = 0; draw(); };
    q.onkeydown = (e) => { if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); sel = (sel + (e.key === "ArrowDown" ? 1 : -1) + hit.length) % (hit.length || 1); draw(); } if (e.key === "Enter" && hit[sel]) go(hit[sel]); };
    list.onclick = (e) => { const b = e.target.closest("[data-id]"); if (b) go(b.dataset.id); };
    draw(); q.focus();
  }
  const head = (title, sub, extra = "") => `<div class="head"><div><h1>${title}</h1><p>${sub}</p></div>${extra}</div>`;
  const look = () => { document.documentElement.style.setProperty("--acc", S.accent); document.body.classList.toggle("calm", S.calm); };

  addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeLayer();
    if (e.ctrlKey && e.code === "KeyK") { e.preventDefault(); palette(); }
    if (e.ctrlKey && e.code === "Backslash") { e.preventDefault(); $("#side [data-fold]").click(); }
  });
  function start() { look(); go("home"); if (!S.tour && window.SKTour) window.SKTour(); }
  return { $, $$, esc, uid, icon, app, APPS, S, save, flush, pages, go, modal, closeLayer, confirmBox, toast, head, look, start, reset: () => { localStorage.removeItem(KEY); removeEventListener("pagehide", flush); location.reload(); } };
})();
