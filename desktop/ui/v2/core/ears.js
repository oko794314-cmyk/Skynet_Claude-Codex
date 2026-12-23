// What the core hears: subtitles, a recording, dictation. One line of news for every tab, so a recording is always seen.
import { emit, on, uid, toast } from './lib.js';
import { host, api, stream } from './host.js';
import { pin, openTab } from './shell.js';

const SET = { engine: 'google', translate: '', place: 'bottom', size: 'normal', mic: true, model: '' };
export const ENGINES = {
  google: { name: 'Google', icon: 'cloud', tag: 'радимо', note: 'Слова з’являються, поки людина говорить. Найкраща українська.', where: 'Звук іде в Google. На безкоштовному ключі Google може вчити на ньому свої моделі.' },
  pc: { name: 'Цей комп’ютер', icon: 'cpu', tag: 'приватно', note: 'Звук нікуди не йде. Повільніше і більше помилок.', where: 'Працює без інтернету й навантажує процесор.' },
  groq: { name: 'Groq', icon: 'zap', tag: '', note: 'Точно, але фраза з’являється, коли її договорили.', where: 'Звук іде в Groq. Потрібен їхній ключ.' },
};
export const ears = { on: [], record: null, job: null, error: '', set: { ...SET }, engines: Object.keys(ENGINES).map((id) => ({ id, missing: '' })), lines: [], since: 0 };

export const clock = (s) => { s = Math.max(0, Math.floor(s)); const p = (n) => String(n).padStart(2, '0'); return s >= 3600 ? `${Math.floor(s / 3600)}:${p(Math.floor(s / 60) % 60)}:${p(s % 60)}` : `${Math.floor(s / 60)}:${p(s % 60)}`; };
export const recorded = () => (ears.record ? (Date.now() - ears.since) / 1000 : 0);

let pinned = false;
function take(st) {
  const was = ears.on.length;
  Object.assign(ears, { on: st.on, record: st.record, job: st.job, error: st.error, set: st.set, engines: st.engines });
  if (st.record) ears.since = Date.now() - st.record.seconds * 1000;
  if (!was && st.on.length) ears.lines = [];
  if (!!st.record !== pinned) {
    pinned = !!st.record;
    pin(pinned ? { icon: 'mic', text: 'Йде запис', actions: [{ label: 'Стоп', run: () => ears.off('record') }, { label: 'Показати', run: () => openTab('ears') }] } : null);
  }
  emit('ears');
}
function line(ev) {
  const at = ears.lines.findIndex((l) => l.id === ev.id);
  if (!ev.text) { if (at >= 0) ears.lines.splice(at, 1); } else if (at >= 0) Object.assign(ears.lines[at], ev); else ears.lines.push({ ...ev });
  if (ears.lines.length > 60) ears.lines.shift();
  emit('ears-line');
}
const call = async (path, method, body) => { try { return await api(path, method, body); } catch (e) { toast(e.message); return null; } };

/* In a browser there is no core: a short sample shows what it is for. */
const SAMPLE = [['Today we will look at how neural networks learn.', 'Сьогодні подивимось, як вчаться нейромережі.'], ['The idea is simple: make a guess, see how wrong it was, correct a little.', 'Ідея проста: вгадати, побачити похибку, трохи виправити.'], ['Then do it a million times.', 'І повторити це мільйон разів.']];
let play = 0;
function sample() {
  clearInterval(play);
  if (!ears.on.length) return;
  let i = 0, w = 0, id = uid();
  play = setInterval(() => {
    const words = SAMPLE[i % 3][0].split(' '); w += 1;
    line({ id, who: 'them', text: words.slice(0, w).join(' '), final: w >= words.length, tr: w >= words.length && ears.set.translate ? SAMPLE[i % 3][1] : '' });
    if (w >= words.length) { i += 1; w = -3; id = uid(); }
    else if (w < 0) w = 0;
  }, 260);
}
const local = (extra) => take({ on: ears.on, record: ears.record, job: ears.job, error: '', set: ears.set, engines: ears.engines, ...extra });

ears.start = async (job) => {
  if (host.real) { const st = await call(`/ears/on/${job}`, 'POST'); if (st) take(st); return; }
  local({ on: [...ears.on, job], record: job === 'record' ? { id: 'demo', title: 'Запис', seconds: 0 } : ears.record }); sample();
};
ears.off = async (job) => {
  if (host.real) { const st = await call(`/ears/off/${job}`, 'POST'); if (st) { take(st); if (st.saved) toast('Записано, роблю підсумок'); } return; }
  local({ on: ears.on.filter((x) => x !== job), record: job === 'record' ? null : ears.record }); sample();
};
ears.choose = async (what) => {
  if (host.real) { const st = await call('/ears/set', 'PUT', what); if (st) take(st); return; }
  local({ set: { ...ears.set, ...what } });
};

on('host', async () => {
  if (!host.real || host.phone) return;
  ears.set.engine = '';
  for (;;) { // the line lives as long as the window
    try {
      await stream('/ears/events', undefined, (kind, d) => {
        if (kind === 'state') take(d);
        else if (kind === 'line') line(d);
        else if (kind === 'tr') { const l = ears.lines.find((x) => x.id === d.id); if (l) { l.tr = d.text; emit('ears-line'); } }
        else if (kind === 'job') { ears.job = d.job; emit('ears-job'); }
        else if (kind === 'record') emit('ears-record', d.record);
      });
    } catch { /* the core is restarting */ }
    await new Promise((r) => setTimeout(r, 1500));
  }
});
