/* Прикраси на головному: ліхтарик, прапорці, вазон, неонова вивіска, фото. Ставиш які хочеш, тягаєш куди хочеш, клацаєш — оживають. */
(() => {
  "use strict";
  const KEY = "skynet.deco", home = document.getElementById("home");
  if (!home) return;
  const S = (() => { try { return JSON.parse(localStorage.getItem(KEY) || "null"); } catch (_) { return null; } })() || { lantern: { on: 1, x: 0.66, y: 0 }, plant: { on: 1, x: 0.14, y: 0.84 } };
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (_) { try { toast("Фото завелике, не збереглося"); } catch (_) {} } };
  const leaf = (x, y, r, i) => `<path class="lf" style="--i:${i}" transform="translate(${x} ${y}) rotate(${r})" d="M0 0C6-16 24-18 30-6C22 6 8 8 0 0Z" fill="${i % 2 ? "#6f9c5a" : "#87b56b"}"/>`;
  const D = {
    lantern: { name: "Паперовий ліхтарик", x: 0.66, y: 0, w: 74, tip: "Клацни, щоб запалити", html: () => `<svg viewBox="0 0 74 150" width="74"><path d="M37 0V54" stroke="#8a7560" stroke-width="2"/><g class="sw"><circle class="glow" cx="37" cy="92" r="36" fill="#ffb057"/><rect x="24" y="52" width="26" height="8" rx="3" fill="#3b2b1f"/><ellipse cx="37" cy="92" rx="30" ry="34" fill="#e2704a"/><path d="M37 58c-18 12-18 56 0 68M37 58c18 12 18 56 0 68M37 58v68" fill="none" stroke="#ffd9a8" stroke-opacity=".45" stroke-width="1.6"/><rect x="24" y="123" width="26" height="8" rx="3" fill="#3b2b1f"/><path d="M37 131v16M31 131l-2 12M43 131l2 12" stroke="#e8b24a" stroke-width="2"/></g></svg>` },
    flags: { name: "Прапорці", x: 0.12, y: 0, w: 380, tip: "Клацни, щоб гойднути", html: () => `<svg viewBox="0 0 380 70" width="380"><path d="M2 4Q190 46 378 4" fill="none" stroke="#c9ad8d" stroke-width="2"/><g class="sw">${Array.from({ length: 11 }, (_, i) => { const t = (i + 0.6) / 12, x = 2 + 376 * t, y = 4 + 84 * t * (1 - t); return `<path d="M${x - 13} ${y}h26l-13 30Z" fill="${["#e2704a", "#e8b24a", "#87b56b", "#6fa8d6", "#c98bd0"][i % 5]}"/>`; }).join("")}</g></svg>` },
    plant: { name: "Вазон", x: 0.14, y: 0.84, w: 96, tip: "Клацни, щоб полити", html: (s) => { const g = Math.min(6, s.g || 2); return `<svg viewBox="0 0 96 120" width="96"><g class="sw"><path d="M48 80C46 60 50 45 46 26" fill="none" stroke="#5d8049" stroke-width="3"/>${[[47, 72, -160], [48, 66, -15], [47, 52, -150], [48, 44, -30], [47, 34, -135], [46, 26, -50]].slice(0, g).map((l, i) => leaf(l[0], l[1], l[2], i)).join("")}${g >= 6 ? '<g transform="translate(46 22)"><circle r="9" fill="#f2a0b4"/><circle r="4" fill="#ffd76a"/></g>' : ""}</g><path d="M24 80h48l-6 36H30Z" fill="#c4714e"/><rect x="21" y="76" width="54" height="10" rx="3" fill="#d9855f"/></svg>`; } },
    neon: { name: "Неонова вивіска", x: 0.34, y: 0.06, w: 220, tip: "Клацни, щоб увімкнути. Двічі: свій напис", html: (s) => `<div class="neon">${String(s.t || "не здавайся").replace(/[<>&]/g, "")}</div>` },
    photo: { name: "Фото на скотчі", x: 0.55, y: 0.82, w: 132, tip: "Клацни, щоб обрати фото", html: (s) => `<figure class="pol"><i></i>${s.img ? `<img alt="" src="${s.img}">` : "<span>твоє фото</span>"}<input type="file" accept="image/*" hidden></figure>` },
  };
  const layer = document.createElement("div"); layer.className = "nd";
  const btn = document.createElement("button"); btn.type = "button"; btn.className = "nd-btn"; btn.textContent = "✦ Прикраси";
  const menu = document.createElement("div"); menu.className = "nd-menu"; menu.hidden = true;
  home.append(layer, btn, menu);

  function place(el, s) {
    const W = home.clientWidth || innerWidth, H = home.clientHeight || innerHeight;
    el.style.left = Math.round(Math.max(0, Math.min(W - el.offsetWidth, s.x * W))) + "px"; el.style.top = Math.round(Math.max(0, Math.min(H - el.offsetHeight - 14, s.y * H))) + "px";
  }
  function draw() {
    layer.innerHTML = "";
    for (const [id, d] of Object.entries(D)) {
      const s = S[id]; if (!s || !s.on) continue;
      const el = document.createElement("div"); el.className = `nd-it nd-${id}${s.lit ? " lit" : ""}`; el.dataset.nd = id; el.title = d.tip; el.style.width = d.w + "px"; el.innerHTML = d.html(s);
      layer.append(el); place(el, s);
    }
  }
  function drawMenu() { menu.innerHTML = `<b>Прикраси</b>` + Object.entries(D).map(([id, d]) => `<button type="button" data-ndm="${id}" aria-pressed="${!!(S[id] && S[id].on)}">${d.name}</button>`).join("") + "<small>Тягни прикрасу, щоб переставити</small>"; }
  btn.addEventListener("click", (e) => { e.stopPropagation(); menu.hidden = !menu.hidden; drawMenu(); });
  menu.addEventListener("click", (e) => { e.stopPropagation(); const b = e.target.closest("[data-ndm]"); if (!b) return; const id = b.dataset.ndm, s = S[id] || (S[id] = { x: D[id].x, y: D[id].y }); s.on = s.on ? 0 : 1; save(); draw(); drawMenu(); });
  document.addEventListener("click", (e) => { if (!menu.hidden && !menu.contains(e.target) && e.target !== btn) menu.hidden = true; }, true);

  const swing = (el) => { const g = el.querySelector(".sw"); if (g && !matchMedia("(prefers-reduced-motion:reduce)").matches) g.animate([{ rotate: "0deg" }, { rotate: "7deg" }, { rotate: "-5deg" }, { rotate: "3deg" }, { rotate: "0deg" }], { duration: 1600, easing: "ease-in-out" }); };
  function tap(el, id) {
    const s = S[id]; swing(el);
    if (id === "lantern" || id === "neon") { s.lit = s.lit ? 0 : 1; el.classList.toggle("lit", !!s.lit); save(); }
    if (id === "plant") { s.g = (s.g || 2) >= 6 ? 2 : (s.g || 2) + 1; save(); el.innerHTML = D.plant.html(s); swing(el); }
    if (id === "photo") { const f = el.querySelector("input"); f.onchange = () => { const x = f.files[0]; if (!x || !window.SkAccount) return; window.SkAccount.readImage(x).then((im) => { s.img = window.SkAccount.toAvatar(im); save(); draw(); }).catch(() => {}); }; f.click(); }
  }
  let drag = null;
  layer.addEventListener("pointerdown", (e) => { const el = e.target.closest(".nd-it"); if (!el || e.button || e.target.tagName === "INPUT") return; e.preventDefault(); e.stopPropagation(); drag = { el, x: e.clientX, y: e.clientY, l: el.offsetLeft, t: el.offsetTop, moved: false }; el.setPointerCapture(e.pointerId); });
  layer.addEventListener("pointermove", (e) => { if (!drag) return; const dx = e.clientX - drag.x, dy = e.clientY - drag.y; if (Math.abs(dx) + Math.abs(dy) > 4) drag.moved = true; if (drag.moved) { drag.el.style.left = drag.l + dx + "px"; drag.el.style.top = drag.t + dy + "px"; } });
  layer.addEventListener("pointerup", () => { if (!drag) return; const { el, moved } = drag, id = el.dataset.nd; drag = null; if (!moved) return tap(el, id); const s = S[id]; s.x = el.offsetLeft / home.clientWidth; s.y = el.offsetTop / home.clientHeight; place(el, s); save(); });
  layer.addEventListener("pointercancel", () => { drag = null; });
  layer.addEventListener("click", (e) => e.stopPropagation());
  layer.addEventListener("dblclick", (e) => { const el = e.target.closest(".nd-neon"); if (!el) return; e.stopPropagation(); const box = el.querySelector(".neon"); box.contentEditable = "true"; box.focus(); document.getSelection().selectAllChildren(box);
    box.onkeydown = (k) => { k.stopPropagation(); if (k.key === "Enter") { k.preventDefault(); box.blur(); } };
    box.onblur = () => { S.neon.t = box.textContent.trim().slice(0, 24); S.neon.lit = 1; save(); draw(); }; });
  addEventListener("resize", draw);

  const css = document.createElement("style");
  css.textContent = `
.nd{position:absolute;inset:0;pointer-events:none}
.nd-it{position:absolute;pointer-events:auto;cursor:grab;user-select:none;touch-action:none;line-height:0}.nd-it:active{cursor:grabbing}
.nd-it svg{overflow:visible}
.nd-it .sw{transform-box:fill-box;transform-origin:50% 0}.nd-plant .sw{transform-origin:50% 100%}
.nd-lantern .glow{opacity:0;filter:blur(16px);transition:opacity .5s}.nd-lantern.lit .glow{opacity:.75}
.nd-lantern:not(.lit) ellipse{filter:brightness(.72)}
.nd-neon .neon{font:700 30px/1.3 "Segoe Script","Segoe Print",cursive;text-align:center;white-space:nowrap;color:#8d7a86;text-shadow:none;transition:color .3s,text-shadow .3s;rotate:-4deg;padding:6px}
.nd-neon.lit .neon{color:#fff;text-shadow:0 0 6px #ff6fb5,0 0 16px #ff6fb5,0 0 34px #ff2f92}
.nd-photo .pol{position:relative;margin:0;padding:9px 9px 30px;background:#f4ead9;rotate:5deg;box-shadow:0 14px 24px -12px #000}
.nd-photo .pol>i{position:absolute;left:38px;top:-10px;width:56px;height:20px;background:#e8d6a8cc;rotate:-6deg}
.nd-photo img,.nd-photo span{display:block;width:114px;height:114px;object-fit:cover;pointer-events:none}.nd-photo span{display:grid;place-items:center;background:#d8c8ae;color:#6b5a44;font:13px/1.3 "Segoe Print",cursive}
.nd-btn{position:absolute;left:22px;bottom:92px;pointer-events:auto;border:1px solid var(--line);border-radius:12px;padding:8px 13px;background:color-mix(in srgb,var(--surf,#1c1814) 85%,transparent);color:var(--ink);font:600 12.5px/1 inherit;cursor:pointer;z-index:2}
.nd-menu{position:absolute;left:22px;bottom:134px;pointer-events:auto;z-index:3;width:220px;display:flex;flex-direction:column;gap:5px;padding:12px;border-radius:16px;border:1px solid var(--line);background:var(--surf,#1c1814);box-shadow:0 18px 40px -16px #000}.nd-menu[hidden]{display:none}
.nd-menu button{text-align:left;border:0;border-radius:10px;padding:8px 10px;background:color-mix(in srgb,var(--ink) 6%,transparent);color:var(--ink);font:inherit;font-size:13px;cursor:pointer}.nd-menu button[aria-pressed="true"]{background:var(--acc);color:#23160d;font-weight:600}
.nd-menu small{color:var(--mut);font-size:11.5px}`;
  document.head.append(css);
  draw();
  requestAnimationFrame(draw);
})();
