// Невеликий набір для ліплення: функції відстані + перетворення їх на сітку (surface nets).
import { BufferGeometry, BufferAttribute } from 'three';

export const clamp = (x, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
export const mix = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
export const smin = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; };
export const smax = (a, b, k) => -smin(-a, -b, k);

export function ellipsoid(x, y, z, a, b, c) {
  const k0 = Math.hypot(x / a, y / b, z / c);
  const k1 = Math.hypot(x / (a * a), y / (b * b), z / (c * c));
  return k1 < 1e-6 ? -Math.min(a, b, c) : (k0 * (k0 - 1)) / k1;
}
export function box(x, y, z, a, b, c, r = 0) {
  const qx = Math.abs(x) - a + r, qy = Math.abs(y) - b + r, qz = Math.abs(z) - c + r;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qy, qz), 0) - r;
}
export function cylinderY(x, y, z, r, h, round = 0) {
  const dx = Math.hypot(x, z) - r + round, dy = Math.abs(y) - h + round;
  return Math.min(Math.max(dx, dy), 0) + Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) - round;
}
// Капсула змінної товщини: a, b = [x, y, z, радіус]
export function cone(x, y, z, a, b) {
  const bx = b[0] - a[0], by = b[1] - a[1], bz = b[2] - a[2];
  const px = x - a[0], py = y - a[1], pz = z - a[2];
  const h = clamp((px * bx + py * by + pz * bz) / (bx * bx + by * by + bz * bz));
  return Math.hypot(px - bx * h, py - by * h, pz - bz * h) - mix(a[3], b[3], h);
}
export function polygon(x, y, pts) {
  let d = Infinity, s = 1;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [ax, ay] = pts[i], [bx, by] = pts[j];
    const ex = bx - ax, ey = by - ay, wx = x - ax, wy = y - ay;
    const h = clamp((wx * ex + wy * ey) / (ex * ex + ey * ey));
    const qx = wx - ex * h, qy = wy - ey * h;
    d = Math.min(d, qx * qx + qy * qy);
    const c1 = y >= ay, c2 = y < by, c3 = ex * wy > ey * wx;
    if ((c1 && c2 && c3) || (!c1 && !c2 && !c3)) s = -s;
  }
  return s * Math.sqrt(d);
}
// Згладжена крива через точки (будь-яка кількість координат).
export function spline(pts, per = 4, closed = false) {
  const n = pts.length, out = [], segs = closed ? n : n - 1;
  const at = (i) => (closed ? pts[(i + n) % n] : pts[clamp(i, 0, n - 1)]);
  for (let i = 0; i < segs; i++) {
    const [p0, p1, p2, p3] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    for (let k = 0; k < per; k++) {
      const t = k / per;
      out.push(p1.map((_, c) => 0.5 * (2 * p1[c] + (p2[c] - p0[c]) * t
        + (2 * p0[c] - 5 * p1[c] + 4 * p2[c] - p3[c]) * t * t
        + (3 * p1[c] - p0[c] - 3 * p2[c] + p3[c]) * t * t * t)));
    }
  }
  if (!closed) out.push(pts[n - 1].slice());
  return out;
}

// Таблиця для функцій, що залежать лише від x та y: рахує вузли за потреби, між ними інтерполює.
export function table2(fn, channels, step = 0.03, span = 14) {
  const n = Math.ceil(span / step), data = new Float32Array(n * n * channels).fill(NaN), out = new Array(channels);
  const node = (i, j) => {
    const id = (i + j * n) * channels;
    if (data[id] !== data[id]) { const v = fn(i * step - span / 2, j * step - span / 2); for (let c = 0; c < channels; c++) data[id + c] = v[c]; }
    return id;
  };
  return (x, y) => {
    const u = (x + span / 2) / step, w = (y + span / 2) / step, i = Math.floor(u), j = Math.floor(w), s = u - i, t = w - j;
    const a = node(i, j), b = node(i + 1, j), c = node(i, j + 1), d = node(i + 1, j + 1);
    for (let k = 0; k < channels; k++) out[k] = (data[a + k] * (1 - s) + data[b + k] * s) * (1 - t) + (data[c + k] * (1 - s) + data[d + k] * s) * t;
    return out;
  };
}

const BLOCK = 6;

