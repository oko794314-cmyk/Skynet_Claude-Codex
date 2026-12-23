// Shared pieces of a tab: title row, mascot, a choice menu, a one-field question.
import { $, icon, esc, sheet } from './lib.js';

export const head = (title, sub = '', actions = '') =>
  `<header class="ph"><div><h1>${title}</h1>${sub ? `<p>${sub}</p>` : ''}</div>${actions ? `<div class="acts">${actions}</div>` : ''}</header>`;
export const btn = (label, ic, attrs = '', main = false) => `<button type="button" class="btn ${main ? 'main' : ''}" ${attrs}>${ic ? icon(ic, 18) : ''}${label}</button>`;
export const mascot = (size = 180, cls = '') => `<img class="mascot ${cls}" src="mascot.webp" width="${size}" height="${size}" alt="">`;
export const fmtTime = (t) => new Date(t).toLocaleTimeString('uk', { hour: '2-digit', minute: '2-digit' });

/** Small choose-one dialog: items = [{id, name, icon, note}]. */
export function choose(title, items, pick) {
  sheet(title, (b, close) => {
    b.innerHTML = items.map((i) => `<button type="button" class="pick" data-id="${esc(i.id)}">${icon(i.icon || 'chevron-right', 20)}<span>${esc(i.name)}</span>${i.note ? `<small>${esc(i.note)}</small>` : ''}</button>`).join('');
    b.onclick = (e) => { const x = e.target.closest('[data-id]'); if (x) { close(); pick(x.dataset.id); } };
  });
}
/** One-field question. Resolves with the trimmed text, or null when closed. */
export function ask(title, value = '', hint = '', ok = 'Зберегти') {
  return new Promise((res) => {
    let out = null;
    sheet(title, (b, close) => {
      b.innerHTML = `<form><textarea class="field" rows="2" aria-label="${esc(title)}" placeholder="${esc(hint)}">${esc(value)}</textarea><button class="btn main">${ok}</button></form>`;
      const f = $('form', b), t = $('textarea', b);
      f.onsubmit = (e) => { e.preventDefault(); out = t.value.trim(); close(); };
      t.onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); f.requestSubmit(); } };
      setTimeout(() => { t.focus(); t.select(); });
      b.closest('dialog').addEventListener('close', () => res(out));
    });
  });
}

/** The highlight under the chosen option (`aria-pressed`) slides there from where it was, also
    across a redraw when the same `spots` map is passed again. */
export function glide(groups, spots) {
  groups.forEach((g) => {
    const on = g.querySelector(':scope>[aria-pressed=true]'), first = g.querySelector(':scope>button');
    if (!first) return;
    const key = Object.keys(first.dataset).join() + (first.dataset.pref || '');
    let pill = g.querySelector(':scope>.glide');
    if (!pill) {
      pill = document.createElement('i'); pill.className = 'glide'; g.prepend(pill); g.classList.add('glides');
      const was = spots.get(key); if (was) { Object.assign(pill.style, was); pill.getBoundingClientRect(); }
    }
    const to = on ? { left: `${on.offsetLeft}px`, top: `${on.offsetTop}px`, width: `${on.offsetWidth}px`, height: `${on.offsetHeight}px`, opacity: '1' } : { opacity: '0' };
    Object.assign(pill.style, to); if (on?.offsetWidth) spots.set(key, to);
  });
}
