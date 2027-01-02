// The link between the agent and this window. The agent asks (a mode, a tab, the plan, the person's notes), the window
// does it and reports what really happened, so «зроблено» means it is visible here. One long request carries both the
// commands and what the agent is doing (agent-live.js shows it); a timer would sleep while the window is hidden.
import { emit, on, uid, store } from './lib.js';
import { host, api } from './host.js';
import { pref, sleeping } from './prefs.js';
import { SCENES, scene } from './scene.js';
import { knobs } from './knobs.js';
import { weather } from './weather.js';
import { openTab, say, unsay, tabName, tabIds } from './shell.js';
import { timer } from './timer.js';
import { quiet, run as runAct } from './actions.js';
import { music } from './music.js';
import { player, startMoment } from './player.js';
import { apps } from './apps.js';
import { log } from './log.js';
import { live } from './agent-live.js';
import { playSound } from './jingle.js';
import { say as aloud, hush } from './voice.js';
import { petMove, petEvent } from './pet.js';
import { notes } from '../tabs/notes.js';
import * as modesTab from '../tabs/modes.js';
import { fresh as homeStart } from '../tabs/home.js';
import { WIDGETS } from '../tabs/home-widgets.js';
import { alarm, load as readAlarms, ringing, ringOver, answer } from './alarm.js';
import { sendToChat, own } from '../tabs/chat.js';
import { PAGES } from '../tabs/settings.js';
import { showDay } from '../tabs/morning.js';
import { flows, runRemote } from '../tabs/flows.js';

const { modes } = modesTab;
const low = (x) => String(x || '').trim().toLowerCase();
function find(list, name) {
  const n = low(name);
  if (!n) return -1;
  for (const test of [(t) => t === n, (t) => t.startsWith(n) || n.startsWith(t), (t) => t.includes(n) || n.includes(t)]) {
    const i = list.findIndex((f) => [f.tab, f.title].map(low).some((t) => t && test(t)));
    if (i >= 0) return i;
  }
  return -1;
}
const hex = (h) => { // hsl(h, 70%, 74%) as #rrggbb
  const f = (n) => { const k = (n + h / 30) % 12, c = 0.74 - 0.7 * 0.26 * Math.max(-1, Math.min(k - 3, 9 - k, 1)); return Math.round(c * 255).toString(16).padStart(2, '0'); };
  return `#${f(0)}${f(8)}${f(4)}`;
};
const textOf = (n) => [n.text, ...n.items.map(([t, d]) => `${d ? '[x]' : '[ ]'} ${t}`)].filter(Boolean).join('\n');

const ALIAS = { commands: 'flows', брифінг: 'morning', план: 'morning', розклад: 'morning', плани: 'morning', команди: 'flows' };
const GROUPS = new Set(['day', 'pc', 'soul', 'sky', 'search']); // menu headings, not tabs
const activeMode = () => modes.all().find((m) => m.id === modes.active);
const about = (m) => [`гучність ${m.volume}`, m.quiet && 'тиша', `фон «${SCENES[m.scene]?.[0] || m.scene}»`, m.music && 'музика', m.timer && `таймер ${m.timer} хв`,
  m.apps?.length ? `програми: ${apps.all().filter((a) => m.apps.includes(a.id)).map((a) => a.n).join(', ')}` : ''].filter(Boolean).join(', ');

