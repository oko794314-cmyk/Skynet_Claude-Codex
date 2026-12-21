/* Скайнет · папір: компоненти за мотивами 21st.dev, переписані на чистий JS і CSS без пакетів.
   1) Перемикач: лінія перетікає з кола в капсулу (кожен .toggle у макеті).
   2) Лоток карток (Riffle): ізометричний лоток, картка під курсором піднімається, сусідні розступаються. */
(() => {
  "use strict";
  const { $, $$, esc } = Neo;

  /* ---------- 1. перемикач ---------- */
  const SW_PATH = "M 42.2496 0 A 42.24 42.24 90 0 0 0 42.2496 A 42.24 42.24 90 0 0 42.2496 84.4688 A 42.24 42.24 90 0 0 84.4992 42.2496 A 42.24 42.24 90 0 0 42.2496 0 A 42.24 42.24 90 0 0 0 42.2496 A 42.24 42.24 90 0 0 42.2496 84.4688 L 170.2496 84.4688 A 42.24 42.24 90 0 0 212.4992 42.2496 A 42.24 42.24 90 0 0 170.2496 0 A 42.24 42.24 90 0 0 128 42.2496 A 42.24 42.24 90 0 0 170.2496 84.4688 A 42.24 42.24 90 0 0 212.4992 42.2496 A 42.24 42.24 90 0 0 170.2496 0 L 42.2496 0";
  function dressToggles(root) {
    $$(".toggle:not([data-sw])", root || document).forEach((b) => {
      b.dataset.sw = "1";
      b.setAttribute("role", "switch");
      b.insertAdjacentHTML("beforeend", `<svg viewBox="0 0 212.4992 84.4688" overflow="visible" aria-hidden="true"><path pathLength="360" d="${SW_PATH}"/></svg>`);
    });
    $$(".toggle[role=switch]", root || document).forEach((b) => b.setAttribute("aria-checked", b.getAttribute("aria-pressed") === "true" ? "true" : "false"));
  }
  new MutationObserver((ms) => { if (ms.some((m) => m.addedNodes.length || m.attributeName === "aria-pressed")) dressToggles(); })
    .observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["aria-pressed"] });
  dressToggles();

  /* ---------- 2. лоток карток ---------- */
  /* items: [{title, meta, color}], до 8 штук. onPick(i) відкриває картку. */
  Neo.riffle = (host, items, onPick) => {
    if (!host) return;
    items = items.slice(0, 8);
    const n = items.length;
    host.className = "riffle";
    host.tabIndex = 0;
    host.setAttribute("role", "group");
    host.setAttribute("aria-label", "Лоток із папками. Наведи або гортай стрілками, Enter відкриває.");
    host.innerHTML = `<div class="rf-stage">
        <svg class="rf-back" viewBox="0 0 400 260" aria-hidden="true"><path d="M40 150 L250 60 L370 120 L160 210 Z"/></svg>
        <div class="rf-cards">${items.map((it, i) => `<button class="rf-card" data-i="${i}" tabindex="-1" style="--i:${i};--c:${it.color || "var(--paper)"}" aria-label="${esc(it.title)}">
          <span class="rf-face"><span class="rf-tab"><i></i><i></i><i></i><b>${esc(it.title)}</b></span><span class="rf-lines"><i></i><i></i><i></i><i></i></span></span></button>`).reverse().join("")}</div>
        <svg class="rf-front" viewBox="0 0 400 260" aria-hidden="true">
          <path class="rf-wall" d="M40 150 L160 210 L160 238 L40 178 Z"/>
          <path class="rf-wall r" d="M160 210 L370 120 L370 148 L160 238 Z"/>
          <path class="rf-rim" d="M40 150 L160 210 L370 120"/>
          <rect class="rf-handle" x="-22" y="-5" width="44" height="10" rx="5" transform="translate(100 196) rotate(26.6)"/>
        </svg>
        <div class="rf-ghost" aria-hidden="true"></div>
      </div>
      <p class="rf-cap" aria-live="polite"><span>Наведи на картку</span></p>`;
    const cards = $$(".rf-card", host).sort((a, b) => a.dataset.i - b.dataset.i);
    const cap = $(".rf-cap span", host);
    let cur = -1;
    const pull = (k) => {
      cur = k;
      cards.forEach((c, i) => {
        const d = k < 0 ? 0 : i - k;
        c.classList.toggle("up", d === 0 && k >= 0);
        c.style.setProperty("--d", k < 0 ? 0 : Math.sign(d) * Math.max(0, 4 - Math.abs(d)) / 4);
        c.style.transitionDelay = k < 0 ? "0ms" : Math.abs(d) * 40 + "ms";
      });
      cap.textContent = k < 0 ? "Наведи на картку" : `${items[k].title} · ${items[k].meta}`;
    };
    cards.forEach((c, i) => {
      c.addEventListener("pointerenter", () => pull(i));
      c.addEventListener("focus", () => pull(i));
      c.addEventListener("click", () => onPick && onPick(i));
    });
    host.addEventListener("pointerleave", () => pull(-1));
    host.addEventListener("keydown", (e) => {
      if (e.key === "ArrowRight" || e.key === "ArrowUp") { e.preventDefault(); pull(Math.min(n - 1, cur + 1)); }
      else if (e.key === "ArrowLeft" || e.key === "ArrowDown") { e.preventDefault(); pull(Math.max(0, cur < 0 ? 0 : cur - 1)); }
      else if (e.key === "Escape") pull(-1);
      else if ((e.key === "Enter" || e.key === " ") && cur >= 0) { e.preventDefault(); onPick && onPick(cur); }
    });
    pull(-1);
  };
})();
