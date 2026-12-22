/* Скайнет · Chill: без кнопок, лише руками. Візьми лійку й полий вазон, поклади платівку на програвач, погладь кота.
   Рух лише під час дії; платівка крутиться, поки грає, і зупиняється, коли вкладка схована. */
(() => {
  "use strict";
  const { $, icon, LS, toast, drag, render } = Neo;

  function plantSvg(stage) {
    const leaves = [
      `<path d="M60 150 Q40 120 58 104 Q66 126 60 150z" fill="#7FD49B" stroke="#16161D" stroke-width="2.5"/>`,
      `<path d="M60 140 Q86 116 76 96 Q58 112 60 140z" fill="#9BE3AF" stroke="#16161D" stroke-width="2.5"/>`,
      `<path d="M60 118 Q34 96 44 72 Q64 92 60 118z" fill="#7FD49B" stroke="#16161D" stroke-width="2.5"/>`,
      `<path d="M60 100 Q88 82 84 56 Q60 72 60 100z" fill="#9BE3AF" stroke="#16161D" stroke-width="2.5"/>`,
      `<circle cx="60" cy="52" r="11" fill="#FFC8E1" stroke="#16161D" stroke-width="2.5"/><circle cx="60" cy="52" r="4" fill="#FFF1A8" stroke="#16161D" stroke-width="2"/>`,
    ];
    const h = [150, 140, 116, 98, 60][Math.min(stage, 4)];
    return `<svg viewBox="0 0 120 200" width="120" height="200" aria-hidden="true"><path d="M60 156 L60 ${h}" stroke="#16161D" stroke-width="3"/>${leaves.slice(0, stage + 1).join("")}
      <path d="M30 152 h60 l-8 44 h-44z" fill="#FFD6C2" stroke="#16161D" stroke-width="2.5" stroke-linejoin="round"/><rect x="26" y="146" width="68" height="12" rx="3" fill="#FFB89A" stroke="#16161D" stroke-width="2.5"/></svg>`;
  }
  const CAN = `<svg viewBox="0 0 96 72" width="96" height="72" aria-hidden="true"><path d="M60 30 L92 14 L94 20 L66 40z" fill="#BFE3FF" stroke="#16161D" stroke-width="2.5" stroke-linejoin="round"/><rect x="14" y="24" width="50" height="40" rx="8" fill="#BFE3FF" stroke="#16161D" stroke-width="2.5"/><path d="M22 24 Q38 2 56 24" fill="none" stroke="#16161D" stroke-width="5" stroke-linecap="round"/><rect x="20" y="36" width="38" height="8" rx="3" fill="#fff" stroke="#16161D" stroke-width="2"/></svg>`;
  const CAT = (happy) => `<svg viewBox="0 0 170 120" width="170" height="120" aria-hidden="true"><ellipse cx="96" cy="88" rx="62" ry="28" fill="#FFB86B" stroke="#16161D" stroke-width="2.5"/><path d="M150 84 Q172 70 160 50" fill="none" stroke="#16161D" stroke-width="7" stroke-linecap="round"/><path d="M150 84 Q172 70 160 50" fill="none" stroke="#FFB86B" stroke-width="3.5" stroke-linecap="round"/>
    <circle cx="52" cy="66" r="32" fill="#FFB86B" stroke="#16161D" stroke-width="2.5"/><path d="M28 48 L24 20 L46 38z M76 48 L80 20 L58 38z" fill="#FFB86B" stroke="#16161D" stroke-width="2.5" stroke-linejoin="round"/>
    ${happy ? `<path d="M36 64 q6-6 12 0 M56 64 q6-6 12 0" fill="none" stroke="#16161D" stroke-width="3" stroke-linecap="round"/>` : `<circle cx="42" cy="64" r="4" fill="#16161D"/><circle cx="62" cy="64" r="4" fill="#16161D"/>`}
    <path d="M48 74 l4 4 4-4" fill="#FFC8E1" stroke="#16161D" stroke-width="2" stroke-linejoin="round"/><path d="M20 74 h14 M20 80 h14 M70 74 h14 M70 80 h14" stroke="#16161D" stroke-width="1.8"/>
    ${happy ? `<circle cx="34" cy="76" r="5" fill="#FFC8E1"/><circle cx="70" cy="76" r="5" fill="#FFC8E1"/>` : ""}</svg>`;

  /* тиха лофі-петля з WebAudio: 4 акорди, м'який фільтр; без файлів і без мережі */
  const Lofi = {
    ctx: null, t: 0, timer: 0,
    start() {
      try {
        if (!this.ctx) this.ctx = new (window.AudioContext || window.webkitAudioContext)();
        clearInterval(this.timer); this.ctx.resume();
        const C = [[220, 261.6, 329.6, 392], [174.6, 220, 261.6, 329.6], [196, 246.9, 293.7, 349.2], [164.8, 207.7, 246.9, 329.6]];
        let i = 0; this.t = this.ctx.currentTime + .05;
        const tick = () => {
          while (this.t < this.ctx.currentTime + 1.2) {
            const out = this.ctx.createBiquadFilter(); out.type = "lowpass"; out.frequency.value = 900; out.connect(this.ctx.destination);
            C[i % 4].forEach((f) => { const o = this.ctx.createOscillator(), g = this.ctx.createGain(); o.type = "triangle"; o.frequency.value = f; g.gain.setValueAtTime(0, this.t); g.gain.linearRampToValueAtTime(.035, this.t + .25); g.gain.exponentialRampToValueAtTime(.001, this.t + 2.3); o.connect(g); g.connect(out); o.start(this.t); o.stop(this.t + 2.4); });
            i++; this.t += 2.2;
          }
        };
        tick(); this.timer = setInterval(tick, 400);
      } catch (_) {}
    },
    stop() { clearInterval(this.timer); this.timer = 0; if (this.ctx && this.ctx.state === "running") this.ctx.suspend(); },
  };

  render.chill = (view) => {
    const st = LS.get("chill", { plant: 0, water: 0, pets: 0 });
    view.innerHTML = `<section class="chill" id="room" aria-label="Chill-кімната">
      <div class="wall dots"></div><div class="floor"></div>
      <div class="win"><span class="sun"></span></div>
      <div class="shelf"></div><div class="table"></div>
      <div class="plant" id="plant">${plantSvg(st.plant)}</div>
      <div class="deck" id="deck"><div class="platter" id="platter"></div><div class="arm"></div></div>
      <div class="record" id="record" role="img" aria-label="Платівка"></div>
      <div class="can" id="can" role="img" aria-label="Лійка">${CAN}</div>
      <div class="cat" id="cat" role="img" aria-label="Кіт">${CAT(false)}</div>
      <div class="chill-hud"><span class="chip" style="background:#fff">${icon("star")}<span id="hPlant">Вазон ${st.plant}/4</span></span><span class="chip" style="background:#fff">${icon("chill")}<span id="hPets">Мур: ${st.pets}</span></span></div>
      <div class="chill-hint card flat" style="padding:10px 12px;font-size:13px">Візьми лійку й полий вазон. Поклади платівку на програвач. Погладь кота.</div>
    </section>`;
    const room = $("#room"), can = $("#can"), plant = $("#plant"), rec = $("#record"), deck = $("#deck"), cat = $("#cat");
    const save = () => LS.set("chill", st);
    const rel = (el) => { const r = el.getBoundingClientRect(), R = room.getBoundingClientRect(); return { x: r.left - R.left, y: r.top - R.top, w: r.width, h: r.height, cx: r.left - R.left + r.width / 2, cy: r.top - R.top + r.height / 2 }; };

    /* лійка */
    let base, pourT = 0, drops = null;
    drag(can, {
      onStart() { base = rel(can); can.classList.add("drag"); can.style.left = base.x + "px"; can.style.top = base.y + "px"; can.style.bottom = "auto"; },
      onMove(e, s) {
        can.style.left = base.x + s.dx + "px"; can.style.top = base.y + s.dy + "px";
        const c = rel(can), p = rel(plant);
        const over = c.x + c.w > p.x + 10 && c.x < p.x + p.w + 30 && c.y + c.h < p.y + p.h * .7 && c.y + c.h > p.y - 80;
        can.classList.toggle("pour", over);
        if (over && !pourT) pourT = setInterval(() => {
          const cc = rel(can); if (!drops) { drops = document.createElement("div"); drops.className = "drops"; room.appendChild(drops); }
          const d = document.createElement("i"); d.style.left = cc.x + 4 + Math.random() * 10 + "px"; d.style.top = cc.y + cc.h * .35 + "px"; drops.appendChild(d); setTimeout(() => d.remove(), 650);
          st.water++; if (st.water >= 14 && st.plant < 4) { st.water = 0; st.plant++; plant.innerHTML = plantSvg(st.plant); $("#hPlant").textContent = "Вазон " + st.plant + "/4"; if (st.plant === 4) toast("Вазон розквітнув!"); }
          save();
        }, 120);
        if (!over && pourT) { clearInterval(pourT); pourT = 0; }
      },
      onEnd() { clearInterval(pourT); pourT = 0; can.classList.remove("drag", "pour"); },
    });

    /* платівка */
    let playing = false, home;
    const setPlay = (on) => { playing = on; deck.classList.toggle("play", on); rec.classList.toggle("spin", on && !document.hidden); on ? Lofi.start() : Lofi.stop(); };
    const snap = () => { const p = rel($("#platter")); rec.style.left = p.x - 1 + "px"; rec.style.top = p.y - 1 + "px"; rec.style.width = p.w + 2 + "px"; rec.style.height = p.h + 2 + "px"; rec.style.right = "auto"; rec.classList.add("on"); };
    drag(rec, {
      onStart() { home = rel(rec); setPlay(false); rec.classList.remove("on"); rec.style.left = home.x + "px"; rec.style.top = home.y + "px"; rec.style.right = "auto"; rec.style.width = rec.style.height = "78px"; },
      onMove(e, s) { rec.style.left = home.x + s.dx + "px"; rec.style.top = home.y + s.dy + "px"; },
      onEnd(e, s) {
        const r = rel(rec), p = rel($("#platter"));
        if (Math.abs(s.dx) + Math.abs(s.dy) < 5 && rec.dataset.on === "1") { snap(); setPlay(!playing); return; }
        if (Math.hypot(r.cx - p.cx, r.cy - p.cy) < 70) { snap(); rec.dataset.on = "1"; setPlay(true); toast("Грає лофі"); }
        else { rec.dataset.on = ""; }
      },
    });
    const vis = () => rec.classList.toggle("spin", playing && !document.hidden);
    document.addEventListener("visibilitychange", vis);

    /* кіт */
    let dist = 0, lx = null, ly = null, calm = 0, hearts = null;
    cat.addEventListener("pointermove", (e) => {
      if (lx != null) dist += Math.hypot(e.clientX - lx, e.clientY - ly);
      lx = e.clientX; ly = e.clientY;
      if (dist > 140) {
        dist = 0; st.pets++; save(); $("#hPets").textContent = "Мур: " + st.pets;
        cat.innerHTML = CAT(true); clearTimeout(calm); calm = setTimeout(() => { cat.innerHTML = CAT(false); }, 1200);
        if (!hearts) { hearts = document.createElement("div"); hearts.className = "hearts"; room.appendChild(hearts); }
        const c = rel(cat), h = document.createElement("i"); h.textContent = "♥"; h.style.left = c.x + 30 + Math.random() * 60 + "px"; h.style.top = c.y + "px"; hearts.appendChild(h); setTimeout(() => h.remove(), 1000);
      }
    });
    cat.addEventListener("pointerleave", () => { lx = ly = null; });
    return () => { clearInterval(pourT); Lofi.stop(); document.removeEventListener("visibilitychange", vis); };
  };
})();
