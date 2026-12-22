/* Skynet: що відбувається прямо зараз — для динамічного острівця. Порядок важливості: голос і агент → таймер, секундомір,
   фокус-сесія, відлік до події → (музика й годинник — у самому острівці). Коли таймер чи фокус завершились, кілька секунд
   показуємо «завершено» й надсилаємо сповіщення, далі острівець повертається до звичайного стану. */
(() => {
  "use strict";
  const pad = (n) => String(n).padStart(2, "0");
  const mmss = (ms) => { const s = Math.max(0, Math.round(ms / 1000)), h = Math.floor(s / 3600); return (h ? h + ":" + pad(Math.floor(s % 3600 / 60)) : pad(Math.floor(s / 60))) + ":" + pad(s % 60); };
  const LS = (k) => { try { return JSON.parse(localStorage.getItem(k) || "null"); } catch (_) { return null; } };
  const short = (t) => (t.length > 26 ? t.slice(0, 25) + "…" : t);
  const VOICE = { hearing: "Чую тебе…", thinking: "Думаю…", speaking: "Говорю…" };

  // завершення таймера/фокусу: відстежуємо перехід «йшов → закінчився», а не ручну паузу чи скидання
  let prevTimer = false, prevFocus = 0, doneAct = null;
  function watchFinish(now) {
    try {
      const t = typeof wst === "function" ? wst("dtimer") : null;
      if (t) {
        if (prevTimer && !t.run && (t.left || 0) === 0) finish("timer", "Таймер завершено");
        prevTimer = !!t.run;
      }
      const f = LS("skynet.w.focus");
      if (f && f.endsAt) {
        if (f.endsAt > now) prevFocus = f.endsAt;
        else if (prevFocus && Math.abs(now - prevFocus) < 4000 && prevFocus === f.endsAt) { finish("focus", f.mode === "break" ? "Перерва завершена" : "Фокус завершено"); prevFocus = 0; }
      } else if (prevFocus && now > prevFocus) prevFocus = 0;
    } catch (_) {}
  }
  function finish(kind, label) {
    doneAct = { kind, label, time: "", done: true, until: Date.now() + 6000 };
    try { if (window.SkIslandNote) window.SkIslandNote({ kind: "alert", title: label, text: "", id: kind + ":" + Date.now() }); } catch (_) {}
  }

  function activity() {
    const now = Date.now();
    watchFinish(now);
    // 1) голос і агент — те, що відбувається просто зараз
    try {
      const vs = document.querySelector("[data-vs]");
      const ph = window.SkVoice && window.SkVoice.active && vs ? vs.dataset.vs || "" : "";
      if (VOICE[ph]) return { kind: "voice", label: VOICE[ph] };
    } catch (_) {}
    const chip = document.querySelector(".agent-chip .lbl");
    if (chip && chip.textContent.trim()) return { kind: "agent", label: short(chip.textContent.trim()), plan: window.SkPlan || null };
    // 2) щойно завершений таймер/фокус — коротко, щоб було помітно
    if (doneAct && doneAct.until > now) return { kind: doneAct.kind, label: doneAct.label, time: "", done: true };
    // 3) таймер, секундомір, фокус, відлік
    const f = LS("skynet.w.focus");
    if (f && f.endsAt && f.endsAt > now) return { kind: "focus", label: f.mode === "break" ? "Перерва" : "Фокус", time: mmss(f.endsAt - now) };
    try { if (typeof wst === "function") { const t = wst("dtimer"); if (t.run) return { kind: "timer", label: "Таймер", time: mmss((t.left || 0) * 1000) }; } } catch (_) {}
    try { if (typeof wst === "function") { const s = wst("dstop"); if (s.run) return { kind: "stopwatch", label: "Секундомір", time: mmss(s.ms || 0) }; } } catch (_) {}
    const c = LS("skynet.w.countdown");
    if (c && c.at) { const left = new Date(c.at) - now; if (left > 0 && left < 3600e3) return { kind: "countdown", label: short(c.title || "Подія"), time: mmss(left) }; }
    return null;
  }

  window.SkActivity = activity; // той самий підпис бере острівець на робочому столі
  let last = "";
  const push = () => {
    try {
      const f = document.querySelector(".approved-island-frame");
      const a = activity(), sig = JSON.stringify(a);
      if (sig === last) return; last = sig;
      if (!f || !f.contentWindow) { if (window.SkIslandOut) window.SkIslandOut({ type: "skynet-activity", act: a }); return; } // у вікні острівця може не бути, але на столі він є
      f.contentWindow.postMessage({ type: "skynet-activity", act: a }, location.origin);
      if (window.SkIslandOut) window.SkIslandOut({ type: "skynet-activity", act: a });
    } catch (_) {}
  };
  addEventListener("message", (e) => { if (e.origin === location.origin && e.data && e.data.type === "skynet-activity-hello") { last = ""; push(); } });
  setInterval(push, 500);
})();
