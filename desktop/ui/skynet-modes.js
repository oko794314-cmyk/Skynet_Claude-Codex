/* Колесо режимів: крутиш — обираєш, що має статися з комп'ютером, тиснеш «Увімкнути».
   Кожен режим робить лише те, що справді працює: гучність Windows, тема й колір стола, острівець, сценарій. */
(() => {
  "use strict";
  const MODES = [
    { id: "work", name: "Робота", icon: "M4 8h16v11H4zM9 8V5h6v3M4 13h16", def: { vol: 24, eve: false, hue: null, isle: true, scn: "" } },
    { id: "game", name: "Гра", icon: "M7 8h10a5 5 0 0 1 4 8c-1 2-3 2-4 0l-1-1H8l-1 1c-1 2-3 2-4 0a5 5 0 0 1 4-8zM8 10v4M6 12h4M16 11h.01M18 13h.01", def: { vol: 70, eve: true, hue: null, isle: false, scn: "" } },
    { id: "chill", name: "Чіл", icon: "M5 9h11v5a5 5 0 0 1-5 5h-1a5 5 0 0 1-5-5zM16 10h2a2.5 2.5 0 0 1 0 5h-2M8 3v3M12 3v3", def: { vol: 36, eve: true, hue: null, isle: true, scn: "" } },
    { id: "night", name: "Ніч", icon: "M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z", def: { vol: 10, eve: true, hue: null, isle: true, scn: "" } },
    { id: "own", name: "Своя", icon: "M12 5v14M5 12h14", def: { vol: 40, eve: false, hue: null, isle: true, scn: "" } },
  ];
  const HUES = [null, 95, 150, 190, 222, 268, 330];
  const STEP = 46, ICON = "M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17zM12 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5zM12 3.5v3M12 17.5v3M3.5 12h3M17.5 12h3";
  const esc = (v) => String(v).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const mod = (i) => ((i % MODES.length) + MODES.length) % MODES.length;
  const conf = (m) => ({ ...m.def, ...((ST.modes || {})[m.id] || {}) });
  const set = (m, k, v) => { (ST.modes || (ST.modes = {}))[m.id] = { ...conf(m), [k]: v }; save(); };
  let pos = null, scns = [], before = null, note = "";

  const P = (cx, cy, r, a) => `${(cx + r * Math.sin(a)).toFixed(1)} ${(cy - r * Math.cos(a)).toFixed(1)}`;
  function wheelSvg() {
    const cx = 300, cy = 330, R = 300, r = 196, rad = Math.PI / 180;
    let out = "";
    for (let k = -40; k < 40; k++) {
      const m = MODES[mod(k)], a = (k * STEP - 21) * rad, b = (k * STEP + 21) * rad;
      out += `<g class="md-seg" data-k="${k}" transform="rotate(0)"><path d="M${P(cx, cy, R - 30, a)}A${R - 30} ${R - 30} 0 0 1 ${P(cx, cy, R - 30, b)}L${P(cx, cy, r, b)}A${r} ${r} 0 0 0 ${P(cx, cy, r, a)}Z"/>
        <g transform="rotate(${k * STEP} ${cx} ${cy})"><g transform="translate(${cx - 11} ${cy - 256}) scale(.92)"><path class="md-ic" d="${m.icon}"/></g><text x="${cx}" y="${cy - 213}">${m.name}</text></g></g>`;
    }
    for (let t = -180; t < 180; t += 3) out += `<path class="md-tick" d="M${P(cx, cy, R - 14, t * rad)}L${P(cx, cy, R - (t % 15 ? 7 : 1), t * rad)}"/>`;
    return `<svg viewBox="0 0 600 190" role="listbox" aria-label="Режими"><g class="md-rot">${out}</g><path class="md-mark" d="M292 4h16l-8 11z"/></svg>`;
  }

  function sync(el) { // крутимо колесо й міняємо лише те, що залежить від режиму: колесо не перемальовується, тому їде плавно
    const m = MODES[mod(pos)], c = conf(m), on = ST.modeNow === m.id;
    el.style.setProperty("--md", c.hue == null ? "26" : c.hue);
    el.querySelector(".md-rot").style.transform = `rotate(${-pos * STEP}deg)`;
    el.querySelectorAll(".md-seg").forEach((s) => { const far = Math.abs(+s.dataset.k - pos); s.classList.toggle("on", far === 0); s.classList.toggle("far", far > 2); });
    const h = el.querySelector(".md-name");
    if (h.textContent !== m.name) { h.textContent = m.name; if (!matchMedia("(prefers-reduced-motion:reduce)").matches) h.animate([{ opacity: 0, transform: "translateY(10px)" }, { opacity: 1, transform: "none" }], { duration: 260, easing: "cubic-bezier(.23,1,.32,1)" }); }
    const scn = (scns.find((s) => String(s.id) === String(c.scn)) || {}).name;
    el.querySelector(".md-cards").innerHTML = `
      <div class="md-card"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 9v6h4l5 4V5L9 9zM17 9c1.5 2 1.5 4 0 6"/></svg><b>Гучність <span data-volv>${c.vol}%</span></b><input class="op-rng" type="range" min="0" max="100" step="2" value="${c.vol}" data-md="vol" aria-label="Гучність"></div>
      <button type="button" class="md-card" data-md="eve" role="switch" aria-checked="${c.eve}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z"/></svg><b>${c.eve ? "Вечірній екран" : "Денний екран"}</b><small>${c.eve ? "Тепліші гори на фоні" : "Звичайний фон"}</small></button>
      <button type="button" class="md-card" data-md="isle" role="switch" aria-checked="${c.isle}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16M8 6v3a4 4 0 0 0 8 0V6M7 18h10"/></svg><b>Острівець</b><small>${c.isle ? "Лишається зверху" : "Ховається, не заважає"}</small></button>
      <label class="md-card"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M13 3L5 14h6l-1 7 8-11h-6z"/></svg><b>${esc(scn || "Свої дії")}</b><select data-md="scn" aria-label="Сценарій"><option value="">без сценарію</option>${scns.map((s) => `<option value="${esc(s.id)}" ${String(s.id) === String(c.scn) ? "selected" : ""}>${esc(s.name)}</option>`).join("")}</select></label>`;
    el.querySelector(".md-go").textContent = on ? "Увімкнено ✓" : "Увімкнути";
    el.querySelector(".md-go").classList.toggle("done", on);
    el.querySelector(".md-back").hidden = !before;
    el.querySelector(".md-note").textContent = note;
  }

  function look(c) {
    const d = ST.desks[ST.desk] || (ST.desks[ST.desk] = {});
    d.acc = c.hue; ST.eveAuto = false; setEvening(c.eve);
    try { paint(); renderSide(); renderDesks(); } catch (_) {}
    if (window.SkIslandDesk) window.SkIslandDesk.set(c.isle);
  }
  const volume = (level) => window.SkBackend.api("/system/volume", { method: "POST", body: JSON.stringify({ level }) });
  async function apply(el) {
    const m = MODES[mod(pos)], c = conf(m), d = ST.desks[ST.desk] || {};
    before = { hue: d.acc == null ? null : d.acc, eve: !!ST.evening, isle: window.SkIslandDesk ? window.SkIslandDesk.enabled : true, mode: ST.modeNow || null };
    look(c); ST.modeNow = m.id; save(); note = ""; sync(el);
    try { before.vol = (await volume(c.vol)).before; }
    catch (_) { note = "Гучність змінити не вдалося."; }
    if (c.scn) { try { await window.SkBackend.api(`/scenarios/${c.scn}/run`, { method: "POST", body: JSON.stringify({ text: "" }) }); note = "Сценарій запущено."; } catch (e) { note = "Сценарій не запустився: " + e.message; } }
    sync(el);
  }

  function turn(el, to) { if (to === pos) return; pos = to; note = ""; sync(el); }
  function mount(el) {
    if (pos == null) pos = Math.max(0, MODES.findIndex((m) => m.id === ST.modeNow));
    el.innerHTML = `<div class="md-top"><h2 class="md-name" aria-live="polite"></h2><p>Крути коліщатко або скажи «йду грати».<br>Комп'ютер сам підлаштується.</p></div>
      <div class="md-cards"></div>
      <div class="md-acts"><button type="button" class="md-go"></button><button type="button" class="op-b md-back" hidden>Повернути як було</button><span class="md-note" role="status"></span></div>
      <div class="md-wheel" tabindex="0">${wheelSvg()}<img class="md-mas" src="look/mascot.png" alt=""></div>`;
    const wheel = el.querySelector(".md-wheel");
    let lock = 0, drag = null;
    el.addEventListener("wheel", (e) => { e.preventDefault(); if (Date.now() < lock || Math.abs(e.deltaY) < 4) return; lock = Date.now() + 180; turn(el, pos + Math.sign(e.deltaY)); }, { passive: false });
    el.addEventListener("keydown", (e) => { const s = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (s && !e.target.matches("input,select")) { e.preventDefault(); turn(el, pos + s); } if (e.key === "Enter" && e.target === wheel) apply(el); });
    wheel.addEventListener("pointerdown", (e) => { drag = { x: e.clientX, from: pos, seg: e.target.closest(".md-seg"), moved: false }; wheel.setPointerCapture(e.pointerId); wheel.focus({ preventScroll: true }); });
    wheel.addEventListener("pointermove", (e) => { if (!drag) return; const d = Math.round((drag.x - e.clientX) / 110); if (Math.abs(drag.x - e.clientX) > 8) drag.moved = true; if (d || drag.moved) turn(el, drag.from + d); });
    wheel.addEventListener("pointerup", () => { if (drag && !drag.moved && drag.seg) turn(el, +drag.seg.dataset.k); drag = null; });
    el.addEventListener("click", (e) => {
      const t = e.target.closest("button"); if (!t) return; const m = MODES[mod(pos)];
      if (t.classList.contains("md-go")) return apply(el);
      if (t.classList.contains("md-back")) { look(before); ST.modeNow = before.mode; if (before.vol != null) volume(before.vol).catch(() => {}); before = null; save(); note = "Повернув, як було."; return sync(el); }
      if (t.dataset.md) { set(m, t.dataset.md, t.getAttribute("aria-checked") !== "true"); sync(el); }
      if (t.dataset.hueq != null) { set(m, "hue", t.dataset.hueq === "" ? null : +t.dataset.hueq); sync(el); }
    });
    el.addEventListener("input", (e) => { if (e.target.dataset.md === "vol") { set(MODES[mod(pos)], "vol", +e.target.value); el.querySelector("[data-volv]").textContent = e.target.value + "%"; } });
    el.addEventListener("change", (e) => { if (e.target.dataset.md === "scn") { set(MODES[mod(pos)], "scn", e.target.value); sync(el); } });
    sync(el);
    window.SkBackend.api("/scenarios").then((l) => { scns = l || []; if (el.isConnected) sync(el); }).catch(() => {});
  }

  APPS.splice(4, 0, { id: "mode", t: "Режими", w: 700, h: 560 });
  ICONS.mode = ICON;
  const bf = bodyFor, wb = wireBody;
  bodyFor = (t) => (t.app === "mode" ? '<div class="md" data-quiet></div>' : bf(t));
  wireBody = (t, body) => { if (t.app !== "mode") return wb(t, body); body.dataset.tid = t.id; body.classList.add("flush"); mount(body.querySelector(".md")); };
  renderDock();
})();
