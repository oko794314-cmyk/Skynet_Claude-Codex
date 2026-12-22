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
    if (ST.eveTune && now.getHours() >= 19 && state().tuneDay !== today && window.SkBackend) {
      state().tuneDay = today; save();
      const t = ST.eveTune;
      if (t.vol != null) window.SkBackend.api("/system/volume", { method: "POST", body: JSON.stringify({ level: t.vol }) }).catch(() => {});
      if (t.warm != null) window.SkBackend.api("/system/warmth", { method: "PUT", body: JSON.stringify({ percent: t.warm }) }).catch(() => {});
      tell("Skynet", "Вечірні гучність і тепло екрана увімкнені");
    }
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
  // «Казати час уголос»: на початку кожної години, з 9 до 21
  let said = -1;
  setInterval(() => {
    const d = new Date(), h = d.getHours();
    if (!ST.chime || d.getMinutes() !== 0 || said === h || h < 9 || h > 21 || !window.speechSynthesis) return;
    said = h;
    const u = new SpeechSynthesisUtterance(`Зараз ${h} ${h === 21 ? "година" : h >= 22 && h <= 24 ? "години" : "годин"}`); u.lang = "uk-UA";
    speechSynthesis.speak(u);
  }, 15000);
  setTimeout(tick, 5000); setInterval(tick, 20000);
})();
