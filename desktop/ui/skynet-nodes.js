/* Skynet: редактор сценаріїв («Команди»). Візуальний граф вузлів, що виконується на backend БЕЗ моделі (безкоштовно):
   полотно (панорама, масштаб, перетягування, зв'язки), палітра з пошуком (≈60 вузлів потоку/даних + усі дії Skynet),
   панель параметрів зі змінними {{…}}, запуск із живими статусами вузлів, тригери (фрази в чаті, розклад) і журнал запусків.
   Дані зберігає backend (/scenarios). Список сценаріїв показується у вкладці «Команди» замість старого редактора. */
(() => {
  "use strict";
  if (/[?&]win=/.test(location.search)) return; // винесені вікна (чат/нотатки) редактора не мають

  { const l = document.createElement("link"); l.rel = "stylesheet"; l.href = "skynet-nodes.css"; document.head.append(l); }
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = (x) => String(x == null ? "" : x).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const B = () => window.SkBackend;
  const api = (p, o) => B().api(p, o);
  const toast = (m) => { try { window.toast ? window.toast(m) : console.log(m); } catch (_) {} };
  const clone = (x) => JSON.parse(JSON.stringify(x));
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  /* ---------------- значки ---------------- */
  const IC = {
    play: "M8 5l11 7-11 7z", flag: "M5 21V4h11l-1.5 4L16 12H5", split: "M6 3v6a4 4 0 0 0 4 4h4a4 4 0 0 1 4 4v4M18 3v6", repeat: "M17 2l4 4-4 4M3 11V9a3 3 0 0 1 3-3h15M7 22l-4-4 4-4M21 13v2a3 3 0 0 1-3 3H3",
    stop: "M6 6h12v12H6z", skip: "M5 5l10 7-10 7zM19 5v14", clock: "M12 7v5l3 2M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18", shield: "M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z",
    branch: "M6 3v12M18 9v6M6 15a3 3 0 1 0 0 6 3 3 0 0 0 0-6M18 3a3 3 0 1 0 0 6 3 3 0 0 0 0-6", merge: "M6 3v6a6 6 0 0 0 6 6M18 3v6a6 6 0 0 1-6 6M12 15v6",
    link: "M10 14a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-1 1M14 10a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l1-1", note: "M5 4h11l3 3v13H5zM8 11h8M8 15h5",
    help: "M12 17h.01M9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.7.4-1 1-1 1.7M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18", var: "M4 7c0-2 1-3 3-3M4 17c0 2 1 3 3 3M20 7c0-2-1-3-3-3M20 17c0 2-1 3-3 3M9 9l6 6M15 9l-6 6",
    plus: "M12 5v14M5 12h14", calc: "M6 3h12v18H6zM9 7h6M9 12h.01M12 12h.01M15 12h.01M9 16h.01M12 16h.01M15 16h.01", dice: "M5 5h14v14H5zM9 9h.01M15 9h.01M12 12h.01M9 15h.01M15 15h.01",
    key: "M14 10a4 4 0 1 1-3.9 5H3v-3h2v-2h3.1A4 4 0 0 1 14 10z", text: "M5 6h14M12 6v13M9 19h6", regex: "M6 18l6-12 6 12M3 12h18",
    braces: "M8 4c-2 0-3 1-3 3v2c0 1-1 2-2 3 1 1 2 2 2 3v2c0 2 1 3 3 3M16 4c2 0 3 1 3 3v2c0 1 1 2 2 3-1 1-2 2-2 3v2c0 2-1 3-3 3", list: "M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01",
    globe: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18", bell: "M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10 21h4",
    tool: "M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.8-3.8a6 6 0 0 1-8 8l-7 7a2 2 0 0 1-3-3l7-7a6 6 0 0 1 8-8z",
    file: "M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7zM14 2v4a2 2 0 0 0 2 2h4", folder: "M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.7-.9L9.6 3.9A2 2 0 0 0 7.9 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2z",
    terminal: "M4 17l6-6-6-6M12 19h8", window: "M3 5h18v14H3zM3 9h18", search: "M21 21l-4.3-4.3M11 3a8 8 0 1 0 0 16 8 8 0 0 0 0-16", chat: "M7.9 20A9 9 0 1 0 4 16.1L2 22z",
    music: "M9 18V5l12-2v13M6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM18 19a3 3 0 1 0 0-6 3 3 0 0 0 0 6z", mouse: "M9 9l5 12 1.8-5.2L21 14zM7.2 2.2L8 5.1M5.1 8l-2.9-.8", keyboard: "M3 6h18v12H3zM7 10h.01M11 10h.01M15 10h.01M7 14h10",
    eye: "M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z", calendar: "M3 5h18v16H3zM8 3v4M16 3v4M3 10h18", send: "M22 2L11 13M22 2l-7 20-4-9-9-4z", doc: "M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7zM8 13h8M8 17h8",
    memory: "M4 5c0-1.7 3.6-3 8-3s8 1.3 8 3-3.6 3-8 3-8-1.3-8-3zM4 5v14c0 1.7 3.6 3 8 3s8-1.3 8-3V5", volume: "M11 5L6 9H2v6h4l5 4zM15.5 8.5a5 5 0 0 1 0 7", brain: "M9 3a3 3 0 0 0-3 3v1a3 3 0 0 0-2 5 3 3 0 0 0 2 5v1a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM15 3a3 3 0 0 1 3 3v1a3 3 0 0 1 2 5 3 3 0 0 1-2 5v1a3 3 0 0 1-6 0",
  };
  const ico = (name, size = 16) => `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${IC[name] || IC.tool}"/></svg>`;

  /* ---------------- каталог ---------------- */
  const UK_CAT = { web: "Інтернет", browser: "Браузер", files: "Файли", terminal: "Термінал", windows: "Вікна й програми", input: "Миша й клавіатура", communication: "Повідомлення", memory: "Пам'ять і нотатки", tasks: "Задачі й сценарії",
    media: "Музика й медіа", meta: "Інструменти агента", desktop: "Екран і робочий стіл", macro: "Макроси", system: "Система", general: "Інше", sales: "Клієнти й продажі", documents: "Документи", custom: "Власні" };
  const TOOL_COLORS = ["#7fb7e8", "#e8a07f", "#a7d17f", "#d17fc4", "#7fd1c9", "#d1c27f", "#9f8fe8", "#e87f8f"];
  let DEFS = {}, CAT = null; // type → опис вузла
  // Дії Skynet людською мовою (інструменти мають англійські назви) і «Часті дії» нагорі палітри
  const TOOL_UA = {
    open_app: ["Відкрити програму", "window"], close_program: ["Закрити програму", "stop"], open_url: ["Відкрити сайт", "globe"],
    set_volume: ["Гучність", "volume"], media_control: ["Музика: пауза / далі", "music"], press_keys: ["Натиснути клавіші", "keyboard"],
    type_text: ["Надрукувати текст", "keyboard"], focus_window: ["Перейти у вікно", "window"], window_action: ["Згорнути / розгорнути вікно", "window"],
    list_windows: ["Список вікон", "window"], mouse_click: ["Клік мишею", "mouse"], ui_click: ["Натиснути кнопку в програмі", "mouse"],
    screenshot: ["Знімок екрана", "eye"], look_at_screen: ["Подивитись на екран", "eye"], open_file: ["Відкрити файл", "file"],
    find_files: ["Знайти файли", "search"], read_file: ["Прочитати файл", "file"], write_file: ["Записати файл", "file"], list_dir: ["Вміст теки", "folder"],
    run_command: ["Команда PowerShell", "terminal"], web_search: ["Пошук в інтернеті", "search"], ask_perplexity: ["Спитати Perplexity", "search"],
    fetch_page: ["Прочитати сторінку", "globe"], weather: ["Погода", "globe"], currency_rate: ["Курс валют", "calc"],
    browser_open: ["Браузер: відкрити", "globe"], browser_click: ["Браузер: натиснути", "mouse"], browser_type: ["Браузер: ввести текст", "keyboard"],
    browser_video: ["Браузер: відео (пауза, перемотка)", "play"], browser_look: ["Браузер: що на сторінці", "eye"],
    add_reminder: ["Нагадування", "bell"], event_add: ["Подія в календар", "calendar"], note_write: ["Нова нотатка", "note"], note_append: ["Дописати в нотатку", "note"],
    remember: ["Запам'ятати факт", "memory"], recall: ["Згадати", "memory"], clipboard_read: ["Прочитати буфер обміну", "doc"], clipboard_write: ["Скопіювати в буфер", "doc"],
    system_status: ["Стан ПК", "calc"], word_create: ["Створити документ Word", "doc"], excel_write: ["Записати в Excel", "doc"], powerpoint_create: ["Створити презентацію", "doc"],
    find_video: ["Знайти відеофайл", "play"], play_video_at: ["Відкрити відео на часі", "play"], shutdown_routine: ["Вимкнути ПК за розкладом", "clock"],
  };
  const QUICK = ["hotkey", "run_scenario", "tool:open_app", "tool:close_program", "tool:open_url", "tool:press_keys", "tool:type_text", "tool:set_volume",
    "tool:media_control", "wait", "notify", "result", "confirm", "tool:add_reminder", "tool:ask_perplexity", "tool:browser_video", "tool:run_command"];
  const PARAM_UA = { name: "Назва", query: "Що саме", url: "Адреса", force: "Примусово", text: "Текст", keys: "Клавіші", level: "Рівень", action: "Дія", path: "Шлях", content: "Вміст", title: "Заголовок", seconds: "Секунди", message: "Повідомлення", city: "Місто", command: "Команда" };
  const RISK_UA = { read_only: "лише читає", low: "малий", high: "високий", critical: "дуже високий" };
  function paramFromSchema(key, sch, req) {
    const t = sch.type, p = { key, label: PARAM_UA[key] || key, kind: "text", default: "", required: req, help: sch.description || "" };
    if (sch.enum) { p.kind = "select"; p.options = sch.enum; p.default = req ? sch.enum[0] : ""; }
    else if (t === "boolean") { p.kind = "bool"; p.default = !!sch.default; }
    else if (t === "integer" || t === "number") { p.kind = "number"; p.default = sch.default != null ? sch.default : ""; }
    else if (t === "array" || t === "object") { p.kind = "json"; p.default = ""; }
    else if ((sch.description || "").length > 90 || /content|text|body|message|prompt|code|script/i.test(key)) p.kind = "textarea";
    return p;
  }
  async function loadCatalog() {
    if (CAT) return CAT;
    const c = await api("/scenarios/nodes");
    DEFS = {};
    const catColor = {}; c.categories.forEach((x) => (catColor[x.id] = x.color));
    c.nodes.forEach((n) => (DEFS[n.type] = { ...n, color: catColor[n.category] || "#e7b38a", group: n.category }));
    const toolCats = c.tool_categories.map((id, i) => ({ id, label: UK_CAT[id.replace("tool:", "")] || id.replace("tool:", ""), color: TOOL_COLORS[i % TOOL_COLORS.length] }));
    c.tools.forEach((t) => {
      const sch = t.schema || {}, props = sch.properties || {}, req = sch.required || [], color = (toolCats.find((x) => x.id === t.category) || {}).color || "#7fb7e8";
      const ua = TOOL_UA[t.label];
      DEFS[t.type] = { ...t, label: ua ? ua[0] : t.label, icon: ua ? ua[1] : t.icon, desc: (ua ? t.label + " · " : "") + (t.desc || ""), color, group: t.category, params: Object.entries(props).map(([k, v]) => paramFromSchema(k, v, req.includes(k))), tool: true };
    });
    const quick = { id: "quick", label: "Часті дії", color: "#e7b38a" };
    CAT = { categories: [quick, ...c.categories.map((x) => ({ ...x, label: x.label })), ...toolCats], toolCats };
    S.paletteOpen.quick = true;
    return CAT;
  }
  const def = (t) => DEFS[t] || { type: t, label: t, icon: "tool", color: "#999", params: [], ports: ["out"], desc: "Невідомий вузол" };

  /* ---------------- стан ---------------- */
  const S = { cur: null, sel: new Set(), wire: null, view: { x: 60, y: 60, k: 1 }, dirty: false, undo: [], redo: [], run: null, status: {}, tab: "node", list: [], paletteOpen: { flow: true }, q: "", nextN: 1, nextE: 1, preview: [], finalText: "" };
  let root = null;

  const newScenario = (name = "Новий сценарій") => ({ id: "", name, enabled: true, nodes: [{ id: "n1", type: "start", name: "", x: 80, y: 120, params: {} }], edges: [], triggers: { phrases: [], schedule: [] }, view: {} });

  /* ---------------- порти ---------------- */
  function portsOf(n) {
    const d = def(n.type);
    let ports = (d.ports || ["out"]).slice(), labels = { ...(d.portLabels || {}) };
    if (d.dynamic === "cases") {
      const cases = String((n.params || {}).cases || "").split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
      ports = cases.map((_, i) => "case:" + i).concat(["default"]);
      cases.forEach((c, i) => (labels["case:" + i] = c));
      labels.default = "Інакше";
    } else if (d.dynamic === "branches") {
      const k = Math.max(1, Math.min(8, parseInt((n.params || {}).branches) || 2));
      ports = Array.from({ length: k }, (_, i) => "b" + (i + 1)).concat(["done"]);
      for (let i = 1; i <= k; i++) labels["b" + i] = "Гілка " + i;
      labels.done = "Готово";
    }
    return { ports, labels };
  }
  const hasIn = (n) => n.type !== "start" && n.type !== "comment";

  /* ---------------- DOM-каркас ---------------- */
  function build() {
    if (root) return;
    root = document.createElement("div");
    root.className = "skn"; root.id = "skNodes";
    root.innerHTML = `
      <div class="skn-top">
        <button class="skn-b" data-a="close">← Назад</button>
        <input class="nm" data-a="name" placeholder="Назва сценарію" maxlength="80">
        <button class="skn-b" data-a="enabled" title="Сценарій вмикається фразою чи розкладом, лише коли він увімкнений"><span class="sw"></span></button>
        <span class="sp"></span>
        <span class="skn-st" data-st></span>
        <input data-a="input" placeholder="Вхід для запуску ({{input.text}})" style="width:190px" maxlength="400">
        <button class="skn-b" data-a="cut" title="Проведи лінію по зв'язках, щоб їх розрізати (C)">✂ Ножиці</button>
        <button class="skn-b" data-a="when" title="Фраза в чаті, клавіші, розклад">Коли запускати</button>
        <button class="skn-b ic" data-a="undo" title="Скасувати (Ctrl+Z)">↶</button>
        <button class="skn-b ic" data-a="redo" title="Повторити (Ctrl+Y)">↷</button>
        <button class="skn-b" data-a="layout" title="Розкласти вузли акуратно">Розкласти</button>
        <button class="skn-b" data-a="save" title="Ctrl+S">Зберегти</button>
        <button class="skn-b p" data-a="run">▶ Запустити</button>
        <button class="skn-b ic skn-t" data-a="text" title="Сценарії реченням і список">T</button>
        <button class="skn-b ic skn-more" data-a="more" title="Ще: коли запускати, скасувати, розкласти, зберегти" aria-label="Ще">⋯</button>
      </div>
      <div class="skn-body">
        <main class="skn-cv" data-cv>
          <aside class="skn-pal" data-palwin><div class="skn-palh" data-palgrip title="Тягни, щоб пересунути"><b>Блоки</b><span>тягни на полотно</span><button data-a="palmin" title="Згорнути">–</button></div><div class="q"><input data-a="q" placeholder="Пошук блока…" autocomplete="off"></div><div class="lst" data-pal></div><i class="skn-palrs" data-palrs title="Змінити розмір"></i></aside>
          <div class="skn-world" data-world><svg class="skn-wires" data-wires></svg><div data-nodes></div></div>
          <div class="skn-sel" data-marq></div>
          <div class="skn-hint" data-hint><b>Порожнє полотно</b>Перетягни вузол із віконця «Вузли» або клікни по ньому. Тягни від кружечка вузла до іншого, щоб з'єднати.</div>
          <div class="skn-banner" data-banner></div>
          <svg class="skn-cut" data-cut></svg>
          <div class="skn-quick" data-quick></div>
          <div class="skn-trash" data-trash><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14"/></svg>Видалити</div>
          <div class="skn-tools"><button class="skn-b" data-a="pal" title="Показати чи сховати віконце з вузлами">☰ Блоки</button><button class="skn-b ic" data-a="zin" title="Збільшити">+</button><button class="skn-b ic" data-a="zout" title="Зменшити">−</button><button class="skn-b" data-a="fit">Весь граф</button></div>
          <canvas class="skn-mini" data-mini width="320" height="200"></canvas>
        </main>
        <aside class="skn-side">
          <div class="skn-sh"><b data-sh></b><button data-a="sideclose" title="Закрити (Esc)">✕</button></div>
          <div class="skn-pane" data-pane></div>
        </aside>
      </div>
      <button class="skn-foot" data-a="log" title="Відкрити журнал запусків"><span data-foot></span><em>Журнал</em></button>`;
    document.body.append(root);
    bind();
    const quick = q("[data-quick]");
    const QB = [["when", "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7v5l3 2", "Коли запускати"], ["wait", "M6 3h12M6 21h12M7 3c0 6 5 6 5 9s-5 3-5 9M17 3c0 6-5 6-5 9s5 3 5 9", "Зачекати"],
      ["tool:open_app", "M3 5h18v14H3zM3 9h18", "Відкрити програму"], ["tool:open_url", "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM3 12h18M12 3c5 5 5 13 0 18M12 3c-5 5-5 13 0 18", "Відкрити сайт"],
      ["tool:run_command", "M3 6h6l2 2h10v11H3z", "Команда в терміналі"], ["notify", "M21 4 3 11l6 2 2 6 3-4 5 4z", "Сповіщення"], ["tool:set_volume", "M4 9v6h4l5 4V5L8 9zM17 9c1.500 2 1.500 4 0 6", "Гучність"],
      ["confirm", "M9 18h6M10 21h4M12 3a6 6 0 0 0-3 11v2h6v-2a6 6 0 0 0-3-11z", "Спитати мене"], ["all", "M12 4l2 5 5 2-5 2-2 5-2-5-5-2 5-2zM19 3v4M17 5h4", "Усі блоки"]];
    quick.innerHTML = QB.map(([t, d, n]) => `<button data-q="${t}" title="${n}" aria-label="${n}"><svg viewBox="0 0 24 24"><path d="${d}"/></svg></button>`).join("");
    quick.onpointerdown = (e) => e.stopPropagation();
    const palette = () => q("[data-a=pal]").click();
    quick.onclick = (e) => {
      const b = e.target.closest("[data-q]"); if (!b) return; e.stopPropagation();
      const t = b.dataset.q;
      if (t === "when") return q("[data-a=when]").click();
      if (t === "all") return palette();
      const last = [...S.cur.nodes].reverse().find((n) => S.sel.has(n.id)) || [...S.cur.nodes].reverse().find((n) => !S.cur.edges.some((x) => x.from === n.id) && n.type !== "comment");
      if (last) addNode(t, last.x + 240, last.y); else addNode(t, 100, 100);
    };
    nodesEl().addEventListener("pointerdown", (e) => { if (e.target.closest("[data-after]")) e.stopPropagation(); }, true);
    nodesEl().addEventListener("click", (e) => { const b = e.target.closest("[data-after]"); if (!b) return; e.stopPropagation(); S.sel = new Set([b.dataset.after]); renderNodes(); if (q("[data-palwin]").classList.contains("hid")) palette(); });
    q("[data-a=more]").onclick = () => root.classList.toggle("tools");
    q("[data-a=text]").onclick = async () => { await close(); if (!root.classList.contains("on")) openApp("cmds"); };
    const dock = document.getElementById("dock");
    if (dock) dock.addEventListener("click", () => { if (root.classList.contains("on")) close(); }, true);
  }
  const q = (s) => $(s, root);

  /* ---------------- рендер полотна ---------------- */
  const worldEl = () => q("[data-world]"), nodesEl = () => q("[data-nodes]"), cvEl = () => q("[data-cv]");
  function applyView() {
    const v = S.view;
    worldEl().style.transform = `translate(${v.x}px,${v.y}px) scale(${v.k})`;
    cvEl().style.backgroundPosition = `${v.x}px ${v.y}px`;
    cvEl().style.backgroundSize = `${24 * v.k}px ${24 * v.k}px`;
    drawMini(); placeSide();
  }
  function summary(n) {
    const p = n.params || {}, d = def(n.type);
    const cut = (x) => { x = String(x == null ? "" : x).replace(/\s+/g, " ").trim(); return x.length > 44 ? x.slice(0, 43) + "…" : x; };
    switch (n.type) {
      case "start": return "Початок";
      case "if": case "while": case "compare": return cut(`${p.left ?? ""} ${p.op ?? ""} ${p.right ?? ""}`);
      case "loop": return `${p.count ?? 3} разів`;
      case "wait": return `${p.seconds ?? 5} с`;
      case "set_var": return cut(`${p.name ?? ""} = ${p.value ?? ""}`);
      case "comment": return cut(p.text);
    }
    for (const prm of d.params || []) { const v = p[prm.key]; if (v !== undefined && v !== "" && v !== false) return cut(v); }
    return "";
  }
  function buildNode(n) {
    const d = def(n.type), el = document.createElement("div"), { ports, labels } = portsOf(n);
    const single = ports.length === 1 && ports[0] === "out";
    el.className = "skn-node" + (single ? " single" : "") + (n.type === "comment" ? " cmt" : "") + (S.sel.has(n.id) ? " sel" : "");
    el.dataset.id = n.id; if (n.type === "start" || n.type === "hotkey") el.dataset.kind = "start"; else if (/ask_|agent|llm|claude/.test(n.type)) el.dataset.kind = "agent"; el.style.cssText = `left:${n.x}px;top:${n.y}px;--c:${d.color}`;
    const st = S.status[n.id];
    if (st) el.classList.add(st.status === "running" ? "run" : st.status === "error" ? "err" : "x");
    el.innerHTML = `${hasIn(n) ? '<i class="skn-in" data-in></i>' : ""}
      <div class="skn-nh"><span class="ico">${ico(d.icon, 14)}</span><b>${esc(n.name || d.label)}</b><span class="bd" data-bd>${st && st.ms != null ? st.ms + " мс" : ""}</span><i class="led"></i></div>
      <div class="skn-nb${st && st.status === "error" ? " e" : st && st.status === "ok" && st.out ? " o" : ""}" data-nb>${esc(st && st.status === "error" ? st.error : st && st.out ? "→ " + st.out : summary(n))}</div>
      <div class="skn-outs">${ports.map((pt) => `<div class="skn-out" data-port="${esc(pt)}"><span>${single ? "" : esc(labels[pt] || pt)}</span><i class="dot" data-out="${esc(pt)}"></i></div>`).join("")}</div>`;
    return el;
  }
  function renderNodes() {
    const host = nodesEl(); host.innerHTML = "";
    S.cur.nodes.forEach((n) => host.append(buildNode(n)));
    S.cur.nodes.filter((n) => n.type !== "comment" && !S.cur.edges.some((e) => e.from === n.id) && portsOf(n).ports.length === 1).forEach((n) => {
      const g = document.createElement("button"); g.className = "skn-ghost"; g.dataset.after = n.id; g.textContent = "+"; g.title = "Додати наступний крок"; g.style.cssText = `left:${n.x + 190}px;top:${n.y + 22}px`; host.append(g);
    });
    q("[data-hint]").style.display = S.cur.nodes.length > 1 ? "none" : "";
    drawWires(); drawMini();
  }
  function refreshNode(id) {
    const n = S.cur.nodes.find((x) => x.id === id), old = $(`.skn-node[data-id="${id}"]`, root);
    if (!n || !old) return;
    old.replaceWith(buildNode(n)); drawWires();
  }
  function portPos(id, port, isIn) {
    const el = $(`.skn-node[data-id="${id}"]`, root); if (!el) return null;
    const dot = isIn ? $("[data-in]", el) : $(`.skn-out[data-port="${CSS.escape(port)}"] .dot`, el); if (!dot) return null;
    const r = dot.getBoundingClientRect(), c = cvEl().getBoundingClientRect(), v = S.view;
    return { x: (r.left + r.width / 2 - c.left - v.x) / v.k, y: (r.top + r.height / 2 - c.top - v.y) / v.k };
  }
  const curve = (a, b) => { const dx = Math.max(50, Math.abs(b.x - a.x) / 2); return `M${a.x} ${a.y}C${a.x + dx} ${a.y} ${b.x - dx} ${b.y} ${b.x} ${b.y}`; };
  function drawWires() {
    const svg = q("[data-wires]"); let html = "";
    for (const e of S.cur.edges) {
      const a = portPos(e.from, e.port, false), b = portPos(e.to, "", true); if (!a || !b) continue;
      const live = S.status[e.from] && S.status[e.from].status === "running";
      html += `<path class="skn-wire${S.selEdge === e.id ? " sel" : ""}${live ? " live" : ""}" d="${curve(a, b)}"/><path class="skn-spark" pathLength="100" d="${curve(a, b)}"/><path class="skn-hit" data-edge="${esc(e.id)}" d="${curve(a, b)}"/>`;
    }
    if (S.wire && S.wire.to) { const a = portPos(S.wire.from, S.wire.port, false); if (a) html += `<path class="skn-wire skn-tmp" d="${curve(a, S.wire.to)}"/>`; }
    svg.innerHTML = html; svg.querySelectorAll("path.skn-wire:not(.skn-tmp)").forEach((p) => { const m = p.getPointAtLength(p.getTotalLength() / 2), c = document.createElementNS("http://www.w3.org/2000/svg", "circle"); c.setAttribute("cx", m.x); c.setAttribute("cy", m.y); c.setAttribute("r", 7); c.setAttribute("class", "skn-mid"); svg.append(c); });
    linkedPorts();
    svg.style.pointerEvents = "none"; $$(".skn-hit", svg).forEach((p) => (p.style.pointerEvents = "stroke"));
  }
  function linkedPorts() { // зайняті порти зафарбовуємо, щоб зв'язки читались з першого погляду
    $$(".skn-in.linked,.skn-out .dot.linked", root).forEach((x) => x.classList.remove("linked"));
    for (const e of S.cur.edges) {
      const a = $(`.skn-node[data-id="${e.from}"] .skn-out[data-port="${CSS.escape(e.port)}"] .dot`, root), b = $(`.skn-node[data-id="${e.to}"] [data-in]`, root);
      a && a.classList.add("linked"); b && b.classList.add("linked");
    }
  }
  function drawMini() {
    const cv = q("[data-mini]"); if (!cv || !S.cur) return; const g = cv.getContext("2d"); g.clearRect(0, 0, cv.width, cv.height);
    const ns = S.cur.nodes; if (!ns.length) return;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    ns.forEach((n) => { x0 = Math.min(x0, n.x); y0 = Math.min(y0, n.y); x1 = Math.max(x1, n.x + 180); y1 = Math.max(y1, n.y + 80); });
    const c = cvEl().getBoundingClientRect(), v = S.view;
    x0 = Math.min(x0, -v.x / v.k); y0 = Math.min(y0, -v.y / v.k); x1 = Math.max(x1, (c.width - v.x) / v.k); y1 = Math.max(y1, (c.height - v.y) / v.k);
    const k = Math.min((cv.width - 12) / (x1 - x0), (cv.height - 12) / (y1 - y0)); S.mini = { x0, y0, k };
    ns.forEach((n) => { g.fillStyle = def(n.type).color; g.globalAlpha = S.sel.has(n.id) ? 1 : 0.6; g.fillRect(6 + (n.x - x0) * k, 6 + (n.y - y0) * k, 180 * k, 64 * k); });
    g.globalAlpha = 1; g.strokeStyle = "#ffffffaa"; g.lineWidth = 2; g.strokeRect(6 + (-v.x / v.k - x0) * k, 6 + (-v.y / v.k - y0) * k, (c.width / v.k) * k, (c.height / v.k) * k);
  }

  /* ---------------- зміни моделі ---------------- */
  function snapshot() { return JSON.stringify({ nodes: S.cur.nodes, edges: S.cur.edges }); }
  function commit() { // зафіксувати стан для «Скасувати»
    const s = snapshot(); if (S.undo[S.undo.length - 1] === s) return;
    S.undo.push(s); if (S.undo.length > 80) S.undo.shift(); S.redo = []; touch();
  }
  function touch() { S.dirty = true; setStatus("Не збережено"); }
  function restore(s) { const d = JSON.parse(s); S.cur.nodes = d.nodes; S.cur.edges = d.edges; S.sel = new Set([...S.sel].filter((id) => d.nodes.some((n) => n.id === id))); renderNodes(); renderPane(); }
  function undo() { if (S.undo.length < 2) return; S.redo.push(S.undo.pop()); restore(S.undo[S.undo.length - 1]); touch(); }
  function redo() { const s = S.redo.pop(); if (!s) return; S.undo.push(s); restore(s); touch(); }
  function setStatus(t, cls = "") { root.classList.toggle("dirty", !!S.dirty); const e = q("[data-st]"); if (e) { e.textContent = t; e.className = "skn-st " + cls; } }
  const nid = () => { while (S.cur.nodes.some((n) => n.id === "n" + S.nextN)) S.nextN++; return "n" + S.nextN++; };
  function defaultParams(d) { const p = {}; (d.params || []).forEach((x) => { if (x.default !== "" && x.default !== undefined && !(d.tool && !x.required)) p[x.key] = x.default; }); return p; }

  function addNode(type, x, y, autoLink = true) {
    const d = def(type); if (d.single && S.cur.nodes.some((n) => n.type === type)) { toast("«" + d.label + "» уже є в сценарії"); return null; }
    const prev = [...S.sel].length === 1 ? S.cur.nodes.find((n) => n.id === [...S.sel][0]) : null;
    const n = { id: nid(), type, name: "", x: Math.round(x), y: Math.round(y), params: defaultParams(d) };
    S.cur.nodes.push(n);
    if (autoLink && prev && hasIn(n)) { // новий вузол одразу з'єднуємо з виділеним, якщо в нього є вільний вихід
      const free = portsOf(prev).ports.find((pt) => !S.cur.edges.some((e) => e.from === prev.id && e.port === pt));
      if (free) S.cur.edges.push({ id: "e" + S.nextE++, from: prev.id, port: free, to: n.id });
    }
    S.sel = new Set([n.id]); S.tab = "node"; S.insp = null; renderNodes(); renderPane(); commit(); return n;
  }
  function deleteSel() {
    if (S.selEdge) { S.cur.edges = S.cur.edges.filter((e) => e.id !== S.selEdge); S.selEdge = null; renderNodes(); commit(); return; }
    if (!S.sel.size) return;
    S.cur.nodes = S.cur.nodes.filter((n) => !S.sel.has(n.id)); S.cur.edges = S.cur.edges.filter((e) => !S.sel.has(e.from) && !S.sel.has(e.to)); S.sel.clear();
    renderNodes(); renderPane(); commit();
  }
  function duplicate() {
    if (!S.sel.size) return; const map = {}, add = [];
    S.cur.nodes.filter((n) => S.sel.has(n.id) && !(def(n.type).single)).forEach((n) => { const c = clone(n); c.id = nid(); c.x += 36; c.y += 36; c.name = n.name ? n.name + " 2" : ""; map[n.id] = c.id; S.cur.nodes.push(c); add.push(c); });
    S.cur.edges.filter((e) => map[e.from] && map[e.to]).forEach((e) => S.cur.edges.push({ id: "e" + S.nextE++, from: map[e.from], port: e.port, to: map[e.to] }));
    S.sel = new Set(Object.values(map)); renderNodes(); renderPane(); commit();
  }
  function connect(from, port, to) {
    if (from === to || !hasIn(S.cur.nodes.find((n) => n.id === to) || {})) return;
    if (S.cur.edges.some((e) => e.from === from && e.port === port && e.to === to)) return;
    S.cur.edges.push({ id: "e" + S.nextE++, from, port, to }); renderNodes(); commit();
  }
  function autoLayout() {
    const ns = S.cur.nodes, depth = {}, order = {}; const starts = ns.filter((n) => n.type === "start").map((n) => n.id); if (!starts.length && ns[0]) starts.push(ns[0].id);
    const queue = starts.map((id) => (depth[id] = 0, id));
    while (queue.length) { const id = queue.shift(); S.cur.edges.filter((e) => e.from === id).forEach((e) => { if (depth[e.to] == null) { depth[e.to] = depth[id] + 1; queue.push(e.to); } }); }
    let extra = Math.max(0, ...Object.values(depth)) + 1;
    ns.forEach((n) => { if (depth[n.id] == null) depth[n.id] = extra; });
    ns.forEach((n) => { const d = depth[n.id]; order[d] = (order[d] || 0) + 1; n.x = 60 + d * 250; n.y = 60 + (order[d] - 1) * 130; });
    renderNodes(); commit(); fit();
  }
  function fit() {
    const ns = S.cur.nodes; if (!ns.length) { S.view = { x: 60, y: 60, k: 1 }; applyView(); return; }
    const c = cvEl().getBoundingClientRect(); let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    ns.forEach((n) => { x0 = Math.min(x0, n.x); y0 = Math.min(y0, n.y); x1 = Math.max(x1, n.x + 190); y1 = Math.max(y1, n.y + 110); });
    const pw = q("[data-palwin]"), ps = palState(), pad = pw && !ps.hidden && ps.x < 120 ? ps.x + ps.w : 0, free = c.width - pad; // щоб перший блок не ховався під віконцем «Блоки»
    const k = Math.max(0.35, Math.min(1.35, Math.min((free - 160) / (x1 - x0), (c.height - 330) / (y1 - y0))));
    S.view = { k, x: pad + (free - (x1 - x0) * k) / 2 - x0 * k, y: (c.height - (y1 - y0) * k) / 2 - y0 * k }; applyView(); drawWires();
  }
  function zoomAt(f, cx, cy) {
    const v = S.view, k = Math.max(0.3, Math.min(1.7, v.k * f)), r = k / v.k;
    S.view = { k, x: cx - (cx - v.x) * r, y: cy - (cy - v.y) * r }; applyView(); drawWires();
  }

  /* ---------------- взаємодія з полотном ---------------- */
  const toWorld = (e) => { const c = cvEl().getBoundingClientRect(), v = S.view; return { x: (e.clientX - c.left - v.x) / v.k, y: (e.clientY - c.top - v.y) / v.k }; };
  /* віконце «Вузли»: пересувається, змінює розмір, згортається; місце запам'ятовується */
  const PAL_KEY = "skynet.nodes.palette2";
  function palState() { try { return { x: 16, y: 16, w: 200, h: 520, min: false, hidden: true, ...JSON.parse(localStorage.getItem(PAL_KEY) || "{}") }; } catch (_) { return { x: 16, y: 16, w: 200, h: 520, min: false, hidden: false }; } }
  function palApply(st) {
    const w = q("[data-palwin]"), cv = cvEl(); if (!w || !cv) return; const c = cv.getBoundingClientRect();
    st.w = Math.max(200, Math.min(st.w, 520)); st.h = Math.max(160, Math.min(st.h, Math.max(200, c.height - 70)));
    st.x = Math.max(0, Math.min(st.x, Math.max(0, c.width - 120))); st.y = Math.max(0, Math.min(st.y, Math.max(0, c.height - 44)));
    Object.assign(w.style, { left: st.x + "px", top: st.y + "px", width: st.w + "px", height: st.min ? "auto" : st.h + "px" });
    w.classList.toggle("min", !!st.min); w.classList.toggle("hid", !!st.hidden);
    const t = q("[data-a=pal]"); t && t.classList.toggle("on", !st.hidden);
    try { localStorage.setItem(PAL_KEY, JSON.stringify(st)); } catch (_) {}
  }
  function palDrag(e, resize) {
    e.preventDefault(); e.stopPropagation(); const st = palState(), sx = e.clientX, sy = e.clientY, o = { ...st };
    const mv = (ev) => { if (resize) { st.w = o.w + ev.clientX - sx; st.h = o.h + ev.clientY - sy; } else { st.x = o.x + ev.clientX - sx; st.y = o.y + ev.clientY - sy; } palApply(st); };
    const up = () => { removeEventListener("pointermove", mv); removeEventListener("pointerup", up); };
    addEventListener("pointermove", mv); addEventListener("pointerup", up);
  }

  function bind() {
    const cv = cvEl();
    cv.addEventListener("pointerdown", (e) => {
      if (e.button === 2) return;
      if (S.cut && !e.target.closest("[data-palwin],.skn-tools,.skn-mini")) return cutDrag(e);
      if (e.target.closest("[data-palrs]")) return palDrag(e, true);
      if (e.target.closest("[data-palgrip]") && !e.target.closest("button")) return palDrag(e, false);
      if (e.target.closest("[data-palwin]")) return; // клік у віконці вузлів не рухає полотно
      const dot = e.target.closest("[data-out]"), nodeEl = e.target.closest(".skn-node"), hit = e.target.closest("[data-edge]");
      if (dot) { // тягнемо зв'язок від виходу
        e.preventDefault(); const id = nodeEl.dataset.id; S.wire = { from: id, port: dot.dataset.out, to: toWorld(e) }; S.selEdge = null;
        const mv = (ev) => { S.wire.to = toWorld(ev); const t = document.elementFromPoint(ev.clientX, ev.clientY), tn = t && t.closest(".skn-node"); $$(".skn-in.hot", root).forEach((x) => x.classList.remove("hot")); if (tn && tn.dataset.id !== id) { const i = $("[data-in]", tn); i && i.classList.add("hot"); } drawWires(); };
        const up = (ev) => { removeEventListener("pointermove", mv); removeEventListener("pointerup", up); $$(".skn-in.hot", root).forEach((x) => x.classList.remove("hot")); const t = document.elementFromPoint(ev.clientX, ev.clientY), tn = t && t.closest(".skn-node"); const w = S.wire; S.wire = null; if (tn) connect(w.from, w.port, tn.dataset.id); else drawWires(); };
        addEventListener("pointermove", mv); addEventListener("pointerup", up); return;
      }
      if (hit) { S.selEdge = hit.dataset.edge; S.sel.clear(); renderNodes(); renderPane(); return; }
      if (nodeEl) { // виділення й перетягування вузлів
        const id = nodeEl.dataset.id; S.selEdge = null; S.insp = null; S.tab = "node";
        if (e.shiftKey || e.ctrlKey) { S.sel.has(id) ? S.sel.delete(id) : S.sel.add(id); } else if (!S.sel.has(id)) S.sel = new Set([id]);
        $$(".skn-node", root).forEach((x) => x.classList.toggle("sel", S.sel.has(x.dataset.id))); renderPane(); drawMini();
        if (e.target.closest("input,textarea,select")) return;
        const start = toWorld(e), orig = new Map([...S.sel].map((i) => [i, S.cur.nodes.find((n) => n.id === i)]).filter((x) => x[1]).map(([i, n]) => [i, { x: n.x, y: n.y }])); let moved = false;
        const mv = (ev) => { const p = toWorld(ev), dx = p.x - start.x, dy = p.y - start.y; if (!moved && Math.hypot(dx, dy) * S.view.k < 3) return; moved = true; trashShow(ev); orig.forEach((o, i) => { const n = S.cur.nodes.find((x) => x.id === i), el = $(`.skn-node[data-id="${i}"]`, root); n.x = Math.round(o.x + dx); n.y = Math.round(o.y + dy); el.style.left = n.x + "px"; el.style.top = n.y + "px"; }); drawWires(); drawMini(); };
        const up = (ev) => { removeEventListener("pointermove", mv); removeEventListener("pointerup", up); const bin = moved && overTrash(ev); q("[data-trash]").classList.remove("on", "over");
          if (bin) return deleteSel(); if (moved) return commit();
          if (!ev.shiftKey && !ev.ctrlKey) { S.insp = id; renderPane(); } }; // клік без перетягування відкриває налаштування блока
        addEventListener("pointermove", mv); addEventListener("pointerup", up); return;
      }
      // порожнє місце: панорама (Shift — рамка виділення)
      S.selEdge = null; const sx = e.clientX, sy = e.clientY, v0 = { ...S.view }, c = cv.getBoundingClientRect();
      if (e.shiftKey) {
        const m = q("[data-marq]"); m.style.display = "block";
        const mv = (ev) => { const x = Math.min(sx, ev.clientX) - c.left, y = Math.min(sy, ev.clientY) - c.top; Object.assign(m.style, { left: x + "px", top: y + "px", width: Math.abs(ev.clientX - sx) + "px", height: Math.abs(ev.clientY - sy) + "px" }); };
        const up = (ev) => { removeEventListener("pointermove", mv); removeEventListener("pointerup", up); m.style.display = "none"; const a = { l: Math.min(sx, ev.clientX), r: Math.max(sx, ev.clientX), t: Math.min(sy, ev.clientY), b: Math.max(sy, ev.clientY) }; S.sel = new Set($$(".skn-node", root).filter((el) => { const r = el.getBoundingClientRect(); return r.right > a.l && r.left < a.r && r.bottom > a.t && r.top < a.b; }).map((el) => el.dataset.id)); renderNodes(); renderPane(); };
        addEventListener("pointermove", mv); addEventListener("pointerup", up); return;
      }
      cv.classList.add("pan"); let moved = false;
      const mv = (ev) => { moved = true; S.view = { ...S.view, x: v0.x + ev.clientX - sx, y: v0.y + ev.clientY - sy }; applyView(); };
      const up = () => { removeEventListener("pointermove", mv); removeEventListener("pointerup", up); cv.classList.remove("pan"); if (!moved && (S.sel.size || S.selEdge)) { S.sel.clear(); renderNodes(); renderPane(); } drawWires(); };
      addEventListener("pointermove", mv); addEventListener("pointerup", up);
    });
    cv.addEventListener("wheel", (e) => { if (e.target.closest("[data-palwin]")) return; e.preventDefault(); const c = cv.getBoundingClientRect(); if (e.shiftKey) { S.view = { ...S.view, x: S.view.x - e.deltaY, y: S.view.y - e.deltaX }; applyView(); drawWires(); } else zoomAt(e.deltaY < 0 ? 1.1 : 1 / 1.1, e.clientX - c.left, e.clientY - c.top); }, { passive: false });
    cv.addEventListener("dblclick", (e) => { const hit = e.target.closest("[data-edge]"); if (hit) { S.selEdge = hit.dataset.edge; deleteSel(); } });
    cv.addEventListener("dragover", (e) => e.preventDefault());
    cv.addEventListener("drop", (e) => { e.preventDefault(); const t = e.dataTransfer.getData("text/skn"); if (t) { const p = toWorld(e); addNode(t, p.x - 100, p.y - 20, false); } });
    q("[data-mini]").addEventListener("pointerdown", (e) => { const m = S.mini; if (!m) return; const r = e.currentTarget.getBoundingClientRect(), sx = (e.clientX - r.left) * (320 / r.width), sy = (e.clientY - r.top) * (200 / r.height), wx = (sx - 6) / m.k + m.x0, wy = (sy - 6) / m.k + m.y0, c = cv.getBoundingClientRect(); S.view = { ...S.view, x: c.width / 2 - wx * S.view.k, y: c.height / 2 - wy * S.view.k }; applyView(); drawWires(); });

    root.addEventListener("click", (e) => {
      const a = e.target.closest("[data-a]"); if (a) return action(a.dataset.a, a, e);
      const t = e.target.closest("[data-tab]"); if (t) { S.tab = t.dataset.tab; renderPane(); }
    });
    root.addEventListener("input", (e) => {
      const el = e.target; if (el.dataset.a === "q") { S.q = el.value; renderPalette(); } else if (el.dataset.a === "name") { S.cur.name = el.value; touch(); }
    });
    addEventListener("keydown", (e) => {
      if (!root || !root.classList.contains("on")) return; const typing = e.target.closest && e.target.closest("input,textarea,select");
      const mod = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
      if (mod && k === "s") { e.preventDefault(); save(); } else if (typing) return;
      else if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); deleteSel(); }
      else if (mod && k === "d") { e.preventDefault(); duplicate(); } else if (mod && k === "z") { e.preventDefault(); e.shiftKey ? redo() : undo(); } else if (mod && k === "y") { e.preventDefault(); redo(); }
      else if (mod && k === "a") { e.preventDefault(); S.sel = new Set(S.cur.nodes.map((n) => n.id)); renderNodes(); renderPane(); }
      else if (k === "f" && !mod) fit(); else if (e.code === "KeyC" && !mod) setCut(!S.cut); else if (e.key === "Escape") { if (S.cut) return setCut(false); if (S.insp || S.tab !== "node") { S.insp = null; S.tab = "node"; return renderPane(); } S.sel.clear(); S.selEdge = null; renderNodes(); renderPane(); }
    });
    addEventListener("resize", () => { if (root.classList.contains("on")) { drawWires(); drawMini(); palApply(palState()); } });
  }

  async function action(a, el) {
    if (a === "close") return close();
    if (a === "save") return save();
    if (a === "run") return S.run ? stopRun() : runNow();
    if (a === "undo") return undo(); if (a === "redo") return redo();
    if (a === "layout") return autoLayout();
    if (a === "fit") return fit();
    if (a === "zin" || a === "zout") { const c = cvEl().getBoundingClientRect(); return zoomAt(a === "zin" ? 1.2 : 1 / 1.2, c.width / 2, c.height / 2); }
    if (a === "enabled") { S.cur.enabled = !S.cur.enabled; paintTop(); touch(); }
    if (a === "cut") return setCut(!S.cut);
    if (a === "when" || a === "log") { const t = a === "when" ? "trig" : "log"; S.tab = S.tab === t ? "node" : t; S.insp = null; return renderPane(); }
    if (a === "sideclose") { S.tab = "node"; S.insp = null; return renderPane(); }
    if (a === "pal") { const st = palState(); st.hidden = !st.hidden; if (!st.hidden) st.min = false; palApply(st); }
    if (a === "palmin") { const st = palState(); st.min = !st.min; palApply(st); }
  }
  function paintTop() {
    q("[data-a=name]").value = S.cur.name || "";
    const b = q("[data-a=enabled]"); b.innerHTML = `<span class="skl-sw${S.cur.enabled ? " on" : ""}" style="pointer-events:none"></span>${S.cur.enabled ? "Увімкнено" : "Вимкнено"}`;
    const r = q("[data-a=run]"); r.textContent = S.run ? "■ Зупинити" : "▶ Запустити"; r.classList.toggle("d", !!S.run); r.classList.toggle("p", !S.run);
  }

  /* ---------------- палітра ---------------- */
  function renderPalette() {
    const host = q("[data-pal]"), ql = S.q.trim().toLowerCase(); let html = "";
    for (const c of CAT.categories) {
      const match = (d) => !ql || (d.label + " " + (d.desc || "") + " " + d.type).toLowerCase().includes(ql);
      const items = c.id === "quick" ? (ql ? [] : QUICK.map((t) => DEFS[t]).filter(Boolean)) : Object.values(DEFS).filter((d) => d.group === (c.id) && match(d));
      if (!items.length) continue;
      const open = ql || S.paletteOpen[c.id];
      html += `<div class="skn-cat${open ? " open" : ""}" style="--c:${c.color}"><button data-cat="${esc(c.id)}"><i></i>${esc(c.label)}<em>${items.length}</em></button><div class="items">${items.map((d) => `<div class="skn-it" draggable="true" data-add="${esc(d.type)}" title="${esc(d.desc || "")}" style="--c:${d.color}">${ico(d.icon, 15)}<span>${esc(d.label)}</span></div>`).join("")}</div></div>`;
    }
    host.innerHTML = html || '<div class="skl-e">Нічого не знайдено</div>';
  }
  document.addEventListener("click", (e) => {
    const root_ = $("#skNodes"); if (!root_ || !root_.contains(e.target)) return;
    const c = e.target.closest("[data-cat]"); if (c) { S.paletteOpen[c.dataset.cat] = !S.paletteOpen[c.dataset.cat]; renderPalette(); return; }
    const it = e.target.closest("[data-add]"); if (it) { const cr = cvEl().getBoundingClientRect(), v = S.view, j = (S.cur.nodes.length % 5) * 22; let x = (cr.width / 2 - v.x) / v.k - 68 + j, y = (cr.height / 2 - v.y) / v.k - 68; while (S.cur.nodes.some((n) => Math.abs(n.x - x) < 160 && Math.abs(n.y - y) < 185)) y -= 200; addNode(it.dataset.add, x, y); }
  });
  document.addEventListener("dragstart", (e) => { const it = e.target.closest && e.target.closest("[data-add]"); if (it && root && root.contains(it)) e.dataTransfer.setData("text/skn", it.dataset.add); });

  /* ---------------- права панель ---------------- */
  function vars() {
    const out = [["{{last}}", "результат попереднього вузла"], ["{{input.text}}", "вхід: усе повідомлення/текст запуску"], ["{{input.rest}}", "вхід: текст після фрази-тригера"], ["{{input.trigger}}", "chat / schedule / manual"], ["{{item}}", "елемент циклу"], ["{{index}}", "номер кроку циклу"], ["{{error}}", "помилка (у гілці «Помилка»)"], ["{{now.date}}", "сьогодні"], ["{{now.time}}", "зараз"], ["{{now.weekday}}", "день тижня"]];
    S.cur.nodes.forEach((n) => { if (n.type === "set_var" && n.params.name) out.push([`{{${n.params.name}}}`, "змінна"]); if (n.type === "counter" && n.params.name) out.push([`{{${n.params.name}}}`, "лічильник"]); });
    S.cur.nodes.forEach((n) => { if (n.type !== "start" && n.type !== "comment") out.push([`{{${n.name || n.id}.out}}`, "результат «" + (n.name || def(n.type).label) + "»"]); });
    return out;
  }
  let popEl = null;
  function closePop() { popEl && popEl.remove(); popEl = null; }
  function varPicker(btn, field) {
    closePop(); const r = btn.getBoundingClientRect(); popEl = document.createElement("div"); popEl.className = "skn-pop";
    popEl.style.cssText = `left:${Math.min(r.left, innerWidth - 260)}px;top:${r.bottom + 4}px`;
    popEl.innerHTML = vars().map(([v, d]) => `<button data-v="${esc(v)}">${esc(v)}<small>${esc(d)}</small></button>`).join("");
    document.body.append(popEl);
    popEl.addEventListener("click", (e) => { const b = e.target.closest("[data-v]"); if (!b) return; const s = field.selectionStart ?? field.value.length, e2 = field.selectionEnd ?? s; field.value = field.value.slice(0, s) + b.dataset.v + field.value.slice(e2); field.focus(); field.setSelectionRange(s + b.dataset.v.length, s + b.dataset.v.length); field.dispatchEvent(new Event("input", { bubbles: true })); closePop(); });
    setTimeout(() => document.addEventListener("pointerdown", function once(ev) { if (popEl && !popEl.contains(ev.target)) closePop(); document.removeEventListener("pointerdown", once); }), 0);
  }
  function fieldHtml(prm, val) {
    const v = val === undefined ? "" : val, id = "f_" + prm.key;
    let inp;
    if (prm.key === "name" && prm.scenarioPick) inp = `<select data-p="name"><option value="">— обери сценарій —</option>${S.list.filter((x) => !S.cur || x.id !== S.cur.id).map((x) => `<option value="${esc(x.name)}"${x.name === v ? " selected" : ""}>${esc(x.name)}</option>`).join("")}${v && !S.list.some((x) => x.name === v) ? `<option value="${esc(v)}" selected>${esc(v)}</option>` : ""}</select>`;
    else if (prm.key === "keys" && prm.hotkeyPick) inp = `<div style="display:flex;gap:6px"><input type="text" data-p="keys" value="${esc(v)}" placeholder="ctrl+alt+1"><button class="skn-b" data-rec="keys" type="button">Записати</button></div>`;
    else if (prm.kind === "select") inp = `<select data-p="${esc(prm.key)}">${(prm.options || []).map((o) => `<option value="${esc(o)}"${String(o) === String(v) ? " selected" : ""}>${esc(o)}</option>`).join("")}${prm.required ? "" : `<option value=""${v === "" ? " selected" : ""}>—</option>`}</select>`;
    else if (prm.kind === "bool") inp = `<div class="skn-sw"><input type="checkbox" data-p="${esc(prm.key)}" ${v === true || v === "true" ? "checked" : ""}><span>${esc(prm.help || "Так")}</span></div>`;
    else if (prm.kind === "number") inp = `<input type="text" inputmode="decimal" data-p="${esc(prm.key)}" value="${esc(v)}" placeholder="число або {{змінна}}">`;
    else if (prm.kind === "textarea" || prm.kind === "json" || prm.kind === "code") inp = `<textarea data-p="${esc(prm.key)}" rows="3" ${prm.kind === "json" ? 'placeholder="JSON (масив чи об\'єкт)"' : ""}>${esc(typeof v === "object" ? JSON.stringify(v) : v)}</textarea>`;
    else inp = `<input type="text" data-p="${esc(prm.key)}" value="${esc(v)}" ${prm.placeholder ? `placeholder="${esc(prm.placeholder)}"` : ""}>`;
    const canVar = ["text", "textarea", "number", "json"].includes(prm.kind);
    return `<div class="skn-f"><label for="${id}">${esc(prm.label)}${prm.required ? '<span class="req">*</span>' : ""}${canVar ? `<button class="var" data-var="${esc(prm.key)}" title="Вставити змінну">{ }</button>` : ""}</label>${inp}${prm.help && prm.kind !== "bool" ? `<small>${esc(prm.help.slice(0, 160))}</small>` : ""}</div>`;
  }
  function renderPane() {
    if (!root) return;
    const pane = q("[data-pane]"); pane.innerHTML = ""; pane.onclick = pane.oninput = pane.onchange = pane.onkeydown = null;
    if (S.insp && !(S.sel.size === 1 && S.sel.has(S.insp))) S.insp = null;
    const show = S.tab !== "node" || !!S.insp;
    q(".skn-side").classList.toggle("on", show);
    q("[data-a=when]").classList.toggle("on", S.tab === "trig");
    q("[data-sh]").textContent = S.tab === "trig" ? "Коли запускати" : S.tab === "log" ? "Журнал" : "Налаштування блока";
    if (!show) return;
    if (S.tab === "node") paneNode(pane); else if (S.tab === "trig") paneTrig(pane); else paneLog(pane);
    placeSide();
  }
  function placeSide() { // вікно блока стоїть біля нього: праворуч, а якщо не влазить, ліворуч
    const s = root && q(".skn-side"); if (!s || !s.classList.contains("on")) return;
    const br = q(".skn-body").getBoundingClientRect(), w = s.offsetWidth, h = s.offsetHeight;
    const el = S.tab === "node" && $(`.skn-node[data-id="${S.insp}"]`, root);
    let left = br.width - w - 10, top = 10;
    if (el) { const r = el.getBoundingClientRect(); left = r.right - br.left + 16; if (left + w > br.width - 8) left = r.left - br.left - w - 16; top = r.top - br.top; }
    s.style.left = Math.max(8, Math.min(left, br.width - w - 8)) + "px"; s.style.top = Math.max(8, Math.min(top, br.height - h - 8)) + "px";
  }
  /* ножиці: все, що перетнула проведена лінія, від'єднується */
  function setCut(on) { S.cut = !!on; q("[data-a=cut]").classList.toggle("on", S.cut); cvEl().classList.toggle("cutting", S.cut); foot(S.cut ? "Ножиці: проведи лінію по зв'язках. Esc, щоб вийти." : ""); }
  const crossed = (a, b, c, d) => { const side = (p, q_, r) => Math.sign((q_.x - p.x) * (r.y - p.y) - (q_.y - p.y) * (r.x - p.x)); return side(a, b, c) !== side(a, b, d) && side(c, d, a) !== side(c, d, b); };
  function cutDrag(e) {
    e.preventDefault(); const svg = q("[data-cut]"), c = cvEl().getBoundingClientRect(), screen = [], line = [];
    const add = (ev) => { screen.push((ev.clientX - c.left) + "," + (ev.clientY - c.top)); line.push(toWorld(ev)); svg.innerHTML = `<polyline points="${screen.join(" ")}"/>`; };
    add(e);
    const up = () => {
      removeEventListener("pointermove", add); removeEventListener("pointerup", up); svg.innerHTML = "";
      const gone = new Set();
      $$(".skn-hit", root).forEach((path) => {
        const len = path.getTotalLength(); let prev = path.getPointAtLength(0);
        for (let i = 1; i <= 24; i++) { const next = path.getPointAtLength((len * i) / 24); for (let j = 1; j < line.length; j++) if (crossed(prev, next, line[j - 1], line[j])) gone.add(path.dataset.edge); prev = next; }
      });
      if (gone.size) { S.cur.edges = S.cur.edges.filter((x) => !gone.has(x.id)); S.selEdge = null; renderNodes(); commit(); }
      foot(gone.size ? "Перерізано зв'язків: " + gone.size : "Жодного зв'язку не зачеплено");
    };
    addEventListener("pointermove", add); addEventListener("pointerup", up);
  }
  const overTrash = (ev) => { const r = q("[data-trash]").getBoundingClientRect(); return ev.clientX >= r.left && ev.clientX <= r.right && ev.clientY >= r.top && ev.clientY <= r.bottom; };
  function trashShow(ev) { const t = q("[data-trash]"); t.classList.add("on"); t.classList.toggle("over", overTrash(ev)); }
  const HINT = "Тягни блок на полотно, з'єднуй кружечки, клік по блоку відкриває налаштування";
  function foot(text, cls = "") { const f = q("[data-foot]"); if (f) { f.textContent = text || HINT; f.className = cls; } }
  function paneNode(pane) {
    const n = S.sel.size === 1 ? S.cur.nodes.find((x) => x.id === [...S.sel][0]) : null;
    if (!n) {
      pane.innerHTML = `<div class="skn-desc"><b>${S.sel.size > 1 ? "Виділено блоків: " + S.sel.size : "Нічого не виділено"}</b><br>Клікни по вузлу, щоб налаштувати його. Тягни від кружечка вузла до іншого — це зв'язок.<br><br>
        <b>Гарячі клавіші</b><br>Delete — видалити · Ctrl+D — дублювати · Ctrl+Z / Ctrl+Y — скасувати/повторити · Ctrl+S — зберегти · F — весь граф · Shift+тяг — рамка · колесо — масштаб</div>
        <div class="skn-sec">Як передаються дані</div><div class="skn-desc">Результат кожного вузла доступний наступним як <b>{{last}}</b> або за іменем вузла: <b>{{ім'я.out}}</b>. Змінні: «Записати змінну» → <b>{{назва}}</b>. Дані запуску: <b>{{input.text}}</b>.</div>`;
      return;
    }
    const d = def(n.type);
    pane.innerHTML = `<div class="skn-h" style="--c:${d.color}"><span class="ico">${ico(d.icon, 18)}</span><div><b>${esc(d.label)}</b><span>${esc(n.type.startsWith("tool:") ? "дія Skynet" : "вузол потоку")}${d.risk ? " · ризик: " + esc(RISK_UA[d.risk] || d.risk) : ""}${d.always_confirm ? " · питає підтвердження" : ""}</span></div></div>
      <div class="skn-desc">${esc(d.desc || "")}</div>
      <div class="skn-f"><label>Ім'я блока (для {{ім'я.out}})</label><input data-name placeholder="${esc(n.id)}" value="${esc(n.name || "")}" maxlength="30"></div>
      ${(d.params || []).map((p) => fieldHtml({ ...p, scenarioPick: n.type === "run_scenario", hotkeyPick: n.type === "hotkey" }, (n.params || {})[p.key])).join("")}
      ${n.type !== "start" && n.type !== "comment" ? `<div class="skn-f"><label>Якщо блок впав</label><select data-p="onError"><option value="">зупинити сценарій</option><option value="continue"${(n.params || {}).onError === "continue" ? " selected" : ""}>ігнорувати й іти далі</option></select></div>` : ""}
      <div class="skn-sec"></div><button class="skn-b d" data-del>Видалити блок</button>`;
    let t = 0; const upd = () => { refreshNode(n.id); const sel = $(`.skn-node[data-id="${n.id}"]`, root); sel && sel.classList.toggle("sel", true); clearTimeout(t); t = setTimeout(commit, 500); };
    pane.oninput = pane.onchange = (e) => {
      const el = e.target;
      if (el.matches("[data-name]")) { n.name = el.value.trim(); upd(); return; }
      if (!el.dataset.p) return; const k = el.dataset.p, prm = (d.params || []).find((x) => x.key === k);
      let val = el.type === "checkbox" ? el.checked : el.value;
      if (prm && prm.kind === "number" && val !== "" && !/\{\{/.test(val) && !isNaN(parseFloat(String(val).replace(",", ".")))) val = parseFloat(String(val).replace(",", "."));
      if (prm && prm.kind === "json" && String(val).trim()) { try { val = JSON.parse(val); } catch (_) { /* лишаємо рядок: backend спробує розібрати */ } }
      if (val === "" || val === undefined) delete n.params[k]; else n.params[k] = val;
      const ports0 = d.dynamic ? JSON.stringify(portsOf(n).ports) : "";
      upd(); if (d.dynamic) { drawWires(); }
    };
    pane.onclick = (e) => {
      const v = e.target.closest("[data-var]"); if (v) { const f = $(`[data-p="${v.dataset.var}"]`, pane); f && varPicker(v, f); return; }
      if (e.target.closest("[data-del]")) { S.sel = new Set([n.id]); deleteSel(); }
      const rec = e.target.closest("[data-rec]"); if (rec) recordHotkey(rec, $(`[data-p="${rec.dataset.rec}"]`, pane));
    };
  }
  /* запис гарячої клавіші: натисни комбінацію, і вона стане в поле */
  function recordHotkey(btn, input) {
    if (!input) return; btn.textContent = "Натисни…"; btn.classList.add("p");
    const kd = (e) => {
      if (["Control", "Alt", "Shift", "Meta"].includes(e.key)) return; e.preventDefault(); e.stopPropagation();
      const mods = [e.ctrlKey && "ctrl", e.altKey && "alt", e.shiftKey && "shift", e.metaKey && "win"].filter(Boolean);
      const map = { " ": "space", ArrowLeft: "left", ArrowRight: "right", ArrowUp: "up", ArrowDown: "down", Escape: "esc", Enter: "enter", Tab: "tab", Delete: "delete", Home: "home", End: "end", PageUp: "pageup", PageDown: "pagedown", Insert: "insert" };
      let k = map[e.key] || (/^F\d{1,2}$/.test(e.key) ? e.key.toLowerCase() : (e.code || "").replace(/^Key|^Digit/, "").toLowerCase());
      removeEventListener("keydown", kd, true); btn.textContent = "Записати"; btn.classList.remove("p");
      if (!mods.length) { toast("Додай Ctrl, Alt, Shift або Win, щоб клавіша не заважала звичайному набору"); return; }
      input.value = [...mods, k].join("+"); input.dispatchEvent(new Event("input", { bubbles: true }));
    };
    addEventListener("keydown", kd, true);
  }

  /* ---- тригери: фрази й розклад ---- */
  const WD = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Нд"];
  const wdHtml = (days, attr) => `<div class="skn-wd" ${attr}>${WD.map((w, i) => `<button type="button" data-wd="${i}" class="${(days || []).includes(i) ? "on" : ""}">${w}</button>`).join("")}</div>`;
  function ruleHtml(r, i) {
    const range = `<div class="row"><span style="font-size:11.5px;color:var(--mut)">з</span><input type="date" data-k="from" value="${esc(r.from || "")}"><span style="font-size:11.5px;color:var(--mut)">по</span><input type="date" data-k="to" value="${esc(r.to || "")}"></div>`;
    let body = "";
    if (r.kind === "daily") body = `<div class="row"><input type="time" data-k="time" value="${esc(r.time || "08:00")}" style="width:110px">${wdHtml(r.weekdays, "data-days")}</div><small style="color:var(--mut)">Дні не обрано — щодня.</small>` + range;
    else if (r.kind === "slots") body = (r.slots || []).map((s, j) => `<div class="row" data-slot="${j}"><input type="time" data-k="stime" value="${esc(s.time)}" style="width:104px">${wdHtml(s.weekdays, 'data-sdays')}<button class="skn-b ic" data-rmslot="${j}" title="Прибрати">✕</button></div>`).join("") + `<button class="skn-b" data-addslot>+ ще час</button>` + range;
    else if (r.kind === "interval") body = `<div class="row">кожні <input type="text" inputmode="numeric" data-k="every" value="${esc(r.every || 30)}" style="width:62px"><select data-k="unit" style="width:90px"><option value="min"${r.unit !== "hour" ? " selected" : ""}>хв</option><option value="hour"${r.unit === "hour" ? " selected" : ""}>год</option></select></div>
      <div class="row">з <input type="time" data-k="start" value="${esc(r.start || "09:00")}" style="width:104px"> до <input type="time" data-k="end" value="${esc(r.end || "18:00")}" style="width:104px"></div><div class="row">${wdHtml(r.weekdays, "data-days")}</div>` + range;
    else body = `<div class="row"><input type="datetime-local" data-k="at" value="${esc(r.at || "")}"></div>`;
    return `<div class="skn-rule" data-rule="${i}"><div class="rh"><select data-k="kind"><option value="daily"${r.kind === "daily" ? " selected" : ""}>Щодня / у вибрані дні о…</option><option value="slots"${r.kind === "slots" ? " selected" : ""}>Різний час у різні дні</option><option value="interval"${r.kind === "interval" ? " selected" : ""}>Кожні N хвилин / годин</option><option value="once"${r.kind === "once" ? " selected" : ""}>Одноразово</option></select><button class="skn-b ic" data-rmrule title="Видалити правило">✕</button></div>${body}</div>`;
  }
  let prevT = 0;
  function loadPreview() {
    clearTimeout(prevT); S.previewBusy = !!S.cur.triggers.schedule.length; paintPreview();
    prevT = setTimeout(async () => {
      const rules = S.cur.triggers.schedule; if (!rules.length) { S.preview = []; S.previewBusy = false; paintPreview(); return; }
      try { S.preview = (await api("/scenario-schedule/preview", { method: "POST", body: JSON.stringify({ rules }) })).next; S.previewErr = ""; } catch (e) { S.preview = []; S.previewErr = e.message; }
      S.previewBusy = false; paintPreview();
    }, 250);
  }
  function paintPreview() {
    const e = $("[data-prev]", root); if (!e) return;
    e.innerHTML = S.previewErr ? `<span style="color:#e8836f">${esc(S.previewErr)}</span>` : S.previewBusy ? "Рахую найближчі запуски…" : S.preview.length ? "Найближчі запуски:<br>" + S.preview.map((x) => `<b>${esc(x)}</b>`).join(" · ") : (S.cur.triggers.schedule.length ? "У найближчі 45 днів запусків немає" : "");
  }
  function paneTrig(pane) {
    const T = S.cur.triggers;
    pane.innerHTML = `<div class="skn-desc">Сценарій запускається без моделі: фразою в чаті або за розкладом. Вручну — кнопкою «Запустити».</div>
      <div class="skn-sec">Фрази в чаті</div>
      <div class="skn-chips" data-chips>${T.phrases.map((p, i) => `<span class="skn-chip">${esc(p)}<button data-rmph="${i}">✕</button></span>`).join("")}</div>
      <div class="skn-f" style="display:flex;gap:6px"><input data-ph placeholder="напр. запусти ранкову рутину" maxlength="100"><button class="skn-b" data-addph>Додати</button></div>
      <small style="color:var(--mut)">Повідомлення, що починається з фрази (з невеликими помилками), виконає цей сценарій замість відповіді моделі. Текст після фрази — у {{input.rest}}.</small>
      <div class="skn-sec">Гарячі клавіші</div>
      <div class="skn-chips">${(T.hotkeys || []).map((h, i) => `<span class="skn-chip">${esc(h)}<button data-rmhk="${i}">✕</button></span>`).join("")}</div>
      <div class="skn-f" style="display:flex;gap:6px"><input data-hkin placeholder="напр. ctrl+alt+1" maxlength="40"><button class="skn-b" data-rec="hk" type="button">Записати</button><button class="skn-b" data-addhk>Додати</button></div>
      <small style="color:var(--mut)">Працюють по всьому Windows, навіть коли вікно Скайнета сховане. Можна й вузлом «Хоткей (запуск)».</small>
      <div class="skn-sec">Розклад</div>
      <div data-rules>${T.schedule.map(ruleHtml).join("")}</div>
      <button class="skn-b" data-addrule>+ Додати правило розкладу</button>
      <div class="skn-nx" data-prev style="margin-top:12px"></div>`;
    if (T.schedule.length && !S.preview.length && !S.previewErr) loadPreview(); else paintPreview();
    const refresh = () => { paneTrig(pane); loadPreview(); touch(); };
    pane.onclick = (e) => {
      const t = e.target;
      if (t.closest("[data-addhk]")) { const i = $("[data-hkin]", pane), v = i.value.trim().toLowerCase().replace(/\s+/g, ""); T.hotkeys = T.hotkeys || []; if (v && !T.hotkeys.includes(v)) { T.hotkeys.push(v); refresh(); } return; }
      const rh = t.closest("[data-rmhk]"); if (rh) { T.hotkeys.splice(+rh.dataset.rmhk, 1); refresh(); return; }
      if (t.closest("[data-rec=hk]")) { recordHotkey(t.closest("[data-rec]"), $("[data-hkin]", pane)); return; }
      if (t.closest("[data-addph]")) { const i = $("[data-ph]", pane), v = i.value.trim(); if (v && !T.phrases.includes(v)) { T.phrases.push(v); refresh(); } return; }
      const rp = t.closest("[data-rmph]"); if (rp) { T.phrases.splice(+rp.dataset.rmph, 1); refresh(); return; }
      if (t.closest("[data-addrule]")) { T.schedule.push({ kind: "daily", time: "08:00", weekdays: [], from: "", to: "" }); refresh(); return; }
      const rule = t.closest("[data-rule]"), ri = rule ? +rule.dataset.rule : -1, r = T.schedule[ri];
      if (t.closest("[data-rmrule]")) { T.schedule.splice(ri, 1); refresh(); return; }
      if (t.closest("[data-addslot]")) { r.slots.push({ weekdays: [], time: "09:00" }); refresh(); return; }
      const rs = t.closest("[data-rmslot]"); if (rs) { r.slots.splice(+rs.dataset.rmslot, 1); if (!r.slots.length) r.slots.push({ weekdays: [], time: "09:00" }); refresh(); return; }
      const wd = t.closest("[data-wd]"); if (wd && r) {
        const i = +wd.dataset.wd, slot = wd.closest("[data-slot]"), list = slot ? r.slots[+slot.dataset.slot].weekdays : (r.weekdays = r.weekdays || []);
        const at = list.indexOf(i); at >= 0 ? list.splice(at, 1) : list.push(i); list.sort(); wd.classList.toggle("on"); loadPreview(); touch();
      }
    };
    pane.onkeydown = (e) => { if (e.key === "Enter" && e.target.matches("[data-ph]")) { e.preventDefault(); $("[data-addph]", pane).click(); } };
    pane.onchange = pane.oninput = (e) => {
      const el = e.target, rule = el.closest("[data-rule]"); if (!rule || !el.dataset.k) return; const r = T.schedule[+rule.dataset.rule], k = el.dataset.k;
      if (k === "kind") { const base = { from: r.from || "", to: r.to || "" }; T.schedule[+rule.dataset.rule] = el.value === "daily" ? { kind: "daily", time: "08:00", weekdays: [], ...base } : el.value === "slots" ? { kind: "slots", slots: [{ weekdays: [0, 4], time: "08:00" }, { weekdays: [1, 2, 3], time: "10:30" }], ...base } : el.value === "interval" ? { kind: "interval", every: 30, unit: "min", start: "09:00", end: "18:00", weekdays: [], ...base } : { kind: "once", at: "" }; refresh(); return; }
      if (k === "stime") r.slots[+el.closest("[data-slot]").dataset.slot].time = el.value;
      else if (k === "every") r.every = parseInt(el.value) || 30; else r[k] = el.value;
      loadPreview(); touch();
    };
  }

  /* ---- журнал ---- */
  async function paneLog(pane) {
    const rows = S.cur.nodes.filter((n) => S.status[n.id]);
    let html = S.finalText ? `<div class="skn-desc"><b>Результат:</b> ${esc(S.finalText)}</div>` : "";
    html += `<div class="skn-sec">Поточний запуск</div>` + (rows.length ? rows.map((n) => { const st = S.status[n.id]; return `<div class="skn-log ${st.status === "running" ? "run" : st.status === "error" ? "err" : "ok"}" data-focus="${esc(n.id)}"><i></i><div><b>${esc(n.name || def(n.type).label)}</b><small>${esc(st.status === "error" ? st.error : st.out || (st.status === "running" ? "виконується…" : "готово"))}</small></div><em>${st.ms != null ? st.ms + " мс" : ""}</em></div>`; }).join("") : '<div class="skn-desc">Запусти сценарій, щоб побачити кроки.</div>');
    html += `<div class="skn-sec">Останні запуски</div><div data-hist><div class="skn-desc">Завантажую…</div></div>`;
    pane.innerHTML = html;
    pane.onclick = (e) => { const f = e.target.closest("[data-focus]"); if (f) { S.sel = new Set([f.dataset.focus]); S.insp = f.dataset.focus; S.tab = "node"; renderNodes(); renderPane(); } const h = e.target.closest("[data-hist-i]"); if (h && S.history) { const r = S.history[+h.dataset.histI]; showHistory(r); } };
    if (S.cur.id) {
      try { S.history = await api(`/scenarios/${S.cur.id}/history`); } catch (_) { S.history = []; }
      const hh = $("[data-hist]", pane); if (!hh) return;
      hh.innerHTML = S.history.length ? S.history.map((r, i) => `<div class="skn-log ${r.ok ? "ok" : "err"}" data-hist-i="${i}"><i></i><div><b>${esc((r.at || "").replace("T", " "))} · ${esc({ manual: "вручну", chat: "з чату", schedule: "за розкладом", agent: "агент" }[r.trigger] || r.trigger)}</b><small>${esc(r.ok ? r.text || "готово" : r.error)}</small></div><em>${r.ms} мс</em></div>`).join("") : '<div class="skn-desc">Ще не запускався.</div>';
    } else { const hh = $("[data-hist]", pane); if (hh) hh.innerHTML = '<div class="skn-desc">Збережи сценарій — тут з\'явиться історія.</div>'; }
  }
  function showHistory(r) { S.status = {}; Object.entries(r.nodes || {}).forEach(([id, v]) => (S.status[id] = { status: v.status === "error" ? "error" : "ok", out: v.out, error: v.error, ms: v.ms })); S.finalText = r.ok ? r.text || "" : r.error; renderNodes(); renderPane(); }

  /* ---------------- діалоги ---------------- */
  function dialog(title, text, buttons) {
    return new Promise((res) => {
      const d = document.createElement("div"); d.className = "skn-dlg";
      d.innerHTML = `<div class="skn-card"><h4>${esc(title)}</h4><p>${esc(text)}</p><div class="bt">${buttons.map((b, i) => `<button class="skn-b${b.primary ? " p" : ""}${b.danger ? " d" : ""}" data-i="${i}">${esc(b.label)}</button>`).join("")}</div></div>`;
      document.body.append(d); d.addEventListener("click", (e) => { const b = e.target.closest("[data-i]"); if (b) { d.remove(); res(+b.dataset.i); } });
      d._close = (i) => { d.remove(); res(i); }; S.dlg = d;
    });
  }
  function banner(text, cls = "") { const b = q("[data-banner]"); foot(text, cls); b.textContent = text; b.className = "skn-banner on " + cls; clearTimeout(banner.t); if (cls !== "run") banner.t = setTimeout(() => b.classList.remove("on"), 9000); }

  /* ---------------- збереження ---------------- */
  function payload() { return { name: (S.cur.name || "").trim(), enabled: S.cur.enabled, nodes: S.cur.nodes, edges: S.cur.edges, triggers: S.cur.triggers, view: S.view }; }
  function askWhen() { // нова команда: назва, а потім фраза й розклад, щоб не шукати це по кнопках
    return new Promise((res) => {
      const d = document.createElement("div"); d.className = "skn-dlg";
      d.innerHTML = `<form class="skn-card skn-ask" autocomplete="off">
        <div data-s="1"><h4>Назва команди</h4><input name="n" maxlength="80" placeholder="Наприклад: ранкова рутина" value="${esc(S.cur.name === "Новий сценарій" ? "" : S.cur.name || "")}">
          <div class="bt"><button type="button" class="skn-b" data-x>Скасувати</button><button type="submit" class="skn-b p">Далі</button></div></div>
        <div data-s="2" hidden><h4>Коли запускати</h4><label>Фраза в чаті<input name="ph" maxlength="100" placeholder="почни ранок"></label>
          <label>Розклад<select name="m"><option value="">без розкладу</option><option value="daily">щодня</option><option value="once">один раз</option></select></label>
          <label data-d hidden>Дата<input type="date" name="d"></label><label data-t hidden>Час<input type="time" name="t" value="09:00"></label>
          <div class="bt"><button type="button" class="skn-b" data-back>Назад</button><button type="submit" class="skn-b p">Зберегти</button></div></div></form>`;
      document.body.append(d);
      const f = d.firstElementChild, el = f.elements, page = (n) => { $$("[data-s]", d).forEach((x) => (x.hidden = x.dataset.s !== String(n))); (n === 1 ? el.n : el.ph).focus(); return n; };
      let step = page(1);
      const end = (ok) => { d.remove(); res(ok); };
      el.m.onchange = () => { $("[data-d]", d).hidden = el.m.value !== "once"; $("[data-t]", d).hidden = !el.m.value; };
      d.addEventListener("click", (e) => { if (e.target.closest("[data-x]")) end(false); else if (e.target.closest("[data-back]")) step = page(1); });
      d.addEventListener("keydown", (e) => { e.stopPropagation(); if (e.key === "Escape") end(false); });
      f.onsubmit = (e) => {
        e.preventDefault();
        if (!el.n.value.trim()) return el.n.focus();
        if (step === 1) return (step = page(2));
        if (el.m.value === "once" && !el.d.value) return el.d.focus();
        S.cur.name = el.n.value.trim(); const ph = el.ph.value.trim(); if (ph) S.cur.triggers.phrases.push(ph);
        if (el.m.value === "daily") S.cur.triggers.schedule.push({ kind: "daily", time: el.t.value || "09:00", weekdays: [], from: "", to: "" });
        if (el.m.value === "once") S.cur.triggers.schedule.push({ kind: "once", at: el.d.value + "T" + (el.t.value || "09:00") });
        end(true);
      };
    });
  }
  async function save() {
    const T = S.cur.triggers;
    if (!S.cur.id && !T.phrases.length && !T.schedule.length && !(T.hotkeys || []).length && !S.cur.nodes.some((n) => n.type === "hotkey")) { if (!(await askWhen())) return false; paintTop(); renderPane(); }
    if (!(S.cur.name || "").trim()) { setStatus("Дай назву", "err"); q("[data-a=name]").focus(); return false; }
    try {
      setStatus("Зберігаю…");
      const saved = S.cur.id ? await api("/scenarios/" + S.cur.id, { method: "PUT", body: JSON.stringify(payload()) }) : await api("/scenarios", { method: "POST", body: JSON.stringify(payload()) });
      S.cur.id = saved.id; S.dirty = false; setStatus("Збережено", "ok"); return true;
    } catch (e) { setStatus(e.message || "Не збережено", "err"); banner("Не збережено: " + (e.message || "помилка"), "err"); return false; }
  }

  /* ---------------- запуск і живі статуси ---------------- */
  function setNodeStatus(id, st) {
    S.status[id] = { ...(S.status[id] || {}), ...st };
    const el = $(`.skn-node[data-id="${id}"]`, root); if (!el) return;
    const n = S.cur.nodes.find((x) => x.id === id); if (!n) return;
    el.classList.toggle("run", st.status === "running"); el.classList.toggle("err", st.status === "error");
    const nb = $("[data-nb]", el), bd = $("[data-bd]", el), s = S.status[id];
    if (nb) { nb.className = "skn-nb" + (s.status === "error" ? " e" : s.status === "ok" && s.out ? " o" : ""); nb.textContent = s.status === "error" ? s.error : s.status === "ok" && s.out ? "→ " + s.out : s.status === "running" ? "виконується…" : summary(n); }
    if (bd) bd.textContent = s.ms != null ? s.ms + " мс" : "";
    drawWires(); if (S.tab === "log") paneLog(q("[data-pane]"));
  }
  async function runNow() {
    S.status = {}; S.finalText = ""; renderNodes();
    const text = q("[data-a=input]").value;
    try {
      let r;
      if (S.cur.id && !S.dirty) r = await api(`/scenarios/${S.cur.id}/run`, { method: "POST", body: JSON.stringify({ text }) });
      else r = await api("/scenario-drafts/run", { method: "POST", body: JSON.stringify({ scenario: payload(), text }) });
      S.run = { id: r.run_id }; paintTopRun(); banner("Виконується…", "run");
      streamRun(r.run_id);
    } catch (e) { banner(e.message || "Не вдалося запустити", "err"); }
  }
  function paintTopRun() { paintTop(); }
  async function stopRun() { if (!S.run) return; try { await api(`/runs/${S.run.id}/cancel`, { method: "POST" }); } catch (_) {} }
  async function streamRun(runId) {
    const st = B().state; let final = "", failed = "";
    try {
      const res = await fetch(st.url + "/runs/" + runId + "/events", { headers: { Authorization: "Bearer " + st.token } });
      const reader = res.body.getReader(), dec = new TextDecoder(); let buf = "";
      for (;;) {
        const { value, done } = await reader.read(); if (done) break; buf += dec.decode(value, { stream: true });
        let i; while ((i = buf.indexOf("\n\n")) >= 0) {
          const chunk = buf.slice(0, i); buf = buf.slice(i + 2);
          const ev = /^event: (.+)$/m.exec(chunk), dt = /^data: (.+)$/m.exec(chunk); if (!ev) continue; let d = {}; try { d = JSON.parse(dt ? dt[1] : "{}"); } catch (_) {}
          if (ev[1] === "scenario.node") setNodeStatus(d.node, { status: d.status, out: d.out, error: d.error, ms: d.ms });
          else if (ev[1] === "approval.requested") askApproval(runId, d);
          else if (ev[1] === "message.completed") final = d.text || "";
          else if (ev[1] === "error") failed = d.message || "Помилка";
        }
      }
    } catch (e) { failed = failed || e.message; }
    S.run = null; paintTop(); S.finalText = failed || final;
    banner(failed || final || "Готово", failed ? "err" : "ok"); if (S.tab === "log") renderPane();
    const bad = S.cur.nodes.filter((n) => (S.status[n.id] || {}).status === "error"); if (bad.length) { S.sel = new Set([bad[0].id]); }
  }
  async function askApproval(runId, d) {
    const shown = Object.entries(d.args || {}).map(([k, v]) => `${k}: ${typeof v === "string" ? v : JSON.stringify(v)}`).join("\n").slice(0, 600);
    const ask = d.tool === "ask_user", q_ = ask ? String((d.args || {}).question || "") : shown;
    const i = await dialog(ask ? "Підтверди" : (d.label || "Дозвіл на дію"), q_ || "Дозволити цю дію?", [{ label: ask ? "Так, продовжуй" : "Дозволити", primary: true }, { label: ask ? "Ні" : "Відхилити", danger: true }]);
    try { await api(`/runs/${runId}/approvals/${encodeURIComponent(d.id)}`, { method: "POST", body: JSON.stringify({ approved: i === 0, remember: false }) }); } catch (_) {}
  }

  /* ---------------- відкриття / закриття ---------------- */
  async function open(sc) {
    build(); await loadCatalog();
    S.cur = sc ? clone(sc) : newScenario(); S.cur.triggers = S.cur.triggers || { phrases: [], schedule: [] }; S.cur.triggers.phrases = S.cur.triggers.phrases || []; S.cur.triggers.schedule = S.cur.triggers.schedule || []; S.cur.triggers.hotkeys = S.cur.triggers.hotkeys || [];
    S.sel = new Set(); S.selEdge = null; S.insp = null; S.cut = false; S.status = {}; S.finalText = ""; S.tab = "node"; S.dirty = !S.cur.id ? false : false; S.undo = []; S.redo = []; S.run = null; S.preview = [];
    S.nextN = 1 + Math.max(0, ...S.cur.nodes.map((n) => parseInt(String(n.id).replace(/\D/g, "")) || 0)); S.nextE = 1 + Math.max(0, ...S.cur.edges.map((e) => parseInt(String(e.id).replace(/\D/g, "")) || 0));
    root.classList.add("on"); S.undo.push(snapshot()); requestAnimationFrame(() => palApply(palState()));
    if (!S.list.length) { try { S.list = await api("/scenarios"); } catch (_) {} }
    setCut(false); renderPalette(); renderNodes(); renderPane(); paintTop(); setStatus(S.cur.id ? "Збережено" : "Новий сценарій");
    const v = S.cur.view; if (v && v.k) { S.view = { x: v.x || 0, y: v.y || 0, k: v.k }; applyView(); drawWires(); } else requestAnimationFrame(() => fit());
    requestAnimationFrame(() => { drawWires(); drawMini(); });
  }
  async function close() {
    if (S.dirty) {
      const i = await dialog("Зберегти зміни?", "У сценарії є незбережені зміни.", [{ label: "Зберегти", primary: true }, { label: "Не зберігати", danger: true }, { label: "Скасувати" }]);
      if (i === 2) return; if (i === 0 && !(await save())) return;
    }
    if (S.run) stopRun();
    root.classList.remove("on"); closePop(); refreshLists();
  }

  /* ---------------- список сценаріїв у вкладці «Команди» ---------------- */
  const WDN = ["пн", "вт", "ср", "чт", "пт", "сб", "нд"], fmtDays = (d) => (!d || !d.length ? "щодня" : d.length === 5 && d.join() === "0,1,2,3,4" ? "будні" : d.length === 2 && d.join() === "5,6" ? "вихідні" : d.map((i) => WDN[i]).join(", "));
  function ruleText(r) {
    const rg = r.from || r.to ? ` (${r.from ? "з " + r.from.slice(5).split("-").reverse().join(".") : ""}${r.to ? " по " + r.to.slice(5).split("-").reverse().join(".") : ""})` : "";
    if (r.kind === "daily") return `${fmtDays(r.weekdays)} о ${r.time}${rg}`;
    if (r.kind === "slots") return r.slots.map((s) => `${fmtDays(s.weekdays)} о ${s.time}`).join(" · ") + rg;
    if (r.kind === "interval") return `кожні ${r.every} ${r.unit === "hour" ? "год" : "хв"} (${r.start}–${r.end}${r.weekdays && r.weekdays.length ? ", " + fmtDays(r.weekdays) : ""})${rg}`;
    return "одноразово " + String(r.at || "").replace("T", " ");
  }
  const trigText = (sc) => { const t = sc.triggers || {}, p = []; if ((t.hotkeys || []).length) p.push("⌨ " + t.hotkeys.join(", ")); if ((t.phrases || []).length) p.push(t.phrases.map((x) => "«" + x + "»").join(", ")); (t.schedule || []).forEach((r) => p.push(ruleText(r))); return p.join(" · ") || "лише вручну"; };
  const TEMPLATES = [
    { name: "Порожній сценарій", build: () => newScenario() },
    { name: "Сповіщення щодня о 9:00", build: () => ({ ...newScenario("Щоденне нагадування"), nodes: [{ id: "n1", type: "start", name: "", x: 60, y: 100, params: {} }, { id: "n2", type: "notify", name: "", x: 340, y: 100, params: { title: "Доброго ранку", text: "Сьогодні {{now.weekday}}, {{now.date}}", kind: "info" } }], edges: [{ id: "e1", from: "n1", port: "out", to: "n2" }], triggers: { phrases: ["нагадай мені"], schedule: [{ kind: "daily", time: "09:00", weekdays: [0, 1, 2, 3, 4], from: "", to: "" }] } }) },
    { name: "Для кожного елемента списку", build: () => ({ ...newScenario("Список"), nodes: [{ id: "n1", type: "start", name: "", x: 60, y: 120, params: {} }, { id: "n2", type: "foreach", name: "", x: 330, y: 120, params: { items: "яблука\nхліб\nмолоко" } }, { id: "n3", type: "notify", name: "", x: 620, y: 40, params: { title: "Купити", text: "{{index}}. {{item}}", kind: "info" } }, { id: "n4", type: "result", name: "", x: 620, y: 220, params: { text: "Список пройдено" } }], edges: [{ id: "e1", from: "n1", port: "out", to: "n2" }, { id: "e2", from: "n2", port: "body", to: "n3" }, { id: "e3", from: "n2", port: "done", to: "n4" }], triggers: { phrases: [], schedule: [] } }) },
  ];
  async function newFromTemplate() {
    if (!CAT) { try { await loadCatalog(); } catch (_) {} }
    const i = await (async () => { build(); return dialog("Новий сценарій", "Почни з порожнього або з прикладу:", [...TEMPLATES.map((t, k) => ({ label: t.name, primary: k === 0 })), { label: "Скасувати" }]); })();
    if (i >= TEMPLATES.length) return; open(TEMPLATES[i].build());
  }
  async function refreshLists() { $$("[data-scenlist]").forEach(mountList); }
  const newHotkeyScenario = () => { const act = DEFS["tool:open_app"] ? { type: "tool:open_app", params: { query: "" } } : { type: "notify", params: { title: "Хоткей", text: "Спрацював", kind: "info" } };
    return { ...newScenario("Новий хоткей"), nodes: [{ id: "n1", type: "hotkey", name: "", x: 80, y: 120, params: { keys: "ctrl+alt+1" } }, { id: "n2", name: "", x: 360, y: 120, ...act }], edges: [{ id: "e1", from: "n1", port: "out", to: "n2" }] }; };
  async function mountList(host) {
    host.dataset.m = "1"; const hk = host.hasAttribute("data-hk");
    let list = []; try { list = await api("/scenarios"); S.list = list; } catch (e) { host.innerHTML = `<div class="skl-e">Сценарії недоступні: ${esc(e.message)}</div>`; return; }
    if (hk) list = list.filter((s) => ((s.triggers || {}).hotkeys || []).length);
    host.innerHTML = (hk ? `<div class="skl-h"><h4>Хоткеї <small style="color:var(--mut);font-weight:400">· сценарії, що запускаються клавішами по всьому Windows</small></h4><button class="btnS" data-new>+ Додати</button></div>` : `<div class="skl-h"><h4>Сценарії <small style="color:var(--mut);font-weight:400">· безкоштовні, без моделі</small></h4><button class="btnS" data-new>+ Новий</button></div>`) +
      (list.length ? list.map((s) => { const lr = s.last_run; return `<div class="skl-c" data-sid="${esc(s.id)}"><button class="skl-sw${s.enabled ? " on" : ""}" data-toggle title="Увімкнути/вимкнути тригери"></button><span class="dot ${s.running ? "run" : lr ? (lr.ok ? "ok" : "err") : ""}"></span><span class="ci"><b>${esc(s.name)}</b><small>${esc(trigText(s))} · ${(s.nodes || []).length} вузлів${lr ? " · " + (lr.ok ? "ок" : /СТОП|ЗУПИНЕНО/i.test(lr.error || "") ? "зупинено" : `<span title="${esc(lr.error || "")}" style="color:#ec937c">помилка: ${esc(String(lr.error || "невідома").slice(0, 60))}</span>`) : ""}</small></span><button class="skl-b" data-run title="Запустити">${ico("play", 14)}</button><button class="skl-b" data-del title="Видалити">${ico("stop", 14).replace("M6 6h12v12H6z", "M6 7h12M9 7V5h6v2M7 7l1 13h8l1-13")}</button></div>`; }).join("") : (hk ? `<div class="skl-e"><b style="display:block;color:var(--ink);margin-bottom:4px">Хоткеїв ще немає</b>Натисни «+ Додати»: обери клавіші (напр. Ctrl+Alt+1) і що вони роблять.</div>` : `<div class="skl-e"><b style="display:block;color:var(--ink);margin-bottom:4px">Сценаріїв ще немає</b>Зроби перший: вузли, що виконуються без моделі — за фразою в чаті чи за розкладом.</div>`));
    if (!hk && window.SkSentence) window.SkSentence.mount(host, () => mountList(host));
    host.onclick = async (e) => {
      if (e.target.closest("[data-new]")) { if (hk) { await loadCatalog(); return open(newHotkeyScenario()); } return newFromTemplate(); }
      const card = e.target.closest("[data-sid]"); if (!card) return; const sid = card.dataset.sid, sc = list.find((x) => x.id === sid);
      if (e.target.closest("[data-toggle]")) { try { await api("/scenarios/" + sid, { method: "PATCH", body: JSON.stringify({ enabled: !sc.enabled }) }); } catch (er) { toast(er.message); } return mountList(host); }
      if (e.target.closest("[data-run]")) { try { await api(`/scenarios/${sid}/run`, { method: "POST", body: JSON.stringify({ text: "" }) }); toast("Запущено: " + sc.name); setTimeout(() => mountList(host), 1500); } catch (er) { toast(er.message); } return; }
      if (e.target.closest("[data-del]")) { const b = e.target.closest("[data-del]"); if (!b.dataset.arm) { b.dataset.arm = "1"; b.style.borderColor = "#e8836f"; b.title = "Натисни ще раз"; setTimeout(() => { delete b.dataset.arm; b.style.borderColor = ""; }, 2500); return; } try { await api("/scenarios/" + sid, { method: "DELETE" }); } catch (er) { toast(er.message); } return mountList(host); }
      open(sc);
    };
  }

  /* ---------------- вбудування у застосунок ---------------- */
  function hook() {
    const origOpen = window.openNodeEditor;
    // старий редактор (skynet-nodes.html) прибрано: хоткеї теж робляться новим редактором
    window.openNodeEditor = async function (kind) { if (kind === "hotkey") { await loadCatalog(); return open(newHotkeyScenario()); } return open(); };
    if (typeof window.cmdsHtml === "function") {
      const orig = window.cmdsHtml;
      window.cmdsHtml = function () {
        const html = orig.apply(this, arguments);
        return html.replace(/(<div id="cpane-cmd"[^>]*>)[\s\S]*?(<\/div><div id="cpane-hotkey")/, '$1<div data-scenlist></div>$2')
          .replace(/(<div id="cpane-hotkey"[^>]*>)[\s\S]*$/, '$1<div data-scenlist data-hk></div></div>');
      };
    }
    if (typeof window.wireCmdTab === "function") {
      const orig = window.wireCmdTab;
      window.wireCmdTab = function (body) { const r = orig.apply(this, arguments); try { $$("[data-scenlist]", body).forEach(mountList); } catch (_) {} return r; };
    }
  }
  hook();
  window.SkNodes = { open, close, refresh: refreshLists, get state() { return S; }, labels: TOOL_UA };
})();
