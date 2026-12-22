/* Кімната: годинник із зозулею (справжній час) і чашка, з якої можна сьорбнути. */
(() => {
  "use strict";
  const st = document.getElementById("st"), dark = document.getElementById("dark"), hint = document.getElementById("hint");
  if (!st || !dark) return;
  let ht = 0;
  const say = (t) => { hint.textContent = t; hint.classList.add("on"); clearTimeout(ht); ht = setTimeout(() => hint.classList.remove("on"), 3000); };
  const fx = (n) => { try { const M = (parent !== window && parent.NvMusic) || window.NvMusic; M.fx(n); } catch (_) {} };

  const css = document.createElement("style");
  css.textContent = `
#clock{left:1036px;top:14px;width:120px;height:180px;z-index:4}#clock svg,#mug svg{width:100%;height:100%;overflow:visible}
#pend{transform-origin:60px 112px;animation:swing 2s ease-in-out infinite alternate}@keyframes swing{from{transform:rotate(16deg)}to{transform:rotate(-16deg)}}
#coo{transform:translateY(10px) scale(0);transform-origin:60px 34px;transition:transform .3s cubic-bezier(.3,2,.5,1)}#clock.out #coo{transform:none}
#mug{left:1062px;top:333px;width:76px;height:62px;z-index:6;transition:translate .35s cubic-bezier(.3,1.6,.5,1),rotate .35s}#mug.sip{translate:-10px -34px;rotate:-24deg}
#mug .steam{fill:none;stroke:#fff9;stroke-width:3;stroke-linecap:round;animation:steam 3s ease-in-out infinite}#mug .steam:nth-of-type(2){animation-delay:1s}#mug .steam:nth-of-type(3){animation-delay:2s}
@keyframes steam{0%{opacity:0;transform:translateY(8px)}45%{opacity:.9}100%{opacity:0;transform:translateY(-14px)}}
#mug.empty .steam{display:none}
@media(prefers-reduced-motion:reduce){#pend,#mug .steam{animation:none}}`;
  document.head.append(css);

  const clock = document.createElement("button");
  clock.id = "clock"; clock.setAttribute("aria-label", "Годинник");
  clock.innerHTML = `<svg viewBox="0 0 120 180"><g id="pend"><path d="M60 112v46" stroke="#4d3025" stroke-width="3"/><circle cx="60" cy="163" r="11" fill="#e7b45c"/></g>
    <path d="M8 46L60 8l52 38" fill="none" stroke="#5c3526" stroke-width="11" stroke-linecap="round" stroke-linejoin="round"/><path d="M18 46L60 16l42 30v68a8 8 0 0 1-8 8H26a8 8 0 0 1-8-8z" fill="#8a5138"/>
    <circle cx="60" cy="34" r="10" fill="#3b2018"/><g id="coo"><circle cx="60" cy="34" r="9" fill="#ffd27a"/><circle cx="57" cy="31" r="1.8" fill="#2a1a10"/><path d="M62 34l10 3-10 3z" fill="#e8743c"/></g>
    <circle cx="60" cy="80" r="32" fill="#f6e7cf"/><g stroke="#5c3526" stroke-width="3" stroke-linecap="round"><path d="M60 53v5M60 102v5M33 80h5M82 80h5"/><path id="hh" d="M60 80V64" stroke-width="4.5"/><path id="mh" d="M60 80V56"/></g><circle cx="60" cy="80" r="3.5" fill="#c4553c"/></svg>`;
  const mug = document.createElement("button");
  mug.id = "mug"; mug.setAttribute("aria-label", "Чашка чаю");
  mug.innerHTML = `<svg viewBox="0 0 76 62"><path class="steam" d="M22 14c-7-7 7-10 0-18"/><path class="steam" d="M34 14c-7-7 7-10 0-18"/><path class="steam" d="M46 14c-7-7 7-10 0-18"/>
    <path d="M56 28c18-4 18 22-1 20" fill="none" stroke="#3f6e6a" stroke-width="7"/><path d="M10 18h48v30a12 12 0 0 1-12 12H22a12 12 0 0 1-12-12z" fill="#5e948d"/><ellipse cx="34" cy="19" rx="24" ry="5" fill="#8a4a2a"/><path d="M34 46c-9-6-8-13-3-13 2 0 3 1 3 3 0-2 1-3 3-3 5 0 6 7-3 13z" fill="#f6e7cf"/></svg>`;
  st.insertBefore(clock, dark); st.insertBefore(mug, dark);

  const tick = () => { const d = new Date(), m = d.getMinutes(); clock.querySelector("#hh").setAttribute("transform", `rotate(${(d.getHours() % 12) * 30 + m / 2} 60 80)`); clock.querySelector("#mh").setAttribute("transform", `rotate(${m * 6} 60 80)`); };
  tick(); setInterval(() => { if (!document.hidden) tick(); }, 20000);
  let coo = 0;
  clock.onclick = () => { clock.classList.add("out"); fx("coin"); say("Ку-ку! Зараз " + new Date().toLocaleTimeString("uk-UA", { hour: "2-digit", minute: "2-digit" })); clearTimeout(coo); coo = setTimeout(() => clock.classList.remove("out"), 1600); };
  let sips = 0, busy = false;
  mug.onclick = () => {
    if (busy) return; busy = true;
    if (mug.classList.contains("empty")) { mug.classList.remove("empty"); sips = 0; say("Свіжий чай готовий"); fx("click"); busy = false; return; }
    mug.classList.add("sip"); fx("munch"); sips++;
    setTimeout(() => { mug.classList.remove("sip"); busy = false; if (sips >= 3) { mug.classList.add("empty"); say("Чашка порожня. Натисни ще раз, щоб заварити"); } else say("Мм, тепленький"); }, 750);
  };
})();
