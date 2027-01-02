// Налаштування без зайвих слів: лише справжні перемикачі, кожен робить те, що написано.
// - описи під заголовками сховані в підказку (наведи на заголовок);
// - «Доступ» зібрано наново зі справжніх частин: самостійність, теки, «завжди питає», дозволи інструментів;
// - макети, що нічого не зберігали (пам'ять-перемикач, «дані агента», способи і фрази підтвердження), прибрано;
// - «Пам'ять»: що агент пам'ятає про тебе, і кнопка «забути»;
// - «Інтерфейс»: легкий режим (без розмиття) для слабкого ПК.
(() => {
  const css = document.createElement("style");
  css.textContent = `
/* менше слів: опис картки — у підказці заголовка */
html body .win .body div#spane-agent section.agent-block > p, html body .win .body div#spane-agent section.agent-block > .agent-note,
html body div#spane-agent > section.sg, html body div#spane-access > section.sg, html body div#spane-voice section.voice-card > p,
html body div#spane-voice .voice-study > p, html body .skc-card > p { display: none !important; }
#spane-agent .agent-block > h3[title], #spane-voice .voice-card > h3[title] { cursor: help; }
/* картки без дірок: дві колонки, кожна картка — під попередньою */
html body .win .body .set-page div#spane-agent div.agent-grid { display: block !important; column-count: 2 !important; column-gap: 16px; }
html body .win .body .set-page div#spane-agent div.agent-grid > section { break-inside: avoid; display: block; width: 100%; box-sizing: border-box; margin: 0 0 16px !important; }
@media (max-width: 980px) { #spane-agent .agent-grid, .skc-grid { column-count: 1; } }
/* макети без збереження */
html body .win .body .set-page div#spane-agent section.agent-memory:not(.skc-real), html body .win .body .set-page div#spane-agent section.agent-storage,
html body .win .body .set-page div#spane-access > div.access-study { display: none !important; }
html body .win .body .set-page div#spane-access > div.skc-access { display: block !important; }
/* новий «Доступ» */
.skc-access h2 { margin: 0 0 16px; font-size: 26px; font-weight: 600; }
.skc-grid { column-count: 2; column-gap: 16px; }
.skc-card { break-inside: avoid; display: block; margin: 0 0 16px; padding: 18px 20px; border: 1px solid var(--line); border-radius: 18px;
  background: color-mix(in srgb, var(--ink) 3%, transparent); box-sizing: border-box; }
.skc-card h3 { margin: 0 0 12px; font-size: 15px; font-weight: 600; }
.skc-row { display: flex; align-items: center; gap: 12px; padding: 9px 0; border-top: 1px solid var(--line); }
.skc-row:first-of-type { border-top: 0; }
.skc-row .n { flex: 1; min-width: 0; font-size: 14px; }
.skc-row .n small { display: block; color: var(--mut); font-size: 11.5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.skc-sw { width: 40px; height: 22px; border-radius: 99px; border: 1px solid var(--line); background: color-mix(in srgb, var(--ink) 10%, transparent);
  position: relative; cursor: pointer; flex: none; padding: 0; }
.skc-sw::after { content: ""; position: absolute; top: 2px; left: 2px; width: 16px; height: 16px; border-radius: 50%; background: var(--mut); transition: left .15s, background .15s; }
.skc-sw[aria-pressed="true"] { background: color-mix(in srgb, var(--acc) 45%, transparent); }
.skc-sw[aria-pressed="true"]::after { left: 20px; background: var(--acc); }
.skc-ic { width: 26px; text-align: center; font-size: 16px; flex: none; }
.skc-tag { font-size: 12px; color: #e8b86f; white-space: nowrap; }
.skc-msg { font-size: 12px; color: var(--mut); margin-top: 8px; min-height: 1em; } .skc-msg.err { color: #e8836f; }
.skc-x { border: 1px solid var(--line); background: transparent; color: var(--mut); border-radius: 8px; padding: 3px 9px; cursor: pointer; font: inherit; font-size: 12px; }
.skc-x:hover { color: var(--ink); border-color: var(--acc); }
.skc-list { max-height: 280px; overflow: auto; scrollbar-width: thin; }
.skc-empty { color: var(--mut); font-size: 13px; }
`;
  document.head.append(css);

  const api = (p, o) => window.SkBackend.api(p, o);
  const esc = (x) => String(x).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const titleOf = (sec) => (sec.querySelector(":scope > h3")?.textContent || "").trim();

  // опис → підказка заголовка
  function hints(root) {
    root.querySelectorAll(".agent-block, .voice-card").forEach((sec) => {
      const h = sec.querySelector(":scope > h3"), p = sec.querySelector(":scope > p, :scope > .agent-note");
      if (h && p && !h.title) h.title = p.textContent.trim();
    });
  }

  // ---------- «Доступ» ----------
  const ALWAYS = [["💳", "Оплата й покупки"], ["✉️", "Повідомлення й листи людям"], ["🗑", "Видалення файлів"],
    ["⚙️", "Системні команди"], ["🔒", "Паролі, картки, коди з SMS", "ніколи не вводить"]];

  async function foldersCard(card) {
    const box = card.querySelector("[data-folders]"), msg = card.querySelector(".skc-msg");
    let st;
    try { st = await api("/agent/folders"); } catch (e) { box.innerHTML = `<div class="skc-empty">${esc(e.message)}</div>`; return; }
    box.innerHTML = st.folders.map((f, i) => `<div class="skc-row"><span class="skc-ic">📁</span><div class="n">${esc(f.name)}<small title="${esc(f.path)}">${esc(f.path)}</small></div>
      <button class="skc-sw" data-i="${i}" aria-pressed="${f.on}" aria-label="${esc(f.name)}"></button></div>`).join("");
    box.onclick = async (e) => {
      const b = e.target.closest(".skc-sw"); if (!b) return;
      const on = st.folders.map((f, i) => (i === +b.dataset.i ? !f.on : f.on));
      const paths = st.folders.filter((_, i) => on[i]).map((f) => f.path);
      msg.className = "skc-msg"; msg.textContent = "";
      try { await api("/agent/folders", { method: "PUT", body: JSON.stringify({ paths }) }); foldersCard(card); }
      catch (err) { msg.className = "skc-msg err"; msg.textContent = err.message; }
    };
  }

  function buildAccess(pane) {
    if (pane.querySelector(".skc-access")) return pane.querySelector(".skc-access");
    const root = document.createElement("div"); root.className = "skc-access";
    root.innerHTML = `<h2>Доступ</h2><div class="skc-grid">
      <section class="skc-card" data-slot="modes"><h3>Самостійність</h3></section>
      <section class="skc-card"><h3>Теки для файлів</h3><div data-folders></div><div class="skc-msg"></div></section>
      <section class="skc-card"><h3>Завжди питає дозволу</h3>${ALWAYS.map(([ic, n, tag]) => `<div class="skc-row"><span class="skc-ic">${ic}</span><div class="n">${n}</div><span class="skc-tag">${tag || "завжди"}</span></div>`).join("")}</section>
      <section class="skc-card" data-slot="tools"><h3>Дозволи інструментів</h3></section>
    </div>`;
    pane.append(root);
    foldersCard(root.querySelector("[data-folders]").closest(".skc-card"));
    return root;
  }

  // справжні картки з «Агента» (режим дозволів, правила інструментів) переїжджають у «Доступ»
  function moveReal(access) {
    const grid = document.querySelector("#spane-agent .agent-grid"); if (!grid) return;
    grid.querySelectorAll(":scope > .sk-ag").forEach((sec) => {
      const t = titleOf(sec);
      if (/^Голос агента/i.test(t)) { sec.style.display = "none"; return; } // те саме є на сторінці «Голос»
      const slot = /самостійно/i.test(t) ? "modes" : /^Інструменти агента/i.test(t) ? "tools" : "";
      if (!slot) return;
      const dest = access.querySelector(`[data-slot="${slot}"]`); if (!dest) return;
      // уся картка переїжджає (її код далі оновлює саме її), лише з коротшим заголовком
      const h = sec.querySelector(":scope > h3"); if (h) h.textContent = slot === "modes" ? "Самостійність" : "Дозволи інструментів";
      sec.className = "skc-card sk-ag"; sec.dataset.slot = slot; dest.replaceWith(sec);
    });
  }

  // ---------- «Пам'ять» у «Агенті» ----------
  async function memoryCard(card) {
    const box = card.querySelector("[data-mem]");
    let list;
    try { list = await api("/agent/memory"); } catch (e) { box.innerHTML = `<div class="skc-empty">${esc(e.message)}</div>`; return; }
    box.innerHTML = list.length ? `<div class="skc-list">${list.map((f) => `<div class="skc-row"><div class="n">${esc(f.text)}</div><button class="skc-x" data-forget="${f.id}">Забути</button></div>`).join("")}</div>`
      : '<div class="skc-empty">Поки нічого. Скажи: «запам\'ятай, що…»</div>';
    box.onclick = async (e) => {
      const b = e.target.closest("[data-forget]"); if (!b) return;
      b.disabled = true;
      try { await api("/agent/memory/" + b.dataset.forget, { method: "DELETE" }); } catch (_) {}
      memoryCard(card);
    };
  }
  function addMemory() {
    const grid = document.querySelector("#spane-agent .agent-grid"); if (!grid || grid.querySelector(".skc-real")) return;
    const sec = document.createElement("section"); sec.className = "agent-block agent-memory skc-real";
    sec.innerHTML = "<h3>Що агент пам'ятає</h3><div data-mem></div>";
    const after = grid.querySelector(".agent-behavior");
    if (after) after.after(sec); else grid.append(sec);
    memoryCard(sec);
  }

  // ---------- «Інтерфейс»: легкий режим ----------
  function addLite() {
    const pane = document.getElementById("spane-iface"); if (!pane || pane.querySelector("[data-skc-lite]") || !window.SkPerf) return;
    const sec = document.createElement("section"); sec.className = "skc-card"; sec.dataset.skcLite = "1"; sec.style.marginTop = "16px";
    sec.innerHTML = `<h3>Швидкодія</h3><div class="skc-row"><div class="n">Легкий режим<small>Без розмиття й анімацій фону: для слабкого ПК</small></div><button class="skc-sw" aria-pressed="${window.SkPerf.lite()}"></button></div>`;
    sec.querySelector(".skc-sw").onclick = (e) => { e.currentTarget.setAttribute("aria-pressed", String(window.SkPerf.lite(!window.SkPerf.lite()))); };
    (pane.querySelector(".iface-study, .sg:last-of-type") || pane).append(sec);
  }

  function tidy() {
    const agent = document.getElementById("spane-agent"), access = document.getElementById("spane-access");
    if (!agent && !access) return;
    if (agent) { hints(agent); addMemory(); }
    const voice = document.getElementById("spane-voice"); if (voice) hints(voice);
    if (access) moveReal(buildAccess(access));
    addLite();
    // зрозумілі назви вкладок
    const rename = { pet: "Улюбленець", binds: "Клавіші" };
    document.querySelectorAll("button[data-st]").forEach((b) => {
      const want = rename[b.dataset.st]; if (!want) return;
      const tn = [...b.childNodes].reverse().find((n) => n.nodeType === 3 && n.textContent.trim());
      if (tn && tn.textContent.trim() !== want) tn.textContent = want;
    });
  }
  let t = 0;
  new MutationObserver(() => { if (!t) t = requestAnimationFrame(() => { t = 0; try { tidy(); } catch (e) { console.warn("settings tidy", e); } }); })
    .observe(document.body, { childList: true, subtree: true });
  window.SkSettingsClean = { tidy };
})();
