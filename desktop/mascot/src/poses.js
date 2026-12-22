// Пози й анімації. Кожна повертає набір чисел; між ними персонаж плавно перетікає.
const { sin, cos, PI, abs, max, min } = Math;
const TAU = PI * 2;
const wrap = (x) => x - Math.floor(x);
const smooth = (a, b, x) => { const t = min(1, max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => a + (b - a) * t;

// Поза з оригінальної картинки
export const REST = {
  y: 0, x: 0, yaw: 0, squash: 0,
  tx: -0.15, ty: 2.3, tz: 0, tRoll: -0.227, tYaw: 0.2, tPitch: 0.02,
  hx: -0.21, hy: 4.88, hz: 0.12, hRoll: -0.16, hYaw: 0.02, hPitch: 0.03, skullYaw: 0, skullPitch: 0,
  ax: -1.5, ay: 0, az: 0.35, aYaw: -0.15, aPitch: 0,
  bx: 1.35, by: 0, bz: 0.05, bYaw: 0.85, bPitch: 0,
  sx: -2.22, sy: 5.85, sz: 2.1, sRoll: 0, sYaw: 0, sPitch: 0,
  wx: 2.55, wy: 4.3, wz: 1.0, fx: 0.93, fy: 0.3, fz: 0.25, nx: -0.3, ny: 0.9, nz: 0.35, curl: 0,
  ex: 0, ey: -0.35, ez: -1, // куди дивиться лікоть вільної руки
  lidA: 0.57, slopeA: 0.22, bendA: 0.5, lowA: -1, lidB: 0.21, slopeB: 0.34, bendB: 0, lowB: -1,
  gx: -1, gy: 0, mx: 0.32, mw: 0.2, mc: 0.09, mt: 0.1, mo: 0,
  spark: 1, px: 3.35, py: 5.55, pz: 1.75, dots: 0,
};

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

function walk(t) {
  const c = wrap(t / 0.92), step = 1.15;
  const foot = (p) => { // пів циклу нога на землі, пів циклу в повітрі
    p = wrap(p);
    if (p < 0.55) { const k = p / 0.55; return [mix(step, -step, k), 0, -0.35 * smooth(0.12, 0, k) + 0.55 * smooth(0.75, 1, k)]; }
    const k = (p - 0.55) / 0.45;
    return [mix(-step, step, smooth(0, 1, k)), sin(k * PI) * 0.62, mix(0.55, -0.35, smooth(0.15, 0.9, k))];
  };
  const A = foot(c), B = foot(c + 0.5), w = c * TAU;
  const up = abs(sin(w - 0.35)) * 0.2, side = cos(w - 0.3);
  return {
    y: up - 0.06, yaw: 0.62, squash: (abs(sin(w - 0.35)) - 0.5) * 0.05,
    tx: side * 0.12, tRoll: -side * 0.055, tYaw: sin(w + 0.4) * 0.14, tPitch: 0.09, tz: 0,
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

export const ANIMATIONS = { idle, walk, wave, think, celebrate };
