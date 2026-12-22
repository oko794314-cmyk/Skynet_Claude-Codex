/* Іскрик: маскот SkyNet. Один SVG з CSS-станами для екрана (decor-pet.html), чіл-зони й налаштувань.
   NvMascot.svg(opts) повертає розмітку; NvMascot.set(el, state) міняє стан:
   idle | walk | sit | sleep | held | fall | land | wave | happy | climb. Анімації лише transform/opacity. */
(() => {
  "use strict";
  const COATS = { peach: ["#ffd2a8", "#f0a574"], mint: ["#c4f0d6", "#79c9a0"], sky: ["#cfe4ff", "#86aee8"], plum: ["#e6d0ff", "#ab86dd"], berry: ["#ffc8d4", "#e8839b"], coal: ["#77707c", "#453f4a"] };
  const HATS = {
    none: "",
    cap: '<g class="hat"><path d="M37 37q23-24 46 0z" fill="#e5654f"/><path d="M75 35q17-2 22 6-12 1-22-1z" fill="#c24a37"/><circle cx="60" cy="24" r="3" fill="#f7e8d8"/></g>',
    wizard: '<g class="hat"><path d="M36 38Q52 26 60-2q6 22 24 40z" fill="#5b4bb0"/><ellipse cx="60" cy="38" rx="31" ry="5" fill="#46388f"/><path d="M58 16l2 4 4 1-3 3 1 4-4-2-4 2 1-4-3-3 4-1z" fill="#ffd86b"/></g>',
    flower: '<g class="hat"><g transform="translate(80 36)" fill="#fff"><circle cy="-7" r="5"/><circle cx="7" r="5"/><circle cy="7" r="5"/><circle cx="-7" r="5"/><circle r="4.5" fill="#ffc648"/></g></g>',
    phones: '<g class="hat"><path d="M29 66Q28 25 60 25t31 41" fill="none" stroke="#2b2430" stroke-width="5"/><rect x="22" y="57" width="13" height="21" rx="6" fill="#e5654f"/><rect x="85" y="57" width="13" height="21" rx="6" fill="#e5654f"/></g>',
    scarf: '<g class="hat"><path d="M31 82q29 14 58 0l2 9q-31 15-62 0z" fill="#d9534f"/><path d="M72 92l6 18 11-4-7-17z" fill="#c23f3c"/></g>',
  };
  const CSS = `
.msc{display:block;overflow:visible;--t:2.8s}
.msc *{transform-box:fill-box;transform-origin:center}
.msc .all{transform-origin:50% 100%;animation:msc-breathe var(--t) ease-in-out infinite}
.msc .eyes{animation:msc-blink 4.6s infinite}
.msc .spark{animation:msc-glow 2.2s ease-in-out infinite}
.msc .ant{transform-origin:50% 100%;animation:msc-sway 3.4s ease-in-out infinite}
.msc .hap,.msc .shut,.msc .zz,.msc .wide,.msc .book,.msc .notes,.msc .grin{display:none}
.msc .flame{animation:msc-orbit 2.6s ease-in-out infinite}
.msc.sleep .flame{scale:.55;opacity:.6}
@keyframes msc-orbit{0%,100%{translate:-7px 1px}25%{translate:0 -5px;scale:1.12}50%{translate:7px 1px}75%{translate:0 4px;scale:.86}}
.msc.happy .grin,.msc.dance .grin{display:block}.msc.happy .smile,.msc.dance .smile{display:none}
.msc.read .book{display:block}.msc.read .all{translate:0 8px}.msc.read .look{animation:msc-read 3.2s steps(6) infinite}.msc.read .arm-l{rotate:-38deg}.msc.read .arm-r{rotate:38deg}
.msc.dance .notes{display:block}.msc.dance .all{animation:msc-groove .9s ease-in-out infinite}.msc.dance .arm-l{animation:msc-raise .9s ease-in-out infinite}.msc.dance .arm-r{animation:msc-raise .9s ease-in-out -.45s infinite}.msc.dance .foot-l{animation:msc-step .45s ease-in-out infinite}.msc.dance .foot-r{animation:msc-step .45s ease-in-out -.22s infinite}
.msc.dance .notes text{animation:msc-zz 1.8s linear infinite;opacity:0}.msc.dance .notes text+text{animation-delay:.9s}
.msc .arm-l{transform-origin:100% 0}.msc .arm-r{transform-origin:0 0}
.msc.walk .all,.msc.climb .all{animation:msc-bob .46s ease-in-out infinite}
.msc.walk .foot-l,.msc.climb .foot-l{animation:msc-step .46s ease-in-out infinite}
.msc.walk .foot-r,.msc.climb .foot-r{animation:msc-step .46s ease-in-out -.23s infinite}
.msc.walk .arm-l,.msc.climb .arm-l{animation:msc-swing .46s ease-in-out infinite}
.msc.walk .arm-r,.msc.climb .arm-r{animation:msc-swing .46s ease-in-out -.23s infinite}
.msc.sit .all{animation:msc-breathe var(--t) ease-in-out infinite;translate:0 8px}
.msc.sit .foot-l{translate:-9px -6px}.msc.sit .foot-r{translate:9px -6px}
.msc.sleep .all{animation:msc-breathe 4.4s ease-in-out infinite;translate:0 9px}
.msc.sleep .eyes,.msc.happy .eyes,.msc.held .eyes,.msc.fall .eyes{display:none}
.msc.sleep .shut{display:block}.msc.sleep .zz{display:block}
.msc.sleep .zz text{animation:msc-zz 2.7s linear infinite;opacity:0}.msc.sleep .zz text:nth-child(2){animation-delay:.9s}.msc.sleep .zz text:nth-child(3){animation-delay:1.8s}
.msc.happy .hap{display:block}.msc.happy .eyes{display:none}.msc.happy .all,.msc.hop .all{animation:msc-hop .5s ease-in-out infinite}
.msc.held .foot-l{animation-delay:-.35s}
.msc.held .wide,.msc.fall .wide{display:block}
.msc.held .all{animation:msc-dangle 1.1s ease-in-out infinite;transform-origin:50% 0}
.msc.held .foot-l,.msc.held .foot-r{animation:msc-step .7s ease-in-out infinite}
.msc.held .arm-l,.msc.fall .arm-l{rotate:70deg}.msc.held .arm-r,.msc.fall .arm-r{rotate:-70deg}
.msc.land .all{animation:msc-squash .42s ease-out}
.msc.wave .arm-r{animation:msc-wave .45s ease-in-out infinite}
@keyframes msc-flick{0%,100%{rotate:-6deg;scale:1}35%{rotate:5deg;scale:.93 1.12}70%{rotate:-2deg;scale:1.06 .94}}
@keyframes msc-read{0%{translate:-3px 3px}100%{translate:3px 3px}}
@keyframes msc-groove{0%,100%{rotate:-8deg;translate:-3px 0}25%,75%{translate:0 -6px}50%{rotate:8deg;translate:3px 0}}
@keyframes msc-raise{0%,100%{rotate:30deg}50%{rotate:150deg}}
@keyframes msc-breathe{50%{scale:1.025 .975}}
@keyframes msc-blink{0%,93%,100%{scale:1}95.5%{scale:1 .08}}
@keyframes msc-glow{50%{opacity:.45;scale:.8}}
@keyframes msc-sway{0%,100%{rotate:-7deg}50%{rotate:7deg}}
@keyframes msc-bob{0%,100%{translate:0 0;rotate:-3deg}50%{translate:0 -4px;rotate:3deg}}
@keyframes msc-step{50%{translate:0 -6px}}
@keyframes msc-swing{0%,100%{rotate:-18deg}50%{rotate:22deg}}
@keyframes msc-hop{50%{translate:0 -9px;scale:.96 1.04}}
@keyframes msc-dangle{0%,100%{rotate:-9deg}50%{rotate:9deg}}
@keyframes msc-squash{0%{scale:1.22 .72}55%{scale:.93 1.08}100%{scale:1}}
@keyframes msc-wave{0%,100%{rotate:-125deg}50%{rotate:-160deg}}
@keyframes msc-zz{0%{translate:0 6px;opacity:0}30%{opacity:1}100%{translate:14px -24px;opacity:0}}
@media(prefers-reduced-motion:reduce){.msc *{animation:none!important}}`;
  if (!document.getElementById("msc-css")) { const s = document.createElement("style"); s.id = "msc-css"; s.textContent = CSS; document.head.append(s); }
  let n = 0;
  function svg({ coat = "peach", hat = "none", state = "idle", size = 120 } = {}) {
    const [a, b] = COATS[coat] || COATS.peach, id = "msc" + (++n);
    // Крапля: проста кругла фігурка з об'ємом (тінь знизу, відблиск зверху, рефлекс по краю) і супутником-іскрою
    return `<svg class="msc ${state}" viewBox="0 0 120 120" width="${size}" height="${size}" aria-label="Іскрик">
<defs><radialGradient id="${id}" cx=".36" cy=".28" r=".85"><stop offset="0" stop-color="#fff" stop-opacity=".95"/><stop offset=".22" stop-color="${a}"/><stop offset=".78" stop-color="${b}"/><stop offset="1" stop-color="${b}"/></radialGradient>
<radialGradient id="${id}s" cx=".5" cy=".3" r=".72"><stop offset=".6" stop-color="#1a1030" stop-opacity="0"/><stop offset="1" stop-color="#1a1030" stop-opacity=".42"/></radialGradient></defs>
<ellipse cx="60" cy="113" rx="28" ry="4.5" fill="#000" opacity=".24"/>
<g class="all">
<ellipse class="foot-l" cx="46" cy="106" rx="10" ry="7" fill="${b}"/><ellipse class="foot-r" cx="74" cy="106" rx="10" ry="7" fill="${b}"/>
<ellipse class="arm-l" cx="23" cy="81" rx="7" ry="10" fill="url(#${id})"/>
<path d="M60 28c28 0 41 21 41 45 0 23-15 35-41 35S19 96 19 73c0-24 13-45 41-45z" fill="url(#${id})"/>
<path d="M60 28c28 0 41 21 41 45 0 23-15 35-41 35S19 96 19 73c0-24 13-45 41-45z" fill="url(#${id}s)"/>
<ellipse cx="44" cy="44" rx="11" ry="6.5" fill="#fff" opacity=".65" transform="rotate(-28 44 44)"/>
<path d="M36 102q24 9 48 0" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" opacity=".3"/>
<ellipse class="arm-r" cx="97" cy="81" rx="7" ry="10" fill="url(#${id})"/>
<g class="flame"><circle cx="60" cy="14" r="7" fill="url(#${id})"/><circle cx="57.5" cy="11.5" r="2" fill="#fff" opacity=".8"/></g>
<g class="face">
<g class="eyes"><g class="look"><rect x="43" y="59" width="10" height="19" rx="5" fill="#1d1626"/><rect x="67" y="59" width="10" height="19" rx="5" fill="#1d1626"/><circle cx="49.5" cy="64" r="2.3" fill="#fff"/><circle cx="73.5" cy="64" r="2.3" fill="#fff"/></g></g>
<g class="shut" fill="none" stroke="#1d1626" stroke-width="3.2" stroke-linecap="round"><path d="M42 69q6 5 12 0M66 69q6 5 12 0"/></g>
<g class="hap" fill="none" stroke="#1d1626" stroke-width="3.6" stroke-linecap="round"><path d="M42 72q6-10 12 0M66 72q6-10 12 0"/></g>
<g class="wide" fill="#1d1626"><circle cx="48" cy="68" r="8.5"/><circle cx="72" cy="68" r="8.5"/><circle cx="51" cy="65" r="3" fill="#fff"/><circle cx="75" cy="65" r="3" fill="#fff"/></g>
<g class="grin"><path d="M52 82q8 13 16 0z" fill="#3a1b2a"/><path d="M56 88q4-3 8 0-4 4-8 0z" fill="#ff8a95"/></g>
<path class="smile" d="M55 85q5 4 10 0" fill="none" stroke="#1d1626" stroke-width="2.4" stroke-linecap="round"/>
<ellipse cx="35" cy="80" rx="6" ry="3.4" fill="#ff5f7a" opacity=".3"/><ellipse cx="85" cy="80" rx="6" ry="3.4" fill="#ff5f7a" opacity=".3"/>
</g>${HATS[hat] || ""}
<g class="book"><path d="M32 90q14-7 28 2 14-9 28-2v18q-14-6-28 2-14-8-28-2z" fill="#f4ead6" stroke="#7a4a32" stroke-width="3" stroke-linejoin="round"/><path d="M60 92v18M39 96q8-2 14 1M39 102q8-2 14 1M67 97q6-3 14-1M67 103q6-3 14-1" fill="none" stroke="#b9a98c" stroke-width="1.6"/></g>
</g>
<g class="notes" fill="#ffe27a" font-family="Segoe UI Symbol" font-size="17"><text x="96" y="46">♪</text><text x="10" y="54">♫</text></g>
<g class="zz" fill="#fff" font-family="Segoe UI" font-weight="700"><text x="86" y="36" font-size="11">z</text><text x="86" y="36" font-size="14">z</text><text x="86" y="36" font-size="17">z</text></g>
</svg>`;
  }
  const STATES = ["idle", "walk", "sit", "sleep", "held", "fall", "land", "wave", "happy", "climb", "read", "dance"];
  const set = (el, s) => { if (!el) return; el.classList.remove(...STATES); el.classList.add(s); };
  const look = (el, dx, dy) => { const g = el && el.querySelector(".look"); if (g) g.style.translate = `${Math.max(-3, Math.min(3, dx / 30))}px ${Math.max(-3, Math.min(3, dy / 30))}px`; };
  window.NvMascot = { svg, set, look, COATS, HATS };
})();
