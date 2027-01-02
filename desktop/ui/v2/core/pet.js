// The mascot on the desktop (ui/pet.html, its own small window) and everything it hears from the app:
// when Skynet works, talks or asks, what it has to say, and what the person chose for it in the settings.
// It helps with the same words and buttons the island shows, so there is one place to answer from anywhere.
import { host, api } from './host.js';
import { on, toast, dayKey } from './lib.js';
import { pref, setPref } from './prefs.js';
import { tasks } from './tasks.js';
import { openTab } from './shell.js';
import { sendToChat } from '../tabs/chat.js';

/** Its moves, for buttons and rules: id -> [name, how long one takes in ms]. */
export const MOVES = { dance: ['Танець', 6000], wave: ['Привітатись', 2700], celebrate: ['Святкує', 3000], think: ['Думає', 4000], sleep: ['Спить', 6000], sit: ['Сідає', 5000], work: ['Працює', 6000],
  palm: ['Під пальмою', 9000], fish: ['Рибалить', 9000], dj: ['Діджей', 6000], snow: ['Сніжка', 6000], flip: ['Сальто', 3000], float: ['Медитує', 7000], sneeze: ['Чхає', 3000], sweep: ['Підмітає', 6000] };
/** The palm is for summer; a choice made earlier stays visible. */
export const movesNow = (chosen, now = new Date()) => Object.fromEntries(Object.entries(MOVES).filter(([id]) => id !== 'palm' || id === chosen || [5, 6, 7].includes(now.getMonth())));
/** What it can react to. */
export const WHEN = { flow: 'Сценарій завершився', music: 'Грає музика', think: 'Агент думає', idle: 'Ніхто не торкався 10 хв', battery: 'Сідає батарея', due: 'Настав час справи', game: 'Відкрилась гра' };

const tauri = () => window.__TAURI__?.core;
const desk = (action, more) => tauri().invoke('desk_window', { action, ...more }).catch(() => {});
const bc = 'BroadcastChannel' in window ? new BroadcastChannel('skynet-pet') : null;
const send = (m) => bc?.postMessage(m);
let shown = false, working = null, answering = null, talking = '', question = null, bubble = null, count = 0;

/** What it says beside itself. While the person looks at the app itself, the app says it and the mascot only reacts. */
function speak({ text, actions = [], ms = 9000, keep = false, always = false }) {
  if (!shown || !pref('petTalk') || (!always && document.hasFocus())) return;
  bubble = { id: ++count, actions: actions.slice(0, 2) };
  send({ type: 'say', id: bubble.id, text: String(text).slice(0, 150), actions: bubble.actions.map((a) => a.label), ms: keep ? 0 : ms });
}
const react = (kind) => shown && send({ type: 'react', kind });
const rule = (what) => pref('petRules').find((r) => r[0] === what)?.[1] || '';
const conf = () => send({ type: 'conf', size: pref('petSize'), stay: pref('petStay'), menu: pref('petMenu'), name: pref('petName'), rules: { music: rule('music'), think: rule('think'), idle: rule('idle') } });
export const petMove = (move) => {
  const now = move === 'palm' && ![5, 6, 7].includes(new Date().getMonth()) ? 'sit' : move; // no beach in winter, whatever was chosen
  if (shown && MOVES[now]) send({ type: 'move', move: now });
};
/** Something happened; the lasting things (music, thinking, nobody here) the pet's own window sees by itself. */
export const petEvent = (what) => petMove(rule(what));
const mode = () => shown && send({ type: 'mode', work: !!(working || answering), voice: talking });
function ask() {
  if (!question) { bubble = null; send({ type: 'hush' }); react('answered'); return; }
  const { run, id, label, detail } = question;
  const say = (approved) => () => api(`/runs/${run}/approvals/${id}`, 'POST', { approved }).catch((e) => toast(e.message));
  react('ask');
  speak({ text: `Дозволити? ${label}${detail ? `: ${detail}` : ''}`, keep: true, actions: [{ label: 'Так', run: say(true) }, { label: 'Ні', run: say(false) }] });
}
function today() {
  const left = tasks.of(dayKey()).filter((t) => !t.done), names = left.slice(0, 3).map((t) => (t.time ? `${t.time} ${t.title}` : t.title)).join(', ');
  speak({ always: true, text: left.length ? `На сьогодні: ${names}${left.length > 3 ? ` і ще ${left.length - 3}` : ''}` : 'На сьогодні справ немає. Можна танцювати', actions: [{ label: 'Показати', run: () => openTab('morning') }] });
}

if (bc) bc.onmessage = ({ data: m }) => {
  if (m.type === 'hello') { conf(); mode(); if (question) ask(); }
  else if (m.type === 'press') { const a = bubble?.id === m.id && bubble.actions[m.i]; if (a) { bubble = null; a.run(); if (/чат|показати|відкрити/i.test(a.label)) desk('focus_main'); } }
  else if (m.type === 'set' && ['pet', 'petSize', 'petStay'].includes(m.key)) setPref(m.key, m.value);
  else if (m.type === 'today') today();
  else if (m.type === 'files' && m.files?.length) { sendToChat('Подивись ці файли й коротко скажи, що в них', m.files); speak({ always: true, text: 'Беру, зараз гляну' }); }
};

function apply() {
  if (!tauri() || !host.real || host.phone) return;
  shown = pref('pet');
  desk(shown ? 'pet_show' : 'pet_hide');
  if (shown) conf();
}
export function startPet() {
  let soon = 0;
  on('host', () => { clearTimeout(soon); soon = setTimeout(apply, 2500); }); // the window itself opens first
  on('prefs', (k) => { if (k === '*' || k === 'pet') apply(); else if (/^pet[A-Z]/.test(k) && k !== 'petTalk') conf(); });
  on('work', (w) => { working = w; mode(); });
  on('agent', (a) => { answering = a; mode(); });
  on('talk', (state) => { talking = state || ''; mode(); });
  on('question', (q) => { if (q?.id === question?.id) return; question = q; ask(); });
  on('flow-over', ({ ok }) => (ok ? petEvent('flow') : react('error')));
  on('due', () => petEvent('due'));
  navigator.getBattery?.().then((b) => {
    let told = false;
    const look = () => { if (b.charging || b.level > .2) told = false; else if (!told) { told = true; petEvent('battery'); } };
    b.addEventListener('levelchange', look); b.addEventListener('chargingchange', look); look();
  }).catch(() => {});
  on('run-over', ({ ok, steps, title }) => {
    if (!ok) react('error'); else if (steps) react('done');
    if (steps || !ok) speak({ text: `${ok ? 'Готово' : 'Не вийшло'}: ${title}`, actions: [{ label: 'Чат', run: () => openTab('chat') }] });
  });
  on('say', (n) => {
    if (question) return; // a question waits for its answer
    if (!['check', 'triangle-alert', 'zap', 'workflow'].includes(n.icon) && !(n.icon === 'bell' && rule('due'))) react(n.keep ? 'alert' : 'message');
    speak(n);
  });
}
