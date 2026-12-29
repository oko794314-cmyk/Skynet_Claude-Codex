// The mascot above the sign-in form: it follows what is typed, covers its eyes at the password and cannot help peeking.
// The frames are drawn beforehand from the 3D model (desktop/mascot/peek/make.cjs), so nothing heavy runs here.
import { $, calm } from '../core/lib.js';

const MID = 3, SAD = [18, 17, 18, 19, 18, 17, 18, 19, 18, 18, 18, 18, 18], HAPPY = 20, BLINK = 21; // 0..6: the eyes go from left to right
const WAY = [MID, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16], HIDDEN = 6, PEEK = 10; // from an open face to covered eyes, then one eye out
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

export function mountPeek(root) {
  const box = document.createElement('div'), pic = document.createElement('i');
  box.className = 'peek'; box.setAttribute('aria-hidden', 'true'); box.append(pic);
  let at = 0, to = 0, gaze = MID, busy = false, walking = false, idle = 0, alive = true;
  const show = (n) => { pic.classList.toggle('up', n > 8 && n < SAD[1]); pic.style.backgroundPosition = `${(n % 6) * 20}% ${Math.floor(n / 6) * 100 / 3}%`; };
  const face = () => show(at ? WAY[at] : gaze);
  async function walk() {
    if (walking || busy) return;
    walking = true;
    while (alive && !busy && at !== to) { at = calm() ? to : at + Math.sign(to - at); face(); await wait(38); }
    walking = false;
  }
  const go = (n) => { to = n; clearTimeout(idle); if (n === HIDDEN) idle = setTimeout(sneak, 2600); walk(); };
  /** Nobody types: one quick look through the fingers. */
  async function sneak() { if (to !== HIDDEN || !alive || document.hidden) return; to = PEEK; await walk(); await wait(520); if (to === PEEK && field()?.type === 'password') go(HIDDEN); }
  const field = () => (root.contains(document.activeElement) && document.activeElement.matches('input') ? document.activeElement : null);
  const secret = (f) => !!f?.closest('.pw');
  function look() {
    const f = field();
    if (secret(f)) return go(f.type === 'password' ? HIDDEN : PEEK);
    gaze = f ? Math.round(Math.min(1, f.value.length / 26) * 6) : MID;
    go(0); if (!at && !busy) face();
  }
  async function play(list, step) { busy = true; at = 0; for (const n of list) { if (!alive) return; show(n); await wait(step); } busy = false; face(); look(); }
  const eye = (e) => { if (e.target.closest('.pw button')) setTimeout(() => { const f = e.target.closest('.pw').querySelector('input'); go(f.type === 'password' ? HIDDEN : PEEK); }); };
  root.addEventListener('focusin', look); root.addEventListener('focusout', () => setTimeout(() => { if (alive && !root.contains(document.activeElement)) look(); }, 120));
  root.addEventListener('input', look); root.addEventListener('click', eye);
  const blink = setInterval(() => {
    if (!box.isConnected) return; // the form is being drawn again
    if (!busy && !walking && !at && !document.hidden && !calm()) { show(BLINK); setTimeout(() => { if (!busy && !at) face(); }, 130); }
  }, 3700);
  face();
  return {
    box, look,
    sad: () => play(SAD, 75),
    happy: () => play(Array(9).fill(HAPPY), 75),
    off() { alive = false; clearInterval(blink); clearTimeout(idle); },
  };
}
