/* Skynet: винести вікна «Чат» і «Нотатки» на робочий стіл Windows як окремі нативні вікна — і повернути назад.
   Вікно на столі — це той самий інтерфейс у режимі одного додатка (?win=chat / ?win=notes).
   Стан спільний: localStorage того ж origin + подія `storage`, службові повідомлення — BroadcastChannel.
   Токен backend сюди не потрапляє: нове вікно відкриває оболонка (Tauri) і кладе його в #-фрагмент адреси,
   який бере skynet-backend-bridge.js. Єдина команда оболонки — desk_window (open / close). */
(() => {
  "use strict";
  if (typeof ST === "undefined" || typeof WINS === "undefined" || typeof renderWin !== "function") return;

  const OK = { chat: "Чат", notes: "Нотатки" };
  const IPC = window.__TAURI__ && window.__TAURI__.core;
  const solo = OK[new URLSearchParams(location.search).get("win")] ? new URLSearchParams(location.search).get("win") : null;
  const bc = "BroadcastChannel" in window ? new BroadcastChannel("skynet-desk") : null;
  const popped = new Set(); // додатки, що зараз на столі (для головного вікна)
  const CHAT_KEY = "skynet.pop.chat";
  const say = (t) => { try { toast(t); } catch (_) {} };
  const desk = (action, name, taskbar, x, y, w, h) =>
    IPC ? IPC.invoke("desk_window", { action, name, taskbar, x, y, w, h }) : Promise.reject(new Error("Окремі вікна доступні лише в застосунку Skynet"));
  const post = (m) => { try { bc && bc.postMessage(m); } catch (_) {} };

  /* ---------- спільний стан між вікнами ---------- */
  let dirty = false;
  function refreshShared() {
    if (document.hasFocus()) { dirty = true; return; } // не перемальовуємо те, що користувач зараз редагує
    dirty = false;
    WINS.forEach((w) => { try { const t = tabById(w.active); if (t && OK[t.app]) renderWin(w); } catch (_) {} });
  }
  addEventListener("focus", () => { if (dirty) { dirty = false; /* свіжі дані підтягнуться при наступній дії */ } });
  addEventListener("storage", (e) => {
    try {
      if (e.key === KEY && e.newValue) {
        const keep = ST.providers; // ключі провайдерів не зберігаються — стан підключення лишаємо власний
        Object.assign(ST, JSON.parse(e.newValue));
        ST.providers = keep;
        refreshShared();
      } else if (typeof NB_KEY !== "undefined" && e.key === NB_KEY && e.newValue) {
        const v = JSON.parse(e.newValue);
        if (Array.isArray(v) && v.length) { NB = v; refreshShared(); }
      }
    } catch (_) {}
  });

  /* ---------- винести / повернути ---------- */
  async function popOut(tid, x, y) {
    const t = tabById(tid);
    if (!t || !OK[t.app]) return;
    if (t.app === "chat") {
      try { ensureChatFor(t); } catch (_) {}
      try { localStorage.setItem(CHAT_KEY, t.data.chatId || ""); } catch (_) {}
      post({ t: "chat", id: t.data.chatId || "" }); // якщо вікно чату на столі вже є — воно перемкнеться на цей чат
    }
    try { save(); } catch (_) {}
    try { saveNB(); } catch (_) {}
    try { await desk("open", t.app, undefined, x, y); } catch (e) { say(String((e && e.message) || e)); return; }
    popped.add(t.app);
    closeTabById(tid);
  }

  function dockBack() {
    const app = solo, t = tabById(WINS[0] && WINS[0].active);
    post({ t: "dock", app, chatId: t && t.data ? t.data.chatId : "" });
    try { save(); saveNB(); } catch (_) {}
    desk("close").catch((e) => say(String((e && e.message) || e)));
  }

  bc && (bc.onmessage = (ev) => {
    const m = ev.data || {};
    if (solo) {
      if (m.t === "who") post({ t: "up", app: solo });
      if (m.t === "chat" && solo === "chat" && m.id) {
        const w = WINS.find((x) => x.main), t = w && tabById(w.active);
        if (t) { t.data.chatId = m.id; renderWin(w); }
      }
      return;
    }
    if (m.t === "up" && OK[m.app]) popped.add(m.app);
    else if (m.t === "down") popped.delete(m.app);
    else if (m.t === "dock" && OK[m.app]) {
      popped.delete(m.app);
      openApp(m.app);
      if (m.app === "chat" && m.chatId) {
        const w = WINS.find((x) => x.main), t = w && w.tabIds.map(tabById).find((x) => x.app === "chat");
        if (t) { t.data.chatId = m.chatId; renderWin(w); }
      }
    }
  });
  if (solo) { addEventListener("sk-dockback", dockBack); post({ t: "up", app: solo }); addEventListener("pagehide", () => post({ t: "down", app: solo })); }
  else post({ t: "who" });

  /* додаток уже на столі — не відкриваємо дубль, а піднімаємо вікно */
  window.SkPopout = { can: (app) => !!(IPC && OK[app]), out: (tid) => popOut(tid) }; // меню навігації
  const baseOpen = window.openApp;
  window.openApp = function (app, opts) {
    if (solo) { if (app === solo) return baseOpen.apply(this, arguments); say("Це відкривається в головному вікні"); return; }
    if (popped.has(app)) {
      if (app === "chat" && opts && opts.data && opts.data.chatId) post({ t: "chat", id: opts.data.chatId });
      desk("open", app).catch(() => { popped.delete(app); baseOpen.call(this, app, opts); });
      return;
    }
    return baseOpen.apply(this, arguments);
  };

  const css = document.createElement("style");
  css.textContent = `
html.solo,html.solo body{background:transparent!important}
html.solo #home,html.solo #dock,html.solo #notch,html.solo #side,html.solo #sideTrig,html.solo #trash,html.solo #homeWidgets,html.solo .mark,html.solo #toplabels,html.solo #skRail,html.solo #skRailZone,html.solo #skUpd,html.solo .approved-island-frame,html.solo #skEdgeB,html.solo #skEdgeL{display:none!important}
/* вікно на столі виглядає так само, як усередині Skynet: м'яка плаваюча панель із заокругленнями, тінню й анімаціями */
html.solo .win.main{position:fixed!important;inset:12px!important;width:auto!important;height:auto!important;left:12px!important;top:12px!important;border-radius:20px!important;overflow:hidden;background:color-mix(in srgb,var(--surf) 96%,transparent)!important;border:1px solid var(--line)!important;box-shadow:0 24px 60px -18px rgba(0,0,0,.65),0 0 0 1px color-mix(in srgb,var(--acc) 14%,transparent)!important;pointer-events:auto!important;animation:soloIn .42s cubic-bezier(.2,.9,.25,1.05) both}
html.solo.max .win.main{inset:0!important;border-radius:0!important}
html.solo .win.main .tbar{display:flex!important;margin:0!important;height:48px!important;border-radius:0!important;border:0!important;border-bottom:1px solid var(--line)!important;background:color-mix(in srgb,var(--ink) 4%,transparent)!important;box-shadow:none!important;-webkit-app-region:drag}
html.solo .win.main .tbar button,html.solo .win.main .tbar .tabs{-webkit-app-region:no-drag}
html.solo .win.main .body.flush{margin:0!important;border:0!important;border-radius:0!important;box-shadow:none!important}
html.solo .win.main .wb{display:flex!important}
html.solo .win.main .wb [data-act="full"]{display:grid!important}
.solo-rz{position:fixed;z-index:9999}
@keyframes soloIn{from{opacity:0;transform:scale(.965) translateY(8px)}to{opacity:1;transform:none}}`;
  document.head.appendChild(css);

  /* ---------- перетягнути вкладку/вікно за межі вікна Skynet (або до самого краю) — і вона стає окремим вікном ---------- */
  let drag = null;
  const edge = 2;
  const outside = (e) => e.clientX <= edge || e.clientY <= 0 || e.clientX >= innerWidth - edge || e.clientY >= innerHeight - edge;
  if (!solo) {
    document.addEventListener("pointerdown", (e) => {
      drag = null;
      if (e.button !== 0) return;
      const grip = e.target.closest(".sw-it [data-tab], .win:not(.main) .tbar .tab[data-tab], .win.main .ctab");
      const bar = !grip && e.target.closest(".win:not(.main) .tbar");
      let tid = grip && grip.dataset.tab;
      if (!tid && (grip || (bar && !e.target.closest("button")))) {
        const w = WINS.find((x) => x.el === (grip || bar).closest(".win"));
        tid = w && w.active;
      }
      const t = tid && tabById(tid);
      if (!t || !OK[t.app]) return;
      drag = { tid, sx: e.clientX, sy: e.clientY, moved: false };
    }, true);
    document.addEventListener("pointermove", (e) => {
      if (!drag) return;
      if (!drag.moved && Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) > 6) drag.moved = true;
      if (drag.moved && e.buttons === 0) drag = null; // кнопку вже відпущено поза вікном — не лишаємо «залипле» перетягування
    }, true);
    document.addEventListener("pointerup", (e) => {
      const d = drag; drag = null;
      if (!d || !d.moved || !outside(e)) return;
      const k = window.devicePixelRatio || 1;
      popOut(d.tid, Math.round(e.screenX * k), Math.round(e.screenY * k));
    }, true);
    document.addEventListener("pointercancel", () => { drag = null; }, true);
    // курсор покинув вікно Skynet із затиснутою кнопкою — це і є «винести за межі»: без захоплення вказівника, що ламало інші перетягування
    document.documentElement.addEventListener("pointerleave", (e) => {
      const d = drag; if (!d || !d.moved || e.buttons !== 1) return;
      drag = null; const k = window.devicePixelRatio || 1;
      popOut(d.tid, Math.round(e.screenX * k), Math.round(e.screenY * k));
    });
  }

  /* ---------- режим одного додатка (вікно на столі) ---------- */
  if (solo) {
    document.documentElement.classList.add("solo");
    document.title = "Скайнет — " + OK[solo];
    const data = {};
    if (solo === "chat") { try { const id = localStorage.getItem(CHAT_KEY); if (id) data.chatId = id; } catch (_) {} }
    const m = ensureMain();
    const t = addTabTo(m, solo, data);
    m.active = t.id;
    renderWin(m);

    // власні рамка й керування: перетягування за заголовок, згорнути / розгорнути / закрити, зміна розміру за краї
    const bad = (e) => say(String((e && e.message) || e));
    document.addEventListener("pointerdown", (e) => {
      const bar = e.target.closest && e.target.closest(".win.main .tbar");
      if (!bar || e.button !== 0 || e.target.closest("button,.tabs,input")) return;
      desk("drag").catch(bad);
    }, true);
    document.addEventListener("dblclick", (e) => { if (e.target.closest && e.target.closest(".win.main .tbar") && !e.target.closest("button")) toggleMax(); }, true);
    const toggleMax = () => { document.documentElement.classList.toggle("max"); desk("toggle_max").catch(bad); };
    document.addEventListener("click", (e) => {
      const b = e.target.closest && e.target.closest(".win.main .wb [data-act]"); if (!b) return;
      e.stopPropagation(); e.preventDefault();
      const a = b.dataset.act;
      if (a === "min") desk("minimize").catch(bad); else if (a === "full") toggleMax(); else desk("close").catch(bad);
    }, true);
    [["n", "left:12px;right:12px;top:0;height:8px;cursor:ns-resize"], ["s", "left:12px;right:12px;bottom:0;height:8px;cursor:ns-resize"],
     ["w", "top:12px;bottom:12px;left:0;width:8px;cursor:ew-resize"], ["e", "top:12px;bottom:12px;right:0;width:8px;cursor:ew-resize"],
     ["nw", "top:0;left:0;width:14px;height:14px;cursor:nwse-resize"], ["ne", "top:0;right:0;width:14px;height:14px;cursor:nesw-resize"],
     ["sw", "bottom:0;left:0;width:14px;height:14px;cursor:nesw-resize"], ["se", "bottom:0;right:0;width:14px;height:14px;cursor:nwse-resize"]].forEach(([dir, st]) => {
      const h = document.createElement("div"); h.className = "solo-rz"; h.style.cssText = st;
      h.addEventListener("pointerdown", (e) => {
        if (e.button !== 0) return;
        e.preventDefault(); h.setPointerCapture(e.pointerId);
        const k = window.devicePixelRatio || 1, s = { px: e.screenX, py: e.screenY, x: Math.round(screenX * k), y: Math.round(screenY * k), w: Math.round(outerWidth * k), h: Math.round(outerHeight * k) };
        let raf = 0, last = null;
        const apply = () => { raf = 0; if (last) desk("rect", undefined, undefined, last.x, last.y, last.w, last.h).catch(() => {}); };
        const mv = (m) => {
          const dx = Math.round((m.screenX - s.px) * k), dy = Math.round((m.screenY - s.py) * k);
          let { x, y, w, h: hh } = s;
          if (dir.includes("e")) w = s.w + dx;
          if (dir.includes("s")) hh = s.h + dy;
          if (dir.includes("w")) { w = s.w - dx; x = s.x + dx; }
          if (dir.includes("n")) { hh = s.h - dy; y = s.y + dy; }
          last = { x, y, w, h: hh }; if (!raf) raf = requestAnimationFrame(apply);
        };
        const up = () => { h.removeEventListener("pointermove", mv); h.removeEventListener("pointerup", up); };
        h.addEventListener("pointermove", mv); h.addEventListener("pointerup", up);
      });
      document.body.append(h);
    });
  }
})();
