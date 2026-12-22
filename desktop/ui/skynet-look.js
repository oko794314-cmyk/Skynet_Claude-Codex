/* Головна за макетом: швидкі програми замість підказок і привітання маскота. Лише справжні дані. */
(function () {
  "use strict";
  if (!document.getElementById("home")) return;
  const home = document.getElementById("home"), quick = document.getElementById("quick");
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const api = (p, o) => window.SkBackend.api(p, o);
  const say = (m) => { try { toast(m); } catch (_) {} };

  const hour = () => { const h = new Date().getHours(); document.body.dataset.hour = h >= 5 && h < 11 ? "morning" : h >= 20 || h < 5 ? "evening" : "day"; };
  hour(); setInterval(hour, 60000);

  // значки для знайомих програм, решта — перша літера назви
  const P = (d) => `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
  const KNOWN = [
    [/^(google )?chrome$|firefox|edge|opera/i, P('<circle cx="12" cy="12" r="10"/><path d="M2 12h20M12 2a15 15 0 0 1 0 20 15 15 0 0 1 0-20"/>')],
    [/counter|cs2|^steam$/i, P('<path d="M6 11h4M8 9v4M15 12h.01M18 10h.01M17 5H7a4 4 0 0 0-4 3.6L2 16a3 3 0 0 0 5.4 2l1.4-1.6h6.4l1.4 1.6A3 3 0 0 0 22 16l-1-7.4A4 4 0 0 0 17 5z"/>')],
    [/blender/i, P('<path d="M21 16V8a2 2 0 0 0-1-1.7l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.7l7 4a2 2 0 0 0 2 0l7-4a2 2 0 0 0 1-1.7zM3.3 7L12 12l8.7-5M12 22V12"/>')],
    [/telegram/i, P('<path d="M22 2L11 13M22 2l-7 20-4-9-9-4z"/>')],
    [/visual studio code|^vs ?code/i, P('<path d="M16 18l6-6-6-6M8 6l-6 6 6 6"/>')],
  ];
  const WISH = [/^google chrome$/i, /counter-strike 2|^steam$/i, /^blender/i, /^telegram/i, /visual studio code/i];
  const mark = (name) => { const k = KNOWN.find(([re]) => re.test(name)); return k ? k[1] : esc(name.replace(/[^\p{L}\p{N}]/gu, "").charAt(0).toUpperCase() || "?"); };
  const short = (n) => n.replace(/^(Google|Microsoft|Mozilla) /, "").replace(/Visual Studio Code/, "VS Code").replace(/Telegram Desktop/, "Telegram").replace(/Counter-Strike 2/, "CS2");

  let catalog = null;
  const load = () => catalog ? Promise.resolve(catalog) : api("/system/apps").then((l) => (catalog = l));
  const pins = () => Array.isArray(ST.pins) ? ST.pins : WISH.map((re) => (catalog || []).find((a) => re.test(a.name))).filter(Boolean).map((a) => a.name);

  function paintApps() {
    quick.className = "quick lk-apps";
    quick.innerHTML = pins().slice(0, 7).map((n) => `<button class="lk-app" data-app="${esc(n)}" title="${esc(n)}"><i>${mark(n)}</i><span>${esc(short(n))}</span></button>`).join("") +
      `<button class="lk-app add" data-pick title="Обрати програми"><i>+</i><span>Обрати</span></button>`;
  }
  quick.addEventListener("click", async (e) => {
    const b = e.target.closest(".lk-app"); if (!b) return;
    e.stopPropagation();
    if ("pick" in b.dataset) return picker();
    const a = (catalog || []).find((x) => x.name === b.dataset.app);
    if (!a) return say("Програму не знайдено: " + b.dataset.app);
    b.classList.add("busy");
    try { await api(`/system/apps/${encodeURIComponent(a.id)}/launch`, { method: "POST" }); say("Відкриваю: " + short(a.name)); }
    catch (er) { say(er.message); }
    b.classList.remove("busy");
  }, true);

  function picker() {
    const box = document.createElement("div"); box.className = "lk-pick";
    box.innerHTML = `<div role="dialog" aria-label="Швидкі програми"><h3>Швидкі програми<small></small></h3><input placeholder="Знайти програму" aria-label="Знайти програму"><ul></ul><button class="done">Готово</button></div>`;
    document.body.appendChild(box);
    const input = box.querySelector("input"), ul = box.querySelector("ul");
    let sel = pins().slice(0, 7);
    const draw = () => {
      const q = input.value.trim().toLowerCase();
      const list = [...new Set((catalog || []).map((a) => a.name))].filter((n) => !q || n.toLowerCase().includes(q))
        .sort((a, b) => (sel.includes(b) - sel.includes(a)) || a.localeCompare(b, "uk")).slice(0, 80);
      box.querySelector("small").textContent = `${sel.length} з 7`;
      ul.innerHTML = list.map((n) => `<li><button aria-pressed="${sel.includes(n)}" data-n="${esc(n)}">${esc(n)}</button></li>`).join("") || `<li style="color:var(--mut);padding:10px">Нічого не знайшлося</li>`;
    };
    const close = () => { box.remove(); removeEventListener("keydown", esc_, true); };
    const esc_ = (e) => { if (e.key === "Escape") { e.stopPropagation(); close(); } };
    addEventListener("keydown", esc_, true);
    input.oninput = draw;
    box.onclick = (e) => {
      if (e.target === box || e.target.closest(".done")) return close();
      const b = e.target.closest("[data-n]"); if (!b) return;
      const n = b.dataset.n;
      if (sel.includes(n)) sel = sel.filter((x) => x !== n);
      else if (sel.length >= 7) return say("Не більше семи");
      else sel.push(n);
      ST.pins = sel; save(); paintApps();
      const top = ul.scrollTop; draw(); ul.scrollTop = top;
    };
    draw(); input.focus();
    load().then(draw).catch((e) => say(e.message));
  }

  async function greet() {
    if (ST.greet === false || sessionStorage.getItem("sk-greeted") || innerHeight < 760) return;
    let list = [];
    try { list = (await api("/scenarios")).filter((s) => s.enabled).slice(0, 3); } catch (_) { return; }
    sessionStorage.setItem("sk-greeted", "1");
    const h = new Date().getHours(), hi = h >= 5 && h < 12 ? "Доброго ранку" : h >= 18 || h < 5 ? "Доброго вечора" : "З поверненням";
    const el = document.createElement("div"); el.className = "lk-hi";
    el.innerHTML = `<img src="look/mascot.png" alt=""><div><b>${hi}. Чим займемось?</b><nav>${list.map((s) => `<button data-run="${esc(s.id)}">${esc(s.name)}</button>`).join("")}<button data-chat>Просто написати</button></nav></div><button class="x" title="Закрити" aria-label="Закрити">×</button>`;
    home.appendChild(el); document.body.classList.add("lk-greet");
    const close = () => { el.classList.add("out"); document.body.classList.remove("lk-greet"); setTimeout(() => el.remove(), 220); };
    el.addEventListener("click", async (e) => {
      const run = e.target.closest("[data-run]");
      if (run) {
        close();
        try { await api(`/scenarios/${run.dataset.run}/run`, { method: "POST", body: JSON.stringify({ text: "" }) }); say("Запущено: " + run.textContent); }
        catch (er) { say(er.message); }
      } else if (e.target.closest("[data-chat]")) { close(); document.getElementById("ask").focus(); }
      else if (e.target.closest(".x")) close();
    });
    setTimeout(() => { if (el.isConnected && !el.matches(":hover")) close(); }, 30000);
  }

  // редактор: часті блоки кнопками внизу; повний список відкривається лише за потреби
  const BLOCKS = ["tool:open_app", "tool:open_url", "tool:set_volume", "tool:media_control", "wait", "notify", "confirm", "tool:press_keys"];
  function blockBar() {
    const root = document.getElementById("skNodes"), cv = root && root.querySelector("[data-cv]");
    if (!cv) return;
    const sc = window.SkNodes && SkNodes.state.cur;
    const wants = !!sc && JSON.stringify(sc.nodes).includes("{{input");
    if (root.classList.contains("uses-input") !== wants) root.classList.toggle("uses-input", wants);
    if (cv.querySelector(".lk-bar") || !root.querySelector(".skn-it")) return;
    const bar = document.createElement("div"); bar.className = "lk-bar";
    BLOCKS.forEach((type) => {
      const src = root.querySelector(`.skn-it[data-add="${type}"]`); if (!src) return;
      const b = document.createElement("button");
      b.dataset.add = type; b.draggable = true; b.title = src.textContent; b.setAttribute("aria-label", src.textContent);
      b.style.color = "var(--ink)"; b.appendChild(src.querySelector("svg").cloneNode(true)); bar.appendChild(b);
    });
    const all = document.createElement("button"); all.className = "all"; all.title = "Усі блоки"; all.setAttribute("aria-label", "Усі блоки"); all.textContent = "+";
    all.onclick = (e) => { e.stopPropagation(); root.querySelector('[data-a="pal"]').click(); };
    bar.appendChild(all); bar.addEventListener("pointerdown", (e) => e.stopPropagation()); cv.appendChild(bar);
    const pal = root.querySelector("[data-palwin]");
    if (!sessionStorage.getItem("sk-pal") && pal && getComputedStyle(pal).display !== "none") { sessionStorage.setItem("sk-pal", "1"); root.querySelector('[data-a="pal"]').click(); }
  }
  new MutationObserver(() => { if (document.querySelector("#skNodes.on")) blockBar(); }).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["class"] });

  paintApps();
  const start = (n) => {
    if (!window.SkBackend || !window.SkBackend.api) return n > 0 && setTimeout(() => start(n - 1), 300);
    load().then(paintApps).catch(() => n > 0 && setTimeout(() => start(n - 1), 700));
    greet();
  };
  start(20);
})();
