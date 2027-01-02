// Усі частини тіла маскота. Одиниця = 100 пікселів на оригінальній картинці.
import { BufferGeometry, BufferAttribute, SphereGeometry, CylinderGeometry, TubeGeometry, CatmullRomCurve3, Vector3, Matrix4, Quaternion, LatheGeometry, CapsuleGeometry, Vector2 } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { sculpt, smin, smax, ellipsoid, box, cylinderY, cone, polygon, spline, clamp, mix, smooth, table2 } from './sdf.js';

const TAU = Math.PI * 2;

// ---------- Череп (центр голови = 0,0,0) ----------
export function skull() {
  const g = new SphereGeometry(1, 72, 48), p = g.attributes.position, c = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const k = Math.pow(Math.abs(x) ** 2.25 + Math.abs(y) ** 2.25 + Math.abs(z) ** 2.25, -1 / 2.25);
    x *= k; y *= k; z *= k;
    const wide = 1 - 0.07 * smooth(0.1, 1, y) + 0.02 * smooth(0, -0.6, y);
    p.setXYZ(i, x * 1.83 * wide, y * 1.41, z * 1.6 * (1 - 0.05 * smooth(0.2, 1, y)));
    // тінь від каптура по краю обличчя
    const edge = Math.hypot(x * 0.93, (y - 0.02) * 0.9);
    c.fill(mix(1, 0.42, smooth(0.72, 1.0, edge)) * (z < 0 ? 0.5 : 1), i * 3, i * 3 + 3);
  }
  g.setAttribute('color', new BufferAttribute(c, 3));
  g.computeVertexNormals();
  // шов сфери: однакові нормалі з обох боків
  const n = g.attributes.normal, W = 73;
  for (let r = 0; r <= 48; r++) {
    const a = r * W, b = a + 72, v = new Vector3(n.getX(a) + n.getX(b), n.getY(a) + n.getY(b), n.getZ(a) + n.getZ(b)).normalize();
    n.setXYZ(a, v.x, v.y, v.z); n.setXYZ(b, v.x, v.y, v.z);
  }
  return g;
}

// ---------- Каптур ----------
export const HAT = [[-0.1, 1.2, -0.2, 2.0], [0.12, 2.35, -0.3, 1.52], [0.5, 3.35, -0.45, 1.08], [1.05, 4.2, -0.5, 0.78],
  [1.75, 4.5, -0.45, 0.52], [2.25, 4.1, -0.35, 0.56], [2.6, 3.75, -0.25, 0.5], [3.25, 3.68, -0.1, 0.36], [4.55, 3.3, 0, 0.05]];
export const HAT_BONES = [[0.12, 2.35, -0.3], [0.8, 3.9, -0.48], [2.0, 4.35, -0.4], [2.7, 3.7, -0.2], [4.5, 3.32, 0]];
const FOLD = [[-2.35, 1.35], [-1.5, 2.05], [-0.6, 2.62], [0.25, 2.95], [0.95, 2.85]];
const RIM = [[0.62, 2.42, 1.95], [-0.3, 2.02, 2.0], [-1.33, 1.06, 1.9], [-2.12, 0.2, 1.6], [-2.6, -0.6, 1.2], [-2.52, -1.2, 1.25], [-1.95, -1.42, 1.5],
  [-0.85, -1.4, 1.75], [0.12, -1.47, 1.8], [1.05, -1.28, 1.7], [1.85, -0.75, 1.45], [2.2, 0.05, 1.25], [2.4, 0.95, 1.1], [1.6, 1.95, 1.6]];

