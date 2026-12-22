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
  .s3-pill{display:none}.s3-nav button.on{background:color-mix(in srgb,var(--acc) 22%,transparent)!important}
}
.s3-nav{position:relative}.s3-nav button{position:relative;z-index:1;height:40px;flex:none;border-radius:13px;transition:color .25s,transform .3s cubic-bezier(.3,1.6,.5,1)}.s3-nav button:hover{background:none;transform:translateX(3px)}.s3-nav button.on{background:none;color:var(--ink)}.s3-nav button.on svg{stroke:var(--acc)}
.s3-pill{position:absolute;left:10px;right:10px;top:22px;height:40px;border-radius:13px;background:color-mix(in srgb,var(--acc) 20%,transparent);box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--acc) 34%,transparent);transform:translateY(calc(var(--at) * 42px));transition:transform .5s cubic-bezier(.3,1.35,.4,1)}
.s3-in.turn{animation:s3in .42s cubic-bezier(.2,.9,.3,1) both}@keyframes s3in{from{opacity:0;transform:translateY(14px)}}
.s3-in>h2{font-size:28px;font-weight:700;letter-spacing:-.025em}.s3-gt{text-transform:none;letter-spacing:0;font-size:13.5px}.s3-box{border:0;border-radius:20px;background:color-mix(in srgb,var(--ink) 5%,transparent)}.s3-row{min-height:58px;padding:12px 18px;transition:background .2s}.s3-row:hover{background:color-mix(in srgb,var(--ink) 3%,transparent)}
.s3-sw{width:52px;height:30px;border:0;background:color-mix(in srgb,var(--ink) 14%,transparent);transition:background .3s}.s3-sw::after{top:4px;left:4px;width:22px;height:22px;background:#f7eddf;box-shadow:0 3px 8px -2px #0008;transition:left .38s cubic-bezier(.3,1.5,.5,1),width .2s}.s3-sw:active::after{width:28px}.s3-sw[aria-pressed="true"]{background:var(--acc)}.s3-sw[aria-pressed="true"]::after{left:26px;background:#fff}.s3-sw[aria-pressed="true"]:active::after{left:20px}
.s3-seg{border-radius:14px;padding:4px}.s3-seg button{border-radius:11px;transition:background .25s,color .25s,transform .3s cubic-bezier(.3,1.6,.5,1)}.s3-seg button:active{transform:scale(.92)}.s3-seg button.on{background:var(--acc);color:#23160d;font-weight:600}
.s3-btn{border-radius:12px;padding:8px 15px;transition:transform .3s cubic-bezier(.3,1.6,.5,1),border-color .2s}.s3-btn:hover{transform:translateY(-2px)}
.s3 textarea{border-radius:16px;padding:12px 14px}
.s3-prev{position:relative;height:200px;border-radius:24px;overflow:hidden;margin-bottom:16px}.s3-prev>svg{position:absolute;inset:0;width:100%;height:100%}.s3-prev .pv-rail{position:absolute;left:12px;top:50%;translate:0 -50%;display:grid;gap:7px;padding:8px;border-radius:14px;background:#0f0c0acc}.pv-rail i{width:14px;height:14px;border-radius:5px;background:#fff3}.pv-rail i.on{background:var(--a)}.s3-prev>b{position:absolute;left:66px;top:36px;font:700 46px/1 "Bahnschrift","Segoe UI",sans-serif;color:#f7eddf;letter-spacing:-.01em}.pv-in{position:absolute;left:66px;top:102px;width:200px;height:34px;border-radius:11px;background:#0f0c0ab8;display:flex;align-items:center;justify-content:space-between;padding:0 5px 0 12px}.pv-in u{width:70px;height:6px;border-radius:4px;background:#fff3}.pv-in em{width:24px;height:24px;border-radius:8px;background:var(--a);color:#23160d;font-style:normal;display:grid;place-items:center;font-size:13px}.pv-isl{position:absolute;left:50%;top:0;translate:-50% 0;width:90px;height:22px;border-radius:0 0 12px 12px;background:#14100e;display:flex;gap:4px;align-items:center;padding-left:12px}.pv-isl i{width:4px;height:8px;border-radius:3px;background:var(--a)}.pv-card{position:absolute;right:18px;bottom:18px;width:130px;height:96px;border-radius:14px;background:#0f0c0ab8;box-shadow:inset 0 3px 0 var(--a)}
.s3-studio{margin-bottom:24px;display:grid;gap:16px}.s3-wheels{display:flex;gap:14px}.s3-wheel{position:relative;flex:1;height:184px;border-radius:24px;background:color-mix(in srgb,var(--ink) 5%,transparent)}.s3-wheel>i{position:absolute;left:50%;top:50%;width:70px;height:70px;margin:-35px 0 0 -35px;border-radius:50%;background:var(--c);box-shadow:inset 0 6px 14px #fff4,0 12px 26px -12px var(--c)}.s3-wheel>b{position:absolute;left:16px;top:14px;font-size:13px;font-weight:600;color:var(--mut)}.s3-wheel button{position:absolute;left:50%;top:50%;width:24px;height:24px;margin:-12px 0 0 -12px;padding:0;border:0;border-radius:50%;background:var(--c);cursor:pointer;transform:translate(var(--x),var(--y));transition:transform .3s cubic-bezier(.3,1.8,.5,1),box-shadow .2s}.s3-wheel button:hover{transform:translate(var(--x),var(--y)) scale(1.3)}.s3-wheel button.on{box-shadow:0 0 0 2px var(--surf),0 0 0 4px var(--ink);transform:translate(var(--x),var(--y)) scale(1.12)}
.s3-tiles{display:grid;grid-template-columns:repeat(4,1fr);gap:10px}.s3-tile{padding:6px 6px 8px;border:0;border-radius:18px;background:color-mix(in srgb,var(--ink) 5%,transparent);color:var(--mut);font:inherit;font-size:13px;cursor:pointer;transition:transform .3s cubic-bezier(.3,1.6,.5,1),box-shadow .2s}.s3-tile svg{display:block;width:100%;height:58px;border-radius:13px;margin-bottom:7px}.s3-tile:hover{transform:translateY(-4px)}.s3-tile.on{box-shadow:inset 0 0 0 2px var(--acc);color:var(--ink)}
.s3{width:100%;min-width:0;flex:1 1 auto;align-self:stretch}
@container (max-width:680px){.s3-wheels{flex-direction:column}.s3-wheels .s3-wheel{flex:none}.s3-tiles{grid-template-columns:repeat(2,1fr)}.s3-pill{display:none}}
.s3-hero{display:flex;align-items:center;gap:22px;padding:18px 24px;margin-bottom:22px;border-radius:24px;background:radial-gradient(120% 140% at 0% 100%,color-mix(in srgb,var(--acc) 26%,transparent),color-mix(in srgb,var(--ink) 5%,transparent) 62%)}.s3-hero b{font-size:22px}.s3-hero p{margin:4px 0 12px;color:var(--mut);line-height:1.45}.s3-mascot{border:0;background:none;padding:0;cursor:pointer;flex:none}
.s3-go{border:0;border-radius:14px;padding:11px 20px;background:var(--acc);color:#23160d;font:600 14px inherit;font-family:inherit;cursor:pointer;transition:transform .3s cubic-bezier(.3,1.7,.5,1)}.s3-go:hover{transform:translateY(-2px)}.s3-go:active{transform:scale(.95)}.s3-go.back{background:color-mix(in srgb,var(--ink) 12%,transparent);color:var(--ink)}
.s3-chips{display:flex;flex-wrap:wrap;gap:8px;margin-bottom:10px}.s3-chips:last-child{margin:0}.s3-chips button{border:0;border-radius:16px;padding:8px;background:color-mix(in srgb,var(--ink) 5%,transparent);color:var(--mut);font:inherit;cursor:pointer;display:grid;justify-items:center;gap:3px;transition:transform .3s cubic-bezier(.3,1.7,.5,1),box-shadow .2s}.s3-chips button:hover{transform:translateY(-3px)}.s3-chips button.on{box-shadow:inset 0 0 0 2px var(--acc);color:var(--ink)}.s3-chips i{width:30px;height:30px;border-radius:50%;background:var(--c)}.s3-chips small{font-size:12px}.s3-chips svg{display:block}.s3-chips button>svg:not(.msc){width:120px;height:34px}
.s3-buy{display:flex;align-items:center;justify-content:space-between;gap:16px;flex-wrap:wrap}.s3-buy svg{width:240px;height:68px}.s3-note{margin-bottom:14px;padding:10px 14px;border-radius:14px;background:color-mix(in srgb,#e8b86f 16%,transparent);font-size:13px}
@media(prefers-reduced-motion:reduce){.s3-in.turn{animation:none}.s3-pill,.s3-sw::after{transition:none}}`;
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
    ["pet", "Маскот і прикраси", "M12 21c-4 0-7-2.5-7-6 0-3 2-5 4-7 1 2 2 3 3 3s2-1 3-3c2 2 4 4 4 7 0 3.5-3 6-7 6z"],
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
  const accCol = (h) => (h == null ? "hsl(26 77% 73%)" : `hsl(${h} 60% 68%)`), bgCol = (h) => (h == null ? "hsl(25 16% 20%)" : `hsl(${h} 30% 34%)`);
  const LAND = { mount: '<path d="M0 62l34-30 22 18 34-40 36 44 26-22 40 30 28-18 30 20v26H0z"/><path opacity=".55" d="M0 78q50-26 100-8t150-4v24H0z"/>', waves: '<path d="M0 56q32-18 64 0t64 0 64 0 58 0v34H0z"/><path opacity=".55" d="M0 72q32-16 64 0t64 0 64 0 58 0v18H0z"/>' };
  const scene = (hue, kind, eve) => { const h = hue == null ? 25 : hue, s = hue == null ? 16 : 28; return `<svg viewBox="0 0 250 90" preserveAspectRatio="xMidYMax slice" style="background:linear-gradient(hsl(${h} ${s}% ${eve ? 7 : 17}%),hsl(${h} ${s}% ${eve ? 13 : 28}%))" fill="hsl(${h} ${s}% ${eve ? 5 : 11}%)"><circle cx="196" cy="24" r="10" fill="${eve ? "#eef2ff" : "#ffe7ae"}"/>${LAND[kind]}</svg>`; };
  const wheel = (key, list, cur, col, title) => { // кольорові краплі по колу, посередині обраний
    const all = [null, ...list], n = all.length;
    return `<div class="s3-wheel" role="radiogroup" aria-label="${title}"><i style="--c:${col(cur)}"></i>${all.map((h, i) => { const a = (i / n) * Math.PI * 2 - Math.PI / 2, on = cur == null ? h == null : +cur === h; return `<button role="radio" aria-checked="${on}" class="${on ? "on" : ""}" data-${key}="${h == null ? -1 : h}" title="${h == null ? "Типовий" : title + " " + i}" style="--c:${col(h)};--x:${(Math.cos(a) * 66).toFixed(1)}px;--y:${(Math.sin(a) * 66).toFixed(1)}px"></button>`; }).join("")}<b>${title}</b></div>`;
  };
  function look() {
    const d = desk(), bgm = d.bgm || ST.bgMode || "mount", lite = window.SkPerf ? window.SkPerf.lite() : false, eve = evening() ? 1 : 0;
    const U = (window.SkUpdate && window.SkUpdate.state) || {};
    const upd = U.busy ? "Перевіряю…" : U.available ? "Є оновлення" : U.msg || "Остання версія";
    const time = new Date().toLocaleTimeString("uk", { hour: "2-digit", minute: "2-digit" });
    const tile = (attr, val, on, pic, name) => `<button class="s3-tile${on ? " on" : ""}" data-${attr}="${val}" aria-pressed="${on}">${pic}<span>${name}</span></button>`;
    return `<div class="s3-prev" style="--a:${accCol(d.acc)}">${scene(d.bg, bgm, eve)}<div class="pv-rail"><i class="on"></i><i></i><i></i><i></i></div><b>${time}</b><div class="pv-in"><u></u><em>↑</em></div><div class="pv-isl"><i></i><i></i></div><div class="pv-card"></div></div>`
      + `<div class="s3-studio"><div class="s3-wheels">${wheel("s3acc", ACC, d.acc, accCol, "Колір")}${wheel("s3bg", BG, d.bg, bgCol, "Фон")}</div>
        <div class="s3-tiles">${tile("s3th", 0, !eve, scene(d.bg, bgm, 0), "Звичайна")}${tile("s3th", 1, !!eve, scene(d.bg, bgm, 1), "Вечірня")}${tile("s3bgm", "mount", bgm === "mount", scene(d.bg, "mount", eve), "Гори")}${tile("s3bgm", "waves", bgm === "waves", scene(d.bg, "waves", eve), "Хвилі")}</div></div>`
      + group("Екран", row("Відкривати розділи", seg("s3nav", [["full", "На весь екран"], ["win", "Вікнами"]], ST.navMode || "full"), "Вікна можна тягати, змінювати розмір і виносити на робочий стіл") + row("Тьмяніти без дії", seg("s3dim", [[0, "Ніколи"], [10000, "10 с"], [20000, "20 с"], [60000, "1 хв"], [300000, "5 хв"]], ST.idleDim == null ? 20000 : ST.idleDim))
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
    const D = window.NvDecor, M = window.NvMascot, S = window.NvStore; if (!D || !M) return '<div class="s3-empty">Недоступно</div>';
    const { pet: p, garland: g, autostart } = D.get(), owned = S.wallet().owned.includes("sc-garland");
    const chips = (key, list, cur, inner) => `<div class="s3-chips">${list.map(([v, l]) => `<button data-${key}="${v}" class="${v === cur ? "on" : ""}" aria-pressed="${v === cur}" title="${l}">${inner(v, l)}</button>`).join("")}</div>`;
    const pal = { warm: ["Тепла", "#ffd27a,#ffc163,#ffe1a1"], party: ["Свято", "#ff6b6b,#ffd166,#7bdcb5,#6fb6ff,#c99bff"], ice: ["Крига", "#bfe3ff,#e9f6ff,#8fc4ff"], sakura: ["Сакура", "#ffb3c7,#ffe0ea,#ff8fab"], forest: ["Ліс", "#7bdc8a,#d7f27a,#3fbf9b"] };
    const coats = { peach: "Персик", mint: "М'ята", sky: "Небо", plum: "Слива", berry: "Ягода", coal: "Вуглик" }, hats = { none: "Нічого", cap: "Кепка", wizard: "Чарівна", flower: "Квітка", phones: "Навушники", scarf: "Шарф" };
    const bulbs = (c) => { const cs = c.split(","); return `<svg viewBox="0 0 120 34"><path d="M2 5q29 22 58 2q29 22 58-2" fill="none" stroke="#7a736b" stroke-width="1.6"/>${[14, 30, 46, 74, 90, 106].map((x, i) => `<circle cx="${x}" cy="${i % 3 === 1 ? 23 : 19}" r="9" fill="${cs[i % cs.length]}" opacity=".22"/><ellipse cx="${x}" cy="${i % 3 === 1 ? 23 : 19}" rx="3.6" ry="5.4" fill="${cs[i % cs.length]}"/>`).join("")}</svg>`; };
    return `${D.available ? "" : '<div class="s3-note">Це перегляд у браузері: на екран маскот і гірлянда виходять лише в програмі SkyNet.</div>'}
      <div class="s3-hero"><button class="s3-mascot" data-s3poke title="Погладь Іскрика">${M.svg({ coat: p.coat, hat: p.hat, size: 150 })}</button><div><b>Іскрик</b><p>${p.on ? "Зараз гуляє по екрану. Його можна схопити, кинути чи погладити." : "Зараз удома. Випусти, і він ходитиме по панелі завдань та лазитиме по краях екрана."}</p><button class="s3-go${p.on ? " back" : ""}" data-s3out>${p.on ? "Покликати додому" : "Випустити на екран"}</button></div></div>`
      + group("Вигляд Іскрика", `<div class="s3-pad">${chips("s3coat", Object.entries(coats), p.coat, (v) => `<i style="--c:linear-gradient(140deg,${M.COATS[v].join(",")})"></i>`)}${chips("s3hat", Object.entries(hats), p.hat, (v, l) => `${M.svg({ coat: p.coat, hat: v, size: 54 })}<small>${l}</small>`)}</div>` + row("Спокійний: менше ходить", sw("s3calm", p.calm)))
      + group("Гірлянда на екрані", owned
        ? row("Повісити", sw("s3gar", g.on), "Пульт висить на самій гірлянді. Правий клік по лампочці теж відкриває його") + row("Пульт і розвішування", `<button class="s3-btn pri" data-s3rc>Дістати пульт</button>`, "Колір, режим, яскравість, темп і гачки де завгодно") + `<div class="s3-pad">${chips("s3pal", Object.entries(pal).map(([v, [l]]) => [v, l]), g.palette, (v, l) => `${bulbs(pal[v][1])}<small>${l}</small>`)}</div>`
          + row("Провисання", seg("s3sag", [["flat", "Рівна"], ["mid", "Хвиля"], ["deep", "Глибока"]], g.sag)) + row("Світить", seg("s3gm", [["twinkle", "Мерехтить"], ["wave", "Хвиля"], ["chase", "Біг"], ["rainbow", "Веселка"], ["steady", "Рівно"], ["off", "Темна"]], g.mode)) + row("Вітерець", sw("s3wind", g.wind))
        : `<div class="s3-pad"><div class="s3-buy">${bulbs(pal.party[1])}<button class="s3-go" data-s3buy>Купити за ${S.byId("sc-garland").price} токенів</button></div></div>`)
      + group("Без SkyNet", row("Запускати разом із Windows", sw("s3auto", autostart), "Маскот і гірлянда з'являтимуться самі після ввімкнення комп'ютера"));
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
    const at = TABS.findIndex((t) => t[0] === tab), from = root._at == null ? at : root._at, turn = root._at !== at; root._at = at;
    root.innerHTML = `<div class="s3-w"><nav class="s3-nav" style="--at:${from}"><i class="s3-pill"></i>${TABS.map(([id, n, d]) => `<button data-s3tab="${id}" class="${id === tab ? "on" : ""}">${I(d)}<span>${n}</span></button>`).join("")}</nav>
      <div class="s3-main"><div class="s3-in${turn ? " turn" : ""}"><h2>${title}</h2>${PAGES[tab]()}</div></div></div>`;
    requestAnimationFrame(() => requestAnimationFrame(() => { const n = root.querySelector(".s3-nav"); if (n) n.style.setProperty("--at", at); }));
    provs(root); mem(root); folders(root); sess(root); cards(root);
  }
  const redraw = (root) => { const m = root.querySelector(".s3-main"), y = m ? m.scrollTop : 0; render(root); const m2 = root.querySelector(".s3-main"); if (m2) m2.scrollTop = y; };

  function wire(root) {
    root.addEventListener("click", async (e) => {
      const b = e.target.closest("button"); if (!b || !root.contains(b)) return;
      const ds = b.dataset, d = desk();
      if (ds.s3tab) { ST.s3tab = ds.s3tab; try { save(); } catch (_) {} render(root); return; }
      if (ds.s3th != null) { try { setEvening(ds.s3th === "1"); } catch (_) {} return redraw(root); }
      if (ds.s3nav) { ST.navMode = ds.s3nav; try { save(); } catch (_) {} return redraw(root); }
      if (ds.s3dim != null) { ST.idleDim = +ds.s3dim; try { save(); document.querySelectorAll(".win.idle").forEach((w) => w.classList.remove("idle")); } catch (_) {} return redraw(root); }
      if (ds.s3bgm) { d.bgm = ds.s3bgm; applyDesk(); return redraw(root); }
      if (ds.s3acc != null) { d.acc = +ds.s3acc < 0 ? null : +ds.s3acc; applyDesk(); return redraw(root); }
      if (ds.s3bg != null) { d.bg = +ds.s3bg < 0 ? null : +ds.s3bg; applyDesk(); return redraw(root); }
      if ("s3isl" in ds) { if (window.SkIslandDesk) window.SkIslandDesk.set(b.getAttribute("aria-pressed") !== "true"); return redraw(root); }
      if ("s3lite" in ds) { if (window.SkPerf) window.SkPerf.lite(!window.SkPerf.lite()); return redraw(root); }
      if ("s3upd" in ds) { const u = window.SkUpdate; if (u) { if (u.state.available) u.install(); else await u.check(true); } return redraw(root); }
      const D = window.NvDecor;
      if (D && ("s3out" in ds || ds.s3coat || ds.s3hat || "s3calm" in ds || "s3gar" in ds || ds.s3pal || ds.s3sag || ds.s3gm || "s3wind" in ds || "s3auto" in ds)) {
        const { pet: p, garland: g, autostart } = D.get();
        if ("s3out" in ds) D.set("pet", { on: !p.on }); else if (ds.s3coat) D.set("pet", { coat: ds.s3coat }); else if (ds.s3hat) D.set("pet", { hat: ds.s3hat }); else if ("s3calm" in ds) D.set("pet", { calm: !p.calm });
        else if ("s3gar" in ds) D.set("garland", { on: !g.on }); else if (ds.s3pal) D.set("garland", { palette: ds.s3pal }); else if (ds.s3sag) D.set("garland", { sag: ds.s3sag }); else if (ds.s3gm) D.set("garland", { mode: ds.s3gm }); else if ("s3wind" in ds) D.set("garland", { wind: !g.wind }); else D.set("autostart", !autostart);
        return redraw(root);
      }
      if ("s3rc" in ds) { if (D) D.set("garland", { on: true, remote: Date.now() }); return redraw(root); }
      if ("s3poke" in ds) { const m = b.querySelector(".msc"); window.NvMascot.set(m, "happy"); setTimeout(() => window.NvMascot.set(m, "idle"), 1600); return; }
      if ("s3buy" in ds) { const r = window.NvStore.buy("sc-garland"); if (!r.ok) { try { toast(r.why); } catch (_) {} } else if (D) D.set("garland", { on: true }); return redraw(root); }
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
