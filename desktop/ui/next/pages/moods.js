"use strict";
(() => {
  const { $, $$, esc, icon, app, APPS, S, save, go, toast, confirmBox, pages, head } = SK;
  const openTasks = () => S.tasks.filter((t) => !t.done);
  pages.morning = { title: "Брифінг", icon: "morning", mount(el) {
    const h = new Date().getHours(), hi = h < 5 ? "Доброї ночі" : h < 11 ? "Доброго ранку" : h < 18 ? "Добрий день" : "Добрий вечір", t = openTasks();
    el.innerHTML = `<div class="narrow">${head(hi, "Коротко про сьогодні. Погода тут поки приклад.", '<button class="btn p" data-say>Розкажи вголос</button>')}<div class="grid"><article class="card w"><header>${icon("check")}Справи</header>${t.map((x) => `<span>• ${esc(x.t)}</span>`).join("") || '<p class="mut">Нічого не заплановано.</p>'}<button class="btn" data-home style="margin-top:auto">Відкрити справи</button></article><article class="card w"><header>${icon("globe")}За вікном</header><span class="big">8°</span><p class="mut">Увечері можливий дощ.</p></article></div></div>`;
    el.onclick = (e) => {
      if (e.target.closest("[data-home]")) go("home");
      if (e.target.closest("[data-say]") && window.speechSynthesis) { speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(`${hi}. ${t.length ? "На сьогодні: " + t.map((x) => x.t).join(", ") : "На сьогодні нічого не заплановано"}.`); u.lang = "uk-UA"; speechSynthesis.speak(u); toast("Читаю вголос"); }
    };
  } };
  pages.feed = { title: "Стрічка дня", icon: "feed", mount(el) {
    const feed = [["09:12", "Відкрив VS Code і Telegram", "за командою «час працювати»", "#F0B486"], ["12:40", "Записав нотатку в «Ідеї»", "на твоє прохання", "#BBA0DC"], ["18:05", "Притишив звук", "вечірнє правило", "#9CC79A"]];
    el.innerHTML = `<div class="narrow">${head("Стрічка дня", "Усе, що агент зробив сьогодні. Зараз тут приклад.")}<div class="tl">${feed.map(([t, a, b, c], i) => `<article class="card" style="--c:${c};animation:in .3s var(--ease) ${i * 70}ms both"><div class="row"><span class="mut">${t}</span><b class="grow">${a}</b></div><p class="mut sm">${b}</p></article>`).join("")}</div></div>`;
  } };
  pages.evening = { title: "Я вдома", icon: "evening", mount(el) {
    const O = [["Пограти", "Steam і Discord, гучність 70", "game"], ["Подивитись щось", "YouTube і тепліший екран", "play"], ["Ще трохи попрацювати", "VS Code, тихо", "flow"], ["Відпочити", "Музика й приглушений екран", "note"]];
    el.innerHTML = `<div class="narrow">${head("Ти вдома", openTasks().length ? `Лишилось справ: ${openTasks().length}. Що робимо?` : "Справи зроблені. Вечір твій.")}<div class="grid">${O.map(([n, d, i]) => `<button class="card w" style="text-align:left;min-height:130px" data-o="${n}"><header>${icon(i)}${n}</header><p class="mut">${d}</p></button>`).join("")}</div></div>`;
    el.onclick = (e) => { const b = e.target.closest("[data-o]"); if (b) toast(`«${b.dataset.o}»: у програмі тут запуститься набір дій`); };
  } };
  pages.bubbles = { title: "Програми", icon: "apps", mount(el) {
    const use = { chrome: 120, code: 104, cs2: 96, discord: 86, telegram: 80, steam: 76, blender: 72, figma: 68 }, ids = Object.keys(use);
    S.bubbles = S.bubbles || {};
    el.classList.add("full");
    el.innerHTML = head("Програми", "Чим частіше відкриваєш, тим більша кулька. Тягай, куди зручно.", '<button class="btn" data-reset>Розставити заново</button>') + '<div class="bubbles"></div>';
    const box = $(".bubbles", el);
    const at = (id) => { if (S.bubbles[id]) return S.bubbles[id]; const i = ids.indexOf(id); if (!i) return [50, 50]; const a = ((i - 1) / (ids.length - 1)) * Math.PI * 2; return [50 + Math.cos(a) * 30, 50 + Math.sin(a) * 34]; };
    const draw = () => (box.innerHTML = ids.map((id) => `<button data-id="${id}" style="--s:${use[id]}px;--c:${APPS[id][1]};left:${at(id)[0]}%;top:${at(id)[1]}%" title="${APPS[id][0]}"><svg viewBox="0 0 24 24">${APPS[id][2]}</svg>${use[id] > 85 ? `<span>${APPS[id][0].split(" ")[0]}</span>` : ""}</button>`).join(""));
    draw();
    let d = null;
    box.onpointerdown = (e) => { const b = e.target.closest("[data-id]"); if (!b || e.button) return; d = { b, x: e.clientX, y: e.clientY, moved: false }; b.setPointerCapture(e.pointerId); };
    box.onpointermove = (e) => { if (!d) return; if (!d.moved && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 6) return; d.moved = true; const r = box.getBoundingClientRect(), p = [Math.max(6, Math.min(94, ((e.clientX - r.left) / r.width) * 100)), Math.max(10, Math.min(90, ((e.clientY - r.top) / r.height) * 100))]; S.bubbles[d.b.dataset.id] = p; d.b.style.left = p[0] + "%"; d.b.style.top = p[1] + "%"; };
    box.onpointerup = box.onpointercancel = () => { if (!d) return; const { b, moved } = d; d = null; if (moved) save(); else toast(`Відкриваю ${APPS[b.dataset.id][0]} (прототип)`); };
    el.onclick = (e) => { if (e.target.closest("[data-reset]")) { S.bubbles = {}; save(); draw(); } };
  } };
  pages.mode = { title: "Режими", icon: "mode", mount(el) {
    const M = { work: ["Робота", "flow", 25, 0], game: ["Гра", "game", 70, 0], study: ["Навчання", "notes", 15, 20], night: ["Ніч", "evening", 10, 60] };
    el.innerHTML = `<div class="narrow" style="text-align:center">${head("Режими", "Один натиск міняє звук і тепло екрана.")}<div class="dial">${Object.entries(M).map(([k, m]) => `<button class="card" data-m="${k}">${icon(m[1])}<b>${m[0]}</b></button>`).join("")}</div>
      <article class="card" style="margin-top:26px;display:grid;gap:14px;text-align:left"><label class="slider"><span style="width:110px">Гучність</span><input type="range" min="0" max="100" data-k="volume"><b style="width:44px"></b></label><label class="slider"><span style="width:110px">Тепло екрана</span><input type="range" min="0" max="100" data-k="warm"><b style="width:44px"></b></label><p class="mut sm">У прототипі звук і екран комп'ютера не міняються.</p></article></div>`;
    const draw = () => { $$("[data-m]", el).forEach((b) => b.setAttribute("aria-pressed", b.dataset.m === S.mode)); $$("[data-k]", el).forEach((r) => { r.value = S[r.dataset.k]; r.nextElementSibling.textContent = S[r.dataset.k] + "%"; }); };
    el.onclick = (e) => { const b = e.target.closest("[data-m]"); if (b) { S.mode = b.dataset.m; S.volume = M[S.mode][2]; S.warm = M[S.mode][3]; save(); draw(); } };
    el.oninput = (e) => { const k = e.target.dataset.k; if (k) { S[k] = +e.target.value; save(); e.target.nextElementSibling.textContent = S[k] + "%"; } };
    draw();
  } };
  const DESK = [["Документи", ["кошторис.xlsx", "договір.pdf", "нотатки.txt"]], ["Картинки", ["знімок 1.png", "знімок 2.png"]], ["Відео", ["запис.mp4"]]];
  let tidy = false;
  pages.tidy = { title: "Прибрати стіл", icon: "tidy", mount(el) {
    const draw = () => {
      el.innerHTML = `<div class="narrow">${head("Прибрати стіл", tidy ? "Готово. Файли розкладені по теках, нічого не видалено." : "Покажу, що куди перенесу. Нічого не видаляю й не перезаписую.", tidy ? '<button class="btn" data-undo>Повернути як було</button>' : '<button class="btn p" data-go>Прибрати</button>')}<div class="grid">${DESK.map(([n, f]) => `<article class="card w" style="min-height:140px"><header>${icon("tidy")}${n}<span class="mut sm">${f.length}</span></header>${f.map((x) => `<span class="${tidy ? "mut" : ""}">${tidy ? "✓ " : ""}${x}</span>`).join("")}</article>`).join("")}</div><p class="mut sm" style="margin-top:14px">Це приклад: у прототипі твій робочий стіл не чіпається.</p></div>`;
    };
    el.onclick = (e) => { if (e.target.closest("[data-go]")) confirmBox("Прибрати стіл?", "6 файлів переїдуть у 3 теки. Це можна повернути.", "Прибрати", () => { tidy = true; draw(); }); if (e.target.closest("[data-undo]")) { tidy = false; draw(); } };
    draw();
  } };
})();
