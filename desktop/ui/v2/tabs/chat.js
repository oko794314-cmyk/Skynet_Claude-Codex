// Chat with the agent. In the app a message starts a real run of the Skynet core (steps, approvals, Stop);
// in a browser there is no model, so only things Home can do itself are done, and it says so.
import { inEnglish } from '../core/i18n.js';
import { $, icon, esc, store, emit, on, uid, toast, sheet, calm, plural } from '../core/lib.js';
import { btn, mascot, ask } from '../core/page.js';
import { host, api, stream } from '../core/host.js';
import { openTab, hasTab, pin, say as say2island } from '../core/shell.js';
import { ears } from '../core/ears.js';
import { canSay } from '../core/yes.js';
import { log } from '../core/log.js';
import { playSound } from '../core/jingle.js';
import { run as runAct, openUrl } from '../core/actions.js';
import { levels } from '../core/sound.js';
import { tasks } from '../core/tasks.js';
import { parse } from './home-commands.js';
import { say, hush, listen, reader } from '../core/voice.js';
import { composer } from './composer.js';
import { card, question, told, view } from './cards.js';
import { pref } from '../core/prefs.js';
import { session } from '../core/session.js';
import { tier, TASKS } from './plans.js';
import { write, flat, act as inText } from './rich.js';
import { take, attached, fill, step as toStep, zoom } from './pictures.js';

let chats = store.get('chats', []), current = chats[0]?.id || null, pending = null;
let live = null; // the answer being produced: {chat, msg, runId, abort}
const save = () => { if (!store.set('chats', chats)) toast('Сховище заповнене, старі чати можуть не зберегтися'); };
// A reload loses the stream. Stop such answers and tell the core to drop them, or it keeps waiting and the next message hangs.
// (`run` is what survives: sync.js drops `busy` when it loads chats.)
chats.forEach((c) => c.messages.forEach((m) => { if (!m.busy && !m.run) return; if (m.run && host.real) api(`/runs/${m.run}/cancel`, 'POST').catch(() => {}); m.busy = false; m.stopped = true; delete m.approval; delete m.run; }));
const touch = () => { save(); emit('chats'); };
const byId = (id) => chats.find((c) => c.id === id);
/** The name before the model has thought of one: the person's own words, cut between words. */
function nameOf(text) {
  const t = text.replace(/https?:\/\/(www\.)?([^\s/]+)\S*/g, '$2').replace(/^\s*((привіт|вітаю|слухай|чуєш|скайнет|будь ласка|можеш|skynet|please|hey|hi)(?![\p{L}\d])[\s,!.]*)+/iu, '').replace(/\s+/g, ' ').trim() || text.trim();
  const s = t.length > 40 ? `${t.slice(0, 40).replace(/\s+\S*$/, '').replace(/[\s,.:;-]+$/, '')}…` : t.replace(/[.!]+$/, '');
  return s ? s[0].toUpperCase() + s.slice(1) : 'Новий чат';
}
/** After an answer the chat names itself, once. A name the person gave is never touched. */
async function nameIt(chat, msg) {
  if (!chat.auto || !host.real || msg.stopped || msg.error || !(msg.text || msg.choice)) return;
  const words = chat.messages.filter((m) => m.role === 'user').map((m) => m.text || m.files?.map((f) => f.name).join(', ') || '').join('\n');
  if (words.length < 12) return; // «привіт»: what it is about comes with the next message
  chat.auto -= 1; // two tries: a chat without a network keeps the person's words
  try {
    const { name } = await api('/chat/name', 'POST', { model: store.get('model', '') || (await api('/models'))[0]?.id || '', text: words.slice(0, 1500), answer: (msg.text || msg.choice?.question || '').slice(0, 800) });
    const now = byId(chat.id); if (!now || now.auto === undefined || !name) return; // deleted or renamed meanwhile
    now.title = name; delete now.auto; touch(); emit('chat-changed');
  } catch { if (!chat.auto) delete chat.auto; }
}
/** A message as the model reads it: the words, what was shown, and the files. On the phone the files carry photos too. */
function forModel(m) {
  const pics = host.phone ? [] : (m.files || []).map((f) => f.pic).filter((p) => p && !p.startsWith('data:'));
  const [photos, files] = [[], []];
  (m.paths || []).forEach((p) => (pics.includes(p.split(/[\\/]/).pop()) ? photos : files).push(p));
  const words = m.text || m.choice?.question || (pics.length ? 'Подивись на фото' : m.files?.length ? 'Подивись на файл' : '');
  return { role: m.role, content: words + (m.cards || []).map(told).join('') + (photos.length ? `\nФото: ${photos.join('; ')}` : '') + (files.length ? `\nФайли: ${files.join('; ')}` : ''), ...(pics.length ? { images: pics } : {}) };
}

on('chats-remote', () => { // another device added something; the answer being written now stays the same object
  chats = store.get('chats', []).map((c) => (live?.chat === c.id && byId(c.id)) || c);
  if (current && !byId(current)) current = null;
  emit('chats'); emit('chat-changed');
});

/** Other places hand work over to the chat through this. */
export function sendToChat(text, files = []) { 
  if (!hasTab('chat')) return toast(`У цілому додатку це піде в Чат: «${text.slice(0, 60)}»`); // a tab shown on its own page
  current = null; pending = { text, files }; openTab('chat'); emit('chat-pending'); }

