// The alarm clock of the phone. Android keeps the list and rings (Alarms.kt, AlarmRing.kt), also when the app is closed; here it is only shown and set.
import { $, $$, esc, icon, sheet, toast, pad, emit, on, dayKey } from '../core/lib.js';
import { btn } from '../core/page.js';
import { native } from './native.js';

const DAYS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Нд'], MOST = 20;
export const alarm = { list: [], quiet: false, full: true, later: 0 };
const took = (v) => { Object.assign(alarm, v); emit('alarm'); return alarm; };
export const load = async () => took(await native('alarm.list'));
const save = async (list) => took(await native('alarm.set', { list }));

/** The one that rings first. */
export const next = () => alarm.list.filter((a) => a.on && a.next).sort((a, b) => a.next - b.next)[0] || null;
const clock = (ms) => { const d = new Date(ms); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const dayOf = (ms) => { const d = new Date(ms), t = new Date(); t.setDate(t.getDate() + 1); return dayKey(d) === dayKey() ? 'сьогодні' : dayKey(d) === dayKey(t) ? 'завтра' : d.toLocaleDateString('uk', { weekday: 'long' }); };
const soon = (ms) => { const m = Math.max(1, Math.round((ms - Date.now()) / 6e4)), h = Math.floor(m / 60), k = m % 60; return h >= 24 ? '' : h && k ? `Подзвоню через ${h} год ${k} хв` : h ? `Подзвоню через ${h} год` : `Подзвоню через ${k} хв`; };
const often = (days) => (!days.length ? 'Один раз' : days.length === 7 ? 'Щодня' : days.join() === '0,1,2,3,4' ? 'У будні' : days.join() === '5,6' ? 'На вихідних' : days.map((d) => `<span>${DAYS[d]}</span>`).join(', '));

export async function put({ id, time, days, title, on: yes = true }) {
  await load();
  const old = alarm.list.find((a) => a.id === id);
  days ??= old?.days || []; title ??= old?.title || ''; // the agent may name only what changes
  const free = Array.from({ length: MOST }, (_, i) => i + 1).find((n) => !alarm.list.some((a) => a.id === n));
  if (!id && !free) throw new Error('Забагато будильників, прибери зайві');
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) throw new Error('Не зрозумів час');
  const one = { id: id || free, time, days: [...new Set(days)].filter((d) => d >= 0 && d < 7).sort(), title: String(title).trim().slice(0, 60), on: yes };
  await save([...alarm.list.filter((a) => a.id !== one.id), one]);
  return alarm.list.find((a) => a.id === one.id);
}
export async function drop(id) { await load(); await save(alarm.list.filter((a) => a.id !== id)); }

/** Says when it rings, and what would keep it silent. */
function said(a) {
  if (!a?.on) return;
  if (alarm.quiet) toast('Гучність будильника на нулі. Додай її кнопками телефона');
  else toast(soon(a.next) || `Подзвоню: ${dayOf(a.next)}, ${a.time}`);
}
const quietly = (p) => p.catch((e) => toast(e.message));

function edit(a) {
  const early = new Date(Date.now() + 8 * 36e5), it = a || { time: `${pad(early.getHours())}:00`, days: [], title: '' };
  sheet(a ? 'Будильник' : 'Новий будильник', (b, close) => {
    b.innerHTML = `<form class="al-edit"><label class="al-time"><input type="time" name="time" required value="${it.time}" aria-label="Коли дзвонити"></label>
      <div class="al-days" role="group" aria-label="Дні">${DAYS.map((d, i) => `<button type="button" data-day="${i}" aria-pressed="${it.days.includes(i)}">${d}</button>`).join('')}</div><p class="muted"></p>
      <input class="field" name="title" maxlength="60" autocomplete="off" enterkeyhint="done" placeholder="Напис, якщо треба" aria-label="Напис" value="${esc(it.title)}">
      <button class="btn main">Зберегти</button>${a ? '<button type="button" class="al-drop">Прибрати будильник</button>' : ''}</form>`;
    const f = $('form', b), days = () => $$('[aria-pressed=true]', f).map((x) => +x.dataset.day), tell = () => { $('p', f).innerHTML = often(days()); };
    tell();
    f.onclick = (e) => {
      const d = e.target.closest('[data-day]'); if (d) { d.setAttribute('aria-pressed', d.getAttribute('aria-pressed') !== 'true'); tell(); }
      if (e.target.closest('.al-drop')) quietly(drop(a.id).then(() => { close(); toast('Будильник прибрано', { label: 'Повернути', run: () => quietly(put(a)) }); }));
    };
    f.onsubmit = (e) => { e.preventDefault(); quietly(put({ id: a?.id, time: f.time.value, days: days(), title: f.title.value }).then((x) => { close(); said(x); if (x?.on && !alarm.full) overLock(); })); };
  });
}

