// The small core of the phone app. The interface is the one from the computer (desktop/ui/v2) and asks the same questions;
// on a computer the Skynet core answers them over HTTP, here this file does.
import { native, heard } from './native.js';
import { openSecret, openData, read, write, data, one } from './keep.js';
import { plan, facts, shown, alarms, ring } from './plan.js';
import * as account from './account.js';
import * as brain from './brain.js';
import { notice } from './notice.js';

let about = {};
const none = (status = 404, message = 'На телефоні цього немає') => { throw Object.assign(new Error(message), { status }); };
const task = async (id, b) => shown(await plan.change(id, b));

/* [method, path, answer(match, body, query)] */
const ROUTES = [
  ['GET', /^ui-state$/, () => read('state')],
  ['PUT', /^ui-state$/, (_, b) => write('state', b.set, b.remove)],
  ['GET', /^chats$/, async () => Object.values(await read('chats'))],
  ['PUT', /^chats$/, (_, b) => write('chats', Object.fromEntries(b.changed.map((c) => [c.id, structuredClone(c)])), b.deleted)],
  ['GET', /^tasks$/, () => plan.all().map(shown)],
  ['POST', /^tasks$/, async (_, b) => shown(await plan.add({ title: b.title, day: b.date, time: b.time, repeat: b.repeat, notes: b.notes }))],
  ['PATCH', /^tasks\/(\w+)$/, (m, b) => task(m[1], b)],
  ['DELETE', /^tasks\/(\w+)$/, (m) => plan.remove(m[1])],
  ['GET', /^agent\/memory$/, () => data.facts.map(({ id, text }) => ({ id, text }))],
  ['POST', /^agent\/memory$/, (_, b) => facts.put(0, b.text)],
  ['PUT', /^agent\/memory\/(\d+)$/, (m, b) => facts.put(m[1], b.text)],
  ['DELETE', /^agent\/memory\/(\d+)$/, (m) => facts.remove(m[1])],
  ['GET', /^agent\/journal$/, () => data.journal],
  ['GET', /^account\/local$/, () => ({ task: plan.local(), fact: facts.local(), scenario: null })],
  ['POST', /^account\/local$/, async (_, b) => {
    if (b.kind === 'task') return { id: await plan.put(b.id || '', b.data) };
    if (b.kind !== 'fact') return none(422);
    const id = String(b.id || '').split('@')[0];
    if (!b.data) { await facts.remove(id); return { id: '' }; }
    const f = await facts.put(id, b.data.text); return { id: `${f.id}@${f.created}` };
  }],
  ['GET', /^account\/usage$/, () => brain.usage()],
  ['*', /^account\/(.+)$/, (m, b, _, method, full) => account.route(method, full.slice(8), b)],
  ['GET', /^providers$/, () => brain.providers.list()],
  ['PUT', /^providers\/(\w+)$/, (m, b) => brain.providers.connect(m[1], b.api_key)],
  ['DELETE', /^providers\/(\w+)$/, (m) => brain.providers.disconnect(m[1])],
  ['GET', /^models$/, () => brain.providers.models()],
  ['POST', /^chat\/name$/, async (_, b) => ({ name: await brain.name(b) })],
  ['POST', /^runs$/, (_, b) => brain.start(b)],
  ['POST', /^runs\/(\w+)\/cancel$/, (m) => brain.cancel(m[1])],
  ['POST', /^runs\/(\w+)\/approvals\/(\w+)$/, (m, b) => brain.approve(m[1], m[2], b)],
  ['GET', /^health$/, () => ({ version: about.version, model: '' })],
  ['GET', /^capabilities$/, () => ({ note: 'Чат іде прямо до моделі з твоїм ключем. Ключі й вхід лежать у сховищі Android Keystore і нікуди не передаються.' })],
  ['GET', /^system\/qr$/, async (_, __, q) => ({ svg: await native('qr', { text: q.get('text') }) })],
  ['POST', /^system\/open-url$/, (_, b) => native('open', { url: b.url })],
  ['GET', /^system\/apps$/, () => native('apps')],
  ['POST', /^system\/apps\/(.+)\/launch$/, (m) => native('launch', { id: decodeURIComponent(m[1]) })],
  ['GET', /^system\/volume$/, async () => ({ level: await native('volume') })],
  ['PUT', /^system\/volume$/, (_, b) => native('volume', { level: b.level })],
  ['GET', /^system\/warmth$/, () => ({ percent: 0 })],
  ['PUT', /^system\/warmth$/, () => none(404, 'Тепло екрана міняється в налаштуваннях телефона')],
];

/* a WebView neither saves files nor always lets a page copy: Android does both */
HTMLAnchorElement.prototype.click = function click() {
  if (!this.download) { this.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })); return; }
  const name = this.download, read_ = new FileReader();
  fetch(this.href).then((r) => r.blob()).then((b) => { read_.onload = () => native('save', { name, type: b.type, data: read_.result.split(',')[1] }).catch((e) => console.warn(e.message)); read_.readAsDataURL(b); });
};
Object.defineProperty(navigator, 'clipboard', { value: { writeText: (text) => native('copy', { text }) } });

