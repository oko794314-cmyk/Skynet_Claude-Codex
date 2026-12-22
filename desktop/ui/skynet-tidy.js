// Дрібна логіка причесаного дизайну: позначка відкритого розділу в доку.
(() => {
  "use strict";
  const mark = () => {
    const m = WINS.find((w) => w.main && w.state === "open"), t = m && tabById(m.active), app = t && t.app;
    document.querySelectorAll("#dock .ico[data-id]").forEach((b) => { if (b.dataset.id === app) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current"); });
  };
  for (const n of ["renderMain", "renderDock"]) { const base = window[n]; if (typeof base === "function") window[n] = function () { const r = base.apply(this, arguments); try { mark(); } catch (_) {} return r; }; }
  mark();
})();
