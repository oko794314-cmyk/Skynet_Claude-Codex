// Пози й анімації. Кожна повертає набір чисел; між ними персонаж плавно перетікає.
const { sin, cos, PI, abs, max, min } = Math;
const TAU = PI * 2;
const wrap = (x) => x - Math.floor(x);
const smooth = (a, b, x) => { const t = min(1, max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => a + (b - a) * t;

// Поза з оригінальної картинки
export const REST = {
  y: 0, x: 0, yaw: 0, roll: 0, flip: 0, squash: 0, // flip: оберт навколо середини тіла
  tx: -0.15, ty: 2.3, tz: 0, tRoll: -0.227, tYaw: 0.2, tPitch: 0.02,
  hx: -0.21, hy: 4.88, hz: 0.12, hRoll: -0.16, hYaw: 0.02, hPitch: 0.03, skullYaw: 0, skullPitch: 0,
  ax: -1.5, ay: 0, az: 0.35, aYaw: -0.15, aPitch: 0,
  bx: 1.35, by: 0, bz: 0.05, bYaw: 0.85, bPitch: 0,
  sx: -1.9, sy: 5.68, sz: 2.1, sRoll: 0, sYaw: 0, sPitch: 0,
  wx: 2.42, wy: 4.42, wz: 0.32, fx: 0.98, fy: 0.02, fz: 0.2, nx: -0.3, ny: 0.9, nz: 0.35, curl: 0,
  ex: 0, ey: -1, ez: 0.1, // куди дивиться лікоть вільної руки
  lidA: 0.57, slopeA: 0.22, bendA: 0.5, lowA: -1, lidB: 0.21, slopeB: 0.34, bendB: 0, lowB: -1,
  gx: -1, gy: 0, mx: 0.32, mw: 0.2, mc: 0.09, mt: 0.1, mo: 0,
  pupil: 1, blush: 0, tear: 0,
  spark: 1, px: 3.35, py: 5.55, pz: 1.75, dots: 0,
};

export const DANCE = 7.2;
function idle(t) {
  const b = sin(t * 1.9), s = sin(t * 0.95);
  // раз на кілька секунд переводить погляд
  const look = smooth(3.6, 3.75, t % 8) - smooth(5.6, 5.75, t % 8);
  return {
    squash: b * 0.012, tRoll: REST.tRoll + s * 0.012, hRoll: REST.hRoll + sin(t * 0.95 - 0.6) * 0.03, hPitch: 0.03 + b * 0.012,
    skullYaw: look * 0.1, gx: mix(-1, 0.75, look),
    sy: REST.sy + b * 0.05, sRoll: sin(t * 0.95 - 0.9) * 0.025,
    wy: REST.wy + b * 0.05, py: REST.py + sin(t * 2.4) * 0.09,
  };
}

function walk(t, { face = 0.5 } = {}, fast = false) {
  const c = wrap(t / (fast ? 0.56 : 0.92)), step = fast ? 1.5 : 1.15;
  const foot = (p) => { // пів циклу нога на землі, пів циклу в повітрі
    p = wrap(p);
    if (p < 0.55) { const k = p / 0.55; return [mix(step, -step, k), 0, -0.35 * smooth(0.12, 0, k) + 0.55 * smooth(0.75, 1, k)]; }
    const k = (p - 0.55) / 0.45;
    return [mix(-step, step, smooth(0, 1, k)), sin(k * PI) * 0.62, mix(0.55, -0.35, smooth(0.15, 0.9, k))];
  };
  const A = foot(c), B = foot(c + 0.5), w = c * TAU;
  const up = abs(sin(w - 0.35)) * 0.2, side = cos(w - 0.3);
  return {
    y: up - 0.06, yaw: 1.25 * face, squash: (abs(sin(w - 0.35)) - 0.5) * 0.05,
    tx: side * 0.12, tRoll: -side * 0.055, tYaw: sin(w + 0.4) * 0.14, tPitch: fast ? 0.24 : 0.09, tz: 0,
    hx: 0, hRoll: side * 0.05, hYaw: -sin(w + 0.4) * 0.12, hPitch: 0.02 + cos(w * 2) * 0.035,
    ax: -0.78, ay: A[1], az: A[0], aPitch: A[2], aYaw: -0.12, bx: 0.78, by: B[1], bz: B[0], bPitch: B[2], bYaw: 0.12,
    sx: -2.55, sy: 5.0 + up * 0.4, sz: 1.95 + sin(w) * 0.3, sRoll: 0.22, sPitch: sin(w) * 0.07,
    wx: 2.05, wy: 3.05 + abs(sin(w)) * 0.15, wz: 0.55 - sin(w) * 1.05, fx: 0.3, fy: -0.85, fz: 0.35 - sin(w) * 0.4, nx: -1, ny: -0.2, nz: 0.1, curl: 0.5,
    ex: 0.7, ey: -0.2, ez: -1,
    lidA: 0.62, slopeA: 0.2, lidB: 0.62, slopeB: 0.2, gx: 0.1, mx: 0.1, mw: 0.22, mc: 0.11, mt: 0.02, spark: 0,
  };
}

function wave(t) {
  const w = sin(t * 8.2), e = smooth(0, 0.35, t);
  return {
    squash: abs(w) * 0.012, tRoll: -0.1 + sin(t * 4.1) * 0.02, tYaw: 0.1, hRoll: -0.08 + sin(t * 4.1 - 0.5) * 0.05, hYaw: 0, hx: -0.1,
    wx: 3.0 + w * 0.24, wy: 5.3 + abs(w) * 0.05, wz: 1.55, fx: 0.18 + w * 0.42, fy: 1, fz: 0.02, nx: 0, ny: 0.05, nz: 1, curl: -0.12 * e,
    ex: 0.55, ey: -1, ez: -0.3,
    lidA: 0.72, slopeA: 0, bendA: 0, lidB: 0.72, slopeB: 0, gx: 0, gy: 0.1, mx: 0, mw: 0.24, mc: 0.06, mt: 0, mo: 0.2, spark: 0,
  };
}

function think(t) {
  const s = sin(t * 1.3), tap = max(0, sin(t * 5.2)) * smooth(0.2, 0.6, sin(t * 0.9) * 0.5 + 0.5);
  return {
    squash: s * 0.01, tRoll: -0.1, tYaw: -0.12, hRoll: -0.14 + s * 0.035, hYaw: 0.12 + sin(t * 0.65) * 0.06, hPitch: -0.07, hx: -0.12,
    wx: 1.45, wy: 4.75 + s * 0.03, wz: 2.05, fx: -0.5, fy: 0.85, fz: 0.12, nx: -0.45, ny: -0.1, nz: -0.85, curl: 0.45,
    ex: 0.75, ey: -1, ez: 0.25,
    bPitch: -tap * 0.3,
    lidA: 0.62, slopeA: 0.1, bendA: 0.05, lidB: 0.3, slopeB: 0.12, gx: 0.6 + 0.15 * sin(t * 0.65), gy: 1.4, mx: 0.16, mw: 0.12, mc: 0, mt: -0.035, mo: 0,
    spark: 1, dots: 1, px: 3.75, py: 7.7, pz: 1.2,
  };
}

function celebrate(t) {
  const T = 1.15, p = wrap(t / T) * T;
  const crouch = smooth(0, 0.2, p) - smooth(0.2, 0.32, p), air = min(1, max(0, (p - 0.26) / 0.56)), h = 4 * air * (1 - air);
  const land = smooth(0.8, 0.86, p) - smooth(0.9, 1.12, p), up = smooth(0.18, 0.4, p) - 0.55 * smooth(0.85, 1.1, p);
  const d = floor2(t / T);
  return {
    y: h * 1.5, squash: -0.13 * crouch + 0.07 * h - 0.12 * land, yaw: sin((t / T) * PI) * 0.18,
    tx: 0, ty: 2.3 - 0.25 * crouch - 0.25 * land, tRoll: 0.07 * d * h, tYaw: 0, tPitch: -0.06 * h,
    hx: 0, hRoll: -0.1 * d * h, hYaw: 0, hPitch: -0.14 * h + 0.1 * crouch,
    ax: -1.0 - h * 0.35, ay: h * 0.35, az: 0.2 - h * 0.3, aPitch: 0.45 * h, aYaw: -0.3, bx: 1.0 + h * 0.35, by: h * 0.35, bz: 0.2 - h * 0.3, bPitch: 0.45 * h, bYaw: 0.3,
    sx: -2.75, sy: 5.5 + up * 0.75, sz: 1.2, sRoll: 0.12 + 0.12 * up,
    wx: 2.8, wy: 4.7 + up * 0.9, wz: 1.3, fx: 0.4, fy: 1, fz: 0, nx: -0.1, ny: 0, nz: 1, curl: -0.1,
    ex: 1, ey: -0.6, ez: -0.4,
    lidA: 0.12, slopeA: 0, bendA: 1.0, lowA: 0.1, lidB: 0.12, slopeB: 0, bendB: 1.0, lowB: 0.1, gx: 0, mx: 0, mw: 0.27, mc: 0.08, mt: 0, mo: 0.34, spark: 0,
  };
}
const floor2 = (x) => (Math.floor(x) % 2 ? -1 : 1);


const run = (t, c) => ({ ...walk(t, c, true), lidA: 0.68, lidB: 0.68, mo: 0.16, mc: 0.05 });

// Сидить: на краю вікна ноги звисають, на підлозі витягнуті вперед
function sit(t, { ledge = true } = {}) {
  const b = sin(t * 1.7), a = sin(t * 2.1), c = sin(t * 2.1 + 2.2);
  const legs = ledge
    ? { ax: -1.0, ay: -1.75 + a * 0.12, az: 2.0 + a * 0.35, aPitch: -0.3 - a * 0.3, bx: 1.0, by: -1.75 + c * 0.12, bz: 2.0 + c * 0.35, bPitch: -0.3 - c * 0.3 }
    : { ax: -0.95, ay: 0.5, az: 2.1, aPitch: -1.0 + max(0, a) * 0.16, bx: 0.95, by: 0.5, bz: 2.1, bPitch: -1.0 + max(0, c) * 0.16 };
  return {
    ...legs, aYaw: -0.15, bYaw: 0.15, squash: b * 0.012,
    ty: 0.12, tx: 0, tRoll: -0.05 + sin(t * 0.8) * 0.02, tYaw: 0.05, tPitch: -0.03, hx: -0.05, hRoll: -0.07 + sin(t * 0.8 - 0.6) * 0.04, hYaw: 0,
    sx: -2.6, sy: 3.75, sz: 1.35, sRoll: 0.06 + sin(t * 0.8) * 0.02,
    wx: 1.75, wy: 0.75, wz: 0.75, fx: 0.35, fy: -0.12, fz: 0.9, nx: 0, ny: -1, nz: 0, curl: 0.1, ex: 1, ey: 0.1, ez: -0.8,
    lidA: 0.6, slopeA: 0.12, bendA: 0.2, lidB: 0.55, slopeB: 0.12, gx: 0, mx: 0.05, mw: 0.2, mc: 0.09, mt: 0.02, spark: 0,
  };
}

function sleep(t, c) {
  const b = sin(t * 1.15), s = sit(0, c);
  return {
    ...s, squash: b * 0.028, tPitch: 0.1, tRoll: -0.1, hRoll: -0.2 + b * 0.02, hPitch: 0.3 + b * 0.035, hx: -0.1,
    wx: 1.1, wy: 1.15 + b * 0.05, wz: 1.75, fx: -0.9, fy: 0.05, fz: 0.4, nx: -0.2, ny: 0.2, nz: -0.95, curl: 0.4,
    lidA: -0.1, slopeA: 0, bendA: -0.35, lowA: -0.12, lidB: -0.1, slopeB: 0, bendB: -0.35, lowB: -0.12, mx: 0, mw: 0.1, mc: 0, mt: 0, mo: 0.05 + max(0, b) * 0.07,
  };
}

// Працює разом з агентом: водить рукою по рядках із пікселів
function work(t) {
  const s = sin(t * 5.5), row = Math.floor(t * 1.4) % 3;
  return {
    squash: sin(t * 2.4) * 0.01, tRoll: -0.06, tYaw: 0.2, tPitch: 0.06, hx: -0.05, hRoll: -0.05, hYaw: 0.12 + s * 0.03, hPitch: 0.06,
    wx: 2.35 + s * 0.35, wy: 4.75 - row * 0.28, wz: 1.7, fx: 0.2, fy: 0.6, fz: 0.75, nx: 0, ny: -0.75, nz: 0.6, curl: 0.35 + abs(s) * 0.3,
    lidA: 0.36, slopeA: 0.22, bendA: 0.05, lidB: 0.36, slopeB: 0.22, gx: 0.7 + s * 0.35, gy: -0.6 - row * 0.3, mx: 0.05, mw: 0.12, mc: 0.03, mt: 0,
    spark: 1, dots: 1, px: 3.5, py: 5.9, pz: 2,
  };
}

// Під музику такт рахує beat (ціле число = удар), без неї він тримає свій темп
function dance(t, { beat } = {}) {
  const w = beat == null ? t * DANCE : beat * TAU, s = sin(w / 2), k = abs(sin(w / 2));
  return {
    y: k * 0.16, x: s * 0.25, squash: -0.05 + k * 0.08, tx: s * 0.2, tRoll: s * 0.17, tYaw: s * 0.22, hx: 0, hRoll: -s * 0.24, hYaw: s * 0.1, hPitch: cos(w) * 0.05,
    ax: -1.1, az: 0.2, ay: max(0, s) * 0.45, aPitch: max(0, s) * 0.35, bx: 1.1, bz: 0.2, by: max(0, -s) * 0.45, bPitch: max(0, -s) * 0.35, bYaw: 0.3, aYaw: -0.3,
    sx: -2.6, sy: 5.4 + k * 0.4, sz: 1.5, sRoll: 0.1 - s * 0.16,
    wx: 2.75, wy: 4.9 - s * 0.9, wz: 1.2, fx: 0.5, fy: 0.85, fz: 0.1, nx: -0.1, ny: 0, nz: 1, curl: 0.1, ex: 1, ey: -0.5, ez: -0.4,
    lidA: 0.12, slopeA: 0, bendA: 1, lowA: 0.1, lidB: 0.12, slopeB: 0, bendB: 1, lowB: 0.1, mx: 0, mw: 0.25, mc: 0.09, mt: 0, mo: 0.16, spark: 0,
  };
}

// Піднімає посох і відкриває портал
function cast(t, { face = 0.5 } = {}) {
  const k = smooth(0, 0.35, t);
  return {
    yaw: 0.55 * face, squash: -0.05 * sin(k * PI) + sin(t * 20) * 0.004, tRoll: 0.05, tPitch: -0.05, hx: 0, hRoll: 0, hPitch: -0.08, hYaw: 0.2 * face,
    ax: -1.05, az: 0.3, bx: 1.05, bz: 0.1, bYaw: 0.4, sx: -2.6, sy: 5.5 + k * 1.0, sz: 1.7, sRoll: -0.12 * k,
    wx: 2.75, wy: 4.7, wz: 1.4, fx: 0.95, fy: 0.3, fz: 0.2, nx: 0.3, ny: -0.2, nz: 0.9, curl: -0.1, ex: 0.3, ey: -1, ez: -0.6,
    lidA: 0.5, slopeA: 0.28, lidB: 0.5, slopeB: 0.28, gx: face, mx: 0.1, mw: 0.2, mc: 0.08, mt: 0.06, spark: 0,
  };
}

function held(t) {
  const a = sin(t * 6.3), b = sin(t * 6.3 + 2);
  return {
    y: 0.6, squash: 0.06, tx: 0, tRoll: 0, tYaw: 0, hx: 0, hRoll: sin(t * 3) * 0.05, hPitch: -0.05,
    ax: -0.75, ay: 0.1 + max(0, a) * 0.3, az: a * 0.55, aPitch: 0.5 + a * 0.3, bx: 0.75, by: 0.1 + max(0, b) * 0.3, bz: b * 0.55, bPitch: 0.5 + b * 0.3, bYaw: 0.15,
    sx: -2.7, sy: 5.2 + a * 0.12, sz: 1.3, sRoll: 0.2 + a * 0.05, wx: 2.7, wy: 4.6 + b * 0.8, wz: 1.0, fx: 0.7, fy: 0.6 + b * 0.4, fz: 0.1, nx: 0, ny: 0, nz: 1, ex: 1, ey: -0.5, ez: -0.4,
    lidA: 0.74, slopeA: 0, bendA: 0, lidB: 0.74, slopeB: 0, gx: a * 0.4, gy: -0.8, mx: 0, mw: 0.13, mc: 0, mt: 0, mo: 0.18, pupil: 0.72, spark: 0,
  };
}
const fall = (t) => ({ ...held(t * 2), sy: 6.2, wy: 6.0, fy: 1, fx: 0.3, ay: 0.7, by: 0.5, gy: -1.3, mo: 0.26 });

function land(t) {
  const k = 1 - smooth(0, 0.5, t), w = cos(t * 16) * Math.exp(-t * 6);
  return { ...idle(t), squash: -0.2 * w * k, ty: 2.3 - 0.5 * k, ax: -1.4, bx: 1.4, spark: 0, hPitch: 0.12 * k, lidA: 0.3, slopeA: 0, lidB: 0.3, slopeB: 0, mx: 0, mw: 0.14, mc: 0, mt: 0 };
}

function startle(t) {
  const h = max(0, 1 - ((t - 0.2) / 0.2) ** 2) * (t < 0.4 ? 1 : 0), s = Math.exp(-t * 3);
  return {
    y: h * 0.9, squash: h * 0.08 - 0.07 * smooth(0.38, 0.46, t) * s * 3, tRoll: -0.02, tPitch: -0.1 * s, hx: 0, hRoll: 0, hPitch: -0.1 * s, ax: -1.15, bx: 1.15, bYaw: 0.25,
    sx: -2.6, sy: 5.9, sz: 1.4, sRoll: 0.12, wx: 2.7, wy: 5.2, wz: 1.3, fx: 0.4, fy: 0.9, fz: 0, nx: 0, ny: 0, nz: 1, curl: -0.15, ex: 1, ey: -0.6, ez: -0.4,
    lidA: 0.76, slopeA: 0, bendA: 0, lidB: 0.76, slopeB: 0, gx: 0, pupil: 0.6, mx: 0, mw: 0.1, mc: 0, mt: 0, mo: 0.2, spark: 0,
  };
}

// ---------- рухи з речами (самі речі — props.js) ----------
const wide = { lidA: 0.72, slopeA: 0, bendA: 0, lidB: 0.72, slopeB: 0, mx: 0, mw: 0.2, mc: 0.08, mt: 0, spark: 0 };
const glad = { lidA: 0.12, slopeA: 0, bendA: 1, lowA: 0.1, lidB: 0.12, slopeB: 0, bendB: 1, lowB: 0.1, gx: 0, mx: 0, mw: 0.26, mc: 0.09, mt: 0, mo: 0.2, spark: 0 };
const closed = { lidA: -0.1, slopeA: 0, bendA: -0.35, lowA: -0.12, lidB: -0.1, slopeB: 0, bendB: -0.35, lowB: -0.12, mx: 0, mt: 0 };
const ready = { ...wide, wx: 2.6, wy: 3.6, wz: 1.3, fx: 0.8, fy: 0.1, fz: 0.4, nx: 0, ny: 0.4, nz: 0.8 };
// рух за ключовими позами: [секунда, поза]
const track = (list, T) => {
  const full = list.map(([t, p]) => [t, { ...REST, ...p }]);
  return (t) => { t %= T; let i = 0; while (i < full.length - 2 && t >= full[i + 1][0]) i++; const [a, A] = full[i], [b, B] = full[i + 1], k = smooth(a, b, t), o = {}; for (const n in A) o[n] = mix(A[n], B[n], k); return o; };
};

// Відпустка: сидить на піску під пальмою в окулярах і потягує кокос
function palm(t) {
  const b = sin(t * 1.3), s = sit(t, { ledge: false }), sip = smooth(2.2, 2.9, t % 7) - smooth(4.4, 5.1, t % 7);
  return {
    ...s, y: 0.42, tPitch: -0.16 + sip * 0.06, tRoll: -0.04 + b * 0.02, hRoll: -0.1 + sin(t * 0.9) * 0.05, hPitch: -0.04 + sip * 0.1, squash: b * 0.012,
    ax: -0.85, bx: 1.05, aYaw: -0.25, bYaw: 0.25,
    wx: mix(2.35, 1.35, sip), wy: mix(2.7, 3.0, sip) + b * 0.04, wz: mix(1.9, 2.75, sip), fx: 0.1, fy: 0.55, fz: 0.75, nx: -0.2, ny: 0.7, nz: -0.6, curl: 0.55, ex: 0.9, ey: -1, ez: -0.2,
    ...wide, mw: mix(0.24, 0.1, sip), mc: mix(0.1, 0, sip), mt: 0.03 * (1 - sip),
  };
}
function fish(t, c) {
  const p = t % 6, bite = smooth(3.55, 3.7, p) - smooth(5.5, 5.9, p), s = sit(t, { ledge: !!(c && c.ledge) });
  return {
    ...s, ...wide, lidA: mix(0.4, 0.74, bite), lidB: mix(0.36, 0.74, bite), gx: 0.9, gy: -0.7 + bite * 0.6, mo: bite * 0.22, mw: mix(0.16, 0.24, bite),
    hRoll: -0.14 + sin(t * 0.8) * 0.03, hYaw: 0.25, wx: 2.3, wy: 3 + bite * 0.35, wz: 1.6, fx: 0.5, fy: 0.5, fz: 0.4, nx: 0.3, ny: 0.2, nz: 0.8, curl: 0.7, ex: 0.6, ey: -1, ez: -0.2,
  };
}
const low = { ...ready, tPitch: 0.35, hPitch: 0.3, ty: 1.8, wx: 2.7, wy: 1.85, wz: 1.8, fx: 0.3, fy: -0.8, fz: 0.4, gy: -1 };
const aimed = { ...glad, tRoll: 0.16, tYaw: -0.25, hRoll: 0.05, wx: 2.9, wy: 6.4, wz: 0.4, fx: 0.3, fy: 0.9, fz: 0.2, nx: -0.3, ny: 0.3, nz: 0.8, curl: 0.4, ex: 0.8, ey: -0.6, ez: -0.6, ay: 0.1 };
const snow = track([[0, ready], [0.5, low], [0.8, low], [1.35, aimed], [1.6, aimed], [1.75, { ...glad, tRoll: -0.22, tYaw: 0.25, wx: 3.5, wy: 4.6, wz: 1.6, fx: 0.9, fy: 0.1, fz: 0.3 }], [2.2, { ...glad, tRoll: -0.16, tYaw: 0.2, wx: 3.2, wy: 4.2, wz: 1.4, fx: 0.8, fy: 0.2, fz: 0.3 }], [3, ready]], 3);
const tuck = { ...glad, tRoll: 0, ax: -0.95, ay: 1.1, az: 1.3, aPitch: -0.8, bx: 0.95, by: 1.2, bz: 1.3, bPitch: -0.8, wx: 2.7, wy: 3.5, wz: 1.3, fx: 0.9, fy: 0, fz: 0.2, nx: 0, ny: 0, nz: 1 };
const leap = track([[0, { ...glad, ty: 2.3 }], [0.45, { ...glad, ty: 1.75, squash: -0.1, tPitch: 0.12 }], [0.7, { ...glad, ty: 2.4, ax: -1, bx: 1 }], [1, tuck], [1.45, tuck], [1.75, { ...glad, ty: 1.9, squash: -0.1 }], [2.2, { ...glad, wx: 2.8, wy: 5.5, wz: 1.3, fx: 0.4, fy: 1, fz: 0, nx: -0.1, ny: 0, nz: 1, sy: 6.1 }], [3, { ...glad, ty: 2.3 }]], 3);
function flip(t) { const k = min(1, max(0, ((t % 3) - 0.6) / 1.05)); return { ...leap(t), y: 4 * k * (1 - k) * 3.4, flip: k >= 1 ? 0 : -TAU * smooth(0, 1, k) }; }
function float(t) {
  const b = sin((t * TAU) / 3.4);
  return { ...sit(1, { ledge: false }), ...closed, y: 1.9 + b * 0.5, hRoll: 0, tRoll: 0, hPitch: 0.04 + b * 0.03, wx: 2.5, wy: 2.1, wz: 1.9, fx: 0.6, fy: -0.1, fz: 0.7, nx: -0.2, ny: 1, nz: 0.2, aYaw: 0.5, bYaw: -0.5, ax: -0.75, bx: 0.75, mw: 0.16, mc: 0.06, mo: 0, sRoll: b * 0.05 };
}
const hachoo = { ...wide, lidA: 0.04, slopeA: -0.2, bendA: 0.3, lidB: 0.04, slopeB: -0.2, bendB: 0.3, mo: 0.4, mw: 0.16, mc: 0.02, hPitch: 0.35, hy: 4.7, hz: 0.5, tPitch: 0.16, squash: -0.06, hRoll: 0, hYaw: 0.2, wx: 2.7, wy: 3.6, wz: 1, fx: 0.7, fy: 0.3, fz: 0.3, nx: 0, ny: 0, nz: 1 };
const sneeze = track([[0, ready], [0.5, { ...ready, lidA: 0.35, lidB: 0.35, hPitch: -0.12, mo: 0.1 }], [1.15, { ...ready, ...closed, hPitch: -0.3, hRoll: -0.1, tPitch: -0.12, ty: 2.45, mo: 0.3, wx: 2, wy: 4.6, wz: 1.9, fx: -0.2, fy: 0.9 }], [1.3, hachoo], [1.55, hachoo], [2.1, { ...ready, lidA: 0.4, lidB: 0.3, hRoll: 0.08, gy: -0.4 }], [3, ready]], 3);
function sweep(t) { // коса — теж мітла
  const s = sin((t * TAU) / 1.5);
  return { ...wide, lidA: 0.45, slopeA: 0.2, lidB: 0.45, slopeB: 0.2, gx: -0.6, gy: -0.5, tRoll: 0.13 + s * 0.05, tYaw: -0.2 + s * 0.35, hRoll: 0.02, hYaw: -0.15 + s * 0.1, sx: -1.5 + s * 0.45, sy: 3.6, sz: 2.3 + abs(s) * 0.2, sRoll: 1.5 - s * 0.16, wx: 2.2, wy: 3.7, wz: 1.7, fx: 0.4, fy: 0.5, fz: 0.5, nx: 0.2, ny: 0, nz: 1, ax: -1.2, bx: 1.25 };
}
const dj = (t, c) => ({ ...dance(t, c), ...glad });

export const ANIMATIONS = { idle, walk, wave, think, celebrate, run, sit, sleep, work, dance, cast, held, fall, land, startle, palm, fish, snow, flip, float, sneeze, sweep, dj };

// Емоції лягають поверх будь-якої пози: змінюють обличчя, трохи нахиляють голову й показують піксельний значок.
const open = { lidA: 0.72, slopeA: 0, bendA: 0, lowA: -1, lidB: 0.72, slopeB: 0, bendB: 0, lowB: -1, gx: 0, gy: 0 };
const shut = { lidA: 0.12, slopeA: 0, bendA: 1, lowA: 0.1, lidB: 0.12, slopeB: 0, bendB: 1, lowB: 0.1 };
const mouth = (mx, mw, mc, mt = 0, mo = 0) => ({ mx, mw, mc, mt, mo });
export const EMOTIONS = {
  happy: { face: { ...shut, ...mouth(0, 0.26, 0.1, 0, 0.14), blush: 0.8 }, head: (t) => ({ hRoll: sin(t * 5) * 0.06 }) },
  laugh: { face: { ...shut, ...mouth(0, 0.29, 0.07, 0, 0.4), blush: 0.6 }, head: (t) => ({ hPitch: -0.12 + abs(sin(t * 11)) * 0.09, squash: abs(sin(t * 11)) * 0.025 }) },
  love: { face: { ...open, ...mouth(0, 0.22, 0.11), blush: 1, pupil: 1.05 }, shape: 1, badge: 'heart', head: (t) => ({ hRoll: sin(t * 2.6) * 0.09 }) },
  wink: { face: { ...open, lidB: 0.05, lowB: 0.04, bendB: 0.8, ...mouth(0.12, 0.22, 0.09, 0.05, 0.1) }, badge: 'spark', head: () => ({ hRoll: -0.1 }) },
  proud: { face: { ...shut, bendA: -0.7, bendB: -0.7, ...mouth(0.12, 0.2, 0.1, 0.05), blush: 0.4 }, badge: 'spark', head: () => ({ hPitch: -0.14 }) },
  shy: { face: { lidA: 0.42, slopeA: -0.12, bendA: 0.2, lowA: -1, lidB: 0.42, slopeB: -0.12, bendB: 0.2, lowB: -1, gx: -1.2, gy: -0.9, ...mouth(-0.05, 0.1, 0.05), blush: 1.2 }, head: (t) => ({ hRoll: 0.14 + sin(t * 2) * 0.02, hPitch: 0.12 }) },
  surprised: { face: { ...open, pupil: 0.62, ...mouth(0, 0.11, 0, 0, 0.24) }, badge: 'bang', head: () => ({ hPitch: -0.08 }) },
  scared: { face: { ...open, slopeA: -0.18, slopeB: -0.18, pupil: 0.48, ...mouth(0, 0.18, -0.05, 0, 0.06) }, badge: 'sweat', head: (t) => ({ hRoll: sin(t * 42) * 0.014, squash: sin(t * 45) * 0.006, hPitch: 0.06 }) },
  sad: { face: { lidA: 0.36, slopeA: -0.42, bendA: 0.1, lowA: -1, lidB: 0.36, slopeB: -0.42, bendB: 0.1, lowB: -1, gx: 0.1, gy: -1.2, ...mouth(0, 0.18, -0.1), tear: 1, pupil: 1.08 }, head: (t) => ({ hPitch: 0.16 + sin(t * 1.4) * 0.02, hRoll: 0.08 }) },
  angry: { face: { lidA: 0.2, slopeA: 0.72, bendA: 0, lowA: -1, lidB: 0.2, slopeB: 0.72, bendB: 0, lowB: -1, gx: 0, gy: 0, ...mouth(0, 0.2, -0.08, 0), pupil: 0.86 }, badge: 'anger', head: (t) => ({ hPitch: 0.12, hRoll: sin(t * 30) * 0.008 }) },
  confused: { face: { ...open, lidB: 0.26, slopeB: 0.05, gx: 0.5, gy: 1, ...mouth(0.12, 0.13, -0.02, 0.05) }, badge: 'question', head: (t) => ({ hRoll: 0.24 + sin(t * 1.8) * 0.03 }) },
  sleepy: { face: { lidA: 0.02, slopeA: -0.08, bendA: 0.1, lowA: -1, lidB: 0.02, slopeB: -0.08, bendB: 0.1, lowB: -1, gy: -1, gx: 0, ...mouth(0, 0.12, 0, 0, 0.03) }, head: (t) => ({ hPitch: 0.12 + max(0, sin(t * 1.2)) * 0.14 }) },
  dizzy: { face: { ...open, ...mouth(0, 0.16, -0.03, 0.02, 0.1) }, shape: 2, head: (t) => ({ hRoll: sin(t * 3.4) * 0.16, hPitch: cos(t * 3.4) * 0.09 }) },
  bored: { face: { lidA: 0.1, slopeA: 0, bendA: 0, lowA: -1, lidB: 0.1, slopeB: 0, bendB: 0, lowB: -1, gx: 0.9, gy: 0, ...mouth(0.1, 0.17, -0.02) }, badge: 'dots', head: () => ({ hRoll: -0.16, hPitch: 0.06 }) },
};
