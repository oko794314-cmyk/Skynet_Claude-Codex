/* Сніг на робочому столі: уся поведінка без малювання і без Windows.
   Координати — пікселі сторінки (вікно снігу накриває робочу область монітора). Сніжинки падають, лягають на верхній
   край видимих вікон і над панеллю завдань, курсор розкидає і кучугури, і те, що летить. Малює snow.html. */
(function (root, make) { if (typeof module === "object" && module.exports) module.exports = make(); else root.SkynetSnow = make(); })(typeof self === "object" ? self : this, () => {
  "use strict";
  const CELL = 3;                 // ширина стовпчика снігу
  const AMOUNT = { light: { flakes: 70, ground: 24, top: 9 }, normal: { flakes: 150, ground: 42, top: 15 }, storm: { flakes: 320, ground: 70, top: 22 } };
  const THIN = 9;                 // над панеллю завдань, коли вікно розгорнуте: лише тонка смужка
  const LOOSE = 420;              // більше розкиданих грудочок одночасно не буває
  const REACH = 30, WIND = 95;    // як далеко курсор бере кучугуру і відносить сніжинки
  const EDGE = 4;                 // вікно, чий верх так близько до краю екрана, снігу не тримає

  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const ease = (k) => { k = clamp(k, 0, 1); return k * k * (3 - 2 * k); };
  const wave = (x, s) => .5 + .25 * Math.sin(x * .013 + s) + .16 * Math.sin(x * .031 + s * 2.3) + .09 * Math.sin(x * .083 + s * 4.1); // рельєф кучугур, 0..1

  /** Шматки [a, b] мінус усе, що закрите. */
  function cut(parts, a, b) {
    const out = [];
    for (const [p, q] of parts) {
      if (b <= p || a >= q) { out.push([p, q]); continue; }
      if (a > p) out.push([p, a]);
      if (b < q) out.push([b, q]);
    }
    return out;
  }

  class Pile {
    constructor(id, x, y, w, seed) { this.id = id; this.seed = seed; this.x = x; this.y = y; this.w = 0; this.h = new Float32Array(0); this.parts = []; this.vx = 0; this.vy = 0; this.resize(w); }
    resize(w) {
      const n = Math.max(2, Math.ceil(w / CELL) + 1);
      if (n !== this.h.length) { const h = new Float32Array(n); h.set(this.h.subarray(0, n)); this.h = h; }
      this.w = w;
    }
    /** Скільки снігу тут може лежати: горбами, до країв сходить нанівець. */
    cap(i, max) {
      const x = i * CELL, side = this.id === 0 ? 1 : ease(Math.min(x, this.w - x) / 26);
      return max * (.5 + .5 * wave(x, this.seed)) * side;
    }
    at(x) { return this.h[clamp(Math.round((x - this.x) / CELL), 0, this.h.length - 1)]; }
    seen(x) { for (const [a, b] of this.parts) if (x >= a && x <= b) return true; return false; }
  }

  class Snow {
    constructor({ random = Math.random } = {}) {
      this.rnd = random; this.W = 0; this.H = 0; this.t = 0;
      this.piles = new Map(); this.wins = []; this.flakes = []; this.loose = [];
      this.ground = null; this.over = true; this.amount = AMOUNT.normal; this.gust = 0;
      this.cur = null; this.dirty = true; this.touched = 0;
    }
    resize(W, H) {
      if (W === this.W && H === this.H) return;
      this.W = W; this.H = H;
      if (this.ground) { this.ground.y = H; this.ground.resize(W); } else { const g = this.ground = new Pile(0, 0, H, W, 1.7); for (let i = 0; i < g.h.length; i++) g.h[i] = g.cap(i, this.amount.ground) * .3; }
      this.layout(); this.fill();
    }
    set({ amount, over }) { this.amount = AMOUNT[amount] || AMOUNT.normal; this.over = over !== false; this.fill(); this.dirty = true; }
    fill() {
      const n = Math.round(this.amount.flakes * clamp(this.W * this.H / (1920 * 1040), .4, 2));
      while (this.flakes.length < n) this.flakes.push(this.flake({}, this.rnd() * this.H));
      this.flakes.length = n;
      this.flakes.forEach((f, i) => { f.rank = i / n; });
    }
    flake(f, y) {
      const d = this.rnd(); // глибина: далекі дрібні й повільні
      f.x = this.rnd() * (this.W + 80) - 40; f.y = y; f.d = d; f.r = 1.3 + d * d * 4.2; f.v = 26 + d * 46; f.sway = 6 + this.rnd() * 14; f.ph = this.rnd() * 6.28;
      f.kind = d > .62 && this.rnd() < .55 ? 1 + Math.floor(this.rnd() * 3) : 0; f.rot = this.rnd() * 6.28; f.spin = (this.rnd() - .5) * .9; f.a = 0; f.wx = 0; f.wy = 0;
      return f;
    }

    /** Вікна програм згори вниз: [номер, x, y, ширина, висота]. */
    windows(list) {
      const live = new Set([0]);
      this.wins = list.map(([id, x, y, w, h]) => ({ id, x, y, w, h, tall: y <= EDGE }));
      for (const w of this.wins) {
        live.add(w.id);
        let p = this.piles.get(w.id);
        if (!p) { this.piles.set(w.id, new Pile(w.id, w.x, w.y, w.w, (Math.abs(w.id) % 97) / 7)); continue; }
        const dx = w.x - p.x, dy = w.y - p.y;
        if (dx || dy) { p.x = w.x; p.y = w.y; this.shake(p, dx, dy); }
        if (p.w !== w.w) p.resize(w.w);
      }
      for (const [id, p] of this.piles) if (!live.has(id)) { this.piles.delete(id); this.spill(p); }
      this.layout();
    }
    /** Які шматки кожного верхнього краю видно: решту закривають вікна, що лежать вище. */
    layout() {
      const above = [];
      for (const w of this.wins) {
        const p = this.piles.get(w.id);
        p.parts = w.tall || w.y > this.H ? [] : this.open(above, w.x, w.x + w.w, w.y - 1);
        above.push(w);
      }
      if (this.ground) { this.ground.parts = this.open(above.filter((w) => !w.tall), 0, this.W, this.H - 2); this.thin = this.wins.filter((w) => w.tall && w.y + w.h >= this.H - 2); }
      this.dirty = true;
    }
    open(above, a, b, y) {
      let parts = [[Math.max(0, a), Math.min(this.W, b)]];
      if (parts[0][0] >= parts[0][1]) return [];
      for (const w of above) if (y >= w.y && y < w.y + w.h) parts = cut(parts, w.x, w.x + w.w);
      return parts.filter(([p, q]) => q - p > CELL);
    }
    /** Вікно під точкою: найвище з тих, що її накривають. */
    under(x, y) { for (const w of this.wins) if (x >= w.x && x < w.x + w.w && y >= w.y && y < w.y + w.h) return w; return null; }
    limit(p, x) { return p.id !== 0 ? Infinity : this.thin.some((w) => x >= w.x && x < w.x + w.w) ? (this.over ? THIN * (.3 + .7 * wave(x, 4)) : 0) : Infinity; }

    toss(x, y, vx, vy, r) {
      if (this.loose.length >= LOOSE) return;
      this.loose.push({ x, y, vx, vy, r, life: 1.6 + this.rnd() * 1.4, age: 0 });
    }
    /** Вікно смикнули — частина снігу зісковзує і летить назад. */
    shake(p, dx, dy) {
      const pull = Math.hypot(dx, dy);
      if (pull < 5) return;
      const lose = clamp(pull / 160, 0, .5);
      for (let i = 0; i < p.h.length; i++) {
        const h = p.h[i]; if (h < 1) continue;
        p.h[i] = h * (1 - lose * (.4 + this.rnd() * .6));
        const x = p.x + i * CELL;
        if (this.rnd() < lose * .5 && p.seen(x)) this.toss(x - dx, p.y - dy - h * this.rnd(), -dx * 1.5 + (this.rnd() - .5) * 60, -30 - this.rnd() * 50 - Math.max(0, dy), 1 + this.rnd() * 2);
      }
      this.dirty = true;
    }
    /** Вікна не стало: сніг, що на ньому лежав, осипається. */
    spill(p) {
      for (const [a, b] of p.parts) for (let x = a; x < b; x += 7) { const h = p.at(x); if (h > 1.5) this.toss(x, p.y - h / 2, (this.rnd() - .5) * 50, -this.rnd() * 30, 1.2 + this.rnd() * 2); }
    }

    /** Курсор пройшов від минулої точки до цієї за dt секунд. */
    cursor(x, y, dt) {
      const was = this.cur; this.cur = { x, y };
      if (!was || !(dt > 0)) return;
      const dx = x - was.x, dy = y - was.y, way = Math.hypot(dx, dy);
      if (way < .5 || way > 900) return; // стрибок через пів екрана — не рух руки
      const vx = clamp(dx / dt, -2600, 2600), vy = clamp(dy / dt, -2600, 2600), steps = Math.min(24, Math.ceil(way / 12));
      for (let s = 1; s <= steps; s++) this.sweep(was.x + dx * s / steps, was.y + dy * s / steps, vx, vy);
      const near = (o, k) => { const q = clamp(((o.x - was.x) * dx + (o.y - was.y) * dy) / (way * way), 0, 1), far = Math.hypot(o.x - was.x - dx * q, o.y - was.y - dy * q); return far < WIND ? (1 - far / WIND) * k : 0; };
      for (const f of this.flakes) { const k = near(f, .11); if (k) { f.wx = clamp(f.wx + vx * k, -420, 420); f.wy = clamp(f.wy + vy * k, -420, 300); } }
      for (const l of this.loose) { const k = near(l, .05); if (k) { l.vx += vx * k; l.vy += vy * k; } }
      this.touched = this.t;
    }
    sweep(x, y, vx, vy) {
      const fast = clamp(Math.hypot(vx, vy) / 900, .12, 1);
      for (const p of [this.ground, ...this.piles.values()]) {
        if (!p || !p.parts.length || y > p.y + REACH || y < p.y - 80 - REACH || x < p.x - REACH || x > p.x + p.w + REACH) continue;
        const c = (x - p.x) / CELL, n = REACH / CELL;
        for (let i = Math.max(0, Math.ceil(c - n)); i <= Math.min(p.h.length - 1, c + n); i++) {
          const off = (i - c) * CELL, half = Math.sqrt(REACH * REACH - off * off), wx = p.x + i * CELL;
          const bottom = p.y - (y + half), top = Math.min(p.h[i], this.limit(p, wx)); // нижче bottom курсор снігу не дістає
          if (top < .6 || top <= bottom || !p.seen(wx)) continue;
          const take = (top - Math.max(0, bottom)) * (.25 + .6 * fast);
          p.h[i] = top - take;
          // половину згрібає вбік, решта злітає
          const to = clamp(i + Math.sign(vx || off || 1) * Math.round(n * .8 + this.rnd() * 5), 0, p.h.length - 1);
          p.h[to] = Math.min(p.h[to] + take * (1 - fast) * .8, this.amount.ground * 1.3);
          if (this.rnd() < take * .09 * (.4 + fast)) this.toss(wx, p.y - top * this.rnd(), vx * (.12 + this.rnd() * .22) + (this.rnd() - .5) * 90, vy * .16 - 60 - this.rnd() * 170 * fast, .9 + this.rnd() * 2.3);
          this.dirty = true;
        }
      }
    }

    /** Ліг на щось? Повертає кучугуру, чий край перетнули між y0 та y1. */
    landing(x, y0, y1) {
      for (const p of this.piles.values()) if (p.parts.length && y1 >= p.y - p.at(x) && y0 <= p.y + 2 && x >= p.x && x <= p.x + p.w && p.seen(x)) return p;
      const g = this.ground;
      return y1 >= g.y - Math.min(g.at(x), this.limit(g, x)) && g.seen(x) ? g : null;
    }
    settle(p, x, area) {
      const c = Math.round((x - p.x) / CELL), max = p.id === 0 ? this.amount.ground : this.amount.top;
      for (let k = -2; k <= 2; k++) { const i = c + k; if (i < 0 || i >= p.h.length) continue; const cap = p.cap(i, max); if (p.h[i] < cap) p.h[i] = Math.min(cap, p.h[i] + area * [.4, .24, .06][Math.abs(k)] / CELL); }
      this.dirty = true;
    }
    /** Дрібний сніг, якого окремо не видно: за кілька хвилин усе знов біле. Заразом круті схили осипаються. */
    dust(dt) {
      for (const p of [this.ground, ...this.piles.values()]) {
        if (!p) continue;
        const max = p.id === 0 ? this.amount.ground : this.amount.top, h = p.h, n = h.length;
        for (let i = 0; i < n; i++) {
          const cap = p.cap(i, max);
          if (h[i] < cap) h[i] = Math.min(cap, h[i] + (cap - h[i]) * dt / 60 + dt * .02); else h[i] += (cap - h[i]) * Math.min(1, dt / 6);
        }
        for (let i = 1; i < n; i++) { const d = h[i] - h[i - 1]; if (Math.abs(d) > 2.6) { const m = (Math.abs(d) - 2.6) * .3 * Math.sign(d); h[i] -= m; h[i - 1] += m; } }
      }
      this.dirty = true;
    }

    /** Чи є що показувати: коли все накрите вікнами, малювання зупиняється. */
    get idle() {
      if (this.loose.length || this.over && this.wins.some((w) => w.tall)) return false;
      const all = this.wins.find((w) => w.tall && w.x <= 2 && w.x + w.w >= this.W - 2 && w.y + w.h >= this.H - 2);
      return !!all && this.wins[0] === all && this.flakes.every((f) => f.a < .03);
    }
    step(dt) {
      dt = Math.min(dt, .05); this.t += dt;
      this.gust = 10 * Math.sin(this.t * .11) + 7 * Math.sin(this.t * .29 + 2);
      const calm = Math.exp(-dt * 1.5);
      for (const f of this.flakes) {
        f.wx *= calm; f.wy *= calm; f.ph += dt * .9; f.rot += f.spin * dt;
        const y0 = f.y;
        f.x += (this.gust * (.4 + f.d) + Math.cos(f.ph) * f.sway + f.wx) * dt; f.y += (f.v + f.wy) * dt;
        const on = this.under(clamp(f.x, 0, this.W - 1), Math.max(f.y, 0)), show = !on ? 1 : on.tall && this.over && f.rank < .3 ? 1 : 0; // над розгорнутим вікном летить лише третина
        f.a += (show - f.a) * Math.min(1, dt * (show ? 3 : 9));
        if (f.y > 0) { const p = this.landing(f.x, y0, f.y); if (p) { if (f.a > .3) this.settle(p, f.x, 3 + f.r * f.r); this.flake(f, -10 - this.rnd() * 40); continue; } }
        if (f.y > this.H + 12 || f.y < -120 || f.x < -60 || f.x > this.W + 60) this.flake(f, -10 - this.rnd() * 40);
      }
      const L = this.loose; let k = 0;
      for (const l of L) {
        l.age += dt; const y0 = l.y, drag = Math.exp(-dt * (1.9 - l.r * .25));
        l.vx *= drag; l.vy = l.vy * drag + 420 * dt; l.x += l.vx * dt; l.y += l.vy * dt;
        const p = l.vy > 0 && l.age > .08 ? this.landing(l.x, y0, l.y) : null;
        if (p) { this.settle(p, l.x, l.r * l.r * 2.4); continue; }
        if (l.age < l.life && l.y < this.H + 10) L[k++] = l;
      }
      L.length = k;
      this.acc = (this.acc || 0) + dt;
      if (this.acc >= .12) { this.dust(this.acc); this.acc = 0; }
    }
  }
  return { Snow, Pile, AMOUNT, CELL, THIN, cut };
});
