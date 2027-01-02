// New versions of the app, from our own site: update.json there says what is the latest. A new one downloads by itself, the app says
// that it is here and what to press, Android's own window installs it, and the next start greets with what is new.
import { $, $$, esc, icon, on, emit, toast, sheet } from '../core/lib.js';
import { btn, mascot } from '../core/page.js';
import { lines } from '../core/update.js';
import { data, saveData } from './keep.js';
import { native } from './native.js';
import { notice } from './notice.js';

const OFTEN = 6e5, SOON = 6e4;
export const update = { version: '', next: null, part: null, ready: false, allowed: true, at: 0 };

/* what this phone remembers about its versions; on purpose not in the synchronised store: the computer has versions of its own */
const kept = () => data.update || {};
const keep = (o) => { data.update = { ...kept(), ...o }; return saveData('update'); };

export const newer = (a, b) => { const [x, y] = [a, b].map((v) => v.replace(/^v/, '').split('.').map(Number)); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); return false; };
export const nice = (v) => v.replace(/^v/, '').replace(/^(\d+\.\d+)\.0$/, '$1');

/** What of update.json can be installed on a phone, or null. Whose files they are, Android checks once more. */
export function read(text) {
  try {
    const { version, notes, apk } = JSON.parse(text), sum = String(apk.sha256).toLowerCase(), urls = apk.urls.map(String);
    if (!/^v?\d+(\.\d+){0,2}$/.test(version) || !/^[0-9a-f]{64}$/.test(sum) || !urls.length) return null;
    return { version: String(version).replace(/^v/, ''), notes: String(notes || '').trim().slice(0, 3000), urls, sum, size: Number(apk.size) || 0 };
  } catch { return null; }
}

const myVersion = async () => (update.version ||= (await native('device')).version);
export async function check() {
  await myVersion();
  const text = await native('update.look'); // null: nothing has been released yet
  update.at = Date.now();
  const d = text && read(text), next = d && newer(d.version, update.version) ? d : null;
  if (next?.sum !== update.next?.sum) update.ready = false;
  update.next = next;
  emit('update');
  if (next && !update.ready) download().catch(() => { update.at = Date.now() - OFTEN + SOON; });
}

let coming = null;
/** Downloads the new version once, whoever asks, and says when it is here. */
const download = () => (coming ||= (async () => {
  const next = update.next;
  update.part = 0; emit('update');
  try {
    update.allowed = await native('update.get', { version: next.version, urls: next.urls, sum: next.sum, size: next.size }, (p) => { const was = percent(); update.part = p; if (percent() !== was) emit('update'); }) !== false;
    update.ready = update.next?.sum === next.sum;
    await keep({ version: next.version, notes: next.notes });
    if (kept().told !== next.version && !pressed) {
      await keep({ told: next.version });
      notice({ id: 'update', kind: 'new', title: `Вийшов Skynet ${nice(next.version)}`, text: 'Уже завантажено. Натисни «Оновити»', tab: '', action: ['Оновити', offer] });
    }
  } finally { coming = null; update.part = null; emit('update'); }
})());

let pressed = false;
export async function install() {
  if (!update.next || pressed) return;
  pressed = true;
  try { if (!update.ready) await download(); await native('update.install', { sum: update.next.sum }); } catch (e) { update.ready = false; toast(e.message); }
  pressed = false; emit('update');
}

const list = (notes) => { const what = lines(notes); return what.length ? `<ul class="up-new">${what.map((l) => `<li>${icon('check', 18, 2.4)}<span>${esc(l)}</span></li>`).join('')}</ul>` : ''; };
const percent = () => Math.round(update.part * 100);
const main = () => (update.part === null ? btn('Оновити', 'download', 'data-up="install"', true) : `<button type="button" class="btn main up-bar" style="--p-done:${percent()}%" data-up="install"><span data-pc>Завантажую, ${percent()}%</span></button>`);

/** What is new and what to press: here first, then in Android's window. */
export function offer() {
  if (!update.next || $('dialog[open] .up-sheet')) return;
  sheet(`Skynet ${nice(update.next.version)}`, (b) => {
    const steps = ['Натисни «Оновити» внизу', ...(update.allowed ? [] : ['Телефон спитає дозвіл. Увімкни його й повернись']), 'Підтвердь у вікні Android', 'Потім «Відкрити»'];
    b.innerHTML = `<div class="up-sheet">${mascot(104)}${list(update.next.notes)}<ol class="up-steps">${steps.map((s) => `<li>${esc(s)}</li>`).join('')}</ol><div data-upd="main">${main()}</div><p class="muted">Усе твоє лишиться на місці</p></div>`;
  });
}

