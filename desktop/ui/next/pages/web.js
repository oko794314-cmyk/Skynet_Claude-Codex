"use strict";
/* Плагіни павутинкою: Skynet у центрі, під'єднані ближче й зі світлими нитками, решта на зовнішньому колі. */
(() => {
  const { $, $$, esc, icon, app, APPS, S, save, toast, pages } = SK;
  const INFO = {
    chrome: ["Шукає й відкриває сторінки", "Бачить відкриті вкладки"], figma: ["Читає макети й експортує", "Доступ до твоїх файлів Figma"],
    discord: ["Пише й читає повідомлення", "Надсилає лише з твого дозволу"], telegram: ["Повідомлення й нотатки собі", "Надсилає лише з твого дозволу"],
    cs2: ["Запуск і статистика гри", "Читає файли гри"], steam: ["Бібліотека й ігровий час", "Читає список ігор"], blender: ["Сцени й рендер", "Виконує скрипти з дозволу"],
    code: ["Код і проєкти", "Відкриті теки проєктів"], excel: ["Таблиці й формули", "Файли, які ти відкрив"], git: ["Історія й коміти", "Локальні репозиторії"],
  };
  let sel = null;
  pages.web = { title: "Плагіни", icon: "web", mount(el) {
    S.plugins = S.plugins || { chrome: true, discord: true, cs2: true }; S.pos = S.pos || {};
    el.classList.add("full");
    el.innerHTML = SK.head("Плагіни", "Натисни на плагін, щоб під'єднати. Під'єднані тягнуться до Skynet. Вузли можна пересувати.", '<button class="btn" data-reset>Розставити заново</button>') + `<div class="web"><div class="net"><svg class="wires"></svg></div><aside class="card info"></aside></div>`;
    const net = $(".net", el), svg = $(".wires", el), info = $(".info", el), ids = Object.keys(INFO);
    ids.forEach((id) => net.insertAdjacentHTML("beforeend", `<button class="node" data-id="${id}" style="--c:${APPS[id][1]}">${app(id)}<span>${APPS[id][0]}</span></button>`));
    net.insertAdjacentHTML("beforeend", `<div class="node core" style="left:50%;top:50%"><span class="app-ic">SN</span><b>Skynet</b></div>`);
    const at = (id) => { if (S.pos[id]) return S.pos[id]; const i = ids.indexOf(id), a = (i / ids.length) * Math.PI * 2 - Math.PI / 2, r = S.plugins[id] ? 0.27 : 0.41; return [50 + Math.cos(a) * r * 100, 50 + Math.sin(a) * r * 100]; };
    const wires = () => {
      const on = ids.filter((id) => S.plugins[id]);
      const ln = (a, b, c) => `<line x1="${a[0]}%" y1="${a[1]}%" x2="${b[0]}%" y2="${b[1]}%" class="${c}"/>`;
      svg.innerHTML = ids.map((id, i) => ln(at(id), at(ids[(i + 1) % ids.length]), "")).join("") + ids.map((id) => ln([50, 50], at(id), S.plugins[id] ? "on" : "")).join("") + (on.length > 2 ? on.map((id, i) => ln(at(id), at(on[(i + 1) % on.length]), "ring2")).join("") : "");
    };
    const place = () => { $$(".node[data-id]", net).forEach((n) => { const [x, y] = at(n.dataset.id); n.style.left = x + "%"; n.style.top = y + "%"; n.classList.toggle("off", !S.plugins[n.dataset.id]); n.classList.toggle("sel", sel === n.dataset.id); }); wires(); };
    const panel = () => {
      const n = ids.filter((id) => S.plugins[id]).length;
      info.innerHTML = sel ? `<div class="row">${app(sel)}<div><b>${APPS[sel][0]}</b><div class="mut sm">${S.plugins[sel] ? "під'єднано" : "не під'єднано"}</div></div></div><p>${INFO[sel][0]}.</p><p class="mut sm">${INFO[sel][1]}.</p><button class="btn ${S.plugins[sel] ? "bad" : "p"}" data-toggle>${S.plugins[sel] ? "Від'єднати" : "Під'єднати"}</button>`
        : `<b>Під'єднано ${n} з ${ids.length}</b><p class="mut">Вибери вузол на павутинці, щоб побачити, що він уміє і до чого має доступ.</p>${ids.filter((id) => S.plugins[id]).map((id) => `<button class="row" data-see="${id}">${app(id, "s")}<span>${APPS[id][0]}</span></button>`).join("")}`;
    };
    place(); panel();
    let drag = null;
    net.onpointerdown = (e) => { const n = e.target.closest(".node[data-id]"); if (!n || e.button) return; drag = { n, x: e.clientX, y: e.clientY, moved: false }; n.setPointerCapture(e.pointerId); };
    net.onpointermove = (e) => {
      if (!drag) return;
      if (!drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 6) return;
      drag.moved = true; const r = net.getBoundingClientRect(), id = drag.n.dataset.id;
      S.pos[id] = [Math.max(7, Math.min(93, ((e.clientX - r.left) / r.width) * 100)), Math.max(9, Math.min(91, ((e.clientY - r.top) / r.height) * 100))]; place();
    };
    net.onpointerup = net.onpointercancel = () => { if (!drag) return; const { n, moved } = drag; drag = null; if (moved) return save(); sel = n.dataset.id; place(); panel(); };
    net.onkeydown = (e) => { const n = e.target.closest(".node[data-id]"); if (n && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); sel = n.dataset.id; place(); panel(); } };
    el.onclick = (e) => {
      if (e.target.closest("[data-reset]")) { S.pos = {}; save(); return place(); }
      const see = e.target.closest("[data-see]"); if (see) { sel = see.dataset.see; place(); return panel(); }
      if (e.target.closest("[data-toggle]") && sel) { S.plugins[sel] = !S.plugins[sel]; delete S.pos[sel]; save(); place(); panel(); toast(`${APPS[sel][0]}: ${S.plugins[sel] ? "під'єднано" : "від'єднано"}`); }
      else if (e.target === net || e.target === svg) { sel = null; place(); panel(); }
    };
  } };
})();
