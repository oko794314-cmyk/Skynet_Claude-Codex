// Scenarios: first the list of what you already have, then the node editor of one of them.
// Same node types, ports and saved format as the core. In a browser a small runner walks the graph here.
import { forget } from '../core/cloud-sync.js';
import { $, $$, icon, esc, store, uid, toast, clamp, sheet, on, emit } from '../core/lib.js';
import { head, btn, mascot, ask, choose } from '../core/page.js';
import { host, api, stream } from '../core/host.js';
import { say } from '../core/shell.js';
import { sendToChat } from './chat.js';
import { run as runAct, speak } from '../core/actions.js';
import { log } from '../core/log.js';
import { eventRows, timeRows, eventName, eventIcon } from './flow-events.js';
import { blockOf, palette, DAYS } from '../core/blocks.js';
import { openEditor, shown, title } from './flow-editor.js';

const node = (type, x, y, params = {}) => ({ id: `n${uid()}`, type, name: '', x, y, params });
/** A straight ready scenario: start, then the steps one after another in a row. */
const chain = (id, name, ic, phrase, steps) => {
  const nodes = [node('start', 40, 140), ...steps.map(([t, params], i) => node(t, 40 + 230 * (i + 1), 140, params))];
  return { id, name, icon: ic, nodes, edges: nodes.slice(1).map((n, i) => ({ id: uid(), from: nodes[i].id, port: 'out', to: n.id })), triggers: { phrases: [phrase] } };
};
const examples = () => [
  chain('ex1', 'Прийшов додому', 'house', 'я вдома', [['act:music', { value: 'play' }], ['act:volume', { value: 35 }], ['act:warmth', { value: 30 }], ['notify', { text: 'З поверненням' }]]),
  chain('ex2', 'Сідаю вчитися', 'book-open', 'вчитися', [['act:timer', { value: 45 }], ['act:volume', { value: 15 }], ['act:scene', { value: 'lis' }]]),
  chain('ex3', 'Граю', 'gamepad-2', 'го грати', [['act:volume', { value: 70 }], ['act:app', { value: 'CS2' }], ['act:speak', { value: 'Гарної гри' }]]),
  chain('ex4', 'Іду спати', 'moon', 'на добраніч', [['act:music', { value: 'pause' }], ['act:warmth', { value: 70 }], ['act:volume', { value: 10 }]]),
];
let demo = null; // the same examples for the whole visit, until something is saved
let remote = []; // in the app the scenarios live in the core; this is the last list it gave
export const flows = {
  all: () => (host.real ? remote : store.get('flows', null) || (demo ||= examples())),
  save(l) {
    if (!host.real) return store.set('flows', l);
    remote = l;
    l.filter((s) => String(s.id).startsWith('new')).forEach(async (s) => { // made elsewhere in the window («Покажи раз»)
      try { s.id = (await api('/scenarios', 'POST', s)).id; } catch (e) { toast(e.message); }
    });
    return true;
  },
};
const reload = async () => { if (host.real) try { remote = await api('/scenarios'); emit('flows'); } catch { /* the tab asks again */ } };
on('host', reload);
on('scenarios', reload); // the agent has saved one

/** Runs a scenario the core has: its questions come on top of any tab, its messages into the island. */
export async function runRemote(sc) {
  try {
    const r = await api(`/scenarios/${sc.id}/run`, 'POST', { text: '' });
    say({ icon: 'workflow', text: `Виконую «${sc.name}»`, always: true });
    await stream(`/runs/${r.run_id}/events`, new AbortController().signal, (kind, d) => {
      if (kind === 'approval.requested') sheet(d.label || 'Продовжити?', (b, close) => {
        let yes = false;
        b.innerHTML = `${btn('Так', 'check', 'data-y', true)}${btn('Ні', 'x', 'data-n')}`;
        b.onclick = (e) => { if (e.target.closest('button')) { yes = !!e.target.closest('[data-y]'); close(); } };
        b.closest('dialog').addEventListener('close', () => api(`/runs/${r.run_id}/approvals/${d.id}`, 'POST', { approved: yes }).catch((e) => toast(e.message)));
      });
      else if (kind === 'error') toast(d.message);
      else if (kind === 'message.completed' && d.text) say({ icon: 'workflow', text: d.text.slice(0, 160), always: true });
    });
  } catch (e) { toast(e.message); }
}

