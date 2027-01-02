// A message nobody misses. While Skynet is on the screen it slides in from the top with the mascot, one large line and the colour of
// its meaning; when the person is in another app, Android shows it as its own notification.
import { native } from './native.js';

/* the interface is loaded after this file (core.js), so its parts are taken only when they are needed */
const ui = () => Promise.all([import('../core/lib.js'), import('../core/page.js'), import('../core/shell.js')]);

const LOOK = { done: ['check', 'Готово'], ask: ['circle-help', 'Питаю'], remind: ['bell', 'Нагадую'], pc: ['monitor', 'Готово'], bad: ['triangle-alert', 'Увага'], new: ['download', 'Оновлення'] };
const here = (tab) => tab && document.querySelector('#main')?.classList.contains(`t-${tab}`) && !document.querySelector('dialog[open]');
let box = null, timer = 0;
const hide = () => { clearTimeout(timer); const old = box; box = null; if (!old) return; old.classList.add('out'); setTimeout(() => old.remove(), 320); };

/** {id, kind, title, text, tab, action: [label, fn]}. The same id replaces the former one. A section the person is looking at speaks for itself. */
export async function notice({ id = 'skynet', kind = 'done', title, text = '', tab = '', action = null }) {
  title = String(title).slice(0, 120); text = String(text).slice(0, 400);
  if (document.hidden) { native('notify', { id, kind, title, text, tab }).catch(() => {}); return; }
  if (here(tab)) return;
  const [{ $, esc, icon }, { mascot }, { openTab }] = await ui();
  hide();
  const [ic, word] = LOOK[kind] || LOOK.done, el = box = document.createElement('div');
  el.className = `hey hey-${kind}`; el.setAttribute('role', kind === 'ask' ? 'alert' : 'status');
  const main = title === word ? text : title, more = title === word ? '' : text;
  el.innerHTML = `<span class="hey-pet">${mascot(118)}</span><div class="hey-card"><button type="button" class="hey-body"><i>${icon(ic, 24, 2.4)}</i><span><b>${word}</b><em>${esc(main)}</em>${more ? `<small>${esc(more)}</small>` : ''}</span></button>${action || kind === 'ask' ? `<div><button type="button" class="hey-do">${esc(action?.[0] || 'Відповісти')}</button><button type="button" class="hey-no">Потім</button></div>` : ''}</div>`;
  document.body.append(el);
  native('buzz', { short: kind !== 'ask' && kind !== 'remind' }).catch(() => {});
  $('.hey-body', el).onclick = () => { if (moved) return; hide(); if (tab) openTab(tab); };
  const act = $('.hey-do', el); if (act) { act.onclick = () => { hide(); if (action) action[1](); else if (tab) openTab(tab); }; $('.hey-no', el).onclick = hide; }
  let from = null, moved = false;
  el.onpointerdown = (e) => { from = e.clientY; moved = false; };
  el.onpointermove = (e) => { if (from === null) return; const d = Math.min(0, e.clientY - from); if (d < -6) moved = true; el.style.translate = `0 ${d}px`; if (d < -46) { from = null; hide(); } };
  el.onpointerup = el.onpointercancel = () => { from = null; if (el === box) el.style.translate = ''; };
  timer = setTimeout(hide, ['ask', 'remind', 'new'].includes(kind) ? 14000 : 8000);
  // the person got to that section some other way: the question is in front of them already
  const watch = setInterval(() => { if (el !== box) clearInterval(watch); else if (here(tab)) { clearInterval(watch); hide(); } }, 300);
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) native('notify', { clear: true }).catch(() => {}); });

let now = '';
/** While a long task goes on, Android keeps the app awake and shows what it is doing. An empty text ends it. */
export function busy(text) { if (text === now) return; now = text; native('busy', { text }).catch(() => {}); }
