// The island (ui/isle/) and everything it needs from the app.
// While «острівець на робочому столі» is on, it lives in its own window over all programs and we talk
// to it over a BroadcastChannel; otherwise (and in a browser) the same island sits at the top of this window.
import { host, api, raw } from './host.js';
import { on, emit, store, uid, dayKey } from './lib.js';
import { pref, setPref } from './prefs.js';
import { tasks } from './tasks.js';
import { music } from './music.js';
import { timer } from './timer.js';
import { weather } from './weather.js';
import { apps } from './apps.js';
import { log } from './log.js';
import { openTab, tabName, handOver } from './shell.js';

const tauri = () => window.__TAURI__?.core;
const bc = 'BroadcastChannel' in window ? new BroadcastChannel('skynet-island') : null;
const origin = location.origin === 'null' ? '*' : location.origin;
const onDesk = () => host.real && !!tauri() && pref('deskIsle');
let frame = null, working = null, answering = null, pinned = null, question = null, asked = null;

/* ---------- to the island ---------- */
function send(msg) {
  if (frame) frame.contentWindow?.postMessage(msg, origin);
  else if (bc) bc.postMessage({ type: 'island-msg', msg });
}
const sendWeather = () => send({ type: 'skynet-weather', now: weather.now?.sample ? (host.real ? null : SAMPLE()) : weather.now });
// a browser without the forecast still shows what the page looks like
const SAMPLE = () => ({ t: -6, feels: -11, wind: 14, dir: 315, hum: 84, press: 752, icon: 'cloud-snow', city: weather.city, rise: '07:58', set: '16:01', uv: 1, rain: 2.4, tip: 'Скоро опади, вдягнись тепліше',
  hours: ['Зараз', '16:00', '18:00', '20:00', '22:00', '00:00', '02:00'].map((h, i) => ({ h, i: ['cloud-snow', 'cloud-snow', 'cloud', 'cloud', 'cloud-snow', 'cloud-sun', 'sun'][i], t: [-6, -6, -7, -8, -8, -9, -10][i] })), days: weather.now.days });
const sendTasks = () => send({ type: 'skynet-tasks', items: tasks.all().map((t) => ({ id: `r:${t.id}`, title: t.title, date: t.day, time: t.time, done: t.done })) });
const sendApps = () => send({ type: 'skynet-apps', items: apps.all().map((a) => ({ id: a.id, n: a.n, i: a.i, core: a.core || '' })) });
const LOOK = { clock: 'isleClock', weather: 'isleWeather', battery: 'isleBattery', seconds: 'isleSeconds', shapes: 'isleShapes', eyes: 'isleEyes', size: 'isleSize', face: 'isleFace', color: 'isleColor', liquid: 'isleLiquid', full: 'isleFull', games: 'isleGames', mini: 'isleMini', lyrics: 'isleLyrics', tab: 'isleTab', home: 'isleHome', show: 'isle' };
function sendLook() {
  const css = getComputedStyle(document.documentElement), v = (n) => css.getPropertyValue(n).trim();
  send({ type: 'skynet-look', ...Object.fromEntries(Object.entries(LOOK).map(([k, p]) => [k, pref(p)])), tint: { h: +v('--h') || 28, sat: +v('--sat') || 1, p: v('--p'), p1: v('--p1'), p2: v('--p2') },
    calm: pref('motion') !== 'full', model: store.get('model', '') || firstModel, persona: store.get('persona', '') });
}
let firstModel = '';
function sendActivity() {
  const stop = working?.actions?.find((a) => a.bad), pin = pinned && { label: pinned.text, quiet: true, btn: pinned.actions?.[0]?.label };
  const now = working ? { label: working.text, title: working.detail || '', steps: (working.steps || []).slice(-6).map((s) => ({ label: s.label, ok: s.ok })), btn: stop?.label, bad: true } : answering ? { ...answering, btn: answering.done ? '' : 'Стоп', bad: true } : pin;
  send({ type: 'skynet-activity', act: now ? { kind: 'agent', label: now.label, title: now.title || '', steps: now.steps || [], done: now.done, quiet: now.quiet, btn: now.btn || '', bad: !!now.bad }
    : timer.on ? { kind: 'timer', paused: timer.paused, time: timer.text(), left: timer.left, total: timer.total } : null });
}
const sendAsk = () => send({ type: 'skynet-ask', ask: question && { run: question.run, id: question.id, label: question.label || 'Дія на комп’ютері', detail: question.detail || '' } });
// on the desktop the island asks the core about music by itself
const sendMusic = () => { if (frame) send({ type: 'skynet-media', now: music.now && { ...music.now, position: music.position, at: Date.now(), src: 'system' }, ok: true }); };
const all = () => { sendLook(); sendWeather(); sendTasks(); sendApps(); sendActivity(); sendAsk(); sendMusic(); };

