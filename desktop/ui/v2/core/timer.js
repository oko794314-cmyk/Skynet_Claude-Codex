// One timer for the whole app; it survives a restart because the end time is stored.
import { store, emit, pad } from './lib.js';
import { api, host } from './host.js';

let s = store.get('timer', null); // {end, total, left (when paused)}
let ctx;
const save = () => { store.set('timer', s); emit('timer'); };

/** The sound of a message: sounds/notify.wav. On a computer the core plays it, because a page nobody has clicked yet may not. */
export async function beep() {
  try { if (host.real && !host.phone && (await api('/alarms/chime', 'POST')).ok) return; } catch { /* then this page plays it */ }
  try { await new Audio(new URL('../sounds/notify.wav', import.meta.url)).play(); } catch { plain(); }
}
function plain() {
  try {
    ctx ||= new AudioContext();
    [0, 0.22, 0.44].forEach((t, i) => {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.value = [660, 880, 1175][i];
      g.gain.setValueAtTime(0.0001, ctx.currentTime + t);
      g.gain.exponentialRampToValueAtTime(0.6, ctx.currentTime + t + 0.02);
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
