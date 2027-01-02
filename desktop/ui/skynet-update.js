/* Оновлення прямо у вікні: backend перевіряє GitHub (git fetch), у швидкому доступі з'являється кнопка,
   «Встановити» тягне зміни, перезапускає лише backend і перезавантажує інтерфейс — застосунок не закривається. */
(() => {
  "use strict";
  const state = { available: false, supported: false, busy: false, msg: "", err: "", info: null, restarting: false };
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const api = (p, o) => (window.SkBackend ? window.SkBackend.api(p, o) : Promise.reject(new Error("Backend недоступний")));

  const corner = document.createElement("button");
  corner.id = "skUpd"; corner.setAttribute("aria-label", "Є оновлення"); corner.title = "Є оновлення";
  corner.innerHTML = '<svg viewBox="0 0 24 24"><path d="M12 3v12m0 0-4.5-4.5M12 15l4.5-4.5M5 20h14"/></svg>';
  document.body.append(corner);
  corner.addEventListener("click", () => { if (window.SkRail) window.SkRail.open("update"); });
  function repaint() { corner.classList.toggle("on", !!(state.available || state.busy)); if (window.SkRail) { window.SkRail.redraw(); window.SkRail.refill(); if (window.SkRail.iface) window.SkRail.iface(); } }

  async function check(force) {
    try {
      const i = await api("/system/update" + (force ? "?force=true" : ""));
      state.info = i; state.supported = !!i.supported;
      const was = state.available;
      state.available = !!i.available;
      state.err = i.error || "";
      if (force && !i.available && !i.error) state.msg = "У тебе остання версія";
      if (was !== state.available || force) repaint();
    } catch (_) { /* backend ще стартує — спробуємо наступного разу */ }
  }

  async function waitBackend() {
    await new Promise((r) => setTimeout(r, 1800)); // старий процес встигає завершитись
    for (let i = 0; i < 60; i++) {
      try { const r = await fetch(window.SkBackend.state.url + "/health", { headers: { Authorization: "Bearer " + window.SkBackend.state.token } }); if (r.ok) return true; } catch (_) {}
      await new Promise((r) => setTimeout(r, 700));
    }
    return false;
  }

  async function install() {
    if (state.busy) return;
    state.busy = true; state.err = ""; state.msg = "Завантажую оновлення…"; repaint();
    try {
      const r = await api("/system/update/install", { method: "POST" });
      state.msg = r.message || "Оновлено";
      if (r.restarting) { state.restarting = true; repaint(); await waitBackend(); }
      state.available = false;
      if (r.installed && !r.needs_rebuild && /^\/ui\//.test(location.pathname)) { state.msg = "Готово, перезавантажую…"; repaint(); setTimeout(() => location.reload(), 350); return; }
      if (r.installed && !/^\/ui\//.test(location.pathname)) state.msg += " Інтерфейс цього вікна вбудований у застосунок — перезапусти його один раз (далі оновлення діятимуть без цього).";
    } catch (e) { state.err = e.message || "Не вдалося оновити"; }
    state.busy = false; repaint();
  }

  function html() {
    const i = state.info || {};
    const head = '<div class="sk-h"><b>Оновлення</b></div>';
    if (state.busy || state.restarting) return head + `<div class="sk-upd"><div class="sk-upd-bar"><i></i></div><p>${esc(state.msg || "Оновлюю…")}</p></div>`;
    if (state.err) return head + `<div class="sk-upd"><p class="err">${esc(state.err)}</p><button class="sk-mini" data-upd="check">Перевірити ще раз</button></div>`;
    if (!state.available) return head + `<div class="sk-upd"><p>${esc(state.msg || "Нових оновлень немає")}</p><button class="sk-mini" data-upd="check">Перевірити</button></div>`;
    const list = (i.commits || []).map((c) => `<li>${esc(c.replace(/^[0-9a-f]{7,} /, ""))}</li>`).join("");
    return head + `<div class="sk-upd"><p><b>Нових змін: ${i.behind}</b> · ${i.switch ? "гілку злито, перейду на <b>main</b>" : "гілка " + esc(i.branch || "")}</p><ul>${list}</ul>${i.needs_rebuild ? '<p class="hint">Є зміни оболонки — після встановлення запусти run-skynet.bat.</p>' : ""}${(i.dirty || []).length ? '<p class="err">Є локальні зміни у файлах — спершу збережи їх.</p>' : ""}<button class="sk-mini on" data-upd="install">Встановити</button></div>`;
  }

  window.SkUpdate = { state, check, install, html };
  setTimeout(() => check(false), 20000);
  setInterval(() => check(false), 15 * 60e3);
})();
