// Налаштування v3: один акуратний екран замість купи макетів.
// Схема як у налаштувань shadcn / 21st.dev: ліворуч розділи, праворуч одна колонка (до 720 px), групи з короткою назвою,
// у групі — рядки «назва ліворуч, перемикач праворуч». Нічого не виходить за край: у вузькому вікні розділи стають
// смужкою зверху, рядки переносяться. Кожен перемикач справжній: зберігається одразу й одразу діє.
(() => {
  const css = document.createElement("style");
  css.textContent = `
.s3{container-type:inline-size;height:100%;min-height:0;color:var(--ink);font-size:14px;box-sizing:border-box}
.s3-w{display:flex;height:100%;min-height:0}
.s3 *{box-sizing:border-box}
.s3-nav{width:196px;flex:none;padding:22px 10px;border-right:1px solid var(--line);overflow:auto;display:flex;flex-direction:column;gap:2px}
.s3-nav button{display:flex;align-items:center;gap:10px;width:100%;padding:9px 12px;border:0;border-radius:10px;background:transparent;color:var(--mut);font:inherit;font-size:14px;cursor:pointer;text-align:left}
.s3-nav button:hover{color:var(--ink);background:color-mix(in srgb,var(--ink) 5%,transparent)}
.s3-nav button.on{color:var(--ink);background:color-mix(in srgb,var(--acc) 16%,transparent)}
.s3-nav svg{width:17px;height:17px;flex:none;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
.s3-main{flex:1;min-width:0;overflow:auto;padding:26px 32px 64px;scrollbar-width:thin}
.s3-in{max-width:720px;margin:0 auto}
.s3-in>h2{margin:0 0 20px;font-size:22px;font-weight:600;letter-spacing:-.01em}
.s3-g{margin:0 0 22px}
.s3-gt{margin:0 0 8px 4px;font-size:12px;font-weight:600;letter-spacing:.04em;text-transform:uppercase;color:var(--mut)}
.s3-box{border:1px solid var(--line);border-radius:14px;background:color-mix(in srgb,var(--ink) 3%,transparent);overflow:hidden}
.s3-row{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px 16px;padding:11px 16px;min-height:52px;border-top:1px solid var(--line)}
.s3-row:first-child{border-top:0}
.s3-l{flex:1 1 180px;min-width:0;overflow-wrap:anywhere}
.s3-l small{display:block;margin-top:2px;color:var(--mut);font-size:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.s3-c{flex:0 1 auto;max-width:100%;display:flex;align-items:center;flex-wrap:wrap;gap:6px;justify-content:flex-end}
.s3-seg{display:inline-flex;flex-wrap:wrap;gap:2px;padding:3px;border-radius:10px;background:color-mix(in srgb,var(--ink) 6%,transparent)}
.s3-seg button{border:0;background:transparent;color:var(--mut);font:inherit;font-size:13px;padding:6px 12px;border-radius:8px;cursor:pointer;white-space:nowrap}
.s3-seg button.on{background:color-mix(in srgb,var(--acc) 28%,transparent);color:var(--ink)}
.s3-btn{border:1px solid var(--line);background:transparent;color:var(--ink);font:inherit;font-size:13px;padding:6px 12px;border-radius:9px;cursor:pointer;white-space:nowrap}
.s3-btn:hover{border-color:var(--acc)} .s3-btn.pri{background:color-mix(in srgb,var(--acc) 24%,transparent);border-color:transparent}
.s3-btn.dan:hover{border-color:#e8836f;color:#e8836f}
.s3-sw{width:40px;height:22px;border-radius:99px;border:1px solid var(--line);background:color-mix(in srgb,var(--ink) 10%,transparent);position:relative;cursor:pointer;flex:none;padding:0}
.s3-sw::after{content:"";position:absolute;top:2px;left:2px;width:16px;height:16px;border-radius:50%;background:var(--mut);transition:left .15s,background .15s}
.s3-sw[aria-pressed="true"]{background:color-mix(in srgb,var(--acc) 45%,transparent)} .s3-sw[aria-pressed="true"]::after{left:20px;background:var(--acc)}
.s3-dots{display:grid;grid-template-columns:repeat(7,22px);gap:7px;justify-content:end}
.s3-dot{width:22px;height:22px;border-radius:50%;border:2px solid transparent;cursor:pointer;padding:0;background:var(--c)}
.s3-dot.on{border-color:var(--ink);box-shadow:0 0 0 2px color-mix(in srgb,var(--ink) 25%,transparent)}
.s3 select,.s3 textarea,.s3 input[type=text]{max-width:100%;font:inherit;font-size:13px;color:var(--ink);background:color-mix(in srgb,var(--ink) 5%,transparent);border:1px solid var(--line);border-radius:9px;padding:7px 10px}
.s3 textarea{width:100%;min-height:86px;resize:vertical;line-height:1.45}
.s3-pad{padding:14px 16px;min-width:0;overflow-wrap:anywhere}
.s3-pad *{max-width:100%}
.s3-pad h3,.s3-pad>p{display:none}
.s3-tag{font-size:12px;color:#e8b86f;white-space:nowrap}
.s3-kbd{display:inline-block;padding:2px 7px;border:1px solid var(--line);border-radius:6px;font-size:12px;color:var(--ink);white-space:nowrap}
.s3-empty{padding:14px 16px;color:var(--mut);font-size:13px}
.s3-msg{padding:0 16px 10px;font-size:12px;color:#e8836f}
.s3-ok{font-size:12px;color:#9fd6a6}
.s3-list{max-height:300px;overflow:auto;scrollbar-width:thin}
@container (max-width:680px){
  .s3-w{flex-direction:column}
  .s3-nav{width:auto;height:auto;flex:none;flex-direction:row;align-items:center;overflow-x:auto;overflow-y:hidden;border-right:0;border-bottom:1px solid var(--line);padding:8px}
  .s3-nav button{width:auto;flex:none;white-space:nowrap;padding:7px 10px}
  .s3-main{flex:1;min-height:0;padding:18px 14px 48px}
  .s3-c{justify-content:flex-start}
  .s3-dots{justify-content:start}
}`;
  document.head.append(css);

  const esc = (x) => String(x == null ? "" : x).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const api = (p, o) => window.SkBackend.api(p, o);
  const I = (d) => `<svg viewBox="0 0 24 24"><path d="${d}"/></svg>`;
  const TABS = [
    ["look", "Вигляд", "M4 5h16v11H4zM8 20h8M12 16v4"],
    ["agent", "Агент", "M12 3l1.8 4.6L18 9l-4.2 1.4L12 15l-1.8-4.6L6 9l4.2-1.4zM18 15l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8z"],
    ["voice", "Голос", "M12 3a3 3 0 0 1 3 3v6a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3zM5 11a7 7 0 0 0 14 0M12 18v3"],
    ["access", "Доступ", "M12 3l8 3v6c0 4.5-3.4 8-8 9-4.6-1-8-4.5-8-9V6z"],
    ["keys", "Клавіші", "M3 7h18v10H3zM7 11h.01M11 11h.01M15 11h.01M7 14h10"],
    ["pet", "Улюбленець", "M12 21c-4 0-7-2.5-7-6 0-3 2-5 4-7 1 2 2 3 3 3s2-1 3-3c2 2 4 4 4 7 0 3.5-3 6-7 6z"],
  ];
  const ACC = [230, 210, 190, 165, 150, 120, 80, 48, 34, 20, 335, 300];
  const BG = [215, 200, 165, 150, 120, 300, 320, 280, 250, 45, 25, 0];
  const ALWAYS = [["Оплата й покупки", "завжди"], ["Повідомлення й листи людям", "завжди"], ["Видалення файлів", "завжди"],
    ["Системні команди", "завжди"], ["Паролі, картки, коди з SMS", "ніколи не вводить"]];

  const row = (label, control, sub = "") => `<div class="s3-row"><div class="s3-l">${label}${sub ? `<small title="${esc(sub)}">${esc(sub)}</small>` : ""}</div><div class="s3-c">${control}</div></div>`;
  const group = (title, inner, attrs = "") => `<section class="s3-g"${attrs}>${title ? `<div class="s3-gt">${title}</div>` : ""}<div class="s3-box">${inner}</div></section>`;
  const seg = (name, opts, cur) => `<div class="s3-seg">${opts.map(([v, l]) => `<button data-${name}="${v}" class="${String(v) === String(cur) ? "on" : ""}">${l}</button>`).join("")}</div>`;
  const sw = (name, on) => `<button class="s3-sw" data-${name} aria-pressed="${!!on}"></button>`;
  const desk = () => { ST.desks = ST.desks || [{}]; return ST.desks[ST.desk] = ST.desks[ST.desk] || {}; };
  const applyDesk = () => { try { save(); paint(); renderSide(); renderDesks(); } catch (_) {} };
  const evening = () => { try { return eveEff(); } catch (_) { return !!ST.evening; } };

  // ---------- розділи ----------
  function look() {
    const d = desk(), bgm = d.bgm || ST.bgMode || "mount", lite = window.SkPerf ? window.SkPerf.lite() : false;
    const dots = (key, list, cur, col) => `<div class="s3-dots"><button class="s3-dot${cur == null ? " on" : ""}" data-${key}="-1" title="Типовий" style="--c:${col(null)}"></button>${list.map((h) => `<button class="s3-dot${+cur === h ? " on" : ""}" data-${key}="${h}" style="--c:${col(h)}"></button>`).join("")}</div>`;
    const U = (window.SkUpdate && window.SkUpdate.state) || {};
    const upd = U.busy ? "Перевіряю…" : U.available ? "Є оновлення" : U.msg || "Остання версія";
    return group("Тема", row("Тема", seg("s3th", [[0, "Звичайна"], [1, "Вечірня"]], evening() ? 1 : 0))
        + row("Фон", seg("s3bgm", [["mount", "Гори"], ["waves", "Хвилі"]], bgm))
        + row("Колір", dots("s3acc", ACC, d.acc, (h) => (h == null ? "hsl(26 77% 73%)" : `hsl(${h} 60% 68%)`)))
        + row("Колір фону", dots("s3bg", BG, d.bg, (h) => (h == null ? "hsl(25 16% 20%)" : `hsl(${h} 30% 34%)`))))
      + group("Екран", row("Тьмяніти без дії", `<select data-s3idle>${[[0, "Ніколи"], [10000, "10 с"], [20000, "20 с"], [60000, "1 хв"], [300000, "5 хв"]].map(([v, l]) => `<option value="${v}"${(ST.idleDim == null ? 20000 : ST.idleDim) === v ? " selected" : ""}>${l}</option>`).join("")}</select>`)
        + row("Острівець на столі", sw("s3isl", !(window.SkIslandDesk && !window.SkIslandDesk.enabled)))
        + row("Легкий режим", sw("s3lite", lite), "Без розмиття й анімацій: для слабкого ПК"))
      + (window.SkUpdate ? group("Оновлення", row(esc(upd), `<button class="s3-btn" data-s3upd${U.busy ? " disabled" : ""}>${U.available ? "Встановити" : "Перевірити"}</button>`)) : "");
  }

  function agent() {
    return group("Моделі", `<div data-s3prov><div class="s3-empty">Завантажую…</div></div>`)
      + group("Як відповідати", `<div class="s3-pad"><textarea data-s3persona placeholder="Напр.: коротко, українською, без зайвих списків">${esc(ST.persona || "")}</textarea></div>`)
      + group("Що агент пам'ятає", `<div data-s3mem><div class="s3-empty">Завантажую…</div></div>`)
      + group("Месенджери", `<div class="s3-pad sk-ag" data-card="telegramCard"><div data-tg></div></div>`)
      + group("Власні інструменти", `<div class="s3-pad sk-ag" data-card="customCard"><div data-custom></div></div>`);
  }

  function voice() {
    return group("Голос і розпізнавання", `<div class="s3-pad sk-ag" data-card="voiceCard"><div data-voice></div></div>`)
      + group("Як почати розмову", `<div class="s3-pad" data-card="activationCard"></div>`);
  }

  function access() {
    return `<div data-s3sess></div>` + group("Самостійність", `<div class="s3-pad sk-ag" data-card="modesCard"><div data-modes></div></div>`)
      + group("Теки для файлів", `<div data-s3fold><div class="s3-empty">Завантажую…</div></div>`)
      + group("Завжди питає дозволу", ALWAYS.map(([n, t]) => row(n, `<span class="s3-tag">${t}</span>`)).join(""))
      + group("Дозволи інструментів", `<div class="s3-pad sk-ag" data-card="toolsCard"><div data-tools></div></div>`);
  }

  function keys() {
    let list = []; try { list = bindDefaults(); } catch (_) {}
    const name = (b) => { try { return b.label || bindActionName(b.action); } catch (_) { return b.label || b.action; } };
    return group("Гарячі клавіші", (list.length ? list.map((b) => row(esc(name(b)), `<span class="s3-kbd">${esc(b.keys)}</span><button class="s3-btn" data-s3bedit="${esc(b.id)}">Змінити</button><button class="s3-btn dan" data-s3bdel="${esc(b.id)}">✕</button>`)).join("") : '<div class="s3-empty">Поки порожньо</div>')
      + row("", `<button class="s3-btn pri" data-s3badd>+ Додати</button>`))
      + '<p style="color:var(--mut);font-size:12px;margin:-10px 4px 0">Клавіші для своїх сценаріїв — у «Команди → Хоткеї».</p>';
  }

  function pet() {
    return group("", row("Показувати улюбленця", sw("s3pet", ST.petEnabled))
      + row("Шапка", seg("s3hat", [["none", "Без шапки"], ["cap", "Кепка"], ["wizard", "Чарівна"]], ST.petHat || "none")));
  }

  const PAGES = { look, agent, voice, access, keys, pet };

  // ---------- живі частини (дані з ядра) ----------
  async function provs(root) {
    const box = root.querySelector("[data-s3prov]"); if (!box) return;
    let list = [];
    try { list = (await api("/providers")).filter((p) => p.connected); } catch (e) { box.innerHTML = `<div class="s3-empty">${esc(e.message)}</div>`; return; }
    box.innerHTML = (list.length ? list.map((p) => row(`<span style="color:#7fd18b">●</span> ${esc(p.name)}`, `<button class="s3-btn dan" data-s3unprov="${esc(p.id)}">Прибрати</button>`)).join("")
      : '<div class="s3-empty">Жодної моделі. Додай ключ, щоб агент працював.</div>') + row("", `<button class="s3-btn pri" data-s3addprov>+ Додати модель</button>`);
  }
  async function mem(root) {
    const box = root.querySelector("[data-s3mem]"); if (!box) return;
    let list;
    try { list = await api("/agent/memory"); } catch (e) { box.innerHTML = `<div class="s3-empty">${esc(e.message)}</div>`; return; }
    box.innerHTML = list.length ? `<div class="s3-list">${list.map((f) => row(esc(f.text), `<button class="s3-btn" data-s3forget="${f.id}">Забути</button>`)).join("")}</div>`
      : '<div class="s3-empty">Поки нічого. Скажи: «запам\'ятай, що…»</div>';
  }
  async function folders(root) {
    const box = root.querySelector("[data-s3fold]"); if (!box) return;
    let st;
    try { st = await api("/agent/folders"); } catch (e) { box.innerHTML = `<div class="s3-empty">${esc(e.message)}</div>`; return; }
    box._st = st;
    box.innerHTML = st.folders.map((f, i) => row(esc(f.name), `<button class="s3-sw" data-s3fold-i="${i}" aria-pressed="${f.on}"></button>`, f.path)).join("") + '<div class="s3-msg" data-s3foldmsg></div>';
  }
  async function sess(root) {
    const box = root.querySelector("[data-s3sess]"); if (!box) return;
    let st; try { st = await api("/agent/permissions"); } catch (_) { return; }
    box.innerHTML = st.session ? group("", row("Дозволено до кінця сесії", `<button class="s3-btn dan" data-s3unsess>Скасувати</button>`, "Не питає про звичайні дії. Гроші й відправку питає завжди")) : "";
  }
  function cards(root) {
    const C = window.SkAgentCards || {};
    root.querySelectorAll("[data-card]").forEach((el) => { const fn = C[el.dataset.card]; if (fn) { try { fn(el); } catch (e) { el.innerHTML = `<div class="s3-empty">${esc(e.message)}</div>`; } } else el.innerHTML = '<div class="s3-empty">Недоступно</div>'; });
  }

  // ---------- екран ----------
  function render(root) {
    const tab = PAGES[ST.s3tab] ? ST.s3tab : "look";
    const title = TABS.find((t) => t[0] === tab)[1];
    root.innerHTML = `<div class="s3-w"><nav class="s3-nav">${TABS.map(([id, n, d]) => `<button data-s3tab="${id}" class="${id === tab ? "on" : ""}">${I(d)}<span>${n}</span></button>`).join("")}</nav>
      <div class="s3-main"><div class="s3-in"><h2>${title}</h2>${PAGES[tab]()}</div></div></div>`;
    provs(root); mem(root); folders(root); sess(root); cards(root);
  }
  const redraw = (root) => { const m = root.querySelector(".s3-main"), y = m ? m.scrollTop : 0; render(root); const m2 = root.querySelector(".s3-main"); if (m2) m2.scrollTop = y; };

  function wire(root) {
    root.addEventListener("click", async (e) => {
      const b = e.target.closest("button"); if (!b || !root.contains(b)) return;
      const ds = b.dataset, d = desk();
      if (ds.s3tab) { ST.s3tab = ds.s3tab; try { save(); } catch (_) {} render(root); return; }
      if (ds.s3th != null) { try { setEvening(ds.s3th === "1"); } catch (_) {} return redraw(root); }
      if (ds.s3bgm) { d.bgm = ds.s3bgm; applyDesk(); return redraw(root); }
      if (ds.s3acc != null) { d.acc = +ds.s3acc < 0 ? null : +ds.s3acc; applyDesk(); return redraw(root); }
      if (ds.s3bg != null) { d.bg = +ds.s3bg < 0 ? null : +ds.s3bg; applyDesk(); return redraw(root); }
      if ("s3isl" in ds) { if (window.SkIslandDesk) window.SkIslandDesk.set(b.getAttribute("aria-pressed") !== "true"); return redraw(root); }
      if ("s3lite" in ds) { if (window.SkPerf) window.SkPerf.lite(!window.SkPerf.lite()); return redraw(root); }
      if ("s3upd" in ds) { const u = window.SkUpdate; if (u) { if (u.state.available) u.install(); else await u.check(true); } return redraw(root); }
      if ("s3pet" in ds) { ST.petEnabled = !ST.petEnabled; try { save(); window.skynetPetUpdate && window.skynetPetUpdate(); } catch (_) {} return redraw(root); }
      if (ds.s3hat) { ST.petHat = ds.s3hat; try { save(); window.skynetPetUpdate && window.skynetPetUpdate(); } catch (_) {} return redraw(root); }
      if ("s3addprov" in ds) { try { openProv(); } catch (_) {} return; }
      if (ds.s3unprov) { b.disabled = true; try { await api("/providers/" + encodeURIComponent(ds.s3unprov), { method: "DELETE" }); await window.SkBackend.syncProvider(); } catch (err) { try { toast(err.message); } catch (_) {} } return provs(root); }
      if (ds.s3forget) { b.disabled = true; try { await api("/agent/memory/" + ds.s3forget, { method: "DELETE" }); } catch (_) {} return mem(root); }
      if (ds.s3foldI != null) {
        const box = root.querySelector("[data-s3fold]"), st = box && box._st; if (!st) return;
        const paths = st.folders.filter((f, i) => (i === +ds.s3foldI ? !f.on : f.on)).map((f) => f.path);
        try { await api("/agent/folders", { method: "PUT", body: JSON.stringify({ paths }) }); folders(root); }
        catch (err) { const m = root.querySelector("[data-s3foldmsg]"); if (m) m.textContent = err.message; }
        return;
      }
      if ("s3unsess" in ds) { b.disabled = true; try { await api("/agent/trusted", { method: "DELETE" }); } catch (_) {} return sess(root); }
      if ("s3badd" in ds) { try { openBindEditor(null); } catch (_) {} return; }
      if (ds.s3bedit) { try { openBindEditor(ds.s3bedit); } catch (_) {} return; }
      if (ds.s3bdel) { try { const bs = bindDefaults(), i = bs.findIndex((x) => x.id === ds.s3bdel); if (i >= 0) bs.splice(i, 1); save(); syncBinds(false); } catch (_) {} return redraw(root); }
    });
    root.addEventListener("change", (e) => {
      if (e.target.matches("[data-s3idle]")) { ST.idleDim = +e.target.value; try { save(); document.querySelectorAll(".win.idle").forEach((w) => w.classList.remove("idle")); } catch (_) {} }
    });
    let pt = 0;
    root.addEventListener("input", (e) => {
      if (!e.target.matches("[data-s3persona]")) return;
      ST.persona = e.target.value; clearTimeout(pt); pt = setTimeout(() => { try { save(); } catch (_) {} }, 300);
    });
  }

  // ---------- підміна старого екрана ----------
  try {
    const oldBody = bodyFor, oldWire = wireBody;
    bodyFor = function (t) { return t && t.app === "set" ? '<div class="s3" data-s3root></div>' : oldBody.apply(this, arguments); };
    wireBody = function (t, body) {
      if (!(t && t.app === "set")) return oldWire.apply(this, arguments);
      try { body.dataset.tid = t.id; } catch (_) {}
      const root = body.querySelector("[data-s3root]"); if (!root) return;
      body.style.overflow = "hidden"; body.style.padding = "0";
      wire(root); render(root);
    };
    window.SkSettings3 = { render };
  } catch (e) { console.warn("settings v3 not installed", e); }
})();
