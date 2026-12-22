/* Майстер сценаріїв: «коли → зроби → потім». Складає звичайний граф нод-редактора, тож його можна відкрити там і доробити.
   Пропонує лише ті кроки, які є в каталозі ядра. */
(() => {
  "use strict";
  const esc = (x) => String(x == null ? "" : x).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const api = (p, o) => window.SkBackend.api(p, o);
  const toast = (m) => { try { window.toast(m); } catch (_) {} };
  const I = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
  /* type, назва, колір, значок, поля [ключ, підказка, тип, типове, варіанти] */
  const STEPS = [
    ["tool:open_app", "Відкрити програму", "#86aee8", "M4 5h16v14H4zM4 9h16", [["query", "Назва: Steam, Discord…", "text", ""]]],
    ["tool:open_url", "Відкрити сайт", "#7fd1c9", "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM3 12h18M12 3c3 3 3 15 0 18-3-3-3-15 0-18", [["url", "https://youtube.com", "text", ""]]],
    ["tool:set_volume", "Гучність", "#f0a574", "M4 9v6h4l5 4V5L8 9zM16 9q3 3 0 6", [["percent", "", "range", 50]]],
    ["tool:media_control", "Музика", "#c29be8", "M9 18V6l10-2v12M9 18a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0zM19 16a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0z", [["action", "", "pick", "play_pause", [["play_pause", "Пауза / грати"], ["next", "Наступна"], ["previous", "Попередня"], ["mute", "Без звуку"]]]]],
    ["tool:close_program", "Закрити програму", "#e8869c", "M4 5h16v14H4zM9 10l6 6M15 10l-6 6", [["name", "Назва: chrome, discord…", "text", ""]]],
    ["notify", "Сповіщення", "#e7c46f", "M6 17V11a6 6 0 0 1 12 0v6l2 2H4zM10 21h4", [["text", "Що написати", "text", ""]]],
    ["wait", "Пауза", "#a9a19a", "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7v5l3 2", [["seconds", "", "pick", 5, [[2, "2 с"], [5, "5 с"], [15, "15 с"], [60, "1 хв"]]]]],
    ["tool:note_append", "Дописати нотатку", "#a7d17f", "M6 3h9l4 4v14H6zM9 12h7M9 16h5", [["title", "Назва нотатки", "text", ""], ["content", "Що дописати", "text", ""]]],
    ["tool:weather", "Погода", "#8fd3ff", "M7 18h10a4 4 0 0 0 0-8 6 6 0 0 0-11 1 3.5 3.5 0 0 0 1 7z", []],
    ["tool:clean_temp_files", "Прибрати тимчасове", "#8fd1a8", "M5 7h14M9 7V4h6v3M7 7l1 13h8l1-13", []],
    ["tool:system_status", "Стан комп'ютера", "#d1c27f", "M3 13h4l2-6 4 12 2-6h6", []],
    ["tool:run_command", "Команда Windows", "#9f8fe8", "M4 5h16v14H4zM7 9l3 3-3 3M12 15h5", [["command", "start spotify:", "text", ""]]],
  ];
  const PRESETS = [
    ["Ігровий режим", "ігровий режим", [["tool:close_program", { name: "chrome" }], ["tool:set_volume", { percent: 70 }], ["notify", { text: "Ігровий режим увімкнено" }]]],
    ["Ранок", "доброго ранку", [["tool:weather", {}], ["tool:set_volume", { percent: 35 }], ["tool:open_url", { url: "https://youtube.com" }]]],
    ["Фокус", "час працювати", [["tool:close_program", { name: "discord" }], ["tool:set_volume", { percent: 20 }], ["notify", { text: "25 хвилин без відволікань" }], ["wait", { seconds: 60 }]]],
  ];
  const WHEN = [["phrase", "Скажу фразу", "M4 5h16v11H9l-5 4z"], ["hotkey", "Натисну клавіші", "M3 7h18v10H3zM7 11h.01M11 11h.01M15 11h.01M7 14h10"], ["daily", "Щодня о", "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7v5l3 2"], ["manual", "Лише кнопкою", "M8 5l11 7-11 7z"]];
  let defs = {}, el = null, st = null;
  const avail = () => STEPS.filter((s) => defs[s[0]]);
  const meta = (t) => STEPS.find((s) => s[0] === t);
  const fresh = (t, p) => ({ type: t, params: { ...Object.fromEntries(meta(t)[4].map((f) => [f[0], f[3]])), ...p } });

  function field(step, i, [key, hint, kind, , opts]) {
    const v = step.params[key];
    if (kind === "range") return `<label class="fw-range"><input type="range" min="0" max="100" step="5" value="${esc(v)}" data-f="${key}" data-i="${i}" style="--v:${v}%"><b>${v}%</b></label>`;
    if (kind === "pick") return `<div class="fw-picks">${opts.map(([o, l]) => `<button type="button" data-pick="${key}" data-v="${o}" data-i="${i}" class="${String(o) === String(v) ? "on" : ""}">${l}</button>`).join("")}</div>`;
    return `<input type="text" value="${esc(v)}" placeholder="${esc(hint)}" data-f="${key}" data-i="${i}" spellcheck="false">`;
  }
  const chain = () => (st.steps.length ? st.steps.map((s, i) => { const [, name, col, d, fields] = meta(s.type); return `<li class="fw-step${s.fresh ? " fresh" : ""}" style="--c:${col}"><i class="fw-ico">${I(d)}</i><div class="fw-body"><b>${name}</b>${fields.map((f) => field(s, i, f)).join("")}</div><div class="fw-tools">${i ? `<button type="button" data-up="${i}" title="Вище">↑</button>` : ""}<button type="button" data-del="${i}" title="Прибрати">×</button></div></li>`; }).join("") : '<li class="fw-empty">Натисни на дію зліва, і вона з\'явиться тут. Кроки виконуються зверху вниз.</li>');
  const whenField = () => st.when === "phrase" ? `<input type="text" data-w="phrase" value="${esc(st.phrase)}" placeholder="наприклад: ігровий режим">`
    : st.when === "hotkey" ? `<input type="text" data-w="keys" value="${esc(st.keys)}" placeholder="Натисни комбінацію тут" readonly>`
    : st.when === "daily" ? `<input type="time" data-w="time" value="${st.time}">` : "<small>Запуск кнопкою у списку сценаріїв.</small>";

  function paint() {
    el.querySelector(".fw-when").innerHTML = WHEN.map(([v, l, d]) => `<button type="button" data-when="${v}" class="${st.when === v ? "on" : ""}">${I(d)}<span>${l}</span></button>`).join("");
    el.querySelector(".fw-whenf").innerHTML = whenField();
    el.querySelector(".fw-chain").innerHTML = chain();
    st.steps.forEach((s) => delete s.fresh);
  }
  function graph() {
    const name = (el.querySelector("[data-name]").value || "").trim() || (st.when === "phrase" && st.phrase.trim()) || "Мій сценарій";
    const start = st.when === "hotkey" ? { id: "n1", type: "hotkey", name: "", x: 80, y: 120, params: { keys: st.keys } } : { id: "n1", type: "start", name: "", x: 80, y: 120, params: {} };
    const nodes = [start], edges = [];
    st.steps.forEach((s, i) => {
      const d = defs[s.type], params = {};
      (d.params || []).forEach((p) => { if (p.default !== "" && p.default !== undefined && !(d.tool && !p.required)) params[p.key] = p.default; });
      Object.entries(s.params).forEach(([k, v]) => { if (v !== "") params[k] = v; });
      if (s.type === "notify") { params.title = name; params.kind = params.kind || "info"; }
      const id = "n" + (i + 2);
      nodes.push({ id, type: s.type, name: "", x: 80 + 270 * (i + 1), y: 120 + (i % 2) * 36, params });
      edges.push({ id: "e" + (i + 1), from: "n" + (i + 1), port: "out", to: id });
    });
    return { name, enabled: true, nodes, edges, triggers: { phrases: st.when === "phrase" && st.phrase.trim() ? [st.phrase.trim()] : [], schedule: st.when === "daily" ? [{ kind: "daily", time: st.time, weekdays: [0, 1, 2, 3, 4, 5, 6], from: "", to: "" }] : [], hotkeys: [] } };
  }
  function problem() {
    if (!st.steps.length) return "Додай хоча б одну дію";
    if (st.when === "phrase" && !st.phrase.trim()) return "Напиши фразу, якою запускати";
    for (const s of st.steps) for (const [key, , kind] of meta(s.type)[4]) if (kind === "text" && !String(s.params[key]).trim()) return `Заповни поле в кроці «${meta(s.type)[1]}»`;
    return "";
  }
  async function save(thenOpen) {
    const bad = problem(); if (bad) { const m = el.querySelector(".fw-msg"); m.textContent = bad; m.classList.remove("shake"); void m.offsetWidth; m.classList.add("shake"); return; }
    try {
      const saved = await api("/scenarios", { method: "POST", body: JSON.stringify(graph()) });
      close(); window.SkNodes.refresh(); toast(`Сценарій «${saved.name}» готовий`);
      if (thenOpen) window.SkNodes.open(saved);
    } catch (e) { el.querySelector(".fw-msg").textContent = e.message; }
  }
  const close = () => { if (el) { el.remove(); el = null; } };

  async function open(preset) {
    try { defs = await window.SkNodes.catalog(); } catch (e) { return toast("Сценарії недоступні: " + e.message); }
    close();
    st = { when: "phrase", phrase: "", keys: "ctrl+alt+1", time: "09:00", steps: [] };
    el = document.createElement("div"); el.className = "fw"; el.setAttribute("role", "dialog"); el.setAttribute("aria-label", "Новий сценарій");
    el.innerHTML = `<div class="fw-win"><header><h2>Новий сценарій</h2><div class="fw-pre"><span>Готові:</span>${PRESETS.map((p, i) => `<button type="button" data-preset="${i}">${p[0]}</button>`).join("")}<button type="button" data-blank>Порожній редактор</button></div><button type="button" class="fw-x" data-close title="Закрити">×</button></header>
      <div class="fw-main"><aside><small>Дії</small><div class="fw-pal">${avail().map(([t, n, c, d]) => `<button type="button" data-add="${t}" style="--c:${c}">${I(d)}<span>${n}</span></button>`).join("")}</div></aside>
      <section><h3>Коли</h3><div class="fw-when"></div><div class="fw-whenf"></div><h3>Зроби по черзі</h3><ol class="fw-chain"></ol></section></div>
      <footer><input type="text" data-name placeholder="Назва (не обов'язково)"><span class="fw-msg" role="alert"></span><button type="button" data-save2>Зберегти й відкрити схему</button><button type="button" class="go" data-save>Зберегти</button></footer></div>`;
    document.body.append(el);
    el.addEventListener("click", (e) => {
      const b = e.target.closest("button"); if (!b) { if (e.target === el) close(); return; }
      const d = b.dataset;
      if ("close" in d) return close();
      if ("blank" in d) { close(); return window.SkNodes.open(); }
      if ("save" in d) return save(false);
      if ("save2" in d) return save(true);
      el.querySelector(".fw-msg").textContent = "";
      if (d.add) { st.steps.push({ ...fresh(d.add), fresh: true }); paint(); el.querySelector(".fw-chain").lastElementChild.scrollIntoView({ block: "nearest" }); return; }
      if (d.del != null) st.steps.splice(+d.del, 1);
      else if (d.up != null) { const i = +d.up; [st.steps[i - 1], st.steps[i]] = [st.steps[i], st.steps[i - 1]]; }
      else if (d.pick) { const s = st.steps[+d.i]; s.params[d.pick] = d.pick === "seconds" ? +d.v : d.v; }
      else if (d.when) st.when = d.when;
      else if (d.preset != null) { const [n, phrase, steps] = PRESETS[+d.preset]; st.when = "phrase"; st.phrase = phrase; el.querySelector("[data-name]").value = n; st.steps = steps.filter(([t]) => defs[t]).map(([t, p]) => ({ ...fresh(t, p), fresh: true })); }
      else return;
      paint();
    });
    el.addEventListener("input", (e) => {
      const t = e.target, d = t.dataset;
      if (d.w) st[d.w] = t.value;
      else if (d.f) { const v = t.type === "range" ? +t.value : t.value; st.steps[+d.i].params[d.f] = v; if (t.type === "range") { t.style.setProperty("--v", v + "%"); t.nextElementSibling.textContent = v + "%"; } }
    });
    el.addEventListener("keydown", (e) => {
      if (e.key === "Escape") { e.stopPropagation(); return close(); }
      if (e.target.dataset.w !== "keys") { e.stopPropagation(); return; }
      e.preventDefault(); e.stopPropagation();
      const k = e.key.toLowerCase(); if (["control", "alt", "shift", "meta", "tab"].includes(k)) return;
      const mods = [e.ctrlKey && "ctrl", e.altKey && "alt", e.shiftKey && "shift", e.metaKey && "win"].filter(Boolean);
      if (!mods.length) return;
      st.keys = [...mods, e.code.startsWith("Key") ? e.code.slice(3).toLowerCase() : e.code.startsWith("Digit") ? e.code.slice(5) : k].join("+"); e.target.value = st.keys;
    });
    if (preset != null) el.querySelector(`[data-preset="${preset}"]`).click(); else paint();
  }

  /* картки-заготовки над списком сценаріїв */
  function decorate(host) {
    if (host.hasAttribute("data-hk") || host.querySelector(".fw-start")) return;
    const d = document.createElement("div"); d.className = "fw-start";
    d.innerHTML = `<button type="button" class="fw-card new" data-fw><b>Створити сценарій</b><span>Коли щось станеться, SkyNet сам зробить твої дії</span><em>+</em></button>${PRESETS.map((p, i) => `<button type="button" class="fw-card" data-fw="${i}" style="--c:${["#c29be8", "#f0a574", "#86aee8"][i]}"><b>${p[0]}</b><span>«${p[1]}»</span><i>${p[2].map(([t]) => `<u style="--c:${meta(t)[2]}">${I(meta(t)[3])}</u>`).join("<s></s>")}</i></button>`).join("")}`;
    host.prepend(d);
    d.addEventListener("click", (e) => { const b = e.target.closest("[data-fw]"); if (!b) return; e.stopPropagation(); open(b.dataset.fw === "" ? null : +b.dataset.fw); });
  }
  let queued = false;
  new MutationObserver(() => { if (queued) return; queued = true; queueMicrotask(() => { queued = false; document.querySelectorAll("[data-scenlist]").forEach((h) => { if (h.querySelector(".skl-h")) decorate(h); }); }); }).observe(document.body, { childList: true, subtree: true });

  const css = document.createElement("style");
  css.textContent = `
.fw-start{display:grid;grid-template-columns:1.4fr 1fr 1fr 1fr;gap:10px;margin-bottom:18px}
.fw-card{position:relative;display:flex;flex-direction:column;align-items:flex-start;gap:6px;min-height:128px;padding:16px;border:0;border-radius:22px;text-align:left;font:inherit;color:var(--ink);cursor:pointer;overflow:hidden;background:linear-gradient(160deg,color-mix(in srgb,var(--c) 26%,transparent),color-mix(in srgb,var(--c) 6%,transparent));transition:translate .3s cubic-bezier(.3,1.7,.5,1)}
.fw-card:hover{translate:0 -5px}.fw-card b{font-size:15.5px}.fw-card span{font-size:12.5px;color:var(--mut);line-height:1.4}
.fw-card.new{background:var(--acc);color:#23160d}.fw-card.new span{color:#4a3222}.fw-card.new em{position:absolute;right:14px;bottom:4px;font-style:normal;font-size:52px;line-height:1;font-weight:300;transition:rotate .4s cubic-bezier(.3,1.7,.5,1)}.fw-card.new:hover em{rotate:90deg}
.fw-card i{display:flex;align-items:center;margin-top:auto}.fw-card u{display:grid;place-items:center;width:28px;height:28px;border-radius:9px;background:var(--c);text-decoration:none}.fw-card u svg{width:16px;height:16px;fill:none;stroke:#1d1410;stroke-width:1.9}.fw-card s{width:12px;height:2px;background:color-mix(in srgb,var(--ink) 30%,transparent)}
@media(max-width:1100px){.fw-start{grid-template-columns:1fr 1fr}}
.fw{position:fixed;inset:0;z-index:4000;display:grid;place-items:center;background:#0009;font-size:14px;color:var(--ink)}
.fw *{box-sizing:border-box}
.fw-win{width:min(940px,94vw);height:min(640px,92vh);display:flex;flex-direction:column;border-radius:28px;background:#1c1613;border:1px solid var(--line);box-shadow:0 30px 80px #000a;animation:fw-in .4s cubic-bezier(.3,1.35,.4,1) both;overflow:hidden}
@keyframes fw-in{from{opacity:0;transform:translateY(30px) scale(.95)}}
.fw header{display:flex;align-items:center;gap:16px;padding:16px 20px;flex-wrap:wrap}.fw h2{margin:0;font-size:21px;font-weight:700}.fw h3{margin:0 0 8px;font-size:13px;font-weight:600;color:var(--mut)}
.fw button{font:inherit;color:var(--ink);cursor:pointer;border:0;background:color-mix(in srgb,var(--ink) 7%,transparent);border-radius:12px;padding:7px 13px;transition:transform .3s cubic-bezier(.3,1.7,.5,1),background .2s}
.fw button:hover{background:color-mix(in srgb,var(--ink) 13%,transparent)}.fw button:active{transform:scale(.94)}
.fw-pre{display:flex;align-items:center;gap:6px;flex:1;flex-wrap:wrap}.fw-pre span{color:var(--mut);font-size:13px}.fw .fw-x{font-size:20px;line-height:1;padding:6px 12px}
.fw-main{flex:1;min-height:0;display:flex;border-block:1px solid var(--line)}
.fw aside{width:250px;flex:none;overflow:auto;padding:14px 14px;border-right:1px solid var(--line)}.fw aside small{color:var(--mut)}
.fw-pal{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:8px}.fw .fw-pal button{display:flex;flex-direction:column;align-items:center;gap:7px;padding:12px 4px;border-radius:18px;font-size:12px;text-align:center;line-height:1.25}.fw .fw-pal button:hover{transform:translateY(-3px);background:color-mix(in srgb,var(--c) 24%,transparent)}
.fw svg{width:20px;height:20px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}.fw-pal svg{color:var(--c)}
.fw section{flex:1;min-width:0;overflow:auto;padding:16px 22px}
.fw-when{display:flex;gap:8px;flex-wrap:wrap}.fw .fw-when button{display:flex;align-items:center;gap:8px}.fw .fw-when button.on{background:var(--acc);color:#23160d;font-weight:600}
.fw input[type=text],.fw input[type=time]{font:inherit;color:var(--ink);background:color-mix(in srgb,var(--ink) 6%,transparent);border:1px solid var(--line);border-radius:12px;padding:8px 12px;width:100%;color-scheme:dark}.fw input:focus-visible{outline:2px solid var(--acc);outline-offset:1px}
.fw-whenf{margin:10px 0 18px;max-width:360px}.fw-whenf small{color:var(--mut)}
.fw-chain{list-style:none;margin:0;padding:0}.fw-step{position:relative;display:flex;gap:12px;align-items:flex-start;padding:12px;margin-bottom:18px;border-radius:20px;background:color-mix(in srgb,var(--c) 12%,transparent)}
.fw-step:not(:last-child)::after{content:"";position:absolute;left:31px;top:100%;width:3px;height:18px;background:repeating-linear-gradient(var(--c) 0 5px,transparent 5px 9px);background-size:3px 9px;animation:fw-flow .7s linear infinite}
@keyframes fw-flow{to{background-position:0 9px}}
.fw-step.fresh{animation:fw-drop .45s cubic-bezier(.3,1.6,.5,1) both}@keyframes fw-drop{from{opacity:0;transform:translateX(-30px) scale(.9)}}
.fw-ico{display:grid;place-items:center;width:40px;height:40px;flex:none;border-radius:14px;background:var(--c);color:#1d1410}.fw-body{flex:1;min-width:0;display:grid;gap:7px}.fw-tools{display:flex;gap:4px}.fw .fw-tools button{padding:3px 10px}
.fw-picks{display:flex;flex-wrap:wrap;gap:5px}.fw .fw-picks button{padding:5px 11px;font-size:13px}.fw .fw-picks button.on{background:var(--c);color:#1d1410}
.fw-range{display:flex;align-items:center;gap:12px}.fw .fw-range input{flex:1;appearance:none;-webkit-appearance:none;height:14px!important;border-radius:9px;border:0;padding:0;background:linear-gradient(90deg,var(--c) var(--v),color-mix(in srgb,var(--ink) 14%,transparent) var(--v))!important}.fw-range input::-webkit-slider-thumb{appearance:none;width:22px;height:22px;border-radius:50%;background:#fff;box-shadow:0 3px 8px #0008;cursor:grab}.fw-range b{width:46px;text-align:right}
.fw-empty{padding:26px;border:2px dashed var(--line);border-radius:20px;color:var(--mut);text-align:center}
.fw footer{display:flex;gap:10px;align-items:center;padding:14px 20px}.fw footer input{max-width:250px}.fw-msg{flex:1;color:#ff9d8a;font-size:13px}.fw-msg.shake{animation:fw-shake .35s}@keyframes fw-shake{25%{transform:translateX(-7px)}75%{transform:translateX(7px)}}
.fw footer button.go{background:var(--acc);color:#23160d;font-weight:600;padding:9px 22px}
@media(prefers-reduced-motion:reduce){.fw-win,.fw-step,.fw-step::after{animation:none!important}}`;
  document.head.append(css);
  window.SkFlow = { open };
})();
