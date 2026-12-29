// Draws the sprite of the sign-in screen (desktop/ui/v2/peek.webp): the mascot looks along the line, covers its eyes, peeks.
import { createMascot } from '../src/mascot.js';
import { ANIMATIONS } from '../src/poses.js';

let pose = {};
ANIMATIONS.peek = () => ({ ...pose });
const m = createMascot(document.querySelector('div'), { quality: 'low', shadow: false, followPointer: false, manual: true, preserve: true, pixelRatio: 1, state: 'peek' });
let staff;
m.model.object.traverse((o) => {
  if (!staff && o.isGroup && o.children.length > 7 && o.children.some((c) => c.isMesh) && Math.abs(o.position.x) > 1.2) staff = o;
});
staff.children.forEach((c) => {
  c.visible = c.material === m.model.materials.bone;
}); // the staff is put away, the hand stays
Object.assign(m.view, { x: 0.45, y: 7.75, half: 4.5 });

window.shot = (p) => {
  pose = p;
  for (let i = 0; i < 45; i++) m.model.update(1 / 30);
  const f = m.model.materials.face,
    q = m.model.pose; // no blinks and no wandering eyes in a still picture
  f.uGaze.value.set(q.gx, q.gy);
  f.uLidA.value.set(q.lidA, q.slopeA, q.bendA, q.lowA);
  f.uLidB.value.set(q.lidB, q.slopeB, q.bendB, q.lowB);
  m.render();
  return m.canvas.toDataURL('image/png');
};

const face = {
  lidA: 0.72,
  slopeA: 0,
  bendA: 0,
  lidB: 0.72,
  slopeB: 0,
  lowA: -1,
  lowB: -1,
  bendB: 0,
  gx: 0,
  gy: 0,
  mx: 0,
  mw: 0.2,
  mc: 0.06,
  mt: 0,
  mo: 0,
  spark: 0,
  blush: 0,
  tear: 0,
  pupil: 1,
};
const front = {
  tx: 0,
  tYaw: 0,
  tRoll: 0,
  hx: 0,
  hRoll: 0,
  hYaw: 0,
  hy: 4.88,
  hPitch: 0.1,
  sRoll: 0,
  curl: 0,
  fx: 0.98,
  fy: 0.02,
  fz: 0.2,
  nx: -0.3,
  ny: 0.9,
  nz: 0.35,
  ex: 0,
  ey: -1,
  ez: 0.1,
  sx: -1.7,
  sy: 3.9,
  sz: 1.5,
  wx: 1.7,
  wy: 3.9,
  wz: 1.6,
};
const look = (x) => ({ ...face, ...front, gx: x * 1.3, gy: -1.25, hYaw: x * 0.13, hRoll: -x * 0.03 }),
  mid = look(0);
const hide = {
  ...face,
  ...front,
  hy: 3.95,
  hPitch: 0.3,
  sx: -0.62,
  sy: 6.15,
  sz: 3.2,
  wx: 1.0,
  wy: 5.55,
  wz: 3.0,
  fx: -0.35,
  fy: 1,
  fz: 0,
  nx: 0,
  ny: 0,
  nz: -1,
  curl: 0.1,
  ex: 1,
  ey: -0.3,
  ez: 0.4,
  mw: 0.12,
  mc: 0.02,
};
const peek = { ...hide, hRoll: -0.07, wx: 1.75, wy: 4.2, wz: 3.1, gx: -0.3, gy: -1, lidB: 0.8, lidA: 0.8, mw: 0.16, mc: 0.09, mt: 0.03, mx: 0.08 };
const mixp = (a, b, t) => {
  const o = {};
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) o[k] = (a[k] ?? 0) + ((b[k] ?? 0) - (a[k] ?? 0)) * t;
  return o;
};
const sad = { ...mid, lidA: 0.36, slopeA: -0.42, lidB: 0.36, slopeB: -0.42, mw: 0.16, mc: -0.1, gy: 0, hPitch: 0.12 },
  happy = {
    ...mid,
    lidA: 0.12,
    bendA: 1,
    lowA: 0.1,
    lidB: 0.12,
    bendB: 1,
    lowB: 0.1,
    mw: 0.26,
    mc: 0.1,
    mo: 0.16,
    blush: 0.8,
    hPitch: -0.03,
    wx: 2.5,
    wy: 5.6,
    wz: 1.6,
    fx: 0.3,
    fy: 1,
    fz: 0,
    nx: 0,
    ny: 0,
    nz: 1,
  };
const F = [-1, -0.66, -0.33, 0, 0.33, 0.66, 1].map(look).concat(
  [0.2, 0.4, 0.6, 0.8, 0.92, 1].map((t) => mixp(mid, hide, t)),
  [0.3, 0.6, 0.85, 1].map((t) => mixp(hide, peek, t)),
  [{ ...sad, hYaw: -0.3 }, sad, { ...sad, hYaw: 0.3 }],
  [happy, { ...mid, lidA: -0.1, lidB: -0.1, lowA: -0.12, lowB: -0.12 }],
);
window.frames = F;
