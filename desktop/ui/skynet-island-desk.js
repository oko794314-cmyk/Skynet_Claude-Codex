/* Skynet: острівець на робочому столі Windows. Це той самий острівець, що був у вікні, але в окремому вікні поверх усіх програм
   (island.html). У вікні Skynet він тоді не показується. Тут — міст: усе, що острівець раніше отримував від сторінки
   (дія агента, задачі, погода, тема, запити дозволу), передається в його вікно через BroadcastChannel.
   Запити дозволу та сповіщення показує окреме вікно в правому нижньому куті (toast.html), а не острівець.
   Вмикається й вимикається налаштуванням `skynet.islandDesk` (типово увімкнено). */
(() => {
  "use strict";
  if (/\/(island|toast)\.html$/.test(window.location.pathname)) return;
  const IPC = window.__TAURI__ && window.__TAURI__.core;
  const bc = "BroadcastChannel" in window ? new BroadcastChannel("skynet-island") : null;
  const on = () => localStorage.getItem("skynet.islandDesk") !== "0";
  const root = document.documentElement;
  // у застосунку Skynet острівець живе на робочому столі; у браузері (без оболонки) лишається у вікні
  const sync = () => root.classList.toggle("sk-desk-island", !!(IPC && on()));
  sync();
  const css = document.createElement("style"); css.textContent = ".sk-desk-island .approved-island-frame,.sk-desk-island .mi-edge{display:none!important}"; document.head.append(css);

  const cache = new Map(); // останнє повідомлення кожного типу: нове вікно острівця отримує все одразу
  window.SkIslandOut = (msg) => { try { if (!bc || !msg || !msg.type) return; cache.set(msg.type, msg); bc.postMessage({ type: "island-msg", msg }); } catch (_) {} };
  // разова картка-сповіщення в правому нижньому куті (наприклад, «Таймер завершено»)
  window.SkIslandNote = (note) => { try { if (bc && note) bc.postMessage({ type: "note", kind: note.kind || "info", title: note.title || "", text: note.text || "", id: note.id || String(Date.now()) }); } catch (_) {} };

  /* Тема: острівець і картки беруть колір із поточного столу Skynet (фон і акцент), а не лишаються «вічно коричневими».
     Відтінок фону — з --bgt, який tint() ставить лише для власного кольору фону; без нього повертаємо типову палітру. */
  function themeVars() {
    const vars = {}, s = root.style, acc = s.getPropertyValue("--acc");
    vars["--sk-acc"] = acc || "";
    const bgt = s.getPropertyValue("--bgt"), m = /hsl\(\s*(-?[\d.]+)/.exec(bgt || "");
    const b = m ? parseFloat(m[1]) : null, h = (_b, sat, lum) => `hsl(${b} ${sat}% ${lum}%)`;
    const set = (k, v) => { vars[k] = b == null ? "" : v; };
    set("--glass", h(b, 16, 9)); set("--glass-2", h(b, 17, 12.5)); set("--glass-3", h(b, 17, 17)); set("--glass-4", h(b, 17, 22));
    set("--island-top", h(b, 22, 13)); set("--island-bot", h(b, 18, 7.5));
    set("--cream-3", h(b, 10, 62));
    return vars;
  }

  let last = "";
  const push = (force) => {
    if (!bc) return;
    try {
      const t = (document.querySelector("#wxT") || {}).textContent, d = (document.querySelector("#wxD") || {}).textContent;
      const vars = themeVars();
      const sig = JSON.stringify([t, d, vars]);
      if (!force && sig === last) return;
      last = sig; bc.postMessage({ type: "wx", t: (t || "").trim(), d: (d || "").trim() }); bc.postMessage({ type: "theme", vars });
    } catch (_) {}
  };
  // швидкі дії з острівця (і в застосунку, і з десктопного вікна): те саме, що зробив би користувач у головному вікні
  const ACTIONS = {
    chat: () => openApp("chat"),
    note: () => openApp("notes"),
    ask: (t) => { const i = document.querySelector("#ask"), b = document.querySelector("#go"); if (!t || !i || !b) return openApp("chat"); i.value = t; i.dispatchEvent(new Event("input", { bubbles: true })); b.click(); }, // завдання, написане в острівці
    set: () => openApp("set"),
    stop: () => window.SkBackend && window.SkBackend.cancelRun(),
  };
  const act = (a, text) => { try { if (ACTIONS[a]) ACTIONS[a](text); } catch (_) {} };
  window.addEventListener("message", (e) => { if (e.origin === location.origin && e.data && e.data.type === "skynet-island-act") act(e.data.action, e.data.text); else if (e.origin === location.origin && e.data && e.data.type === "skynet-island-note") { try { toast(e.data.title + ". " + (e.data.text || "")); } catch (_) {} window.SkIslandNote({ kind: "alert", title: e.data.title, text: e.data.text }); } });
  if (bc) {
    bc.onmessage = (e) => {
      const m = e.data || {};
      if (m.type === "act") act(m.action, m.text);
      if (m.type === "hello") { // острівець чи вікно сповіщень (знову) відкрилось: віддаємо все, що воно пропустило
        push(true); cache.forEach((msg) => bc.postMessage({ type: "island-msg", msg }));
        try { (window.__skIslandPending || new Map()).forEach((p) => bc.postMessage(p)); } catch (_) {} // запити дозволу, що вже чекають
      } else if (m.type === "island-to-main" && m.msg) { // дії в острівці (відмітка задачі) виконує головне вікно, як і раніше
        try { window.dispatchEvent(new MessageEvent("message", { data: m.msg, origin: location.origin })); } catch (_) {}
      }
    };
    setInterval(push, 600);
    // зміна стола/кольору доходить одразу, а не за секунду: стежимо за стилем кореня
    try { let q = 0; new MutationObserver(() => { if (q) return; q = setTimeout(() => { q = 0; push(); }, 60); }).observe(root, { attributes: true, attributeFilter: ["style"] }); } catch (_) {}
  }

  window.SkIslandDesk = {
    get enabled() { return on(); },
    set(v) {
      try { localStorage.setItem("skynet.islandDesk", v ? "1" : "0"); } catch (_) {}
      sync();
      if (IPC) IPC.invoke("desk_window", { action: v ? "island_show" : "island_hide" }).catch(() => {});
    },
  };
})();
