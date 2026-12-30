// What every part of the island shares: the state, the way to the core and to the app's window, small helpers.
import { ICONS } from '../v2/core/icons.js';
import { sample } from './sample.js';

export const $ = (q, r = document) => r.querySelector(q);
export const $$ = (q, r = document) => [...r.querySelectorAll(q)];
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const pad = (n) => String(n).padStart(2, '0');
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const MORE = { // drawn here: the app's own set does not have them
  wifi: '<path d="M2.500 9a14 14 0 0 1 19 0M5.700 12.700a9.200 9.200 0 0 1 12.600 0M8.900 16.300a4.500 4.500 0 0 1 6.200 0"/><path d="M12 19.800h.01"/>',
  bluetooth: '<path d="m6.500 7 11 10L12 21.500v-19L17.500 7l-11 10"/>',
  lock: '<rect x="4.500" y="10.500" width="15" height="10" rx="2.500"/><path d="M8 10.500V7a4 4 0 0 1 8 0v3.500"/>',
  power: '<path d="M12 3v9"/><path d="M6.400 6.600a8 8 0 1 0 11.200 0"/>',
  pinit: '<path d="M12 16.500V22M8 3h8l-1 6.500 3 3.500v2.500H6V13l3-3.500z"/>',
  area: '<path d="M4 8V5.500A1.500 1.500 0 0 1 5.500 4H8M16 4h2.500A1.500 1.500 0 0 1 20 5.500V8M20 16v2.500a1.500 1.500 0 0 1-1.500 1.500H16M8 20H5.500A1.500 1.500 0 0 1 4 18.500V16"/><path d="M12 9v6M9 12h6"/>',
  pipette: '<path d="m3 21 1-4L13 8l3 3-9 9z"/><path d="m11.500 6.500 6 6M14.500 8.500l2.700-2.700a2.100 2.100 0 0 0-3-3L11.500 5.500"/>',
  tray: '<path d="M3.500 13.500 6 5.500h12l2.500 8v5a1.500 1.500 0 0 1-1.500 1.500H5a1.500 1.500 0 0 1-1.500-1.500z"/><path d="M3.500 13.500H8l1.500 2.500h5l1.500-2.500h4.500"/>',
  letters: '<path d="M5 7V5h14v2M12 5v14M9 19h6"/>',
  drop: '<path d="M12 3c4 5 6 8 6 11a6 6 0 0 1-12 0c0-3 2-6 6-11z"/>',
  eraser: '<path d="m4 15 9-9a2 2 0 0 1 3 0l4 4a2 2 0 0 1 0 3l-7 7H8z"/><path d="m9 10 7 7M8 20h12"/>',
  film: '<rect x="3" y="6" width="13" height="12" rx="3"/><path d="m16 11 5-3v8l-5-3z"/>',
  restart: '<path d="M20 12a8 8 0 1 1-2.500-5.800L20 8.500"/><path d="M20 3.500v5h-5"/>',
  shieldo: '<path d="M12 3 5 6v5.500c0 4.500 3 7.500 7 9.500 4-2 7-5 7-9.500V6z"/>',
  contrast: '<circle cx="12" cy="12" r="8.500"/><path d="M12 3.500a8.500 8.500 0 0 1 0 17z" fill="currentColor"/>',
  prev: '<path d="M7 5.500v13M19 5.500 9.500 12l9.500 6.500z" fill="currentColor"/>', next: '<path d="M17 5.500v13M5 5.500 14.500 12 5 18.500z" fill="currentColor"/>',
  playf: '<path d="M7.500 4.500 19 12 7.500 19.500z" fill="currentColor"/>', pausef: '<path d="M8.500 5v14M15.500 5v14" stroke-width="4"/>', stopf: '<rect x="6.500" y="6.500" width="11" height="11" rx="2.500" fill="currentColor"/>',
};
export const icon = (name, size = 18, width = 1.8) => `<svg class="ic" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${MORE[name] || ICONS[name] || ''}</svg>`;

