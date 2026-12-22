// One timer for the whole app; it survives a restart because the end time is stored.
import { store, emit, pad } from './lib.js';

let s = store.get('timer', null); // {end, total, left (when paused)}
let ctx;
const save = () => { store.set('timer', s); emit('timer'); };

export function beep() {
  try {
    ctx ||= new AudioContext();
    [0, 0.22, 0.44].forEach((t, i) => {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.value = [660, 880, 1175][i];
      g.gain.setValueAtTime(0.0001, ctx.currentTime + t);
      g.gain.exponentialRampToValueAtTime(0.16, ctx.currentTime + t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + t + 0.6);
      o.connect(g).connect(ctx.destination); o.start(ctx.currentTime + t); o.stop(ctx.currentTime + t + 0.65);
    });
  } catch { /* sound is optional */ }
}

export const timer = {
  get on() { return !!s; },
  get paused() { return !!s && s.left != null; },
  get total() { return s?.total || 0; },
  get left() { return !s ? 0 : Math.max(0, s.left ?? Math.ceil((s.end - Date.now()) / 1000)); },
  text(n = this.left) { return n >= 3600 ? `${Math.floor(n / 3600)}:${pad(Math.floor(n / 60) % 60)}:${pad(n % 60)}` : `${pad(Math.floor(n / 60))}:${pad(n % 60)}`; },
  start(sec) { s = { end: Date.now() + sec * 1000, total: sec, left: null }; save(); },
  pause() { if (s) { s = s.left != null ? { end: Date.now() + s.left * 1000, total: s.total, left: null } : { ...s, left: this.left }; save(); } },
  stop() { s = null; save(); },
};
setInterval(() => {
  if (s && s.left == null && Date.now() >= s.end) { s = null; save(); beep(); emit('timer-end'); }
}, 250);
