// Volume and screen warmth. In the app they change Windows itself; in a browser, this page only.
import { $, store, emit, on, toast } from './lib.js';
import { host, api } from './host.js';
import { music } from './music.js';

const state = { volume: store.get('volume', 60), warmth: store.get('warmth', 0) };
let wait;
function push(kind, v) { // sliders fire often: only the last value goes to the core
  clearTimeout(wait);
  wait = setTimeout(() => (kind === 'volume' ? api('/system/volume', 'PUT', { level: v / 100 }) : api('/system/warmth', 'PUT', { percent: v })).catch((e) => toast(e.message)), 80);
}
export const levels = {
  get: (k) => state[k],
  set(k, v) {
    state[k] = Math.round(v); store.set(k, state[k]);
    if (host.real) push(k, state[k]);
    else if (k === 'volume') music.setVolume(state[k]);
    else $('#warm').style.opacity = state[k] / 260;
    emit('levels');
    emit('shape', k === 'volume' ? { icon: 'volume', label: `Гучність ${state[k]}`, value: state[k] } : { icon: 'sun', label: `Тепло ${state[k]}`, value: state[k] });
  },
};
$('#warm').style.opacity = state.warmth / 260;
on('host', async () => {
  $('#warm').style.opacity = 0;
  try { state.volume = Math.round((await api('/system/volume')).level * 100); state.warmth = (await api('/system/warmth')).percent; emit('levels'); } catch { /* keep the stored values */ }
});

/** «Завжди так увечері»: once a day, from the chosen time, the chosen levels come back by themselves. */
const past = (at) => { const d = new Date(), [h, m] = at.split(':'); return d.getHours() * 60 + d.getMinutes() >= +h * 60 + +m; };
export const evening = {
  get: () => store.get('evening', null),
  get at() { return store.get('evening-at', '19:00'); },
  /** Another time. If it is still ahead today, it happens today. */
  setAt(at) { store.set('evening-at', at || '19:00'); this.set(this.get()); },
  set(v) { store.set('evening', v && { volume: v.volume, warmth: v.warmth, last: past(this.at) ? new Date().toDateString() : '' }); emit('evening-rule'); },
  check() {
    const e = this.get(), today = new Date().toDateString();
    if (!e || e.last === today || !past(this.at)) return;
    store.set('evening', { ...e, last: today });
    for (const k of ['volume', 'warmth']) if (e[k] != null) levels.set(k, e[k]);
    emit('evening');
  },
};
setInterval(() => evening.check(), 30e3);
setTimeout(() => evening.check(), 3000);