export function hood(cell) {
  const rim = spline(RIM, 5, true);
  const nearRim = table2((x, y) => {
    let best = 1e9, bz = 0, by = 0, sign = 1;
    for (let i = 0, j = rim.length - 1; i < rim.length; j = i++) {
      const A = rim[j], B = rim[i], ex = B[0] - A[0], ey = B[1] - A[1], wx = x - A[0], wy = y - A[1];
      const h = clamp((wx * ex + wy * ey) / (ex * ex + ey * ey)), q = (wx - ex * h) ** 2 + (wy - ey * h) ** 2;
      if (q < best) { best = q; bz = A[2] + (B[2] - A[2]) * h; by = A[1] + ey * h; }
      const c1 = y >= B[1], c2 = y < A[1], c3 = (A[0] - B[0]) * (y - B[1]) > (A[1] - B[1]) * (x - B[0]);
      if ((c1 && c2 && c3) || (!c1 && !c2 && !c3)) sign = -sign;
    }
    return [sign * Math.sqrt(best), bz, by];
  }, 3);
  const hat = spline(HAT, 3);
  const f = (x, y, z) => {
    let d = ellipsoid(x + 0.05, y - 0.15, z + 0.1, 2.68, 2.2, 2.2);
    if (y > 0) {
      let c = 1e9;
      for (let i = 1; i < hat.length; i++) c = smin(c, cone(x, y, z, hat[i - 1], hat[i]), 0.12);
      // заломи тканини
      if (c < 0.6) {
        const k = smooth(2.4, 3.4, y);
        c += k * 0.03 * Math.sin(x * 3.4 - y * 2.2 + z * 1.7) - 0.025 * Math.sin(y * 2.2 + x * 1.3 + 1);
        c += 0.13 * Math.exp(-(((x - 0.62) * 0.95 - (y - 2.9) * 0.32) ** 2) * 34) * smooth(2, 2.5, y) * smooth(3.7, 3.2, y) * smooth(-0.6, 0.3, z);
        c += 0.22 * Math.exp(-(((x - 1.95) * 0.85 + (y - 4.35) * 0.5) ** 2) * 26) * smooth(3.6, 4.1, y);
        c += 0.1 * Math.exp(-(((x - 2.55) * 0.5 - (y - 3.75) * 0.8) ** 2) * 30) * smooth(1.9, 2.3, x);
      }
      d = smin(d, c, 0.55);
    }
    if (z > 0 && y > 1 && y < 3.4 && x < 1.4) { // м'який залом над козирком
      let q = 1e9;
      for (let i = 1; i < FOLD.length; i++) q = Math.min(q, cone(x, y, 0, [...FOLD[i - 1], 0, 0], [...FOLD[i], 0, 0]));
      d += 0.2 * Math.exp(-q * q * 30) * smooth(0, 0.6, z) * smooth(1.4, 0.6, x) * smooth(1, 1.6, y);
    }
    const inside = ellipsoid(x + 0.03, y - 0.12, z + 0.05, 2.36, 1.98, 1.86);
    d = smax(d, -inside, 0.12);
    d = smax(d, Math.min(1.05 - Math.hypot(x, z + 0.1), -1.2 - y), 0.15); // отвір для шиї
    if (z > -1.2) {
      // найближча точка краю: від неї тканина тягнеться назад, до потилиці
      const [flat2, bz, by] = nearRim(x, y);
      const edge = Math.hypot(flat2, (z - bz) * 0.92) - 0.17 - 0.07 * smooth(-0.3, -1.3, by) + 0.13 * Math.exp(-(((x + 0.05) / 0.55) ** 2)) * smooth(-0.8, -1.3, y);
      const back = clamp((bz - z) / 1.6);
      d = smax(d, -Math.max(flat2, 0.1 - z), 0.2);
      const wide = 0.06 + 0.42 * back * (2 - back) * smooth(-2, 0.5, by) - 0.75 * smooth(0.4, -1.0, z);
      const sheet = smax(Math.abs(flat2 - wide) - 0.15, Math.max(z - bz, -0.9 - z), 0.1);
      d = smin(d, sheet, 0.45);
      d = smin(d, edge, 0.2);
    }
    return d;
  };
  const g = sculpt(f, [-3.3, -2.6, -2.9], [4.6, 5.4, 2.7], cell);
  // темніша глибина каптура
  const p = g.attributes.position, c = g.attributes.color;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const q = ellipsoid(x + 0.03, y - 0.12, z + 0.05, 2.36, 1.98, 1.86);
    const n = g.attributes.normal, inward = -(n.getX(i) * x + n.getY(i) * y + n.getZ(i) * z);
    const k = mix(c.getX(i), mix(0.75, 0.16, smooth(1.7, 0.6, z)), smooth(0.4, 0.1, q) * smooth(-0.2, 0.9, inward)); c.setXYZ(i, k, k, k);
  }
  return skin(g, (x, y, z) => {
    if (y < 2.1) return [[0, 1]];
    const hold = smooth(2.1, 3.0, y);
    const b = HAT_BONES, R = [1.5, 0.9, 0.54, 0.42, 0.05]; let best = 1e9, at = 0;
    for (let i = 0; i < b.length - 1; i++) {
      const ex = b[i + 1][0] - b[i][0], ey = b[i + 1][1] - b[i][1], ez = b[i + 1][2] - b[i][2];
      const raw = ((x - b[i][0]) * ex + (y - b[i][1]) * ey + (z - b[i][2]) * ez) / (ex * ex + ey * ey + ez * ez), h = clamp(raw);
      const d = Math.hypot(x - b[i][0] - ex * h, y - b[i][1] - ey * h, z - b[i][2] - ez * h) - mix(R[i], R[i + 1], h);
      if (d < best) { best = d; at = i + (i === 0 ? raw : h); }
    }
    // кістка 0 = голова, 1..4 = ланки ковпака
    const s = clamp(at + 0.5, 0, 4) * hold, i = Math.floor(s), t = smooth(0, 1, s - i);
    return i >= 4 ? [[4, 1]] : [[i, 1 - t], [i + 1, t]];
  });
}

