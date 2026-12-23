// The app's own right-click menu. The browser's one (Back, Reload, Save as, Print) never shows,
// and the keys and mouse buttons that would leave or reload the page do nothing.
import { icon, esc, toast } from './lib.js';
import { openTab } from './shell.js';
import { openSearch } from '../tabs/search.js';

let box = null, away = null;
function close() {
  if (!box) return;
  const b = box; box = null;
  away.abort();
  b.classList.add('out'); setTimeout(() => b.remove(), 140);
}

const field = (t) => t.closest('input:not([type=range]):not([type=checkbox]):not([type=file]),textarea,[contenteditable=true]');
async function paste(el) {
  try {
    const text = await navigator.clipboard.readText();
    el.focus();
    if (!document.execCommand('insertText', false, text)) throw new Error();
  } catch { toast('Натисни Ctrl+V'); }
}

function items(t) {
  const el = field(t), sel = String(getSelection()).trim();
  if (el) {
    const chosen = el.selectionStart !== el.selectionEnd || sel;
    return [
      chosen && ['scissors', 'Вирізати', () => { el.focus(); document.execCommand('cut'); }],
      chosen && ['copy', 'Копіювати', () => { el.focus(); document.execCommand('copy'); }],
      ['clipboard', 'Вставити', () => paste(el)],
      ['check', 'Виділити все', () => { el.focus(); el.select ? el.select() : document.execCommand('selectAll'); }],
    ].filter(Boolean);
  }
  return [
    sel && ['copy', 'Копіювати', () => navigator.clipboard.writeText(sel).catch(() => toast('Натисни Ctrl+C'))],
    ['search', 'Знайти', () => openSearch(), 'Ctrl K'],
    ['house', 'Головна', () => openTab('home')],
    ['message-square', 'Чат', () => openTab('chat')],
    ['notebook-text', 'Нотатки', () => openTab('notes')],
    ['settings', 'Налаштування', () => openTab('settings')],
  ].filter(Boolean);
}

addEventListener('contextmenu', (e) => {
  if (e.defaultPrevented || globalThis.skynetPhone) return; // this spot has a menu of its own; Android shows its own too
  e.preventDefault();
  close();
  const list = items(e.target), host = e.target.closest('dialog') || document.body; // a modal sheet covers the rest
  box = document.createElement('div');
  box.className = 'ctx'; box.setAttribute('role', 'menu');
  box.innerHTML = list.map(([i, name, , key], n) => `<button type="button" role="menuitem" data-n="${n}" style="--i:${n}">${icon(i, 17)}<span>${esc(name)}</span>${key ? `<kbd>${key}</kbd>` : ''}</button>`).join('');
  host.append(box);
  const zoom = Number(document.documentElement.style.zoom) || 1, w = box.offsetWidth, h = box.offsetHeight;
  box.style.left = `${Math.max(6, Math.min(e.clientX / zoom, innerWidth / zoom - w - 8))}px`;
  box.style.top = `${Math.max(6, Math.min(e.clientY / zoom, innerHeight / zoom - h - 8))}px`;
  box.onpointerdown = (ev) => ev.preventDefault(); // the field keeps its selection
  box.onclick = (ev) => { const b = ev.target.closest('[data-n]'); if (!b) return; close(); list[b.dataset.n][2](); };
  away = new AbortController();
  const o = { capture: true, signal: away.signal };
  addEventListener('pointerdown', (ev) => { if (!box?.contains(ev.target)) close(); }, o);
  addEventListener('keydown', (ev) => { if (ev.key === 'Escape') { ev.preventDefault(); close(); } }, o);
  addEventListener('blur', close, o);
  addEventListener('wheel', close, o);
});

addEventListener('keydown', (e) => {
  const k = e.key.toLowerCase();
  if (k === 'f5' || k === 'f7' || ((e.ctrlKey || e.metaKey) && !e.altKey && 'prsuoj'.includes(k) && k.length === 1) || (e.altKey && (k === 'arrowleft' || k === 'arrowright'))) e.preventDefault();
});
for (const type of ['mousedown', 'mouseup', 'auxclick']) addEventListener(type, (e) => { if (e.button === 3 || e.button === 4) e.preventDefault(); }, true);
