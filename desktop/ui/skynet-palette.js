/* Skynet: власний колір для столу. До готових кольорів у Налаштуваннях → Інтерфейс додається «+»:
   відкривається власна «студія» — коло відтінків із живим попереднім переглядом на столі, hex-код і збереження кольору
   в палітру (права кнопка на збереженому кольорі — прибрати). Без стандартного вікна вибору кольору Windows. */
(() => {
  "use strict";
  const KEYS = { acc: { name: "інтерфейсу", sl: [60, 68] }, bg: { name: "фону", sl: [30, 34] } };
  const css = document.createElement("style");
  css.textContent = `
#skStudio{position:fixed;z-index:120;width:min(360px,calc(100vw - 24px));padding:16px;border-radius:18px;border:1px solid var(--line);background:var(--surf);color:var(--ink);box-shadow:0 26px 70px -18px rgba(0,0,0,.7);display:flex;gap:18px;align-items:center;
  opacity:0;transform:translateY(8px) scale(.96);pointer-events:none;transition:opacity .22s ease,transform .32s cubic-bezier(.2,.9,.25,1.1)}
#skStudio.on{opacity:1;transform:none;pointer-events:auto}
#skStudio .st-wrap{position:relative;flex:none;width:150px;height:150px}
#skStudio .st-wheel{position:absolute;inset:0;border-radius:50%;cursor:crosshair;touch-action:none;background:var(--wheel);-webkit-mask:radial-gradient(circle,transparent 0 44px,#000 45px);mask:radial-gradient(circle,transparent 0 44px,#000 45px)}
#skStudio .st-core{position:absolute;inset:36px;border-radius:50%;background:var(--c);box-shadow:inset 0 0 0 1px rgba(255,255,255,.14),0 8px 26px -8px var(--c);transition:background .1s}
#skStudio .st-knob{position:absolute;left:50%;top:50%;width:20px;height:20px;margin:-10px 0 0 -10px;border-radius:50%;background:var(--c);border:3px solid #fff;box-shadow:0 2px 10px rgba(0,0,0,.5);pointer-events:none;transition:transform .12s}
#skStudio .st-wrap.drag .st-knob{transform:var(--t) scale(1.22)!important}
#skStudio .st-side{display:flex;flex-direction:column;gap:9px;min-width:0;flex:1}
#skStudio .st-cap{font-size:11.5px;color:var(--mut);line-height:1.4}
#skStudio .st-ttl{font-size:13px;font-weight:600}
#skStudio input{width:100%;box-sizing:border-box;height:30px;border-radius:9px;border:1px solid var(--line);background:color-mix(in srgb,var(--ink) 5%,transparent);color:var(--ink);padding:0 10px;font:12.5px ui-monospace,Consolas,monospace;outline:none;transition:border-color .2s}
#skStudio input:focus{border-color:var(--acc)}
#skStudio .st-btns{display:flex;gap:8px}
#skStudio .st-b{flex:1;height:30px;border-radius:10px;border:1px solid var(--line);background:none;color:var(--ink);font:inherit;font-size:12px;cursor:pointer;transition:background .2s,transform .15s}
#skStudio .st-b:hover{background:color-mix(in srgb,var(--ink) 9%,transparent)}#skStudio .st-b:active{transform:scale(.95)}
#skStudio .st-b.st-go{background:var(--acc);color:#1a1410;border-color:transparent;font-weight:600}
.sk-sw button.plus{background:none!important;border:1.5px dashed var(--mut);color:var(--mut);display:grid;place-items:center;font-size:17px;line-height:1;transition:transform .3s cubic-bezier(.2,.9,.25,1.2),color .2s,border-color .2s}
.sk-sw button.plus:hover{color:var(--acc);border-color:var(--acc)}.sk-sw button.plus.open{transform:rotate(45deg);color:var(--acc);border-color:var(--acc);border-style:solid}
.sk-sw button.mine{animation:skMine .35s cubic-bezier(.2,.9,.25,1.2) both}@keyframes skMine{from{opacity:0;transform:scale(.4)}to{opacity:1;transform:none}}`;
  document.head.append(css);

  const hslHex = (h, s, l) => {
    h = ((h % 360) + 360) % 360; s /= 100; l /= 100;
    const k = (n) => (n + h / 30) % 12, a = s * Math.min(l, 1 - l), f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
    return "#" + [f(0), f(8), f(4)].map((x) => Math.round(255 * x).toString(16).padStart(2, "0")).join("");
  };
  const hexHue = (hex) => {
    const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || "").trim()); if (!m) return null;
    const v = parseInt(m[1], 16), r = (v >> 16 & 255) / 255, g = (v >> 8 & 255) / 255, b = (v & 255) / 255;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b); if (mx === mn) return 0;
    const d = mx - mn, h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return Math.round(((h * 60) + 360) % 360);
  };
  const desk = () => { ST.desks[ST.desk] = ST.desks[ST.desk] || {}; return ST.desks[ST.desk]; };
  const mine = (key) => ((ST.customHues = ST.customHues || {})[key] = ST.customHues[key] || []);
  const lit = (key, h) => `hsl(${h} ${KEYS[key].sl[0]}% ${KEYS[key].sl[1]}%)`;

  function apply(key, h) {
    desk()[key] = h; save();
    try { paint(); } catch (_) {} try { renderSide(); } catch (_) {} try { renderDesks(); } catch (_) {}
    try { document.querySelector("#spane-iface .sk-iface")?.removeAttribute("data-sig"); window.dispatchEvent(new Event("sk-recolor")); } catch (_) {}
  }

  /* «+» і збережені кольори — у кожному ряду палітри; ряд перемальовується разом із карткою, тож дописуємо щоразу */
  function decorate() {
    document.querySelectorAll(".sk-iface .sk-irow .sk-sw").forEach((sw) => {
      const first = sw.querySelector("[data-bg],[data-acc]"); if (!first) return;
      const key = first.hasAttribute("data-bg") ? "bg" : "acc";
      if (sw.dataset.ext) return; sw.dataset.ext = "1";
      const cur = desk()[key];
      mine(key).forEach((h) => {
        const b = document.createElement("button");
        b.type = "button"; b.className = "mine" + (+cur === h ? " on" : ""); b.style.setProperty("--c", lit(key, h)); b.setAttribute(`data-${key}`, h); b.title = "Свій колір · права кнопка — прибрати";
        sw.append(b);
      });
      const plus = document.createElement("button");
      plus.type = "button"; plus.className = "plus"; plus.dataset.studio = key; plus.textContent = "+"; plus.title = "Свій колір"; plus.setAttribute("aria-label", "Додати власний колір");
      sw.append(plus);
    });
    // поточний власний колір теж підсвічуємо
    document.querySelectorAll(".sk-iface .sk-sw .mine").forEach((b) => { const key = b.hasAttribute("data-bg") ? "bg" : "acc"; b.classList.toggle("on", +b.getAttribute("data-" + key) === desk()[key]); });
  }
  new MutationObserver(() => { if (document.querySelector(".sk-iface .sk-sw:not([data-ext])")) decorate(); }).observe(document.body, { childList: true, subtree: true });

  /* ---- студія ---- */
  const studio = document.createElement("div");
  studio.id = "skStudio"; studio.setAttribute("role", "dialog"); studio.setAttribute("aria-label", "Власний колір");
  studio.innerHTML = `<div class="st-wrap"><div class="st-wheel"></div><div class="st-core"></div><i class="st-knob"></i></div>
    <div class="st-side"><div class="st-ttl"></div><input spellcheck="false" aria-label="Hex-код" maxlength="7"><div class="st-cap">Крути коло або встав hex. Зміни видно на столі одразу.</div>
      <div class="st-btns"><button class="st-b st-go" data-add>Додати</button><button class="st-b" data-close>Готово</button></div></div>`;
  document.body.append(studio);
  const wrap = studio.querySelector(".st-wrap"), wheel = studio.querySelector(".st-wheel"), knob = studio.querySelector(".st-knob"), hex = studio.querySelector("input"), ttl = studio.querySelector(".st-ttl");
  let key = "acc", h = 0, anchor = null;

  const draw = (fromHex) => {
    const a = (h - 90) * Math.PI / 180, r = 60, x = Math.cos(a) * r, y = Math.sin(a) * r;
    knob.style.transform = `translate(${x}px,${y}px)`; wrap.style.setProperty("--t", `translate(${x}px,${y}px)`);
    wrap.style.setProperty("--c", lit(key, h)); studio.style.setProperty("--c", lit(key, h));
    if (!fromHex) hex.value = hslHex(h, KEYS[key].sl[0], KEYS[key].sl[1]);
  };
  const place = () => {
    if (!anchor) return; const r = anchor.getBoundingClientRect(), w = studio.offsetWidth, hh = studio.offsetHeight;
    studio.style.left = Math.max(12, Math.min(innerWidth - w - 12, r.left)) + "px";
    studio.style.top = (r.bottom + 12 + hh > innerHeight ? Math.max(12, r.top - hh - 12) : r.bottom + 12) + "px";
  };
  function open(btn, k) {
    if (studio.classList.contains("on") && anchor === btn) return close();
    key = k; anchor = btn; const d = desk(); h = d[k] == null ? (k === "acc" ? 26 : 25) : d[k];
    const stops = Array.from({ length: 13 }, (_, i) => lit(k, i * 30)).join(",");
    wheel.parentElement.style.setProperty("--wheel", `conic-gradient(from 0deg,${stops})`);
    ttl.textContent = "Свій колір " + KEYS[k].name;
    document.querySelectorAll(".sk-sw .plus").forEach((p) => p.classList.toggle("open", p === btn));
    draw(); studio.classList.add("on"); place();
  }
  function close() { studio.classList.remove("on"); document.querySelectorAll(".sk-sw .plus").forEach((p) => p.classList.remove("open")); anchor = null; }

  const pick = (e) => {
    const r = wheel.getBoundingClientRect(), dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2);
    h = Math.round((Math.atan2(dy, dx) * 180 / Math.PI + 90 + 360) % 360); draw(); apply(key, h);
  };
  wheel.addEventListener("pointerdown", (e) => { wheel.setPointerCapture(e.pointerId); wrap.classList.add("drag"); pick(e); });
  wheel.addEventListener("pointermove", (e) => { if (wheel.hasPointerCapture(e.pointerId)) pick(e); });
  wheel.addEventListener("pointerup", (e) => { wheel.releasePointerCapture(e.pointerId); wrap.classList.remove("drag"); });
  hex.addEventListener("input", () => { const v = hexHue(hex.value); if (v != null) { h = v; draw(true); apply(key, h); } });
  studio.addEventListener("click", (e) => {
    if (e.target.closest("[data-close]")) return close();
    if (e.target.closest("[data-add]")) {
      const list = mine(key); if (!list.includes(h)) { list.push(h); if (list.length > 10) list.shift(); save(); }
      document.querySelectorAll(".sk-iface .sk-sw").forEach((s) => s.removeAttribute("data-ext")); document.querySelector("#spane-iface .sk-iface")?.removeAttribute("data-sig");
      const add = studio.querySelector("[data-add]"); add.textContent = "Додано ✓"; setTimeout(() => (add.textContent = "Додати"), 1200);
    }
  });
  window.addEventListener("sk-recolor", () => { document.querySelectorAll(".sk-iface .sk-sw").forEach((s) => s.removeAttribute("data-ext")); });

  document.addEventListener("click", (e) => {
    const plus = e.target.closest && e.target.closest(".sk-sw .plus");
    if (plus) { e.stopPropagation(); e.preventDefault(); return open(plus, plus.dataset.studio); }
    if (studio.classList.contains("on") && !e.target.closest("#skStudio")) close();
  }, true);
  document.addEventListener("contextmenu", (e) => {
    const sw = e.target.closest && e.target.closest(".sk-sw .mine"); if (!sw) return;
    e.preventDefault(); const k = sw.hasAttribute("data-bg") ? "bg" : "acc", v = +sw.getAttribute("data-" + k);
    ST.customHues[k] = mine(k).filter((x) => x !== v); save(); sw.remove();
  });
  addEventListener("keydown", (e) => { if (e.key === "Escape" && studio.classList.contains("on")) close(); });
  addEventListener("resize", place);
})();
