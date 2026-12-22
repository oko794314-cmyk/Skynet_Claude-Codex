/* Дорослий вигляд: графітові поверхні, док унизу зі збільшенням під курсором (як Floating Dock / macOS Dock з 21st.dev)
   і скляна бокова панель робочого простору (як Liquid Glass Sidebar). Підключається після nova-nav.js. */
(() => {
  "use strict";
  const body = document.body, dock = document.getElementById("dock");
  if (!body.classList.contains("nv") || !dock) return;
  const $ = (s, r = document) => r.querySelector(s);
  const esc = (x) => String(x ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const calm = () => matchMedia("(prefers-reduced-motion:reduce)").matches;

  /* ---------- док: збільшення під курсором ---------- */
  const items = () => [...dock.querySelectorAll(".nv-i")];
  let mx = null, raf = 0;
  function magnify() {
    raf = 0;
    items().forEach((b) => {
      if (b.classList.contains("away")) { b.style.removeProperty("--mg"); return; }
      const r = b.getBoundingClientRect(), d = mx == null ? 999 : Math.abs(mx - (r.left + r.width / 2));
      const f = d < 140 ? Math.cos((d / 140) * (Math.PI / 2)) ** 2 : 0;
      b.style.setProperty("--mg", f.toFixed(3));
    });
  }
  const ask = () => { if (!raf) raf = requestAnimationFrame(magnify); };
  dock.addEventListener("pointermove", (e) => { if (calm()) return; mx = e.clientX; dock.classList.add("near"); ask(); });
  dock.addEventListener("pointerleave", () => { mx = null; dock.classList.remove("near"); ask(); });
  dock.addEventListener("click", (e) => { const b = e.target.closest(".nv-i"), s = b && b.querySelector("svg,.nv-ava"); if (s && !calm()) s.animate([{ translate: "0 0" }, { translate: "0 -16px", offset: 0.3 }, { translate: "0 0", offset: 0.58 }, { translate: "0 -6px", offset: 0.76 }, { translate: "0 0" }], { duration: 620, easing: "ease-out" }); });

  /* ---------- бокова панель ---------- */
  const I = {
    side: '<rect x="3.5" y="4.5" width="17" height="15" rx="3"/><path d="M9.5 4.5v15"/>',
    find: '<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/>',
    day: '<rect x="4" y="5.5" width="16" height="14.5" rx="3"/><path d="M4 10h16M8.5 3.5v4M15.5 3.5v4"/>',
    chat: '<path d="M20 11.7a7.6 7.6 0 0 1-11 6.8L4.5 19.5l1.2-4.2A7.6 7.6 0 1 1 20 11.7z"/>',
    flow: '<circle cx="6" cy="7" r="2.3"/><circle cx="18" cy="12" r="2.3"/><circle cx="6" cy="17" r="2.3"/><path d="M8.3 7.4c4 .6 3.6 4 7.4 4.5M8.3 16.6c4-.6 3.6-4 7.4-4.5"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    play: '<path d="m9 6.5 9 5.5-9 5.5z"/>',
  };
  const ic = (k) => `<svg viewBox="0 0 24 24" aria-hidden="true">${I[k]}</svg>`;
  const side = document.createElement("aside"); side.className = "nv-side"; side.setAttribute("aria-label", "Робочий простір");
  side.innerHTML = `<header><button type="button" data-tg title="Розгорнути панель (Ctrl+B)">${ic("side")}</button><b>Робочий простір</b></header>
    <label class="sf">${ic("find")}<input type="search" placeholder="Знайти чат, справу, сценарій" aria-label="Пошук"></label>
    <div class="sc"></div>
    <button type="button" class="sm" data-go="me"><i></i><span><b></b><small>Акаунт</small></span></button>`;
  body.append(side);
  const box = $(".sc", side), find = $("input", side);
  let open = false, flows = null, flowsAt = 0; const shut = JSON.parse(localStorage.getItem("skynet.side") || "{}");
  const chats = () => (typeof ST !== "undefined" && ST.chats || []).filter((c) => c && c.id && (c.msgs || []).length);
  const tasks = () => { try { return window.SkTasks ? window.SkTasks.today() : []; } catch (_) { return []; } };
  async function loadFlows() {
    if (Date.now() - flowsAt < 15000 || !window.SkBackend) return; flowsAt = Date.now();
    try { const r = await window.SkBackend.api("/scenarios"); flows = Array.isArray(r) ? r : r.scenarios || r.items || []; if (open) render(); } catch (_) { flows = null; }
  }
  const group = (id, title, icon, rows, empty, add) => `<section class="${shut[id] ? "shut" : ""}"><h4><button type="button" data-fold="${id}" aria-expanded="${!shut[id]}">${ic(icon)}<span>${title}</span><em>${rows.length || ""}</em></button>${add ? `<button type="button" data-go="${add}" title="Додати">${ic("plus")}</button>` : ""}</h4><div><div>${rows.join("") || `<p>${empty}</p>`}</div></div></section>`;
  function render() {
    const q = find.value.trim().toLowerCase(), has = (s) => !q || String(s).toLowerCase().includes(q);
    const t = tasks().filter((x) => has(x.text)).slice(0, 6).map((x) => `<button type="button" class="nvr${x.done ? " done" : ""}" data-today><span>${esc(x.text)}</span><em>${esc(x.time || "")}</em></button>`);
    const c = chats().filter((x) => has(x.t)).slice(0, q ? 12 : 5).map((x) => `<button type="button" class="nvr" data-chat="${esc(x.id)}"><span>${esc(x.t || "Чат")}</span></button>`);
    const f = (flows || []).filter((x) => has(x.name || x.title)).slice(0, 8).map((x) => `<div class="nvr"><button type="button" data-go="cmd"><span>${esc(x.name || x.title)}</span></button><button type="button" class="run" data-run="${esc(x.id)}" title="Запустити">${ic("play")}</button></div>`);
    box.innerHTML = group("day", "Сьогодні", "day", t, q ? "Нічого" : "Справ немає") + group("chat", "Чати", "chat", c, q ? "Нічого" : "Ще немає розмов", "chat") + group("flow", "Сценарії", "flow", f, flows ? "Нічого" : "Ядро не відповідає", "cmd");
    const a = window.SkAccount ? window.SkAccount.get() : {}, av = $(".sm i", side);
    av.style.backgroundImage = a.avatar ? `url("${a.avatar}")` : ""; av.textContent = a.avatar ? "" : (a.name || "S").trim().charAt(0).toUpperCase(); $(".sm b", side).textContent = a.name || "Без імені";
  }
  function set(v) { open = v; side.classList.toggle("open", v); $("[data-tg]", side).setAttribute("aria-expanded", v); if (v) { flowsAt = 0; render(); loadFlows(); } else { find.value = ""; } }
  function openChat(id) {
    window.NvNav.go("chat");
    setTimeout(() => { const t = WINS.flatMap((w) => w.tabIds).find((x) => (tabById(x) || {}).app === "chat"); if (t) openChatIn(t, id); }, 80);
  }
  side.addEventListener("click", (e) => {
    const hit = (s) => e.target.closest(s); let x;
    if (hit("[data-tg]")) set(!open);
    else if (!open) { set(true); if (hit(".sf")) find.focus(); }
    else if ((x = hit("[data-fold]"))) { const id = x.dataset.fold; shut[id] = !shut[id]; localStorage.setItem("skynet.side", JSON.stringify(shut)); x.closest("section").classList.toggle("shut", shut[id]); x.setAttribute("aria-expanded", !shut[id]); }
    else if ((x = hit("[data-chat]"))) { set(false); openChat(x.dataset.chat); }
    else if ((x = hit("[data-run]"))) { x.disabled = true; window.SkBackend.api(`/scenarios/${x.dataset.run}/run`, { method: "POST", body: "{}" }).then(() => toast("Сценарій запущено"), (err) => toast(err.message || "Не вдалося запустити")).finally(() => { x.disabled = false; }); }
    else if (hit("[data-today]")) { set(false); const h = $("#skSideHandle"); window.NvNav.home(); if (h) h.click(); }
    else if ((x = hit("[data-go]"))) { set(false); window.NvNav.go(x.dataset.go); }
  });
  side.addEventListener("pointerdown", (e) => e.stopPropagation());
  find.addEventListener("input", render);
  find.addEventListener("keydown", (e) => e.stopPropagation());
  document.addEventListener("pointerdown", (e) => { if (open && !side.contains(e.target)) set(false); }, true);
  addEventListener("keydown", (e) => { if (e.key === "Escape" && open) set(false); if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.code === "KeyB") { e.preventDefault(); set(!open); if (open) find.focus(); } });
  addEventListener("sk-tasks", () => open && render()); addEventListener("sk-account", render);
  render();

  /* ---------- стилі ---------- */
  const css = document.createElement("style");
  css.textContent = `
html body.nv{--nv-w:80px;--nv-dock:82px}
html body.nv #dock#dock#dock#dock{left:50%!important;right:auto!important;top:auto!important;bottom:12px!important;width:max-content!important;max-width:calc(100vw - 24px);height:62px;padding:0 10px!important;flex-direction:row!important;align-items:flex-end!important;gap:0!important;transform:translateX(-50%)!important;border-radius:22px!important;background:color-mix(in srgb,var(--surf) 62%,transparent)!important;border:1px solid rgba(255,255,255,.12)!important;box-shadow:inset 0 1px 0 rgba(255,255,255,.1),0 22px 50px -22px #000!important;backdrop-filter:blur(26px) saturate(160%)!important;-webkit-backdrop-filter:blur(26px) saturate(160%)!important}
body.nv #dock .nv-g{flex-direction:row;align-items:flex-end;gap:0;height:100%}
body.nv #dock .nv-sp{flex:none;width:1px;height:30px;margin:0 9px 16px;background:rgba(255,255,255,.14)}
body.nv #dock .nv-mark{display:none}
body.nv #dock .nv-i{--s:calc(44px + var(--mg,0) * 30px);width:var(--s);height:var(--s);margin:0 3px 9px;border-radius:calc(var(--s) * .3);background:rgba(255,255,255,.06);color:var(--ink);justify-content:center;flex:none;transition:width .12s linear,height .12s linear,background .2s,opacity .25s,margin .3s}
body.nv #dock:not(.near) .nv-i{transition:width .35s var(--nv-e),height .35s var(--nv-e),background .2s,opacity .25s,margin .3s}
body.nv #dock .nv-i svg{width:calc(var(--s) * .48);height:calc(var(--s) * .48);stroke-width:1.6;transition:none}
body.nv #dock .nv-i:hover{background:rgba(255,255,255,.13)}
body.nv #dock .nv-i.on{background:color-mix(in srgb,var(--acc) 26%,rgba(255,255,255,.06));color:var(--ink)}
body.nv #dock .nv-i::before{content:"";position:absolute;left:50%;bottom:-6px;width:4px;height:4px;margin-left:-2px;border-radius:3px;background:var(--ink);opacity:0;transition:opacity .25s,width .3s var(--nv-s),margin .3s var(--nv-s)}
body.nv #dock .nv-i.on::before{opacity:.95;width:14px;margin-left:-7px}
body.nv #dock .nv-i>span:not(.nv-bal){position:absolute;left:50%;bottom:calc(100% + 10px);translate:-50% 6px;opacity:0;pointer-events:none;white-space:nowrap;padding:6px 10px;border-radius:9px;background:var(--surf);border:1px solid var(--line);color:var(--ink);font:500 12px/1 "Segoe UI",sans-serif;box-shadow:0 10px 24px -12px #000;transition:opacity .15s,translate .2s var(--nv-e)}
body.nv #dock .nv-i:hover>span:not(.nv-bal),body.nv #dock .nv-i:focus-visible>span:not(.nv-bal){opacity:1;translate:-50% 0}
body.nv #dock .nv-bal{display:none}
body.nv #dock .nv-ava{width:calc(var(--s) * .66);height:calc(var(--s) * .66)}
body.nv #dock .nv-i.on .nv-ava{background-color:var(--surf);color:var(--ink)}
body.nv #dock .nv-i.away{width:0!important;height:0!important;margin:0 0 9px!important;opacity:0;transform:translateY(-40px) scale(.3)}
body.nv.nv.nv.nv.nv .win.main{height:calc(100% - var(--nv-dock))!important}
body.nv.nv.nv.nv.nv .win.full:not(.main){height:calc(100% - var(--nv-dock))!important}
body.nv #home#home{inset:0 0 var(--nv-dock) var(--nv-w)}
body.nv.nv #skRail#skRail#skRail{left:80px!important}

.nv-side{position:fixed;z-index:934;left:12px;top:12px;bottom:12px;width:56px;display:flex;flex-direction:column;gap:8px;padding:9px;overflow:hidden;border-radius:24px;border:1px solid rgba(255,255,255,.12);background:linear-gradient(160deg,color-mix(in srgb,var(--surf) 50%,transparent),color-mix(in srgb,var(--surf) 72%,transparent));box-shadow:inset 0 1px 0 rgba(255,255,255,.12),0 24px 60px -30px #000;backdrop-filter:blur(30px) saturate(170%);-webkit-backdrop-filter:blur(30px) saturate(170%);color:var(--ink);font:13px/1.3 "Segoe UI Variable Text","Segoe UI",sans-serif;cursor:pointer;transition:width .42s var(--nv-e)}
.nv-side.open{width:288px;cursor:default}
.nv-side svg{width:18px;height:18px;flex:none;fill:none;stroke:currentColor;stroke-width:1.6;stroke-linecap:round;stroke-linejoin:round}
.nv-side button{font:inherit;color:inherit;background:none;border:0;cursor:pointer}
.nv-side header{display:flex;align-items:center;gap:10px;height:38px;flex:none}
.nv-side header button{width:36px;height:36px;display:grid;place-items:center;border-radius:12px;background:rgba(255,255,255,.08);flex:none}
.nv-side header b{white-space:nowrap;font-size:14px}
.nv-side .sf{display:flex;align-items:center;gap:9px;height:38px;flex:none;padding:0 9px;border-radius:12px;border:1px solid var(--line);background:rgba(255,255,255,.04)}
.nv-side .sf input{flex:1;min-width:0;width:0;border:0!important;outline:0;padding:0!important;box-shadow:none!important;background:none!important;color:var(--ink);font:inherit}
.nv-side .sc{flex:1;min-height:0;overflow:hidden auto;scrollbar-width:thin;width:268px}
.nv-side:not(.open) .sc,.nv-side:not(.open) header b,.nv-side:not(.open) .sf input,.nv-side:not(.open) .sm span{opacity:0;pointer-events:none}
.nv-side:not(.open) .sf{border-color:transparent}
.nv-side h4{display:flex;margin:6px 0 2px;font:inherit}
.nv-side h4 button{display:flex;align-items:center;gap:10px;height:34px;padding:0 9px;border-radius:11px;font-weight:600}
.nv-side h4 button:first-child{flex:1;text-align:left}.nv-side h4 em{margin-left:auto;font-style:normal;font-weight:500;color:var(--mut);font-size:12px}
.nv-side section>div{display:grid;grid-template-rows:1fr;transition:grid-template-rows .3s var(--nv-e)}.nv-side section>div>div{overflow:hidden;min-height:0;margin-left:17px;padding-left:10px;border-left:1px solid var(--line)}
.nv-side section.shut>div{grid-template-rows:0fr}
.nv-side .nvr{display:flex;align-items:center;gap:8px;width:100%;min-height:32px;padding:0 9px;border-radius:10px;text-align:left}
.nv-side .nvr>button{flex:1;min-width:0;display:flex;padding:0;text-align:left}
.nv-side .nvr span{flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.nv-side .nvr em{font-style:normal;color:var(--mut);font-size:11.5px}
.nv-side .nvr.done span{text-decoration:line-through;color:var(--mut)}
.nv-side .nvr:hover,.nv-side h4 button:hover,.nv-side header button:hover,.nv-side .sm:hover{background:rgba(255,255,255,.09)}
.nv-side .run{flex:none!important;width:26px;height:26px;display:grid!important;place-items:center;border-radius:8px;opacity:0}.nv-side .nvr:hover .run,.nv-side .run:focus-visible{opacity:1}.nv-side .run svg{width:13px;height:13px}
.nv-side p{margin:4px 9px 8px;color:var(--mut);font-size:12px}
.nv-side .sm{display:flex;align-items:center;gap:10px;height:40px;flex:none;padding:0 2px;border-radius:13px;text-align:left}
.nv-side .sm i{width:34px;height:34px;flex:none;border-radius:50%;display:grid;place-items:center;background:rgba(255,255,255,.1) center/cover;font-style:normal;font-weight:700}
.nv-side .sm span{display:flex;flex-direction:column;white-space:nowrap}.nv-side .sm small{color:var(--mut)}

.skn .skn-node{border-radius:14px!important;box-shadow:0 0 0 1px rgba(255,255,255,.12),0 16px 30px -18px #000!important}
.skn .skn-node.sel{box-shadow:0 0 0 2px var(--c),0 16px 30px -18px #000!important}
.skn .skn-nh{background:linear-gradient(90deg,color-mix(in srgb,var(--c) 20%,transparent),transparent)!important;color:var(--ink)!important;border-radius:14px 14px 0 0!important}
.skn .skn-nh .ico{background:color-mix(in srgb,var(--c) 22%,transparent)!important;color:var(--c)!important;border-radius:8px!important}.skn .skn-nh .bd{color:var(--mut)!important}
.skn .skn-it svg{background:color-mix(in srgb,var(--c) 20%,transparent)!important;color:var(--c)!important}
.skn .skn-it{background:none!important}.skn .skn-it:hover{background:rgba(255,255,255,.07)!important}
.skn .skn-wire{stroke-width:2.2!important;filter:none!important}
.skn .skn-b.p{box-shadow:none!important;translate:none!important}
html body.nv.nv.nv.nv.nv .win.main,html body.nv.nv.nv.nv.nv .win.full:not(.main){height:calc(100% - var(--nv-dock))!important}
html body.nv .fw-card{background:linear-gradient(180deg,rgba(255,255,255,.07),rgba(255,255,255,.03))!important;border:1px solid var(--line)!important;border-radius:16px!important;color:var(--ink)!important}
html body.nv .fw-card:hover{translate:0 -2px;border-color:color-mix(in srgb,var(--acc) 45%,transparent)!important}
html body.nv .fw-card.new span{color:var(--mut)!important}html body.nv .fw-card u{background:rgba(255,255,255,.08)!important;color:var(--ink)!important}html body.nv .fw-card u svg{stroke:var(--ink)!important}
html body.nv .nc-cards>*{background:rgba(255,255,255,.045)!important;border:1px solid var(--line)!important;border-radius:16px!important}
html body.nv .nc-cards>*:hover{border-color:color-mix(in srgb,var(--acc) 45%,transparent)!important;translate:0 -2px}
html body.nv .nc-tabs>i{background:rgba(255,255,255,.1)!important}html body.nv .nc-tabs button.on{color:var(--ink)!important}
@media(prefers-reduced-motion:reduce){.nv-side,#dock .nv-i{transition:none!important}}`;
  document.head.append(css);
})();
