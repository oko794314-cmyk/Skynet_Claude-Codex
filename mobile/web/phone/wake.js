// «Скайнет, прокидайся» on the phone: Android listens (WakeEar.kt), here is the switch, the phrase, and what happens when it was heard.
import { $, $$, esc, emit, toast } from '../core/lib.js';
import { btn, ask } from '../core/page.js';
import { native, heard } from './native.js';

let now = null, part = null;
const PHRASES = ['Скайнет, прокидайся', 'Привіт, Скайнет', 'Доброго ранку, друже'];
const row = (name, hint, control, words) => `<div class="set" data-words="${words}"><span><b>${name}</b><small${part !== null ? ' data-pc' : ''}>${hint}</small></span><div class="ctl">${control}</div></div>`;
const sw = (key, on, off = false) => `<label class="sw"><input type="checkbox" data-wake="${key}" ${on ? 'checked' : ''} ${off ? 'disabled' : ''}><i></i></label>`;

function draw() {
  const w = now, mb = Math.round(w.size / 1048576);
  if (!w.able) return '';
  const how = part !== null ? `Завантажую розпізнавач, ${Math.round(part * 100)}%`
    : !w.on ? `Скажеш фразу, і почнеться голосова розмова${w.here ? '' : `. Спершу один раз завантажу ${mb} МБ`}`
      : w.state === 'waits' ? 'Чекаю на фразу, навіть коли Скайнет закритий. Звук не зберігається і нікуди не йде'
        : w.state === 'readies' || !w.state ? 'Готуюсь слухати…' : esc(w.state);
  const first = row('Прокидатись від фрази', how, sw('on', w.on || part !== null, part !== null), 'скайнет прокидайся активація голосом мікрофон');
  if (!w.on) return first;
  const list = [...new Set([w.phrase, ...PHRASES])].map((p) => `<option ${p === w.phrase ? 'selected' : ''}>${esc(p)}</option>`).join('');
  return first
    + row('Фраза', 'Довша фраза чується краще', `<select class="field" data-wake="phrase" aria-label="Фраза">${list}<option value="+">Своя…</option></select>`, 'фраза слова')
    + (w.over ? '' : row('Відкриватись самому', 'Дозволь Скайнету показуватись поверх інших програм. Без цього прийде сповіщення, яке треба торкнутись', btn('Дозволити', 'arrow-up-right', 'data-wake-over'), 'поверх інших програм дозвіл'))
    + row('Лише на зарядці', 'Постійне слухання витрачає батарею', sw('plug', w.plug), 'батарея заряд');
}

const redraw = () => $$('[data-wakes]').forEach((b) => { b.innerHTML = draw(); });
/** While the recognizer downloads only the number changes. */
function step(p) {
  const was = part === null ? -1 : Math.round(part * 100), n = Math.round(p * 100);
  part = p;
  if (was < 0) redraw();
  else if (n !== was) $$('[data-wakes] small[data-pc]').forEach((s) => { s.textContent = `Завантажую розпізнавач, ${n}%`; });
}
/** The recognizer takes some seconds to get ready, so the row looks again until it waits for the phrase. */
const again = () => { if (now.on && now.state !== 'waits') setTimeout(() => { if ($('[data-wakes]')) look().catch(() => {}); }, 1500); };
async function look() { now = await native('wake'); redraw(); again(); }

export async function rows() {
  if (part === null) now = await native('wake');
  again();
  return `<div data-wakes>${draw()}</div>`;
}

async function change(key, value) {
  try {
    if (key === 'phrase' && value === '+') value = await ask('Своя фраза', '', 'Доброго вечора, друже', 'Зберегти');
    if (value === '' || value == null) return;
    if (key === 'on' && value && !now.here) step(0);
    now = await native('wake', { [key]: value }, step);
    if (key === 'on' && value) toast(`Готово. Скажи «${now.phrase}»`);
  } catch (e) { toast(e.message); } finally { part = null; await look().catch(() => {}); }
}

export function startWake() {
  heard('woke', (text) => emit('talk-wake', { text: text || '' }));
  document.addEventListener('change', (e) => { const k = e.target.dataset?.wake; if (k) change(k, e.target.type === 'checkbox' ? e.target.checked : e.target.value); });
  document.addEventListener('click', (e) => { if (e.target.closest('[data-wake-over]')) native('wake.over').catch((x) => toast(x.message)); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden && $('[data-wakes]')) look().catch(() => {}); });
}
