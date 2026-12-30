// The body of the island: a drop of ink hanging from the top edge of the screen. Its lower edge is a row of points on
// springs, so it sways when the island grows, answers the cursor, dances to the sound and lets drops fall.
// Nothing is drawn while nothing moves.

const N = 72, STEP = 1 / 120, LEFT = 24; // room at the sides for the shoulders
export const ROOM = 64; // room below for waves and falling drops

/** A value on a spring. */
export class Spring {
  constructor(v, k = 260, d = 25) { this.v = this.to = v; this.s = 0; this.k = k; this.d = d; }
  step(dt) { this.s += ((this.to - this.v) * this.k - this.s * this.d) * dt; this.v += this.s * dt; }
  jump(v) { this.v = this.to = v; this.s = 0; }
  get still() { return Math.abs(this.to - this.v) < 0.05 && Math.abs(this.s) < 0.5; }
}

export class Liquid {
  /** onSize(w, h, y) moves the content together with the body. */
  constructor(canvas, onSize) {
    this.c = canvas; this.g = canvas.getContext('2d'); this.onSize = onSize;
    this.w = new Spring(170); this.h = new Spring(40); this.y = new Spring(-70, 200, 24); this.r = new Spring(20);
    this.p = new Float32Array(N); this.s = new Float32Array(N);
    this.sag = new Spring(3, 120, 9);
    this.drops = []; this.mode = 'calm'; this.level = 0; this.beat = 0; this.t = 0; this.last = 0; this.raf = 0;
    this.color = { a: '#120f0d', b: '#120f0d', line: '', glow: 0 };
    this.on = true; // the liquid edge can be switched off
    this.mix = 0; // how strongly the coloured edge is seen
  }
  size(w, h, r = 22) {
    const dw = w - this.w.to, dh = h - this.h.to;
    this.w.to = w; this.h.to = h; this.r.to = r;
    if (this.on && Math.abs(dw) + Math.abs(dh) > 6) this.push(0.5, (dh >= 0 ? 1 : -1) * Math.min(420, 90 + Math.abs(dh) * 1.4 + Math.abs(dw) * 0.4), 0.2);
    this.wake();
  }
  hide(yes) { this.y.to = yes ? -(this.h.to + 40) : 0; this.wake(); }
  /** An impulse at `u` (0..1 of the width). */
  push(u, force, width = 0.1) {
    if (!this.on) return;
    for (let i = 0; i < N; i++) { const d = (i / (N - 1) - u) / width; this.s[i] += force * Math.exp(-d * d); }
    this.wake();
  }
  drop(u = 0.5, r = 5) {
    if (!this.on || this.drops.length > 5) return;
    this.push(u, 260, 0.07);
    this.drops.push({ u, r, y: -r, s: 20, age: 0 });
    this.wake();
  }
  set(mode, line = '', glow = 0) { this.mode = mode; if (line) this.color.line = line; this.color.glow = glow; this.lit = !!line; this.wake(); }
  wake() { if (!this.raf) { this.last = performance.now(); this.raf = requestAnimationFrame((t) => this.frame(t)); } }

