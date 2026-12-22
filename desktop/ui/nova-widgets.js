/* Віджети Nova: відривний календар і об'ємний програвач, на який кладеш платівку. Плюс ошатніші картки. */
(() => {
  "use strict";
  const start = () => {
    const S = window.SkWidgets, { TYPES, W, set, esc, refreshType } = S;
    const add = (id, def, render) => { TYPES[id] = def; W[id] = render; };
    const redraw = () => refreshType("vinyl");

    /* ---- відривний календар ---- */
    let shift = 0;
    const pageHtml = (d) => `<small>${d.toLocaleDateString("uk-UA", { month: "long", year: "numeric" })}</small><b>${d.getDate()}</b><span>${d.toLocaleDateString("uk-UA", { weekday: "long" })}</span>`;
    const dayAt = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return d; };
    function plansFor(d) {
      const k = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
      try { const n = window.SkTasks.on(k).length; return n ? `${n} ${n === 1 ? "справа" : n < 5 ? "справи" : "справ"}` : "вільно"; } catch (_) { return ""; }
    }
    add("page", { name: "Відривний календар", desc: "Відривай листок і дивись наступні дні", icon: '<path d="M5 5h14v15H5zM5 9h14M9 3v4M15 3v4"/>', size: "s" }, (b) => {
      const d = dayAt(shift), note = plansFor(d);
      set(b, "p" + d.toDateString() + note, `<div class="nvp${d.getDay() % 6 === 0 ? " we" : ""}"><i class="rings"></i><button type="button" class="leaf" data-tear title="Відірвати листок">${pageHtml(d)}</button><div class="foot"><span>${esc(note)}</span>${shift ? '<button type="button" data-today>сьогодні</button>' : "<span>тягни за листок</span>"}</div></div>`);
    });

    /* ---- програвач ---- */
    const records = () => { const st = window.NvStore; if (!st) return []; const own = st.wallet().owned; return st.ITEMS ? st.ITEMS.filter((x) => x.kind === "record").map((x) => ({ ...x, own: x.price === 0 || own.includes(x.id) })) : ["rc-rain", "rc-lofi", "rc-forest", "rc-train", "rc-snow", "rc-space"].map((id) => ({ ...st.byId(id), own: st.byId(id).price === 0 || own.includes(id) })); };
    add("vinyl", { name: "Програвач", desc: "Поклади платівку на диск і слухай", icon: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="2.5"/><path d="M19 4l-4 6"/>', size: "l" }, (b, s) => {
      const list = records(), cur = window.NvMusic && window.NvMusic.id, rec = list.find((x) => x.id === cur);
      set(b, "v" + s + cur + list.map((x) => +x.own).join(""), `<div class="nvv">
        <div class="deck"><div class="box"><div class="platter" data-platter><div class="disc${rec ? " play" : ""}" style="--c:${rec ? rec.tone[0] : "#555"};--c2:${rec ? rec.tone[1] : "#222"}">${rec ? "<i></i>" : ""}</div></div><div class="arm${rec ? " on" : ""}"><i></i></div><button type="button" class="knob" data-stop aria-label="Зупинити"></button><u class="lamp${rec ? " on" : ""}"></u></div></div>
        <p>${rec ? esc(rec.name) : "Перетягни платівку на диск"}</p>
        <div class="crate">${list.map((x) => `<button type="button" class="sl${x.own ? "" : " lock"}${x.id === cur ? " cur" : ""}" data-rec="${x.id}" title="${esc(x.name)}${x.own ? "" : " · у маркеті за " + x.price}" style="--c:${x.tone[0]};--c2:${x.tone[1]}"><i></i></button>`).join("")}</div></div>`);
    });
    if (window.NvMusic) window.NvMusic.on(redraw);
    addEventListener("sk-tasks", () => refreshType("page"));

    const needle = (id) => { if (!window.NvMusic) return; window.NvMusic.fx("needle"); window.NvMusic.play(id); };
    let drag = null, skip = false;
    document.addEventListener("pointerdown", (e) => {
      const t = e.target.closest && e.target.closest("#homeWidgets [data-rec]:not(.lock)"); if (!t || e.button) return;
      drag = { id: t.dataset.rec, el: t, x: e.clientX, y: e.clientY, ghost: null };
    });
    document.addEventListener("pointermove", (e) => {
      if (!drag) return;
      if (!drag.ghost) { if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 6) return; drag.ghost = document.createElement("div"); drag.ghost.className = "nvv-ghost"; drag.ghost.style.cssText = drag.el.style.cssText; document.body.append(drag.ghost); }
      drag.ghost.style.translate = `${e.clientX - 36}px ${e.clientY - 36}px`;
      document.querySelectorAll("#homeWidgets [data-platter]").forEach((p) => { const r = p.getBoundingClientRect(); p.classList.toggle("over", e.clientX > r.left && e.clientX < r.right && e.clientY > r.top && e.clientY < r.bottom); });
    });
    const drop = () => {
      if (!drag) return; const d = drag; drag = null; if (!d.ghost) return;
      skip = true; setTimeout(() => { skip = false; }, 0);
      const over = document.querySelector("#homeWidgets [data-platter].over"); d.ghost.remove(); if (over) { over.classList.remove("over"); needle(d.id); }
    };
    document.addEventListener("pointerup", drop); document.addEventListener("pointercancel", drop);
    document.addEventListener("click", (e) => {
      const t = e.target.closest && e.target.closest("#homeWidgets [data-rec],#homeWidgets [data-stop],#homeWidgets [data-tear],#homeWidgets [data-today]"); if (!t || skip) return;
      if (t.dataset.rec) { if (t.classList.contains("lock")) { try { toast("Ця платівка продається в Маркеті"); } catch (_) {} } else if (window.NvMusic.id === t.dataset.rec) window.NvMusic.stop(); else needle(t.dataset.rec); redraw(); }
      else if (t.dataset.stop != null) { window.NvMusic && window.NvMusic.stop(); redraw(); }
      else if (t.dataset.today != null) { shift = 0; refreshType("page"); }
      else {
        const box = t.closest(".nvp"), old = t.cloneNode(true), r = t.getBoundingClientRect();
        old.className = "leaf nvp-fall"; old.removeAttribute("data-tear"); Object.assign(old.style, { left: r.left + "px", top: r.top + "px", width: r.width + "px", height: r.height + "px" });
        if (box.classList.contains("we")) old.classList.add("we");
        document.body.append(old); old.animate([{ transform: "none", opacity: 1 }, { transform: "translate(30px,40px) rotate(14deg)", opacity: 1, offset: 0.35 }, { transform: "translate(90px,260px) rotate(48deg)", opacity: 0 }], { duration: 900, easing: "cubic-bezier(.4,0,.8,.6)" }).onfinish = () => old.remove();
        shift++; refreshType("page");
      }
    });

    const css = document.createElement("style");
    css.textContent = `
.nvp{height:100%;display:flex;flex-direction:column;gap:4px;position:relative;padding-top:6px}
.nvp .rings{position:absolute;left:18%;right:18%;top:-3px;height:10px;background:repeating-linear-gradient(90deg,#8a8078 0 4px,transparent 4px 22px);border-radius:4px;z-index:1}
.leaf{flex:1;min-height:0;display:flex;flex-direction:column;align-items:center;justify-content:center;border:0;border-radius:6px 6px 12px 12px;background:#f6ecdb;color:#2b1d12;font:inherit;cursor:grab;box-shadow:0 3px 0 #d8c8ac,0 6px 0 #bda98a;margin-bottom:6px;transition:transform .2s;padding:0}
.leaf:hover{transform:rotate(-1.5deg) translateY(1px)}.leaf small{margin-top:4px;font-size:11px;text-transform:capitalize;color:#c4492f;font-weight:700}.leaf b{font:700 38px/1 "Bahnschrift","Segoe UI",sans-serif;letter-spacing:-.03em}.leaf span{font-size:12px;text-transform:capitalize}
.we .leaf b,.leaf.we b{color:#c4492f}
.nvp .foot{display:flex;justify-content:space-between;font-size:11px;color:var(--mut)}.nvp .foot button{border:0;background:none;color:var(--acc);font:inherit;cursor:pointer;padding:0}
.nvp-fall{position:fixed;z-index:999;margin:0;pointer-events:none;transform-origin:20% 0}
.nvv{height:100%;display:flex;flex-direction:column;gap:6px;min-height:0}
.nvv .deck{flex:1;min-height:0;perspective:620px;display:flex;justify-content:center;align-items:center}
.nvv .box{position:relative;width:210px;height:150px;flex:none;border-radius:16px;background:linear-gradient(160deg,#b9825a,#6f4127);box-shadow:0 14px 0 #4a2a18,0 30px 26px -6px #000a,inset 0 2px 0 #ffffff40;transform:rotateX(38deg);transform-style:preserve-3d}
.nvv .platter{position:absolute;left:14px;top:12px;width:126px;height:126px;border-radius:50%;background:radial-gradient(circle,#c9c3ba 0 3px,#35302d 4px 100%);box-shadow:0 4px 0 #1c1917,0 0 0 3px #d9d2c6;transition:box-shadow .2s}
.nvv .platter.over{box-shadow:0 4px 0 #1c1917,0 0 0 5px var(--acc),0 0 24px var(--acc)}
.nvv .disc.play{position:absolute;inset:4px;border-radius:50%;background:radial-gradient(circle,#eee 0 3px,var(--c) 4px 20px,var(--c2) 21px 23px,transparent 24px),repeating-radial-gradient(circle,#14110f 0 2px,#2a2522 3px 4px);animation:nvv-drop .5s cubic-bezier(.3,1.5,.5,1),nvv-spin 1.8s linear .5s infinite}
.nvv .disc i{position:absolute;left:50%;top:14%;width:26px;height:3px;margin-left:-13px;border-radius:3px;background:var(--c);opacity:.7}
@keyframes nvv-spin{to{rotate:360deg}}@keyframes nvv-drop{from{translate:0 -34px;scale:1.12;opacity:0}}
.nvv .arm{position:absolute;right:26px;top:16px;width:22px;height:22px;border-radius:50%;background:#d9d2c6;box-shadow:0 4px 0 #8d867c;transform:translateZ(8px)}
.nvv .arm i{position:absolute;left:8px;top:11px;width:6px;height:82px;border-radius:4px;background:#e8e2d8;transform-origin:3px 0;rotate:-4deg;transition:rotate .8s cubic-bezier(.3,1.2,.5,1)}
.nvv .arm i::after{content:"";position:absolute;left:-3px;bottom:-6px;width:12px;height:16px;border-radius:3px;background:#2d2825}
.nvv .arm.on i{rotate:38deg}
.nvv .knob{position:absolute;right:18px;bottom:16px;width:26px;height:26px;border-radius:50%;border:0;background:conic-gradient(#e8e2d8,#8d867c,#e8e2d8,#8d867c,#e8e2d8);box-shadow:0 4px 0 #4a443f;cursor:pointer;transform:translateZ(6px)}
.nvv .lamp{position:absolute;right:54px;bottom:24px;width:7px;height:7px;border-radius:50%;background:#4a2a18}.nvv .lamp.on{background:#ffcf5c;box-shadow:0 0 10px 3px #ffcf5c}
.nvv p{margin:0;text-align:center;font-size:12px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.nvv .crate{display:flex;justify-content:center;gap:6px;flex:none}
.nvv .sl,.nvv-ghost{width:42px;height:42px;border:0;border-radius:7px;padding:0;background:linear-gradient(145deg,var(--c),var(--c2));position:relative;cursor:grab;box-shadow:0 4px 10px -4px #000;transition:translate .25s cubic-bezier(.3,1.8,.5,1),rotate .25s}
.nvv .sl i,.nvv-ghost::after{content:"";position:absolute;inset:8px;border-radius:50%;background:radial-gradient(circle,var(--c) 0 5px,#171411 6px)}
.nvv .sl:hover{translate:0 -6px;rotate:-6deg}.nvv .sl.cur{outline:2px solid var(--acc);outline-offset:2px}.nvv .sl.lock{filter:grayscale(.9) brightness(.55);cursor:pointer}.nvv .sl.lock::after{content:"🔒";position:absolute;right:-3px;bottom:-4px;font-size:11px}
.nvv-ghost{position:fixed;left:0;top:0;width:72px;height:72px;border-radius:50%;z-index:1000;pointer-events:none}
.skw.sz-m .nvv .box{scale:.72}.skw.sz-s .nvv .box{scale:.55}.skw.sz-s .nvv .crate,.skw.sz-s .nvv p{display:none}.skw.sz-m .nvv p{display:none}.skw.sz-m .nvv .sl{width:30px;height:30px}.skw.sz-m .nvv .sl i{inset:6px}
/* ошатні картки: кольорова наліпка біля назви й паперовий календар */
#homeWidgets .skw .skw-h svg{box-sizing:content-box;padding:4px;border-radius:8px;background:var(--nvk,var(--acc));color:#23170f;stroke:#23170f}
#homeWidgets .skw[data-t="weather"]{--nvk:#97c9ec}#homeWidgets .skw[data-t="tasks"]{--nvk:#a8d8a0}#homeWidgets .skw[data-t="music"],#homeWidgets .skw[data-t="vinyl"]{--nvk:#c9a9ea}#homeWidgets .skw[data-t="notes"]{--nvk:#f2d27a}#homeWidgets .skw[data-t="calendar"],#homeWidgets .skw[data-t="page"]{--nvk:#ee9fb0}
#homeWidgets .skw[data-t="calendar"] .skw-b{background:#f6ecdb;color:#2b1d12;border-radius:12px;padding:12px 8px 6px;position:relative;--mut:#8a7560;--ink:#2b1d12}
#homeWidgets .skw[data-t="calendar"] .skw-b::before{content:"";position:absolute;left:12%;right:12%;top:-5px;height:11px;border-radius:4px;background:repeating-linear-gradient(90deg,#8a8078 0 4px,transparent 4px 24px)}
@media(prefers-reduced-motion:reduce){.nvv .disc.play{animation:none}}`;
    document.head.append(css);
    refreshType("page"); refreshType("vinyl");
    // один раз ставимо нові віджети на стіл, якщо є вільне місце
    setTimeout(() => { try { if (localStorage.getItem("skynet.nvw") || !S.place) return; S.place("page"); S.place("vinyl", "music"); localStorage.setItem("skynet.nvw", "1"); } catch (_) {} }, 2500);
  };
  if (window.SkWidgets) start(); else addEventListener("skw-ready", start, { once: true });
})();
