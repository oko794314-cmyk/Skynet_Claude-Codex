/* Гра зі снігом: ліпити й кидати сніжки, катати кулі, складати сніговика. Пет кидає у відповідь і допомагає ліпити.
   Поведінка (Play) не знає ні про Windows, ні про малювання; малює paint(). Координати — пікселі вікна снігу.
   З петом (його власне вікно) домовляється повідомленнями: send(повідомлення) і hear(повідомлення). */
(function (root, make) { if (typeof module === "object" && module.exports) module.exports = make(require("./skynet-snow.js")); else root.SkynetSnowPlay = make(root.SkynetSnow); })(typeof self === "object" ? self : this, (base) => {
  "use strict";
  const { cut, CELL } = base;
  const SMALL = 24;            // до такого розміру це сніжка: її кидають
  const BIG = 80, BASE = 30;   // найбільша куля; з якої пет уже бачить майбутнього сніговика
  const PACKED = 14;           // більша вже злежалась: від звичайного кидка чи падіння не розсипається
  const MANY = 14;             // більше куль одночасно не лежить
  const GRIP = 22;             // смужка снігу внизу, з якої можна ліпити
  const NEST = .8;             // наскільки кулі в сніговику втоплені одна в одну
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const ease = (k) => { k = clamp(k, 0, 1); return k * k * (3 - 2 * k); };

  class Play {
    constructor(snow, { random = Math.random, send = () => {} } = {}) {
      Object.assign(this, { snow, rnd: random, send, balls: [], shots: [], splats: [], sparks: [], hold: null, pet: null, petAt: -99, on: true, t: 0, quiet: 0, job: null, rest: 0, ids: 0, fresh: 0 });
    }
    set(on) { this.on = on; if (!on) { this.hold = this.job = null; this.balls.length = this.shots.length = this.splats.length = 0; } }
    get busy() { return !!(this.hold || this.shots.length || this.splats.length || this.sparks.length || this.job || this.balls.some((b) => b.way || b.dress > 0 && b.dress < 1 || b.ammo || (this.hidden(b) ? b.show > .03 : b.show < .97))); }
    /** Рука чи політ: малювати частіше. */
    get lively() { return !!(this.hold || this.shots.length || this.balls.some((b) => b.way)); }

    /* ---------- що де лежить ---------- */
    floor(x) { const g = this.snow.ground; return this.snow.H - (g ? Math.min(12, Math.min(g.at(x), this.snow.limit(g, x)) * .4) : 0); }
    base(b) { while (b.on) b = b.on; return b; }
    /** Уся вежа, якій належить куля, знизу вгору. */
    man(b) { const all = [this.base(b)]; while (all[all.length - 1].top) all.push(all[all.length - 1].top); return all; }
    /** Закрита вікном програми: не малюється й не береться. */
    hidden(b) { return !b.ammo && this.hold?.b !== b && !b.way && this.man(b).some((o) => this.snow.under(o.x, o.y)); }
    ball(x, y, r, more) {
      const b = { id: ++this.ids, x, y, r, vx: 0, vy: 0, rot: this.rnd() * 6, on: null, top: null, way: "", dress: 0, crack: 0, born: this.t, show: 0, ...more };
      if (this.balls.length >= MANY) { const old = this.balls.find((o) => o.r < BASE && !o.on && !o.top && !o.way && this.hold?.b !== o) || this.balls.find((o) => !o.way && this.hold?.b !== o); if (old) this.drop(old); }
      this.balls.push(b); return b;
    }
    free(b) { if (b.on) { this.base(b).dress = 0; b.on.top = null; b.on = null; } if (b.top) { const t = b.top; this.base(b).dress = 0; b.top = null; t.on = null; t.way = "fall"; t.vx = t.vy = 0; } }
    drop(b) { this.free(b); const i = this.balls.indexOf(b); if (i >= 0) this.balls.splice(i, 1); this.fresh++; }
    /** Розсипається на грудочки. */
    burst(b, vx = 0, vy = 0) {
      const n = Math.min(60, 8 + b.r * .8);
      for (let i = 0; i < n; i++) { const a = this.rnd() * 6.28, k = Math.sqrt(this.rnd()) * b.r; this.snow.toss(b.x + Math.cos(a) * k, b.y + Math.sin(a) * k, vx * .25 + Math.cos(a) * (60 + this.rnd() * 160), vy * .1 + Math.sin(a) * 120 - 70, 1.4 + this.rnd() * (1.5 + b.r * .05)); }
      this.drop(b);
    }

    /** Удар: сильний лишає тріщину, а коли їх забагато, куля розсипається. Повертає, чи вціліла. */
    hurt(b, much, vx = 0, vy = 0) {
      b.crack += much; if (b.crack >= 1) { this.burst(b, vx, vy); return false; }
      this.fresh++; for (let i = 0; i < b.r / 3; i++) this.snow.toss(b.x + (this.rnd() - .5) * b.r * 1.6, b.y + (this.rnd() - .5) * b.r, (this.rnd() - .5) * 240, -70 - this.rnd() * 130, 1.3 + this.rnd() * 2.2);
      return true;
    }
    /** Куля, на яку ця може стати: вільна зверху, не надто мала, вежа ще не з трьох. */
    seat(b, near = 1) {
      return this.balls.find((o) => o !== b && !o.top && !o.way && !o.ammo && this.hold?.b !== o && b.r > 8 && o.r > PACKED && b.r <= o.r * 1.25 && this.man(o).length < 3 && !this.hidden(o) && Math.abs(b.x - o.x) < o.r * near && b.y < o.y) || null;
    }

    /* ---------- рука ---------- */
    /** Де вікно снігу бере мишу: кулі та смужка снігу внизу; решта екрана лишається програмам. */
    hits() {
      if (!this.on) return [];
      const { H, ground, wins } = this.snow;
      const out = this.balls.filter((b) => !b.way && !this.hidden(b)).map((b) => [b.x - b.r, b.y - b.r, b.r * 2, b.r * 2]);
      let parts = ground ? ground.parts : [];
      for (const w of wins) if (w.y < H - 2 && w.y + w.h > H - GRIP) parts = cut(parts, w.x, w.x + w.w);
      for (const [a, b] of parts) if (b - a > 40) out.push([a, H - GRIP, b - a, GRIP]);
      return out.map((r) => r.map(Math.round));
    }
    press(x, y) {
      if (!this.on) return false;
      let b = null;
      for (const o of this.balls) if (!o.way && !this.hidden(o) && Math.hypot(o.x - x, o.y - y) <= o.r + 3) b = o; // верхня з тих, що під курсором
      if (!b) {
        if (!this.hits().some(([X, Y, w, h]) => h === GRIP && x >= X && x <= X + w && y >= Y - 2)) return false;
        b = this.ball(x, Math.min(y, this.floor(x) - 9), 10); this.scoop(x, 14, .6);
      }
      this.free(b); b.mine = true; b.ammo = 0; b.way = ""; if (this.job?.b === b) this.job = null;
      this.hold = { b, ox: x - b.x, oy: y - b.y, x, y, vx: 0, vy: 0 }; this.quiet = 0; this.fresh++;
      return true;
    }
    /** Забирає сніг із землі навколо x. Повертає, скільки його там було. */
    scoop(x, wide, share) {
      const g = this.snow.ground; if (!g) return 0;
      let had = 0, n = 0;
      for (let i = Math.max(0, Math.round((x - wide) / CELL)); i <= Math.min(g.h.length - 1, (x + wide) / CELL); i++) { had += g.h[i]; n++; g.h[i] *= 1 - share; }
      this.snow.dirty = true; return n ? had / n : 0;
    }
    drag(x, y, dt) {
      const h = this.hold; if (!h) return;
      const b = h.b, was = b.x; dt = clamp(dt, .004, .1);
      const k = Math.min(1, dt * 18); h.vx += ((x - h.x) / dt - h.vx) * k; h.vy += ((y - h.y) / dt - h.vy) * k; h.x = x; h.y = y; h.still = 0;
      b.x = clamp(x - h.ox, b.r * .6, this.snow.W - b.r * .6);
      const low = this.floor(b.x) - b.r * .92; b.y = Math.min(y - h.oy, low);
      if (b.y >= low - b.r * .3) this.roll(b, b.x - was);
      this.quiet = 0;
    }
    /** Котиться по снігу й росте. */
    roll(b, dx) {
      b.rot += dx / b.r; const way = Math.min(Math.abs(dx), 160); if (way < .3) return;
      b.crack = Math.max(0, b.crack - way / 500); // свіжий сніг заліплює тріщини
      const had = this.scoop(b.x, b.r * .5, .22);
      if (b.r < BIG) b.r = Math.min(BIG, b.r + way * 1.2 / b.r * clamp(had / 9, .4, 1)); // сніг під нею рідшає, але зовсім рости вона не перестає
      b.y = Math.min(b.y, this.floor(b.x) - b.r * .92);
    }
    let() {
      const h = this.hold; if (!h) return; this.hold = null; const b = h.b, v = Math.hypot(h.vx, h.vy);
      const top = b.r <= SMALL ? 2100 : 700, k = v > top ? top / v : 1; b.vx = h.vx * k; b.vy = h.vy * k;
      const o = this.seat(b, 1.15);
      if (o && b.y > o.y - (o.r + b.r) * 1.7) { b.way = "fall"; b.vx = b.vy = 0; } // відпустили над кулею: стає на неї, хоч би як швидко вела рука
      else if (b.r <= SMALL && v > (b.r <= PACKED ? 750 : 1300)) b.way = "fly"; else { b.way = "fall"; if (b.r > SMALL) { b.vx *= .5; b.vy = Math.max(-300, b.vy * .5); } else { b.vx *= .4; b.vy *= .4; } }
      this.quiet = 0;
    }

    /* ---------- щокадру ---------- */
    step(dt) {
      if (!this.on) return;
      dt = Math.min(dt, .05); this.t += dt; this.quiet = this.hold ? 0 : this.quiet + dt; this.rest = Math.max(0, this.rest - dt);
      if (this.hold) { const h = this.hold; h.still = (h.still || 0) + dt; if (h.still > .08) h.vx = h.vy = 0; } // рука зупинилась: це вже не кидок
      for (const b of [...this.balls]) { b.show += ((this.hidden(b) ? 0 : 1) - b.show) * Math.min(1, dt * 9); this.move(b, dt); }
      for (const s of this.shots) { s.t += dt; if (s.t >= s.d) { this.splats.push(this.splat(s.tx, s.ty, s.r)); s.over = true; } }
      this.shots = this.shots.filter((s) => !s.over);
      for (const s of this.splats) { s.t += dt; for (const d of s.drops) { d.y += d.v * dt * ease(s.t * 2); d.v *= Math.exp(-dt * .5); } }
      this.splats = this.splats.filter((s) => s.t < s.life);
      for (const s of this.sparks) { s.t += dt; s.x += s.vx * dt; s.y += s.vy * dt; } this.sparks = this.sparks.filter((s) => s.t < s.life);
      this.plan(dt);
    }
    move(b, dt) {
      if (this.hold?.b === b) return;
      const { W } = this.snow;
      if (b.dress > 0 && b.dress < 1) b.dress = Math.min(1, b.dress + dt / 1.1);
      if (b.ammo && (b.ammo -= dt) <= 0) { b.ammo = 0; return this.burst(b); }
      if (b.way === "roll") { // котить пет
        const w = b.path; w.t += dt; const k = clamp(w.t / w.d, 0, 1), x = w.from + (w.to - w.from) * k, dx = x - b.x;
        b.x = x; b.r = w.r0 + (w.r1 - w.r0) * Math.sqrt(k); b.rot += dx / b.r; this.scoop(x, b.r * .5, .12); b.y = this.floor(x) - b.r * .92;
        if (k >= 1) b.way = ""; return;
      }
      if (b.way === "lift") { // пет піднімає чарами
        const w = b.path, k = clamp((w.t += dt) / w.d, 0, 1), e = ease(k), o = w.on;
        if (!this.balls.includes(o) || o.top || this.hold?.b === o) { b.way = "fall"; return; }
        const tx = o.x, ty = o.y - (o.r + b.r) * NEST; b.x = w.x + (tx - w.x) * ease(k * 1.4 - .3); b.y = w.y + (ty - w.y) * e - Math.sin(k * Math.PI) * 46; b.rot += dt * .8;
        if (this.rnd() < dt * 26) this.spark(b.x + (this.rnd() - .5) * b.r * 2.2, b.y + (this.rnd() - .5) * b.r * 2);
        if (k >= 1) { b.way = ""; this.put(b, o); } return;
      }
      if (b.on) { const o = b.on; b.x += (o.x - b.x) * Math.min(1, dt * 14); b.y += (o.y - (o.r + b.r) * NEST - b.y) * Math.min(1, dt * 14); return; }
      if (b.way === "fly" || b.way === "fall") {
        b.vy += (b.way === "fly" ? 1000 : 1700) * dt; b.x += b.vx * dt; b.y += b.vy * dt; b.rot += b.vx * dt / b.r;
        const p = this.pet;
        if (p && b.way === "fly" && Math.hypot(b.x - p.x, b.y - (p.y - 5.6 * p.u)) < 4.4 * p.u + b.r) { this.send({ type: "hit", power: Math.hypot(b.vx, b.vy) }); return this.burst(b, b.vx, b.vy); }
        if (b.vy > 0 && b.way === "fall") { const o = this.seat(b, 1.15); if (o && b.y + b.r * .8 >= o.y - o.r * .8) { b.way = ""; return this.put(b, o); } }
        if (b.way === "fly") for (const o of this.balls) if (o !== b && !o.way && !o.ammo && !this.hidden(o) && Math.hypot(b.x - o.x, b.y - o.y) < o.r + b.r * .6) { this.burst(b, b.vx, b.vy); this.hurt(o, .34); return; } // три влучання розбивають і сніговика
        const low = this.floor(b.x) - b.r * .92;
        if (b.x < -60 || b.x > W + 60) return this.drop(b);
        if (b.way === "fall") { if (b.x < b.r) { b.x = b.r; b.vx *= -.3; } if (b.x > W - b.r) { b.x = W - b.r; b.vx *= -.3; } }
        if (b.y >= low) {
          if (b.way === "fly" && b.r <= PACKED) return this.burst(b, b.vx, b.vy);
          b.y = low; const hit = b.way === "fly" ? .5 : b.vy > 1250 ? .25 + (b.vy - 1250) / 1600 : 0; // падіння з пів екрана куля витримує цілою
          if (hit && !this.hurt(b, hit, b.vx, b.vy)) return; b.way = "fall"; if (b.vy > 240) { b.vy *= -.16; for (let i = 0; i < b.r / 3; i++) this.snow.toss(b.x + (this.rnd() - .5) * b.r * 1.6, low + b.r * .7, (this.rnd() - .5) * 190, -60 - this.rnd() * 110, 1.2 + this.rnd() * 2); }
          else { b.vy = 0; b.way = ""; this.fresh++; }
        }
        return;
      }
      b.vx *= Math.exp(-dt * 3.4); if (Math.abs(b.vx) > 4) { b.x = clamp(b.x + b.vx * dt, b.r * .6, W - b.r * .6); b.rot += b.vx * dt / b.r; }
      b.y = this.floor(b.x) - b.r * .92;
      for (const o of this.balls) if (o !== b && !o.on && !o.way && !o.ammo && !b.ammo && this.hold?.b !== o) { const gap = Math.abs(o.x - b.x), need = (o.r + b.r) * .97; if (gap < need && b.r <= o.r) b.x += Math.sign(b.x - o.x || 1) * Math.min(need - gap, 160 * dt); }
      if (b.r <= SMALL && !b.top && this.t - b.born > (b.r <= PACKED ? 180 : 900)) this.burst(b); // забуті сніжки тануть
    }
    put(b, o) { b.on = o; o.top = b; b.vx = b.vy = 0; b.ammo = 0; this.fresh++; for (let i = 0; i < 8; i++) this.snow.toss(b.x + (this.rnd() - .5) * b.r * 1.6, b.y + b.r * .8, (this.rnd() - .5) * 150, -40 - this.rnd() * 70, 1.2 + this.rnd() * 1.6); }
    spark(x, y) { this.sparks.push({ x, y, vx: (this.rnd() - .5) * 40, vy: -20 - this.rnd() * 40, t: 0, life: .5 + this.rnd() * .5, r: 2 + this.rnd() * 3 }); }
    splat(x, y, r) {
      const drops = [], blobs = [];
      for (let i = 0; i < 13; i++) { const a = i / 13 * 6.28 + this.rnd() * .4, k = r * (.72 + this.rnd() * .5); blobs.push([Math.cos(a) * k * .8, Math.sin(a) * k * .8, r * (.2 + this.rnd() * .26)]); }
      for (let i = 0; i < 14; i++) { const a = this.rnd() * 6.28, k = r * (1.25 + this.rnd() * 1.1); blobs.push([Math.cos(a) * k, Math.sin(a) * k, r * (.04 + this.rnd() * .1)]); }
      for (let i = 0; i < 4; i++) drops.push({ x: (i - 1.5) * r * .42 + (this.rnd() - .5) * r * .2, y: r * .4, r: r * (.11 + this.rnd() * .08), v: 34 + this.rnd() * 60 });
      return { x, y, r, blobs, drops, t: 0, life: 3.4 };
    }

    /* ---------- пет ---------- */
    /** Чого бракує сніговику, коли рука відпочиває: кулі чи прикрас. */
    plan(dt) {
      if (this.job) { if ((this.job.t += dt) > 32 || this.hold) { this.job = null; this.rest = 5; } return; }
      if (this.quiet < 1.6 || this.rest) return;
      const root = this.balls.find((b) => !b.on && !b.way && b.mine && b.r >= BASE && !b.dress && !this.hidden(b)); if (!root) return;
      const all = this.man(root), top = all[all.length - 1], here = this.pet && !this.pet.away && this.t - this.petAt < 5;
      if (all.length === 3) { if (here) { this.job = { root, t: 0 }; this.send({ type: "help", kind: "dress", x: root.x, r: root.r }); } else this.finish(root); return; }
      if (!here) return;
      const near = this.balls.filter((b) => b !== root && !b.on && !b.top && !b.way && !b.ammo && b.r >= top.r * .45 && b.r <= top.r * .95 && Math.abs(b.x - root.x) < 700 && !this.hidden(b)).sort((a, b) => Math.abs(a.x - root.x) - Math.abs(b.x - root.x))[0];
      const side = near ? Math.sign(near.x - root.x) || 1 : root.x < this.snow.W / 2 ? 1 : -1, r = near ? near.r : top.r * (all.length === 1 ? .74 : .72);
      this.job = { root, top, b: near || null, side, r, t: 0 };
      this.send({ type: "help", kind: "ball", x: root.x, r: root.r, side, size: r, from: near ? near.x : root.x + side * Math.min(520, side > 0 ? this.snow.W - root.x - 160 : root.x - 160) });
    }
    finish(root) { if (this.man(root).length !== 3 || root.dress) return; root.dress = .01; const h = this.man(root)[2]; for (let i = 0; i < 26; i++) this.spark(h.x + (this.rnd() - .5) * h.r * 3, h.y + (this.rnd() - .5) * h.r * 3); this.fresh++; }
    hear(m) {
      if (m.type === "at") { this.pet = m.away ? null : { x: m.x, y: m.y, u: m.u }; this.petAt = this.t; return; }
      if (!this.on) return;
      const j = this.job;
      if (m.type === "busy") { this.job = null; this.rest = 7; }
      else if (m.type === "throw") { // сніжка летить «у скло»
        const { W, H } = this.snow, c = this.snow.cur;
        let tx = W * (.2 + this.rnd() * .6), ty = H * (.2 + this.rnd() * .45);
        if (m.aim && c) { tx = c.x + (this.rnd() - .5) * 220; ty = c.y + (this.rnd() - .5) * 160; } else for (let i = 0; i < 8 && c && Math.hypot(tx - c.x, ty - c.y) < 330; i++) { tx = W * (.15 + this.rnd() * .7); ty = H * (.15 + this.rnd() * .55); }
        this.shots.push({ x: m.x, y: m.y, tx: clamp(tx, 70, W - 70), ty: clamp(ty, 70, H - 90), t: 0, d: .62, r: 46 + this.rnd() * 26 });
      }
      else if (m.type === "ammo") { // «Сніжки» з меню пета: кілька готових сніжок поруч, навіть коли вікно розгорнуте
        for (let i = 0; i < 4; i++) { const x = clamp(m.x + (m.x > this.snow.W / 2 ? -1 : 1) * (150 + i * 52), 30, this.snow.W - 30); this.ball(x, this.floor(x) - 60, 17, { ammo: 90, way: "fall", mine: true }); }
      }
      else if (m.type === "roll" && j?.root) { const b = j.b && this.balls.includes(j.b) ? j.b : this.ball(m.from, 0, 12); j.b = b; b.way = "roll"; b.path = { from: j.b === b && b.r > 12 ? b.x : m.from, to: j.root.x + j.side * (j.root.r + j.r + 4), t: 0, d: m.ms / 1000, r0: b.r, r1: j.r }; b.x = b.path.from; }
      else if (m.type === "lift" && j?.b && this.balls.includes(j.b) && this.balls.includes(j.top)) { const b = j.b; b.way = "lift"; b.path = { x: b.x, y: b.y, on: j.top, t: 0, d: 1.25 }; }
      else if (m.type === "dress" && j?.root) this.finish(j.root);
      else if (m.type === "done") { this.job = null; this.rest = .6; }
    }

    /* ---------- пам'ять ---------- */
    save() { return this.balls.filter((b) => !b.on && !b.way && !b.ammo && b.r > SMALL && this.hold?.b !== b).map((b) => ({ x: Math.round(b.x), r: this.man(b).map((o) => Math.round(o.r)), d: b.dress ? 1 : 0, m: b.mine ? 1 : 0 })); }
    load(list) {
      for (const s of (Array.isArray(list) ? list : []).slice(0, 5)) {
        if (!(s.x >= 0) || !Array.isArray(s.r)) continue;
        let under = null; for (const r of s.r.slice(0, 3)) { if (!(r > 5 && r <= BIG)) break; const b = this.ball(clamp(s.x, 0, this.snow.W), 0, r, { mine: !!s.m }); b.y = under ? under.y - (under.r + r) * NEST : this.floor(b.x) - r * .92; if (under) { b.on = under; under.top = b; } else b.dress = s.d ? 1 : 0; under = b; }
      }
    }
  }

  /* ================= малюнок ================= */
  let skin = null; // заготовка кулі: світло згори ліворуч, холодна тінь знизу
  function orb() {
    if (skin) return skin; const S = 180, c = document.createElement("canvas"); c.width = c.height = S; const g = c.getContext("2d"), m = S / 2, R = m - 3;
    const light = g.createRadialGradient(m * .68, m * .6, R * .08, m, m, R); light.addColorStop(0, "#ffffff"); light.addColorStop(.45, "#f6faff"); light.addColorStop(.78, "#d9e5f6"); light.addColorStop(1, "#a9c0e0");
    g.fillStyle = light; g.beginPath(); for (let i = 0; i <= 72; i++) { const a = i / 72 * 6.283, r = R * (1 - .012 * Math.sin(a * 7) - .01 * Math.sin(a * 13 + 1)); g.lineTo(m + Math.cos(a) * r, m + Math.sin(a) * r); } g.fill();
    g.lineWidth = 2; g.strokeStyle = "rgba(112,143,190,.55)"; g.stroke(); return (skin = c);
  }
  const DENTS = [[.1, -.52, .17], [.5, .06, .13], [-.42, .22, .19], [.12, .5, .15], [-.55, -.3, .1], [.44, -.42, .09], [-.05, 0, .08]];
  function drawBall(g, b, alpha) {
    g.globalAlpha = alpha; g.drawImage(orb(), b.x - b.r, b.y - b.r, b.r * 2, b.r * 2);
    if (b.r < 9) return; const c = Math.cos(b.rot), s = Math.sin(b.rot); // вм'ятинки крутяться разом із кулею
    for (const [x, y, r] of DENTS) { const X = b.x + (x * c - y * s) * b.r, Y = b.y + (x * s + y * c) * b.r; g.fillStyle = "rgba(150,178,216,.2)"; g.beginPath(); g.ellipse(X, Y, r * b.r, r * b.r * .72, b.rot, 0, 6.29); g.fill(); g.fillStyle = "rgba(255,255,255,.45)"; g.beginPath(); g.ellipse(X + r * b.r * .16, Y + r * b.r * .2, r * b.r * .8, r * b.r * .52, b.rot, 0, 6.29); g.fill(); }
    if (!(b.crack > .05)) return; // тріщини: видно, що ще удар-другий, і розсиплеться
    g.lineCap = g.lineJoin = "round"; g.strokeStyle = "rgba(86,114,160,.75)"; g.lineWidth = Math.max(1.2, b.r * .035); g.beginPath();
    for (let i = 0; i < Math.min(5, Math.ceil(b.crack * 5)); i++) { const a = b.rot + i * 2.4, at = (k, off) => [b.x + Math.cos(a + off) * b.r * k, b.y + Math.sin(a + off) * b.r * k]; g.moveTo(...at(.94, 0)); g.lineTo(...at(.7, .16)); g.lineTo(...at(.5, -.1)); g.lineTo(...at(.28, .14)); } g.stroke();
  }
  const dot = (g, x, y, r, fill) => { g.fillStyle = fill; g.beginPath(); g.arc(x, y, r, 0, 6.29); g.fill(); };
  function dress(g, [, mid, head], k, alpha, look, t) {
    const pop = (a) => { const q = clamp((k - a) / .3, 0, 1); return q < 1 ? q * (1 + .5 * Math.sin(q * Math.PI)) : 1; }, r = head.r, x = head.x, y = head.y;
    g.globalAlpha = alpha; g.lineCap = g.lineJoin = "round";
    const arms = pop(.1); g.strokeStyle = "#6d4a36"; g.lineWidth = Math.max(2, mid.r * .09);
    for (const s of [-1, 1]) { const a = mid.x + s * mid.r * .85, b = mid.y - mid.r * .2, wag = Math.sin(t * 1.6 + s) * .05, ex = a + s * mid.r * .95 * arms, ey = b - mid.r * (.62 + wag) * arms; g.beginPath(); g.moveTo(a, b); g.quadraticCurveTo(a + s * mid.r * .5 * arms, b - mid.r * .12 * arms, ex, ey); g.moveTo(a + s * mid.r * .62 * arms, b - mid.r * .34 * arms); g.lineTo(a + s * mid.r * .98 * arms, b - mid.r * .22 * arms); g.stroke(); }
    for (let i = 0; i < 3; i++) dot(g, mid.x + look * mid.r * .1, mid.y - mid.r * .18 + i * mid.r * .34, mid.r * .075 * pop(.15 + i * .08), "#2c2430");
    const sc = pop(.25), sy = y + r * .82; // шарф
    g.strokeStyle = "#8d5fd0"; g.lineWidth = r * .34 * sc; if (sc > 0) { g.beginPath(); g.moveTo(x - r * .72, sy - r * .1); g.quadraticCurveTo(x, sy + r * .26, x + r * .72, sy - r * .1); g.stroke(); g.lineWidth = r * .28 * sc; g.beginPath(); g.moveTo(x + r * .4, sy + r * .04); g.quadraticCurveTo(x + r * .62, sy + r * .4, x + r * (.5 + Math.sin(t * 1.3) * .05), sy + r * .82 * sc); g.stroke(); g.strokeStyle = "#f0b486"; g.lineWidth = r * .07; g.beginPath(); g.moveTo(x + r * .4, sy + r * .62 * sc); g.lineTo(x + r * .66, sy + r * .66 * sc); g.stroke(); }
    const fx = x + look * r * .16, eye = pop(.4), blink = t % 4.6 < .12 ? .12 : 1;
    for (const s of [-1, 1]) { g.fillStyle = "#2c2430"; g.beginPath(); g.ellipse(fx + s * r * .3, y - r * .12, r * .105 * eye, r * .13 * eye * blink, 0, 0, 6.29); g.fill(); if (blink === 1) dot(g, fx + s * r * .3 - r * .03, y - r * .16, r * .035 * eye, "#fff"); dot(g, fx + s * r * .52, y + r * .14, r * .1 * eye, "rgba(240,150,150,.38)"); }
    for (let i = -2; i <= 2; i++) dot(g, fx + i * r * .13, y + r * (.44 - i * i * .035), r * .042 * eye, "#2c2430");
    const n = pop(.5), dir = look < 0 ? -1 : 1; g.fillStyle = "#f08a3c"; g.beginPath(); g.moveTo(fx, y - r * .02); g.quadraticCurveTo(fx + dir * r * .4 * n, y + r * .02, fx + dir * r * .72 * n, y + r * .16 * n); g.quadraticCurveTo(fx + dir * r * .3 * n, y + r * .24 * n, fx, y + r * .2 * n); g.fill();
    const h = pop(.62); if (h <= 0) return; // капелюшок, як у пета
    g.save(); g.translate(x, y - r * .62 - (1 - Math.min(1, h)) * r); g.rotate(-.1); g.scale(h, h);
    const cone = g.createLinearGradient(-r, 0, r, 0); cone.addColorStop(0, "#7d4560"); cone.addColorStop(.5, "#653450"); cone.addColorStop(1, "#43233a"); g.fillStyle = cone;
    g.beginPath(); g.moveTo(-r * .86, r * .1); g.quadraticCurveTo(-r * .5, -r * .75, r * .02, -r * 1.3); g.quadraticCurveTo(r * .4, -r * 1.62, r * .98, -r * 1.12); g.quadraticCurveTo(r * .5, -r * 1.16, r * .5, -r * .85); g.quadraticCurveTo(r * .62, -r * .4, r * .86, r * .1); g.quadraticCurveTo(0, r * .34, -r * .86, r * .1); g.fill();
    g.strokeStyle = "#c3a4ec"; g.lineWidth = r * .15; g.beginPath(); g.moveTo(-r * .8, r * .06); g.quadraticCurveTo(0, r * .3, r * .8, r * .06); g.stroke(); dot(g, r * 1, -r * 1.1, r * .16, "#f3e6d8"); g.restore();
  }
  function drawSplat(g, s) {
    const out = clamp((s.life - s.t) / 1.1, 0, 1), k = Math.min(1, .55 + s.t * 7); g.save(); g.translate(s.x, s.y + ease(s.t / s.life) * 16); g.globalAlpha = out * .96;
    for (const [grow, fill] of [[1.6, "rgba(112,143,190,.5)"], [0, "#f8fbff"]]) {
      g.fillStyle = fill; g.beginPath(); g.moveTo(s.r * .8 * k + grow, 0); g.arc(0, 0, s.r * .8 * k + grow, 0, 6.29);
      for (const [x, y, r] of s.blobs) { g.moveTo(x * k + r * k + grow, y * k); g.arc(x * k, y * k, r * k + grow, 0, 6.29); }
      for (const d of s.drops) { g.moveTo(d.x + d.r + grow, d.y); g.arc(d.x, d.y, d.r + grow, 0, 6.29); g.rect(d.x - d.r * .7 - grow, 0, d.r * 1.4 + grow * 2, Math.max(0, d.y)); }
      g.fill("nonzero");
    }
    g.fillStyle = "rgba(196,214,238,.55)"; g.beginPath(); g.ellipse(s.r * .1, s.r * .22, s.r * .5 * k, s.r * .3 * k, .2, 0, 6.29); g.fill(); g.fillStyle = "#fff"; g.beginPath(); g.ellipse(-s.r * .16, -s.r * .16, s.r * .44 * k, s.r * .34 * k, -.3, 0, 6.29); g.fill(); g.restore();
  }
  function paint(g, play) {
    const c = play.snow.cur, held = play.hold?.b;
    for (const b of play.balls) if (!b.on && b.show > .03 && !b.way && b !== held) { g.globalAlpha = b.show * .3; g.fillStyle = "#4b6690"; g.beginPath(); g.ellipse(b.x + b.r * .12, play.floor(b.x) - 1, b.r * .95, Math.max(2, b.r * .13), 0, 0, 6.29); g.fill(); }
    for (const b of play.balls) if (!b.on && b !== held && b.show > .03) { const all = play.man(b); for (const o of all) drawBall(g, o, b.show); if (b.dress && all.length === 3) dress(g, all, b.dress, b.show, c ? clamp((c.x - all[2].x) / 260, -1, 1) : .4, play.t); }
    if (held) drawBall(g, held, 1);
    for (const s of play.splats) drawSplat(g, s);
    for (const s of play.shots) { const k = s.t / s.d, r = 7 + k * k * s.r * .95; drawBall(g, { x: s.x + (s.tx - s.x) * k, y: s.y + (s.ty - s.y) * k - Math.sin(k * Math.PI) * 90, r, rot: k * 5 }, 1); }
    for (const s of play.sparks) { g.globalAlpha = 1 - s.t / s.life; g.fillStyle = "#b98af0"; const r = s.r; g.fillRect(s.x - r * 1.5, s.y - r / 2, r * 3, r); g.fillRect(s.x - r / 2, s.y - r * 1.5, r, r * 3); }
    g.globalAlpha = 1;
  }
  return { Play, paint, BASE, BIG, SMALL };
});