/** After a press the song changes in a moment: the answer names what really plays. */
const settledSong = async (was) => {
  for (let i = 0; i < 90; i++) {
    const n = player.now;
    if (!n) return { ok: false, message: 'музика зупинилась' };
    if (!n.waiting && (n.playing || i > 12) && (n.id + n.title !== was || i > 12)) return { ok: n.playing, message: n.playing ? `грає: «${[n.artist, n.title].filter(Boolean).join(' — ')}»` : 'не заграло' };
    await new Promise((r) => setTimeout(r, 200));
  }
  return { ok: false, message: 'пісня не відповідає' };
};
const DO = {
  'player.play': ({ tracks, name }) => player.play(tracks, 0, name),
  'player.resume': () => { player.resume(); return settledSong(''); },
  'player.pause': () => { player.pause(); return { ok: true, verified: !player.now?.playing, message: `пауза: «${player.now?.title || 'музика'}»` }; },
  'player.next': () => { const n = player.now; if (player.at >= player.queue.length - 1 && !n?.set && !n?.sound) return { ok: false, message: 'це остання пісня в черзі' }; const was = n ? n.id + n.title : ''; player.next(); return settledSong(was); },
  'player.prev': () => { player.prev(); return settledSong(''); },
  'app.color': ({ target, hue }) => {
    if (target === 'background') {
      const name = hue < 40 || hue > 350 ? 'hory' : hue < 70 ? 'dyuny' : hue < 165 ? 'lis' : hue < 185 ? 'siayvo' : hue < 240 ? 'more' : hue < 300 ? 'nich' : 'misto';
      return knobs.put([{ key: 'scene', value: name }]);
    }
    return knobs.put([{ key: 'accent', value: hex(hue) }]);
  },
  'app.open': ({ tab }) => {
    const inner = /^(?:налаштування|settings)\s*[:/>→]?\s+(.+)$/.exec(low(tab))?.[1]; // «Налаштування: Голос»
    if (inner) {
      const p = PAGES.find(([k, n]) => k === inner || low(n) === inner) || PAGES.find(([, n]) => low(n).includes(inner.slice(0, 6)));
      if (!p) return { ok: false, message: `Такої сторінки налаштувань немає. Є: ${PAGES.map((x) => x[1]).join(', ')}` };
      sessionStorage.setItem('sk-settings', p[0]); openTab('settings'); emit('settings-page');
      return { ok: true, message: `Відкрив «Налаштування: ${p[1]}»` };
    }
    const id = ALIAS[low(tab)] || tabIds().find((i) => i === low(tab)) || tabIds().find((i) => low(tabName(i)) === low(tab))
      || tabIds().find((i) => low(tabName(i)).includes(low(tab)));
    if (!id || !low(tab)) return { ok: false, message: `Вкладки «${tab}» немає. Є: ${tabIds().filter((i) => !GROUPS.has(i)).map((i) => tabName(i)).join(', ')}` };
    openTab(id);
    return { ok: tabName() === tabName(id), message: `Відкрив «${tabName(id)}»` };
  },
  'app.scene': ({ name }) => knobs.put([{ key: 'scene', value: name }]),
  'app.timer': ({ minutes }) => {
    if (!minutes) { timer.stop(); return { ok: true, message: 'Таймер вимкнено' }; }
    timer.start(Math.round(minutes * 60));
    return { ok: true, verified: timer.on, message: `Таймер іде: ${timer.text()}` };
  },
  'app.quiet': ({ minutes }) => { quiet.set(minutes); return { ok: true, message: minutes ? `Тиша на ${minutes} хв` : 'Сповіщення увімкнено' }; },
  'set.list': ({ query }) => ({ ok: true, message: knobs.list(query) }),
  'set.put': ({ items }) => knobs.put(items),
  'set.undo': () => knobs.undo(),
  'home.widgets': ({ action, name }) => {
    const st = store.get('home', null) || homeStart(), kinds = Object.entries(WIDGETS);
    const here = st.cols.flat().map((w) => WIDGETS[w.type]?.name).filter(Boolean);
    if (action === 'list') return { ok: true, message: `На Головній: ${here.join(', ') || 'нічого'}. Можна додати: ${kinds.filter(([, t]) => t.many || !here.includes(t.name)).map(([, t]) => t.name).join(', ')}` };
    const [type, t] = kinds.find(([, x]) => low(x.name) === low(name)) || kinds.find(([k, x]) => k === low(name) || (low(name).length > 2 && low(x.name).includes(low(name)))) || [];
    if (!type) return { ok: false, message: `Віджета «${name}» немає. Є: ${kinds.map(([, x]) => x.name).join(', ')}` };
    if (action === 'add') {
      if (!t.many && here.includes(t.name)) return { ok: true, message: `«${t.name}» уже на Головній` };
      st.cols[st.cols[0].length <= st.cols[1].length ? 0 : 1].push({ id: uid(), type, h: t.h, data: {} });
    } else {
      if (!here.includes(t.name)) return { ok: true, message: `«${t.name}» і так немає на Головній` };
      st.cols = st.cols.map((c) => c.filter((w) => w.type !== type || (t.many && w.data && Object.keys(w.data).length))); // what the person wrote or chose stays
      if (st.cols.flat().some((w) => w.type === type)) { return { ok: false, message: `У «${t.name}» є твої дані, прибери сам, щоб нічого не зникло` }; }
    }
    if (tabName() === tabName('home')) openTab('chat'); // Home keeps its own copy while it is open
    store.set('home', st);
    openTab('home');
    return { ok: true, message: `${action === 'add' ? 'Додав на Головну' : 'Прибрав з Головної'} «${t.name}»` };
  },
  'app.talk': ({ on: yes }) => own.talk(yes),
  'chat.new': () => own.fresh(),
  'chat.open': ({ name }) => own.open(name),
  'chat.rename': ({ name }) => own.rename(name),
  'app.scenario': ({ name }) => {
    const l = flows.all(), sc = l.find((x) => low(x.name) === low(name)) || l.find((x) => low(x.name).includes(low(name)));
    if (!sc || !low(name)) return { ok: false, message: `Сценарію «${name}» немає. Є: ${l.map((x) => x.name).join(', ') || 'жодного'}` };
    runRemote(sc); // the core starts it when the agent's own task is over: one thing drives the PC at a time
    return { ok: true, message: `Сценарій «${sc.name}» поставлено в чергу, почнеться, щойно договоримо` };
  },
  'app.state': () => ({ ok: true, message: [`Відкрита вкладка «${tabName()}»`, `режим: ${activeMode()?.name || 'немає'}`, `фон «${SCENES[scene.name]?.[0] || 'своє фото'}»`,
    timer.on && `таймер ${timer.text()}`, quiet.on && 'тиша увімкнена', music.now?.title && `${music.now.playing ? 'грає' : 'на паузі'} «${music.now.title}»`].filter(Boolean).join('; ') }),
  'mode.list': () => ({ ok: true, message: modes.all().map((m) => `${m.name}${m.id === modes.active ? ' (увімкнено)' : ''}: ${about(m)}`).join('\n')
    + (modesTab.MODE_FIELDS ? `\nПоля для save (more): ${Object.entries(modesTab.MODE_FIELDS).map(([k, f]) => `${k} (${f.name}, ${f.type}${f.values ? `: ${(Array.isArray(f.values) ? f.values : Object.keys(f.values)).join('|')}` : ''})`).join('; ')}` : '') }),
  'mode.on': ({ id, name }) => {
    const m = modes.all().find((x) => x.id === id) || modes.all().find((x) => low(x.name) === low(name));
    if (!m) return { ok: false, message: `Режиму «${name}» немає. Є: ${modes.all().map((x) => x.name).join(', ')}` };
    modes.enter(m.id);
    return { ok: true, verified: modes.active === m.id, message: `Режим «${m.name}» увімкнено: ${about(m)}` };
  },
  'mode.off': () => {
    const m = activeMode();
    if (!m) return { ok: true, message: 'Режим і так не ввімкнено' };
    modes.leave();
    return { ok: true, verified: !modes.active, message: `Режим «${m.name}» вимкнено, гучність і тепло повернув як були` };
  },
  'mode.save': async ({ id, name, set }) => {
    const l = structuredClone(modes.all()), missing = [];
    let m = l.find((x) => x.id === id) || l.find((x) => low(x.name) === low(name));
    const fresh = !m;
    if (fresh) l.push(m = { id: `m${uid()}`, name: name.slice(0, 14), icon: 'star', volume: 40, warmth: 20, quiet: false, scene: 'hory', apps: [] });
    if (set.apps) {
      const all = await apps.installed().catch(() => []), ids = [];
      for (const n of set.apps) {
        let a = apps.match(n);
        const core = a ? null : all.find((x) => low(x.name) === low(n)) || all.find((x) => low(x.name).includes(low(n)));
        if (core) { apps.add({ n: core.name, id: core.id }); a = apps.all().find((x) => x.core === core.id); }
        if (a) ids.push(a.id); else missing.push(n);
      }
      set = { ...set, apps: ids };
    }
    const { more = {}, ...known } = set, odd = [];
    for (const [k, v] of Object.entries(more)) {
      const f = modesTab.MODE_FIELDS?.[k], like = l.map((x) => x[k]).find((x) => x !== undefined);
      const kind = f?.type || (like === undefined ? '' : Array.isArray(like) ? 'list' : typeof like === 'boolean' ? 'bool' : typeof like);
      const fits = { bool: typeof v === 'boolean', number: typeof v === 'number' && v >= (f?.min ?? 0) && v <= (f?.max ?? 1000), list: Array.isArray(v), text: typeof v === 'string', string: typeof v === 'string' }[kind];
      const listed = !f?.values || [v].flat().every((x) => (Array.isArray(f.values) ? f.values.map((y) => (Array.isArray(y) ? y[0] : y)) : Object.keys(f.values)).includes(x));
      if (fits && listed && !['id', 'name'].includes(k)) known[k] = v; else odd.push(k);
    }
    Object.assign(m, known);
    modes.save(l);
    missing.push(...odd.map((k) => `поле ${k}`));
    return { ok: true, message: `${fresh ? 'Створив' : 'Змінив'} режим «${m.name}»: ${about(m)}${missing.length ? `. Не вийшло: ${missing.join(', ')}` : ''}` };
  },
  'notes.list': () => ({ folders: notes.all().map((n) => ({ title: n.tab, chars: textOf(n).length, preview: textOf(n).slice(0, 60) })) }),
  'notes.read': ({ folder }) => {
    const l = notes.all(), i = find(l, folder);
    if (i < 0) return { ok: false, message: `Нотатки «${folder}» немає. Є: ${l.map((n) => n.tab).join(', ') || 'жодної'}` };
    return { ok: true, message: `«${l[i].tab}: ${l[i].title}»:\n${textOf(l[i]) || '(порожньо)'}`.slice(0, 6000) };
  },
  'notes.write': ({ folder, title, text, mode }) => {
    const l = notes.all();
    let i = mode === 'new' ? -1 : find(l, folder);
    if (i < 0) {
      const name = String(title || folder || 'Від Скайнета').trim().slice(0, 40);
      l.unshift({ id: uid(), tab: name, title: name, text, items: [] });
      i = 0;
    } else l[i].text = mode === 'replace' ? text : [l[i].text, text].filter(Boolean).join('\n');
    notes.save(l);
    emit('notes');
    return { ok: true, verified: notes.all()[i].text.includes(text.slice(0, 40)), message: `Записав у нотатку «${l[i].tab}»` };
  },
};