/** The first start of a new version. */
async function greet() {
  const now = await myVersion(), { seen, version, notes } = kept();
  if (seen === now) return;
  await keep({ seen: now });
  if (!seen || !newer(now, seen)) return; // just installed: there is another welcome for that
  // after the sign-in, the finger lock and any other question
  for (let quiet = 0; quiet < 3; await new Promise((r) => setTimeout(r, 300))) quiet = document.hidden || !$('#boot')?.hidden || $('dialog[open],.welcome') ? 0 : quiet + 1;
  sheet('Skynet оновився', (b, close) => {
    b.innerHTML = `<div class="up-sheet up-hi">${mascot(150)}<h3>Привіт! Тепер у тебе Skynet ${esc(nice(now))}</h3>${version === now && lines(notes).length ? `<p class="muted">Що нового</p>${list(notes)}` : '<p class="muted">Усе твоє на місці</p>'}${btn('Чудово', 'check', '', true)}</div>`;
    $('.btn', b).onclick = close;
  });
}

/** While it downloads only the number changes: a button made anew each percent would play its entrance again and blink. */
function redraw(b) {
  const how = b.dataset.upd, t = document.createElement('template');
  t.innerHTML = how === 'main' ? `<div data-upd="main">${main()}</div>` : how === 'badge' ? badge() : line();
  const now = t.content.firstElementChild, [old, fresh] = [b, now].map((x) => $('[data-pc]', x));
  if (now.tagName !== b.tagName) return b.replaceWith(now);
  if (old && fresh) { old.textContent = fresh.textContent; old.closest('.up-bar')?.style.setProperty('--p-done', `${percent()}%`); return; }
  for (const a of now.attributes) if (b.getAttribute(a.name) !== a.value) b.setAttribute(a.name, a.value);
  b.replaceChildren(...now.childNodes);
}

/** Android 13 and newer shows nothing from an app the person has not allowed. Asked once, in words, before Android's own window. */
async function mayTell() {
  if (kept().asked || await native('notify.allow')) return;
  for (let quiet = 0; quiet < 10; await new Promise((r) => setTimeout(r, 500))) quiet = document.hidden || !$('#boot')?.hidden || $('dialog[open],.welcome,.hey') ? 0 : quiet + 1;
  await keep({ asked: true });
  notice({ id: 'tell', kind: 'ask', title: 'Сповіщати про нові версії?', text: 'Напишу, щойно вийде оновлення, навіть коли Скайнет закритий', tab: '', action: ['Так', () => native('notify.allow', { ask: true }).catch((e) => toast(e.message))] });
}

/** Looks for a new version when the app is opened and while it stays open, once in ten minutes. */
export function watchUpdates() {
  const look = () => { if (!document.hidden && Date.now() - update.at > OFTEN) { update.at = Date.now(); check().catch(() => { update.at = Date.now() - OFTEN + SOON; }); } };
  look(); document.addEventListener('visibilitychange', look); setInterval(look, 6e4);
  greet().then(mayTell).catch((e) => console.warn(e.message));
  document.addEventListener('click', (e) => {
    const what = e.target.closest('[data-up]')?.dataset.up;
    if (what === 'go') offer();
    else if (what === 'install') install();
    else if (what === 'look') check().then(() => { if (!update.next) toast('У тебе найновіша версія'); }, (x) => toast(x.message));
  });
  document.addEventListener('change', async (e) => { // «Ранні оновлення»
    if (!('early' in e.target.dataset)) return;
    try { await native('update.early', { on: e.target.checked }); await check(); } catch (x) { toast(x.message); }
  });
  on('update', () => $$('[data-upd]').forEach(redraw));
}
export const badge = () => (update.next ? `<button type="button" class="round up" data-upd="badge" data-up="go" aria-label="Оновити до ${esc(nice(update.next.version))}">${update.part === null ? icon('download', 20) : `<small data-pc>${percent()}%</small>`}</button>` : '<span data-upd="badge" hidden></span>');
export const line = () => `<div class="set" data-upd="line" data-words="версія оновлення"><span><b>Версія ${esc(nice(update.version))}</b><small${update.part !== null ? ' data-pc' : ''}>${update.part !== null ? `Завантажую, ${percent()}%` : update.next ? `Є нова: ${esc(nice(update.next.version))}` : 'Нові версії приходять самі'}</small></span>${update.next ? btn('Оновити', 'download', 'data-up="go"', true) : btn('Перевірити', 'rotate-ccw', 'data-up="look"')}</div>`;
export async function about() {
  await myVersion();
  const early = await native('update.early');
  return `${line()}<div class="set" data-words="бета ранні оновлення тест"><span><b>Ранні оновлення</b><small>Нова версія приходить тобі першою, ще до всіх. У ній можуть бути помилки</small></span><label class="sw"><input type="checkbox" data-early aria-label="Ранні оновлення" ${early ? 'checked' : ''}><i></i></label></div>`;
}
