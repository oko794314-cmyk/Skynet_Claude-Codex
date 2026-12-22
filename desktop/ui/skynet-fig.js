/* Дрібниці до skynet-fig.css, яких не зробити стилями. */
(() => {
  "use strict";
  // «Нод-редактор» у доку: два квадрати з дротом, як на макеті
  const icon = () => { const s = document.querySelector('#dock .ico[data-id=cmd] svg'); if (s && !s.dataset.fig) { s.dataset.fig = "1"; s.innerHTML = '<rect x="4" y="4" width="7" height="7" rx="2"/><rect x="13" y="13" width="7" height="7" rx="2"/><path d="M7.5 11v3.5a2 2 0 0 0 2 2H13"/>'; } };
  icon(); const dock = document.getElementById("dock"); if (dock) new MutationObserver(icon).observe(dock, { childList: true, subtree: true });
  // Колесо режимів на макеті не в доку: відкривається кнопкою біля «Програм»
  const bar = document.querySelector(".lv-entry");
  if (bar) { const b = document.createElement("button"); b.type = "button"; b.textContent = "Режими"; b.onclick = (e) => { e.stopPropagation(); openApp("mode"); }; bar.append(b); }
})();
/* Полотно 1440×900, як на макеті: екрани на ньому стоять піксель у піксель і масштабуються під вікно. */
(() => {
  const fit = () => {
    const s = document.documentElement.style, left = parseFloat(s.getPropertyValue("--side")) || 0, w = innerWidth - left, z = Math.min(w / 1440, innerHeight / 900);
    s.setProperty("--z", z); s.setProperty("--zx", left + (w - 1440 * z) / 2 + "px"); s.setProperty("--zy", (innerHeight - 900 * z) / 2 + "px");
  };
  fit(); addEventListener("resize", fit);
})();
