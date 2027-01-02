// The one place that talks to the computer. Inside the app it calls the Skynet core;
// in a plain browser `host.real` stays false and tabs show a sample or say what needs the laptop.
import { emit } from './lib.js';

const tauri = window.__TAURI__?.core;
const phone = globalThis.skynetPhone; // the Android app carries its own small core inside the page (mobile/web/phone/core.js)
let base = '', token = '';

async function find() {
  const h = new URLSearchParams(location.hash.slice(1));
  if (h.get('skapi') && h.get('sktoken')) {
    sessionStorage.setItem('skynet.served', JSON.stringify({ url: h.get('skapi'), token: h.get('sktoken') }));
    history.replaceState(null, '', location.pathname + location.search);
  }
  const s = JSON.parse(sessionStorage.getItem('skynet.served') || 'null');
  if (s) return [s.url, s.token];
  if (!tauri) return null;
  // the page built into the program: the shell moves the window to the core's own page in a moment
  const i = await tauri.invoke('backend_info');
  if (i.error) throw new Error(i.error);
  await new Promise((r) => setTimeout(r, 25000));
  throw new Error('ядро не відповідає. Закрий Скайнета і відкрий ще раз');
}

export async function api(path, method = 'GET', body) {
  if (phone) return phone.api(path, method, body);
  const r = await fetch(base + path, {
    method, headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!r.ok) {
    const j = await r.json().catch(() => null), d = j?.detail || j?.error || {};
    throw Object.assign(new Error(d.message || `Помилка ядра ${r.status}`), d, { status: r.status });
  }
  return r.status === 204 ? null : r.json();
}
export async function apiBlob(path) {
  if (phone) return phone.blob(path);
  const r = await fetch(base + path, { headers: { Authorization: `Bearer ${token}` } });
  if (!r.ok) throw new Error(String(r.status));
  return URL.createObjectURL(await r.blob());
}

/** `real`: there is a core behind this window. `phone`: it is the Android app. */
export const host = { real: false, phone: !!phone };
/** True when this window has a core behind it. Inside the app a core that does not answer is an error. */
export async function connect() {
  if (phone) { await phone.start(); return (host.real = true); }
  const at = await find();
  if (!at) return false;
  [base, token] = at;
  for (let i = 0; i < 80; i++) { // the core needs a few seconds to start
    try { if ((await fetch(`${base}/health`, { headers: { Authorization: `Bearer ${token}` } })).ok) { host.real = true; return true; } } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error('ядро не відповідає. Закрий Скайнета і відкрий ще раз');
}
/** Tells the tabs, once they exist, to fetch what lives in the core. */
export const ready = () => { if (host.real) emit('host'); };
/** A last write while the window is closing. */
export const beacon = (path, method, body) => phone ? phone.api(path, method, body) : fetch(base + path, {
  method, keepalive: true, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
});
export const coreUrl = (path) => base + path;
/** The bare answer of the core, for whoever reads streams and files by themselves (the island). */
export const raw = (path, o = {}) => fetch(base + path, { ...o, headers: { Authorization: `Bearer ${token}`, ...(typeof o.body === 'string' ? { 'Content-Type': 'application/json' } : {}), ...(o.headers || {}) } });
/** A live line to the core. A browser's WebSocket cannot send headers, so the token goes first. */
export function socket(path) {
  const ws = new WebSocket(new URL(base + path, location.href).href.replace(/^http/, 'ws'));
  ws.addEventListener('open', () => ws.send(JSON.stringify({ token })));
  return ws;
}
export async function post(path, body, type, signal) { // raw bytes: sound for speech recognition
  const r = await fetch(base + path, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': type }, body, signal });
  if (!r.ok) { const j = await r.json().catch(() => null); throw new Error(j?.detail?.message || `Помилка ядра ${r.status}`); }
  return r;
}

/** Server-sent events of a run; calls fn(kind, data) until the run ends. */
export async function stream(path, signal, fn) {
  if (phone) return phone.stream(path, signal, fn);
  const r = await fetch(base + path, { headers: { Authorization: `Bearer ${token}` }, signal });
  if (!r.ok) throw new Error(`Помилка ядра ${r.status}`);
  const reader = r.body.pipeThrough(new TextDecoderStream()).getReader();
  let buf = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) return;
    buf += value;
    let at;
    while ((at = buf.indexOf('\n\n')) >= 0) {
      const block = buf.slice(0, at); buf = buf.slice(at + 2);
      const kind = block.match(/^event: (.*)$/m)?.[1], data = block.match(/^data: (.*)$/m)?.[1];
      if (kind) fn(kind, JSON.parse(data || '{}'));
    }
  }
}
export async function upload(file) {
  if (phone) return phone.upload(file);
  const r = await fetch(`${base}/attachments/upload?name=${encodeURIComponent(file.name)}`, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: file });
  if (!r.ok) throw new Error(`Файл «${file.name}» не завантажився`);
  return r.json();
}
