/* Чіл-зона, друга половина: куточок з каміном, чайником, гітарою, грифельною дошкою та книжками.
   Власна сцена 1200×680 поруч із кімнатою; між ними їдемо вліво-вправо. Анімації крутяться, лише поки куточок на екрані. */
(() => {
  "use strict";
  const S = window.NvStore, st = document.querySelector("#st"); if (!S || !st) return;
  let up = null; try { if (parent !== window && parent.document) up = parent; } catch (_) {}
  const M = (up && up.NvMusic) || window.NvMusic, B = document.body;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const LS = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch (_) {} return null; };

  const css = document.createElement("style");
  css.textContent = `
#world{position:absolute;inset:0;transition:transform .9s cubic-bezier(.65,0,.2,1)}.zone{position:absolute;top:0;bottom:0;width:100%;overflow:hidden}#z2{left:100%}
body.at2 #world{transform:translateX(-100%)}
#z2 .wall2{position:absolute;inset:0;background:#4f6a68}#z2 .wall2::after{content:"";position:absolute;left:0;right:0;bottom:var(--fl);height:calc(130px*var(--k));background:repeating-linear-gradient(90deg,#425b59 0 calc(58px*var(--k)),#384f4d calc(58px*var(--k)) calc(60px*var(--k)));border-top:calc(7px*var(--k)) solid #7a9794}
#nk{position:absolute;left:50%;bottom:0;width:1200px;height:680px;transform-origin:50% 100%;touch-action:none}#nk>*{position:absolute}#nk button{font:inherit;color:inherit;background:none;border:0;padding:0;cursor:pointer}
#zsw{position:fixed;right:14px;top:14px;z-index:70;display:flex;padding:4px;gap:2px;border-radius:16px;background:#2a1c15d9}#zsw button{position:relative;z-index:1;width:92px;height:32px;border:0;background:none;color:#f3e4cd;font:600 13px "Segoe UI",sans-serif;cursor:pointer;transition:color .3s}#zsw i{position:absolute;left:4px;top:4px;width:92px;height:32px;border-radius:12px;background:#f3e4cd;transition:transform .5s cubic-bezier(.3,1.4,.4,1)}.at2 #zsw i{transform:translateX(94px)}body:not(.at2) #zsw button:first-of-type,.at2 #zsw button:last-of-type{color:#2a1c15}
#glow{left:-190px;top:200px;width:880px;height:620px;z-index:20;pointer-events:none;opacity:0;transition:opacity 1.2s;background:radial-gradient(closest-side,#ffb45e70,#ff8a3d22 55%,#0000);mix-blend-mode:screen}.fire #glow{opacity:1}.at2.fire #glow{animation:glow 1.7s ease-in-out infinite alternate}@keyframes glow{from{transform:scale(.97)}to{transform:scale(1.04)}}
#fp{left:80px;top:262px;width:340px;height:346px}#fp svg{width:100%;height:100%;overflow:visible}.flame{transform-box:fill-box;transform-origin:50% 100%;transform:scale(0);transition:transform .9s cubic-bezier(.3,1.3,.5,1)}.fire .flame{transform:scale(var(--fs,1))}.at2.fire .flame path{animation:fl .62s ease-in-out infinite alternate;transform-box:fill-box;transform-origin:50% 100%}.at2.fire .flame path:nth-child(2){animation-duration:.47s}.at2.fire .flame path:nth-child(3){animation-duration:.8s}@keyframes fl{from{transform:scale(1,.9) skewX(-4deg)}to{transform:scale(.93,1.1) skewX(5deg)}}
.log{left:452px;top:560px;width:76px;height:30px;z-index:6;border-radius:8px;background:repeating-linear-gradient(0deg,#7a4a2c 0 7px,#6a3f25 7px 10px);box-shadow:inset -18px 0 0 #c99866,inset -12px 0 0 #7a4a2c,inset -7px 0 0 #c99866;cursor:grab;touch-action:none;transition:left .4s cubic-bezier(.3,.9,.3,1.1),top .4s cubic-bezier(.3,.9,.3,1.1)}.log.on{transition:none;cursor:grabbing;z-index:40}
#basket{left:436px;top:548px;width:112px;height:62px;z-index:7;border-radius:6px 6px 26px 26px;background:repeating-linear-gradient(90deg,#b88a55 0 10px,#a2753f 10px 14px);clip-path:polygon(0 38%,100% 38%,92% 100%,8% 100%);pointer-events:none}
#chair{left:548px;top:400px;width:196px;height:208px}#chair svg{width:100%;height:100%}
#gtr{left:762px;top:250px;width:110px;height:356px;z-index:3;cursor:crosshair;touch-action:none}#gtr svg{width:100%;height:100%;overflow:visible}#gtr .s{stroke:#f6ead6;stroke-width:1.3;fill:none}#gtr .s.v{animation:pl .5s ease-out}@keyframes pl{0%{transform:translateX(3px)}20%{transform:translateX(-3px)}40%{transform:translateX(2px)}60%{transform:translateX(-1.5px)}80%{transform:translateX(1px)}}
#chords{left:740px;top:206px;display:flex;gap:2px;z-index:4}#chords button{width:28px;height:30px;border-radius:9px;background:#f3e4cd;color:#2a1c15;font:700 12.5px "Segoe UI",sans-serif;transition:transform .25s cubic-bezier(.3,1.6,.5,1)}#chords button[aria-pressed=true]{background:#e08a5b;transform:translateY(-5px)}
#board{left:452px;top:74px;width:272px;height:210px;border:11px solid #8a5a40;border-radius:8px;background:#23332c;box-shadow:0 12px 0 -5px #0003;overflow:hidden}#board canvas{display:block;width:250px;height:188px;cursor:crosshair;touch-action:none}#board span{position:absolute;left:0;right:0;top:78px;text-align:center;font:italic 17px "Segoe Script",cursive;color:#e9f1ea88;pointer-events:none}
#chk{left:470px;top:290px;display:flex;gap:8px;z-index:4}#chk button{width:34px;height:13px;border-radius:4px;background:var(--c);transition:transform .2s}#chk button[aria-pressed=true]{transform:translateY(-5px)}#chk .er{width:52px;height:18px;margin-top:-3px;background:#d9a566;color:#3a2317;font:700 10px "Segoe UI",sans-serif}
#shelf{left:890px;top:92px;width:262px;height:300px;border-radius:8px;background:#6a4230;box-shadow:inset 0 0 0 9px #7d503a}#shelf i{position:absolute;left:8px;right:8px;height:9px;background:#8d5c43}#shelf button{position:absolute;bottom:auto;border-radius:3px 3px 0 0;transition:transform .35s cubic-bezier(.3,1.5,.5,1);background:var(--c)!important;box-shadow:inset 0 9px 0 #0002,inset 0 -9px 0 #0002}#shelf button:hover{transform:translateY(-6px)}#shelf button.out{transform:translateY(-16px) rotate(-7deg)}
#page{left:884px;top:402px;width:276px;min-height:64px;z-index:22;padding:12px 16px;border-radius:6px 14px 14px 6px;background:#f6ecd8;color:#3a2a1c;font:500 14px/1.45 Georgia,serif;box-shadow:inset 8px 0 14px -8px #0004,0 14px 24px -14px #000;opacity:0;transform:translateY(-10px) rotate(-2deg);transition:opacity .3s,transform .45s cubic-bezier(.3,1.5,.5,1);pointer-events:none}#page.on{opacity:1;transform:rotate(1deg)}
#table{left:906px;top:536px;width:240px;height:74px}
#kettle{left:926px;top:462px;width:108px;height:86px;z-index:8;cursor:pointer;touch-action:none;transition:left .4s cubic-bezier(.3,.9,.3,1.1),top .4s cubic-bezier(.3,.9,.3,1.1),transform .3s}#kettle.on{transition:transform .2s;cursor:grabbing;z-index:40}#kettle.tilt{transform:rotate(30deg)}#kettle svg,#mug svg{width:100%;height:100%;overflow:visible}
#mug{left:1056px;top:492px;width:64px;height:54px;z-index:7;cursor:pointer}
#temp{left:940px;top:552px;width:78px;height:7px;border-radius:5px;background:#0005;overflow:hidden;z-index:9;opacity:0;transition:opacity .3s}#temp.on{opacity:1}#temp i{display:block;height:100%;width:100%;background:#ffb45e;transform-origin:0;transform:scaleX(0)}
.stm{width:14px;height:14px;border-radius:50%;background:#ffffff80;z-index:30;pointer-events:none;animation:stm 1.5s ease-out forwards}@keyframes stm{from{opacity:.8;transform:scale(.4)}to{opacity:0;transform:translate(var(--dx),-70px) scale(1.8)}}
#chime{left:556px;top:66px;width:56px;height:130px;z-index:5;cursor:pointer}#chime rect{transform-origin:top;transform-box:fill-box}#chime.ring rect{animation:sw 1.4s ease-out}#chime.ring rect:nth-of-type(2){animation-delay:.08s}#chime.ring rect:nth-of-type(3){animation-delay:.16s}@keyframes sw{15%{transform:rotate(14deg)}35%{transform:rotate(-10deg)}55%{transform:rotate(6deg)}75%{transform:rotate(-3deg)}}
#win>svg{transition:transform .6s cubic-bezier(.2,.9,.3,1)}
.night #nkd{opacity:1}#nkd{left:-1200px;top:-900px;width:3600px;height:1600px;z-index:15;pointer-events:none;opacity:0;background:radial-gradient(ellipse 560px 430px at 1450px 1370px,#0a0c2600 0,#0a0c2650 50%,#0a0c2699 100%)}.night:not(.fire) #nkd{background:#0a0c2650}.at2 #hint{visibility:hidden}
@media(prefers-reduced-motion:reduce){#world{transition:none}.flame path,#glow{animation:none!important}}`;
  document.head.append(css);

  /* ---------- дві зони поруч ---------- */
  const world = document.createElement("div"), z1 = document.createElement("div"), z2 = document.createElement("div");
  world.id = "world"; z1.id = "z1"; z2.id = "z2"; z1.className = z2.className = "zone";
  B.insertBefore(world, B.firstChild); world.append(z1, z2); z1.append(document.querySelector(".wall"), document.querySelector(".floor"), st);
  z2.innerHTML = `<div class="wall2"></div><div class="floor"></div><div id="nk">
    <div id="board"><canvas width="250" height="188" aria-label="Грифельна дошка: малюй"></canvas><span>намалюй щось</span></div>
    <div id="chk">${["#f4f7f2", "#f6c7b0", "#bfe3f0", "#f7e08a"].map((c, i) => `<button style="--c:${c}" data-c="${c}" aria-label="Крейда ${i + 1}" aria-pressed="${!i}"></button>`).join("")}<button class="er" data-er>стерти</button></div>
    <div id="shelf"><i style="top:92px"></i><i style="top:188px"></i><i style="top:284px"></i></div><div id="page" role="status"></div>
    <div id="fp"><svg viewBox="0 0 340 346"><rect x="20" y="40" width="300" height="306" rx="8" fill="#9a5744"/><g stroke="#83463a" stroke-width="3">${[80, 120, 160, 200, 240, 280, 320].map((y, r) => `<path d="M20 ${y}h300"/>` + [0, 1, 2, 3, 4].map((i) => `<path d="M${50 + i * 62 + (r % 2) * 30} ${y - 40}v40"/>`).join("")).join("")}</g><rect x="0" y="22" width="340" height="26" rx="6" fill="#d9b48a"/><path d="M76 346V190q0-70 94-70t94 70v156z" fill="#24130f"/><g class="flame" style="transform-origin:50% 100%"><path d="M112 322q-8-50 24-78 0 32 22 36-10-64 34-104-4 46 22 66 18-10 16-34 30 46 4 114z" fill="#ff8a3d"/><path d="M138 322q-6-34 18-54 2 20 16 22-4-38 22-62 0 30 16 46 12-4 14-20 14 36-4 68z" fill="#ffc24d"/><path d="M160 322q-6-22 14-38 0 16 12 18 2-16 14-26 12 22-2 46z" fill="#fff0b8"/></g><path d="M104 326l128-14M110 312l122 18" stroke="#6a3f25" stroke-width="16" stroke-linecap="round"/><g id="wood"></g><rect x="56" y="338" width="228" height="8" fill="#c9a27c"/><path d="M40 22V2h14v20M60 22V8h10v14" stroke="#f3e4cd" stroke-width="3" fill="#f3e4cd"/><path d="M268 22q-4-26 14-26t14 26z" fill="#4f8f9c"/></svg></div>
    <div id="basket"></div>
    <div id="chair"><svg viewBox="0 0 196 208"><path d="M30 196l-6 12M166 196l6 12" stroke="#4c2d20" stroke-width="10" stroke-linecap="round"/><rect x="26" y="0" width="144" height="150" rx="44" fill="#c4644d"/><rect x="42" y="18" width="112" height="110" rx="32" fill="#d17459"/><rect x="0" y="92" width="44" height="90" rx="20" fill="#b4573f"/><rect x="152" y="92" width="44" height="90" rx="20" fill="#b4573f"/><rect x="24" y="126" width="148" height="72" rx="22" fill="#c4644d"/><rect x="34" y="124" width="128" height="34" rx="16" fill="#e08a6b"/><rect x="62" y="70" width="72" height="56" rx="18" fill="#e8cfa6" transform="rotate(-8 98 98)"/></svg></div>
    <div id="chords">${["Am", "C", "G", "Em", "F"].map((c, i) => `<button data-ch="${c}" aria-pressed="${!i}">${c}</button>`).join("")}</div>
    <div id="gtr" role="button" tabindex="0" aria-label="Гітара: проведи по струнах"><svg viewBox="0 0 110 356"><rect x="46" y="20" width="18" height="190" fill="#5a3626"/><rect x="40" y="0" width="30" height="38" rx="6" fill="#4a2c20"/><path d="M55 160c-30 0-40 22-34 48 4 16-19 28-19 68 0 48 23 76 53 76s53-28 53-76c0-40-23-52-19-68 6-26-4-48-34-48z" fill="#d99a55"/><path d="M55 160c-30 0-40 22-34 48 4 16-19 28-19 68 0 48 23 76 53 76" fill="#c98743"/><circle cx="55" cy="248" r="23" fill="#3a231a"/><circle cx="55" cy="248" r="28" fill="none" stroke="#8a5a3f" stroke-width="3"/><rect x="34" y="302" width="42" height="11" rx="4" fill="#4a2c20"/>${[0, 1, 2, 3, 4, 5].map((i) => `<path class="s" d="M${47 + i * 3.2} 30V306"/>`).join("")}</svg></div>
    <div id="table"><svg viewBox="0 0 240 74" width="240" height="74"><rect y="6" width="240" height="14" rx="6" fill="#8d5c43"/><path d="M22 20v52M218 20v52" stroke="#6a4230" stroke-width="11" stroke-linecap="round"/></svg></div>
    <div id="kettle" role="button" tabindex="0" aria-label="Чайник: натисни, щоб закипів, потім потягни до чашки"><svg viewBox="0 0 108 86"><path d="M30 26q24-34 48 0" fill="none" stroke="#2f5350" stroke-width="7" stroke-linecap="round"/><path d="M20 82q-12-52 34-56 46 4 34 56z" fill="#4f8f87"/><path d="M84 52l22-20 3 7-20 30z" fill="#3f756f"/><rect x="42" y="18" width="24" height="10" rx="4" fill="#d9a566"/><path d="M30 46q4-12 16-14" stroke="#fff" stroke-width="5" stroke-linecap="round" fill="none" opacity=".5"/></svg></div>
    <div id="mug" role="button" tabindex="0" aria-label="Чашка: натисни, щоб відпити"></div><div id="temp"><i></i></div>
    <i id="glow"></i><i id="nkd"></i></div>`;
  const sw = document.createElement("div"); sw.id = "zsw"; sw.innerHTML = '<i></i><button type="button" data-z="1">Кімната</button><button type="button" data-z="2">Куточок</button>'; B.append(sw);
  const $ = (s) => document.querySelector(s), nk = $("#nk");
  // світло й вітрові дзвіночки в першій кімнаті
  const chime = document.createElement("button"); chime.id = "chime"; chime.setAttribute("aria-label", "Дзвіночки"); chime.innerHTML = '<svg viewBox="0 0 56 130" width="56" height="130"><path d="M28 0v18" stroke="#4d3025" stroke-width="3"/><rect x="6" y="16" width="44" height="9" rx="4" fill="#d9a566"/><rect x="10" y="24" width="7" height="62" rx="3" fill="#dfe6ee"/><rect x="24" y="24" width="7" height="86" rx="3" fill="#c9d4e0"/><rect x="38" y="24" width="7" height="72" rx="3" fill="#dfe6ee"/></svg>'; st.append(chime);

  let k = 1; const fit = () => { k = Math.min(innerWidth / 1230, innerHeight / 680); nk.style.transform = `translateX(-50%) scale(${k})`; }; addEventListener("resize", fit); fit();
  const pos = (e, el = nk) => { const r = el.getBoundingClientRect(); return { x: (e.clientX - r.left) / k, y: (e.clientY - r.top) / k }; };
  function zone(n) { B.classList.toggle("at2", n === 2); LS("skynet.chillZone", n); z1.inert = n === 2; z2.inert = n !== 2; dispatchEvent(new Event("resize")); setTimeout(() => dispatchEvent(new Event("resize")), 950); }
  sw.onclick = (e) => { const b = e.target.closest("[data-z]"); if (b) zone(+b.dataset.z); };
  addEventListener("keydown", (e) => { if (e.target.matches("input,textarea")) return; if (e.key === "ArrowRight" && !e.target.closest("[role=slider]")) zone(2); if (e.key === "ArrowLeft" && !e.target.closest("[role=slider]")) zone(1); });
  zone(+LS("skynet.chillZone") === 2 ? 2 : 1);

  /* ---------- звук ---------- */
  let ac = null; const vol = () => (M ? M.vol : 0.6);
  function note(freq, dur = 1.1, type = "triangle", g = 0.16, at = 0) { try { ac = ac || new AudioContext(); if (ac.state !== "running") ac.resume(); const t = ac.currentTime + at, o = ac.createOscillator(), a = ac.createGain(); o.type = type; o.frequency.value = freq; a.gain.setValueAtTime(0, t); a.gain.linearRampToValueAtTime(g * vol(), t + 0.006); a.gain.exponentialRampToValueAtTime(0.0001, t + dur); o.connect(a).connect(ac.destination); o.start(t); o.stop(t + dur + 0.05); } catch (_) {} }
  function reward(key, a, n, x, y) { if (!S.reward(key, a, n)) return; const c = document.createElement("i"); c.className = "puff coin"; c.textContent = "+" + a; c.style.cssText = `left:${x}px;top:${y}px;position:absolute`; (B.classList.contains("at2") ? nk : st).append(c); setTimeout(() => c.remove(), 1100); if (M) M.fx("coin"); }
  const steam = (x, y) => { const e = document.createElement("i"); e.className = "stm"; e.style.cssText = `left:${x}px;top:${y}px`; e.style.setProperty("--dx", (Math.random() * 30 - 15).toFixed(0) + "px"); nk.append(e); setTimeout(() => e.remove(), 1500); };

  let chimeT = 0; const ring = () => { if (performance.now() - chimeT < 700) return; chimeT = performance.now(); chime.classList.remove("ring"); void chime.offsetWidth; chime.classList.add("ring"); [1318, 1568, 1976].forEach((f, i) => note(f, 1.8, "sine", 0.07, i * 0.09)); };
  chime.onpointerenter = ring; chime.onclick = ring;
  let lt = 0; st.addEventListener("pointermove", (e) => { const t = performance.now(); if (t - lt < 90) return; lt = t; const v = $("#win>svg"); if (v) { const p = pos(e, st); v.style.transform = `scale(1.08) translate(${clamp((600 - p.x) / 70, -10, 10)}px,${clamp((340 - p.y) / 70, -6, 6)}px)`; } });

  /* ---------- камін ---------- */
  let logs = 0, burn = 0, crack = 0; const fp = $("#fp");
  function fire(n) { logs = clamp(n, 0, 3); B.classList.toggle("fire", logs > 0); fp.style.setProperty("--fs", (0.7 + logs * 0.18).toFixed(2)); clearInterval(crack); clearTimeout(burn); if (!logs) return;
    crack = setInterval(() => { if (B.classList.contains("at2") && !document.hidden && Math.random() < 0.55) note(120 + Math.random() * 900, 0.04, "square", 0.025); }, 280); burn = setTimeout(() => fire(logs - 1), 150000); } // одне поліно горить 2,5 хвилини
  function newLog() {
    const l = document.createElement("i"); l.className = "log"; l.setAttribute("role", "button"); l.tabIndex = 0; l.setAttribute("aria-label", "Поліно: кинь у камін"); nk.append(l); let d = null;
    const feed = () => { l.remove(); fire(logs + 1); note(90, 0.5, "sine", 0.3); for (let i = 0; i < 4; i++) setTimeout(() => steam(230 + Math.random() * 40, 470), i * 90); reward("fire", 10, "Вогонь у каміні", 250, 430); setTimeout(newLog, 700); };
    l.onpointerdown = (e) => { const p = pos(e); d = { x: p.x - l.offsetLeft, y: p.y - l.offsetTop, m: p }; l.setPointerCapture(e.pointerId); l.classList.add("on"); };
    l.onpointermove = (e) => { if (!d) return; const p = pos(e); l.style.left = p.x - d.x + "px"; l.style.top = p.y - d.y + "px"; };
    l.onpointerup = (e) => { if (!d) return; const p = pos(e), moved = Math.hypot(p.x - d.m.x, p.y - d.m.y); d = null; l.classList.remove("on"); if (moved < 8 || (p.x > 130 && p.x < 370 && p.y > 370 && p.y < 620)) feed(); else { l.style.left = ""; l.style.top = ""; } };
    l.onkeydown = (e) => { if (e.key === "Enter") feed(); };
  }
  newLog();

  /* ---------- гітара: проведи по струнах ---------- */
  const CH = { Am: [110, 164.8, 220, 261.6, 329.6, 440], C: [130.8, 164.8, 196, 261.6, 329.6, 392], G: [98, 123.5, 146.8, 196, 246.9, 392], Em: [82.4, 123.5, 164.8, 196, 246.9, 329.6], F: [87.3, 130.8, 174.6, 220, 261.6, 349.2] };
  let chord = "Am", last = null, plucks = 0; const strings = [...document.querySelectorAll("#gtr .s")];
  function pluck(i, at = 0) { note(CH[chord][i], 1.4, "triangle", 0.15, at); note(CH[chord][i] * 2, 0.5, "sine", 0.03, at); const s = strings[i]; setTimeout(() => { s.classList.remove("v"); void s.getBoundingClientRect(); s.classList.add("v"); }, at * 1000); if (++plucks === 24) reward("strum", 10, "Пісня на гітарі", 790, 200); }
  const gtr = $("#gtr");
  gtr.onpointermove = (e) => { const x = (pos(e).x - 762); if (last != null) strings.forEach((_, i) => { const sx = 47 + i * 3.2; if ((last - sx) * (x - sx) <= 0 && last !== x) pluck(i); }); last = x; };
  gtr.onpointerleave = () => { last = null; };
  const strum = () => CH[chord].forEach((_, i) => pluck(i, i * 0.045)); gtr.onclick = strum; gtr.onkeydown = (e) => { if (e.key === "Enter") strum(); };
  $("#chords").onclick = (e) => { const b = e.target.closest("[data-ch]"); if (!b) return; chord = b.dataset.ch; document.querySelectorAll("#chords button").forEach((x) => x.setAttribute("aria-pressed", x === b)); strum(); };

  /* ---------- дошка ---------- */
  const cv = $("#board canvas"), g = cv.getContext("2d"), tipT = $("#board span"); let col = "#f4f7f2", pen = null;
  const saved = LS("skynet.chalk"); if (saved) { const im = new Image(); im.onload = () => g.drawImage(im, 0, 0); im.src = saved; tipT.hidden = true; }
  const bp = (e) => { const r = cv.getBoundingClientRect(); return [((e.clientX - r.left) / r.width) * 250, ((e.clientY - r.top) / r.height) * 188]; };
  cv.onpointerdown = (e) => { pen = bp(e); cv.setPointerCapture(e.pointerId); tipT.hidden = true; };
  cv.onpointermove = (e) => { if (!pen) return; const p = bp(e); g.lineCap = "round"; g.strokeStyle = col; for (let i = 0; i < 3; i++) { g.globalAlpha = i ? 0.3 : 0.85; g.lineWidth = i ? 1.4 : 3; const j = () => (i ? Math.random() * 3 - 1.5 : 0); g.beginPath(); g.moveTo(pen[0] + j(), pen[1] + j()); g.lineTo(p[0] + j(), p[1] + j()); g.stroke(); } pen = p; };
  cv.onpointerup = cv.onpointercancel = () => { if (pen) LS("skynet.chalk", cv.toDataURL()); pen = null; };
  $("#chk").onclick = (e) => { const b = e.target.closest("button"); if (!b) return; if (b.dataset.er !== undefined) { g.clearRect(0, 0, 250, 188); LS("skynet.chalk", ""); tipT.hidden = false; return; } col = b.dataset.c; document.querySelectorAll("#chk [data-c]").forEach((x) => x.setAttribute("aria-pressed", x === b)); };

  /* ---------- книжки ---------- */
  const LINES = ["Відпочинок теж є частиною роботи. Просто тихою.", "Якщо не знаєш, з чого почати, почни з найменшого.", "Чай холоне швидше, ніж приходить натхнення. Пий зараз.", "Сьогодні можна зробити одну річ. Зате добре.", "Кіт уже все зрозумів: спочатку полежати.", "Подивися у вікно двадцять секунд. Очі подякують.", "Помилка означає, що ти дійшов до цікавого місця.", "Напиши другові. Просто так.", "Вода в склянці поруч. Це знак.", "Завтрашньому тобі буде легше, якщо лягти вчасно.", "Маленький крок щодня обганяє великий колись.", "Музика без слів. Двадцять хвилин. Без телефона."];
  const COLS = ["#c4644d", "#e8c48a", "#4f8f87", "#7a6aa8", "#d9a566", "#6f8fae", "#9dbf8a", "#b5527a"];
  const shelf = $("#shelf"), page = $("#page"); let bi = 0, pt = 0;
  [[18, 92], [114, 188], [210, 284]].forEach(([top, bot], row) => { let x = 20; for (let i = 0; x < 228; i++) { const w = 17 + ((i * 7 + row * 5) % 13), h = 54 + ((i * 11 + row * 3) % 18); if (x + w > 242) break; const b = document.createElement("button"); b.style.cssText = `left:${x}px;top:${bot - h}px;width:${w}px;height:${h}px;--c:${COLS[(i + row * 3) % COLS.length]}`; b.setAttribute("aria-label", "Книжка"); b.dataset.n = (bi++) % LINES.length; shelf.append(b); x += w + 3; } });
  shelf.onclick = (e) => { const b = e.target.closest("button"); if (!b) return; shelf.querySelectorAll(".out").forEach((x) => x.classList.remove("out")); b.classList.add("out"); note(300, 0.12, "sine", 0.08); page.textContent = LINES[+b.dataset.n]; page.classList.add("on"); clearTimeout(pt); pt = setTimeout(() => { page.classList.remove("on"); b.classList.remove("out"); }, 7000); };

  /* ---------- чайник і чашка ---------- */
  const kettle = $("#kettle"), mug = $("#mug"), temp = $("#temp"), bar = temp.firstElementChild; let heat = 0, boil = 0, tea = +(LS("skynet.tea") || 0), kd = null, fill = 0;
  const drawMug = () => { mug.innerHTML = `<svg viewBox="0 0 64 54"><path d="M46 14q18-2 14 14t-18 12" fill="none" stroke="#e8cfa6" stroke-width="7"/><path d="M4 6h46v30q0 16-23 16T4 36z" fill="#f3e4cd"/><ellipse cx="27" cy="7" rx="23" ry="6" fill="#d8c4a5"/>${tea > 0.04 ? `<ellipse cx="27" cy="${7 + (1 - tea) * 3}" rx="${14 + tea * 6}" ry="${2 + tea * 3}" fill="#a5622e"/>` : ""}<path d="M14 26q6-7 13 0t13 0" stroke="#e08a5b" stroke-width="3" fill="none" stroke-linecap="round"/></svg>`; LS("skynet.tea", tea); };
  drawMug();
  function heatUp() { if (boil || heat >= 1) return; temp.classList.add("on"); note(200, 0.2, "sine", 0.1); boil = setInterval(() => { heat = Math.min(1, heat + 0.025); bar.style.transform = `scaleX(${heat})`; if (heat > 0.4) steam(1024, 470); if (heat >= 1) { clearInterval(boil); boil = 0; note(1760, 1.2, "sine", 0.09); note(1745, 1.2, "sine", 0.07); } }, 140); }
  kettle.onpointerdown = (e) => { const p = pos(e); kd = { x: p.x - kettle.offsetLeft, y: p.y - kettle.offsetTop, s: p, m: 0 }; kettle.setPointerCapture(e.pointerId); };
  kettle.onpointermove = (e) => { if (!kd) return; const p = pos(e); kd.m = Math.max(kd.m, Math.hypot(p.x - kd.s.x, p.y - kd.s.y)); if (kd.m < 8 || heat < 1) return; kettle.classList.add("on"); temp.classList.remove("on"); const x = p.x - kd.x, y = p.y - kd.y; kettle.style.left = x + "px"; kettle.style.top = y + "px"; const near = Math.abs(x + 108 - 1070) < 50 && y < 480 && y > 380; kettle.classList.toggle("tilt", near);
    clearInterval(fill); fill = 0; if (near) fill = setInterval(() => { tea = Math.min(1, tea + 0.06); drawMug(); steam(1082, 486); note(500 + tea * 500, 0.08, "sine", 0.05); if (tea >= 1) { clearInterval(fill); fill = 0; heat = 0; bar.style.transform = "scaleX(0)"; reward("tea", 10, "Чашка чаю", 1070, 440); } }, 110); };
  const putBack = () => { if (!kd) return; const m = kd.m; kd = null; clearInterval(fill); fill = 0; kettle.classList.remove("on", "tilt"); kettle.style.left = ""; kettle.style.top = ""; if (m < 8) heatUp(); else if (heat < 1) heatUp(); };
  kettle.onpointerup = putBack; kettle.onpointercancel = putBack; kettle.onkeydown = (e) => { if (e.key !== "Enter") return; if (heat < 1) heatUp(); else { tea = 1; heat = 0; bar.style.transform = "scaleX(0)"; temp.classList.remove("on"); drawMug(); } };
  const sip = () => { if (tea <= 0.04) return; tea = Math.max(0, tea - 0.25); drawMug(); note(180, 0.25, "sine", 0.12); steam(1080, 480); }; mug.onclick = sip; mug.onkeydown = (e) => { if (e.key === "Enter") sip(); };
  setInterval(() => { if (tea > 0.5 && B.classList.contains("at2") && !document.hidden) steam(1076 + Math.random() * 14, 480); }, 900);
  addEventListener("pagehide", () => { try { ac && ac.close(); } catch (_) {} });
})();