const fill = (v, vars) => String(v ?? '').replace(/\{\{\s*([\w.]+)\s*\}\}/g, (_, k) => vars[k] ?? '');
/** The browser runner. `mark(nodeId, state)` lights the block being done. */
export async function runLocal(sc, mark = () => {}, alive = () => true, only = null) {
  const d = new Date(), vars = { last: '', 'now.time': d.toTimeString().slice(0, 5), 'now.date': d.toLocaleDateString('uk'), 'now.weekday': DAYS[(d.getDay() + 6) % 7][0] }, next = (n, port) => sc.edges.filter((e) => e.from === n.id && e.port === port).map((e) => sc.nodes.find((x) => x.id === e.to)).filter(Boolean);
  let steps = 0, stopped = false; const told = new Set();
  async function walk(n) {
    if (!alive() || stopped || ++steps > 300) return;
    mark(n.id, 'run');
    const p = n.params, t = n.type;
    let ports = ['out'];
    await new Promise((r) => setTimeout(r, t === 'wait' ? clamp(+p.seconds || 0, 0, 600) * 1000 : 350));
    if (!alive()) return;
    const b = blockOf(n), act = { app: 'app', volume: 'volume', site: 'url', keys: 'keys', play: 'music', pause: 'music', next: 'music' }[b.id] || (t.startsWith('act:') && t.slice(4));
    if (act === 'click' || act === 'drag') { if (await runAct({ kind: act, value: p.value }, sc.name) === false) { mark(n.id, 'bad'); return; } }
    else if (act) { const v = act === 'music' ? b.id : p[b.params[0]?.key], out = runAct({ kind: act, value: ['volume', 'warmth', 'timer'].includes(act) ? +v || 0 : fill(v, vars) }, sc.name); if (typeof out === 'string') vars.last = out; }
    else if (t === 'notify' || t === 'result') { say({ icon: 'bell', text: fill(p.text ?? '{{last}}', vars) || sc.name, always: true }); }
    else if (t === 'template') vars.last = fill(p.text, vars);
    else if (t === 'loop' || t === 'parallel') { const k = t === 'loop'; for (let i = 0; i < clamp(+(k ? p.count : p.branches) || 0, 0, 20); i++) { vars.index = i; for (const x of next(n, k ? 'body' : `b${i + 1}`)) await walk(x); } ports = ['done']; }
    else if (t === 'try') { for (const x of next(n, 'try')) await walk(x); ports = ['done']; }
    else if (t === 'stop') { stopped = true; if (p.message) say({ icon: 'flag', text: fill(p.message, vars), always: true }); return mark(n.id, 'ok'); }
    else if (t === 'now') vars.last = new Date().toLocaleString('uk');
    else if (t === 'if') { const l = fill(p.left, vars), r = fill(p.right, vars), ok = { regex: r.split('|').includes(l), '>=': l >= r, 'порожньо': !l.trim(), 'не порожньо': !!l.trim(), '==': l === r, '!=': l !== r, 'містить': l.includes(r), '>': +l > +r, '<': /:/.test(r) ? l < r : +l < +r }[p.op || '==']; ports = [ok ? 'true' : 'false']; }
    else if (t === 'confirm') ports = [await new Promise((res) => { let v = 'no'; sheet(fill(p.question, vars) || 'Продовжити?', (b, close) => { b.innerHTML = `${btn('Так', 'check', 'data-y', true)}${btn('Ні', 'x', 'data-n')}`; b.onclick = (e) => { if (e.target.closest('button')) { v = e.target.closest('[data-y]') ? 'yes' : 'no'; close(); } }; b.closest('dialog').addEventListener('close', () => res(v)); }); })];
    else if (!['start', 'wait', 'hotkey', 'comment', 'merge'].includes(t) && !told.has(b.label)) { told.add(b.label); toast(`«${b.label}» спрацює в додатку на комп’ютері`); }
    mark(n.id, 'ok', typeof vars.last === 'string' ? vars.last : '');
    if (only) return;
    for (const port of ports) for (const x of next(n, port)) await walk(x);
  }
  if (only) return walk({ ...only, id: only.id });
  for (const s of sc.nodes.filter((x) => x.type === 'start' || x.type === 'hotkey')) await walk(s);
  log.add('workflow', `Сценарій «${sc.name}»`);
}

