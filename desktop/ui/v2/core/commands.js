// The link between the agent and this window. The agent asks (a mode, a tab, the plan, the person's notes), the window
// does it and reports what really happened, so «зроблено» means it is visible here. One long request carries both the
// commands and what the agent is doing (agent-live.js shows it); a timer would sleep while the window is hidden.
import { emit, on, uid } from './lib.js';
import { host, api } from './host.js';
import { setPref, pref, DEFAULTS } from './prefs.js';
import { setScene, SCENES, scene } from './scene.js';
import { openTab, say, tabName, tabIds } from './shell.js';
import { timer } from './timer.js';
import { quiet } from './actions.js';
import { music } from './music.js';
import { apps } from './apps.js';
import { log } from './log.js';
import { live } from './agent-live.js';
import { notes } from '../tabs/notes.js';
import { modes } from '../tabs/modes.js';
import { showDay } from '../tabs/morning.js';
import { flows, runRemote } from '../tabs/flows.js';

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
const CAN_SET = new Set(['textSize', 'motion', 'dots', 'sideRight', 'beeps', 'reminders', 'readAloud', 'chatWidth', 'hour12']);
const ONE_OF = { motion: ['full', 'less', 'off'], chatWidth: ['normal', 'wide'] };
const activeMode = () => modes.all().find((m) => m.id === modes.active);
const about = (m) => [`гучність ${m.volume}`, m.quiet && 'тиша', `фон «${SCENES[m.scene]?.[0] || m.scene}»`, m.music && 'музика', m.timer && `таймер ${m.timer} хв`,
  m.apps?.length ? `програми: ${apps.all().filter((a) => m.apps.includes(a.id)).map((a) => a.n).join(', ')}` : ''].filter(Boolean).join(', ');

const DO = {
  'app.color': ({ target, hue }) => {
    if (target === 'background') {
      const name = hue < 40 || hue > 350 ? 'hory' : hue < 70 ? 'dyuny' : hue < 165 ? 'lis' : hue < 185 ? 'siayvo' : hue < 240 ? 'more' : hue < 300 ? 'nich' : 'misto';
      setScene({ name });
      return { ok: true, message: 'Змінив фон' };
    }
    setPref('accent', hex(hue));
    return { ok: true, message: 'Змінив колір кнопок' };
  },
  'app.open': ({ tab }) => {
    const id = ALIAS[low(tab)] || tabIds().find((i) => i === low(tab)) || tabIds().find((i) => low(tabName(i)) === low(tab))
      || tabIds().find((i) => low(tabName(i)).includes(low(tab)));
    if (!id || !low(tab)) return { ok: false, message: `Вкладки «${tab}» немає. Є: ${tabIds().filter((i) => !GROUPS.has(i)).map((i) => tabName(i)).join(', ')}` };
    openTab(id);
    return { ok: tabName() === tabName(id), message: `Відкрив «${tabName(id)}»` };
  },
  'app.scene': ({ name }) => { setScene({ name }); return { ok: true, verified: scene.name === name, message: `Фон «${SCENES[name][0]}»` }; },
  'app.timer': ({ minutes }) => {
    if (!minutes) { timer.stop(); return { ok: true, message: 'Таймер вимкнено' }; }
    timer.start(Math.round(minutes * 60));
    return { ok: true, verified: timer.on, message: `Таймер іде: ${timer.text()}` };
  },
  'app.quiet': ({ minutes }) => { quiet.set(minutes); return { ok: true, message: minutes ? `Тиша на ${minutes} хв` : 'Сповіщення увімкнено' }; },
  'app.setting': ({ key, value }) => {
    if (!CAN_SET.has(key)) return { ok: false, message: `Це налаштування міняє тільки людина. Можна: ${[...CAN_SET].join(', ')}` };
    const was = DEFAULTS[key], v = typeof was === 'boolean' ? /^(1|true|так|on|увімк)/i.test(value) : typeof was === 'number' ? Number(value) : String(value);
    if (Number.isNaN(v) || (key === 'textSize' && (v < 80 || v > 150)) || (ONE_OF[key] && !ONE_OF[key].includes(v))) return { ok: false, message: `Не підходить значення «${value}»${ONE_OF[key] ? `. Є: ${ONE_OF[key].join(', ')}` : key === 'textSize' ? '. Від 80 до 150' : ''}` };
    setPref(key, v);
    return { ok: true, verified: pref(key) === v, message: `Змінив ${key}: ${v}` };
  },
  'app.scenario': ({ name }) => {
    const l = flows.all(), sc = l.find((x) => low(x.name) === low(name)) || l.find((x) => low(x.name).includes(low(name)));
    if (!sc || !low(name)) return { ok: false, message: `Сценарію «${name}» немає. Є: ${l.map((x) => x.name).join(', ') || 'жодного'}` };
    runRemote(sc); // the core starts it when the agent's own task is over: one thing drives the PC at a time
    return { ok: true, message: `Сценарій «${sc.name}» поставлено в чергу, почнеться, щойно договоримо` };
  },
  'app.state': () => ({ ok: true, message: [`Відкрита вкладка «${tabName()}»`, `режим: ${activeMode()?.name || 'немає'}`, `фон «${SCENES[scene.name]?.[0] || 'своє фото'}»`,
    timer.on && `таймер ${timer.text()}`, quiet.on && 'тиша увімкнена', music.now?.title && `${music.now.playing ? 'грає' : 'на паузі'} «${music.now.title}»`].filter(Boolean).join('; ') }),
  'mode.list': () => ({ ok: true, message: modes.all().map((m) => `${m.name}${m.id === modes.active ? ' (увімкнено)' : ''}: ${about(m)}`).join('\n') }),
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
    Object.assign(m, set);
    modes.save(l);
    return { ok: true, message: `${fresh ? 'Створив' : 'Змінив'} режим «${m.name}»: ${about(m)}${missing.length ? `. Не знайшов на комп’ютері: ${missing.join(', ')}` : ''}` };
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
    const now = { tab: tabName() || '', mode: activeMode()?.name || '', music: music.now?.playing ? music.now.title : '', modes: modes.all().map((m) => ({ id: m.id, name: m.name })) };
    if (JSON.stringify(now) === told) return;
    api('/ui/context', 'POST', now).then(() => { told = JSON.stringify(now); }).catch(() => {});
  }, 150);
}
on('host', () => {
  if (!host.real) return;
  listen(); context();
  ['tab', 'modes', 'music'].forEach((e) => on(e, context));
});
