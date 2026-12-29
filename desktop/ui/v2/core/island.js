// The person's own island (ui/skynet-island-claude-refined.html) and everything it needs from the app.
// While «острівець на робочому столі» is on, it lives in its own window over all programs and we talk
// to it over a BroadcastChannel; otherwise (and in a browser) the same island sits at the top of this window.
import { host, api } from './host.js';
import { on, emit, pad, dayKey } from './lib.js';
import { pref } from './prefs.js';
import { tasks } from './tasks.js';
import { music } from './music.js';
import { timer } from './timer.js';
import { weather } from './weather.js';
import { openTab } from './shell.js';

const tauri = () => window.__TAURI__?.core;
const bc = 'BroadcastChannel' in window ? new BroadcastChannel('skynet-island') : null;
const origin = location.origin === 'null' ? '*' : location.origin;
const onDesk = () => host.real && !!tauri() && pref('deskIsle');
let frame = null, working = null, answering = null;

/* ---------- to the island ---------- */
function send(msg) {
  if (frame) frame.contentWindow?.postMessage(msg, origin);
  else if (bc) bc.postMessage({ type: 'island-msg', msg });
}
const WORDS = { sun: 'ясно', 'cloud-sun': 'мінливо', cloud: 'хмарно', 'cloud-fog': 'туман', 'cloud-rain': 'дощ', 'cloud-snow': 'сніг', 'cloud-lightning': 'гроза' };
function sendWeather() {
  const w = weather.now, t = w && !w.sample ? `${w.t}°` : '', d = w && !w.sample ? WORDS[w.icon] || '' : '';
  document.getElementById('wxT').textContent = t; document.getElementById('wxD').textContent = d;
  if (!frame) bc?.postMessage({ type: 'wx', t, d });
}
const sendTasks = () => send({ type: 'skynet-tasks', items: tasks.all().map((t) => ({ id: `r:${t.id}`, title: t.title, date: t.day, time: t.time, done: t.done })) });
const sendLook = () => send({ type: 'skynet-look', clock: pref('isleClock'), weather: pref('isleWeather'), battery: pref('isleBattery'), shapes: pref('isleShapes'), eyes: pref('isleEyes'), size: pref('isleSize') });
function sendActivity() {
  const now = working ? { label: working.text } : answering;
  send({ type: 'skynet-activity', act: now ? { kind: 'agent', label: now.label, done: now.done }
    : timer.on ? { kind: 'timer', label: timer.paused ? 'Таймер на паузі' : 'Таймер', time: timer.text() } : null });
}
// on the desktop the island asks the core about music by itself
const sendMusic = () => { if (frame) send({ type: 'skynet-media', now: music.now && { ...music.now, position: music.position, at: Date.now(), src: 'system' }, ok: true }); };
const all = () => { sendLook(); sendWeather(); sendTasks(); sendActivity(); sendMusic(); };