/** Ready starts for a new scenario: the person changes a block or two and it is theirs. */
const READY = [
  ['Мій ранок', 'sun', 'доброго ранку', [['weather'], ['notify'], ['music']]], ['Сідаю вчитися', 'book-open', 'вчитися', [['volume', 15], ['timer', 45], ['notify', 'Час учитись']]],
  ['Граю', 'gamepad-2', 'го грати', [['close', 'Chrome'], ['volume', 70], ['app', 'Steam']]], ['Кіно ввечері', 'film', 'кіно', [['bright', 30], ['warmth', 60], ['volume', 55], ['film', '']]],
  ['Іду спати', 'moon', 'на добраніч', [['pause'], ['warmth', 70], ['bright', 20], ['confirm', 'Приспати комп’ютер?'], ['sleep']]], ['Робота', 'briefcase', 'робота', [['app', 'Telegram'], ['site', 'https://mail.google.com'], ['quiet', 60]]],
];

export function mount(main) {
  let list = flows.all(), sc = null, raw = null, running = null, alive = true, lit = {}, notes = {}, ed = null;
  const of = (n) => blockOf(n, raw);

  /* ---------- saving ---------- */
  const timers = new Map();
  function save(s = sc) {
    if (!host.real) return flows.save(list);
    clearTimeout(timers.get(s));
    timers.set(s, setTimeout(async () => { try { const fresh = s.id.startsWith('new') || s.id.startsWith('ex'); const out = await api(fresh ? '/scenarios' : `/scenarios/${s.id}`, fresh ? 'POST' : 'PUT', s); s.id = out.id; } catch (e) { toast(e.message); } }, 500));
  }
  function removeScenario(s) {
    const i = list.indexOf(s); list.splice(i, 1);
    if (running?.sc === s) halt();
    if (host.real && !/^ex/.test(s.id)) api(`/scenarios/${s.id}`, 'DELETE').then(() => forget('scenario', s.id)).catch((e) => toast(e.message)); else flows.save(list);
    showList();
    toast(`«${s.name}» видалено`, { label: 'Повернути', run: () => { if (host.real) s.id = `new${uid()}`; list.splice(i, 0, s); save(s); if (!sc) showList(); } });
  }
  function create() {
    sheet('Новий сценарій', (b, close) => {
      const pal = palette(raw), of1 = (id) => pal.find((x) => x.id === (id === 'music' ? 'play' : id));
      const cards = READY.map(([name, ic, phrase, steps]) => [name, ic, phrase, steps.map(([id, v]) => [of1(id), v]).filter(([x]) => x)]);
      b.closest('dialog').classList.add('wide');
      b.innerHTML = `<form class="new-sc"><input class="field" name="n" maxlength="80" placeholder="Назва, напр. Робота" aria-label="Назва сценарію"><button class="btn main">${icon('plus', 18)}Порожній</button></form><h3>Або почни з готового</h3><div class="readies">${cards.map(([name, ic, , steps], i) => `<button type="button" class="ready" data-i="${i}" style="--i:${i}"><i>${icon(ic, 24)}</i><b>${name}</b><span>${steps.map(([x]) => `<u title="${esc(x.label)}">${icon(x.icon, 15)}</u>`).join('')}</span></button>`).join('')}</div>`;
      const open = (s) => { let name = s.name, k = 2; while (list.some((x) => x.name.toLowerCase() === name.toLowerCase())) name = `${s.name} ${k++}`; s.name = name; close(); list.unshift(s); save(s); showEditor(s); };
      $('form', b).onsubmit = (e) => { e.preventDefault(); const typed = e.target.n.value.trim(), name = typed || 'Мій сценарій'; open({ id: `new${uid()}`, name, nodes: [node('start', 40, 140)], edges: [], triggers: { phrases: typed ? [typed.toLowerCase()] : [] } }); };
      b.onclick = (e) => {
        const c = cards[e.target.closest('.ready')?.dataset.i]; if (!c) return;
        const s = chain(`new${uid()}`, c[0], c[1], c[2], c[3].map(([x, v]) => [x.type, { ...Object.fromEntries(x.params.map((p, i) => [p.key, i || v === undefined ? p.default : v])), ...x.set }]));
        s.edges.forEach((e2) => { if (s.nodes.find((n) => n.id === e2.from).type === 'confirm') e2.port = 'yes'; });
        if (list.some((x) => x.triggers?.phrases?.some((p) => p.toLowerCase() === c[2]))) s.triggers.phrases = []; // a phrase belongs to one scenario
        open(s);
      };
    });
  }

  /* ---------- running ---------- */
  const mark = (id, state, text, bad) => {
    lit[id] = state;
    if (text) { notes[id] = { text: text.slice(0, 400), bad }; ed?.said(id); }
    $$(`[data-n="${id}"]`, main).forEach((el) => { el.classList.remove('run', 'ok', 'bad'); el.classList.add(state); });
  };
  const approve = (run, a) => sheet(a.label || 'Продовжити?', (b, close) => { // closing the question means «Ні»
    let yes = false;
    b.innerHTML = `${btn('Так', 'check', 'data-y', true)}${btn('Ні', 'x', 'data-n')}`;
    b.onclick = (e) => { if (e.target.closest('button')) { yes = !!e.target.closest('[data-y]'); close(); } };
    b.closest('dialog').addEventListener('close', () => api(`/runs/${run}/approvals/${a.id}`, 'POST', { approved: yes }).catch((e) => toast(e.message)));
  });
  function halt() {
    if (!running) return;
    running.abort.abort();
    if (running.id) api(`/runs/${running.id}/cancel`, 'POST').catch(() => {});
    running = null; lit = {};
  }
  /** Runs the whole scenario, or one block of it alone (`only`). */
  async function start(s, only = null) {
    const same = running?.sc === s;
    halt();
    if (same) return repaint();
    const me = (running = { sc: s, abort: new AbortController() });
    lit = {}; notes = {}; repaint();
    try {
      if (host.real) {
        const r = await api('/scenario-drafts/run', 'POST', { scenario: only ? { name: s.name, nodes: [only], edges: [] } : s, text: '' }); me.id = r.run_id;
        await stream(`/runs/${r.run_id}/events`, me.abort.signal, (kind, d) => {
          if (kind === 'scenario.node') mark(d.node, d.status === 'running' ? 'run' : d.status === 'ok' ? 'ok' : 'bad', d.error || d.out, !!d.error);
          else if (kind === 'approval.requested') approve(r.run_id, d);
          else if (kind === 'error') toast(d.message);
          else if (kind === 'message.completed') say({ icon: 'workflow', text: d.text.slice(0, 160), always: true });
        });
      } else await runLocal(s, mark, () => alive && running === me, only);
    } catch (e) { if (!me.abort.signal.aborted) toast(e.message); }
    if (running === me) { running = null; repaint(); setTimeout(() => { if (!running && alive) { lit = {}; $$('.run,.ok,.bad', main).forEach((x) => x.classList.remove('run', 'ok', 'bad')); } }, 1800); }
  }
  const repaint = () => { if (!alive) return; if (sc) ed?.draw(); else showList(false); };

  /* ---------- the list ---------- */
  const order = (s) => { // blocks in the order they run, for the little chain on a card
    const seen = new Set(), out = [], walk = (n) => { if (!n || seen.has(n.id)) return; seen.add(n.id); out.push(n); s.edges.filter((e) => e.from === n.id).forEach((e) => walk(s.nodes.find((x) => x.id === e.to))); };
    s.nodes.filter((n) => n.type === 'start' || n.type === 'hotkey').forEach(walk); s.nodes.forEach(walk);
    return out.filter((n) => n.type !== 'start');
  };
  const when = (s) => {
    const t = s.triggers || {}, out = [];
    if (t.phrases?.length) out.push(`${icon('message-square', 14)}«${esc(t.phrases[0])}»`);
    if (t.events?.length) out.push(`${icon(eventIcon(t.events[0]), 14)}${esc(eventName(t.events[0]))}`);
    const daily = t.schedule?.find((r) => r.kind === 'daily');
    if (daily) out.push(`${icon('clock', 14)}${daily.time}`);
    if (t.hotkeys?.length) out.push(`${icon('keyboard', 14)}${esc(t.hotkeys[0])}`);
    return out.map((x) => `<span>${x}</span>`).join('') || '<span>тільки кнопкою</span>';
  };
  function showList(anim = true) {
    ed?.close(); ed = null; sc = null;
    const card = (s, i) => {
      const steps = order(s), on = running?.sc === s, first = s.icon || (steps[0] ? of(steps[0]).icon : 'workflow');
      return `<article class="sc ${on ? 'on' : ''}" style="--i:${i}" data-s="${esc(s.id)}">
        <button type="button" class="sc-open" data-l="open" aria-label="Відкрити «${esc(s.name)}»"></button>
        <i class="sc-ic">${icon(first, 28)}</i>
        <div class="sc-name"><h3>${esc(s.name)}</h3><p>${s.enabled === false ? 'Сам не запускається. Увімкни в меню «…»' : when(s)}</p></div>
        <div class="sc-chain">${steps.slice(0, 6).map((n) => `<i class="${lit[n.id] && on ? lit[n.id] : ''}" data-n="${n.id}" title="${esc(title(n, of(n)))} ${esc(shown(n, of(n)))}">${icon(of(n).icon, 17)}</i>`).join('') || '<em>ще порожній</em>'}${steps.length > 6 ? `<em>+${steps.length - 6}</em>` : ''}</div>
        <button type="button" class="sc-play" data-l="play" aria-label="${on ? 'Зупинити' : 'Запустити'} «${esc(s.name)}»">${icon(on ? 'square' : 'play', on ? 18 : 21, 2.2)}</button>
        <button type="button" class="round sc-more" data-l="more" aria-label="Ще дії з «${esc(s.name)}»">${icon('ellipsis', 20)}</button>
      </article>`;
    };
    main.innerHTML = `<div class="page sclist ${anim ? 'enter' : ''}">${head('Сценарії', 'Твої готові набори дій. Натисни на картку, щоб відкрити й поміняти блоки.', btn('З відео', 'film', 'data-l="video"') + btn('Новий', 'plus', 'data-l="new"', true))}
      <div class="sc-all">${list.map(card).join('')}</div>${list.length ? '' : `<div class="empty-state">${mascot(150)}<p>Ще немає жодного сценарію.</p>${btn('Створити перший', 'plus', 'data-l="new"', true)}</div>`}</div>`;
  }
  function more(s) {
    const start = s.enabled === false && host.real ? [{ id: 'on', name: 'Увімкнути на цьому комп’ютері', icon: 'power' }] : [];
    choose(s.name, [...start, { id: 'ren', name: 'Перейменувати', icon: 'pencil' }, { id: 'copy', name: 'Зробити копію', icon: 'copy' }, { id: 'del', name: 'Видалити', icon: 'trash-2' }], async (id) => {
      if (id === 'on') { try { Object.assign(s, await api(`/scenarios/${s.id}`, 'PATCH', { enabled: true })); toast('Увімкнено'); } catch (e) { toast(e.message); } showList(false); }
      else if (id === 'ren') { const n = await ask('Назва сценарію', s.name); if (n) { s.name = n.slice(0, 80); save(s); showList(false); } }
      else if (id === 'copy') { const c = { ...structuredClone(s), id: `new${uid()}`, name: `${s.name} (копія)`.slice(0, 80), triggers: { phrases: [] } }; list.splice(list.indexOf(s) + 1, 0, c); save(c); showList(false); }
      else removeScenario(s);
    });
  }

  /* ---------- the editor of one scenario ---------- */
  function triggers() {
    sheet('Коли запускати', (b, close) => {
      const t = (sc.triggers ||= {}), s = sc;
      b.innerHTML = `<form><label class="lab">Фраза в чаті чи на Головній<input class="field" name="p" value="${esc((t.phrases || []).join(', '))}" placeholder="мій вечір"></label><label class="lab">Клавіші (працює в додатку)<input class="field" name="h" value="${esc((t.hotkeys || []).join(', '))}" placeholder="ctrl+alt+g"></label><p class="lab">За часом</p><div data-times></div><p class="lab">Сам, коли щось сталося</p><div data-events></div><p class="err" hidden></p><button class="btn main">Зберегти</button></form>`;
      const times = timeRows($('[data-times]', b), (t.schedule || []).filter((r) => r.kind === 'daily')), other = (t.schedule || []).filter((r) => r.kind !== 'daily');
      const events = eventRows($('[data-events]', b), t.events || []);
      b.oninput = () => { $('.err', b).hidden = true; };
      $('form', b).onsubmit = (e) => {
        e.preventDefault();
        const split = (v) => v.split(',').map((x) => x.trim()).filter(Boolean), list = events(), bad = list.find((x) => x.app === '');
        if (bad) { const p = $('.err', b); p.hidden = false; p.textContent = 'Напиши, яка програма'; return; }
        if (split(e.target.p.value).join() !== (t.phrases || []).join()) delete t.exact; // the person's own phrase may be said loosely
        t.phrases = split(e.target.p.value); t.hotkeys = split(e.target.h.value); t.events = list; t.schedule = [...other, ...times()]; save(s); close(); if (sc === s) ed.draw();
      };
    });
  }
  const whenText = () => { const t = sc.triggers || {}, r = t.schedule?.find((x) => x.kind === 'daily'); return t.phrases?.[0] ? `«${t.phrases[0]}»` : r ? `О ${r.time}` : t.events?.[0] ? eventName(t.events[0]) : 'Коли запускати'; };
  async function rename() { const s = sc, n = await ask('Назва сценарію', s.name); if (n) { s.name = n.slice(0, 80); save(s); if (sc === s) ed.draw(); } }
  function showEditor(s) {
    ed?.close(); sc = s; notes = {};
    ed = openEditor(main, s, {
      raw, save, back: () => showList(), rename, triggers, when: whenText, note: (id) => notes[id], others: () => list.filter((x) => x !== s).map((x) => x.name),
      state: () => ({ on: running?.sc === s, lit }), run: (only) => start(s, only || null),
    });
  }

  main.onclick = async (e) => {
    const l = e.target.closest('[data-l]')?.dataset.l;
    if (l === 'video') {
      const v = await ask('Сценарій з відео', '', 'Посилання на YouTube чи TikTok, і що саме повторити', 'Подивитись');
      if (v) sendToChat(`Подивись відео і зроби з нього сценарій: ${v}`);
      return;
    }
    if (l) {
      const s = list.find((x) => x.id === e.target.closest('[data-s]')?.dataset.s);
      if (l === 'new') create(); else if (l === 'open') showEditor(s); else if (l === 'play') start(s); else more(s);
      return;
    }
  };

  showList();
  if (host.real) Promise.all([api('/scenarios/nodes'), api('/scenarios')]).then(([c, l]) => { if (!alive) return; raw = [...c.nodes, ...c.tools]; if (sc) return; list = remote = l; showList(); }).catch((e) => toast(e.message));
  const fresh = on('flows', () => { list = remote; if (!sc) showList(false); }); // made by the agent while the list is open
  return () => { alive = false; fresh(); ed?.close(); halt(); main.onclick = null; };
}
