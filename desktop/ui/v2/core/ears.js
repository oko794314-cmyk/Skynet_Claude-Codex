// What the core hears: subtitles, a recording, dictation. One line of news for every tab, so a recording is always seen.
import { emit, on, toast } from './lib.js';
import { host, api, stream } from './host.js';
import { pin, say } from './shell.js';

const SET = { engine: 'pc', translate: '', place: 'bottom', size: 'normal', mic: true, model: '', only_me: true, wake: false, wake_phrase: 'Скайнет, прокидайся', voice_yes: true };
export const ENGINES = {
  pc: { name: 'Цей комп’ютер', where: 'Звук нікуди не йде, інтернет і ключ не потрібні' },
  google: { name: 'Google', where: 'Звук іде в Google, на безкоштовному ключі він може на ньому вчитись. Потрібен ключ Gemini' },
  groq: { name: 'Groq', where: 'Готові фрази перечитує Groq, звук іде до них. Потрібен їхній ключ' },
};
export const ears = { on: [], record: null, job: null, error: '', set: { ...SET }, model: { here: true, part: null }, me: false, clean: false, wake: { ready: false, error: '' }, engines: Object.keys(ENGINES).map((id) => ({ id, missing: '' })) };

export const clock = (s) => { s = Math.max(0, Math.floor(s)); const p = (n) => String(n).padStart(2, '0'); return s >= 3600 ? `${Math.floor(s / 3600)}:${p(Math.floor(s / 60) % 60)}:${p(s % 60)}` : `${Math.floor(s / 60)}:${p(s % 60)}`; };

let pinned = false;
function take(st) {
  const news = st.error && st.error !== ears.error;
  Object.assign(ears, { on: st.on, record: st.record, job: st.job, error: st.error, set: st.set, engines: st.engines, model: st.model, me: st.me, clean: st.clean, wake: st.wake });
  if (news) toast(st.error);
  if (!!st.record !== pinned) {
    pinned = !!st.record;
    pin(pinned ? { icon: 'mic', text: 'Йде запис', actions: [{ label: 'Стоп', run: () => ears.off('record') }] } : null);
  }
  emit('ears');
}
const call = async (path, method, body) => { try { return await api(path, method, body); } catch (e) { toast(e.message); return null; } };

/* In a browser there is no core: the switches move, nothing listens. */
const local = (extra) => take({ on: ears.on, record: ears.record, job: ears.job, error: '', set: ears.set, engines: ears.engines, model: ears.model, me: ears.me, clean: ears.clean, wake: ears.wake, ...extra });

ears.start = async (job) => {
  if (host.real) { const st = await call(`/ears/on/${job}`, 'POST'); if (st) take(st); return; }
  local({ on: [...ears.on, job], record: job === 'record' ? { id: 'demo', title: 'Запис', seconds: 0 } : ears.record });
};
ears.off = async (job) => {
  if (host.real) { const st = await call(`/ears/off/${job}`, 'POST'); if (st) { take(st); if (st.saved) toast('Записано, роблю підсумок'); } return; }
  local({ on: ears.on.filter((x) => x !== job), record: job === 'record' ? null : ears.record });
};
ears.choose = async (what) => {
  if (host.real) { const st = await call('/ears/set', 'PUT', what); if (st) take(st); return; }
  local({ set: { ...ears.set, ...what } });
};

on('host', async () => {
  if (!host.real || host.phone) return;
  for (;;) { // the line lives as long as the window
    try {
      await stream('/ears/events', undefined, (kind, d) => {
        if (kind === 'state') take(d);
        else if (kind === 'job') { ears.job = d.job; emit('ears-job'); }
        else if (kind === 'talk') emit('talk-key');
        else if (kind === 'wake') emit('talk-wake', d.text);
        else if (kind === 'record') {
          emit('ears-record', d.record);
          if (d.record.state === 'ready') say({ icon: 'sparkles', text: `Підсумок готовий: ${d.record.title}`, ms: 20000, actions: [{ label: 'Відкрити', run: () => emit('open-record', d.record.id) }] });
        }
      });
    } catch { /* the core is restarting */ }
    await new Promise((r) => setTimeout(r, 1500));
  }
});
