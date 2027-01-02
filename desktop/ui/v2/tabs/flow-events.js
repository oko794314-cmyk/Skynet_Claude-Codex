// «Коли щось сталося»: scenarios that start by an event on the PC. The rows of the «Коли запускати» window.
import { $, $$, icon, esc } from '../core/lib.js';
import { host, api } from '../core/host.js';
import { DAYS } from '../core/blocks.js';

export const EVENTS = [
  ['app_open', 'Відкрив програму', 'app-window', 'app'], ['app_close', 'Закрив програму', 'app-window', 'app'],
  ['headphones_on', 'Вдягнув навушники', 'headphones'], ['headphones_off', 'Зняв навушники', 'headphones'],
  ['charger_on', 'Увімкнув зарядку', 'plug'], ['charger_off', 'Витягнув зарядку', 'unplug'], ['battery', 'Батарея сіла до', 'battery-low', '%', 20],
  ['wifi_on', 'Під’єднався до Wi-Fi', 'wifi', 'name'], ['wifi_off', 'Відійшов від Wi-Fi', 'wifi', 'name'],
  ['idle', 'Відійшов на', 'coffee', 'хв', 10], ['back', 'Повернувся після', 'house', 'хв', 10],
];
const of = (on) => EVENTS.find((e) => e[0] === on);
/** «Закрив CS2», «Батарея 20%» for a card. */
export function eventName(e) {
  const k = of(e.on); if (!k) return '';
  if (e.on === 'battery') return `Батарея ${e.value}%`;
  if (k[3] === 'app') return `${k[1].split(' ')[0]} ${e.app}`;
  if (k[3] === 'name') return e.name ? `${k[1].split(' ')[0]} ${e.on === 'wifi_on' ? 'до' : 'від'} ${e.name}` : k[1];
  return k[3] ? `${k[1]} ${e.value} хв` : k[1];
}
export const eventIcon = (e) => of(e.on)?.[2] || 'zap';

const field = (e) => {
  const k = of(e.on);
  if (k[3] === 'app') return `<input class="field" data-v="app" list="apps-now" placeholder="CS2" value="${esc(e.app || '')}" aria-label="Яка програма">`;
  if (k[3] === 'name') return `<input class="field" data-v="name" placeholder="будь-яка мережа" value="${esc(e.name || '')}" aria-label="Назва мережі">`;
  return k[3] ? `<input class="field short" type="number" min="1" max="${k[3] === '%' ? 99 : 600}" data-v="value" value="${e.value || k[4]}" aria-label="${k[1]}"><em>${k[3]}</em>` : '';
};
const row = (e) => `<div class="ev">${icon(eventIcon(e), 19)}<select class="field" aria-label="Подія">${EVENTS.map(([v, n]) => `<option value="${v}" ${v === e.on ? 'selected' : ''}>${n}</option>`).join('')}</select>${field(e)}<button type="button" class="round" data-ev-del aria-label="Прибрати">${icon('x', 16)}</button></div>`;

/** Draws the list into `box`; returns a function that reads it back. */
export function eventRows(box, list) {
  box.innerHTML = `<datalist id="apps-now"></datalist><div class="evs">${list.map(row).join('')}</div><button type="button" class="btn" data-ev-add>${icon('plus', 17)}Подія на комп’ютері</button>`;
  if (host.real) api('/quick/running').then((l) => { $('datalist', box).innerHTML = l.map((x) => `<option value="${esc(x)}">`).join(''); }).catch(() => {});
  box.onclick = (e) => {
    if (e.target.closest('[data-ev-add]')) $('.evs', box).insertAdjacentHTML('beforeend', row({ on: 'app_open' }));
    else e.target.closest('[data-ev-del]')?.closest('.ev').remove();
  };
  box.onchange = (e) => { if (e.target.matches('select')) e.target.closest('.ev').outerHTML = row({ on: e.target.value }); };
  return () => $$('.ev', box).map((r) => { const v = $('[data-v]', r); return { on: $('select', r).value, ...(v ? { [v.dataset.v]: v.type === 'number' ? +v.value : v.value.trim() } : {}) }; });
}

/** «Щодня о 8:00»: the same for the clock. No day chosen means every day. */
export function timeRows(box, list) {
  const one = (r) => `<div class="ev at"><input class="field" type="time" value="${esc(r.time)}" aria-label="О котрій"><div class="picks">${DAYS.map(([, d], i) => `<button type="button" data-d="${i}" aria-pressed="${!!r.weekdays?.includes(i)}">${d}</button>`).join('')}</div><button type="button" class="round" data-at-del aria-label="Прибрати">${icon('x', 16)}</button></div>`;
  box.innerHTML = `<div class="evs">${list.map(one).join('')}</div><button type="button" class="btn" data-at-add>${icon('clock', 17)}Щодня в певний час</button>`;
  box.onclick = (e) => {
    const d = e.target.closest('[data-d]');
    if (d) d.setAttribute('aria-pressed', d.getAttribute('aria-pressed') !== 'true');
    else if (e.target.closest('[data-at-add]')) $('.evs', box).insertAdjacentHTML('beforeend', one({ time: '08:00' }));
    else e.target.closest('[data-at-del]')?.closest('.ev').remove();
  };
  return () => $$('.ev', box).filter((r) => $('input', r).value).map((r) => ({ kind: 'daily', time: $('input', r).value, weekdays: $$('[data-d][aria-pressed=true]', r).map((x) => +x.dataset.d) }));
}
