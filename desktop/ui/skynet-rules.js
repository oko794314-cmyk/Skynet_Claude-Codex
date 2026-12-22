/* Три прості правила під реченням. Працюють, поки вікно Скайнета запущене (згорнуте теж рахується). */
(() => {
  "use strict";
  const RULES = [
    ["plan", "О 8:00 покажи план дня", "M12 3v3M5 8l2 2M19 8l-2 2M3 17h18M7 17a5 5 0 0 1 10 0"],
    ["battery", "Заряд нижче 20, нагадай про зарядку", "M3 8h15v8H3zM21 11v2M6 11v2"],
    ["download", "Файл докачався, скажи мені", "M12 4v10M8 10l4 4 4-4M5 19h14"],
  ];
  const state = () => ST.rules || (ST.rules = {});
  const on = (k) => !!state()[k];
  const tell = (title, text) => {
    try { toast(text); } catch (_) {}
    try { if (window.Notification && Notification.permission === "granted") new Notification(title, { body: text }); } catch (_) {}
  };
  window.SkRules = {
    on,
    toggle(k) {
      state()[k] = !state()[k]; save();
      try { if (state()[k] && window.Notification && Notification.permission === "default") Notification.requestPermission(); } catch (_) {}
      tick();
    },
    html: () => RULES.map(([k, name, d]) => `<div class="sn-rule"><svg viewBox="0 0 24 24"><path d="${d}"/></svg><span>${name}</span><button type="button" role="switch" aria-checked="${on(k)}" aria-label="${name}" data-rule="${k}" class="sn-sw"></button></div>`).join(""),
  };
  let seen = null, warned = false;
  async function tick() {
    const now = new Date(), today = now.toDateString();
    if (on("plan") && now.getHours() >= 8 && now.getHours() < 11 && state().planDay !== today && window.SkViews) { state().planDay = today; save(); window.SkViews.open("morning"); tell("Skynet", "Ось твій план на сьогодні"); }
    if (on("battery") && navigator.getBattery) {
      const b = await navigator.getBattery(), low = !b.charging && b.level < 0.2;
      if (low && !warned) tell("Skynet", `Заряд ${Math.round(b.level * 100)}%, під'єднай зарядку`);
      warned = low;
    }
    if (on("download") && window.SkBackend) {
      try {
        const f = await window.SkBackend.api("/system/downloads/latest");
        if (seen !== null && f.at > seen && f.name) tell("Skynet", "Докачався файл: " + f.name);
        seen = Math.max(seen || 0, f.at);
      } catch (_) {}
    } else seen = null;
  }
  setTimeout(tick, 5000); setInterval(tick, 20000);
})();
