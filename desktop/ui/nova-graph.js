/* Редактор вузлів за макетом Svat (node-v4.html): палітра зліва, блоки витягуються на полотно, порти з'єднуються лініями,
   ножиці, кошик, налаштування біля вузла. Вузли й запуск справжні: каталог і сценарії ядра. */
(() => {
  "use strict";
  if (!window.SkNodes || !window.SkNodes.palette) return;
  const esc = (x) => String(x ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const api = (p, o) => window.SkBackend.api(p, o);
  const STATE = { running: "виконується", ok: "готово", error: "помилка", skipped: "пропущено" };
  let root, $, C, G, V, sel, selEdge, drag, cut, cutMode, status, dirty, running;

  const css = document.createElement("style");
  css.textContent = `
.ng{position:fixed;inset:0;z-index:100000;display:none;grid-template-rows:auto 1fr auto;background:var(--bgt,#161616);color:var(--ink,#eee);font:13px/1.4 "Segoe UI Variable Text","Segoe UI",sans-serif}
.ng.on{display:grid;animation:ngin .28s cubic-bezier(.2,.9,.25,1)}@keyframes ngin{from{opacity:0;transform:scale(.98)}}
.ng button,.ng input,.ng textarea,.ng select{font:inherit;color:inherit}.ng button{background:none;border:0;cursor:pointer}
.ng .gl{background:color-mix(in srgb,var(--surf,#222) 80%,transparent);border:1px solid var(--line);backdrop-filter:blur(20px) saturate(160%);box-shadow:0 14px 34px -18px #000}
.ng header{display:flex;align-items:center;gap:8px;padding:9px 14px;border-bottom:1px solid var(--line)}
.ng header input{width:240px;background:none;border:1px solid transparent;border-radius:8px;padding:5px 9px;font-weight:600;font-size:14px}.ng header input:hover,.ng header input:focus{border-color:var(--line);outline:0}
.ng header span{margin-left:auto;color:var(--mut);font-size:12px}
.ng header button{padding:6px 12px;border-radius:8px}.ng header button:hover{background:rgba(255,255,255,.08)}.ng header button.pri{background:var(--acc);color:#1c120c;font-weight:600}.ng header button.on{background:#e8695c;color:#fff}
.ng .view{position:relative;overflow:hidden;touch-action:none;background-image:radial-gradient(circle at 1px 1px,rgba(255,255,255,.13) 1px,transparent 1.5px);background-size:24px 24px}
.ng .view.cutting{cursor:crosshair}.ng .world{position:absolute;left:0;top:0;transform-origin:0 0}
.ng .wires{position:absolute;left:0;top:0;width:1px;height:1px;overflow:visible;pointer-events:none}
.ng .wires path{fill:none;stroke:rgba(255,255,255,.32);stroke-width:2;stroke-linecap:round}.ng .wires path.on,.ng .wires path.tmp{stroke:var(--acc)}.ng .wires path.tmp{stroke-dasharray:5 4}
.ng .wires path.flow{stroke:var(--acc);stroke-dasharray:6 6;animation:ngflow .6s linear infinite}.ng .wires path.hit{stroke:transparent;stroke-width:14;pointer-events:stroke;cursor:pointer}@keyframes ngflow{to{stroke-dashoffset:-12}}
.ng .wires .pulse{fill:var(--acc);filter:drop-shadow(0 0 4px var(--acc))}.ng .cut{position:absolute;inset:0;width:100%;height:100%;pointer-events:none}.ng .cut polyline{fill:none;stroke:#ff6b60;stroke-width:1.5;stroke-dasharray:4 3}
.ng .ngn{position:absolute;width:200px;background:var(--surf,#222);border:1px solid rgba(255,255,255,.14);border-radius:12px;box-shadow:0 10px 24px -12px #000;user-select:none;cursor:grab}
.ng .ngn.sel{border-color:var(--acc);box-shadow:0 0 0 3px color-mix(in srgb,var(--acc) 28%,transparent)}
.ng .ngn.running{border-color:var(--acc);animation:ngp 1s ease-in-out infinite}.ng .ngn.ok{border-color:#3ecf72}.ng .ngn.error{border-color:#ff5c50;animation:ngshake .4s}
@keyframes ngp{50%{box-shadow:0 0 0 8px transparent}0%,100%{box-shadow:0 0 0 0 color-mix(in srgb,var(--acc) 40%,transparent)}}@keyframes ngshake{25%{translate:-4px 0}75%{translate:4px 0}}
.ng .ngh{position:relative;display:flex;align-items:center;gap:8px;height:34px;padding:0 12px;border-bottom:1px solid var(--line);font-weight:600;font-size:12.5px}
.ng .ngh i{width:8px;height:8px;border-radius:50%;background:var(--c);flex:none}.ng .ngh span{flex:1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.ng .ngh em{font-style:normal;font-weight:400;font-size:11px;color:var(--mut)}
.ng .ngs{padding:6px 12px;color:var(--mut);font-size:11.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.ng .ngr{position:relative;height:22px;display:flex;justify-content:flex-end;align-items:center;padding:0 14px;color:var(--mut);font-size:11.5px}
.ng .ngpt{position:absolute;top:50%;width:13px;height:13px;margin-top:-6.5px;border-radius:50%;background:var(--surf,#222);border:2px solid rgba(255,255,255,.42);cursor:crosshair;transition:transform .12s}
.ng .ngpt.pin{left:-7px;top:66px}.ng .ngpt.pout{right:-7px}.ng .ngpt:hover,.ng .ngpt.hot{border-color:var(--acc);transform:scale(1.45)}.ng .ngpt.linked{background:var(--acc);border-color:var(--acc)}
.ng .pal{position:absolute;left:14px;top:14px;bottom:14px;width:220px;display:flex;flex-direction:column;border-radius:14px;z-index:5}
.ng .pal>input{margin:10px;padding:7px 10px;border-radius:9px;border:1px solid var(--line);background:rgba(255,255,255,.05);outline:0}
.ng .pb{overflow:auto;padding:0 6px 10px;flex:1;scrollbar-width:thin}
.ng .pg{display:flex;width:100%;justify-content:space-between;padding:9px 6px 4px;font-size:10.5px;text-transform:uppercase;letter-spacing:.06em;color:var(--mut)!important}
.ng .pi{display:flex;align-items:center;gap:8px;width:100%;padding:6px 8px;border-radius:8px;text-align:left;cursor:grab;touch-action:none}.ng .pi:hover{background:rgba(255,255,255,.08)}.ng .pi i{width:7px;height:7px;border-radius:50%;background:var(--c);flex:none}
.ng .ghost{position:fixed;z-index:100002;pointer-events:none;padding:8px 14px;border-radius:10px;border:1px solid var(--acc);background:var(--surf,#222);opacity:.95;rotate:-2deg}
.ng .insp{position:absolute;width:264px;max-height:calc(100% - 20px);overflow:auto;border-radius:14px;padding:12px;z-index:6;display:none}.ng .insp.on{display:block}
.ng .insp h4{margin:0 0 4px;font-size:13px}.ng .insp p{margin:0 0 10px;color:var(--mut);font-size:11.5px}
.ng label.f,.ng .dlg label{display:grid;gap:4px;margin-bottom:9px;font-size:11px;color:var(--mut)}
.ng .fi{width:100%;box-sizing:border-box;padding:6px 9px;border-radius:8px;border:1px solid var(--line);background:rgba(255,255,255,.05);font-size:12.5px;color:var(--ink);outline:0}.ng .fi:focus{border-color:var(--acc)}.ng textarea.fi{min-height:56px;resize:vertical}.ng select.fi option{background:#222}
.ng .trash{position:absolute;right:18px;bottom:18px;width:72px;height:72px;border-radius:20px;display:none;place-items:center;z-index:5;font-size:11px;transition:transform .15s}.ng .view.dragging .trash{display:grid}.ng .trash.over{background:#e8695c;transform:scale(1.12)}
.ng footer{padding:7px 14px;border-top:1px solid var(--line);color:var(--mut);font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.ng .veil{position:absolute;inset:0;z-index:40;display:grid;place-items:center;background:#0007}.ng .dlg{width:380px;border-radius:16px;padding:18px}.ng .dlg h3{margin:0 0 12px;font-size:14.5px}.ng .dlg pre{white-space:pre-wrap;word-break:break-word;max-height:180px;overflow:auto;color:var(--mut);font-size:11.5px}
.ng .btns{display:flex;justify-content:flex-end;gap:8px;margin-top:8px}.ng .btns button{padding:7px 14px;border-radius:9px;border:1px solid var(--line)}.ng .btns button.pri{background:var(--acc);color:#1c120c;border-color:transparent}
.ng .empty{position:absolute;left:250px;right:30px;bottom:26px;text-align:center;color:var(--mut);pointer-events:none}`;
  document.head.append(css);

  function build() {
    if (root) return;
    root = document.createElement("div"); root.className = "ng";
    root.innerHTML = `<header><button data-a="back">← Назад</button><input data-name placeholder="Назва сценарію" aria-label="Назва сценарію"><span data-st></span>
      <button data-a="cut" title="Ножиці: проведи лінію, щоб розрізати зв'язки">✂ Ножиці</button><button data-a="fit">Показати все</button><button data-a="run">▶ Запустити</button><button data-a="clear">Очистити</button><button data-a="save" class="pri">Зберегти</button></header>
      <div class="view"><div class="world"><svg class="wires"></svg><div class="nodes"></div></div><svg class="cut"></svg><div class="empty">Витягни блок із панелі зліва. Потім тягни від кружечка праворуч до кружечка ліворуч.</div>
        <div class="pal gl"><input placeholder="Знайти блок" aria-label="Знайти блок"><div class="pb"></div></div><div class="insp gl"></div><div class="trash gl">Видалити</div></div>
      <footer></footer>`;
    document.body.append(root);
    $ = (s) => root.querySelector(s);
    const view = $(".view");
    root.addEventListener("keydown", (e) => { e.stopPropagation(); if (e.key === "Escape") { const v = $(".veil"); v ? v.remove() : close(); } else if ((e.key === "Delete" || e.key === "Backspace") && !e.target.closest("input,textarea,select")) removeSel(); else if ((e.ctrlKey || e.metaKey) && e.code === "KeyS") { e.preventDefault(); askSave(); } });
    root.addEventListener("pointerdown", (e) => e.stopPropagation()); root.addEventListener("click", (e) => e.stopPropagation());
    $("header").addEventListener("click", (e) => {
      const a = (e.target.closest("[data-a]") || {}).dataset?.a; if (!a) return;
      if (a === "back") close(); else if (a === "save") askSave(); else if (a === "run") (running ? api(`/runs/${running}/cancel`, { method: "POST" }).catch(() => {}) : run());
      else if (a === "fit") fit(); else if (a === "clear") { if (confirm("Прибрати всі блоки з полотна?")) { G.nodes = []; G.edges = []; sel = selEdge = null; changed(); } }
      else if (a === "cut") { cutMode = !cutMode; e.target.classList.toggle("on", cutMode); view.classList.toggle("cutting", cutMode); }
    });
    $("[data-name]").addEventListener("input", (e) => { G.name = e.target.value; touch(); });
    $(".pal>input").addEventListener("input", palette);
    $(".pal").addEventListener("pointerdown", (e) => {
      const b = e.target.closest("[data-type]"); if (!b) return; e.preventDefault();
      const type = b.dataset.type, x0 = e.clientX, y0 = e.clientY; let ghost = null;
      const move = (m) => { if (!ghost && Math.hypot(m.clientX - x0, m.clientY - y0) > 5) { ghost = document.createElement("div"); ghost.className = "ghost"; ghost.textContent = b.textContent; root.append(ghost); } if (ghost) { ghost.style.left = m.clientX - 40 + "px"; ghost.style.top = m.clientY - 16 + "px"; } };
      const up = (u) => {
        removeEventListener("pointermove", move); removeEventListener("pointerup", up);
        const r = view.getBoundingClientRect();
        if (ghost) { ghost.remove(); if (u.clientX > $(".pal").getBoundingClientRect().right && u.clientY > r.top && u.clientY < r.bottom) add(type, ...toWorld(u.clientX - 40, u.clientY - 17)); }
        else add(type, (r.width / 2 - V.x) / V.k - 100 + (G.nodes.length % 4) * 26, (r.height / 2 - V.y) / V.k - 60 + (G.nodes.length % 4) * 26);
      };
      addEventListener("pointermove", move); addEventListener("pointerup", up);
    });
    view.addEventListener("pointerdown", down); view.addEventListener("pointermove", move); view.addEventListener("pointerup", up); view.addEventListener("pointercancel", up);
    view.addEventListener("wheel", (e) => { if (e.target.closest(".pal,.insp,.veil")) return; e.preventDefault(); const r = view.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top, k = Math.max(0.35, Math.min(1.8, V.k * (e.deltaY < 0 ? 1.1 : 1 / 1.1))); V.x = mx - ((mx - V.x) * k) / V.k; V.y = my - ((my - V.y) * k) / V.k; V.k = k; apply(); }, { passive: false });
    $(".insp").addEventListener("input", (e) => { const n = node(sel), k = e.target.dataset.p; if (!n) return; if (k) n.params[k] = e.target.type === "checkbox" ? e.target.checked : e.target.type === "number" && e.target.value !== "" ? +e.target.value : e.target.value; else if (e.target.dataset.nm != null) n.name = e.target.value; touch(); nodes(); wires(); });
    $(".insp").addEventListener("click", (e) => { if (e.target.closest("[data-rm]")) removeSel(); });
  }

  const node = (id) => G.nodes.find((n) => n.id === id);
  const def = (t) => C.defs[t] || { type: t, label: t, color: "#999", params: [], ports: ["out"], desc: "" };
  const log = (t) => { $("footer").textContent = t; };
  const touch = () => { dirty = true; $("[data-st]").textContent = "Не збережено"; };
  const changed = () => { touch(); nodes(); wires(); inspect(); };
  const toWorld = (cx, cy) => { const r = $(".view").getBoundingClientRect(); return [(cx - r.left - V.x) / V.k, (cy - r.top - V.y) / V.k]; };
  function apply() { $(".world").style.transform = `translate(${V.x}px,${V.y}px) scale(${V.k})`; const s = $(".view").style; s.backgroundSize = `${24 * V.k}px ${24 * V.k}px`; s.backgroundPosition = `${V.x}px ${V.y}px`; place(); }
  function add(type, x, y) {
    const n = { id: "n" + (1 + Math.max(0, ...G.nodes.map((q) => parseInt(q.id.replace(/\D/g, "")) || 0))), type, name: "", x: Math.round(x), y: Math.round(y), params: {} };
    (def(type).params || []).forEach((p) => { if (p.default !== "" && p.default != null) n.params[p.key] = p.default; });
    G.nodes.push(n); sel = n.id; selEdge = null; changed(); log(`Додано «${def(type).label}»`);
  }
  function removeSel() {
    if (selEdge) G.edges = G.edges.filter((e) => e.id !== selEdge); else if (sel) { G.nodes = G.nodes.filter((n) => n.id !== sel); G.edges = G.edges.filter((e) => e.from !== sel && e.to !== sel); } else return;
    sel = selEdge = null; changed(); log("Видалено");
  }
  function link(from, port, to) {
    if (from === to) return log("Не можна з'єднати блок сам із собою");
    G.edges = G.edges.filter((e) => !(e.from === from && e.port === port));
    G.edges.push({ id: "e" + (1 + Math.max(0, ...G.edges.map((e) => parseInt(e.id.replace(/\D/g, "")) || 0))), from, port, to });
    changed(); log("З'єднано");
  }
  function palette() {
    const q = $(".pal>input").value.trim().toLowerCase(), hit = (d) => !q || (d.label + " " + (d.desc || "")).toLowerCase().includes(q);
    const item = (d) => `<button class="pi" data-type="${esc(d.type)}" title="${esc(d.desc || "")}" style="--c:${d.color}"><i></i>${esc(d.label)}</button>`;
    $(".pb").innerHTML = C.cats.map((c) => {
      const list = c.id === "quick" ? (q ? [] : C.quick.map((t) => C.defs[t]).filter(Boolean)) : Object.values(C.defs).filter((d) => d.group === c.id && hit(d));
      if (!list.length) return "";
      const open = q || C.open.has(c.id);
      return `<button class="pg" data-g="${esc(c.id)}">${esc({ builtin: "Система", info: "Інформація", memory: "Пам'ять", general: "Інше", mcp: "MCP", media: "Медіа", office: "Документи", comms: "Повідомлення" }[String(c.label).toLowerCase()] || c.label)}<b>${open ? "▾" : "▸"}</b></button>${open ? list.map(item).join("") : ""}`;
    }).join("");
    $(".pb").onclick = (e) => { const g = e.target.closest("[data-g]"); if (!g) return; C.open.has(g.dataset.g) ? C.open.delete(g.dataset.g) : C.open.add(g.dataset.g); palette(); };
  }
  function nodes() {
    $(".empty").hidden = G.nodes.length > 1;
    $(".nodes").innerHTML = G.nodes.map((n) => {
      const d = def(n.type), p = C.portsOf(n), st = status[n.id] || {};
      return `<div class="ngn ${n.id === sel ? "sel" : ""} ${st.status || ""}" data-id="${n.id}" style="left:${n.x}px;top:${n.y}px;--c:${d.color}">
        <div class="ngh"><i></i><span>${esc(n.name || d.label)}</span><em>${STATE[st.status] || ""}</em>${C.hasIn(n) ? `<b class="ngpt pin ${G.edges.some((e) => e.to === n.id) ? "linked" : ""}" data-in="${n.id}"></b>` : ""}</div>
        <div class="ngs">${esc(st.error || st.out || C.summary(n) || d.label)}</div>
        ${p.ports.map((pt) => `<div class="ngr">${esc(p.labels[pt] || (pt === "out" ? "далі" : pt))}<b class="ngpt pout ${G.edges.some((e) => e.from === n.id && e.port === pt) ? "linked" : ""}" data-out="${n.id}" data-port="${esc(pt)}"></b></div>`).join("")}</div>`;
    }).join("");
  }
  function pos(el) { const r = el.getBoundingClientRect(); return toWorld(r.left + r.width / 2, r.top + r.height / 2); }
  const bez = (a, b) => { const d = Math.max(60, Math.abs(b[0] - a[0]) / 2); return `M${a[0]},${a[1]}C${a[0] + d},${a[1]} ${b[0] - d},${b[1]} ${b[0]},${b[1]}`; };
  const portEl = (from, port) => $(`[data-out="${from}"][data-port="${CSS.escape(port)}"]`);
  function wires() {
    let s = "";
    for (const e of G.edges) {
      const a = portEl(e.from, e.port), b = $(`[data-in="${e.to}"]`); if (!a || !b) continue;
      const d = bez(pos(a), pos(b)), cls = (status[e.to] || {}).status === "running" ? "flow" : selEdge === e.id ? "on" : "";
      s += `<path class="hit" data-edge="${e.id}" d="${d}"/><path class="${cls}" data-wire="${e.id}" d="${d}"/><circle r="3" class="pulse"><animateMotion dur="2.4s" repeatCount="indefinite" begin="-${(s.length % 24) / 10}s" path="${d}"/></circle>`;
    }
    if (drag && drag.k === "wire" && drag.m) { const a = portEl(drag.from, drag.port); if (a) s += `<path class="tmp" d="${bez(pos(a), drag.m)}"/>`; }
    $(".wires").innerHTML = s;
  }
  function inspect() {
    const n = sel && node(sel), box = $(".insp"); box.classList.toggle("on", !!n); if (!n) return;
    const d = def(n.type);
    const field = (p) => {
      const v = n.params[p.key] ?? p.default ?? "", a = `class="fi" data-p="${esc(p.key)}"`;
      const c = p.kind === "select" ? `<select ${a}>${(p.required ? [] : [""]).concat(p.options || []).filter((o, i, l) => l.indexOf(o) === i).map((o) => `<option value="${esc(o)}" ${String(o) === String(v) ? "selected" : ""}>${esc(o === "" ? "не вибрано" : o)}</option>`).join("")}</select>`
        : p.kind === "bool" ? `<input type="checkbox" data-p="${esc(p.key)}" ${v ? "checked" : ""}>` : p.kind === "textarea" || p.kind === "json" ? `<textarea ${a}>${esc(typeof v === "object" ? JSON.stringify(v) : v)}</textarea>` : `<input ${a} type="${p.kind === "number" ? "number" : "text"}" value="${esc(v)}">`;
      return `<label class="f" title="${esc(p.help || "")}">${esc(p.label)}${c}</label>`;
    };
    box.innerHTML = `<h4>${esc(d.label)}</h4><p>${esc(d.desc || "")}</p><label class="f">Своя назва блоку<input class="fi" data-nm value="${esc(n.name || "")}"></label>${(d.params || []).map(field).join("")}<div class="btns"><button data-rm>Видалити блок</button></div>`;
    place();
  }
  function place() {
    const box = $(".insp"), el = sel && $(`.ngn[data-id="${sel}"]`); if (!el || !box.classList.contains("on")) return;
    const v = $(".view").getBoundingClientRect(), r = el.getBoundingClientRect(), w = box.offsetWidth, h = box.offsetHeight;
    let left = r.right - v.left + 18; if (left + w > v.width - 8) left = r.left - v.left - w - 18;
    box.style.left = Math.max(8, left) + "px"; box.style.top = Math.max(8, Math.min(r.top - v.top, v.height - h - 8)) + "px";
  }

  function down(e) {
    if (e.button || e.target.closest(".pal,.insp,.veil")) return;
    const view = $(".view"); view.setPointerCapture(e.pointerId); root.focus();
    const out = e.target.closest("[data-out]"), inp = e.target.closest("[data-in]"), nd = e.target.closest(".ngn"), edge = e.target.dataset.edge;
    if (cutMode) { cut = [[e.clientX - view.getBoundingClientRect().left, e.clientY - view.getBoundingClientRect().top]]; return; }
    if (out) drag = { k: "wire", from: out.dataset.out, port: out.dataset.port, m: null };
    else if (inp && G.edges.some((x) => x.to === inp.dataset.in)) { const x = G.edges.filter((q) => q.to === inp.dataset.in).pop(); G.edges = G.edges.filter((q) => q !== x); drag = { k: "wire", from: x.from, port: x.port, m: toWorld(e.clientX, e.clientY) }; touch(); nodes(); wires(); }
    else if (nd) { const n = node(nd.dataset.id); sel = n.id; selEdge = null; drag = { k: "node", n, dx: e.clientX / V.k - n.x, dy: e.clientY / V.k - n.y, x0: e.clientX, y0: e.clientY, moved: false }; nodes(); wires(); inspect(); }
    else if (edge) { selEdge = edge; sel = null; wires(); inspect(); log("Зв'язок вибрано: Delete прибирає його"); }
    else { sel = selEdge = null; nodes(); wires(); inspect(); drag = { k: "pan", x: e.clientX - V.x, y: e.clientY - V.y }; }
  }
  function move(e) {
    const view = $(".view"), r = view.getBoundingClientRect();
    if (cut) { cut.push([e.clientX - r.left, e.clientY - r.top]); $(".cut").innerHTML = `<polyline points="${cut.join(" ")}"/>`; return; }
    if (!drag) return;
    if (drag.k === "pan") { V.x = e.clientX - drag.x; V.y = e.clientY - drag.y; apply(); }
    else if (drag.k === "wire") { drag.m = toWorld(e.clientX, e.clientY); wires(); }
    else {
      if (!drag.moved && Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) < 4) return;
      drag.moved = true; view.classList.add("dragging"); $(".insp").classList.remove("on");
      drag.n.x = Math.round(e.clientX / V.k - drag.dx); drag.n.y = Math.round(e.clientY / V.k - drag.dy);
      const el = $(`.ngn[data-id="${drag.n.id}"]`); el.style.left = drag.n.x + "px"; el.style.top = drag.n.y + "px"; wires();
      const t = $(".trash").getBoundingClientRect(); $(".trash").classList.toggle("over", e.clientX >= t.left && e.clientY >= t.top && e.clientX <= t.right && e.clientY <= t.bottom);
    }
  }
  function up(e) {
    if (cut) {
      // перетин розрізу з лінією: точки лінії беремо з самого SVG
      const v = $(".view").getBoundingClientRect(), pts = [];
      for (let i = 1; i < cut.length; i++) for (let t = 0; t <= 1; t += 0.2) pts.push([cut[i - 1][0] + (cut[i][0] - cut[i - 1][0]) * t, cut[i - 1][1] + (cut[i][1] - cut[i - 1][1]) * t]);
      const gone = [...root.querySelectorAll("[data-wire]")].filter((p) => { const len = p.getTotalLength(); for (let s = 0; s <= len; s += 6) { const q = p.getPointAtLength(s), x = q.x * V.k + V.x, y = q.y * V.k + V.y; if (pts.some(([a, b]) => Math.hypot(a - x, b - y) < 7)) return true; } return false; }).map((p) => p.dataset.wire);
      cut = null; $(".cut").innerHTML = "";
      if (gone.length) { G.edges = G.edges.filter((x) => !gone.includes(x.id)); changed(); log("Розрізано зв'язків: " + gone.length); }
      return;
    }
    const d = drag; drag = null; $(".view").classList.remove("dragging"); if (!d) return;
    if (d.k === "wire") {
      const t = document.elementFromPoint(e.clientX, e.clientY), nd = t && t.closest(".ngn"), n = nd && node(nd.dataset.id);
      if (n && C.hasIn(n)) link(d.from, d.port, n.id); else wires();
    } else if (d.k === "node" && d.moved) { if ($(".trash").classList.contains("over")) { $(".trash").classList.remove("over"); removeSel(); } else { touch(); inspect(); } }
  }
  function fit() {
    const r = $(".view").getBoundingClientRect(); if (!G.nodes.length) { V = { x: 0, y: 0, k: 1 }; return apply(); }
    const xs = G.nodes.map((n) => n.x), ys = G.nodes.map((n) => n.y), x0 = Math.min(...xs), y0 = Math.min(...ys), w = Math.max(...xs) + 200 - x0, h = Math.max(...ys) + 120 - y0, left = 250;
    const k = Math.max(0.6, Math.min(1, (r.width - left - 30) / w, (r.height - 60) / h));
    V = { k, x: left + Math.max(0, (r.width - left - 30 - w * k) / 2) - x0 * k, y: Math.max(30, (r.height - h * k) / 2) - y0 * k }; apply(); wires();
  }

  function modal(html) { const v = document.createElement("div"); v.className = "veil"; v.innerHTML = `<form class="dlg gl" autocomplete="off">${html}</form>`; $(".view").append(v); return v; }
  const payload = () => ({ name: (G.name || "").trim(), enabled: G.enabled, nodes: G.nodes, edges: G.edges, triggers: G.triggers, view: { x: V.x, y: V.y, k: V.k } });
  function askSave() {
    const t = G.triggers, s = t.schedule[0], mode = !s ? "none" : t.schedule.length === 1 && s.kind === "once" ? "once" : t.schedule.length === 1 && s.kind === "daily" && !(s.weekdays || []).length ? "daily" : "keep";
    const at = s && s.at ? s.at.split("T") : ["", ""];
    const v = modal(`<h3>Зберегти сценарій</h3><label>Назва<input class="fi" data-f="n" required value="${esc(G.name)}" placeholder="Наприклад: Ранкова рутина"></label>
      <label>Фраза в чаті, яка його запускає<input class="fi" data-f="p" value="${esc(t.phrases.join(", "))}" placeholder="почни ранок"></label>
      <label>Розклад<select class="fi" data-f="m">${mode === "keep" ? '<option value="keep">Залишити, як налаштовано</option>' : ""}<option value="none">Не за розкладом</option><option value="once">Один раз</option><option value="daily">Щодня</option></select></label>
      <label data-w="d">Дата<input class="fi" type="date" data-f="d" value="${at[0]}"></label><label data-w="t">Час<input class="fi" type="time" data-f="t" value="${(s && s.time) || (at[1] || "").slice(0, 5)}"></label>
      <div class="btns"><button type="button" data-x>Скасувати</button><button class="pri">Зберегти</button></div>`);
    const f = (k) => v.querySelector(`[data-f="${k}"]`), sync = () => { v.querySelector('[data-w="d"]').hidden = f("m").value !== "once"; v.querySelector('[data-w="t"]').hidden = !["once", "daily"].includes(f("m").value); };
    f("m").value = mode; sync(); f("m").onchange = sync; v.querySelector("[data-x]").onclick = () => v.remove(); f("n").focus();
    v.querySelector("form").onsubmit = async (e) => {
      e.preventDefault(); const m = f("m").value;
      if ((m === "once" && !(f("d").value && f("t").value)) || (m === "daily" && !f("t").value)) return log("Вкажи дату й час розкладу");
      G.name = f("n").value.trim(); $("[data-name]").value = G.name; t.phrases = f("p").value.split(",").map((x) => x.trim()).filter(Boolean);
      if (m === "none") t.schedule = []; else if (m === "once") t.schedule = [{ kind: "once", at: f("d").value + "T" + f("t").value }]; else if (m === "daily") t.schedule = [{ kind: "daily", time: f("t").value, weekdays: [] }];
      v.remove(); await save();
    };
  }
  async function save() {
    try {
      const r = G.id ? await api("/scenarios/" + G.id, { method: "PUT", body: JSON.stringify(payload()) }) : await api("/scenarios", { method: "POST", body: JSON.stringify(payload()) });
      G.id = r.id; dirty = false; $("[data-st]").textContent = "Збережено"; log("Сценарій збережено"); return true;
    } catch (e) { log("Не збережено: " + e.message); return false; }
  }
  function setRun(id) { running = id; const b = $('[data-a="run"]'); b.textContent = id ? "■ Зупинити" : "▶ Запустити"; }
  async function run() {
    status = {}; nodes(); wires();
    try {
      const r = G.id && !dirty ? await api(`/scenarios/${G.id}/run`, { method: "POST", body: JSON.stringify({ text: "" }) }) : await api("/scenario-drafts/run", { method: "POST", body: JSON.stringify({ scenario: { ...payload(), name: G.name || "Чернетка" }, text: "" }) });
      setRun(r.run_id); log("Виконується…");
      const st = window.SkBackend.state, res = await fetch(st.url + "/runs/" + r.run_id + "/events", { headers: { Authorization: "Bearer " + st.token } });
      const rd = res.body.getReader(), dec = new TextDecoder(); let buf = "", final = "", failed = "";
      for (;;) {
        const { value, done } = await rd.read(); if (done) break; buf += dec.decode(value, { stream: true }); let i;
        while ((i = buf.indexOf("\n\n")) >= 0) {
          const chunk = buf.slice(0, i); buf = buf.slice(i + 2);
          const ev = /^event: (.+)$/m.exec(chunk), dt = /^data: (.+)$/m.exec(chunk); if (!ev) continue; let d = {}; try { d = JSON.parse(dt ? dt[1] : "{}"); } catch (_) {}
          if (ev[1] === "scenario.node") { status[d.node] = d; nodes(); wires(); }
          else if (ev[1] === "approval.requested") approve(r.run_id, d);
          else if (ev[1] === "message.completed") final = d.text || ""; else if (ev[1] === "error") failed = d.message || "Помилка";
        }
      }
      log(failed || final || "Готово");
    } catch (e) { log("Не вдалося: " + e.message); }
    setRun(null);
  }
  function approve(runId, d) {
    const ask = d.tool === "ask_user", text = ask ? String((d.args || {}).question || "") : Object.entries(d.args || {}).map(([k, v]) => `${k}: ${typeof v === "string" ? v : JSON.stringify(v)}`).join("\n").slice(0, 600);
    const v = modal(`<h3>${esc(ask ? "Підтверди" : d.label || "Дозвіл на дію")}</h3><pre>${esc(text || "Дозволити цю дію?")}</pre><div class="btns"><button type="button" data-v="0">${ask ? "Ні" : "Відхилити"}</button><button type="button" class="pri" data-v="1">${ask ? "Так" : "Дозволити"}</button></div>`);
    v.querySelectorAll("[data-v]").forEach((b) => (b.onclick = () => { v.remove(); api(`/runs/${runId}/approvals/${encodeURIComponent(d.id)}`, { method: "POST", body: JSON.stringify({ approved: b.dataset.v === "1", remember: false }) }).catch((e) => log(e.message)); }));
  }

  async function open(sc) {
    let data; try { data = await window.SkNodes.palette(); } catch (e) { return toast("Сценарії недоступні: " + e.message); }
    build();
    C = { ...data, open: (C && C.open) || new Set(["quick"]) };
    G = sc ? JSON.parse(JSON.stringify(sc)) : { id: "", name: "", enabled: true, nodes: [{ id: "n1", type: "start", name: "", x: 80, y: 120, params: {} }], edges: [] };
    G.triggers = { phrases: [], schedule: [], hotkeys: [], ...(G.triggers || {}) };
    G.nodes.forEach((n) => (n.params = n.params || {}));
    V = { x: 0, y: 0, k: 1 }; sel = selEdge = drag = cut = null; status = {}; dirty = false; running = null;
    root.classList.add("on"); root.tabIndex = -1; root.focus();
    $("[data-name]").value = G.name || ""; $("[data-st]").textContent = G.id ? "Збережено" : "Новий"; $(".pal>input").value = "";
    log("Витягни блок із панелі · з'єднуй порти перетягуванням · клік по блоку відкриває налаштування");
    palette(); nodes(); inspect(); fit();
  }
  async function close() {
    if (dirty) {
      const v = modal(`<h3>Зберегти зміни?</h3><div class="btns"><button type="button" data-v="c">Скасувати</button><button type="button" data-v="n">Не зберігати</button><button type="button" class="pri" data-v="y">Зберегти</button></div>`);
      v.onclick = (e) => { const a = e.target.dataset.v; if (!a) return; v.remove(); if (a === "y") askSave(); else if (a === "n") { dirty = false; close(); } };
      return;
    }
    if (running) api(`/runs/${running}/cancel`, { method: "POST" }).catch(() => {});
    root.classList.remove("on"); window.SkNodes.refresh();
  }
  window.SkGraph = { open, close };
})();
