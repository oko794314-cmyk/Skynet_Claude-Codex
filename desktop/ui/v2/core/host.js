// The one place that talks to the computer. Inside the app it calls the Skynet core;
// in a plain browser `host.real` stays false and tabs show a sample or say what needs the laptop.
import { emit } from './lib.js';

const tauri = window.__TAURI__?.core;
let base = '', token = '';

async function find() {
  if (tauri) { const i = await tauri.invoke('backend_info'); if (i.error) throw new Error(i.error); return [i.url, i.token]; }
  const h = new URLSearchParams(location.hash.slice(1));
  if (h.get('skapi') && h.get('sktoken')) {
    sessionStorage.setItem('skynet.served', JSON.stringify({ url: h.get('skapi'), token: h.get('sktoken') }));
    history.replaceState(null, '', location.pathname + location.search);
  }
  const s = JSON.parse(sessionStorage.getItem('skynet.served') || 'null');
  return s ? [s.url, s.token] : null;
}

export async function api(path, method = 'GET', body) {
  const r = await fetch(base + path, {
    method, headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!r.ok) {
    const j = await r.json().catch(() => null);
    throw new Error(j?.detail?.message || j?.error?.message || `Помилка ядра ${r.status}`);
  }
  return r.status === 204 ? null : r.json();
}
export async function apiBlob(path) {
  const r = await fetch(base + path, { headers: { Authorization: `Bearer ${token}` } });
  if (!r.ok) throw new Error(String(r.status));
  return URL.createObjectURL(await r.blob());
}

export const host = { real: false };
(async () => {
  let at = null;
  try { at = await find(); } catch { return; }
  if (!at) return;
  [base, token] = at;
  for (let i = 0; i < 40; i++) { // the core needs a few seconds to start
    try { if ((await fetch(`${base}/health`, { headers: { Authorization: `Bearer ${token}` } })).ok) { host.real = true; emit('host'); return; } } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 500));
  }
})();

/** Server-sent events of a run; calls fn(kind, data) until the run ends. */
export async function stream(path, signal, fn) {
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
  const r = await fetch(`${base}/attachments/upload?name=${encodeURIComponent(file.name)}`, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: file });
  if (!r.ok) throw new Error(`Файл «${file.name}» не завантажився`);
  return r.json();
}
