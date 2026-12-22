/* Столи їздять по колу: старий виїжджає вбік, новий приїжджає з іншого боку.
   Бічна панель швидких інструментів — кольорові плитки з підписами. */
(() => {
  "use strict";
  if (document.documentElement.classList.contains("solo")) return;
  const calm = () => matchMedia("(prefers-reduced-motion:reduce)").matches;
  const VARS = ["--bgt", "--bgb", "--m1", "--m2", "--m3", "--acc", "--ink", "--mut", "--surf", "--line"];
  const LIVE = [".scene", "#home", "#homeWidgets"];
  let ghost = null;

  if (typeof selectDesk === "function") {
    const base = selectDesk;
    selectDesk = function (i, dir) {
      const n = ST.desks.length, next = (i + n * 10) % n;
      if (next === ST.desk || calm() || !document.body.classList.contains("nv-home")) return base.apply(this, arguments);
      const d = dir || (next > ST.desk ? 1 : -1);
      if (ghost) ghost.remove();
      const root = getComputedStyle(document.documentElement), bodyCss = getComputedStyle(document.body);
      // знімок старого столу зі старими кольорами
      ghost = document.createElement("div"); ghost.className = "nvd-ghost"; ghost.setAttribute("aria-hidden", "true");
      VARS.forEach((v) => { const val = bodyCss.getPropertyValue(v) || root.getPropertyValue(v); if (val) ghost.style.setProperty(v, val); });
      LIVE.forEach((s) => { const e = document.querySelector(s); if (e) ghost.append(e.cloneNode(true)); });
      const out = base.apply(this, arguments);
      document.body.append(ghost);
      const opt = { duration: 720, easing: "cubic-bezier(.65,0,.2,1)" }, gone = ghost;
      gone.animate([{ translate: "0 0", scale: "1", rotate: "0deg" }, { scale: ".9", offset: 0.35 }, { translate: `${-d * 103}vw 0`, scale: ".9", rotate: `${-d * 2.5}deg` }], { ...opt, fill: "forwards" }).onfinish = () => { gone.remove(); if (ghost === gone) ghost = null; };
      LIVE.forEach((s) => { const e = document.querySelector(s); if (e) e.animate([{ translate: `${d * 103}vw 0`, scale: ".9" }, { scale: ".9", offset: 0.65 }, { translate: "0 0", scale: "1" }], opt); });
      label(ST.desks[ST.desk].n, d);
      return out;
    };
  }
  function label(name, d) {
    const l = document.createElement("div"); l.className = "nvd-name"; l.textContent = name; document.body.append(l);
    l.animate([{ translate: `calc(-50% + ${d * 40}vw) 0`, opacity: 0 }, { translate: "-50% 0", opacity: 1, offset: 0.3 }, { translate: "-50% 0", opacity: 1, offset: 0.75 }, { translate: `calc(-50% + ${-d * 12}vw) 0`, opacity: 0 }], { duration: 1300, easing: "cubic-bezier(.3,.8,.2,1)" }).onfinish = () => l.remove();
  }
  // стрілки Ctrl+Alt+←/→ гортають столи з будь-якого місця головного екрана
  addEventListener("keydown", (e) => { if (!(e.ctrlKey && e.altKey) || (e.key !== "ArrowLeft" && e.key !== "ArrowRight") || typeof selectDesk !== "function") return; e.preventDefault(); const d = e.key === "ArrowRight" ? 1 : -1; selectDesk(ST.desk + d, d); });

  const TILE = { desks: ["#97c9ec", "Столи"], calendar: ["#ee9fb0", "Дати"], events: ["#f2d27a", "Події"], news: ["#d9c3a5", "Новини"], music: ["#c9a9ea", "Музика"], world: ["#8ed6cd", "Світ"], focus: ["#f0b487", "Фокус"], github: ["#b9c2cc", "GitHub"], calc: ["#a8d8a0", "Лічба"], actions: ["#ffd27a", "Дії"] };
  const css = document.createElement("style");
  css.textContent = `
.nvd-ghost{position:fixed;inset:0;z-index:2;pointer-events:none;overflow:hidden;background:linear-gradient(var(--bgt),var(--bgb));border-radius:26px;box-shadow:0 0 60px #000a}
.nvd-ghost *{animation:none!important;transition:none!important}
.nvd-name{position:fixed;left:50%;top:74px;z-index:950;pointer-events:none;font:700 34px/1 var(--f,"Segoe UI",sans-serif);letter-spacing:-.02em;color:#22160e;background:var(--acc);padding:12px 26px 14px;border-radius:22px;box-shadow:0 16px 40px #0008;white-space:nowrap}
body.nv #skRail#skRail#skRail{width:74px!important;padding:8px 0!important;gap:2px!important;background:color-mix(in srgb,var(--surf,#14110e) 92%,#000)!important;max-height:calc(100vh - 24px);overflow:hidden auto;scrollbar-width:none}
body.nv #skRail button{--t:#ccc;width:100%!important;height:58px!important;flex:none;display:flex!important;flex-direction:column;align-items:center;justify-content:center;gap:4px;font-size:10.5px!important;font-weight:600;color:var(--mut)!important}
body.nv #skRail button::before{display:none!important}
body.nv #skRail button svg,body.nv #skRail button .num{box-sizing:border-box;width:36px!important;height:36px!important;padding:8px;border-radius:12px;background:var(--t);color:#23170f;stroke:#23170f;transition:transform .35s cubic-bezier(.3,1.8,.5,1),border-radius .3s!important}
body.nv #skRail button .num{display:grid;place-items:center;padding:0;font-weight:700;font-size:15px!important}
body.nv #skRail button:hover svg,body.nv #skRail button:hover .num{transform:translateY(-3px) rotate(-8deg) scale(1.08)!important;border-radius:50%}
body.nv #skRail button.on svg,body.nv #skRail button.on .num{border-radius:50%;box-shadow:0 0 0 3px color-mix(in srgb,var(--t) 40%,transparent)}
body.nv #skRail button:hover,body.nv #skRail button.on{color:var(--ink)!important}
body.nv.nv-tools #skRail button{animation:nvd-in .4s cubic-bezier(.3,1.6,.5,1) backwards}
@keyframes nvd-in{from{opacity:0;translate:-26px 0;scale:.6}}
${Object.entries(TILE).map(([id, [c, n]], i) => `body.nv #skRail button[data-r="${id}"]{--t:${c};animation-delay:${i * 28}ms}body.nv #skRail button[data-r="${id}"]::after{content:"${n}"}`).join("")}
body.nv #skPop#skPop{left:172px}
@media(max-height:700px){body.nv #skRail button{height:44px!important;font-size:0!important}body.nv #skRail button::after{display:none}body.nv #skRail button svg,body.nv #skRail button .num{width:34px!important;height:34px!important}}
@media(prefers-reduced-motion:reduce){body.nv.nv-tools #skRail button{animation:none}}`;
  document.head.append(css);
})();