/* ---------- producing an answer (keeps going while another tab is open) ---------- */
const changed = () => { save(); emit('chat-changed'); tell(); toLine(); };
/** The island shows what the answer in progress is doing. */
function tell() {
  const m = live?.msg;
  emit('agent', m ? { label: m.approval ? 'Чекаю твого дозволу' : [...m.steps].reverse().find((s) => s.ok === undefined)?.label || (m.text ? 'Пишу відповідь' : m.status || 'Думаю') } : null);
}
function demo(msg, text) {
  const { acts } = parse(text, levels);
  const lines = acts.map((a) => {
    if (a.type === 'task') { tasks.add(a.rest, a.time, a.day); return `Додав справу «${a.rest}»${a.time ? ` на ${a.time}` : ''}`; }
    if (a.type === 'level') return runAct({ kind: a.key, value: a.to });
    if (a.type === 'timer') return runAct({ kind: 'timer', value: Math.round(a.sec / 6) / 10 });
    if (a.type === 'scene') return runAct({ kind: 'scene', value: a.id });
    if (a.type === 'music') return runAct({ kind: 'music', value: a.do });
    if (a.type === 'app') return runAct({ kind: 'app', value: a.app.id });
    return '';
  }).filter(Boolean);
  msg.steps = lines.map((t) => ({ label: t, ok: true }));
  return lines.length ? 'Готово.' : 'Тут, у браузері, немає моделі, тому відповісти на це я не можу. У додатку на ноутбуці це повідомлення піде справжньому агенту. Прості речі роблю й тут: «таймер 10 хв», «нагадай о 19:00 подзвонити», «зроби тихіше».';
}

async function answer(chat, text) {
  const msg = { id: uid(), role: 'assistant', text: '', steps: [], busy: true, at: Date.now() };
  chat.messages.push(msg);
  const mine = (live = { chat: chat.id, msg, abort: new AbortController() });
  changed();
  const finish = () => { msg.busy = false; delete msg.run; delete msg.approval; delete msg.allowRest; if (live === mine) live = null; touch(); emit('chat-changed'); tell(); toLine(); if (msg.choice) emit('choice', { chat: chat.id, ...msg.choice }); nameIt(chat, msg); };
  // The month's tasks of «Про» and «Макс». Counted on this device only.
  const most = TASKS[tier()];
  if (most) {
    const month = new Date().toISOString().slice(0, 7), key = `tasks-month:${session.me.id}`;
    let used = store.get(key, {});
    if (used.month !== month) used = { month, n: 0 };
    if (used.n >= most) { msg.text = `У тарифі «${tier()}» ${most} завдань на місяць, і вони закінчились. Нові будуть з 1 числа, або обери вищий тариф в Акаунті.`; return finish(); }
    store.set(key, { month, n: used.n + 1 });
  }
  if (!host.real) {
    await new Promise((r) => setTimeout(r, 500));
    if (mine.abort.signal.aborted) return;
    msg.text = demo(msg, text); log.add('message-square', `Чат: ${text.slice(0, 60)}`); return finish();
  }
  let loud = null;
  try {
    loud = talk.on || pref('readAloud') ? reader({ start: () => talk.on && talkTo('Кажу'), done: () => { if (talk.on && talk.rec) talkTo('Слухаю'); } }) : null;
    talk.loud = loud;
    const model = store.get('model', '') || (await api('/models'))[0]?.id || 'none'; // without a model the core still does plain commands
    const persona = [store.get('persona', ''), inEnglish() ? 'Answer in English.' : ''].filter(Boolean).join('\n');
    const history = chat.messages.filter((m) => m !== msg && (m.text || m.cards || m.choice || m.files?.length)).map(forModel);
    const r = await api('/runs', 'POST', { model, messages: [...(persona ? [{ role: 'system', content: persona }] : []), ...history] });
    mine.runId = msg.run = r.id;
    if (mine.abort.signal.aborted) { await api(`/runs/${r.id}/cancel`, 'POST'); return; }
    await stream(`/runs/${r.id}/events`, mine.abort.signal, (kind, d) => {
      if (kind === 'message.delta') { msg.text += d.text; loud?.feed(msg.text); }
      else if (kind === 'message.completed') msg.text = d.text;
      else if (kind === 'tool.started') msg.steps.push({ label: d.label });
      else if (kind === 'tool.finished') { const s = [...msg.steps].reverse().find((x) => x.label === d.label && x.ok === undefined); if (s) s.ok = d.ok; }
      else if (kind === 'agent.status') msg.status = d.label;
      else if (kind === 'recipe') msg.recipe = { run: r.id, steps: d.steps, keep: d.keep };
      else if (kind === 'card') { // the agent looked at its own marks and moved them: the same picture is not shown twice
        const l = (msg.cards ||= []), i = d.key ? l.findIndex((x) => x.kind === d.kind && x.key === d.key) : -1;
        if (i >= 0) l[i] = d; else l.push(d);
        mine.view = null;
      }
      else if (kind === 'look') mine.view = d; // only while it is being looked at, never saved
      else if (kind === 'choice') msg.choice = { question: d.question, options: d.options };
      else if (kind === 'approval.requested') {
        if (msg.allowRest && !d.always_confirm) api(`/runs/${r.id}/approvals/${d.id}`, 'POST', { approved: true }).catch((e) => toast(e.message));
        else { msg.approval = d; if (talk.on) loud?.note(`Потрібен твій дозвіл: ${d.label}. ${canSay(d) ? 'Скажи «дозволяю» або «ні».' : 'Натисни кнопку сам.'}`); }
      }
      else if (kind === 'approval.resolved') delete msg.approval;
      else if (kind === 'error') msg.error = d.message;
      else if (kind === 'run.status' && d.status === 'cancelled') msg.stopped = true;
      changed();
    });
    log.add('message-square', `Чат: ${text.slice(0, 60)}`);
    if (msg.stopped || !(msg.text || msg.error)) loud?.drop(); else loud?.end(msg.text || (talk.on ? `Не вийшло. ${msg.error}` : ''));
  } catch (e) { if (talk.on && live === mine) loud?.end(`Не вийшло. ${e.message}`); else loud?.drop(); if (!mine.abort.signal.aborted) msg.error = e.message; }
  finish();
}