globalThis.skynetPhone = {
  async start() {
    await Promise.all([openSecret(), openData(), native('device').then((d) => { about = d; })]);
    await account.open();
    alarms();
  },
  async api(path, method = 'GET', body) {
    const [way, query = ''] = path.replace(/^\//, '').split('?'), full = path.replace(/^\//, '');
    for (const [how, re, run] of ROUTES) {
      const m = (how === '*' || how === method) && way.match(re);
      if (m) return (await run(m, body, new URLSearchParams(query), method, full)) ?? null;
    }
    return none();
  },
  async blob(path) {
    const photo = path.match(/^\/attachments\/picture\?name=(.*)$/)?.[1]; if (photo) return (await one('files', decodeURIComponent(photo).replace(/^phone:/, '')))?.url || none();
    const name = path.match(/^\/system\/app-icon\?name=(.*)$/)?.[1]; if (!name) none();
    const png = await native('app.icon', { id: decodeURIComponent(name) });
    return png ? `data:image/png;base64,${png}` : none();
  },
  stream: (path, signal, fn) => brain.follow(path.match(/^\/runs\/(\w+)\/events$/)?.[1], signal, fn),
  /** A picture or a text for the chat stays on the phone until it is sent to the model. */
  async upload(file) {
    const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`, keep = { name: file.name, type: file.type || '' };
    if (keep.type.startsWith('image/')) keep.url = await (await import('../core/lib.js')).shrinkImage(file, 1600);
    else if (/^text\/|json|xml|javascript|csv/.test(keep.type) || /\.(txt|md|csv|json|py|js|html|css|log|srt)$/i.test(file.name)) keep.text = (await file.text()).slice(0, 120000);
    else throw new Error(`«${file.name}»: на телефоні читаю фото й тексти. PDF і Word відкриє Скайнет на комп’ютері`);
    await write('files', { [id]: keep });
    return { path: `phone:${id}` };
  },
  speak: (text) => native('speak', { text }),
  hush: () => { native('hush').catch(() => {}); },
  listen(fn) {
    let over = false;
    const end = (how, value) => { if (!over) { over = true; how(value); } };
    fn.state('listening');
    native('listen', {}, (p) => { if (p.level !== undefined) fn.level?.(p.level); if (p.thinking && !over) fn.state('thinking'); }).then((t) => end(fn.done, t || ''), (e) => end(fn.fail, e.message));
    return { stop: () => native('listen.stop').catch(() => {}), cancel: () => { end(fn.done, ''); native('listen.cancel').catch(() => {}); } };
  },
  /** Called once before the interface opens: takes away what only a computer has, adds Defense. */
  async dress(tabs) {
    ['flows', 'plugins', 'modes', 'tidy', 'music', 'showonce', 'ears', 'history', 'week', 'apps', 'capsule', 'memory'].forEach((id) => delete tabs[id]);
    const [{ pref }, { beep }] = await Promise.all([import('../core/prefs.js'), import('../core/timer.js')]);
    const [{ WIDGETS }, { on, emit }, { timer }, { openTab }, { defense, guardApp }, { home }, { pcTab }, { watchUpdates }, { startWinter }] = await Promise.all([import('../tabs/home-widgets.js'), import('../core/lib.js'), import('../core/timer.js'), import('../core/shell.js'), import('./defense.js'), import('./home.js'), import('./pc.js'), import('./update.js'), import('./winter.js')]);
    ['pc', 'run', 'music'].forEach((id) => delete WIDGETS[id]);
    tabs.defense = defense; tabs.home = home; tabs.pc = pcTab;
    guardApp(); watchUpdates(); startWinter(); (await import('./alarm.js')).startAlarms(); (await import('./wake.js')).startWake();
    document.documentElement.classList.add('phone');
    const clock = () => ring(timer.on && !timer.paused ? Date.now() + timer.left * 1000 : 0);
    on('timer', clock); clock();
    heard('back', () => {
      const d = [...document.querySelectorAll('dialog[open]')].pop();
      if (d?.classList.contains('df-shut')) native('leave');
      else if (d) d.close();
      else if (document.querySelector('.settings .crumb:not([hidden]) [data-home]')) document.querySelector('.settings .crumb [data-home]').click();
      else if (document.body.classList.contains('drawer')) document.body.classList.remove('drawer');
      else if (document.body.classList.contains('editing')) document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      else if (document.querySelector('#main')?.className.split(' ')[0] !== 't-home') openTab('home');
      else native('leave');
    });
    heard('open', (id) => openTab(id));
    heard('ring', (r) => { if (pref('reminders')) { notice({ id: r.id, kind: 'remind', title: r.title, text: r.text, tab: 'morning' }); if (pref('beeps')) beep(); } });
    emit('phone');
  },
};

/* The keyboard makes the page lower. Android's WebView does not bring the field the person writes in back into sight, so do it here, on every tab and in every window. */
addEventListener('resize', () => requestAnimationFrame(() => {
  const el = document.activeElement; if (!el?.matches('input,textarea,[contenteditable]')) return;
  const r = el.getBoundingClientRect(); if (r.top < 0 || r.bottom > innerHeight - 12) el.scrollIntoView({ block: 'center' });
}));
