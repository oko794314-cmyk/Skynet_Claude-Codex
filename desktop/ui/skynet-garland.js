/* Гірлянда вгорі екрана: мотузка з вагою, лампочки й прикраси, які людина вішає сама.
   Поведінка й малювання на двох полотнах: хвоя й дріт перемальовуються лише коли рухаються, світло й прикраси — щокадру.
   Координати — пікселі сторінки. Малюнки прикрас — skynet-ornaments.js. */
(function (root) {
  "use strict";
  const { byId, url } = root.SkynetOrnaments;
  const PALETTES = { warm: ["#ffc861", "#ffb244", "#ffdc94"], party: ["#ff5b5b", "#ffc640", "#4fd693", "#58a8ff", "#c184ff"], ice: ["#a9dcff", "#e6f5ff", "#74b6ff"], berry: ["#ff6f91", "#ffc2d1", "#ff3f62"], forest: ["#6fe08a", "#d9f06b", "#ffd45e"] };
  const KINDS = { bulbs: { tier: 0, slack: 1.05, gap: 36 }, fir: { tier: 1, slack: 1.075, gap: 21 }, drops: { tier: 2, slack: 1.012, gap: 26 } };
  const STEP = 13, SIZE = 72, REACH = 110; // крок мотузки, ширина прикраси, як далеко гірлянда «притягує» прикрасу з руки
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const seeded = (s) => () => (s = (s * 16807) % 2147483647) / 2147483647;
  const canvas = (w, h) => { const c = document.createElement("canvas"); c.width = Math.ceil(w); c.height = Math.ceil(h); return c; };

  /** Гілочка: стебло вправо, голки віялом. Кілька різних, щоб гірлянда не повторювалась. */
  function twigs(dpr) {
    const tones = [["#0c3323", "#14452f", "#1a5438"], ["#175339", "#22704b", "#2f8a5c"], ["#23734c", "#3a9a66", "#6cc08d"]];
    return tones.map((tone, k) => Array.from({ length: 6 }, (_, v) => {
      const rnd = seeded(97 + k * 31 + v * 7), c = canvas(52 * dpr, 44 * dpr), g = c.getContext("2d"); g.scale(dpr, dpr); g.translate(4, 22); g.lineCap = "round";
      g.strokeStyle = "#4a3222"; g.lineWidth = 1.8; g.beginPath(); g.moveTo(0, 0); g.lineTo(32, 0); g.stroke();
      for (let i = 0; i < 46; i++) {
        const x = (i / 46) * 33, side = i % 2 ? 1 : -1, a = side * (.95 - x / 60 + (rnd() - .5) * .4), len = (14 - x * .12) * (.75 + rnd() * .45);
        g.strokeStyle = tone[Math.floor(rnd() * 3)]; g.lineWidth = 1 + rnd() * .7; g.beginPath(); g.moveTo(x, 0); g.quadraticCurveTo(x + Math.cos(a) * len * .5, Math.sin(a) * len * .62, x + Math.cos(a) * len, Math.sin(a) * len); g.stroke();
      }
      return c;
    }));
  }
  function glow(hex, r, dpr) {
    const c = canvas(r * 2 * dpr, r * 2 * dpr), g = c.getContext("2d"); g.scale(dpr, dpr);
    const n = parseInt(hex.slice(1), 16), rgb = `${n >> 16},${(n >> 8) & 255},${n & 255}`, f = g.createRadialGradient(r, r, 0, r, r, r);
    f.addColorStop(0, `rgba(${rgb},.85)`); f.addColorStop(.18, `rgba(${rgb},.42)`); f.addColorStop(.5, `rgba(${rgb},.12)`); f.addColorStop(1, `rgba(${rgb},0)`);
    g.fillStyle = f; g.fillRect(0, 0, r * 2, r * 2); return c;
  }
  /** Скляна лампочка: темна (не світиться) і ввімкнена. Висить донизу від (12, 0). */
  function bulb(hex, on, dpr) {
    const c = canvas(24 * dpr, 34 * dpr), g = c.getContext("2d"); g.scale(dpr, dpr);
    const body = new Path2D("M12 9c6 2 9 7 8 13-1 6-5 10-8 11-3-1-7-5-8-11-1-6 2-11 8-13Z");
    g.fillStyle = hex; g.fill(body); const f = g.createRadialGradient(12, 21, 0, 12, 21, 13);
    if (on) { f.addColorStop(0, "#fffdf2"); f.addColorStop(.35, "rgba(255,250,225,.75)"); f.addColorStop(1, "rgba(255,255,255,0)"); } else { f.addColorStop(0, "rgba(10,8,14,.35)"); f.addColorStop(1, "rgba(10,8,14,.68)"); }
    g.fillStyle = f; g.fill(body); g.fillStyle = "rgba(255,255,255,.7)"; g.beginPath(); g.ellipse(8.4, 17, 1.7, 4, .35, 0, 7); g.fill();
    const m = g.createLinearGradient(7, 0, 17, 0); m.addColorStop(0, "#1d2a24"); m.addColorStop(.4, "#4d6a5c"); m.addColorStop(1, "#16201b"); g.fillStyle = m; g.beginPath(); g.roundRect(7.5, 0, 9, 11, 2.5); g.fill();
    return c;
  }

  class Garland {
    /** still, live — два полотна одного розміру; прозорі. */
    constructor(still, live, { onchange } = {}) {
      this.S = still.getContext("2d"); this.F = live.getContext("2d"); this.cv = [still, live]; this.onchange = onchange || (() => {});
      this.o = { kind: "fir", palette: "warm", mode: "twinkle", bright: 1, on: true, tier: 3 };
      this.items = []; this.falling = []; this.hand = null; this.pts = []; this.t = 0; this.look = { x: -999, y: -999 }; this.art = {}; this.seq = 0;
    }
    resize(W, H, dpr = root.devicePixelRatio || 1) {
      if (W === this.W && H === this.H && dpr === this.dpr) return;
      const fresh = dpr !== this.dpr; this.W = W; this.H = H; this.dpr = dpr;
      for (const c of this.cv) { c.width = Math.round(W * dpr); c.height = Math.round(H * dpr); }
      if (fresh) { this.twigs = twigs(dpr); this.paint(); this.art = {}; for (const i of this.items) this.load(i.id); }
      this.hang();
    }
    paint() { this.lamps = PALETTES[this.o.palette].map((c) => ({ on: bulb(c, true, this.dpr), off: bulb(c, false, this.dpr), glow: glow(c, 46, this.dpr), hex: c })); this.fire = glow("#ffbf55", 60, this.dpr); }
    load(id) { if (this.art[id]) return; const i = new Image(), c = canvas(SIZE * this.dpr, SIZE * 1.2 * this.dpr); this.art[id] = c; i.onload = () => { const g = c.getContext("2d"); g.imageSmoothingQuality = "high"; g.drawImage(i, 0, 0, c.width, c.height); }; i.src = url(byId[id], true); }
    set(o) {
      const was = this.o; this.o = { ...was, ...o };
      if (!KINDS[this.o.kind]) this.o.kind = "bulbs"; if (!PALETTES[this.o.palette]) this.o.palette = "warm";
      if (this.dpr && this.o.palette !== was.palette) this.paint();
      if (this.W && this.o.kind !== was.kind) this.hang();
      this.dirty = true;
    }

    /** Розвісити мотузку: гачки на верхньому краї, а по боках кінці звисають. */
    hang() {
      const W = this.W, n = clamp(Math.round(W / 390), 1, 8), side = W < 600 ? 14 : 30, tail = W < 600 ? 70 : 118, k = KINDS[this.o.kind].slack, P = [];
      const add = (x, y, pin) => P.push({ x, y, px: x, py: y, pin, len: P.length ? STEP : 0 });
      const t = Math.round(tail / STEP); for (let i = t; i > 0; i--) add(side, 5 + i * STEP, false);
      const d = (W - side * 2) / n, m = Math.round((d * k) / STEP), drop = d * Math.sqrt((3 * (k - 1)) / 8);
      add(side, 5, true);
      for (let s = 0; s < n; s++) for (let i = 1; i <= m; i++) { const u = i / m; add(side + d * (s + u), 5 + (i === m ? 0 : Math.sin(u * Math.PI) * drop), i === m); P[P.length - 1].len = (d * k) / m; }
      for (let i = 1; i <= t; i++) add(W - side, 5 + i * STEP, false);
      this.pts = P; this.len = []; let L = 0; for (const p of P) { L += p.len; this.len.push(L); } this.total = L;
      this.lights = this.string(); for (const i of this.items) { i.a = i.v = 0; i.sx = null; }
      this.awake = 2; for (let i = 0; i < 140; i++) this.rope(1 / 60); for (const p of P) { p.px = p.x; p.py = p.y; } this.dirty = true;
    }
    string() {
      const { gap } = KINDS[this.o.kind], out = [], rnd = seeded(41);
      for (let s = gap * .6, i = 0; s < this.total - 4; s += gap, i++) out.push({ s, i, c: i, side: i % 2 ? 1 : -1, off: rnd(), a: 0, v: 0, n: this.o.kind === "drops" ? 2 + Math.floor(rnd() * 5) + (i % 4 === 0 ? 2 : 0) : 1 });
      return out;
    }
    /** Точка мотузки на відстані s від початку й кут мотузки в ній. */
    at(s) {
      const L = this.len; let a = 0, b = L.length - 1; while (b - a > 1) { const m = (a + b) >> 1; if (L[m] <= s) a = m; else b = m; }
      const p = this.pts[a], q = this.pts[b], u = clamp((s - L[a]) / (L[b] - L[a] || 1), 0, 1); return { x: p.x + (q.x - p.x) * u, y: p.y + (q.y - p.y) * u, a: Math.atan2(q.y - p.y, q.x - p.x), i: a };
    }
    near(x, y) { let best = null; for (let s = 0; s <= this.total; s += 6) { const p = this.at(s), d = Math.hypot(p.x - x, p.y - y); if (!best || d < best.d) best = { d, s, x: p.x, y: p.y }; } return best; }

    // --- прикраси
    get shown() { return this.items.filter((i) => byId[i.id].tier <= this.o.tier); }
    place(id, u) { if (!byId[id]) return null; this.load(id); const i = { key: ++this.seq, id, u: clamp(u, .005, .995), a: (Math.random() - .5) * .5, v: 0, pop: 0, sx: null, blink: 2 }; this.items.push(i); this.awake = 2; return i; }
    /** Найбільший вільний проміжок. Між краєм і гачком не вішаємо, доки є місце посередині. */
    gap() {
      const at = [.07, ...this.shown.map((i) => i.u).filter((u) => u > .07 && u < .93), .93].sort((a, b) => a - b); let best = [0, .5];
      for (let i = 1; i < at.length; i++) if (at[i] - at[i - 1] > best[0] + 1e-6) best = [at[i] - at[i - 1], (at[i] + at[i - 1]) / 2]; return best[1];
    }
    add(id) { const i = this.place(id, this.gap()); this.onchange(); return i; }
    undo() { const i = this.items[this.items.length - 1]; if (i) { this.drop(i); this.onchange(); } }
    drop(i, vx = 0) { const p = this.spot(i); this.items = this.items.filter((o) => o !== i); this.falling.push({ id: i.id, x: p.x, y: p.y, a: i.a, vx, vy: -60, w: (Math.random() - .5) * 5, t: 0 }); }
    clear() { for (const i of [...this.items]) this.drop(i, (Math.random() - .5) * 120); this.onchange(); }
    save() { return this.items.map((i) => [i.id, +i.u.toFixed(4)]); }
    restore(list) { this.items = []; for (const [id, u] of list || []) this.place(id, u); }
    spot(i) { const p = this.at(i.u * this.total); return { x: p.x, y: p.y + (this.o.kind === "fir" ? 7 : 2) }; }
    pick(x, y) {
      for (const i of this.shown.reverse()) { const p = this.spot(i), dx = x - p.x, dy = y - p.y, c = Math.cos(-i.a), s = Math.sin(-i.a), lx = dx * c - dy * s, ly = dx * s + dy * c; if (Math.abs(lx) < SIZE * .42 && ly > -4 && ly < SIZE * 1.18) return i; }
      return null;
    }
    /** Узяти в руку: нову з полички (id) або ту, що висить. */
    grab(what, x, y) { const i = typeof what === "string" ? null : what; if (i) this.items = this.items.filter((o) => o !== i); const id = i ? i.id : what; this.load(id); this.hand = { id, x, y, px: x, a: i ? i.a : 0, v: 0, near: null }; this.carry(x, y); }
    carry(x, y) { const h = this.hand; if (!h) return; h.v += clamp((x - h.x) * .02, -.6, .6); h.x = x; h.y = y; const n = this.near(x, y); h.near = n.d < REACH ? n : null; }
    /** Відпустити: біля гірлянди чіпляється, далеко — падає. Повертає прикрасу або null. */
    release() {
      const h = this.hand; this.hand = null; if (!h) return null; let i = null;
      if (h.near) { i = this.place(h.id, h.near.s / this.total); i.v = h.v + 2.2 * Math.sign(h.a || 1); this.kick(h.near.x, h.near.y, 0, 260, 60); } else this.falling.push({ id: h.id, x: h.x, y: h.y - 14, a: h.a, vx: 0, vy: -40, w: h.v, t: 0 });
      this.onchange(); return i;
    }
    cancel() { this.hand = null; }

    // --- рух
    kick(x, y, vx, vy, r) { for (const p of this.pts) { const d = Math.hypot(p.x - x, p.y - y); if (d < r && !p.pin) { const k = (1 - d / r) / 60; p.px -= vx * k; p.py -= vy * k; } } this.awake = 2; }
    /** Курсор пройшов поруч: гірлянда хитається. */
    pointer(x, y, dt) {
      const l = this.look; if (dt > 0 && dt < .2 && !this.hand) {
        const vx = clamp((x - l.x) / dt, -1800, 1800), vy = clamp((y - l.y) / dt, -1800, 1800);
        if (Math.hypot(vx, vy) > 60 && y < 260) { this.kick(x, y, vx * .1, vy * .06, 70); for (const i of this.shown) { const p = this.spot(i), d = Math.hypot(p.x - x, p.y + SIZE * .5 - y); if (d < 60) i.v -= vx * .0022 * (1 - d / 60); } }
      } this.look = { x, y };
    }
    tap(i) { i.v += (Math.random() < .5 ? -1 : 1) * 3.4; i.pop = 0; this.awake = 2; }
    rope(dt) {
      const P = this.pts, G = 1500 * dt * dt, load = new Map(); let move = 0;
      for (const i of this.shown) { const k = this.at(i.u * this.total).i; load.set(k, (load.get(k) || 0) + 1); }
      for (let i = 0; i < P.length; i++) { const p = P[i]; if (p.pin) continue; const vx = (p.x - p.px) * .972, vy = (p.y - p.py) * .972; p.px = p.x; p.py = p.y; p.x += clamp(vx, -14, 14); p.y += clamp(vy, -14, 14) + G * (1 + (load.get(i) || 0) * 1.1); }
      for (let q = 0; q < 14; q++) for (let j = 1; j < P.length; j++) { const i = q % 2 ? P.length - j : j, a = P[i - 1], b = P[i], dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 1, e = (d - b.len) / d; if (e < 0 && q < 13) continue; if (a.pin && b.pin) continue; const k = a.pin || b.pin ? 1 : .5; if (!a.pin) { a.x += dx * e * k; a.y += dy * e * k; } if (!b.pin) { b.x -= dx * e * k; b.y -= dy * e * k; } }
      for (const p of P) move = Math.max(move, Math.abs(p.x - p.px) + Math.abs(p.y - p.py)); return move;
    }
    step(dt) {
      dt = Math.min(dt, .034); this.t += dt;
      if (this.awake > 0) { const m = this.rope(dt); this.awake = m > .12 ? Math.max(this.awake, .4) : this.awake - dt; this.dirty = true; }
      const swing = (i, p, L, damp) => {
        const ax = i.sx == null ? 0 : clamp((p.x - 2 * i.sx + i.ssx) / (dt * dt), -2600, 2600); i.ssx = i.sx == null ? p.x : i.sx; i.sx = p.x;
        i.v += (-(980 / L) * Math.sin(i.a) - (ax / L) * Math.cos(i.a) * .35) * dt; i.v *= Math.exp(-damp * dt); i.v = clamp(i.v, -9, 9); i.a = clamp(i.a + i.v * dt, -1.5, 1.5);
      };
      for (const i of this.shown) { swing(i, this.spot(i), 74, .8); i.pop = Math.min(1, i.pop + dt * 3.2); i.blink -= dt; if (i.blink < -.13) i.blink = 2 + Math.random() * 3.5; }
      if (this.o.kind === "drops" && this.awake > 0) for (const l of this.lights) swing(l, this.at(l.s), 60 + l.n * 8, 1.1);
      const h = this.hand; if (h) { h.v += -14 * Math.sin(h.a) * dt * 6; h.v *= Math.exp(-3.5 * dt); h.a = clamp(h.a - h.v * dt * 5, -.9, .9); }
      for (const f of this.falling) { f.t += dt; f.vy += 1500 * dt; f.x += f.vx * dt; f.y += f.vy * dt; f.a += f.w * dt; }
      this.falling = this.falling.filter((f) => f.y < this.H + 140);
    }

    // --- малюнок
    bright(l) {
      const { mode, on, bright } = this.o; if (!on) return 0; const t = this.t; let b = 1;
      if (mode === "twinkle") b = .45 + .55 * Math.pow(.5 + .5 * Math.sin(t * (1.1 + l.off * 1.5) + l.off * 40), 1.5);
      else if (mode === "wave") b = .18 + .82 * Math.pow(.5 + .5 * Math.sin(t * 2.1 - l.i * .32), 2);
      else if (mode === "chase") { const k = (l.i / 3 - t * 1.6) % 1; b = Math.max(.12, 1 - Math.abs(((k + 1) % 1) - .5) * 2.6); }
      return b * bright;
    }
    drawStill() {
      const g = this.S, d = this.dpr, kind = this.o.kind; g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, this.W * d, this.H * d); g.setTransform(d, 0, 0, d, 0, 0);
      const wire = (w, c, dy = 0) => { g.beginPath(); this.pts.forEach((p, i) => (i ? g.lineTo(p.x, p.y + dy) : g.moveTo(p.x, p.y + dy))); g.strokeStyle = c; g.lineWidth = w; g.lineJoin = g.lineCap = "round"; g.stroke(); };
      if (kind !== "fir") { wire(3, "rgba(0,0,0,.25)", 2); wire(2.2, "#1f3a2e"); wire(.8, "#4f7a65", -.5); }
      else {
        const rnd = seeded(5), T = this.twigs;
        // м'яка тінь, далі гілки від темних ззаду до світлих спереду
        wire(26, "rgba(4,10,16,.18)", 7);
        for (const [layer, gap, open, size] of [[0, 6.5, 1.15, 1.06], [1, 6, .8, .95], [2, 11, .55, .8]]) for (let s = 0, i = 0; s < this.total; s += gap, i++) {
          const p = this.at(s), back = rnd() < .5 ? Math.PI : 0, a = p.a + back + (i % 2 ? 1 : -1) * open * (.35 + rnd() * .75), k = size * (.85 + rnd() * .3), c = Math.cos(a) * k * d, n = Math.sin(a) * k * d;
          g.setTransform(c, n, -n, c, p.x * d, p.y * d); g.drawImage(T[layer][Math.floor(rnd() * 6)], -4, -22, 52, 44);
        }
        g.setTransform(d, 0, 0, d, 0, 0);
        // іній зверху
        g.lineCap = "round"; for (let s = 3; s < this.total; s += 5) { const p = this.at(s), up = -7 - rnd() * 9, x = p.x + (rnd() - .5) * 12; if (Math.abs(p.a) > 1.1) { rnd(); continue; } g.strokeStyle = `rgba(240,248,255,${.35 + rnd() * .5})`; g.lineWidth = 1.2 + rnd() * 1.5; g.beginPath(); g.moveTo(x, p.y + up); g.lineTo(x + 3 + rnd() * 4, p.y + up + 1.5); g.stroke(); }
      }
    }
    drawLive() {
      const g = this.F, d = this.dpr, kind = this.o.kind, n = this.lamps.length; g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, this.W * d, this.H * d); g.setTransform(d, 0, 0, d, 0, 0);
      const halo = (l, x, y, b, r) => { if (b > .02) { g.globalAlpha = clamp(b, 0, 1); g.drawImage(l.glow, x - r, y - r, r * 2, r * 2); } };
      const dot = (l, x, y, b, r) => { g.globalAlpha = 1; g.fillStyle = l.hex; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); g.fillStyle = b > .3 ? `rgba(255,253,240,${clamp(b, 0, 1) * .85})` : `rgba(10,10,16,${.5 - b})`; g.beginPath(); g.arc(x, y, r * (b > .3 ? .62 : 1), 0, 7); g.fill(); };
      for (const l of this.lights) {
        const p = this.at(l.s), b = this.bright(l), L = this.lamps[l.c % n];
        if (kind === "bulbs") { const a = clamp(-(p.a) * .25, -.4, .4); halo(L, p.x, p.y + 20, b, 46); g.save(); g.translate(p.x, p.y - 2); g.rotate(a); g.globalAlpha = 1; g.drawImage(L.off, -12, 0, 24, 34); g.globalAlpha = clamp(b, 0, 1); g.drawImage(L.on, -12, 0, 24, 34); g.restore(); }
        else if (kind === "fir") { const x = p.x + Math.cos(p.a + Math.PI / 2) * l.side * (3 + l.off * 9), y = p.y + Math.sin(p.a + Math.PI / 2) * l.side * (3 + l.off * 9); halo(L, x, y, b * .9, 30); dot(L, x, y, b, 3.5); }
        else { const s = Math.sin(l.a), c = Math.cos(l.a), end = 14 + l.n * 15; g.globalAlpha = .8; g.strokeStyle = "#31584a"; g.lineWidth = 1; g.beginPath(); g.moveTo(p.x, p.y); g.lineTo(p.x - s * end, p.y + c * end); g.stroke(); for (let k = 0; k < l.n; k++) { const q = 14 + k * 15 + 15, x = p.x - s * q, y = p.y + c * q, w = this.bright({ ...l, i: l.i + k * 2, off: (l.off + k * .13) % 1 }), M = this.lamps[(l.c + k) % n]; halo(M, x, y, w * .75, 22); dot(M, x, y, w, 2.8); } }
      }
      g.globalAlpha = 1;
      const h = this.hand; if (h && h.near) { g.globalAlpha = .9; g.drawImage(this.fire, h.near.x - 40, h.near.y - 40, 80, 80); g.strokeStyle = "#fff3d6"; g.lineWidth = 2; g.beginPath(); g.arc(h.near.x, h.near.y, 9 + Math.sin(this.t * 7) * 2, 0, 7); g.stroke(); g.globalAlpha = 1; }
      for (const i of this.shown) { const p = this.spot(i), k = 1 + Math.sin(i.pop * Math.PI) * .16 * (1 - i.pop) + (i.pop < .3 ? (i.pop - .3) * 1.4 : 0); this.toy(i.id, p.x, p.y, i.a, Math.max(.3, k), i); }
      for (const f of this.falling) this.toy(f.id, f.x, f.y, f.a, 1, f);
      if (h) this.toy(h.id, h.x, h.y - 12, h.a, 1.12, h);
    }
    toy(id, x, y, a, k, st) {
      const g = this.F, o = byId[id], u = SIZE / 100, t = this.t + (st.key || 0) * 1.7; g.save(); g.translate(x, y); g.rotate(a); g.scale(k, k);
      if (id === "lantern" && this.o.on) { const f = .75 + .25 * Math.sin(t * 9) * Math.sin(t * 3.1); g.globalAlpha = f; g.drawImage(this.fire, -62, -14, 124, 124); g.globalAlpha = 1; }
      if (id === "house" && this.o.on) { g.globalAlpha = .55; g.drawImage(this.fire, -45, 10, 90, 90); g.globalAlpha = 1; }
      g.drawImage(this.art[id], -SIZE / 2, -3, SIZE, SIZE * 1.2);
      g.scale(u, u); g.translate(-50, -4);
      if (o.live === "cat") {
        const p = st.blink < 0 ? .12 : 1, ang = Math.atan2(this.look.y - (y + 40), this.look.x - x) - a, far = Math.min(1, Math.hypot(this.look.x - x, this.look.y - y) / 120), ex = Math.cos(ang) * 2.2 * far, ey = Math.sin(ang) * 2.4 * far;
        for (const cx of [38, 62]) { g.fillStyle = "#fff8ea"; g.beginPath(); g.ellipse(cx, 55, 6.4, 7 * p, 0, 0, 7); g.fill(); if (p === 1) { g.fillStyle = "#24160c"; g.beginPath(); g.ellipse(cx + ex, 55 + ey, 4.3, 5.2, 0, 0, 7); g.fill(); g.fillStyle = "#fff"; g.beginPath(); g.arc(cx + ex + 1.6, 53 + ey, 1.5, 0, 7); g.fill(); } }
      } else if (o.live === "snow") {
        g.beginPath(); g.arc(50, 58, 37, 0, 7); g.clip(); g.fillStyle = "#fff"; const shake = Math.min(26, Math.abs(st.v || 0) * 9);
        for (let i = 0; i < 22; i++) { const q = i * 0.6180339, px = 13 + ((q * 7.3 + Math.sin(t * .7 + i) * .05 + (st.v || 0) * .02 * Math.sin(i * 9) + 9) % 1) * 74, py = 20 + ((q * 3.1 + t * (.07 + (i % 5) * .018)) % 1) * 72 - shake * ((i * 37) % 10) / 10; g.globalAlpha = .92; g.beginPath(); g.arc(px, py, 1.2 + (i % 3) * .5, 0, 7); g.fill(); }
      } else if (o.live === "aurora") {
        g.beginPath(); g.arc(50, 62, 38, 0, 7); g.clip(); g.globalCompositeOperation = "lighter";
        for (let b = 0; b < 3; b++) { g.beginPath(); for (let q = 0; q <= 12; q++) { const px = 8 + q * 7, py = 52 + b * 6 + Math.sin(q * .55 + t * (.9 + b * .2) + b * 2) * 8; if (q) g.lineTo(px, py); else g.moveTo(px, py); } for (let q = 12; q >= 0; q--) g.lineTo(8 + q * 7, 30 + b * 5 + Math.sin(q * .5 + t * .8 + b) * 7); g.closePath(); const f = g.createLinearGradient(0, 24, 0, 74), hue = [150, 172, 275][b] + Math.sin(t * .4) * 18; f.addColorStop(0, `hsla(${hue},90%,62%,0)`); f.addColorStop(1, `hsla(${hue},90%,62%,.42)`); g.fillStyle = f; g.fill(); }
      }
      g.restore();
    }
    draw() { if (this.dirty) { this.dirty = false; this.drawStill(); } this.drawLive(); }
  }
  root.SkynetGarland = { Garland, PALETTES, KINDS, SIZE };
})(typeof self === "object" ? self : this);
