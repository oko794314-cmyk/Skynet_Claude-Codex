/* Своя «фішка» в кожному розділі: перепустка на шнурку, комутатор плагінів, прожектор у маркеті, маскот у чаті,
   картотека в порожніх нотатках і тумблери в опціях. Головну не чіпає. */
(() => {
  "use strict";
  const calm = () => matchMedia("(prefers-reduced-motion:reduce)").matches;
  const esc = (x) => String(x ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

  /* ---------- акаунт: перепустка, яка гойдається ---------- */
  function badge(room) {
    const hero = room.querySelector(".ac-hero"); if (!hero || room.querySelector(".fl-pass")) return;
    const el = document.createElement("div"); el.className = "fl-pass"; el.title = "Смикни перепустку";
    el.innerHTML = `<div class="fl-rope"></div><div class="fl-card"><i class="fl-hole"></i><i class="fl-ph"></i><b></b><small></small><em>SKYNET · ПЕРЕПУСТКА</em></div>`;
    room.querySelector(".ac-in").append(el);
    const fill = () => { const a = window.SkAccount ? window.SkAccount.get() : {}, ph = el.querySelector(".fl-ph"); ph.style.backgroundImage = a.avatar ? `url("${a.avatar}")` : ""; ph.textContent = a.avatar ? "" : (a.name || "S").trim().charAt(0).toUpperCase(); el.querySelector("b").textContent = a.name || "Без імені"; el.querySelector("small").textContent = a.nick ? "@" + a.nick : "власник цього комп'ютера"; };
    fill(); addEventListener("sk-account", fill);
    let a = calm() ? 0 : 0.35, v = 0, raf = 0, last = 0, held = null;
    const step = (t) => {
      const dt = Math.min(0.033, (t - last) / 1000 || 0.016); last = t;
      if (held == null) { v += (-22 * Math.sin(a) - 1.1 * v) * dt; a += v * dt; }
      el.style.transform = `rotate(${a}rad)`;
      raf = el.isConnected && (held != null || Math.abs(a) > 0.004 || Math.abs(v) > 0.01) ? requestAnimationFrame(step) : 0;
    };
    const go = () => { if (!raf) { last = performance.now(); raf = requestAnimationFrame(step); } };
    el.addEventListener("pointerdown", (e) => { e.preventDefault(); e.stopPropagation(); held = a; el.setPointerCapture(e.pointerId); go(); });
    el.addEventListener("pointermove", (e) => { if (held == null) return; const r = el.parentElement.getBoundingClientRect(), x = r.left + el.offsetLeft + el.offsetWidth / 2, y = r.top + el.offsetTop; const next = Math.max(-1.1, Math.min(1.1, Math.atan2(x - e.clientX, Math.max(40, e.clientY - y)))); v = (next - a) * 14; a = next; });
    const drop = () => { held = null; go(); }; el.addEventListener("pointerup", drop); el.addEventListener("pointercancel", drop);
    go();
  }

  /* ---------- маркет: прожектор за курсором ---------- */
  function spot(room) {
    if (room.dataset.fl) return; room.dataset.fl = "1";
    room.addEventListener("pointermove", (e) => { const r = room.getBoundingClientRect(); room.style.setProperty("--sx", e.clientX - r.left + "px"); room.style.setProperty("--sy", e.clientY - r.top + "px"); }, { passive: true });
    const l = document.createElement("i"); l.className = "fl-spot"; room.append(l);
  }

  /* ---------- плагіни: гніздо й кабель, по якому біжить струм ---------- */
  function cable(card) {
    const btn = card.querySelector(".pbtn2"), on = !!btn && !/Встановити|Встановлюю|Docker|Потріб/i.test(btn.textContent);
    card.classList.toggle("fl-live", on);
    if (card.querySelector(".fl-cab")) return;
    const c = document.createElementNS("http://www.w3.org/2000/svg", "svg"); c.setAttribute("class", "fl-cab"); c.setAttribute("viewBox", "0 0 120 40"); c.setAttribute("aria-hidden", "true");
    c.innerHTML = '<circle class="jack" cx="108" cy="12" r="8"/><circle class="hole" cx="108" cy="12" r="3"/><path class="wire" d="M4 34C40 44 52 6 100 12"/><path class="flow" d="M4 34C40 44 52 6 100 12"/><rect class="plug" x="92" y="7" width="12" height="10" rx="3"/>';
    card.append(c);
  }

  /* ---------- чат: маскот дивиться, як ти пишеш ---------- */
  function pal(orb) {
    if (!window.NvMascot) return;
    const b = document.createElement("button"); b.type = "button"; b.className = "fl-pal"; b.title = "Погладь мене";
    b.innerHTML = window.NvMascot.svg({ size: 104, state: "wave" }); orb.replaceWith(b);
    const m = b.firstElementChild; setTimeout(() => window.NvMascot.set(m, "idle"), 1700);
    b.addEventListener("click", (e) => { e.stopPropagation(); window.NvMascot.set(m, "happy"); setTimeout(() => window.NvMascot.set(m, "idle"), 1500); });
  }
  let calmT = 0;
  addEventListener("input", (e) => {
    const t = e.target; if (!t.matches || !t.matches("textarea,input")) return;
    const box = t.closest(".chatwrap"), m = box && box.querySelector(".fl-pal .msc"); if (!m) return;
    const g = m.querySelector(".look"); if (g) g.style.translate = `${Math.max(-4, Math.min(4, (t.value.length - 24) / 6))}px 4px`;
    clearTimeout(calmT); calmT = setTimeout(() => { if (g) g.style.translate = "0 0"; }, 1600);
  }, true);

  /* ---------- нотатки: порожня картотека з прикладами ---------- */
  const IDEAS = ["Купити молоко й каву", "Ідея: сценарій «ранок»", "Подзвонити о 18:00", "Книжка, яку радили"];
  function cardsEmpty(none) {
    if (none.dataset.fl) return; none.dataset.fl = "1";
    const box = document.createElement("div"); box.className = "fl-idx";
    box.innerHTML = IDEAS.map((t, i) => `<button type="button" style="--i:${i}" data-idea="${esc(t)}"><i></i><span>${esc(t)}</span></button>`).join("");
    box.addEventListener("click", (e) => { const b = e.target.closest("[data-idea]"), host = none.closest(".notesHost"), inp = host && host.querySelector(".nn-in"); if (b && inp) { inp.value = b.dataset.idea; inp.focus(); inp.dispatchEvent(new Event("input", { bubbles: true })); } });
    none.after(box);
  }

  let queued = false;
  function sweep() {
    queued = false;
    document.querySelectorAll(".nv-ac").forEach(badge);
    document.querySelectorAll(".nv-mk").forEach(spot);
    document.querySelectorAll(".pgrid .pcard2").forEach(cable);
    document.querySelectorAll(".msgs .nc-orb").forEach(pal);
    document.querySelectorAll(".notesHost .nn-none").forEach(cardsEmpty);
    document.querySelectorAll(".fl-idx").forEach((b) => { if (!b.previousElementSibling || !b.previousElementSibling.matches(".nn-none") || b.previousElementSibling.hidden) b.remove(); });
  }
  new MutationObserver(() => { if (!queued) { queued = true; requestAnimationFrame(sweep); } }).observe(document.body, { childList: true, subtree: true });
  sweep();

  const css = document.createElement("style");
  css.textContent = `
.nv-ac .ac-in{position:relative}
.fl-pass{position:absolute;right:150px;top:0;width:128px;z-index:6;transform-origin:50% 0;cursor:grab;touch-action:none;user-select:none}.fl-pass:active{cursor:grabbing}
.fl-rope{height:46px;width:30px;margin:0 auto;border:3px solid var(--acc);border-top:0;border-radius:0 0 50% 50%/0 0 100% 100%;clip-path:polygon(0 0,100% 0,62% 100%,38% 100%)}
.fl-card{display:flex;flex-direction:column;align-items:center;gap:4px;margin-top:-4px;padding:10px 10px 8px;border-radius:14px;background:linear-gradient(160deg,#fbf4ea,#e6d8c4);color:#2a1d14;box-shadow:0 16px 30px -14px #000}
.fl-hole{width:30px;height:5px;border-radius:5px;background:#2a1d1455}.fl-ph{width:58px;height:58px;border-radius:16px;display:grid;place-items:center;font:800 24px/1 "Segoe UI",sans-serif;font-style:normal;background:var(--acc) center/cover}
.fl-card b{font-size:13px;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.fl-card small{font-size:10px;opacity:.65;text-align:center}.fl-card em{font-style:normal;font-size:8px;letter-spacing:.14em;opacity:.5;border-top:1px dashed #2a1d1444;padding-top:5px;margin-top:2px;width:100%;text-align:center}
@media(max-width:1100px){.fl-pass{display:none}}
.nv-mk{position:relative}.fl-spot{position:absolute;inset:0;pointer-events:none;z-index:4;background:radial-gradient(circle 190px at var(--sx,30%) var(--sy,30%),#fff0 0,#fff0 35%,#0006 100%);mix-blend-mode:multiply;transition:opacity .3s}.nv-mk:not(:hover) .fl-spot{opacity:0}
.pcard2{position:relative}.fl-cab{position:absolute;right:10px;top:8px;width:96px;height:32px;fill:none;pointer-events:none}
.fl-cab .jack{fill:#0006;stroke:var(--line)}.fl-cab .hole{fill:#000}.fl-cab .wire{stroke:rgba(255,255,255,.18);stroke-width:4;stroke-linecap:round}.fl-cab .plug{fill:#6b6560;transform:translate(-22px,6px);transition:transform .45s cubic-bezier(.3,1.7,.5,1)}
.fl-cab .wire{clip-path:inset(0 26% 0 0)}.fl-cab .flow{display:none;stroke:var(--acc);stroke-width:2.5;stroke-dasharray:5 11;animation:flcur .7s linear infinite}
.fl-live .fl-cab .wire{clip-path:none;stroke:color-mix(in srgb,var(--acc) 40%,#333)}.fl-live .fl-cab .plug{fill:var(--acc);transform:none}.fl-live .fl-cab .flow{display:block}.fl-live{box-shadow:0 0 0 1px color-mix(in srgb,var(--acc) 40%,transparent),0 14px 30px -20px var(--acc)!important}
@keyframes flcur{to{stroke-dashoffset:-16}}
.fl-pal{border:0;background:none;padding:0;cursor:pointer;flex:none;line-height:0}
.fl-idx{display:flex;justify-content:center;padding:6px 0 30px;perspective:800px}
.fl-idx button{position:relative;width:150px;height:104px;margin-left:-34px;padding:30px 14px 10px;border:0;border-radius:10px;background:repeating-linear-gradient(#f6efe2 0 17px,#d9cdb8 17px 18px);color:#3a2b1e;font:600 12.5px/1.45 "Segoe UI",sans-serif;text-align:left;box-shadow:0 12px 24px -12px #000;rotate:calc((var(--i) - 1.5) * 5deg);cursor:pointer;transition:translate .3s cubic-bezier(.3,1.7,.5,1),rotate .3s;animation:flin .5s calc(var(--i) * .07s) both}
.fl-idx button:first-child{margin-left:0}.fl-idx button i{position:absolute;left:12px;top:-9px;width:46px;height:16px;border-radius:7px 7px 0 0;background:var(--acc)}.fl-idx button:hover{translate:0 -22px;rotate:0deg;z-index:2}
@keyframes flin{from{opacity:0;translate:0 30px}}
/* опції: тумблери, як на пульті */
.s3 .s3-sw{width:46px;height:26px;border-radius:8px;background:linear-gradient(#0007,#0002);border:1px solid var(--line);box-shadow:inset 0 2px 5px #0008}
.s3 .s3-sw::after{top:2px;left:3px;width:18px;height:20px;border-radius:5px;background:linear-gradient(90deg,#8d867e,#d8d2ca 45%,#8d867e);box-shadow:0 3px 6px #0009;transition:left .28s cubic-bezier(.3,1.8,.5,1)}
.s3 .s3-sw[aria-pressed="true"]::after{left:23px;background:linear-gradient(90deg,color-mix(in srgb,var(--acc) 70%,#000),var(--acc) 45%,color-mix(in srgb,var(--acc) 70%,#000))}
.s3 .s3-sw::before{content:"";position:absolute;right:-12px;top:10px;width:5px;height:5px;border-radius:50%;background:#555}.s3 .s3-sw[aria-pressed="true"]::before{background:#6ee79a;box-shadow:0 0 8px #6ee79a}
@media(prefers-reduced-motion:reduce){.fl-cab .flow,.fl-idx button{animation:none!important}}`;
  document.head.append(css);
})();
