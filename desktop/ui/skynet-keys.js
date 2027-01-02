/* Клавіатура, яка показує, що вміють клавіші: тримаєш Ctrl (на своїй клавіатурі або на екранній) — вони підсвічуються.
   Свої комбінації можна записати для будь-якої програми; вони лежать у ST.mykeys поруч з іншими налаштуваннями. */
(() => {
  "use strict";
  const MODS = ["Ctrl", "Win", "Alt", "Shift"];
  const ROWS = [
    ["1", "2", "3", "4", "5", "6", "7", "8", "9", "0", "-", "=", ["Back", 1.7]],
    [["Tab", 1.4], "Q", "W", "E", "R", "T", "Y", "U", "I", "O", "P", "[", "]"],
    [["Caps", 1.7], "A", "S", "D", "F", "G", "H", "J", "K", "L", ";", ["Enter", 1.8]],
    [["Shift", 2.3], "Z", "X", "C", "V", "B", "N", "M", ",", ".", "/", ["Shift", 2.3]],
    [["Ctrl", 1.5], ["Win", 1.2], ["Alt", 1.2], ["Space", 6], ["Alt", 1.2], ["Ctrl", 1.5]],
  ];
  // програма: { "модифікатори": { клавіша: що робить } }
  const APPS = {
    "Windows": {
      "Win": { E: "Провідник", D: "Стіл", L: "Замкнути", V: "Буфер", R: "Виконати", I: "Параметри", S: "Пошук", Tab: "Вікна", A: "Швидкі кнопки", N: "Сповіщення", ".": "Емодзі", H: "Диктувати", P: "Екрани", X: "Меню" },
      "Win+Shift": { S: "Знімок" }, "Alt": { Tab: "Перемкнути" }, "Ctrl": { C: "Копіювати", V: "Вставити", X: "Вирізати", Z: "Скасувати", A: "Все", S: "Зберегти" },
    },
    "Chrome": {
      "Ctrl": { 1: "Перша вкладка", 9: "Остання вкладка", W: "Закрити вкладку", R: "Оновити", T: "Нова вкладка", P: "Друк", D: "У закладки", F: "Знайти", H: "Історія", J: "Заванта­ження", L: "Адреса", N: "Нове вікно", 0: "Масштаб 100%" },
      "Ctrl+Shift": { T: "Повернути вкладку", N: "Анонімне вікно", B: "Панель закладок" },
    },
    "CS2": {
      "": { W: "Вперед", A: "Вліво", S: "Назад", D: "Вправо", Space: "Стрибок", R: "Перезаряд", E: "Дія", G: "Викинути", B: "Закупка", F: "Оглянути", Q: "Минула зброя", 1: "Основна", 2: "Пістолет", 3: "Ніж", 4: "Гранати", 5: "Бомба", Tab: "Рахунок", Y: "Чат", U: "Чат команди", M: "Команда", Shift: "Крок", Ctrl: "Присісти" },
    },
    "Blender": {
      "": { G: "Рухати", R: "Крутити", S: "Масштаб", E: "Витиснути", I: "Вставка", X: "Видалити", A: "Все", B: "Рамка", F: "Заповнити", K: "Ніж", Z: "Затінення", Tab: "Редагування" },
      "Shift": { A: "Додати", D: "Дублювати" },
      "Ctrl": { R: "Розріз", B: "Фаска", Z: "Скасувати", J: "Злити", A: "Застосувати" },
    },
    "Figma": {
      "": { V: "Курсор", F: "Фрейм", R: "Прямокут­ник", O: "Коло", T: "Текст", P: "Перо", H: "Рука", C: "Комент" },
      "Shift": { A: "Авто­розкладка", 1: "Усе на екран", 2: "До виділеного" },
      "Ctrl": { G: "Згрупувати", D: "Дублювати", "/": "Пошук дій" },
      "Ctrl+Alt": { K: "Компонент" },
    },
  };
  const esc = (v) => String(v).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const mine = () => ST.mykeys || (ST.mykeys = {});
  const names = () => [...new Set([...Object.keys(APPS), ...Object.keys(mine())])];
  let app = "Chrome", sticky = new Set(), held = new Set(), edit = null, adding = false;
  const combo = () => MODS.filter((m) => sticky.has(m) || held.has(m)).join("+");
  const layer = (c) => ({ ...((APPS[app] || {})[c] || {}), ...((mine()[app] || {})[c] || {}) });
  // коли нічого не натиснуто, показуємо найцікавіший шар програми
  const rest = () => (layer("") && Object.keys(layer("")).length ? "" : ["Win", "Ctrl"].find((c) => Object.keys(layer(c)).length) || "Ctrl");
  const shown = () => combo() || rest();

  const roots = () => [...document.querySelectorAll("[data-kbd]")];
  function paint() { roots().forEach(render); }
  function render(el) {
    if (!names().includes(app)) app = "Chrome";
    const c = shown(), map = layer(c), own = (mine()[app] || {})[c] || {}, on = c ? c.split("+") : [], n = Object.keys(map).length;
    el.innerHTML = `<div class="kb-head"><div><b>${combo() ? esc(c.replace(/\+/g, " + ")) : c ? "Тримай " + esc(c) : "Клавіші самі"}</b><span>${n ? "і клавіші самі скажуть, що вміють" : "тут поки порожньо: тицьни клавішу й запиши"}</span></div>
      <div class="kb-apps">${names().map((a) => `<button type="button" data-kapp="${esc(a)}" aria-pressed="${a === app}">${esc(a)}</button>`).join("")}${adding ? `<input class="op-in kb-new" data-knew maxlength="20" placeholder="Назва програми" aria-label="Назва програми">` : `<button type="button" data-kadd aria-label="Додати програму">+</button>`}</div></div>
      <div class="kb">${ROWS.map((r) => `<div class="kb-row">${r.map((k) => {
        const [key, w] = Array.isArray(k) ? k : [k, 1], mod = MODS.includes(key), act = map[key];
        const cls = [mod && on.includes(key) ? "hold" : "", act ? "has" : "", own[key] ? "own" : "", edit === key ? "edit" : ""].join(" ").trim();
        return `<button type="button" class="${cls}" style="--w:${w}" data-key="${esc(key)}"${act ? ` title="${esc(act)}"` : ""}><i>${esc(key === "Space" ? "" : key)}</i>${act ? `<small>${esc(act)}</small>` : ""}</button>`;
      }).join("")}</div>`).join("")}</div>
      ${edit ? `<div class="kb-edit"><kbd>${esc((c ? c.replace(/\+/g, " + ") + " + " : "") + edit)}</kbd><input class="op-in" data-ktext maxlength="28" value="${esc(map[edit] || "")}" placeholder="Що робить ця комбінація" aria-label="Що робить комбінація"><button type="button" class="op-b" data-main="1" data-ksave>Запамʼятати</button>${own[edit] ? `<button type="button" class="op-b" data-kdel>Прибрати</button>` : ""}</div>` : `<p class="kb-tip">Тисни Ctrl, Alt, Shift чи Win. Щоб записати своє, тицьни потрібну клавішу.</p>`}`;
  }
  function save(remove) {
    const c = shown(), box = document.querySelector("[data-ktext]"), text = box ? box.value.trim() : "";
    const a = mine()[app] || (mine()[app] = {}), l = a[c] || (a[c] = {});
    if (remove || !text) delete l[edit]; else l[edit] = text;
    edit = null; save_(); paint();
  }
  const save_ = () => { try { window.save(); } catch (_) {} };

  addEventListener("click", (e) => {
    const t = e.target.closest("[data-kbd] button"); if (!t) return;
    e.stopPropagation();
    const d = t.dataset;
    if (d.kapp) { app = d.kapp; edit = null; adding = false; sticky.clear(); }
    else if ("kadd" in d) adding = true;
    else if ("ksave" in d) return save();
    else if ("kdel" in d) return save(true);
    else if (d.key) {
      if (MODS.includes(d.key) && app !== "CS2") { sticky.has(d.key) ? sticky.delete(d.key) : sticky.add(d.key); edit = null; }
      else edit = edit === d.key ? null : d.key;
    }
    paint();
    const f = document.querySelector("[data-knew],[data-ktext]"); if (f) f.focus({ preventScroll: true });
  }, true);
  addEventListener("keydown", (e) => {
    if (!roots().length) return;
    const t = e.target;
    if (e.key === "Enter" && t.matches && t.matches("[data-ktext]")) return save();
    if (e.key === "Enter" && t.matches && t.matches("[data-knew]")) { const v = t.value.trim(); if (v) { if (!APPS[v]) mine()[v] = mine()[v] || {}; app = v; save_(); } adding = false; return paint(); }
    const m = { Control: "Ctrl", Alt: "Alt", Shift: "Shift", Meta: "Win" }[e.key];
    if (m && !e.repeat && !(t.matches && t.matches("input,textarea")) && !held.has(m)) { held.add(m); paint(); }
  });
  const release = (m) => { if (m ? held.delete(m) : held.size) { if (!m) held.clear(); paint(); } };
  addEventListener("keyup", (e) => { const m = { Control: "Ctrl", Alt: "Alt", Shift: "Shift", Meta: "Win" }[e.key]; if (m) release(m); });
  addEventListener("blur", () => release());

  window.SkKeys = { mount: render };
})();