function stop() {
  hush();
  if (!live) return;
  const l = live; live = null;
  l.abort.abort();
  l.msg.stopped = true; l.msg.busy = false; delete l.msg.run; delete l.msg.approval; delete l.msg.allowRest; // stopping is not an error
  tell();
  if (l.runId) api(`/runs/${l.runId}/cancel`, 'POST').catch((e) => toast(e.message));
  touch(); emit('chat-changed'); toLine();
}

on('chat-stop', stop);
on('chat-reply', ({ chat, text }) => { if (live) return; if (byId(chat)) current = chat; send(text); emit('chats'); }); // an option picked on the island
on('chat-take', (messages) => { // a talk begun on the island goes on here
  const chat = { id: uid(), title: nameOf(messages[0].text), auto: 2, at: Date.now(), messages: messages.map((m) => ({ id: uid(), at: Date.now(), steps: [], ...m })) };
  chats.unshift(chat); current = chat.id; touch(); openTab('chat'); emit('open-chat', chat.id);
});

/** The person's yes or no to what the agent asks right now. */
async function decide(m, yes, rest = false, more = {}) {
  const a = m?.approval; if (!a || !live?.runId) return;
  if (rest) m.allowRest = true;
  delete m.approval; changed();
  try { await api(`/runs/${live.runId}/approvals/${a.id}`, 'POST', { approved: yes, ...more }); } catch (err) { toast(err.message); }
}

/* ---------- the line over all programs (ui/quick.html) talks in the same conversation ---------- */
const line = 'BroadcastChannel' in window ? new BroadcastChannel('skynet-quick') : null;
/** The same message in short, for the windows over all programs. */
function brief(m) {
  const a = m.approval, what = a && (typeof a.args === 'string' ? a.args : Object.entries(a.args || {}).map(([k, v]) => `${k}: ${typeof v === 'string' ? v : JSON.stringify(v)}`).join('\n').slice(0, 1200));
  return { steps: m.steps, busy: !!m.busy, error: m.error, stopped: !!m.stopped, choice: m.choice, approval: a && a.tool !== 'pay' ? { label: a.label, what } : undefined, pay: a?.tool === 'pay' ? `Чекаю на оплату ${a.args?.sum || ''}: підтверди повзунком у вікні SkyNet` : '', cards: m.cards?.length || 0, status: m.status };
}
/* A question about a part of the screen (ui/zone.html) is an ordinary message with a photo, in a chat of its own. */
let area = null, waiting = null; // area: {id, chat} of the selection being asked about; waiting: a question that lets the running task finish
function toZone() {
  const m = area && byId(area.chat)?.messages.at(-1);
  if (m?.role === 'assistant') line.postMessage({ zone: { id: area.id, text: m.text, ...brief(m) } });
}
async function look(d) {
  if (live && live.chat !== area?.chat) { waiting = d; return line.postMessage({ zone: { id: d.id, wait: true } }); }
  waiting = null;
  if (live) stop();
  if (area?.id !== d.id || !byId(area.chat)) {
    const chat = { id: uid(), title: nameOf(d.text), auto: 2, at: Date.now(), messages: [] };
    chats.unshift(chat); area = { id: d.id, chat: chat.id };
  }
  current = area.chat;
  const chat = byId(area.chat), p = d.photo;
  chat.at = Date.now();
  chat.messages.push({ id: uid(), role: 'user', text: d.text, files: p ? [{ name: 'Місце на екрані', size: p.size, pic: p.name }] : [], paths: p ? [p.path] : [], at: chat.at });
  touch(); emit('chat-changed');
  await answer(chat, d.text);
}
function toLine() {
  if (!line) return;
  toZone();
  if (waiting && !live) { const d = waiting; waiting = null; setTimeout(() => look(d)); }
  const list = byId(current)?.messages || [], m = list.at(-1);
  if (m?.role !== 'assistant') return;
  const b = brief(m);
  line.postMessage({ state: { asked: list.at(-2)?.text || '', msg: { ...b, text: b.pay || flat(m.text) + (b.cards ? '\n(картинки й картки у вікні SkyNet)' : '') } } });
}
if (line) line.onmessage = async ({ data: d }) => {
  if (d.ask) { await send(d.ask); }
  else if (d.look) look(d.look);
  else if (d.leave) { if (waiting?.id === d.leave) waiting = null; }
  else if (d.zoneStop) { if (live && (waiting || live.chat === area?.chat)) stop(); } // the one that is waited for, or the answer itself
  else if (d.zoneOpen) { if (byId(area?.chat)) { current = area.chat; openTab('chat'); emit('open-chat', current); } else openTab('chat'); }
  else if (d.zoneAllow !== undefined) { if (live && live.chat === area?.chat) decide(live.msg, d.zoneAllow); }
  else if (d.hello) toLine();
  else if (d.stop) stop();
  else if (d.fresh) { current = null; emit('chat-changed'); }
  else if (d.open) openTab('chat');
  else if (d.setup) { sessionStorage.setItem('sk-settings', 'quick'); sessionStorage.setItem('sk-quick', d.setup === 'my' ? 'mine' : 'flows'); openTab('settings'); emit('settings-page'); }
  else if (d.allow !== undefined) decide(byId(current)?.messages.at(-1), d.allow);
  else if (d.note) say2island({ icon: 'zap', text: d.note, always: true });
};

