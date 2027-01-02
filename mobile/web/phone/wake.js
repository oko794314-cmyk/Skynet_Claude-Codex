// «Скайнет, прокидайся» on the phone: Android listens (WakeEar.kt), here is the switch, the phrase, and what happens when it was heard.
import { $, $$, esc, emit, toast, sheet } from '../core/lib.js';
import { btn, ask } from '../core/page.js';
import { native, heard } from './native.js';

let now = null, part = null;
const PHRASES = ['Скайнет, прокидайся', 'Привіт, Скайнет', 'Доброго ранку, друже'];
const row = (name, hint, control, words) => `<div class="set" data-words="${words}"><span><b>${name}</b><small${part !== null ? ' data-pc' : ''}>${hint}</small></span><div class="ctl">${control}</div></div>`;
const sw = (key, on, off = false) => `<label class="sw"><input type="checkbox" data-wake="${key}" ${on ? 'checked' : ''} ${off ? 'disabled' : ''}><i></i></label>`;

function draw() {
  const w = now, mb = Math.round(w.size / 1048576);
  const how = part !== null ? `Завантажую розпізнавач, ${Math.round(part * 100)}%`
    : !w.on ? 'Скажеш фразу, і почнеться голосова розмова'
      : w.state === 'waits' ? 'Чекаю на фразу, навіть коли Скайнет закритий. Звук не зберігається і нікуди не йде'
        : w.state === 'readies' || !w.state ? 'Готуюсь слухати…' : esc(w.state);
  const first = row('Прокидатись від фрази', how, sw('on', w.on || part !== null, part !== null), 'скайнет прокидайся активація голосом мікрофон');
  if (!w.on) return first;
  const list = (w.able ? [...new Set([w.phrase, ...PHRASES])] : []).map((p) => `<option ${!w.own && p === w.phrase ? 'selected' : ''}>${esc(p)}</option>`).join('');
  return first
    + row('Фраза', w.own ? 'Записана твоїм голосом' : w.here ? 'Записану твоїм голосом чую краще, і вистачить одного слова' : `Щоб чути написану фразу, завантажу ${mb} МБ`, `<select class="field" data-wake="phrase" aria-label="Фраза">${w.recorded ? `<option value="*" ${w.own ? 'selected' : ''}>Моя, голосом</option>` : ''}<option value="@">Записати голосом…</option>${list}${w.able ? '<option value="+">Написати свою…</option>' : ''}</select>`, 'фраза слова записати голосом своя')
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
  if (key === 'phrase' && value === '@') { redraw(); record(false); return; }
  if (key === 'on' && value && !now.own && !now.here) {
    if (!now.recorded) { redraw(); record(true); return; }
    key = 'phrase'; value = '*';
  }
  try {
    if (key === 'phrase' && value === '+') value = await ask('Своя фраза', '', 'Доброго вечора, друже', 'Зберегти');
    if (value === '' || value == null) return;
    const own = value === '*', args = own ? { own: true, on: true } : { [key]: value };
    if (!now.here && !own && key === 'phrase') step(0);
    now = await native('wake', args, step);
    if (own || (key === 'on' && value)) toast(now.own ? 'Готово. Скажи свою фразу' : `Готово. Скажи «${now.phrase}»`);
  } catch (e) { toast(e.message); } finally { part = null; await look().catch(() => {}); }
}

const AGAIN = { short: 'Не розчув. Скажи ще раз', silent: 'Не чую тебе. Скажи голосніше', long: 'Задовго. Досить одного слова або кількох', unlike: 'Це не схоже на першу. Скажи ту саму фразу' };
/** The phrase in the person's own voice: after the first time it works, the second and the third make it surer. */
function record(fresh) {
  sheet('Твоя фраза', (b, close) => {
    b.innerHTML = `<div class="meet"><p class="muted">Скажи фразу, від якої я прокидатимусь. Можна й одне слово</p><div class="meet-bar"><i></i><i></i><i></i></div><small>Готую мікрофон…</small>${fresh && now.able ? `<button class="btn" data-written>Взяти готову фразу, ${Math.round(now.size / 1048576)} МБ</button>` : ''}</div>`;
    const note = $('small', b), bars = $$('.meet-bar i', b);
    let n = 0, open = true, heard = false, other = false;
    const mark = () => bars.forEach((x, i) => { x.className = i < n ? 'done' : i === n ? 'now' : ''; });
    const level = (v) => { if (!heard) { heard = true; note.textContent = 'Слухаю'; } $('.now', b)?.style.setProperty('--v', Math.min(1, v * 12)); };
    const listen = async () => {
      while (open && n < 3) {
        const what = await native('wake.take', { first: !n }, level);
        if (!open) return;
        if (AGAIN[what]) { note.textContent = AGAIN[what]; continue; }
        if (what !== 'got' && what !== 'done') return;
        n += 1; mark();
        $('[data-written]', b)?.replaceWith('');
        note.textContent = n === 3 ? 'Готово. Закрий і скажи її' : 'Запам’ятав. Скажи ще раз, і впізнаватиму краще';
      }
    };
    mark();
    b.closest('dialog').addEventListener('close', async () => {
      open = false;
      await native('wake.enough').catch(() => {});
      if (n) change('phrase', '*'); else if (other) written(); else look().catch(() => {});
    }, { once: true });
    $('[data-written]', b)?.addEventListener('click', () => { other = true; close(); });
    listen().catch((e) => { if (open) note.textContent = e.message; });
  });
}
async function written() {
  step(0);
  try { now = await native('wake', { phrase: now.phrase, on: true }, step); toast(`Готово. Скажи «${now.phrase}»`); }
  catch (e) { toast(e.message); } finally { part = null; await look().catch(() => {}); }
}

export function startWake() {
  heard('woke', (text) => emit('talk-wake', { text: text || '' }));
  document.addEventListener('change', (e) => { const k = e.target.dataset?.wake; if (k) change(k, e.target.type === 'checkbox' ? e.target.checked : e.target.value); });
  document.addEventListener('click', (e) => { if (e.target.closest('[data-wake-over]')) native('wake.over').catch((x) => toast(x.message)); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden && $('[data-wakes]')) look().catch(() => {}); });
}
