/* Перемикач макета: «ПК» — звичайний вигляд, «Телефон» — та сама програма в рамці телефона 390 px.
   На справжньому телефоні перемикача немає: там одразу мобільне компонування. */
(() => {
  "use strict";
  if (document.body.classList.contains("in-frame")) return;
  const { icon } = Neo;
  const sw = document.createElement("div");
  sw.className = "viewsw"; sw.setAttribute("role", "group"); sw.setAttribute("aria-label", "Вигляд макета");
  sw.innerHTML = `<button aria-pressed="true" data-v="pc">${icon("screen")}ПК</button><button aria-pressed="false" data-v="phone">${icon("phone")}Телефон</button>`;
  document.body.appendChild(sw);
  setTimeout(() => { const f = document.querySelector(".gn-foot"); if (f) f.appendChild(sw); }, 0);
  const [pc, ph] = sw.querySelectorAll("button");
  let bg = null;
  const close = () => { if (bg) { bg.remove(); bg = null; } pc.setAttribute("aria-pressed", "true"); ph.setAttribute("aria-pressed", "false"); };
  const open = () => {
    if (bg) return;
    bg = document.createElement("div"); bg.className = "phone-bg";
    const page = (location.hash || "#home").split(/[&?]/)[0];
    bg.innerHTML = `<div class="phone"><iframe title="Скайнет на телефоні" src="${location.pathname}?frame=phone${page}"></iframe><button class="phone-x" aria-label="Закрити телефон">${icon("x")}</button><div class="phone-cap">Мобільна версія · 390 px</div></div>`;
    bg.addEventListener("click", (e) => { if (e.target === bg || e.target.closest(".phone-x")) close(); });
    document.body.appendChild(bg);
    pc.setAttribute("aria-pressed", "false"); ph.setAttribute("aria-pressed", "true");
  };
  pc.addEventListener("click", close);
  ph.addEventListener("click", open);
  addEventListener("keydown", (e) => { if (e.key === "Escape" && bg) close(); });
})();