/* ---------- messages with buttons: the island shows them, what a button does stays here ---------- */
const waiting = new Map();
const MOOD = { check: 'glad', timer: 'alarm', 'triangle-alert': 'alarm', shield: 'ask' }, TONE = { timer: '#f2a33a', 'triangle-alert': '#e8836f', check: '#9fd6a6' };
/** {icon, text, sub, keep, ms, actions: [{label, run or href}]} */
function show(n) {
  if (!frame && !onDesk()) return false;
  const id = uid(); waiting.set(id, n); if (waiting.size > 20) waiting.delete(waiting.keys().next().value);
  const [title, sub] = n.sub ? [n.text, n.sub] : n.text.length > 44 && n.text.includes(': ') ? [n.text.slice(0, n.text.indexOf(': ')), n.text.slice(n.text.indexOf(': ') + 2)] : n.text.length > 60 ? ['Скайнет', n.text] : [n.text, ''];
  const acts = (n.actions || []).map((a, i) => (/^(Добре|Бачу)$/.test(a.label) ? { icon: 'check', name: a.label, main: true, i } : { label: a.label, i, main: n.actions.length === 1 || !!a.main }));
  send({ type: 'skynet-note', note: { id, hold: !!n.hold, mood: MOOD[n.icon] || 'look', alarm: n.icon === 'timer', tone: TONE[n.icon] || '', title, sub, tag: n.keep && !acts.length ? `${n.icon}:${n.text.replace(/\d+/g, '#')}` : '', ms: n.keep ? 0 : n.ms || 6000, actions: acts } });
  return true;
}
on('unsay', (n) => { for (const [id, x] of waiting) if (x === n) { waiting.delete(id); send({ type: 'skynet-note-off', id }); } });
function press({ id, i }) {
  const a = waiting.get(id)?.actions?.[i]; if (!a) return;
  waiting.delete(id);
  const was = tabName();
  if (a.href) { if (host.real) api('/system/open-url', 'POST', { url: a.href }).catch(() => {}); else open(a.href, '_blank', 'noopener'); } else a.run?.();
  if (tabName() !== was || /чат/i.test(a.label)) front();
}
/** The window comes to the front: the button on the desktop led into it. */
const front = () => { if (!frame && tauri()) tauri().invoke('desk_window', { action: 'focus_main' }).catch(() => {}); };

/* ---------- from the island ---------- */
const bare = (id) => String(id).replace(/^r:/, '');
function hear(m) {
  if (!m || typeof m.type !== 'string') return;
  if (m.type === 'skynet-tasks-hello' || m.type === 'skynet-activity-hello' || m.type === 'hello') all();
  else if (m.type === 'skynet-task-action') { if (m.action === 'delete') tasks.remove(bare(m.id)); else tasks.done(bare(m.id), m.done); }
  else if (m.type === 'skynet-tasks-changed') tasks.reload();
  else if (m.type === 'skynet-media-control') { if (m.action === 'next') music.next(); else if (m.action === 'prev') music.prev(); else music.toggle(); }
  else if (m.type === 'isle-set') { if (LOOK[m.key]) setPref(LOOK[m.key], m.value); }
  else if (m.type === 'isle-press') press(m);
  else if (m.type === 'isle-act') { if (working) working.actions?.find((a) => a.bad)?.run?.(); else if (answering) emit('chat-stop'); else pinned?.actions?.[0]?.run?.(); }
  else if (m.type === 'isle-app') { const a = apps.all().find((x) => x.id === m.id); if (a) { if (!host.real && a.url) open(a.url, '_blank', 'noopener'); apps.open(a); } }
  else if (m.type === 'isle-timer') { if (m.do === 'stop') timer.stop(); else if (m.do === 'pause') timer.pause(); else timer.start(Math.max(1, +m.sec || 300)); }
  else if (m.type === 'isle-note') { const l = store.get('notes', null) || []; const [title, ...rest] = String(m.text).split('\n'); l.unshift({ id: uid(), tab: 'Швидкі', title: title.slice(0, 80), text: (title.length > 80 ? m.text : rest.join('\n')).trim(), items: [] }); store.set('notes', l); emit('notes'); log.add('notebook-text', 'Нотатка з острівця'); }
  else if (m.type === 'isle-say') emit('chat-reply', { chat: asked, text: m.text });
  else if (m.type === 'isle-chat') { emit('chat-take', m.messages); front(); }
  else if (m.type === 'act' || m.type === 'skynet-island-act') {
    if (m.action === 'chat') { openTab('chat'); emit('open-chat', 'new'); }
    else if (m.action === 'settings') { sessionStorage.setItem('sk-settings', 'isle'); openTab('settings'); emit('settings-page'); front(); }
    else if (m.action === 'stop') emit('chat-stop');
    else if (m.action === 'focus' && frame) openTab('home');
  }
}
if (bc) bc.onmessage = (e) => { if (!frame) hear(e.data?.type === 'island-to-main' ? e.data.msg : e.data); };
addEventListener('message', (e) => { if (frame && e.source === frame.contentWindow) hear(e.data); });

/* ---------- the island inside the window ---------- */

