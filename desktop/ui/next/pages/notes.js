"use strict";
/* Нотатки: на полиці видно всі папки; обрана піднімається, і з неї витягується картка на весь низ. */
(() => {
  const { $, $$, esc, uid, icon, S, save, toast, pages } = SK;
  let open = null;
  pages.notes = { title: "Нотатки", icon: "notes", mount(el) {
    el.classList.add("full");
    el.innerHTML = SK.head("Нотатки", "Натисни на папку, і картка витягнеться з неї. «[ ]» на початку рядка робить галочку.") + `<div class="shelf"></div><div data-sheet style="flex:1;min-height:0;display:flex;flex-direction:column"></div>`;
    const shelf = $(".shelf", el), host = $("[data-sheet]", el);
    const note = () => S.notes.find((n) => n.id === open) || S.notes[0];
    const count = (n) => { const l = n.lines.filter((x) => x.t.trim()).length; return l ? l + (l % 10 === 1 && l % 100 !== 11 ? " рядок" : l % 10 >= 2 && l % 10 <= 4 && (l % 100 < 10 || l % 100 > 20) ? " рядки" : " рядків") : "порожньо"; };
    const folders = () => { const x = shelf.scrollLeft; shelf.innerHTML = S.notes.map((n) => `<button class="folder ${n === note() ? "on" : ""}" data-n="${n.id}"><b class="ell">${esc(n.t || "Без назви")}</b><small>${count(n)}</small></button>`).join("") + `<button class="folder add" data-add>${icon("plus")}Нова</button>`; shelf.scrollLeft = x; };
    const line = (l, i) => `<div class="line ${l.c ? "done" : ""}" data-i="${i}">${l.c === undefined ? "" : `<input type="checkbox" ${l.c ? "checked" : ""} aria-label="Зроблено">`}<input type="text" value="${esc(l.t)}" placeholder="${i === 0 && note().lines.length === 1 ? "Почни писати. Enter додає рядок." : ""}" maxlength="500"></div>`;
    const lines = (focus, at) => { $(".lines", host).innerHTML = note().lines.map(line).join(""); if (focus != null) { const f = $(`.line[data-i="${focus}"] input[type=text]`, host); if (f) { f.focus(); const p = at == null ? f.value.length : at; f.setSelectionRange(p, p); } } };
    function sheet() {
      const n = note();
      if (!n) { host.innerHTML = '<div class="empty"><h2>Нотаток нема</h2><p class="mut">Натисни «Нова».</p></div>'; return; }
      open = n.id;
      host.innerHTML = `<article class="sheet"><div class="row"><input class="title grow" value="${esc(n.t)}" aria-label="Назва" maxlength="60" placeholder="Назва"><button class="btn" data-todo>${icon("check")}Галочка</button><button class="btn" data-del aria-label="Видалити нотатку">${icon("trash")}</button></div><div class="lines"></div></article>`;
      lines();
    }
    const touch = () => { save(); folders(); };
    folders(); sheet();
    shelf.onclick = (e) => {
      if (e.target.closest("[data-add]")) { const n = { id: uid(), t: "Нова нотатка", lines: [{ t: "" }] }; S.notes.push(n); open = n.id; touch(); sheet(); shelf.scrollLeft = 1e6; $(".title", host).select(); return; }
      const f = e.target.closest("[data-n]"); if (f && f.dataset.n !== open) { open = f.dataset.n; folders(); sheet(); }
    };
    shelf.onwheel = (e) => { if (e.deltaY) shelf.scrollLeft += e.deltaY; };
    let lastRow = 0;
    host.addEventListener("focusin", (e) => { const r = e.target.closest(".line"); if (r) lastRow = +r.dataset.i; });
    host.oninput = (e) => {
      const n = note();
      if (e.target.matches(".title")) { n.t = e.target.value; return touch(); }
      const row = e.target.closest(".line"); if (!row || e.target.type !== "text") return;
      const l = n.lines[+row.dataset.i], m = e.target.value.match(/^\[ ?\]\s?(.*)$/);
      if (m && l.c === undefined) { l.c = false; l.t = m[1]; touch(); return lines(+row.dataset.i, 0); }
      l.t = e.target.value; touch();
    };
    host.onchange = (e) => { if (e.target.type !== "checkbox") return; const row = e.target.closest(".line"); note().lines[+row.dataset.i].c = e.target.checked; row.classList.toggle("done", e.target.checked); touch(); };
    host.onkeydown = (e) => {
      const row = e.target.closest(".line"); if (!row || e.target.type !== "text") return;
      const n = note(), i = +row.dataset.i, l = n.lines[i], a = e.target.selectionStart;
      if (e.key === "Enter") { e.preventDefault(); const rest = l.t.slice(a); l.t = l.t.slice(0, a); n.lines.splice(i + 1, 0, l.c === undefined ? { t: rest } : { c: false, t: rest }); touch(); lines(i + 1, 0); }
      else if (e.key === "Backspace" && a === 0 && e.target.selectionEnd === 0) {
        if (l.c !== undefined) { e.preventDefault(); delete l.c; touch(); lines(i, 0); }
        else if (i > 0) { e.preventDefault(); const p = n.lines[i - 1], at = p.t.length; p.t += l.t; n.lines.splice(i, 1); touch(); lines(i - 1, at); }
      } else if (e.key === "ArrowUp" || e.key === "ArrowDown") { e.preventDefault(); lines(Math.max(0, Math.min(n.lines.length - 1, i + (e.key === "ArrowUp" ? -1 : 1)))); }
    };
    host.onclick = (e) => {
      const n = note();
      if (e.target.closest("[data-todo]")) { const i = Math.min(lastRow, n.lines.length - 1), l = n.lines[i]; if (l.c === undefined) l.c = false; else delete l.c; touch(); lines(i); }
      else if (e.target.closest("[data-del]")) { const at = S.notes.indexOf(n); S.notes.splice(at, 1); open = (S.notes[Math.max(0, at - 1)] || {}).id; touch(); sheet(); toast(`«${n.t}» видалено`, "Повернути", () => { S.notes.splice(at, 0, n); open = n.id; save(); if (shelf.isConnected) { folders(); sheet(); } }); }
    };
  } };
})();
