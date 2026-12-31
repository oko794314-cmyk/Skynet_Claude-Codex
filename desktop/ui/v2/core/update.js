// A newer version of the app: the core looks at the releases, this shows it and follows the download.
import { emit, toast, sheet, esc, icon, store } from './lib.js';
import { api, host } from './host.js';
import { say } from './shell.js';
import { flush } from './sync.js';

export const update = { version: '', latest: '', notes: '', size: 0, stage: 'idle', percent: 0, error: '', can_install: false };
/** «1.0.0» reads as «1.0». */
export const short = (v) => String(v || '').replace(/^(\d+\.\d+)\.0$/, '$1');

export async function check(fresh = false) {
  if (!host.real || host.phone) return update; // the phone app updates itself
  try { Object.assign(update, await api(`/update${fresh ? '?fresh=true' : ''}`)); } catch (e) { update.error = e.message; }
  emit('update', update);
  greet();
  watch();
  return update;
}

// a new version downloads by itself: say once when it is here
let again = 0, told = '', pressed = false;
function watch() {
  clearTimeout(again);
  if (pressed) return;
  if (update.stage === 'downloading') again = setTimeout(() => check(), 10000);
  else if (update.stage === 'ready' && told !== update.latest) {
    told = update.latest; offer(); // the notice says what to press
    // and the island says it too: the window may be hidden
    say({ icon: 'download', text: `Вийшла нова версія ${short(update.latest)}`, keep: true, always: true, actions: [{ label: 'Оновити', run: install, main: true }, { label: 'Пізніше', run: () => {} }] });
  }
}
/** The first look after an update: greet and say what is new. */
function greet() {
  const got = store.get('upd-notes', null);
  if (!got || got.version !== update.version) return;
  store.set('upd-notes', null);
  sheet(`Привіт! Скайнет оновився до ${short(got.version)}`, (b, close) => {
    const what = lines(got.notes);
    b.innerHTML = `${what.length ? `<p><b>Що нового</b></p><ul>${what.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>` : '<p class="muted">Усе твоє лишилося на місці.</p>'}<button type="button" class="btn main">${icon('check', 16)}<span>Добре</span></button>`;
    b.querySelector('button').onclick = close;
  });
}

/** «Що нового»: the text of the release, line by line, without the marks of Markdown. */
export const lines = (notes) => String(notes || '').split('\n').map((l) => l.replace(/^\s*(#{1,6}|[-*•])\s*/, '').replace(/\*\*|`/g, '').trim()).filter(Boolean).filter((l) => l.toLowerCase() !== 'що нового').slice(0, 20);

/** Says what the new version brings, and only the person's press starts it. */
export function offer() {
  if (!update.latest) return;
  if (update.stage === 'installing') return;
  sheet(`Оновлення ${short(update.latest)}`, (b, close) => {
    const what = lines(update.notes);
    b.innerHTML = `${what.length ? `<p><b>Що нового</b></p><ul>${what.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>` : ''}<p class="muted">${update.stage === 'ready' ? 'Уже завантажено. ' : update.size ? `${Math.round(update.size / 1048576)} МБ. ` : ''}Натисни «Оновити»: відкриється встановлювач і покаже, як іде оновлення. Потім Skynet відкриється сам, усе твоє лишиться.</p><button type="button" class="btn main">${icon('download', 16)}<span>Оновити</span></button>`;
    b.querySelector('button').onclick = () => { close(); install(); };
  });
}

export async function install() {
  pressed = true;
  clearTimeout(again);
  store.set('upd-notes', { version: update.latest, notes: update.notes });
  await flush();
  try { Object.assign(update, await api('/update/install', 'POST')); } catch (e) { pressed = false; return toast(e.message); }
  while (update.stage === 'downloading') {
    say({ icon: 'download', text: `Качаю оновлення: ${update.percent}%`, keep: true, always: true });
    await new Promise((r) => setTimeout(r, 1000));
    await check();
  }
  if (update.stage === 'installing') say({ icon: 'download', text: 'Встановлюю. Skynet перезапуститься', keep: true, always: true });
  else { pressed = false; say({ icon: 'download', text: update.error || 'Оновлення не вийшло', always: true }); }
}