// what the island's own pages ask the core; in a browser the app's sample data answers instead
function sample(path, method, body) {
  const item = (t) => ({ id: t.id, title: t.title, done: t.done, at: t.time ? `${t.day}T${t.time}` : null, schedule: { start: t.day, once: true, weekdays: [], time: t.time || null }, automations: [] });
  const [route, query] = path.split('?');
  if (route === '/tasks/agenda') return tasks.of(new URLSearchParams(query).get('day') || dayKey()).map(item);
  if (route === '/tasks' && method === 'GET') return tasks.all().map(item);
  if (route === '/tasks') tasks.add(body.title, body.time || '', body.date || dayKey());
  else if (route.startsWith('/tasks/')) { const id = route.slice(7); if (method === 'DELETE') tasks.remove(id); else tasks.done(id, body.done); }
  else if (route === '/agent/tools') return { tools: [] };
  return [];
}
let hostReady;
const ready = new Promise((r) => { hostReady = r; });
window.SkBackend = {
  ready, raw,
  get real() { return host.real; },
  async api(path, opts = {}) {
    const method = opts.method || 'GET', body = opts.body ? JSON.parse(opts.body) : undefined;
    return host.real ? api(path, method, body) : sample(path, method, body);
  },
};

/** The frame is large so the island can grow inside it; everything around the island lets clicks through. */
function fit() {
  const isle = frame?.contentWindow?.__isle; if (!isle) return;
  const w = frame.clientWidth, r = isle.rect(), m = 18, below = 72; // under it: waves and falling drops
  frame.style.clipPath = r ? `inset(0 ${Math.max(0, w - r.right - m)}px ${Math.max(0, frame.clientHeight - r.bottom - below)}px ${Math.max(0, r.left - m)}px)` : 'inset(0 50% 100% 50%)';
  document.body.classList.toggle('isle-open', isle.open);
}
on('scene', () => setTimeout(sendLook, 50));
function place() {
  if (frame) return;
  frame = document.createElement('iframe');
  frame.id = 'skisle'; frame.title = 'Острівець';
  frame.style.clipPath = 'inset(0 50% 100% 50%)'; // nothing until it has measured itself
  frame.allow = 'clipboard-write';
  frame.src = new URL('../../isle/index.html', import.meta.url).href;
  frame.onload = () => {
    const w = frame.contentWindow;
    if (!w.document?.getElementById('isle')) { unplace(); return; }
    w.__placed = fit; fit(); all(); setTimeout(() => { all(); fit(); }, 600);
  };
  document.body.append(frame);
  document.body.classList.add('own-isle');
}
// a click elsewhere in the window closes the opened island, as a click elsewhere in its own page does
document.addEventListener('pointerdown', () => { const w = frame?.contentWindow; w?.document.body?.dispatchEvent(new w.PointerEvent('pointerdown', { bubbles: true })); });
function unplace() { frame?.remove(); frame = null; document.body.classList.remove('own-isle', 'isle-open'); }

function apply() {
  const desk = onDesk();
  if (tauri() && host.real) {
    try { localStorage.setItem('skynet.islandDesk', desk ? '1' : '0'); } catch { /* storage is off */ }
    tauri().invoke('desk_window', { action: desk ? 'island_show' : 'island_hide' }).catch(() => { if (desk) place(); });
  }
  if (tauri() && host.real) tauri().invoke('desk_window', { action: 'main_stay', x: pref('stay') ? 1 : 0 }).catch(() => {});
  if (!desk) place(); else unplace(); // «показувати, коли нічого не відбувається» is kept by the island itself: work and questions still come
  document.body.classList.toggle('desk-isle', desk || !!frame);
  if (desk) all();
}

export function startIsland() {
  window.__isleBack = () => { setPref('isle', true); setPref('deskIsle', true); apply(); }; // «Повернути острівець» by the clock
  addEventListener('resize', fit);
  handOver(show);
  on('host', () => { hostReady(); apply(); api('/models').then((l) => { firstModel = l[0]?.id || ''; sendLook(); }).catch(() => {}); });
  if (!host.real) hostReady();
  on('prefs', (k) => { if (k === 'deskIsle' || k === 'isle' || k === 'stay' || k === '*') apply(); sendLook(); });
  on('tasks', sendTasks); on('apps', sendApps);
  on('question', (q) => { if (q?.id === question?.id) return; question = q; sendAsk(); });
  on('choice', (c) => { if (document.hasFocus() && tabName() === tabName('chat')) return; asked = c.chat; send({ type: 'skynet-choice', question: c.question, options: c.options.map(String) }); }); // the person is elsewhere
  on('isle-try', (what) => send({ type: 'skynet-demo', what }));
  on('music', sendMusic); on('weather', sendWeather); on('timer', sendActivity);
  on('work', (w) => { working = w; sendActivity(); }); on('pin', (n) => { pinned = n; sendActivity(); });
  on('shape', (s) => send({ type: 'skynet-shape', ...s }));
  on('agent', (a) => { answering = a; sendActivity(); });
  setInterval(() => { if (timer.on && !working && !answering) sendActivity(); }, 1000);
  apply();
}
