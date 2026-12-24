// New versions of the app: GitHub Releases say what is the latest, Android downloads the file, checks it and opens its installer.
import { $$, esc, icon, on, emit, toast } from '../core/lib.js';
import { btn } from '../core/page.js';
import { http, native } from './native.js';

const LATEST = 'https://api.github.com/repos/oko794314-cmyk/Skynet_Claude-Codex/releases/latest', DAY = 6 * 36e5;
export const update = { version: '', next: null, part: null, at: 0 };

export const newer = (a, b) => { const [x, y] = [a, b].map((v) => v.replace(/^v/, '').split('.').map(Number)); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); return false; };
export const nice = (v) => v.replace(/^v/, '').replace(/^(\d+\.\d+)\.0$/, '$1');
export async function check() {
  update.version ||= (await native('device')).version;
  const r = await http(LATEST, { headers: { Accept: 'application/vnd.github+json' } });
  if (r.status === 404) { update.at = Date.now(); return; } // nothing has been released yet
  if (!r.ok) throw new Error('Не вдалося дізнатися про нову версію. Спробуй пізніше');
  const d = r.json(), file = d.assets?.find((a) => a.name === 'Skynet.apk'), sum = file?.digest?.match(/^sha256:([0-9a-f]{64})$/)?.[1];
  update.at = Date.now();
  update.next = /^v\d+\.\d+\.\d+$/.test(d.tag_name) && sum && newer(d.tag_name, update.version) ? { version: d.tag_name, url: file.browser_download_url, sum, size: file.size } : null;
  emit('update');
}
export async function install() {
  if (!update.next || update.part !== null) return;
  update.part = 0; emit('update');
  try { await native('update', { url: update.next.url, sum: update.next.sum }, (p) => { update.part = p; emit('update'); }); }
  catch (e) { toast(e.message); }
  update.part = null; emit('update');
}
/** Looks for a new version when the app is opened, not more often than four times a day. */
export function watchUpdates() {
  const look = () => { if (!document.hidden && Date.now() - update.at > DAY) check().catch(() => { update.at = Date.now() - DAY + 6e5; }); };
  look(); document.addEventListener('visibilitychange', look);
  document.addEventListener('click', (e) => {
    const what = e.target.closest('[data-up]')?.dataset.up;
    if (what === 'go') install();
    else if (what === 'look') check().then(() => { if (!update.next) toast('У тебе найновіша версія'); }, (x) => toast(x.message));
  });
  on('update', () => $$('[data-upd]').forEach((b) => { b.outerHTML = b.dataset.upd === 'badge' ? badge() : line(); }));
}
const percent = () => Math.round(update.part * 100);
export const badge = () => (update.next ? `<button type="button" class="round up" data-upd="badge" data-up="go" aria-label="Оновити до ${esc(nice(update.next.version))}">${update.part === null ? icon('download', 20) : `<small>${percent()}%</small>`}</button>` : '<span data-upd="badge" hidden></span>');
export const line = () => `<div class="set" data-upd="line" data-words="версія оновлення"><span><b>Версія ${esc(nice(update.version))}</b><small>${update.part !== null ? `Завантажую, ${percent()}%` : update.next ? `Є нова: ${esc(nice(update.next.version))}, ${Math.round(update.next.size / 1e6)} МБ` : 'Нові версії приходять самі'}</small></span>${update.next ? btn('Оновити', 'download', 'data-up="go"', true) : btn('Перевірити', 'rotate-ccw', 'data-up="look"')}</div>`;
export async function about() { update.version ||= (await native('device')).version; return line(); }