/** Android 14 and newer give this only in the settings. Without it the alarm rings, but the big screen with the answers does not open. */
const overLock = () => sheet('Ще один дозвіл', (b, close) => {
  b.innerHTML = `<p class="muted">Щоб будильник відкривався на заблокованому екрані, увімкни перемикач Скайнету.</p>${btn('Увімкнути', 'smartphone', 'data-al="full"', true)}`;
  b.onclick = (e) => { if (e.target.closest('[data-al]')) { close(); native('alarm.full').catch(() => {}); } };
});

/** All alarms: a press on the hour changes it, the switch turns it on and off. */
export async function openAlarms() {
  await quietly(load());
  if (!alarm.list.length) return edit();
  sheet('Будильник', (b, close) => {
    const draw = () => {
      if (!alarm.list.length) return close();
      b.innerHTML = `<div class="al-list">${alarm.later ? `<div class="al-row"><span class="al-one"><b>${clock(alarm.later)}</b><small>Ще раз</small></span><button type="button" class="btn" data-al="enough">Не треба</button></div>` : ''}
        ${[...alarm.list].sort((x, y) => x.time.localeCompare(y.time)).map((a) => `<div class="al-row ${a.on ? '' : 'off'}"><button type="button" class="al-one" data-al="edit" data-id="${a.id}"><b>${a.time}</b><small>${esc(a.title ? `${a.title}, ` : '')}<span>${often(a.days)}</span></small></button><label class="sw"><input type="checkbox" data-id="${a.id}" ${a.on ? 'checked' : ''} aria-label="${a.time}"><i></i></label></div>`).join('')}</div>
        ${alarm.quiet ? `<p class="al-warn">${icon('volume-x', 18)}<span>Гучність будильника на нулі</span></p>` : ''}
        ${alarm.full ? '' : `<button type="button" class="al-warn" data-al="full">${icon('smartphone', 18)}<span>Дозволь показувати будильник на заблокованому екрані</span></button>`}
        ${btn('Новий будильник', 'plus', 'data-al="new"', true)}`;
    };
    draw();
    const off = on('alarm', () => (b.isConnected ? draw() : off()));
    b.onclick = (e) => {
      const t = e.target.closest('[data-al]'), k = t?.dataset.al;
      if (k === 'new') edit(); else if (k === 'edit') edit(alarm.list.find((a) => a.id === +t.dataset.id));
      else if (k === 'full') native('alarm.full').catch(() => {}); else if (k === 'enough') quietly(native('alarm.enough').then(took));
    };
    b.onchange = (e) => { const a = alarm.list.find((x) => x.id === +e.target.dataset.id); if (a) quietly(put({ ...a, on: e.target.checked }).then(said)).then(draw); };
  });
}

/** The row in «План». */
export const row = () => { const a = next(); return `<button type="button" class="al-card" data-alarms>${icon('alarm-clock', 22)}<span><small>Будильник</small><b>${a ? `${a.time}, <span>${dayOf(a.next)}</span>` : alarm.list.length ? 'Вимкнено' : 'Поставити'}</b></span>${icon('chevron-right', 18)}</button>`; };
/** The small sign on Home, only when it rings within a day. */
export const sign = () => { const a = next(); return a && a.next - Date.now() < 864e5 ? `${icon('alarm-clock', 17)}${a.time}` : ''; };

export function startAlarms() {
  const look = () => { if (!document.hidden) load().catch(() => {}); };
  look(); document.addEventListener('visibilitychange', look);
  document.addEventListener('click', (e) => { if (e.target.closest('[data-alarms]')) openAlarms(); });
  on('alarm', () => $$('.al-slot').forEach((x) => { x.innerHTML = row(); }));
}