/* ---------- talking: listens, answers aloud, listens again, with no buttons in between ---------- */
const talk = { on: false, state: '', rec: null, loud: null };
let tab = ''; // on a phone the pill would cover the chat's own name, and the field below says the same
on('tab', (id) => { tab = id; if (host.phone && talk.on) talkTo(talk.state); });
const talkTo = (state) => {
  talk.state = state; emit('talk', state);
  if (!ears.record) pin(talk.on && !(host.phone && tab === 'chat') ? { icon: 'headphones', text: state || 'Розмова', actions: [{ label: 'Стоп', run: () => { stop(); endTalk(); } }] } : null); // seen from every tab
};
const toggle = () => { if (talk.on) { stop(); endTalk(); } else converse(); };
on('talk-key', toggle);
/** «Скайнет, прокидайся»: the talk begins, with what was said after the phrase as the first request. */
on('talk-wake', ({ text: first, command }) => { if (talk.on) return; if (command) { playSound('pop'); if (!live) return send(first); } playSound('pop'); openTab('chat'); converse(first.split(' ').length > 1 ? first : ''); });
/** One turn of the person. Skynet may still be speaking: the first words of the person silence it. */
const hear = (loud) => new Promise((res) => {
  let broke = false;
  const over = (x) => { talk.rec = null; emit('talk-words', ''); res(x); };
  talk.rec = listen({ state: (s) => talkTo(s !== 'listening' ? 'Розбираю' : loud?.on ? 'Кажу' : 'Слухаю'),
    words: (text) => { if (text && loud?.on) { broke = true; loud.drop(); talkTo('Слухаю'); } emit('talk-words', text); },
    level: (v) => emit('talk-level', v),
    done: (text) => over({ text, broke }), fail: (m) => { toast(m); over(null); } }, { turn: true, with: loud });
});
/** «пока», «ну все, дякую, бувай», «заверши розмову»: the whole phrase is a goodbye, not a word inside a request. */
export function farewell(text) {
  const t = String(text).toLowerCase().replace(/[^\p{L}\p{N}' ]+/gu, ' ').replace(/\s+/g, ' ').trim();
  const lead = '(?:(?:скайнет|skynet|скай|ну|все|всьо|ок|окей|добре|гаразд|ладно|супер|круто|дякую|спасибі|тоді|тобі|та|а|і|й|давай|друже|бро) )*';
  const tail = '(?: (?:скайнет|skynet|скай|друже|бро|дякую|спасибі|тоді|тобі|всім|все|на сьогодні|поки|пока|бувай|до завтра|до зустрічі|гарного дня|гарного вечора))*';
  const bye = `(?:пока|поки|па|па па|папа|бувай|бувай здоровий|прощавай|чао|бай|бай бай|гудбай|до побачення|до зустрічі|до завтра|до вечора|до скорого|на все добре|(?:на )?добраніч|надобраніч|спокійної ночі)`;
  const end = `(?:стоп|досить|кінець розмови|(?:за(?:кінч|верш|кри)\\p{L}*|вимкн\\p{L}*|виключ\\p{L}*|припин\\p{L}*)(?: (?:цю|цей|нашу|наш))?(?: голосов\\p{L}+)? (?:розмов\\p{L}*|чат|дзвінок|режим))`;
  return new RegExp(`^${lead}${bye}${tail}$`, 'u').test(t) ? 'bye' : new RegExp(`^${lead}${end}${tail}$`, 'u').test(t) ? 'end' : '';
}
function endTalk() { talk.on = talk.last = false; talk.rec?.cancel(); talk.rec = null; hush(); talkTo(''); }
async function converse(first = '') {
  if (!host.real) { toast('Розмова працює в додатку на комп’ютері'); return; }
  hush(); talk.on = true; talk.loud = null;
  for (let silent = 0; talk.on && silent < 2;) { // nobody speaks twice in a row: the talk is over
    const said = first ? { text: first } : await hear(talk.loud), words = said?.text;
    first = '';
    if (!talk.on || !said) break;
    if (!words) { silent += 1; continue; }
    silent = 0;
    if (said.broke && /^(стоп|досить|зачекай|чекай|тихо|помовч)[.!]?$/i.test(words)) continue; // only to be silent
    const over = farewell(words);
    if (over) { endTalk(); if (over === 'bye' && pref('voice') !== 'off') say('Бувай!'); return; }
    talkTo('Думаю');
    await send(words); // it speaks while it writes
    if (talk.last) { // the agent was asked to end it: its last words are heard out first
      while (talk.on && talk.loud?.on) await new Promise((r) => setTimeout(r, 150));
      break;
    }
  }
  endTalk();
}

/** What the agent does with its own chat: ends or starts the talk, opens and names chats. Its own running answer stays in place. */
export const own = {
  get talking() { return talk.on; },
  talk(yes) {
    if (yes === talk.on) return { ok: true, message: yes ? 'Розмова вже йде' : 'Голосова розмова й так не йде' };
    if (!yes) { talk.last = true; return { ok: true, message: 'Розмова закінчиться після твоєї відповіді: попрощайся одним словом' }; }
    if (!host.real) return { ok: false, message: 'Розмова працює лише в додатку' };
    const start = () => (live ? setTimeout(start, 200) : converse()); // not over its own answer
    setTimeout(start);
    return { ok: true, message: 'Почну слухати, щойно договорю' };
  },
  fresh() { current = null; openTab('chat'); emit('open-chat', 'new'); return { ok: true, message: 'Відкрив новий чат' }; },
  open(name) {
    const want = name.toLowerCase(), c = chats.find((x) => x.title.toLowerCase() === want) || chats.find((x) => x.title.toLowerCase().includes(want));
    if (!c) return { ok: false, message: `Чату «${name}» немає. Останні: ${chats.slice(0, 8).map((x) => x.title).join(', ') || 'жодного'}` };
    current = c.id; openTab('chat'); emit('open-chat', c.id);
    return { ok: true, message: `Відкрив чат «${c.title}»` };
  },
  rename(name) {
    const c = byId(live?.chat || current); if (!c) return { ok: false, message: 'Чат ще порожній' };
    c.title = name.slice(0, 44); delete c.auto; touch(); emit('chats'); emit('chat-changed');
    return { ok: true, message: `Чат тепер зветься «${c.title}»` };
  },
};

async function send(text, files = []) {
  if (live) stop();
  let chat = byId(current);
  if (!chat) { chat = { id: uid(), title: nameOf(text || files[0]?.name || ''), auto: 2, messages: [] }; chats.unshift(chat); current = chat.id; }
  else chats = [chat, ...chats.filter((c) => c !== chat)];
  const { files: meta, paths } = await take(files, toast);
  if (!text && !meta.length) return emit('chat-changed'); // the only file did not get through, and that has been said
  chat.at = Date.now();
  chat.messages.push({ id: uid(), role: 'user', text, files: meta, paths, at: chat.at });
  touch();
  await answer(chat, text || 'Подивись на файл');
}

/* ---------- the view: messages are patched in place, so nothing jumps while the agent writes ---------- */
const when = (m) => (pref('chatTimes') && m.at ? `<small class="when">${new Date(m.at).toLocaleTimeString('uk', { hour: '2-digit', minute: '2-digit', hour12: pref('hour12') })}</small>` : '');
const step = (s, busy) => ({ cls: s.ok === undefined ? (busy ? 'run' : 'off') : s.ok ? 'ok' : 'bad', ic: s.ok === undefined ? (busy ? 'loader' : 'square') : s.ok ? 'check' : 'x' });
/** What exactly will be done: a letter or a list is shown whole, so «Дозволити» is never blind. */
/** What an action is about, line by line, for a person. A long text says that it is cut. */
const plain = (a) => { const t = Object.entries(a).filter(([, v], i, all) => v !== '' && v != null && all.findIndex((x) => x[1] === v) === i).map(([k, v]) => `${k}: ${typeof v === 'string' ? v : JSON.stringify(v)}`).join('\n'); return t.length > 900 ? `${t.slice(0, 900)}…` : t; };
const asked = (a) => (typeof a === 'string' ? a && `<small class="what">${esc(a)}</small>` : a && Object.keys(a).length ? `<small>${esc(plain(a))}</small>` : '');
const paying = (a) => `<div class="allow box pay"><b>Оплатити?</b><p>${esc(a.args?.what || a.label)}</p><strong>${esc(a.args?.sum || '')}</strong><div class="slide"><span>Потягни, щоб оплатити →</span><input type="range" min="0" max="100" value="0" data-pay aria-label="Оплатити ${esc(a.args?.sum || '')}"></div><div class="chips-row">${btn('Відміна', 'x', 'data-c="no"')}</div><small>Без твого повзунка нічого не плачу. Дані картки вводиш тільки ти.</small></div>`;
const asking = (m) => m.approval.tool === 'pay' ? paying(m.approval) : question(m.approval) || `<div class="allow box"><b>Дозволити?</b><p>${esc(m.approval.label)}</p>${asked(m.approval.args)}<div class="chips-row">${btn('Дозволити', 'check', 'data-c="yes"', true)}${m.approval.always_confirm ? '' : btn('Дозволяти, поки не закінчить', 'check-check', 'data-c="all"')}${btn('Ні', 'x', 'data-c="no"')}</div>${m.approval.always_confirm ? '<small>Оплату, надсилання, видалення й заміну файлів питаю щоразу</small>' : canSay(m.approval) ? '<small>Або скажи вголос: «дозволяю»</small>' : ''}</div>`;

/** A part of an answer is redrawn only when what it shows has changed. */
function part(el, key, html) {
  if (el.dataset.k === key) return;
  el.dataset.k = key;
  el.innerHTML = html;
}
function paint(el, m) {
  if (m.role === 'user') {
    part(el, `${m.text}|${m.files?.length}|${pref('chatTimes')}|${pref('hour12')}`, `${attached(m.files)}${m.text ? `<p>${esc(m.text)}</p>` : ''}${when(m)}`);
    fill(el);
    return;
  }
  if (!el.firstElementChild) el.innerHTML = '<ul class="steps" hidden></ul><div class="shown"></div><div class="looking"></div><div class="said" hidden></div><div></div><div></div><div></div><div></div><div></div><div></div><div></div>';
  const [steps, cards, looking, said, pickEl, allow, wait, end, kept, tools, time] = el.children;
  const list = m.steps || [];
  steps.hidden = !list.length;
  list.forEach((s, i) => {
    const li = steps.children[i] || steps.appendChild(document.createElement('li')), x = step(s, m.busy);
    li.className = x.cls;
    part(li, `${x.ic}${s.label}`, `${icon(x.ic, 15, 2.4)}<span>${esc(s.label)}</span>`);
  });
  while (steps.children.length > list.length) steps.lastChild.remove();
  (m.cards || []).forEach((c, i) => { // each on its own, so a new one does not make the others blink
    if (!cards.children[i]) cards.append(document.createElement('div'));
    part(cards.children[i], `${c.kind}${c.file || c.path || c.items?.length || ''}`, card(c));
  });
  while (cards.children.length > (m.cards?.length || 0)) cards.lastChild.remove();
  fill(cards);
  const v = m.busy && !m.approval && live?.msg === m && live.view;
  part(looking, v ? `v${v.n}` : '', v ? view(v) : '');
  said.hidden = !m.text && !m.choice;
  said.classList.toggle('writing', !!m.busy);
  const words = m.choice ? m.choice.question : m.text; // the options are buttons, not a second list
  if (said.dataset.k !== words) { said.dataset.k = words; write(said, words); }
  const open = m.choice && !m.busy && m === byId(current)?.messages.at(-1);
  part(pickEl, m.choice ? `c${open}` : '', m.choice && open ? `<div class="options">${m.choice.options.map((o, i) => `<button type="button" data-c="pick" data-i="${i}"><i>${i + 1}</i><span>${esc(o)}</span></button>`).join('')}</div>` : '');
  part(allow, m.approval ? m.approval.id : '', m.approval ? asking(m) : '');
  const thinking = m.busy && !m.approval;
  part(wait, thinking ? `w${m.status || ''}` : '', thinking ? `<span class="typing"><i></i><i></i><i></i>${esc(m.status || 'Думаю')}${m.allowRest ? ' · дозволено до кінця задачі' : ''}</span>` : '');
  part(end, `${!!m.stopped}${m.error || ''}`, `${m.stopped ? `<span class="stopped">${icon('square', 13)}Зупинено</span>` : ''}${m.error ? `<p class="err">${esc(m.error)}</p>` : ''}`);
  const r = !m.busy && !m.stopped && m.recipe;
  part(kept, r ? `r${r.phrase || ''}` : '', r ? `<div class="kept"><b>${icon('check', 16, 2.4)}Готово за ${r.steps} ${plural(r.steps, 'крок', 'кроки', 'кроків')}</b>${r.phrase ? `<span>Тепер це команда: скажи «${esc(r.phrase)}»</span>${btn('Показати', 'workflow', 'data-c="flows"')}` : btn('Зберегти як команду', 'zap', 'data-c="keep"')}</div>` : '');
  const ready = !m.busy && !!m.text;
  part(tools, ready ? 'y' : '', ready ? `<div class="tools"><button type="button" class="round" data-c="copy" aria-label="Копіювати">${icon('copy', 16)}</button><button type="button" class="round" data-c="say" aria-label="Прочитати вголос">${icon('volume-2', 16)}</button><button type="button" class="round" data-c="again" aria-label="Відповісти ще раз">${icon('rotate-ccw', 16)}</button></div>` : '');
  part(time, ready ? `t${pref('chatTimes')}${pref('hour12')}` : '', ready ? when(m) : '');
}

/** The same steps, next time without a model: only the phrase is asked for. */
function keep(m) {
  const i = byId(current).messages.indexOf(m), words = byId(current).messages[i - 1]?.text || '', r = m.recipe;
  sheet('Зберегти як команду', (b, close) => {
    b.innerHTML = `<form><label class="lab">Коли скажу<input class="field" name="p" maxlength="100" value="${esc(words.replace(/[.!?]+$/, '').slice(0, 100))}"></label><p class="muted">Зроблю одразу, без моделі:</p><ol class="keepsteps">${r.keep.map((s) => `<li>${esc(s)}</li>`).join('')}</ol><button class="btn main">Зберегти</button></form>`;
    const f = $('form', b);
    f.onsubmit = async (e) => {
      e.preventDefault();
      const phrase = f.p.value.trim(); if (!phrase) return;
      try { r.phrase = (await api(`/quick/recipes/${r.run}`, 'POST', { phrase })).phrase; save(); emit('chat-changed'); close(); } catch (err) { toast(err.message); }
    };
    setTimeout(() => f.p.select());
  });
}

const HELLO = host.phone ? [['Подзвони', 'Подзвони на '], ['Напиши в Telegram', 'Напиши в Telegram '], ['Знайди найвигідніше', 'Знайди найвигідніше: '], ['Склади мені день', 'Склади план на сьогодні: спитай, що маю зробити']] : [['Куди тут натиснути?', 'Покажи на скріні, куди натиснути, щоб '], ['Порівняти в таблиці', 'Порівняй у таблиці: '], ['Переказати коротко', 'Перекажи мені коротко цей файл'], ['Перекласти українською', 'Переклади цей файл українською'], ['Витягнути таблиці', 'Витягни таблиці з цього файлу']];

export function mount(main) {
  main.innerHTML = `<div class="chat">
    <header><button type="button" class="chip" data-c="list">${icon('messages-square', 17)}<span></span>${icon('chevron-down', 15)}</button><span class="grow"></span><button type="button" class="chip" data-c="new">${icon('plus', 17)}Новий чат</button></header>
    <div class="feed" aria-live="polite"></div><button type="button" class="round down" data-c="down" aria-label="Униз">${icon('arrow-down', 19)}</button><div class="foot"></div></div>`;
  const feed = $('.feed', main), title = $('[data-c=list] span', main), jump = $('.down', main);
  const input = composer($('.foot', main), { send: (text, files) => { send(text, files); draw(); down(); }, stop, running: () => !!live && live.chat === current, talk: toggle, talking: () => (talk.on ? talk.state || 'Слухаю' : '') });
  let shown = null, stick = true, frame = 0, was = 0;
  const down = () => { stick = true; feed.scrollTop = feed.scrollHeight; jump.classList.remove('on'); };
  // the feed follows the answer only while the person is at the bottom
  feed.addEventListener('error', (e) => { if (e.target.matches?.('.of-pic')) e.target.remove(); }, true); // the shop took its photo away
  feed.onscroll = () => { const at = feed.scrollTop, near = feed.scrollHeight - at - feed.clientHeight < 60; if (near) stick = true; else if (at < was - 2) stick = false; was = at; jump.classList.toggle('on', !stick && feed.scrollHeight - feed.scrollTop - feed.clientHeight > 240); };
  const follow = () => {
    const best = live?.chat === current && [...feed.querySelectorAll('.ai:last-child .offers')].at(-1); // a card is read from its top
    if (best && !best.dataset.seen) { best.dataset.seen = 1; stick = false; feed.scrollTo({ top: best.closest('.shown').offsetTop - feed.offsetTop - 8, behavior: calm() ? 'auto' : 'smooth' }); return; }
    if (stick) feed.scrollTop = feed.scrollHeight; };
  feed.addEventListener('load', follow, true); // a photo that has just opened makes the feed longer
  const watch = new ResizeObserver(follow);
  watch.observe(feed);

  function draw() {
    const chat = byId(current), msgs = chat?.messages || [];
    const name = chat?.title || 'Новий чат';
    if (title.textContent !== name) {
      if (title.textContent && shown === chat?.id && !calm()) title.animate([{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }], { duration: 320, easing: 'ease-out' });
      title.textContent = name;
    }
    if (!msgs.length) {
      if (shown !== '') feed.innerHTML = `<div class="hello"><h1>${host.phone ? 'Скажи, далі я сам' : 'Дай мені файл чи фото, далі я сам'}</h1><div>${mascot(210)}<div class="ideas">${HELLO.map(([n, t], i) => `<button type="button" data-say="${t}" style="--i:${i}">${n}</button>`).join('')}<span class="muted">або скажи своїми словами</span></div></div></div>`;
      shown = '';
    } else {
      const fresh = shown !== chat.id;
      if (fresh) feed.innerHTML = '';
      shown = chat.id;
      const have = new Map([...feed.children].map((el) => [el.dataset.id, el]));
      msgs.forEach((m, i) => {
        let el = have.get(m.id);
        if (!el) {
          el = document.createElement('div');
          el.className = m.role === 'user' ? 'me-msg' : 'ai';
          el.dataset.id = m.id;
          if (fresh) el.classList.add('old'); // a chat that is opened does not bounce in message by message
        }
        have.delete(m.id);
        if (feed.children[i] !== el) feed.insertBefore(el, feed.children[i] || null);
        paint(el, m);
      });
      have.forEach((el) => el.remove());
      if (fresh) down(); else follow();
    }
    input.refresh();
  }
  // many words arrive at once: draw them together, once a frame
  const later = () => { if (!frame) frame = requestAnimationFrame(() => { frame = 0; draw(); }); };

  function list() {
    sheet('Чати', (b, close) => {
      const paintList = () => { b.innerHTML = chats.length ? chats.map((c) => `<div class="chat-row"><button type="button" class="pick" data-o="${c.id}" aria-pressed="${c.id === current}">${icon('message-square', 18)}<span>${esc(c.title)}</span></button><button type="button" class="round" data-r="${c.id}" aria-label="Перейменувати">${icon('pencil', 17)}</button><button type="button" class="round" data-d="${c.id}" aria-label="Видалити">${icon('trash-2', 17)}</button></div>`).join('') : '<p class="muted">Ще немає жодного чату</p>'; };
      paintList();
      b.onclick = async (e) => {
        const x = e.target.closest('button'); if (!x) return;
        const { o, r, d } = x.dataset;
        if (o) { current = o; close(); draw(); }
        else if (r) { const c = byId(r), n = await ask('Назва чату', c.title); if (n) { c.title = n.slice(0, 44); delete c.auto; touch(); paintList(); draw(); } }
        else if (d) { if (live?.chat === d) stop(); const i = chats.findIndex((c) => c.id === d), [c] = chats.splice(i, 1); if (current === d) current = null; touch(); close(); draw(); toast('Чат видалено', { label: 'Повернути', run: () => { chats.splice(i, 0, c); touch(); draw(); } }); }
      };
    });
  }
  main.ondragover = (e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); main.classList.add('over'); } };
  main.ondragleave = (e) => { if (!main.contains(e.relatedTarget)) main.classList.remove('over'); };
  main.ondrop = (e) => { e.preventDefault(); main.classList.remove('over'); input.add(e.dataTransfer.files); };
  main.onclick = async (e) => {
    const s = e.target.closest('[data-say]');
    if (s) { input.set(s.dataset.say); return; }
    const c = e.target.closest('[data-c]')?.dataset.c; if (!c || inText(c, e)) return;
    const chat = byId(current), id = e.target.closest('[data-id]')?.dataset.id, m = chat?.messages.find((x) => x.id === id);
    const box = e.target.closest('.shown>*'), shown_ = box && m?.cards?.[[...box.parentNode.children].indexOf(box)]; // the card that was pressed
    if (c === 'say') say(m.text);
    else if (c === 'zoom') zoom($('img', e.target.closest('.sent-pic')));
    else if (c === 'big') zoom($('.sp-in', box), shown_);
    else if (c === 'mark') toStep(box, shown_, +e.target.closest('[data-i]').dataset.i);
    else if (c === 'pic-url') openUrl(shown_.url);
    else if (c === 'open-file') { if (host.real) api('/chat/open-file', 'POST', { path: shown_.path }).catch((err) => toast(err.message)); else toast('Файл відкриється в додатку на комп’ютері'); }
    else if (c === 'new') { current = null; draw(); input.focus(); }
    else if (c === 'list') list();
    else if (c === 'down') feed.scrollTo({ top: feed.scrollHeight, behavior: calm() ? 'auto' : 'smooth' });
    else if (c === 'pick') { const o = m?.choice?.options[+e.target.closest('[data-i]').dataset.i]; if (o && !live) { send(o); draw(); down(); } }
    else if (c === 'copy') navigator.clipboard?.writeText(m.text).then(() => toast('Скопійовано'), () => toast('Не вдалося скопіювати'));
    else if (c === 'again') { const i = chat.messages.indexOf(m), q = chat.messages[i - 1]; if (q && !live) { chat.messages.splice(i); answer(chat, q.text || 'Подивись на файл'); } }
    else if (c === 'keep') keep(m);
    else if (c === 'flows') openTab('flows');
    else if (c === 'link') { const x = shown_?.items?.[+e.target.closest('[data-i]').dataset.i]; if (x) openUrl(x.url); }
    else if (c === 'yes' || c === 'no' || c === 'all') { const a = e.target.closest('.allow'), t = $('[data-edit]', a); decide(m, c !== 'no', c === 'all', t ? { text: t.value, way: a.dataset.way } : {}); }
    else if (c === 'way') { const a = e.target.closest('.allow'); a.dataset.way = e.target.closest('[data-way]').dataset.way; a.querySelectorAll('.ways button').forEach((x) => x.setAttribute('aria-pressed', x.dataset.way === a.dataset.way)); }
    else if (c === 'redo') decide(m, false, false, { redo: e.target.closest('[data-how]').dataset.how, text: $('[data-edit]', e.target.closest('.allow')).value });
    else if (c === 'other') { const n = e.target.closest('[data-name]').dataset.name; stop(); send(`Подзвони: ${n}`); draw(); down(); }
    else if (c === 'more') { const x = e.target.closest('.offers') && m?.cards?.at(-1)?.items?.[0]; if (x && !live) input.set(`Напиши продавцю про «${x.name}» (${x.url}): `); }
  };
  // money goes only when the slider is pulled to the end; let go earlier and it springs back
  main.oninput = (e) => {
    const s = e.target.closest('[data-pay]'); if (!s || +s.value < 96) return;
    s.disabled = true;
    decide(byId(current)?.messages.find((x) => x.id === s.closest('[data-id]')?.dataset.id), true);
  };
  main.onchange = (e) => { const s = e.target.closest('[data-pay]'); if (s && !s.disabled) s.value = 0; };
  const takePending = () => { if (!pending) return false; const p = pending; pending = null; current = null; send(p.text, p.files); draw(); down(); return true; };
  const offs = [on('talk', () => input.refresh()), on('talk-words', (t) => input.hear(t)), on('talk-level', input.level), on('chat-changed', later), on('chat-pending', takePending), on('open-chat', (id) => { current = id === 'new' ? null : id; draw(); }), on('prefs', () => { shown = null; draw(); })];
  draw(); down();
  if (!takePending() && innerWidth > 760) input.focus();
  return () => { offs.forEach((f) => f()); cancelAnimationFrame(frame); watch.disconnect(); input.destroy(); main.ondragover = main.ondrop = main.ondragleave = main.onclick = main.oninput = main.onchange = null; main.classList.remove('over'); };
}
