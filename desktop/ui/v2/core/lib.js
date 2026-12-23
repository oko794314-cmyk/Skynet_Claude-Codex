// Small helpers shared by every tab: DOM, storage, events, toasts, dialogs.
import { ICONS } from './icons.js';

export const $ = (q, r = document) => r.querySelector(q);
export const $$ = (q, r = document) => [...r.querySelectorAll(q)];
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const pad = (n) => String(n).padStart(2, '0');
export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const icon = (name, size = 20, width = 1.75) =>
  `<svg class="ic" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ''}</svg>`;
export const calm = () => /motion-(off|less)/.test(document.body.className) || matchMedia('(prefers-reduced-motion: reduce)').matches;
export const dayKey = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
/** Ukrainian plural: plural(5, 'день', 'дні', 'днів') */
export const plural = (n, one, few, many) => {
  const a = Math.abs(n) % 100, b = a % 10;
  return a > 10 && a < 20 ? many : b === 1 ? one : b > 1 && b < 5 ? few : many;
};

const PREFIX = 'sk2.';
export const store = {
  get(key, fallback) {
    try { return JSON.parse(localStorage.getItem(PREFIX + key)) ?? fallback; } catch { return fallback; }
  },
  /** Returns false when the browser refused (storage full or blocked), so the caller can tell the person. */
  set(key, value) {
    try { localStorage.setItem(PREFIX + key, JSON.stringify(value)); } catch { return false; }
    store.onwrite?.(key); // the app copies it into the core's database (core/sync.js)
    return true;
  },
};

const bus = new EventTarget();
export const emit = (name, detail) => bus.dispatchEvent(new CustomEvent(name, { detail }));
export const on = (name, fn) => {
  const h = (e) => fn(e.detail);
  bus.addEventListener(name, h);
  return () => bus.removeEventListener(name, h);
};

export function toast(text, action) {
  const box = $('#toasts');
  while (box.children.length > 1) box.firstChild.remove();
  const t = document.createElement('div');
  t.className = 'toast';
  t.innerHTML = `<span>${esc(text)}</span>${action ? `<button type="button">${esc(action.label)}</button>` : ''}`;
  if (action) t.querySelector('button').onclick = () => { action.run(); t.remove(); };
  box.append(t);
  setTimeout(() => t.classList.add('out'), action ? 6000 : 3600);
  setTimeout(() => t.remove(), action ? 6300 : 3900);
}

/** Modal sheet. `build(body, close)` fills it; it closes on Esc, on the backdrop and on the button. */
export function sheet(title, build) {
  const d = document.createElement('dialog');
  d.className = 'sheet';
  d.innerHTML = `<header><h2>${esc(title)}</h2><button type="button" class="round" aria-label="Закрити">${icon('x', 20, 2)}</button></header><div class="body"></div>`;
  document.body.append(d);
  const close = () => d.close();
  d.addEventListener('close', () => d.remove());
  d.addEventListener('pointerdown', (e) => { if (e.target === d) close(); });
  $('header button', d).onclick = close;
  build($('.body', d), close);
  d.showModal();
  return close;
}

/** Image file -> small JPEG data URL, so it fits in storage. */
export async function shrinkImage(file, max) {
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * k);
  c.height = Math.round(bmp.height * k);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.82);
}