  /** What pulls the edge at the point `u` right now, px. */
  force(u, t) {
    const edge = Math.sin(Math.PI * u) ** 0.5;
    if (this.mode === 'music') {
      const x = u * this.w.v, b = this.beat;
      return edge * (1 + b * (7 + 9 * (0.5 + 0.5 * Math.sin(x * 0.115 - t * 2.2)) + 5 * Math.sin(x * 0.051 + t * 3.1)));
    }
    if (this.mode === 'work') return edge * (4 + 5 * Math.sin(u * 15 - t * 5) * (0.6 + 0.4 * Math.sin(t * 1.7)));
    if (this.mode === 'alarm') return edge * (5 + 4.5 * Math.abs(Math.sin(u * this.w.v * 0.075 + t * 3)) + 6 * Math.exp(-(((u - 0.5) / 0.13) ** 2)));
    if (this.mode === 'record') return edge * 3 * (0.5 + 0.5 * Math.sin(t * 3));
    return 0;
  }
  frame(now) {
    this.raf = 0;
    let dt = Math.min(0.05, (now - this.last) / 1000); this.last = now; this.t += dt;
    const moving = this.on && this.mode !== 'calm';
    this.beat += ((this.mode === 'music' ? this.level : 0) - this.beat) * Math.min(1, dt * (this.level > this.beat ? 26 : 9));
    this.mix += ((this.lit ? 1 : 0) - this.mix) * Math.min(1, dt * 7);
    const { p, s } = this, scale = (this.w.v / 300) ** 2;
    for (; dt > 0; dt -= STEP) {
      const h = Math.min(STEP, dt);
      for (const q of [this.w, this.h, this.y, this.r, this.sag]) q.step(h);
      if (!this.on) continue;
      const c = 900 / Math.max(0.35, scale); // the same wave speed in px on a narrow and a wide island
      for (let i = 1; i < N - 1; i++) {
        const u = i / (N - 1), want = moving ? this.force(u, this.t) : 0;
        s[i] += ((p[i - 1] + p[i + 1] - 2 * p[i]) * c + (want - p[i]) * (moving ? 420 : 95) - s[i] * (moving ? 24 : 5.2)) * h;
      }
      for (let i = 1; i < N - 1; i++) p[i] = Math.max(-9, Math.min(ROOM - 26, p[i] + s[i] * h));
      for (const d of this.drops) { d.age += h; d.s += (d.age < 0.28 ? 60 : 1100) * h; d.y += d.s * h; }
    }
    this.drops = this.drops.filter((d) => d.y < ROOM + 120);
    this.draw();
    this.onSize(this.w.v, this.h.v, this.y.v);
    let calm = !moving && !this.drops.length && Math.abs(this.mix - (this.lit ? 1 : 0)) < 0.01 && [this.w, this.h, this.y, this.r].every((q) => q.still);
    if (calm && this.on) for (let i = 0; i < N; i += 3) if (Math.abs(p[i]) > 0.12 || Math.abs(s[i]) > 1.5) { calm = false; break; }
    if (!calm) this.raf = requestAnimationFrame((t) => this.frame(t));
  }
  /** Lower edge at `u`, px below the box. */
  edge(u) {
    const x = Math.max(0, Math.min(1, u)) * (N - 1), i = Math.min(N - 2, x | 0), f = x - i;
    let y = this.p[i] * (1 - f) + this.p[i + 1] * f;
    if (this.on) y += 2.5 * Math.sin(Math.PI * u); // it always hangs a little
    for (const d of this.drops) { // the neck that still holds the drop
      const near = 1 - (d.y - 4) / 26;
      if (near > 0) y += Math.min(1, near) * Math.min(d.y + 8, 15) * Math.exp(-(((u - d.u) * this.w.v / (d.r * 2.3)) ** 2));
    }
    return y;
  }
  draw() {
    const g = this.g, dpr = Math.min(2, devicePixelRatio || 1), W = this.c.clientWidth, H = this.c.clientHeight;
    if (this.c.width !== Math.round(W * dpr) || this.c.height !== Math.round(H * dpr)) { this.c.width = Math.round(W * dpr); this.c.height = Math.round(H * dpr); }
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
    const w = this.w.v, h = this.h.v, top = this.y.v, x0 = W / 2 - w / 2, x1 = x0 + w, r = Math.max(4, Math.min(this.r.v, h / 2, w / 2)), k = Math.min(13, h / 3);
    if (top + h + ROOM < 0) return;
    const y = top + h;
    // the coloured line follows the same points, so they are collected once
    const pts = [];
    for (let i = 0; i <= 90; i++) { const u = i / 90, x = x0 + r * 0.55 + (w - r * 1.1) * u; pts.push([x, y + this.edge((x - x0) / w)]); }
    const low = (path) => { for (let i = pts.length - 2; i > 0; i--) path.quadraticCurveTo(pts[i][0], pts[i][1], (pts[i][0] + pts[i - 1][0]) / 2, (pts[i][1] + pts[i - 1][1]) / 2); path.lineTo(pts[0][0], pts[0][1]); };
    const body = new Path2D();
    body.moveTo(x0 - k, Math.min(0, top)); if (top < 0) body.lineTo(x0 - k, top);
    body.lineTo(x1 + k, top); body.quadraticCurveTo(x1, top, x1, top + k);
    body.lineTo(x1, y - r); body.quadraticCurveTo(x1, y - r * 0.12, pts[90][0], pts[90][1]);
    low(body);
    body.quadraticCurveTo(x0, y - r * 0.12, x0, y - r); body.lineTo(x0, top + k); body.quadraticCurveTo(x0, top, x0 - k, top); body.closePath();
    const c = this.color, fill = g.createLinearGradient(0, top, 0, y + 12);
    fill.addColorStop(0, c.a); fill.addColorStop(0.45, c.a); fill.addColorStop(1, c.b);
    g.save(); g.shadowColor = 'rgba(0,0,0,.42)'; g.shadowBlur = 18 * dpr; g.shadowOffsetY = 5 * dpr; g.fillStyle = fill; g.fill(body); g.restore();
    const line = new Path2D(); line.moveTo(x1, y - r); line.quadraticCurveTo(x1, y - r * 0.12, pts[90][0], pts[90][1]); low(line); line.quadraticCurveTo(x0, y - r * 0.12, x0, y - r);
    if (this.mix > 0.01 && c.line) {
      if (c.glow) { // an alarm glows, and breathes
        g.save(); g.globalAlpha = this.mix * c.glow * (0.55 + 0.45 * Math.sin(this.t * 6)); g.shadowColor = c.line; g.shadowBlur = 26 * dpr; g.lineWidth = 3; g.strokeStyle = c.line; g.stroke(line); g.stroke(line); g.restore();
      }
      const side = g.createLinearGradient(x0, 0, x1, 0); side.addColorStop(0, 'transparent'); side.addColorStop(0.1, c.line); side.addColorStop(0.9, c.line); side.addColorStop(1, 'transparent');
      g.save(); g.globalAlpha = this.mix; g.strokeStyle = side; g.lineWidth = 1.7; g.stroke(line); g.restore();
    }
    if (this.mix < 0.99) { g.save(); g.globalAlpha = 0.16 * (1 - this.mix); g.strokeStyle = c.rim || '#fff'; g.lineWidth = 1; g.stroke(line); g.restore(); }
    for (const d of this.drops) {
      if (d.y < 2) continue;
      const x = x0 + w * d.u, cy = y + d.y + 4, a = Math.max(0, Math.min(1, (ROOM + 90 - d.y) / 60)), long = 1 + Math.min(0.5, d.s / 1600);
      g.save(); g.globalAlpha = a; g.translate(x, cy); g.scale(1 / Math.sqrt(long), long);
      g.fillStyle = c.b; g.beginPath(); g.arc(0, 0, d.r, 0, 7); g.fill();
      if (c.line && this.mix > 0.1) { g.strokeStyle = c.line; g.lineWidth = 1.2; g.stroke(); }
      g.fillStyle = 'rgba(255,255,255,.35)'; g.beginPath(); g.arc(-d.r * 0.32, -d.r * 0.35, d.r * 0.22, 0, 7); g.fill(); g.restore();
    }
  }
}
export const SIDE = LEFT;
