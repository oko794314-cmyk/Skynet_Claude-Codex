// Drop-down lists of our own. Every `select.field` that appears is dressed up; the real select stays
// underneath, so forms and change handlers work as before.
import { $$, icon, esc } from './lib.js';

let opened = null;
function close(focus) {
  if (!opened) return;
  const { list, button } = opened;
  opened = null;
  list.remove();
  button.setAttribute('aria-expanded', 'false');
  if (focus) button.focus();
}
function open(select, button) {
  close();
  const list = document.createElement('div');
  list.className = 'dd-list';
  list.setAttribute('role', 'listbox');
  list.innerHTML = [...select.options].map((o, i) => `<button type="button" role="option" data-i="${i}" aria-selected="${o.selected}">${esc(o.textContent)}</button>`).join('');
  (select.closest('dialog') || document.body).append(list); // a modal dialog only lets clicks reach its own children
  const r = button.getBoundingClientRect(), zoom = +getComputedStyle(document.documentElement).zoom || 1;
  list.style.minWidth = `${r.width / zoom}px`;
  const h = list.offsetHeight * zoom, up = r.bottom + h + 12 > innerHeight && r.top > h;
  list.classList.toggle('up', up);
  // a dialog that springs in is its own frame for «fixed», so measure where (0,0) really lands
  list.style.left = '0px'; list.style.top = '0px';
  const zero = list.getBoundingClientRect();
  list.style.left = `${(Math.min(r.left, innerWidth - list.offsetWidth * zoom - 8) - zero.left) / zoom}px`;
  list.style.top = `${((up ? r.top - h - 6 : r.bottom + 6) - zero.top) / zoom}px`;
  list.onclick = (e) => {
    const b = e.target.closest('[data-i]'); if (!b) return;
    select.selectedIndex = +b.dataset.i;
    select.dispatchEvent(new Event('input', { bubbles: true }));
    select.dispatchEvent(new Event('change', { bubbles: true }));
    close(true);
  };
  list.onkeydown = (e) => {
    const all = $$('button', list), i = all.indexOf(document.activeElement);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); all[(i + (e.key === 'ArrowDown' ? 1 : all.length - 1)) % all.length].focus(); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(true); }
    else if (e.key === 'Tab') close();
  };
  button.setAttribute('aria-expanded', 'true');
  opened = { list, button };
  list.querySelector('[aria-selected=true]')?.focus({ preventScroll: true });
  list.scrollTop = (list.querySelector('[aria-selected=true]')?.offsetTop || 0) - 100;
}

function dress(select) {
  const box = document.createElement('span'), button = document.createElement('button');
  box.className = 'dd';
  button.type = 'button';
  button.className = 'field';
  button.setAttribute('aria-haspopup', 'listbox');
  button.setAttribute('aria-expanded', 'false');
  select.classList.remove('field');
  select.before(box);
  box.append(select, button);
  select.tabIndex = -1;
  const show = () => {
    const text = select.selectedOptions[0]?.textContent || '';
    button.innerHTML = `<span>${esc(text)}</span>${icon('chevron-down', 16)}`;
    const name = select.getAttribute('aria-label') || select.closest('label')?.firstChild?.textContent?.trim();
    if (name) button.setAttribute('aria-label', `${name}: ${text}`);
  };
  select.addEventListener('change', show);
  new MutationObserver(show).observe(select, { childList: true });
  button.onclick = (e) => { e.preventDefault(); e.stopPropagation(); if (opened?.button === button) close(); else open(select, button); };
  show();
}

export function startControls() {
  const all = () => $$('select.field').forEach(dress);
  let queued = false;
  new MutationObserver(() => {
    if (!queued) { queued = true; queueMicrotask(() => { queued = false; all(); if (opened && !opened.button.isConnected) close(); }); }
  }).observe(document.body, { childList: true, subtree: true });
  all();
  addEventListener('pointerdown', (e) => { if (opened && !opened.list.contains(e.target) && !opened.button.contains(e.target)) close(); }, true);
  addEventListener('resize', () => close());
  addEventListener('wheel', (e) => { if (opened && !opened.list.contains(e.target)) close(); }, { passive: true });
}