const host = () => { try { return parent !== window ? parent : null; } catch { return null; } };
const B = () => { try { return host()?.SkBackend; } catch { return null; } };
export const isReal = () => !!B() && B().real !== false;
/** The core; without one (a page in a browser) the sample answers. */
export async function api(path, method = 'GET', body) {
  if (!isReal()) {
    if (B() && path.startsWith('/tasks')) return B().api(path, { method, ...(body ? { body: JSON.stringify(body) } : {}) });
    return sample(path, method, body);
  }
  return B().api(path, { method, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
}
export const raw = (path, opts) => (isReal() ? B().raw(path, opts) : Promise.reject(new Error('Це працює в додатку на комп’ютері')));
/** Raw bytes there and an answer back, with the reason in words when it did not work. */
export async function put(path, blob) {
  const r = await raw(path, { method: 'POST', body: blob, headers: { 'Content-Type': blob.type || 'application/octet-stream' } }), j = await r.json().catch(() => null);
  if (!r.ok) throw new Error(j?.detail?.message || j?.error?.message || `Помилка ядра ${r.status}`);
  return j;
}
/** Server-sent events: fn(kind, data) until the stream ends. */
export async function stream(path, signal, fn) {
  const r = await raw(path, { signal }); if (!r.ok) throw new Error(`Помилка ядра ${r.status}`);
  const read = r.body.getReader(), dec = new TextDecoder(); let buf = '';
  for (;;) {
    const { done, value } = await read.read(); if (done) return;
    buf += dec.decode(value, { stream: true });
    for (let i; (i = buf.indexOf('\n\n')) >= 0; buf = buf.slice(i + 2)) {
      const part = buf.slice(0, i), data = /^data: (.*)$/m.exec(part), kind = /^event: (.*)$/m.exec(part);
      if (data) fn(kind?.[1] || '', JSON.parse(data[1]));
    }
  }
}
export const tell = (msg) => host()?.postMessage(msg, location.origin === 'null' ? '*' : location.origin);
/** A choice of the person: the app's window keeps it with the other settings. */
export function choose(key, value) { S.look[key] = value; tell({ type: 'isle-set', key, value }); fire('look'); }

export const S = {
  look: { clock: true, weather: true, battery: true, seconds: false, liquid: true, face: 'sky', eyes: true, size: 'normal', color: 'app', full: true, tab: 'home',
    home: { blocks: ['player', 'clips', 'volume', 'apps'], tiles: ['area', 'screen', 'read', 'pick', 'plain', 'rec', 'zone', 'dictate'] } },
  tint: null, media: null, act: null, tasks: [], weather: null, ask: null, apps: [], events: [], rec: null, load: null, unseen: 0, battery: null, model: '', persona: '',
  open: false, pinned: false, tab: 'home',
};
const subs = {};
export const on = (name, fn) => { (subs[name] ||= new Set()).add(fn); return () => subs[name].delete(fn); };
export const fire = (name, d) => subs[name]?.forEach((f) => f(d));

/** A short message over the pill; see isle.js. */
export const note = (n) => fire('note', n);
export const oops = (e) => note({ mood: 'ask', title: 'Не вийшло', sub: e?.message || String(e), tone: '#e8836f', ms: 4200 });
export const run = (p, ok) => Promise.resolve(p).then((r) => { if (ok) ok(r); return r; }).catch(oops);

export const size = (b) => (b > 1e9 ? `${(b / 1e9).toFixed(1)} ГБ` : b > 1e6 ? `${(b / 1e6).toFixed(1)} МБ` : `${Math.max(1, Math.round(b / 1e3))} КБ`);
export const mmss = (s) => `${Math.floor(s / 60)}:${pad(Math.floor(s) % 60)}`;
export const ago = (t) => { const m = Math.round((Date.now() - t) / 6e4); return m < 1 ? 'щойно' : m < 60 ? `${m} хв` : m < 1440 ? `${Math.floor(m / 60)} год` : `${Math.floor(m / 1440)} дн`; };
/** Numbers that run up to their value when the tab opens: <b data-n="18">. */
export function count(root) {
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches, t0 = performance.now();
  const list = $$('[data-n]', root).map((el) => [el, +el.dataset.n, +(el.dataset.d || 0)]);
  const step = (t) => { const p = calm ? 1 : Math.min(1, (t - t0) / 800), e = 1 - (1 - p) ** 4; list.forEach(([el, n, d]) => { el.textContent = (n * e).toFixed(d); }); if (p < 1 && root.isConnected) requestAnimationFrame(step); };
  step(t0);
}
