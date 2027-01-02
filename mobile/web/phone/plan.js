// The day plan of the phone: the same tasks the computer keeps (skynet_core/dayplan.py), and Android rings them
// at their minute even when the app is closed.
import { native } from './native.js';
import { data, saveData, nextId } from './keep.js';

const pad = (n) => String(n).padStart(2, '0');
const dayKey = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const stamp = () => { const d = new Date(); return `${dayKey(d)} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`; };
const noon = (day) => new Date(`${day}T12:00`);
const REPEATS = ['', 'hourly', 'daily', 'weekdays', 'weekly', 'monthly'];
const dow = (d) => (d.getDay() + 6) % 7;
const bad = (text) => Object.assign(new Error(text), { status: 422, code: 'unfit' });

/** The days of the week a repeating task falls on; null for a single one, empty for every day. */
const weekdays = (t) => ({ weekly: [dow(noon(t.day))], weekdays: [0, 1, 2, 3, 4] }[t.repeat] || []);
export const shown = (t) => ({ id: t.id, title: t.title, notes: t.notes, done: t.done, created_at: t.created, fired: false, done_days: t.days, automations: [],
  schedule: { start: t.day, end: null, weekdays: weekdays(t), time: t.time || null, once: !t.repeat, repeat: t.repeat } });

function occurs(t, day) {
  if (day <= t.day || !t.repeat) return day === t.day;
  const d = noon(day);
  return t.repeat === 'monthly' ? d.getDate() === Math.min(28, noon(t.day).getDate()) : !weekdays(t).length || weekdays(t).includes(dow(d));
}
/** The next moments Android must ring. The whole list goes every time, so nothing old stays behind. */
export function alarms(extra = data.timer) {
  const now = Date.now(), list = extra && extra.at > now ? [{ id: 'timer', at: extra.at, title: 'Час вийшов', text: 'Таймер' }] : [];
  for (const t of data.tasks) {
    if (t.done || !t.time) continue;
    for (let i = 0; i < 32; i++) {
      const d = new Date(); d.setDate(d.getDate() + i);
      const day = dayKey(d);
      if (!occurs(t, day) || t.days.includes(day)) continue;
      const first = new Date(`${day}T${t.time}`).getTime();
      for (let at = first; at < first + (t.repeat === 'hourly' && i < 2 ? 864e5 : 1); at += 36e5) if (at > now && dayKey(new Date(at)) === day) list.push({ id: `${t.id}|${day}|${at}`, at, title: t.title, text: t.notes || 'Нагадування Скайнета' });
    }
  }
  native('remind', { list: list.sort((a, b) => a.at - b.at).slice(0, 60) }).catch(() => {});
}
const save = async () => { await saveData('tasks'); alarms(); };
export const ring = (at) => { data.timer = at ? { at } : null; alarms(); };

export function clean({ title, day, time, repeat, notes }) {
  title = String(title || '').trim().slice(0, 500); day = String(day || dayKey()); time = String(time || ''); repeat = String(repeat || '');
  if (!title) throw bad('Порожня справа');
  if (!/^\d{4}-\d\d-\d\d$/.test(day) || Number.isNaN(noon(day).getTime()) || (time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(time))) throw bad('Не зрозумів дату або час');
  if (!REPEATS.includes(repeat)) throw bad(`Невідомий повтор «${repeat}»`);
  if (repeat && !time) throw bad('Для повтору потрібен час');
  return { title, day, time, repeat, notes: String(notes || '').slice(0, 4000) };
}
export const plan = {
  all: () => data.tasks,
  of: (day = dayKey()) => data.tasks.filter((t) => occurs(t, day)).map((t) => ({ ...t, done: t.done || t.days.includes(day) })).sort((a, b) => (a.time || '99').localeCompare(b.time || '99')),
  async add(what) {
    const t = clean(what), same = data.tasks.find((x) => !x.done && ['title', 'day', 'time', 'repeat'].every((k) => x[k] === t[k]));
    if (same) return same;
    const made = { id: `${t.time ? 'r' : 't'}${nextId()}`, ...t, done: false, days: [], created: stamp() };
    data.tasks.push(made); await save(); return made;
  },
  async change(id, { done, day, title, time, date }) {
    const t = data.tasks.find((x) => x.id === id); if (!t) throw Object.assign(new Error('Такої справи вже немає'), { status: 404 });
    if (title !== undefined || time !== undefined || date !== undefined) Object.assign(t, clean({ ...t, title: title ?? t.title, time: time === undefined ? t.time : time, day: date ?? t.day }));
    if (done !== undefined) {
      if (t.repeat) { const d = day || dayKey(); t.days = done ? [...new Set([...t.days, d])].slice(-400) : t.days.filter((x) => x !== d); }
      else t.done = !!done;
    }
    await save(); return t;
  },
  async remove(id) { data.tasks = data.tasks.filter((x) => x.id !== id); await save(); },

  /* the shape in which the account keeps tasks: skynet_core/accounts/local_data.py */
  local: () => Object.fromEntries(data.tasks.map((t) => [`${t.id}@${t.created}`, { title: t.title, notes: t.notes, day: t.day, time: t.time, repeat: t.repeat, done: t.done, days: t.days }])),
  async put(lid, value) {
    const id = lid.split('@')[0], old = data.tasks.find((x) => x.id === id);
    if (value === null) { if (old) await this.remove(id); return ''; }
    const t = { ...clean(value), done: !!value.done, days: (value.days || []).filter((d) => /^\d{4}-\d\d-\d\d$/.test(d)).slice(-400) };
    let it = old;
    if (old) Object.assign(old, t);
    else { it = { id: `${t.time ? 'r' : 't'}${nextId()}`, created: stamp(), ...t }; data.tasks.push(it); }
    await save(); return `${it.id}@${it.created}`;
  },
};
export const facts = {
  async put(id, text) {
    text = String(text || '').trim().slice(0, 500); if (!text) throw bad('Порожній факт');
    let f = data.facts.find((x) => x.id === +id) || data.facts.find((x) => x.text.toLowerCase() === text.toLowerCase());
    if (f) f.text = text; else { f = { id: nextId(), text, created: stamp() }; data.facts.push(f); }
    await saveData('facts'); return f;
  },
  async remove(id) { data.facts = data.facts.filter((x) => x.id !== +id); await saveData('facts'); },
  local: () => Object.fromEntries(data.facts.map((f) => [`${f.id}@${f.created}`, { text: f.text }])),
};
export { dayKey };
