// Day plan. In the app tasks live in the Skynet core (same list the agent uses); in a browser, in its storage.
import { store, emit, on, uid, pad, dayKey, toast } from './lib.js';
import { host, api } from './host.js';

let list = store.get('tasks', null); // [{id, title, time, day, done, rang}]
if (host.real) list = []; // the core's own list arrives with the «host» event
else if (!list) {
  const day = dayKey();
  list = [['Тренування', '15:00'], ['Макет', '19:00'], ['Дзвінок', '20:30']].map(([title, time]) => ({ id: uid(), title, time, day, done: false }));
}
const save = () => { if (!host.real) store.set('tasks', list); emit('tasks'); };
const from = (t) => ({ id: t.id, title: t.title, time: t.schedule.time || '', day: t.schedule.start, done: t.done, every: t.schedule.once ? null : t.schedule.weekdays });
const onDay = (t, day) => t.day === day || (!!t.every && t.day < day && (!t.every.length || t.every.includes((new Date(`${day}T12:00`).getDay() + 6) % 7)));
const hidden = new Set(store.get('tasks-hidden', [])); // the core keeps a cancelled reminder as done; it should not come back here

async function pull() {
  try { list = (await api('/tasks?done=true')).map(from).filter((t) => !hidden.has(t.id)); emit('tasks'); } catch (e) { toast(`План не оновився: ${e.message}`); }
}
on('host', pull);

const guard = async (fn) => { try { await fn(); } catch (e) { toast(e.message); } if (host.real) await pull(); };

export const tasks = {
  all: () => list,
  reload: () => (host.real ? pull() : emit('tasks')),
  of: (day) => list.filter((t) => onDay(t, day)).sort((a, b) => (a.time || '99').localeCompare(b.time || '99')),
  days: () => new Set(list.filter((t) => !t.done).map((t) => t.day)),
  add(title, time = '', day = dayKey()) {
    if (host.real) return guard(() => api('/tasks', 'POST', { title, time: time || null, date: day }));
    list.push({ id: uid(), title, time, day, done: false }); save();
  },
  done(id, done) {
    const t = list.find((x) => x.id === id); if (!t) return;
    t.done = done; save();
    if (host.real) guard(() => api(`/tasks/${id}`, 'PATCH', { done }));
  },
  remove(id) {
    const t = list.find((x) => x.id === id); if (!t) return null;
    list = list.filter((x) => x.id !== id); save();
    if (host.real) { hidden.add(id); store.set('tasks-hidden', [...hidden].slice(-300)); guard(() => api(`/tasks/${id}`, 'DELETE')); }
    return t;
  },
  /** Same task ten minutes later. */
  snooze(t) {
    const d = new Date(Date.now() + 600e3), time = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
    this.remove(t.id); this.add(t.title, time, dayKey(d));
  },
  /** Tasks whose minute has just come and that were not announced yet. */
  due(hm, day) {
    const out = list.filter((t) => !t.done && !t.rang && onDay(t, day) && t.time === hm);
    out.forEach((t) => { t.rang = true; });
    if (out.length && !host.real) store.set('tasks', list);
    return out;
  },
};