/** News that needs no answer. */
const NEWS = {
  'plan.changed': ({ text, day }) => {
    emit('plan');
    log.add('list-checks', text);
    if (tabName() === tabName('morning')) showDay(day);
    else say({ icon: 'list-checks', text, always: true, actions: [{ label: 'Показати', run: () => { showDay(day); openTab('morning'); } }] });
  },
  'scenarios.changed': ({ text }) => {
    emit('scenarios');
    if (tabName() !== tabName('flows')) say({ icon: 'workflow', text, always: true, actions: [{ label: 'Показати', run: () => openTab('flows') }] });
  },
};

/* the small window over all programs: a slot of the ring, a finished conversion */
NEWS['quick.note'] = ({ text }) => say({ icon: 'zap', text, always: true });
NEWS['quick.chat'] = () => openTab('chat');
// a block of a running scenario that the window does itself
NEWS.act = ({ kind, value }) => runAct({ kind, value: ['volume', 'warmth', 'timer'].includes(kind) ? +value || 0 : value });
on('to-chat', (t) => sendToChat(t));
on('tell-me', (t) => { if (t) say({ icon: 'bell', text: t.slice(0, 300), always: true }); });
NEWS['quick.run'] = ({ id }) => { const s = flows.all().find((x) => x.id === id); if (s) runRemote(s); };
NEWS['quick.say'] = ({ text }) => { say({ icon: 'sparkles', text: `Передав агенту: ${text}`.slice(0, 120), always: true }); sendToChat(text); };
NEWS['quick.save'] = ({ text }) => {
  const [title, ...rest] = text.trim().split('\n'), long = title.length > 80;
  notes.save([{ id: uid(), tab: 'Виділене', title: long ? `${title.slice(0, 60).replace(/\s+\S*$/, '')}…` : title, text: (long ? text : rest.join('\n')).trim(), items: [] }, ...notes.all()]);
  emit('notes'); log.add('notebook-text', 'Виділений текст у нотатках');
  say({ icon: 'notebook-text', text: 'Зберіг у нотатки', always: true });
};
NEWS['quick.read'] = ({ text }) => { hush(); aloud(text); };
NEWS['quick.sound'] = ({ sound }) => playSound(sound);
NEWS['quick.pet'] = ({ move }) => petMove(move);
NEWS['quick.event'] = ({ on: what }) => petEvent(what);