function skin(g, weights) {
  const p = g.attributes.position, I = new Uint16Array(p.count * 4), W = new Float32Array(p.count * 4);
  for (let i = 0; i < p.count; i++) {
    const w = weights(p.getX(i), p.getY(i), p.getZ(i), i).filter((e) => e[1] > 1e-4).sort((a, b) => b[1] - a[1]).slice(0, 4);
    const s = w.reduce((a, e) => a + e[1], 0) || 1;
    w.forEach((e, k) => { I[i * 4 + k] = e[0]; W[i * 4 + k] = e[1] / s; });
  }
  g.setAttribute('skinIndex', new BufferAttribute(I, 4));
  g.setAttribute('skinWeight', new BufferAttribute(W, 4));
  return g;
}

// ---------- Тканина: замкнена смуга surf(u, v, шар) ----------
// v іде зовні згори вниз, загинається через край і повертається всередині.
function cloth(nu, nv, closed, point, shade, sew) {
  const rows = nv * 2 + 5, pos = [], col = [], s = [], idx = [], W = nu + 1;
  for (let r = 0; r < rows; r++) {
    let t, side;
    if (r <= nv) { t = r / nv; side = 1; } else if (r < nv + 5) { const a = ((r - nv) / 5) * Math.PI; t = 1 + Math.sin(a) * 1e-3; side = Math.cos(a); } else { t = 1 - (r - nv - 4) / nv; side = -1; }
    const lip = r > nv && r < nv + 5 ? Math.sin(((r - nv) / 5) * Math.PI) : 0;
    for (let i = 0; i <= nu; i++) {
      const p = point(i / nu, Math.min(t, 1), side, lip);
      pos.push(...p);
      const k = shade(i / nu, t, side); col.push(k, k, k);
      if (sew) s.push(...(side > 0 ? sew(i / nu, t, p) : [sew(i / nu, 1, p)[0], -9])); else s.push(-9, 0);
      if (r < rows - 1 && i < nu) { const a = r * W + i, b = a + 1, c = a + W, d = c + 1; idx.push(a, b, c, b, d, c); }
    }
  }
  if (!closed) for (const i of [0, nu]) for (let r = 0; r < nv; r++) {   // торці запаху
    const a = r * W + i, b = a + W, c = (rows - 1 - r) * W + i, d = c - W;
    if (i) idx.push(a, c, b, b, c, d); else idx.push(a, b, c, b, d, c);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('color', new BufferAttribute(new Float32Array(col), 3));
  g.setAttribute('aSew', new BufferAttribute(new Float32Array(s), 2));
  g.setIndex(idx); g.computeVertexNormals();
  if (closed) {
    const n = g.attributes.normal, v = new Vector3();
    for (let r = 0; r < rows; r++) {
      const a = r * W, b = a + nu;
      v.set(n.getX(a) + n.getX(b), n.getY(a) + n.getY(b), n.getZ(a) + n.getZ(b)).normalize();
      n.setXYZ(a, v.x, v.y, v.z); n.setXYZ(b, v.x, v.y, v.z);
    }
  }
  return g;
}

// ---------- Плащ (0 = рівень подолу, верх = шия) ----------
export const HEMS = 8, WAIST = 1.75;
const PROFILE = spline([[2.98, 0.72], [2.8, 0.98], [2.5, 1.22], [2.05, 1.4], [1.5, 1.7], [0.85, 2.14], [0.32, 2.5], [0, 2.46]], 8);
const ring = (t) => { const f = t * (PROFILE.length - 1), i = Math.min(Math.floor(f), PROFILE.length - 2); return [mix(PROFILE[i][0], PROFILE[i + 1][0], f - i), mix(PROFILE[i][1], PROFILE[i + 1][1], f - i)]; };
const bump1 = (a, c, w) => { let d = ((a - c + Math.PI) % TAU + TAU) % TAU - Math.PI; return Math.exp(-(d * d) / (w * w)); };
export function cloak() {
  const over = 0.34; // запах: пола заходить на полу
  const start = 0.06;
  const angle = (u) => start - u * (TAU + over);
  const geo = cloth(168, 30, false, (u, t, side, lip) => {
    const a = angle(u); let [y, r] = ring(t);
    const k = smooth(0.12, 1, t);
    // зустрічні складки
    r += k * (0.13 * bump1(a, -0.42, 0.2) - 0.3 * bump1(a, 0.34, 0.085) + 0.24 * bump1(a, 0.62, 0.2) - 0.17 * bump1(a, 1.02, 0.13)
      + 0.1 * Math.cos(a * 5 + 0.6) * (1 - bump1(a, 0, 0.9)) + 0.05 * Math.cos(a * 9) * (1 - bump1(a, 0, 1)));
    r += mix(0.07, -0.05, smooth(0, 0.1, u)) + mix(0, -0.09, smooth(1 - 0.12, 1, u)); // верхня пола лежить поверх нижньої
    r += side * (0.055 + 0.035 * smooth(0.85, 1, t));
    y += k * k * (0.1 * Math.cos(a * 2 + 0.4) + 0.07 * Math.cos(a * 5 + 0.6)) - lip * 0.055 + k * k * (0.3 * Math.cos(a) + 0.12 * Math.sin(a) - 0.1);
    const flare = 1 + 0.02 * lip;
    return [Math.sin(a) * r * flare, y, Math.cos(a) * r * 0.84 * flare];
  }, (u, t, side) => {
    const a = angle(u);
    if (side < 0) return mix(0.62, 0.2, smooth(1, 0.55, t));
    return mix(0.62, 1, smooth(0.1, 0.35, t)) * (1 - 0.35 * smooth(0.1, 1, t) * bump1(a, 0.36, 0.09)) * (1 - 0.25 * bump1(a, 0.1, 0.06) * smooth(0.2, 0.5, t) * (u > 0.5 ? 1 : 0));
  }, (u, t, p) => {
    const a = angle(u); let d = a + 0.52 + 0.1 * (1 - t);
    return [clamp(d, -0.3, 0.3) * Math.hypot(p[0], p[2]), p[1]];
  });
  return skin(geo, (x, y, z) => {
    const w = smooth(WAIST, 0, y), a = ((Math.atan2(x, z) / TAU) * HEMS + HEMS) % HEMS, i = Math.floor(a), t = a - i;
    return [[0, 1 - w], [1 + (i % HEMS), w * (1 - t)], [1 + ((i + 1) % HEMS), w * t]];
  });
}

export function collar() {
  return cloth(96, 10, false, (u, t, side, lip) => {
    const a = mix(TAU - 0.13, 0.13, u) + 0.1, gap = Math.min(u, 1 - u);
    const len = mix(0.3, 1, Math.sqrt(clamp(gap / 0.1)));
    const s = t * len, r = 0.86 + 0.86 * s + 0.1 * s * Math.cos(a * 4 + 0.5) + side * 0.055 + 0.06;
    const y = 3.08 - 0.1 * s - 0.7 * s * s * (1 + 0.3 * bump1(a, -0.75, 0.6)) - lip * 0.05 + 0.03 * side;
    return [Math.sin(a) * r * 1.08, y, Math.cos(a) * r * 0.95];
  }, (u, t, side) => (side < 0 ? 0.35 : mix(0.45, 1, smooth(0, 0.5, t))));
}

// ---------- Рукав: уздовж -Y, +Z = бік ліктя ----------
export function sleeve(L1, L2, flare, droop, fat = 0.62, cut = 0.22) { // cut: наскільки ліктьовий бік рукава довший за інший
  const L = L1 + L2, prof = spline([[0.3, 0.3], [0.02, 0.56], [-L * 0.2, fat * 0.97], [-L * 0.45, fat], [-L * 0.7, mix(fat, flare, 0.45)], [-L, flare]], 5);
  const at = (t) => { const f = t * (prof.length - 1), i = Math.min(Math.floor(f), prof.length - 2); return [mix(prof[i][0], prof[i + 1][0], f - i), mix(prof[i][1], prof[i + 1][1], f - i)]; };
  const g = cloth(48, 28, true, (u, t, side, lip) => {
    const a = -u * TAU, s = Math.sin(a), c = Math.cos(a); let [y, r] = at(t);
    const k = smooth(0.45, 1, t);
    if (side < 0) r *= mix(0.35, 1, smooth(0.55, 0.8, t)); // підкладка ховається всередину й не стирчить на згині
    r += 0.045 * Math.sin(y * 7 + c * 1.5) * smooth(0.95, 0.6, t) * smooth(0, 0.3, t) + k * 0.05 * Math.cos(a * 3 + 1) + side * 0.05;
    y -= lip * 0.05 + k * droop * cut * c;
    return [s * r, y, c * r + k * droop * 0.42];
  }, (u, t, side) => (side < 0 ? mix(0.5, 0.05, smooth(1, 0.72, t)) : 1));
  return skin(g, (x, y) => { const w = smooth(-L1 + 0.4, -L1 - 0.4, y); return [[0, 1 - w], [1, w]]; });
}

// ---------- Кисті ----------
export function openHand(cell) { // пальці = +Y, долоня = +Z, великий палець = -X
  const F = [[-0.19, 0.64, 0.78], [0.04, 0.68, 0.86], [0.25, 0.6, 0.7]];
  const g = sculpt((x, y, z) => {
    let d = ellipsoid(x, y - 0.38, z, 0.36, 0.44, 0.23);
    d = smin(d, cone(x, y, z, [0, -0.24, 0, 0.19], [0, 0.15, 0, 0.24]), 0.25);
    let f = 1e9;
    for (const [fx, fy, l] of F) {
      const a = [fx, fy, 0.0, 0.16], b = [fx * 1.12, fy + l * 0.45, 0.07, 0.155], c = [fx * 1.15, fy + l * 0.78, 0.22, 0.14];
      f = smin(f, Math.min(cone(x, y, z, a, b), cone(x, y, z, b, c)), 0.05);
    }
    d = smin(d, f, 0.14);
    const th = Math.min(cone(x, y, z, [-0.2, 0.22, 0.06, 0.17], [-0.42, 0.44, 0.24, 0.16]), cone(x, y, z, [-0.42, 0.44, 0.24, 0.16], [-0.46, 0.66, 0.36, 0.14]));
    return smin(d, th, 0.16);
  }, [-0.8, -0.75, -0.4], [0.6, 1.5, 0.65], cell);
  return skin(g, (x, y) => { const w = smooth(0.6, 0.95, y) * smooth(-0.42, -0.3, x); return [[0, 1 - w], [1, w]]; });
}

export function fist(cell) { // держак проходить уздовж Y через початок координат
  return sculpt((x, y, z) => {
    let d = 1e9;
    for (let i = 0; i < 3; i++) {
      const cy = 0.27 - i * 0.25, R = 0.4 - i * 0.015, a = Math.atan2(z, x + 0.02);
      const q = Math.hypot(Math.hypot(x + 0.02, z) - R, y - cy - 0.05 * Math.cos(a)) - 0.17;
      d = smin(d, q, 0.07);
    }
    d = smin(d, ellipsoid(x + 0.3, y - 0.02, z + 0.12, 0.34, 0.46, 0.36), 0.14);
    d = smin(d, cone(x, y, z, [0.05, 0.3, -0.35, 0.18], [0.52, 0.2, -0.02, 0.19]), 0.1);
    d = smin(d, cone(x, y, z, [-0.34, -0.1, -0.1, 0.26], [-0.4, -0.75, -0.25, 0.2]), 0.22);
    return d;
  }, [-0.9, -1.1, -0.85], [0.95, 0.75, 0.75], cell);
}

// ---------- Черевик (0 = підошва на землі, носок = +Z) ----------
export function boot(cell) {
  return sculpt((x, y, z) => {
    let d = ellipsoid(x, y - 0.42, z - 0.42, 0.83, 0.74, 0.98);
    d = smin(d, cone(x, y, z, [0, 0.5, -0.1, 0.66], [0, 1.25, -0.2, 0.56]), 0.3);
    d = smax(d, 0.1 - y, 0.05);
    const s = Math.hypot(x / 0.9, (z - 0.38) / 1.08);
    let sole = Math.max((s - 1) * 0.92, Math.abs(y - 0.13) - 0.13);
    sole = smax((s - 1) * 0.92, Math.abs(y - 0.13) - 0.13, 0.1);
    d = smin(d, sole, 0.03);
    // закочений манжет
    const cy = y - 1.42 - x * 0.05 + z * 0.08, rr = Math.hypot(x, z + 0.2);
    let cuff = box(rr - 0.68, cy, 0, 0.13, 0.4, 1, 0.12);
    cuff += 0.03 * Math.sin(Math.atan2(x, z) * 3 + cy * 3);
    d = Math.min(d, cuff);
    return d;
  }, [-1.1, -0.1, -1.25], [1.1, 2.1, 1.65], cell);
}
export function leg() { const g = new CylinderGeometry(0.5, 0.45, 1, 20, 4, true); return tint(g, (x, y) => mix(0.9, 0.35, smooth(-0.1, 0.5, y))); }
function tint(g, f) {
  const p = g.attributes.position, c = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) c.fill(f(p.getX(i), p.getY(i), p.getZ(i)), i * 3, i * 3 + 3);
  g.setAttribute('color', new BufferAttribute(c, 3)); return g;
}