/* ---------- from the island ---------- */
const bare = (id) => String(id).replace(/^r:/, '');
function hear(m) {
  if (!m || typeof m.type !== 'string') return;
  if (m.type === 'skynet-tasks-hello' || m.type === 'skynet-activity-hello' || m.type === 'hello') all();
  else if (m.type === 'skynet-task-action') { if (m.action === 'delete') tasks.remove(bare(m.id)); else tasks.done(bare(m.id), m.done); }
  else if (m.type === 'skynet-tasks-changed') tasks.reload();
  else if (m.type === 'skynet-media-control') { if (m.action === 'next') music.next(); else if (m.action === 'prev') music.prev(); else music.toggle(); }
  else if (m.type === 'act' || m.type === 'skynet-island-act') {
    if (m.action === 'chat') { openTab('chat'); emit('open-chat', 'new'); }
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
  ready,
  async api(path, opts = {}) {
    const method = opts.method || 'GET', body = opts.body ? JSON.parse(opts.body) : undefined;
    return host.real ? api(path, method, body) : sample(path, method, body);
  },
};

/** The frame is large so the island can grow inside it; everything around the island lets clicks through. */
function fit(isl) {
  const w = frame.clientWidth, r = isl.getBoundingClientRect(), m = 14;
  const open = isl.classList.contains('is-open');
  const doc = frame.contentDocument, split = !open && doc.body.classList.contains('sk-split'); // the timer's drop sits beside it
  const right = split ? Math.max(r.right, w / 2 + 260) : r.right;
  frame.style.clipPath = `inset(0 ${Math.max(0, w - right - m)}px ${Math.max(0, frame.clientHeight - r.bottom - m)}px ${Math.max(0, r.left - m)}px round 0 0 36px 36px)`;
  document.body.classList.toggle('isle-open', open);
}
/** The island keeps its own design; inside the window it only takes the hue of the chosen background. */
function dress() {
  const doc = frame?.contentDocument; if (!doc?.head) return;
  const css = getComputedStyle(document.documentElement), h = +css.getPropertyValue('--h') || 28, sat = +css.getPropertyValue('--sat') || 1;
  const c = (s, l, a = 1) => `hsl(${h} ${(s * sat).toFixed(1)}% ${l}% / ${a})`;
  let tag = doc.getElementById('sk-tint');
  if (!tag) { tag = doc.createElement('style'); tag.id = 'sk-tint'; doc.head.append(tag); }
  const vars = { '--glass': c(17, 9), '--glass-2': c(17, 12), '--glass-3': c(17, 15), '--glass-4': c(17, 19), '--island-top': c(17, 6.5), '--island-bot': c(17, 9.5),
    '--cream': c(55, 91), '--cream-2': c(26, 77), '--cream-3': c(12, 60), '--line': c(100, 90, 0.1), '--sk-acc': css.getPropertyValue('--p') };
  const lit = `linear-gradient(180deg,${css.getPropertyValue('--p1')},${css.getPropertyValue('--p2')})`;
  tag.textContent = `:root{${Object.entries(vars).map(([k, v]) => `${k}:${v}!important`).join(';')}}.island{border-color:${c(30, 32)}!important}.meta-r time,.seg .ind{background:${lit}!important}`;
}
on('scene', () => setTimeout(dress, 50));
function place() {
  if (frame) return;
  frame = document.createElement('iframe');
  frame.id = 'skisle'; frame.title = 'Острівець';
  frame.style.clipPath = 'inset(0 50% 100% 50%)'; // nothing until it has measured itself
  frame.src = `${location.pathname.includes('/v2/') ? '../' : ''}skynet-island-claude-refined.html?embedded=1`;
  frame.onload = () => {
    const isl = frame.contentDocument?.querySelector('.island');
    if (!isl) { frame.remove(); frame = null; document.body.classList.remove('own-isle'); return; }
    new ResizeObserver(() => fit(isl)).observe(isl);
    new MutationObserver(() => setTimeout(() => frame && fit(isl), 80)).observe(frame.contentDocument.body, { attributes: true, attributeFilter: ['class'] });
    addEventListener('resize', () => frame && fit(isl));
    frame.contentWindow.addEventListener('transitionend', () => fit(isl));
    dress(); all(); setTimeout(() => { dress(); all(); fit(isl); }, 600);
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
  if (!desk && pref('isle')) place(); else unplace();
  // the app's own strip now only carries messages and the agent's work, at the bottom
  document.body.classList.toggle('desk-isle', desk || !!frame);
  if (desk) all();
}

export function startIsland() {
  for (const id of ['wxT', 'wxD']) { const s = document.createElement('span'); s.id = id; s.hidden = true; document.body.append(s); }
  on('host', () => { hostReady(); apply(); });
  if (!host.real) hostReady();
  on('prefs', (k) => { if (k === 'deskIsle' || k === 'isle' || k === 'stay' || k === '*') apply(); sendLook(); });
  on('tasks', () => { sendTasks(); });
  on('music', sendMusic); on('weather', sendWeather); on('timer', sendActivity);
  on('work', (w) => { working = w; sendActivity(); });
  on('shape', (s) => send({ type: 'skynet-shape', ...s }));
  on('agent', (a) => { answering = a; sendActivity(); });
  setInterval(() => { if (timer.on && !working && !answering) sendActivity(); }, 1000);
  apply();
}