NEWS['player.key'] = ({ action, seconds }) => (action === 'seek' ? player.seek(seconds) : player[{ play: 'resume' }[action] || action]?.());
NEWS['player.more'] = ({ after, tracks }) => player.more(after, tracks);
NEWS['player.changed'] = () => emit('playlists');
/** A game has started and there is music for it: with the person's leave it starts, otherwise it is offered. */
NEWS['player.offer'] = async ({ game, name, when, auto }) => {
  const start = () => startMoment(...Object.entries(when)[0]).catch((e) => say({ icon: 'triangle-alert', text: e.message }));
  if (auto) return start();
  if (quiet.on || sleeping()) return;
  const answer = (yes) => api('/player/offer', 'POST', { game, yes }).catch(() => {});
  say({ icon: 'gamepad-2', text: `${game}. Увімкнути «${name}»?`, ms: 15000, actions: [{ label: 'Увімкни', run: () => { answer(true); start(); } }, { label: 'Не треба', run: () => answer(false) }] });
};

/* the alarm clock: the core rings, the window and the island give the answers */
let rings = null;
NEWS['alarm.changed'] = () => readAlarms().then(sawAlarms).catch(() => {});
NEWS['alarm.ring'] = (it) => {
  if (rings) unsay(rings);
  ringing(it);
  const say1 = (action) => () => answer(action).catch(() => {});
  rings = { icon: 'timer', text: it.time, sub: it.title || 'Час прокидатися', keep: true, always: true, hold: true, actions: [{ label: 'Встаю', main: true, run: say1('stop') }, ...(it.id ? [{ label: 'Ще 10 хв', run: say1('later') }] : [])] };
  say(rings);
};
NEWS['alarm.stop'] = ({ later }) => {
  ringOver(); if (rings) unsay(rings); rings = null;
  readAlarms().catch(() => {});
  if (later) say({ icon: 'timer', text: 'Подзвоню ще раз через 10 хвилин', always: true });
};
/** The window opened later than it rang, or the computer was off at that hour. */
function sawAlarms() {
  if (alarm.ringing && !rings) NEWS['alarm.ring'](alarm.ringing);
  if (!alarm.missed) return;
  say({ icon: 'timer', text: `Будильник ${alarm.missed} не подзвонив: комп’ютер був вимкнений`, keep: true, always: true, actions: [{ label: 'Добре', run: () => {} }] });
  answer('seen').catch(() => {});
}

