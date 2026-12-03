/* Fixes for running this design on top of Skynet_Claude-Codex core (loaded last).
   - voiceDiag: the old diagnostics talked to a separate voice server on port 7860; check the core instead. */
(() => {
  "use strict";
  window.voiceDiag = async function () {
    const box = document.querySelector("#voiceDiag"); if (!box) return;
    box.className = "pvstat"; box.textContent = "";
    const line = (t) => { box.textContent += (box.textContent ? "\n" : "") + t; };
    line("Діагностика…");
    try { const e = await window.SkBackend.api("/voice/engine"); line("розпізнавання: " + (e.active || e.model + " (ще не завантажене)")); }
    catch (err) { line("розпізнавання: недоступне (" + err.message + ")"); }
    try { const r = await window.SkBackend.api("/voice/engine/test", { method: "POST" }); line(r.ok ? `перевірка: почув «${r.text}» за ${r.ms} мс` : "перевірка: " + (r.error || "нічого не розпізнано")); }
    catch (err) { line("перевірка: " + err.message); }
    try {
      if (navigator.permissions && navigator.permissions.query) { const s = await navigator.permissions.query({ name: "microphone" }); line("мікрофон: " + s.state); }
    } catch (_) { line("мікрофон: дозвіл не перевіряється в цьому вікні"); }
  };
})();
