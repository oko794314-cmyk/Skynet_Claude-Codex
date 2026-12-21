/* Скляне бокове меню. Ідея: «Liquid Glass Expandable Sidebar» з 21st.dev (Troy Lorents / Automate Flows, MIT),
   переписано без React, GSAP і бібліотек у паперовому стилі Скайнета.
   ПК: скляна панель, що згортається в рейку з іконками; пошук «Знайти сторінку»; групи; вкладені пункти з лінією;
   плашка вибору, що їздить; крапка біля активного пункту; акаунт унизу.
   Телефон: та сама панель висувається зліва (кнопка в шапці або «Ще» внизу). */
(() => {
  "use strict";
  const { $, $$, esc, icon, LS, go, PAGES, GROUPS, Look, Profile, Wallet, avatarHtml } = Neo;
  const side = $(".side"); if (!side) return;
  const calm = matchMedia("(prefers-reduced-motion:reduce)").matches;
  const mob = () => matchMedia("(max-width:760px)").matches;
  const st = { collapsed: LS.get("gnCollapsed", false), open: LS.get("gnOpen", { notes: true }), q: "" };
  const GNAME = { main: "Головне", work: "Робота", me: "Для себе", sys: "Система" };

  side.classList.add("gn");
  side.innerHTML = `
    <div class="gn-glass" aria-hidden="true"></div>
    <div class="gn-brand">
      <a class="gn-mark" href="#home" aria-label="Скайнет: на головну">${Neo.orb("logo")}</a>
      <span class="gn-brand-copy"><b>Скайнет</b><small id="gnConn">твій помічник</small></span>
      <button class="gn-toggle" id="gnToggle" type="button"></button>
    </div>
    <label class="gn-search" id="gnSearchBox">${icon("search")}<span class="sr">Знайти сторінку</span><input id="gnQ" type="search" placeholder="Знайти сторінку" autocomplete="off"><button class="gn-clear" id="gnClear" type="button" aria-label="Очистити пошук" hidden>${icon("x")}</button><kbd class="gn-kbd" id="gnKbd" title="Пошук дій">Ctrl K</kbd></label>
    <div class="gn-body" id="gnBody"><span class="gn-sel" id="gnSel" aria-hidden="true"></span><nav id="gnNav" aria-label="Розділи"></nav></div>
    <div class="gn-foot"></div>
    <a class="gn-acc" id="gnAcc" href="#account"></a>`;
  const body = $("#gnBody"), navEl = $("#gnNav"), sel = $("#gnSel"), q = $("#gnQ");

  /* вкладені пункти: папки нотаток і вкладки налаштувань */
  function children(id) {
    if (id === "notes" && Neo.NoteBook) {
      const L = Neo.NoteBook.folders.slice().sort((a, b) => (b.pin ? 1 : 0) - (a.pin ? 1 : 0)).slice(0, 6);
      const cur = LS.get("nbFolder", "");
      return L.map((f) => ({ key: "note-" + f.name, label: f.label, icon: f.pin ? "star" : "folder", act: () => Neo.NoteBook.open(f.name),
        on: Neo.page === "notes" && LS.get("nbStage", "folders") !== "folders" && cur === f.name }));
    }
    if (id === "settings" && Neo.SET_G) {
      const cur = LS.get("setTab", "agent");
      return Neo.SET_G.flatMap(([, l]) => l).map(([tid, label, ic]) => ({ key: "set-" + tid, label, icon: ic, act: () => { Neo.setTab = tid; go("settings"); }, on: Neo.page === "settings" && cur === tid }));
    }
    return null;
  }
  let acts = {};
  function paint() {
    const t = st.q.trim().toLowerCase(), page = Neo.page;
    acts = {};
    const groups = GROUPS.map(([g]) => {
      const rows = PAGES.filter((p) => p.g === g && !p.hidden && !(p.opt && Look.s.hide[p.id])).map((p) => {
        const kids = children(p.id) || [];
        const kidHit = kids.filter((k) => !t || k.label.toLowerCase().includes(t));
        const selfHit = !t || p.label.toLowerCase().includes(t);
        if (!selfHit && !kidHit.length) return "";
        const open = t ? kidHit.length > 0 : !!st.open[p.id];
        const anyKidOn = kids.some((k) => k.on);
        kids.forEach((k) => { acts[k.key] = k.act; });
        const badge = p.id === "tasks" && st.today ? `<span class="gn-badge" title="${st.today} на сьогодні"></span><span class="sr">${st.today} задач на сьогодні</span>` : "";
        return `<li><div class="gn-row">
            <a href="#${p.id}" data-id="${p.id}" class="gn-link" ${page === p.id && (!anyKidOn || (st.collapsed && !mob()) || (!open && !t)) ? 'data-sel="true" aria-current="page"' : ""}>
              <span class="gn-ic">${icon(p.icon)}</span><span class="gn-label">${esc(p.label)}</span>${badge}</a>
            ${kids.length ? `<button class="gn-disc" type="button" data-disc="${p.id}" aria-expanded="${open}" aria-label="${open ? "Згорнути" : "Розгорнути"}: ${esc(p.label)}">${icon("down")}</button>` : ""}
          </div>
          ${kids.length ? `<ul class="gn-kids" ${open ? "" : "hidden"}>${(t ? kidHit : kids).map((k) => `<li><a href="#${p.id}" class="gn-link gn-kid" data-kid="${k.key}" ${k.on ? 'data-sel="true" aria-current="page"' : ""}><span class="gn-ic">${icon(k.icon)}</span><span class="gn-label">${esc(k.label)}</span></a></li>`).join("")}</ul>` : ""}
        </li>`;
      }).join("");
      return rows ? `<div class="gn-group"><p>${GNAME[g] || ""}</p><ul>${rows}</ul></div>` : "";
    }).join("");
    navEl.innerHTML = groups || `<p class="gn-empty">Нічого не знайшов. Натисни Ctrl K, щоб шукати дії.</p>`;
    $$("[data-kid]", navEl).forEach((a) => a.addEventListener("click", (e) => { e.preventDefault(); closeDrawer(); acts[a.dataset.kid](); }));
    $$("a.gn-link:not([data-kid])", navEl).forEach((a) => a.addEventListener("click", (e) => {
      if (a.dataset.id === "notes") LS.set("nbStage", "folders");
      closeDrawer(); if (location.hash === "#" + a.dataset.id) { e.preventDefault(); go(a.dataset.id); }
    }));
    $$("[data-disc]", navEl).forEach((b) => b.addEventListener("click", () => { st.open[b.dataset.disc] = !st.open[b.dataset.disc]; LS.set("gnOpen", st.open); paint(); }));
    paintAcc(); place();
  }
  function paintAcc() {
    const a = $("#gnAcc"); if (!a || !Profile.s) return;
    a.innerHTML = `<span class="gn-ava">${avatarHtml()}</span><span class="gn-acc-copy"><b>${esc(Profile.s.name)}</b><small>@${esc(Profile.s.user)} · ${Wallet.s && Wallet.s.plan !== "free" ? "Pro" : "Free"}</small></span>${icon("right", "i chev")}`;
    if (Neo.page === "account") a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
  }
  /* плашка вибору їздить до активного пункту */
  let lastY = null;
  function place() {
    const link = $('[data-sel="true"]', navEl), on = link && !link.classList.contains("gn-kid") && side.dataset.expanded !== "false" ? link.closest(".gn-row") : link;
    if (!on || on.offsetParent === null) { sel.style.opacity = "0"; return; }
    const y = on.getBoundingClientRect().top - body.getBoundingClientRect().top + body.scrollTop;
    const x = on.getBoundingClientRect().left - body.getBoundingClientRect().left;
    sel.style.opacity = "1"; sel.style.height = on.offsetHeight + "px"; sel.style.width = Math.min(on.offsetWidth, body.clientWidth - x) + "px"; sel.style.left = x + "px";
    if (lastY !== null && !calm && Math.abs(lastY - y) > 1) { sel.style.transition = "none"; sel.style.transform = `translateY(${lastY}px)`; void sel.offsetWidth; sel.style.transition = ""; }
    sel.style.transform = `translateY(${y}px)`; lastY = y;
  }

  side.addEventListener("transitionend", e => { if (e.target === side) place(); });
  /* згортання в рейку */
  function setCollapsed(c, focus) {
    st.collapsed = c; LS.set("gnCollapsed", c);
    side.dataset.expanded = String(!c);
    const t = $("#gnToggle");
    t.innerHTML = icon(c ? "expand" : "collapse"); t.setAttribute("aria-label", c ? "Розгорнути меню" : "Згорнути меню"); t.title = t.getAttribute("aria-label");
    setTimeout(place, calm ? 0 : 320);
    if (focus) setTimeout(() => q.focus(), calm ? 0 : 260);
  }
  $("#gnToggle").addEventListener("click", () => { if (mob()) closeDrawer(); else setCollapsed(!st.collapsed); });
  $("#gnSearchBox").addEventListener("click", (e) => { if (side.dataset.expanded === "false" && !mob()) { e.preventDefault(); setCollapsed(false, true); } });
  q.addEventListener("input", () => { st.q = q.value; $("#gnClear").hidden = !q.value; paint(); });
  q.addEventListener("keydown", (e) => {
    if (e.key === "Enter") { const first = $(".gn-link", navEl); if (first) first.click(); }
    if (e.key === "Escape") { q.value = ""; st.q = ""; $("#gnClear").hidden = true; paint(); }
  });
  $("#gnClear").addEventListener("click", (e) => { e.preventDefault(); q.value = ""; st.q = ""; $("#gnClear").hidden = true; paint(); q.focus(); });
  $("#gnKbd").addEventListener("click", (e) => { e.preventDefault(); closeDrawer(); Neo.palette && Neo.palette(); });

  /* телефон: висувна панель */
  const scrim = document.createElement("div"); scrim.className = "gn-scrim"; document.body.appendChild(scrim);
  function openDrawer() { if (!mob()) return; side.dataset.expanded = "true"; document.body.classList.add("gn-open"); paint(); setTimeout(place, 320); }
  function closeDrawer() { document.body.classList.remove("gn-open"); }
  Neo.drawer = openDrawer;
  scrim.addEventListener("click", closeDrawer);
  addEventListener("keydown", (e) => { if (e.key === "Escape") closeDrawer(); });
  const top = $(".top");
  if (top) { const b = document.createElement("button"); b.className = "pill ico gn-burger"; b.type = "button"; b.setAttribute("aria-label", "Меню"); b.innerHTML = icon("list"); b.addEventListener("click", openDrawer); top.prepend(b); }
  const tb = $("#tabbar");
  if (tb) tb.addEventListener("click", (e) => { const a = e.target.closest('a[href="#more"]'); if (a && mob()) { e.preventDefault(); openDrawer(); } }, true);
  addEventListener("resize", () => { if (!mob()) { closeDrawer(); side.dataset.expanded = String(!st.collapsed); } place(); });

  /* стан ядра під назвою */
  const conn = () => { const c = $("#gnConn"); if (c) c.textContent = Neo.B.online ? "на зв'язку з ПК" : Neo.B.status === "wait" ? "шукаю ПК…" : "демо-режим"; };
  Neo.onConn(conn); conn();

  /* задачі на сьогодні: крапка біля «Задачі» */
  async function today() { try { const l = await Neo.Tasks.load(); st.today = l.filter((t) => !t.done && t.schedule.start <= Neo.today()).length; } catch (_) { st.today = 0; } paint(); }

  addEventListener("hashchange", () => setTimeout(paint, 0));
  addEventListener("nb:folders", () => paint());
  body.addEventListener("scroll", () => {}, { passive: true });
  setCollapsed(mob() ? false : st.collapsed);
  if (mob()) side.dataset.expanded = "true";
  setTimeout(() => { paint(); today(); }, 0);
  setInterval(() => { if (!document.hidden) today(); }, 15000);
  /* перемикач ПК/Телефон (лише для макета) — унизу меню */
  const moveSw = () => { const sw = $(".viewsw"), f = $(".gn-foot"); if (sw && f && sw.parentNode !== f) f.appendChild(sw); };
  moveSw(); setTimeout(moveSw, 100);
})();