/** Skynet speaks first. It only offers: nothing happens until the person presses the button. */
NEWS.suggest = ({ id, icon, text, act, yes, brief }) => {
  const answer = (ok) => api(`/ui/suggest/${encodeURIComponent(id)}`, 'POST', { yes: ok }).catch((e) => ({ message: e.message }));
  if (!pref('proactive') || quiet.on || sleeping()) return;
  const w = weather.now, line = brief && w && !w.sample ? `${text} Надворі ${w.t}°.` : text;
  say({ icon: icon || 'sparkles', text: line, ms: 20000, actions: [
    { label: yes || 'Так', run: async () => {
      const told = await answer(true);
      if (act.tab) openTab(act.tab);
      else if (act.chat) sendToChat(act.chat);
      else if (DO[act.do]) { const r = await DO[act.do](act.args || {}); say({ icon: r.ok ? 'check' : 'triangle-alert', text: r.message }); }
      else if (told?.message) say({ icon: 'check', text: told.message });
    } },
    { label: 'Не треба', run: () => answer(false) }] });
};

async function carry(c) {
  let res;
  try { res = DO[c.kind] ? await DO[c.kind](c.args || {}) : { ok: false, message: 'Невідома команда' }; } catch (e) { res = { ok: false, message: e.message }; }
  await api(`/ui/commands/${c.id}/result`, 'POST', res).catch(() => {});
}
let listening = false;
async function listen() {
  if (listening) return;
  listening = true;
  for (let after = -1; ;) {
    try {
      const f = await api(`/ui/feed?after=${after}`);
      after = f.seq;
      for (const a of f.activity) { try { if (a.run) live(a); else NEWS[a.kind]?.(a.data); } catch (e) { console.warn('feed', e); } }
      for (const c of f.commands) carry(c);
    } catch { await new Promise((r) => setTimeout(r, 1500)); /* the core is restarting */ }
  }
}

/* What the person has open: the agent reads it with every message. */
let told = '', wait = 0;
function context() {
  clearTimeout(wait);
  wait = setTimeout(() => {
    const now = { talk: own.talking, tab: tabName() || '', mode: activeMode()?.name || '', music: music.now?.playing ? [music.now.artist, music.now.title].filter(Boolean).join(' — ') : '', musicSelf: !!pref('musicSelf'), musicTab: !!pref('musicTab'), proactive: !!pref('proactive') && !quiet.on && !sleeping(), warns: pref('remindBefore') > 0, city: weather.city || '', learn: !!pref('learnMe'), modes: modes.all().map((m) => ({ id: m.id, name: m.name })) };
    if (JSON.stringify(now) === told) return;
    api('/ui/context', 'POST', now).then(() => { told = JSON.stringify(now); }).catch(() => {});
  }, 150);
}
on('host', () => {
  if (!host.real || host.phone) return; // on the phone the agent lives in the same page
  listen(); context(); readAlarms().then(sawAlarms).catch(() => {});
  ['tab', 'modes', 'music', 'prefs', 'quiet', 'talk'].forEach((e) => on(e, context));
});
