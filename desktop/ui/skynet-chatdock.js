/* Skynet: список чатів.
   • У вкладці (головне вікно) і в розгорнутому вікні — постійна колонка зліва: «+», пошук, чати, перейменування,
     видалення з можливістю повернути. Ширину міняєш, потягнувши праву межу.
   • У малих плаваючих вікнах лишається шторка дизайну, але вона ховається разом із вікном (згорнуте, закрите, неактивне). */
(() => {
  "use strict";
  const MIN = 190, MAX = 420, root = document.documentElement;
  const P = (d) => `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
  const I = {
    plus: P('<path d="M12 5v14"/><path d="M5 12h14"/>'),
    search: P('<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>'),
    edit: P('<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/>'),
    trash: P('<path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>'),
  };
  const css = document.createElement("style");
  css.textContent = `
#skChats{position:fixed;z-index:var(--dk-z,30);left:var(--dk-l);top:var(--dk-t);height:var(--dk-h);width:var(--dk-w);box-sizing:border-box;display:none;flex-direction:column;gap:8px;padding:12px 10px;
  background:color-mix(in srgb,var(--surf,#15120f) 60%,transparent);border-right:1px solid var(--line,#ffffff20)}
body.sk-dock #skChats{display:flex}
#skChats .hd{display:flex;align-items:center;gap:6px}
#skChats .hd b{flex:1;font-size:13px;font-weight:600;color:var(--ink)}
#skChats .ib{width:32px;height:32px;display:grid;place-items:center;border-radius:10px;border:1px solid var(--line);background:transparent;color:var(--ink);cursor:pointer;transition:background .15s,border-color .15s}
#skChats .ib:hover{background:color-mix(in srgb,var(--ink) 7%,transparent);border-color:color-mix(in srgb,var(--acc) 45%,transparent)}
#skChats .q{display:block;box-sizing:border-box;height:0;margin-top:-8px;opacity:0;pointer-events:none;border-radius:10px;border:0 solid var(--line);transition:height .24s cubic-bezier(.22,1,.36,1),margin-top .24s cubic-bezier(.22,1,.36,1),opacity .2s,border-width .24s;background:color-mix(in srgb,var(--ink) 4%,transparent);color:var(--ink);padding:0 10px;font:inherit;font-size:12.5px;outline:none}
#skChats.searching .q{height:32px;margin-top:0;opacity:1;pointer-events:auto;border-width:1px}#skChats .q:focus{border-color:color-mix(in srgb,var(--acc) 55%,transparent)}
#skChats .ls{flex:1;min-height:0;overflow:auto;display:flex;flex-direction:column;gap:2px;scrollbar-width:thin;margin:0 -4px;padding:0 4px}
#skChats .it{position:relative;display:flex;align-items:center;gap:6px;min-height:36px;padding:0 6px 0 10px;border-radius:10px;cursor:pointer;color:var(--ink);font-size:13px;transition:background .15s}
#skChats .it:hover{background:color-mix(in srgb,var(--ink) 6%,transparent)}
#skChats .it.cur{background:color-mix(in srgb,var(--acc) 16%,transparent)}
#skChats .it .t{flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#skChats .it .a{display:flex;gap:2px;opacity:0;transition:opacity .15s}
#skChats .it:hover .a,#skChats .it:focus-within .a{opacity:1}
#skChats .it .a button{width:26px;height:26px;display:grid;place-items:center;border:0;border-radius:8px;background:none;color:var(--mut);cursor:pointer}
#skChats .it .a button:hover{color:var(--ink);background:color-mix(in srgb,var(--ink) 9%,transparent)}
#skChats .it .a button.del:hover{color:#e8836f}
#skChats .it input{flex:1;min-width:0;height:26px;border-radius:7px;border:1px solid color-mix(in srgb,var(--acc) 55%,transparent);background:transparent;color:var(--ink);font:inherit;font-size:13px;padding:0 6px;outline:none}
#skChats .sec{font-size:11px;color:var(--mut);padding:8px 10px 2px}
#skChats .empty{font-size:12px;color:var(--mut);padding:10px;line-height:1.45}
#skChats .grip{position:absolute;top:0;right:-4px;bottom:0;width:9px;cursor:col-resize}
#skChats .grip::after{content:"";position:absolute;top:0;bottom:0;left:4px;width:2px;border-radius:2px;background:var(--acc,#e7b38a);opacity:0;transition:opacity .2s}
#skChats .grip:hover::after,#skChats .grip.drag::after{opacity:.8}
html body.sk-dock .win.sk-docked .chat-toggle,html body.sk-dock .win.sk-docked .tbar .ctb-btn{display:none!important}
body.sk-dock .win.sk-docked > .body{padding-left:var(--dk-w)!important;box-sizing:border-box}
.external-chat-panel.sk-gone{display:none!important}
/* ===== Вкладка на весь екран: док програм переїжджає з низу (де він стрибав під полем вводу) на правий край, по центру ===== */
body.sk-full.sk-full.sk-full #skEdgeB{display:none!important}
html body.sk-full.sk-full.sk-full #dock{left:auto!important;right:14px!important;bottom:auto!important;top:50%!important;flex-direction:column!important;transform:translate(calc(100% + 24px),-50%)!important;opacity:0!important;pointer-events:none!important;transition:transform .45s var(--sk-ease,cubic-bezier(.22,1,.36,1)),opacity .3s!important}
html body.sk-full.sk-full.sk-full.sk-dock-r #dock,html body.sk-full.sk-full.sk-full #dock:hover{transform:translate(0,-50%)!important;opacity:1!important;pointer-events:auto!important}
body.sk-full.sk-dock-show .chat-v7 .composer-preview,body.sk-full.sk-dock-show .chat-v7 .sk-cmp{transform:none!important} /* поле вводу більше не підскакує */
#skEdgeR{position:fixed;z-index:929;display:none;right:0;top:15%;bottom:15%;width:10px;pointer-events:none}
#skEdgeR::after{content:"";position:absolute;right:4px;top:50%;width:3px;height:56px;margin-top:-28px;border-radius:4px;background:var(--ink);opacity:.16;transition:opacity .3s}
body.sk-full #skEdgeR{display:block}body.sk-dock-r #skEdgeR::after{opacity:0}
/* вузьке вікно: список чатів — висувна шторка над вмістом (не зсуває й не перекриває поле вводу) */
#skChatsH{position:fixed;z-index:calc(var(--dk-z,30) + 1);left:calc(var(--dk-l) + 10px);top:calc(var(--dk-t) + 10px);width:34px;height:34px;display:none;place-items:center;border-radius:11px;border:1px solid var(--line);background:color-mix(in srgb,var(--surf,#15120f) 82%,transparent);color:var(--ink);cursor:pointer;backdrop-filter:blur(10px);transition:background .15s,border-color .15s}
#skChatsH:hover{border-color:color-mix(in srgb,var(--acc) 45%,transparent)}
body.sk-dock-narrow.sk-dock #skChatsH{display:grid}
body.sk-dock-narrow .win.sk-docked > .body{padding-left:0!important}
body.sk-dock-narrow #skChats{top:calc(var(--dk-t) + 50px);height:calc(var(--dk-h) - 170px);max-height:calc(var(--dk-h) - 170px);border:1px solid var(--line);border-radius:14px;margin-left:8px;background:var(--surf,#15120f);
  transform:translateX(calc(-100% - 24px));opacity:0;pointer-events:none;box-shadow:none;transition:transform .32s cubic-bezier(.22,1,.36,1),opacity .22s,box-shadow .3s}
body.sk-dock-narrow.sk-chats-open #skChats{transform:none;opacity:1;pointer-events:auto;box-shadow:0 14px 44px #000a}
body.sk-dock-narrow #skChats .grip{display:none}
.sk-undo{position:fixed;left:50%;bottom:92px;transform:translateX(-50%);z-index:9500;display:flex;align-items:center;gap:12px;padding:9px 10px 9px 14px;border-radius:12px;background:var(--surf,#1c1915);border:1px solid var(--line);color:var(--ink);font-size:13px;box-shadow:var(--sk-shadow,0 10px 30px #0006);animation:skUndo .25s ease both}
.sk-undo button{border:0;border-radius:8px;padding:5px 10px;background:var(--acc);color:#1a1410;font:inherit;font-size:12.5px;font-weight:600;cursor:pointer}
@keyframes skUndo{from{opacity:0;transform:translate(-50%,6px)}to{opacity:1;transform:translate(-50%,0)}}`;
  document.head.append(css);

  const esc = (x) => String(x == null ? "" : x).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  let width = Math.max(MIN, Math.min(MAX, +localStorage.getItem("skynet.dockW") || 240)), query = "", sig = "", renaming = null;
  const panel = document.createElement("aside");
  panel.id = "skChats";
  panel.innerHTML = `<div class="hd"><b>Чати</b><button class="ib" data-new title="Новий чат (Ctrl+N)" aria-label="Новий чат">${I.plus}</button><button class="ib" data-find title="Пошук чатів" aria-label="Пошук чатів">${I.search}</button></div>
    <input class="q" placeholder="Пошук чатів…" aria-label="Пошук чатів"><div class="ls" role="list"></div><div class="grip" title="Потягни, щоб змінити ширину"></div>`;
  document.body.append(panel);
  const ls = panel.querySelector(".ls"), q = panel.querySelector(".q");

  const model = (el) => (typeof WINS !== "undefined" ? WINS.find((w) => w.el === el) : null);
  const visible = (el) => {
    if (!el) return false;
    const m = model(el); if (m && m.state && m.state !== "open") return false;
    const cs = getComputedStyle(el);
    return cs.visibility !== "hidden" && cs.display !== "none" && +cs.opacity > 0.05 && el.getBoundingClientRect().width > 0;
  };
  const docked = () => (window.__chatWins ? window.__chatWins() : []).find((w) => (w.classList.contains("main") || w.classList.contains("full")) && visible(w));
  const tidOf = (el) => { const m = model(el); return m && m.active; };
  const chats = () => { try { return chatList(); } catch (_) { return []; } };

  function day(ts) {
    const d = new Date(ts || 0), now = new Date(), y = new Date(now); y.setDate(now.getDate() - 1);
    if (d.toDateString() === now.toDateString()) return "Сьогодні";
    if (d.toDateString() === y.toDateString()) return "Учора";
    return now - d < 7 * 864e5 ? "Цього тижня" : "Раніше";
  }

  function render(win) {
    const tid = tidOf(win), t = tid && tabById(tid), cur = t && t.data && t.data.chatId;
    const list = chats().slice().sort((a, b) => (b.at || 0) - (a.at || 0)).filter((c) => !query || String(c.t || "").toLowerCase().includes(query));
    const s = JSON.stringify([cur, query, renaming, list.map((c) => [c.id, c.t, day(c.at)])]);
    if (s === sig) return;
    sig = s;
    let last = "", html = "";
    for (const c of list) {
      const d = day(c.at);
      if (d !== last && !query) { html += `<div class="sec">${d}</div>`; last = d; }
      html += renaming === c.id
        ? `<div class="it cur" data-id="${c.id}"><input value="${esc(c.t || "")}" maxlength="60" aria-label="Назва чату"></div>`
        : `<div class="it${c.id === cur ? " cur" : ""}" data-id="${c.id}" role="listitem" tabindex="0" title="${esc(c.t || "Чат")}"><span class="t">${esc(c.t || "Новий чат")}</span><span class="a"><button data-ren title="Перейменувати" aria-label="Перейменувати">${I.edit}</button><button class="del" data-del title="Видалити" aria-label="Видалити">${I.trash}</button></span></div>`;
    }
    ls.innerHTML = html || `<div class="empty">${query ? "Нічого не знайдено" : "Чатів ще немає — напиши щось, і він з’явиться тут"}</div>`;
    const inp = ls.querySelector("input");
    if (inp) { inp.focus(); inp.select(); }
  }

  function undoToast(text, undo) {
    document.querySelector(".sk-undo")?.remove();
    const el = document.createElement("div"); el.className = "sk-undo";
    el.innerHTML = `<span>${esc(text)}</span><button>Повернути</button>`;
    el.querySelector("button").onclick = () => { undo(); el.remove(); };
    document.body.append(el); setTimeout(() => el.remove(), 6000);
  }

  const finishRename = (value) => {
    const c = chats().find((x) => x.id === renaming);
    if (c && value && value.trim()) { c.t = value.trim().slice(0, 60); try { save(); } catch (_) {} }
    renaming = null; sig = "";
  };

  panel.addEventListener("click", (e) => {
    const win = docked(), tid = win && tidOf(win); if (!tid) return;
    if (e.target.closest("[data-new]")) { newChatIn(tid); query = ""; q.value = ""; panel.classList.remove("searching"); sig = ""; return; }
    if (e.target.closest("[data-find]")) { const on = panel.classList.toggle("searching"); if (on) q.focus(); else { query = ""; q.value = ""; } sig = ""; return; }
    const it = e.target.closest(".it"); if (!it || e.target.closest("input")) return;
    const id = it.dataset.id;
    if (e.target.closest("[data-ren]")) { renaming = id; sig = ""; return; }
    if (e.target.closest("[data-del]")) {
      const all = chats(), i = all.findIndex((c) => c.id === id); if (i < 0) return;
      const [gone] = all.splice(i, 1); try { save(); } catch (_) {}
      const t = tabById(tid);
      if (t && t.data.chatId === id) { if (all[0]) openChatIn(tid, all[0].id); else newChatIn(tid); }
      sig = "";
      undoToast(`Чат «${String(gone.t || "Чат").slice(0, 30)}» видалено`, () => { chats().splice(Math.min(i, chats().length), 0, gone); try { save(); } catch (_) {} sig = ""; });
      return;
    }
    openChatIn(tid, id);
  });
  ls.addEventListener("keydown", (e) => {
    const inp = e.target.closest("input");
    if (inp) { if (e.key === "Enter") finishRename(inp.value); else if (e.key === "Escape") { renaming = null; sig = ""; } return; }
    const it = e.target.closest(".it"); if (it && e.key === "Enter") it.click();
  });
  ls.addEventListener("focusout", (e) => { if (e.target.matches("input") && renaming) finishRename(e.target.value); });
  ls.addEventListener("dblclick", (e) => { const it = e.target.closest(".it"); if (it) { renaming = it.dataset.id; sig = ""; } });
  q.addEventListener("input", () => { query = q.value.trim().toLowerCase(); sig = ""; });
  q.addEventListener("keydown", (e) => { if (e.key === "Escape") { q.value = ""; query = ""; panel.classList.remove("searching"); sig = ""; } });
  addEventListener("keydown", (e) => {
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === "n" && document.body.classList.contains("sk-dock")) {
      const win = docked(), tid = win && tidOf(win); if (tid) { e.preventDefault(); newChatIn(tid); }
    }
  });
  const grip = panel.querySelector(".grip");
  grip.addEventListener("pointerdown", (e) => {
    e.preventDefault(); grip.classList.add("drag"); grip.setPointerCapture(e.pointerId);
    const x0 = e.clientX, w0 = width;
    const mv = (m) => { width = Math.max(MIN, Math.min(MAX, w0 + m.clientX - x0)); root.style.setProperty("--dk-w", width + "px"); };
    const up = () => { grip.removeEventListener("pointermove", mv); grip.removeEventListener("pointerup", up); grip.classList.remove("drag"); localStorage.setItem("skynet.dockW", String(width)); };
    grip.addEventListener("pointermove", mv); grip.addEventListener("pointerup", up);
  });

  /* шторка у вузькому вікні: кнопка-ручка, клік поза шторкою / Esc / вибір чату — закривають */
  const handle = document.createElement("button");
  handle.id = "skChatsH"; handle.type = "button"; handle.title = "Чати"; handle.setAttribute("aria-label", "Список чатів");
  handle.innerHTML = P('<path d="M4 6h16M4 12h16M4 18h10"/>');
  const edgeR = document.createElement("div"); edgeR.id = "skEdgeR";
  document.body.append(handle, edgeR);
  const bodyEl = document.body, setOpen = (on) => bodyEl.classList.toggle("sk-chats-open", !!on);
  handle.addEventListener("click", () => setOpen(!bodyEl.classList.contains("sk-chats-open")));
  document.addEventListener("pointerdown", (e) => {
    if (!bodyEl.classList.contains("sk-chats-open")) return;
    if (!e.target.closest("#skChats,#skChatsH")) setOpen(false);
  }, true);
  addEventListener("keydown", (e) => { if (e.key === "Escape" && bodyEl.classList.contains("sk-chats-open") && !renaming && !panel.classList.contains("searching")) setOpen(false); });
  panel.addEventListener("click", (e) => { if (bodyEl.classList.contains("sk-dock-narrow") && e.target.closest(".it") && !e.target.closest("[data-ren],[data-del],input")) setTimeout(() => setOpen(false), 120); });

  /* док програм у вкладці на весь екран — на правому краї: з'являється, коли підвести курсор до краю (не під полем вводу) */
  let rT = 0;
  addEventListener("pointermove", (e) => {
    if (!bodyEl.classList.contains("sk-full")) return;
    const near = e.clientX > innerWidth - 48 && e.clientY > innerHeight * 0.15 && e.clientY < innerHeight * 0.85, inDock = !!(e.target.closest && e.target.closest("#dock"));
    if (near || inDock) { clearTimeout(rT); rT = 0; bodyEl.classList.add("sk-dock-r"); }
    else if (bodyEl.classList.contains("sk-dock-r") && !rT) rT = setTimeout(() => { bodyEl.classList.remove("sk-dock-r"); rT = 0; }, 500);
  }, { passive: true });

  let lastWin = null;
  const vars = {};
  const setVar = (k, v) => { if (vars[k] !== v) { vars[k] = v; root.style.setProperty(k, v); } };
  let renderedAt = 0;
  function frame() {
    const w = docked();
    if (w) {
      if (lastWin && lastWin !== w) lastWin.classList.remove("sk-docked");
      lastWin = w; w.classList.add("sk-docked"); document.body.classList.add("sk-dock");
      const b = (w.querySelector(".body") || w).getBoundingClientRect();
      setVar("--dk-l", b.left + "px"); setVar("--dk-t", b.top + "px");
      setVar("--dk-h", b.height + "px"); setVar("--dk-w", width + "px");
      setVar("--dk-z", String((parseInt(getComputedStyle(w).zIndex, 10) || 20) + 1));
      const narrow = b.width < 820; // тісно: колонка зліва з'їла б місце під повідомлення й поле вводу — переходимо на шторку
      if (narrow !== document.body.classList.contains("sk-dock-narrow")) { document.body.classList.toggle("sk-dock-narrow", narrow); if (!narrow) setOpen(false); }
      if (!sig || performance.now() - renderedAt > 600) { renderedAt = performance.now(); render(w); }
    } else if (lastWin || document.body.classList.contains("sk-dock")) {
      lastWin?.classList.remove("sk-docked"); lastWin = null; document.body.classList.remove("sk-dock", "sk-dock-narrow", "sk-chats-open"); sig = "";
    }
    // шторка в плаваючих вікнах: лише поки її вікно справді на екрані
    const ext = document.querySelector(".external-chat-panel");
    if (ext) {
      const owner = (window.__chatWins ? window.__chatWins() : []).filter((x) => x.querySelector(".chat-v7.show-chats") && x !== lastWin).sort((a, b) => (parseInt(getComputedStyle(b).zIndex, 10) || 0) - (parseInt(getComputedStyle(a).zIndex, 10) || 0))[0];
      ext.classList.toggle("sk-gone", !owner || !visible(owner) || owner === lastWin); // у закріпленого вікна — власна колонка
    }
    next();
  }
  // Лаги: раніше frame() ішов кожен кадр (60/с) і щоразу перемальовував стилі всього вікна.
  // Тепер: кожен кадр лише поки тиснуть мишу (тягнуть вікно), інакше ~7 разів на секунду; у прихованому вікні — пауза.
  let held = false;
  addEventListener("pointerdown", () => { held = true; }, true);
  addEventListener("pointerup", () => { held = false; }, true);
  addEventListener("pointercancel", () => { held = false; }, true);
  function next() { if (held) requestAnimationFrame(frame); else setTimeout(() => requestAnimationFrame(frame), document.hidden ? 1000 : 140); }
  requestAnimationFrame(frame);
})();
