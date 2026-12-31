// A newer version of the app: the core looks at the releases, this shows it and follows the download.
import { emit, toast, sheet, esc, icon } from './lib.js';
import { api, host } from './host.js';
import { say } from './shell.js';

export const update = { version: '', latest: '', notes: '', size: 0, stage: 'idle', percent: 0, error: '', can_install: false };
/** «1.0.0» reads as «1.0». */
export const short = (v) => String(v || '').replace(/^(\d+\.\d+)\.0$/, '$1');

export async function check(fresh = false) {
  if (!host.real || host.phone) return update; // the phone app updates itself
  try { Object.assign(update, await api(`/update${fresh ? '?fresh=true' : ''}`)); } catch (e) { update.error = e.message; }
  emit('update', update);
  watch();
  return update;
}

// a new version downloads by itself: say once when it is here
let again = 0, told = '', pressed = false;
function watch() {
  clearTimeout(again);
  if (pressed) return;
  if (update.stage === 'downloading') again = setTimeout(() => check(), 10000);
  else if (update.stage === 'ready' && told !== update.latest) { told = update.latest; say({ icon: 'download', text: `Оновлення ${short(update.latest)} завантажене`, always: true }); }
}

/** «Що нового»: the text of the release, line by line, without the marks of Markdown. */
export const lines = (notes) => String(notes || '').split('\n').map((l) => l.replace(/^\s*(#{1,6}|[-*•])\s*/, '').replace(/\*\*|`/g, '').trim()).filter(Boolean).filter((l) => l.toLowerCase() !== 'що нового').slice(0, 20);

/** Says what the new version brings, and only the person's press starts it. */
export function offer() {
  if (!update.latest) return;
  if (update.stage === 'installing') return;
  sheet(`Оновлення ${short(update.latest)}`, (b, close) => {
    const what = lines(update.notes);
    b.innerHTML = `${what.length ? `<p><b>Що нового</b></p><ul>${what.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>` : ''}<p class="muted">${update.stage === 'ready' ? 'Уже завантажено. ' : update.size ? `${Math.round(update.size / 1048576)} МБ. ` : ''}Skynet сам перезапуститься, усе твоє лишиться.</p><button type="button" class="btn main">${icon('download', 16)}<span>Оновити</span></button>`;
    b.querySelector('button').onclick = () => { close(); install(); };
  });
}

export async function install() {
  pressed = true;
  clearTimeout(again);
  try { Object.assign(update, await api('/update/install', 'POST')); } catch (e) { pressed = false; return toast(e.message); }
  while (update.stage === 'downloading') {
    say({ icon: 'download', text: `Качаю оновлення: ${update.percent}%`, keep: true, always: true });
    await new Promise((r) => setTimeout(r, 1000));
    await check();
  }
  if (update.stage === 'installing') say({ icon: 'download', text: 'Встановлюю. Skynet перезапуститься', keep: true, always: true });
  else { pressed = false; say({ icon: 'download', text: update.error || 'Оновлення не вийшло', always: true }); }
}
