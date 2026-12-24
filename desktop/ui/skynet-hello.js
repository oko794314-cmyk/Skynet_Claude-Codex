/* Порожній чат: очі дивляться, як ти пишеш; підказки справді надсилаються. */
(() => {
  "use strict";
  const look = (x, y) => document.querySelectorAll(".welc .skdrop-eyes").forEach((e) => { e.style.setProperty("--x", x); e.style.setProperty("--y", y); });
  let rest = 0;
  document.addEventListener("input", (e) => {
    const ta = e.target.closest && e.target.closest(".sk-card textarea");
    if (!ta) return;
    look((Math.min(ta.value.length % 48, 47) / 47 * 1.4 - 0.7).toFixed(2), 0.9);
    clearTimeout(rest); rest = setTimeout(() => look(0, 0), 1400);
  });
  // підказки перемальовуються після прив’язки кліків, тож ловимо їх тут і надсилаємо через поле чату
  document.addEventListener("click", (e) => {
    const b = e.target.closest && e.target.closest(".welc [data-q]");
    const c = b && b.closest(".chatwrap").querySelector(".sk-cmp");
    if (!c) return;
    e.stopPropagation();
    const ta = c.querySelector("textarea");
    ta.value = b.dataset.q[0].toUpperCase() + b.dataset.q.slice(1); ta.dispatchEvent(new Event("input", { bubbles: true }));
    c.querySelector(".sk-act").click();
  }, true);
})();
