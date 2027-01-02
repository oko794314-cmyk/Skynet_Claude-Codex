"use strict";
(() => {
  const { $, $$, esc, uid, icon, app, APPS, S, save, go, toast, modal, pages } = SK;
  const GAMES = [["cs2", "Counter-Strike 2", [1.5, 0, 2.2, 1, 3.1, 4, 2.4]], ["steam", "Інші ігри в Steam", [0, 1, 0, .5, 0, 2, 1]]];
  const focus = { left: 25 * 60, on: false }, music = { on: false, i: 0 };
  const SONGS = [["Нічне місто", "приклад"], ["Тепле світло", "приклад"], ["Перший сніг", "приклад"]];
  const W = {
    games: ["Ігровий час", "game", "Скільки й у що ти грав. Агент радить з цього.", () => {
      const week = GAMES[0][2].map((v, i) => v + GAMES[1][2][i]), max = Math.max(...week), total = (g) => g[2].reduce((a, b) => a + b, 0);
      return `<div class="row"><span class="big">${week.reduce((a, b) => a + b, 0).toFixed(1)}</span><span class="mut">год за тиждень, приклад</span></div>
        <div class="bars">${week.map((v, i) => `<i class="${v === max ? "on" : ""}" style="--h:${(v / max) * 100}%;animation-delay:${i * 30}ms" title="${v.toFixed(1)} год"></i>`).join("")}</div>
        ${GAMES.map((g) => `<div class="row">${app(g[0], "s")}<span class="grow ell">${g[1]}</span><span class="mut">${total(g).toFixed(1)} год</span></div>`).join("")}`;
    }],
    tasks: ["Справи на сьогодні", "check", "Додав, відмітив, готово.", () => {
      const done = S.tasks.filter((t) => t.done).length;
      return `<div class="bar"><i style="width:${S.tasks.length ? (done / S.tasks.length) * 100 : 0}%"></i></div>
        <div>${S.tasks.map((t) => `<label class="task ${t.done ? "done" : ""}"><input type="checkbox" data-task="${t.id}" ${t.done ? "checked" : ""}><span class="grow ell">${esc(t.t)}</span><button class="ib" data-del="${t.id}" aria-label="Видалити справу">${icon("x")}</button></label>`).join("") || '<p class="mut">Порожньо. Напиши нижче, що треба зробити.</p>'}</div>
        <input data-new placeholder="Нова справа і Enter" style="margin-top:auto" maxlength="120">`;
    }],
    focus: ["Фокус", "clock", "25 хвилин без відволікань.", () => `<span class="big" data-time>${fmt(focus.left)}</span><div class="bar"><i data-fbar style="width:${(1 - focus.left / 1500) * 100}%"></i></div><div class="row" style="margin-top:auto"><button class="btn p" data-focus>${focus.on ? "Пауза" : "Почати"}</button><button class="btn" data-freset>Спочатку</button></div>`],
    pc: ["Стан комп'ютера", "cpu", "Чи не час щось закрити.", () => `<div class="row" style="justify-content:space-around;margin:auto 0">${[["Процесор", 23, "var(--acc)"], ["Пам'ять", 61, "var(--lil)"], ["Заряд", 84, "var(--ok)"]].map(([n, v, c]) => `<div style="display:grid;justify-items:center;gap:8px"><span class="ring" style="--v:${v};--c:${c}" data-t="${v}%"></span><span class="mut sm">${n}</span></div>`).join("")}</div>`],
    music: ["Зараз грає", "note", "Керуй піснею, не відкриваючи плеєр.", () => `<div class="row"><span class="app-ic" style="--c:var(--lil);width:64px;height:64px">${icon("note")}</span><div class="grow"><b>${SONGS[music.i][0]}</b><div class="mut">${SONGS[music.i][1]}</div></div></div><div class="row" style="margin-top:auto;justify-content:center"><button class="btn" data-song="-1" aria-label="Попередня">‹</button><button class="btn p" data-play aria-label="Грати або пауза">${icon(music.on ? "pause" : "play")}</button><button class="btn" data-song="1" aria-label="Наступна">›</button></div>`],
  };
  const fmt = (s) => String(Math.floor(s / 60)).padStart(2, "0") + ":" + String(s % 60).padStart(2, "0");
  const card = (id, fresh) => `<article class="card w ${fresh ? "new" : ""}" data-w="${id}" draggable="true"><header>${icon(W[id][1])}<span>${W[id][0]}</span><button class="ib" data-rm="${id}" title="Прибрати віджет" aria-label="Прибрати віджет">${icon("x")}</button></header>${W[id][3]()}</article>`;

  pages.home = { title: "Головна", icon: "home", mount(el, ctx) {
    el.innerHTML = `<div class="hero"><div class="clock"></div><p class="mut" data-date></p>
      <form class="ask"><input placeholder="Напиши, що зробити…" aria-label="Запит до агента" maxlength="2000"><button class="btn p" aria-label="Надіслати">${icon("send")}</button></form>
      <div class="apps">${["chrome", "code", "blender", "cs2", "discord", "telegram"].map((a) => `<button data-app="${a}" style="--c:${APPS[a][1]}">${app(a)}<span class="ell" style="max-width:76px">${APPS[a][0]}</span></button>`).join("")}</div></div>
      <div class="row" style="max-width:1240px;margin:0 auto 12px"><b class="grow">Віджети</b><button class="btn" data-add>${icon("plus")}Додати віджет</button></div><div class="grid"></div>`;
    const grid = $(".grid", el);
    const draw = (fresh) => { S.widgets = S.widgets.filter((w) => W[w]); grid.innerHTML = S.widgets.map((w) => card(w, w === fresh)).join("") || '<p class="mut">Віджетів нема. Натисни «Додати віджет».</p>'; };
    const redraw = (id) => { const c = $(`[data-w="${id}"]`, grid); if (!c) return; const had = document.activeElement && c.contains(document.activeElement) && document.activeElement.matches("[data-new]"); c.innerHTML = $(".w", Object.assign(document.createElement("div"), { innerHTML: card(id) })).innerHTML; c.querySelectorAll(".bars i").forEach((i) => (i.style.animation = "none")); if (had) $("[data-new]", c).focus(); };
    const tick = () => { const d = new Date(); $(".clock", el).innerHTML = `${String(d.getHours()).padStart(2, "0")}<i>:${String(d.getMinutes()).padStart(2, "0")}</i>`; $("[data-date]", el).textContent = d.toLocaleDateString("uk-UA", { weekday: "long", day: "numeric", month: "long" }); };
    tick(); ctx.every(1000, () => { tick(); const t = $("[data-time]", el); if (t) { t.textContent = fmt(focus.left); $("[data-fbar]", el).style.width = (1 - focus.left / 1500) * 100 + "%"; $("[data-focus]", el).textContent = focus.on ? "Пауза" : "Почати"; } });
    draw();
    $(".ask", el).onsubmit = (e) => { e.preventDefault(); const v = e.target[0].value.trim(); if (v) go("chat", v); };
    el.onclick = (e) => {
      const b = e.target.closest("button"); if (!b) return;
      const d = b.dataset;
      if (d.app) toast(`Відкриваю ${APPS[d.app][0]} (у прототипі нічого не запускається)`);
      else if ("add" in d) gallery();
      else if (d.rm) { const at = S.widgets.indexOf(d.rm), c = b.closest(".w"); c.classList.add("gone"); ctx.later(240, () => { S.widgets = S.widgets.filter((w) => w !== d.rm); save(); draw(); toast("Віджет прибрано", "Повернути", () => { if (!S.widgets.includes(d.rm)) S.widgets.splice(at, 0, d.rm); save(); if (ctx.alive()) draw(d.rm); }); }); }
      else if (d.del) { e.preventDefault(); S.tasks = S.tasks.filter((t) => t.id !== d.del); save(); redraw("tasks"); }
      else if ("focus" in d) { focus.on = !focus.on; redraw("focus"); }
      else if ("freset" in d) { focus.on = false; focus.left = 1500; redraw("focus"); }
      else if ("play" in d) { music.on = !music.on; redraw("music"); }
      else if (d.song) { music.i = (music.i + +d.song + SONGS.length) % SONGS.length; redraw("music"); }
    };
    el.onchange = (e) => { const t = S.tasks.find((t) => t.id === e.target.dataset.task); if (t) { t.done = e.target.checked; save(); redraw("tasks"); } };
    el.onkeydown = (e) => { if (e.key === "Enter" && e.target.matches("[data-new]") && e.target.value.trim()) { S.tasks.push({ id: uid(), t: e.target.value.trim(), done: false }); save(); redraw("tasks"); $("[data-new]", el).focus(); } };
    function gallery() {
      const free = Object.keys(W).filter((w) => !S.widgets.includes(w));
      const m = modal(`<div class="row"><h3 class="grow">Додати віджет</h3><button class="ib" data-close aria-label="Закрити">${icon("x")}</button></div><div style="display:grid;gap:10px;margin-top:10px">${free.map((w) => `<button class="card" style="text-align:left" data-pick="${w}"><div class="row">${icon(W[w][1])}<b>${W[w][0]}</b></div><p class="mut sm">${W[w][2]}</p></button>`).join("") || '<p class="mut">Усі віджети вже на Головній.</p>'}</div>`, "drawer");
      m.onclick = (e) => { if (e.target.closest("[data-close]")) return SK.closeLayer(); const p = e.target.closest("[data-pick]"); if (!p) return; S.widgets.push(p.dataset.pick); save(); SK.closeLayer(); draw(p.dataset.pick); $(`[data-w="${p.dataset.pick}"]`, grid).scrollIntoView({ behavior: "smooth", block: "nearest" }); };
    }
    let from = null;
    grid.ondragstart = (e) => { const c = e.target.closest && e.target.closest(".w"); if (!c) return; from = c.dataset.w; e.dataTransfer.setData("text/sk", from); c.classList.add("drag"); };
    grid.ondragover = (e) => { const c = e.target.closest(".w"); if (!from || !c) return; e.preventDefault(); $$(".w", grid).forEach((x) => x.classList.toggle("over", x === c && c.dataset.w !== from)); };
    grid.ondrop = (e) => { const c = e.target.closest(".w"); if (!from || !c) return; e.preventDefault(); e.stopPropagation(); const a = S.widgets.indexOf(from), b = S.widgets.indexOf(c.dataset.w); S.widgets.splice(b, 0, ...S.widgets.splice(a, 1)); save(); from = null; draw(); };
    grid.ondragend = () => { from = null; $$(".w", grid).forEach((x) => x.classList.remove("drag", "over")); };
  } };
  setInterval(() => { if (focus.on && --focus.left <= 0) { focus.on = false; focus.left = 1500; toast("Фокус завершено. Відпочинь 5 хвилин."); } }, 1000);
})();