// ---------- Пряжка ----------
export function clasp(cell) {
  return {
    frame: sculpt((x, y, z) => smax(box(x, y, z, 0.33, 0.34, 0.13, 0.13), -box(x, y, z - 0.16, 0.19, 0.2, 0.14, 0.05), 0.06), [-0.5, -0.5, -0.3], [0.5, 0.5, 0.3], cell),
  };
}

// ---------- Посох (0 = місце хвату; координати як на картинці) ----------
const P = (x, y) => [(x - 378) / 100, (615 - y) / 100];
const OUT = [P(205, 478), P(150, 442), P(96, 408), P(58, 350), P(44, 275), P(62, 195), P(118, 116), P(200, 65), P(290, 48), P(372, 63), P(447, 111)];
const INN = [P(447, 111), P(385, 95), P(320, 109), P(268, 150), P(238, 207), P(232, 262), P(250, 312)];
export const LENS = [...P(296, 322), 0.34];

export function staff(cell) {
  const outer = spline(OUT, 6), shape = [...outer, ...spline(INN, 5).slice(1)];
  const tip = P(447, 111);
  const profile = table2((x, y) => {
    let o = 1e9;
    for (let i = 1; i < outer.length; i++) o = Math.min(o, cone(x, y, 0, [...outer[i - 1], 0, 0], [...outer[i], 0, 0]));
    const q = clamp(o / 1.75);
    return [polygon(x, y, shape), 0.03 + 0.5 * smooth(0, 3.6, Math.hypot(x - tip[0], y - tip[1])) * Math.sqrt(q * (2 - q))];
  }, 2);
  const blade = sculpt((x, y, z) => {
    const [d, h] = profile(x, y);
    return smax(d, (Math.abs(z) - h) * 0.7, 0.12);
  }, [-3.6, 1.4, -0.65], [1, 6, 0.65], cell * 0.85);

  const turn = (cx, cy, ang) => { const c = Math.cos(ang), s = Math.sin(ang); return (x, y) => [(x - cx) * c + (y - cy) * s, -(x - cx) * s + (y - cy) * c]; };
  const up = [P(350, 562), P(285, 457)], dirU = Math.atan2(up[1][1] - up[0][1], up[1][0] - up[0][0]) - Math.PI / 2;
  const [bx, by] = P(236, 393), [nx, ny] = P(286, 457), [lx, ly] = P(299, 795), [qx, qy] = P(270, 851);
  const low = -Math.PI / 6;
  const tB = turn(bx, by, -0.47), tQ = turn(qx, qy, low);
  const tilt = -0.8, ct = Math.cos(tilt), st = Math.sin(tilt);
  const plug = (x, y, z) => { const [u, v] = tQ(x, y); return [u, v * ct + z * st, -v * st + z * ct]; };
  const stoneF = (x, y, z) => {
    const [u, v] = tB(x, y);
    let d = box(u, v, z, 0.72, 0.8, 0.56, 0.16);
    d = smin(d, ellipsoid(x - LENS[0], y - LENS[1], z - 0.16, 0.36, 0.3, 0.36), 0.2);
    const q = plug(x, y, z);
    let k = box(q[0], q[1], q[2], 0.5, 0.42, 0.46, 0.13);
    k = smax(k, -box(q[0], q[1] + 0.42, q[2], 0.37, 0.07, 0.27, 0.06), 0.03);
    return Math.min(d, k);
  };
  const stone = sculpt(stoneF, [-2.7, -3.2, -0.95], [0.2, 3.2, 0.95], cell);

  const curve = new CatmullRomCurve3([P(291, 808), P(338, 712), P(374, 640), P(372, 590), P(345, 545), P(283, 452)].map((p) => new Vector3(p[0], p[1], 0)), false, 'centripetal');
  const pole = new TubeGeometry(curve, 48, 0.255, 18, false);

  // роз'єм на нижньому торці
  const toWorld = (u, v, w) => { const y2 = v * ct - w * st, z2 = v * st + w * ct, c = Math.cos(low), s = Math.sin(low); return [qx + u * c - y2 * s, qy + u * s + y2 * c, z2]; };
  const qRot = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), low).multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), tilt));
  const port = sculpt((x, y, z) => box(x, y, z, 0.31, 0.05, 0.21, 0.05), [-0.45, -0.2, -0.35], [0.45, 0.2, 0.35], cell);
  port.applyMatrix4(new Matrix4().compose(new Vector3(...toWorld(0, -0.4, 0)), qRot, new Vector3(1, 1, 1)));
  const holes = [];
  for (let i = 0; i < 3; i++) { // щілини на блоці
    const c = Math.cos(-0.47), s = Math.sin(-0.47), u = -0.34 + i * 0.21, v = 0.06, h = new CapsuleGeometry(0.05, 0.52, 4, 10);
    h.applyMatrix4(new Matrix4().compose(new Vector3(bx + u * c - v * s, by + u * s + v * c, 0.553), new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), -0.47), new Vector3(1, 1, 0.3)));
    holes.push(h);
  }
  for (let r = 0; r < 2; r++) for (let i = 0; i < 4 - r; i++) {
    const h = new CylinderGeometry(0.036, 0.036, 0.03, 10);
    h.applyMatrix4(new Matrix4().compose(new Vector3(...toWorld(-0.18 + i * 0.12 + r * 0.06, -0.452, r ? 0.075 : -0.075)), qRot, new Vector3(1, 1, 1)));
    holes.push(h);
  }
  const ring = (pts, x, y, ang) => {
    const g = tint(new LatheGeometry(spline(pts, 3).map((p) => new Vector2(Math.max(p[0], 0.001), p[1])), 40), () => 0.92);
    return g.applyMatrix4(new Matrix4().compose(new Vector3(x, y, 0), new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), ang), new Vector3(1, 1, 1)));
  };
  const rings = mergeGeometries([
    ring([[0.24, -0.33], [0.4, -0.32], [0.44, -0.26], [0.44, -0.08], [0.41, -0.02], [0.41, 0], [0.47, 0.03], [0.48, 0.1], [0.44, 0.16], [0.44, 0.18], [0.5, 0.21], [0.51, 0.28], [0.47, 0.34], [0.3, 0.4]], nx, ny, dirU),
    ring([[0.24, 0.3], [0.32, 0.29], [0.355, 0.23], [0.33, 0.17], [0.33, 0.15], [0.375, 0.1], [0.36, 0.03], [0.34, 0.01], [0.36, -0.05], [0.35, -0.3]], lx, ly, low),
  ]);
  return { blade, stone, rings, pole, port, holes: mergeGeometries(holes) };
}