// f(x,y,z) -> відстань. Порожні блоки пропускаються, тож рахується лише поверхня.
export function sculpt(f, min, max, cell) {
  const n = [0, 1, 2].map((i) => Math.ceil((max[i] - min[i]) / cell / BLOCK) * BLOCK);
  const [nx, ny, nz] = n, sx = nx + 1, sxy = sx * (ny + 1);
  const field = new Float32Array(sxy * (nz + 1)).fill(NaN);
  const px = (i) => min[0] + i * cell, py = (j) => min[1] + j * cell, pz = (k) => min[2] + k * cell;
  const index = new Map(), pos = [], tris = [], active = [];
  const reach = BLOCK * cell * 0.87 * 1.6;

  for (let bk = 0; bk < nz; bk += BLOCK) for (let bj = 0; bj < ny; bj += BLOCK) for (let bi = 0; bi < nx; bi += BLOCK) {
    const h = BLOCK / 2;
    if (Math.abs(f(px(bi + h), py(bj + h), pz(bk + h))) > reach) continue;
    active.push([bi, bj, bk]);
    for (let k = bk; k <= bk + BLOCK; k++) for (let j = bj; j <= bj + BLOCK; j++) for (let i = bi; i <= bi + BLOCK; i++) {
      const id = i + j * sx + k * sxy;
      if (field[id] !== field[id]) field[id] = f(px(i), py(j), pz(k));
    }
  }

  const corner = [], edges = [];
  for (let c = 0; c < 8; c++) corner.push([c & 1, (c >> 1) & 1, c >> 2]);
  for (let a = 0; a < 8; a++) for (let b = 1; b < 8; b <<= 1) if (!(a & b)) edges.push([a, a | b]);
  const v = new Float32Array(8);
  const eachCell = (fn) => {
    for (const [bi, bj, bk] of active)
      for (let k = bk; k < bk + BLOCK; k++) for (let j = bj; j < bj + BLOCK; j++) for (let i = bi; i < bi + BLOCK; i++) fn(i, j, k, i + j * sx + k * sxy);
  };

  eachCell((i, j, k, id) => {
    let inside = 0;
    for (let c = 0; c < 8; c++) { v[c] = field[id + (c & 1) + ((c >> 1) & 1) * sx + (c >> 2) * sxy]; if (v[c] < 0) inside++; }
    if (!inside || inside === 8) return;
    let x = 0, y = 0, z = 0, m = 0;
    for (const [a, b] of edges) {
      if ((v[a] < 0) === (v[b] < 0)) continue;
      const t = v[a] / (v[a] - v[b]), A = corner[a], B = corner[b];
      x += mix(A[0], B[0], t); y += mix(A[1], B[1], t); z += mix(A[2], B[2], t); m++;
    }
    index.set(id, pos.length / 3);
    pos.push(px(i + x / m), py(j + y / m), pz(k + z / m));
  });

  const quad = (a, b, c, d, flip) => {
    const A = index.get(a), B = index.get(b), C = index.get(c), D = index.get(d);
    if (A === undefined || B === undefined || C === undefined || D === undefined) return;
    if (!flip) tris.push(A, C, B, A, D, C); else tris.push(A, B, C, A, C, D);
  };
  eachCell((i, j, k, id) => {
    const s = field[id] < 0;
    if (j && k && s !== field[id + 1] < 0) quad(id, id - sx, id - sx - sxy, id - sxy, s);
    if (i && k && s !== field[id + sx] < 0) quad(id, id - sxy, id - sxy - 1, id - 1, s);
    if (i && j && s !== field[id + sxy] < 0) quad(id, id - 1, id - 1 - sx, id - sx, s);
  });

  // Притягуємо вершини до точної поверхні, беремо нормалі й м'яке затемнення у складках.
  const count = pos.length / 3, P = new Float32Array(pos), N = new Float32Array(count * 3), C = new Float32Array(count * 3);
  const e = cell * 0.5;
  for (let i = 0; i < count; i++) {
    let x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2];
    const a = f(x + e, y - e, z - e), b = f(x - e, y - e, z + e), c = f(x - e, y + e, z - e), d = f(x + e, y + e, z + e);
    let gx = a - b - c + d, gy = -a - b + c + d, gz = -a + b - c + d;
    const l = Math.hypot(gx, gy, gz) || 1;
    gx /= l; gy /= l; gz /= l;
    const off = clamp(f(x, y, z) * Math.min(1, (4 * e) / l), -cell * 0.5, cell * 0.5);
    x -= gx * off; y -= gy * off; z -= gz * off;
    let occ = 0, w = 1;
    for (let s = 1; s <= 4; s++) { const h = s * 0.13; occ += Math.max(0, h - f(x + gx * h, y + gy * h, z + gz * h)) * w; w *= 0.7; }
    P.set([x, y, z], i * 3); N.set([gx, gy, gz], i * 3); C.fill(clamp(1 - occ * 0.95, 0.22, 1), i * 3, i * 3 + 3);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(P, 3));
  g.setAttribute('normal', new BufferAttribute(N, 3));
  g.setAttribute('color', new BufferAttribute(C, 3));
  g.setIndex(tris);
  return g;
}
