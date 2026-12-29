// Scenarios: first the list of what you already have, then the node editor of one of them.
// Same node types, ports and saved format as the core. In a browser a small runner walks the graph here.
import { forget } from '../core/cloud-sync.js';
import { $, $$, icon, esc, store, uid, toast, clamp, sheet, calm, on, emit } from '../core/lib.js';
import { head, btn, mascot, ask, choose } from '../core/page.js';
import { host, api, stream } from '../core/host.js';
import { say } from '../core/shell.js';
import { sendToChat } from './chat.js';
import { run as runAct, speak } from '../core/actions.js';
import { SCENES } from '../core/scene.js';
import { log } from '../core/log.js';
import { eventRows, eventName, eventIcon } from './flow-events.js';
import { plain, field, POPULAR, HINTS, GROUPS } from '../core/blocks.js';

const P = (key, label, def = '', kind = 'text', options) => ({ key, label, default: def, kind, options });
// the browser catalog: a part of the core's nodes plus the actions this window can really do
const LOCAL = [
  ['start', 'Старт', 'flow', 'play', [], ['out']], ['wait', 'Пауза', 'flow', 'clock', [P('seconds', 'Секунди', 2, 'number')], ['out']],
  ['if', 'Умова', 'flow', 'split', [P('left', 'Ліворуч', '{{last}}'), P('op', 'Порівняння', '==', 'select', ['==', '!=', 'містить', '>', '<']), P('right', 'Праворуч')], ['true', 'false']],
  ['confirm', 'Спитати «Так/Ні»', 'flow', 'help', [P('question', 'Запитання', 'Продовжити?', 'textarea')], ['yes', 'no']],
  ['loop', 'Повторити N разів', 'flow', 'repeat', [P('count', 'Скільки разів', 3, 'number')], ['body', 'done']],
  ['template', 'Текст із шаблону', 'text', 'text', [P('text', 'Шаблон', '{{last}}', 'textarea')], ['out']],
  ['now', 'Зараз', 'time', 'clock', [], ['out']], ['notify', 'Сповіщення', 'net', 'bell', [P('text', 'Текст', '{{last}}', 'textarea')], ['out']],
  ['act:music', 'Музика', 'app', 'music', [P('value', 'Що зробити', 'play', 'select', [['play', 'Увімкнути'], ['pause', 'Пауза'], ['next', 'Наступна']])], ['out']], ['act:volume', 'Гучність', 'app', 'volume-2', [P('value', 'Від 0 до 100', 35, 'number')], ['out']],
  ['act:warmth', 'Тепліший екран', 'app', 'sun', [P('value', 'Від 0 до 100', 40, 'number')], ['out']], ['act:app', 'Відкрити програму', 'app', 'app-window', [P('value', 'Назва з Головної', 'Chrome')], ['out']],
  ['act:click', 'Клацнути мишкою', 'app', 'mouse-pointer-click', [P('value', 'Місце (записується «Покажи раз»)', '')], ['out']], ['act:drag', 'Перетягнути', 'app', 'mouse-pointer-click', [P('value', 'Місце (записується «Покажи раз»)', '')], ['out']],
  ['act:url', 'Відкрити сайт', 'app', 'globe', [P('value', 'Адреса', 'https://youtube.com')], ['out']], ['act:speak', 'Сказати вголос', 'app', 'message-square', [P('value', 'Текст', 'Все готово')], ['out']],
  ['act:timer', 'Таймер', 'app', 'timer', [P('value', 'Хвилини', 25, 'number')], ['out']], ['act:scene', 'Фон', 'app', 'image', [P('value', 'Фон', 'nich', 'select', Object.entries(SCENES).map(([k, v]) => [k, v[0]]))], ['out']],
].map(([type, label, category, ic, params, ports]) => ({ type, label, category, icon: ic, params, ports }));
const PORTS = { true: 'Так', false: 'Ні', yes: 'Так', no: 'Ні', body: 'Щоразу', done: 'Готово', try: 'Спроба', catch: 'Помилка', default: 'Інакше' };
const NICONS = { play: 'play', key: 'keyboard', flag: 'flag', split: 'split', repeat: 'repeat', stop: 'square', skip: 'skip-forward', clock: 'clock', shield: 'shield', branch: 'git-branch', merge: 'merge', link: 'link', note: 'sticky-note', help: 'circle-help', var: 'variable', plus: 'plus', calc: 'calculator', dice: 'dice-5', text: 'type', regex: 'regex', braces: 'braces', list: 'list', globe: 'globe', bell: 'bell', tool: 'wrench' };
const W = 112; // a block is a square tile with its name under it

const node = (type, x, y, params = {}) => ({ id: `n${uid()}`, type, name: '', x, y, params });
/** A straight ready scenario: start, then the steps one after another in a gentle zigzag. */
const chain = (id, name, ic, phrase, steps) => {
  const nodes = [node('start', 40, 140), ...steps.map(([t, params], i) => node(t, 40 + 220 * (i + 1), i % 2 ? 220 : 60, params))];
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
export async function runLocal(sc, mark = () => {}, alive = () => true) {
  const vars = { last: '' }, next = (n, port) => sc.edges.filter((e) => e.from === n.id && e.port === port).map((e) => sc.nodes.find((x) => x.id === e.to)).filter(Boolean);
  let steps = 0;
  async function walk(n) {
    if (!alive() || ++steps > 300) return;
    mark(n.id, 'run');
    const p = n.params, t = n.type;
    let ports = ['out'];
    await new Promise((r) => setTimeout(r, t === 'wait' ? clamp(+p.seconds || 0, 0, 600) * 1000 : 350));
    if (!alive()) return;
    if (t === 'act:click' || t === 'act:drag') { if (await runAct({ kind: t.slice(4), value: p.value }, sc.name) === false) { mark(n.id, 'bad'); return; } }
    else if (t.startsWith('act:')) { const kind = t.slice(4), num = ['volume', 'warmth', 'timer'].includes(kind); vars.last = runAct({ kind, value: num ? +p.value || 0 : fill(p.value, vars) }, sc.name); }
    else if (t === 'notify' || t === 'result') { say({ icon: 'bell', text: fill(p.text ?? '{{last}}', vars) || sc.name, always: true }); }
    else if (t === 'template') vars.last = fill(p.text, vars);
    else if (t === 'now') vars.last = new Date().toLocaleString('uk');
    else if (t === 'if') { const l = fill(p.left, vars), r = fill(p.right, vars), ok = { '==': l === r, '!=': l !== r, 'містить': l.includes(r), '>': +l > +r, '<': +l < +r }[p.op || '==']; ports = [ok ? 'true' : 'false']; }
    else if (t === 'confirm') ports = [await new Promise((res) => { let v = 'no'; sheet(fill(p.question, vars) || 'Продовжити?', (b, close) => { b.innerHTML = `${btn('Так', 'check', 'data-y', true)}${btn('Ні', 'x', 'data-n')}`; b.onclick = (e) => { if (e.target.closest('button')) { v = e.target.closest('[data-y]') ? 'yes' : 'no'; close(); } }; b.closest('dialog').addEventListener('close', () => res(v)); }); })];
    else if (t === 'loop') { for (let i = 0; i < clamp(+p.count || 0, 0, 20); i++) { vars.index = i; for (const x of next(n, 'body')) await walk(x); } ports = ['done']; }
    else if (t !== 'start' && t !== 'wait' && t !== 'hotkey' && t !== 'comment' && t !== 'merge') { mark(n.id, 'bad'); toast(`Крок «${n.name || t}» працює лише в додатку`); return; }
    mark(n.id, 'ok');
    for (const port of ports) for (const x of next(n, port)) await walk(x);
  }
  for (const s of sc.nodes.filter((x) => x.type === 'start' || x.type === 'hotkey')) await walk(s);
  log.add('workflow', `Сценарій «${sc.name}»`);
}

const PALETTE_SIZE = 9;
const RING = ['act:volume', 'act:warmth']; // blocks whose number is turned on a ring around the tile
const AGENT = (t) => t.startsWith('tool:') || t === 'notify' || t === 'act:speak';

export function mount(main) {
  let list = flows.all(), sc = null, catalog = LOCAL.map(plain), view = { x: 20, y: 20, z: 1 }, picked = null, running = null, alive = true, lit = {}, off = () => {};
  const meta = (t) => catalog.find((c) => c.type === t) || plain({ type: t, label: t.replace(/^tool:/, ''), icon: 'tool', params: [], ports: ['out'] });
  const ic = (c) => NICONS[c.icon] || c.icon;
  const paramsOf = (c) => c.params?.length ? c.params : Object.entries(c.schema?.properties || {}).map(([k, v]) => P(k, field(k, v.description), '', v.type === 'boolean' ? 'bool' : 'text'));
  /** What a block is set to, said the way a person would. */
  const shown = (n) => {
    const p = paramsOf(meta(n.type))[0]; if (!p) return '';
    const v = n.params[p.key] ?? p.default ?? '';
    if (v === '') return '';
    if (p.kind === 'select') { const o = p.options.find((x) => Array.isArray(x) && x[0] === v); if (o) return o[1]; }
    if (n.type === 'act:timer') return `${v} хв`;
    if (n.type === 'wait') return `${v} с`;
    if (n.type === 'act:click' || n.type === 'act:drag') { try { return JSON.parse(v).app.replace('store:', '').replace(/^screen$/, 'екран').slice(0, 20); } catch { return ''; } }
    return String(v).replace(/^https?:\/\//, '').slice(0, 20);
  };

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
  async function create() {
    const name = await ask('Назва сценарію', '', 'Наприклад: Робота'); if (!name) return;
    const s = { id: `new${uid()}`, name: name.slice(0, 80), nodes: [node('start', 40, 140)], edges: [], triggers: { phrases: [name.toLowerCase().slice(0, 80)] } };
    list.unshift(s); save(s); showEditor(s);
  }

  /* ---------- running ---------- */
  const mark = (id, state) => {
    lit[id] = state;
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
  async function start(s) {
    const same = running?.sc === s;
    halt();
    if (same) return repaint();
    const me = (running = { sc: s, abort: new AbortController() });
    lit = {}; picked = null; repaint();
    try {
      if (host.real) {
        const r = await api('/scenario-drafts/run', 'POST', { scenario: s, text: '' }); me.id = r.run_id;
        await stream(`/runs/${r.run_id}/events`, me.abort.signal, (kind, d) => {
          if (kind === 'scenario.node') mark(d.node, d.status === 'running' ? 'run' : d.status === 'ok' ? 'ok' : 'bad');
          else if (kind === 'approval.requested') approve(r.run_id, d);
          else if (kind === 'error') toast(d.message);
          else if (kind === 'message.completed') say({ icon: 'workflow', text: d.text.slice(0, 160), always: true });
        });
      } else await runLocal(s, mark, () => alive && running === me);
    } catch (e) { if (!me.abort.signal.aborted) toast(e.message); }
    if (running === me) { running = null; repaint(); setTimeout(() => { if (!running && alive) { lit = {}; $$('.run,.ok,.bad', main).forEach((x) => x.classList.remove('run', 'ok', 'bad')); } }, 1800); }
  }
  const repaint = () => { if (!alive) return; if (sc) draw(); else showList(false); };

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
    if (t.hotkeys?.length) out.push(`${icon('keyboard', 14)}${esc(t.hotkeys[0])}`);
    return out.map((x) => `<span>${x}</span>`).join('') || '<span>тільки кнопкою</span>';
  };
  function showList(anim = true) {
    off(); off = () => {}; sc = null; picked = null;
    const card = (s, i) => {
      const steps = order(s), on = running?.sc === s, first = s.icon || (steps[0] ? ic(meta(steps[0].type)) : 'workflow');
      return `<article class="sc ${on ? 'on' : ''}" style="--i:${i}" data-s="${esc(s.id)}">
        <button type="button" class="sc-open" data-l="open" aria-label="Відкрити «${esc(s.name)}»"></button>
        <i class="sc-ic">${icon(first, 28)}</i>
        <div class="sc-name"><h3>${esc(s.name)}</h3><p>${s.enabled === false ? 'Сам не запускається. Увімкни в меню «…»' : when(s)}</p></div>
        <div class="sc-chain">${steps.slice(0, 6).map((n) => `<i class="${lit[n.id] && on ? lit[n.id] : ''}" data-n="${n.id}" title="${esc(meta(n.type).label)} ${esc(shown(n))}">${icon(ic(meta(n.type)), 17)}</i>`).join('') || '<em>ще порожній</em>'}${steps.length > 6 ? `<em>+${steps.length - 6}</em>` : ''}</div>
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
  let canvas, world, svg, inspect;
  const apply = () => { world.style.transform = `translate(${view.x}px,${view.y}px) scale(${view.z})`; canvas.style.backgroundPosition = `${view.x}px ${view.y}px`; canvas.style.backgroundSize = `${40 * view.z}px ${40 * view.z}px`; };
  const nodeEl = (id) => $(`[data-n="${id}"]`, world);
  const portPos = (id, port) => { const el = nodeEl(id); if (!el) return null; const n = sc.nodes.find((x) => x.id === id), dot = port === null ? $('.in', el) : $(`.out[data-port="${port}"]`, el); if (!dot) return null; return [n.x + dot.offsetLeft + 9, n.y + dot.offsetTop + 9]; };
  const curve = (a, b) => { const k = Math.max(50, Math.abs(b[0] - a[0]) / 2); return `M${a} C${a[0] + k},${a[1]} ${b[0] - k},${b[1]} ${b}`; };
  /** Blocks nothing follows yet get a dashed «+» to continue from. */
  const tails = () => sc.nodes.filter((n) => meta(n.type).ports.length && !sc.edges.some((e) => e.from === n.id));
  function wires(temp) {
    const beads = !calm();
    svg.innerHTML = sc.edges.map((e) => { const a = portPos(e.from, e.port), b = portPos(e.to, null); if (!a || !b) return ''; const d = curve(a, b); return `<path class="hit" data-e="${e.id}" d="${d}"/><path class="glow" d="${d}"/><path class="w ${running ? 'flow' : ''}" d="${d}"/>${beads ? `<circle class="bead" r="5"><animateMotion dur="2.6s" repeatCount="indefinite" path="${d}"/></circle>` : ''}`; }).join('')
      + tails().map((n) => { const a = portPos(n.id, meta(n.type).ports[0]); return a ? `<path class="more" d="M${a[0] + 12},${a[1]} h46"/>` : ''; }).join('')
      + (temp ? `<path class="w temp" d="${curve(...temp)}"/>` : '');
    $$('.plus', world).forEach((x) => x.remove());
    for (const n of tails()) {
      const a = portPos(n.id, meta(n.type).ports[0]); if (!a) continue;
      world.insertAdjacentHTML('beforeend', `<button type="button" class="plus" data-after="${n.id}" style="left:${a[0] + 58}px;top:${a[1] - 28}px" aria-label="Додати блок після «${esc(meta(n.type).label)}»">${icon('plus', 22)}</button>`);
    }
  }
  const level = (v) => clamp(+v || 0, 0, 100);
  const ringHtml = (v) => `<s class="ring"></s><u class="knob"></u><em class="val">${level(v)}</em>`;
  const setRing = (el, v) => { el.style.setProperty('--v', level(v)); const em = $('.val', el); if (em) em.textContent = level(v); };
  function draw() {
    $('.title', main).textContent = sc.name;
    $('[data-f=when] span', main).textContent = sc.triggers?.phrases?.[0] ? `«${sc.triggers.phrases[0]}»` : sc.triggers?.events?.[0] ? eventName(sc.triggers.events[0]) : 'Коли запускати';
    const on = running?.sc === sc;
    $('[data-f=run]', main).innerHTML = icon(on ? 'square' : 'play', on ? 18 : 21, 2.2);
    $('[data-f=run]', main).setAttribute('aria-label', on ? 'Стоп' : 'Запустити');
    $$('.node,.plus', world).forEach((e) => e.remove());
    for (const n of sc.nodes) {
      const c = meta(n.type), el = document.createElement('div'), first = n.type === 'start' || n.type === 'hotkey';
      el.className = `node ${n.id === picked ? 'sel' : ''} ${first ? 'first' : AGENT(n.type) ? 'agent' : ''} ${on && lit[n.id] ? lit[n.id] : ''}`; el.dataset.n = n.id; el.style.left = `${n.x}px`; el.style.top = `${n.y}px`; el.tabIndex = 0;
      el.innerHTML = `<i>${icon(ic(c), 38)}</i>${n.id === picked && RING.includes(n.type) ? ringHtml(n.params.value) : ''}<b>${esc(n.name || c.label)}</b><small>${esc(shown(n))}</small>${first ? '' : '<u class="dot in"></u>'}<div class="outs">${c.ports.map((p) => `<u class="dot out" data-port="${p}" title="${PORTS[p] || ''}">${c.ports.length > 1 ? `<em>${PORTS[p] || p}</em>` : ''}</u>`).join('')}</div>`;
      world.append(el);
      if (n.id === picked && RING.includes(n.type)) setRing(el, n.params.value);
    }
    wires(); apply(); drawInspect();
  }
  function drawInspect() {
    const n = sc.nodes.find((x) => x.id === picked);
    inspect.hidden = !n;
    $('.editor', main).classList.toggle('inspecting', !!n);
    if (!n) return;
    const c = meta(n.type), params = paramsOf(c);
    inspect.innerHTML = `<header><i>${icon(ic(c), 20)}</i><b>${esc(c.label)}</b><button type="button" class="round" data-f="close" aria-label="Закрити">${icon('x', 18)}</button></header>${HINTS[c.type] || c.desc ? `<p class="muted">${esc(HINTS[c.type] || c.desc.split(/(?<=\.)\s/)[0])}</p>` : ''}
      ${params.map((p) => { const v = n.params[p.key] ?? p.default ?? ''; return `<label class="lab">${esc(p.label)}${p.kind === 'textarea' ? `<textarea class="field" rows="3" data-k="${p.key}">${esc(v)}</textarea>` : p.kind === 'select' ? `<select class="field" data-k="${p.key}">${p.options.map((o) => { const [val, name] = Array.isArray(o) ? o : [o, o]; return `<option value="${esc(val)}" ${val === v ? 'selected' : ''}>${esc(name)}</option>`; }).join('')}</select>` : p.kind === 'bool' ? `<input type="checkbox" class="tog" data-k="${p.key}" ${v ? 'checked' : ''}>` : `<input class="field" data-k="${p.key}" value="${esc(v)}" ${p.kind === 'number' ? 'inputmode="decimal"' : ''}>`}</label>`; }).join('') || '<p class="muted">Тут нема чого налаштовувати.</p>'}
      ${btn('Прибрати блок', 'trash-2', 'data-f="del"')}`;
  }
  const freePort = (n) => meta(n.type).ports.find((p) => !sc.edges.some((x) => x.from === n.id && x.port === p));
  function add(type, after, at) {
    const c = meta(type), prev = after ? sc.nodes.find((x) => x.id === after) : at ? null : sc.nodes.find((x) => x.id === picked && freePort(x)) || tails().at(-1);
    const spot = at || [prev ? prev.x + 220 : 40, prev ? (prev.y > 140 ? prev.y - 160 : prev.y + (prev.type === 'start' ? -80 : 160)) : 140];
    const n = node(type, Math.round(spot[0]), Math.round(spot[1]), Object.fromEntries((c.params || []).map((p) => [p.key, p.default])));
    sc.nodes.push(n);
    const port = prev && freePort(prev);
    if (port && type !== 'start') sc.edges.push({ id: uid(), from: prev.id, port, to: n.id });
    picked = n.id; save(); draw();
    if (!at) reveal(n);
    nodeEl(n.id).animate?.([{ scale: .4, opacity: 0 }, { scale: 1, opacity: 1 }], { duration: calm() ? 0 : 320, easing: 'cubic-bezier(.2,.8,.2,1)' });
  }
  function reveal(n) { // pan so that the new block is in sight, away from the side panel
    const side = innerWidth > 760 ? 310 : 0, wide = canvas.clientWidth - side, x = view.x + n.x * view.z, y = view.y + n.y * view.z;
    if (x < 20 || x + W * view.z > wide - 20) view.x += wide / 2 - (x + W * view.z / 2);
    if (y < 20 || y + 150 * view.z > canvas.clientHeight - 110) view.y += canvas.clientHeight * .35 - y;
    apply();
  }
  function allBlocks(after) {
    sheet('Що зробити далі?', (b, close) => {
      b.closest('dialog').classList.add('wide');
      b.innerHTML = `<input class="field" type="search" placeholder="Напиши, що треба: звук, сайт, нагадати…" aria-label="Знайти блок"><div class="found"></div>`;
      const box = $('.found', b), q = $('input', b);
      const hint = (c) => HINTS[c.type] || String(c.desc || '').split(/[.(:;]/)[0].slice(0, 70);
      const card = (c, i) => `<button type="button" class="blk" data-t="${esc(c.type)}" style="--i:${Math.min(i, 20)}"><i>${icon(ic(c), 22)}</i><span><b>${esc(c.label)}</b><small>${esc(hint(c))}</small></span></button>`;
      const grid = (list) => `<div class="blks">${list.map(card).join('')}</div>`;
      const paint = () => {
        const s = q.value.toLowerCase().trim();
        const usable = catalog.filter((c) => c.type !== 'start');
        if (s) { const hit = usable.filter((c) => `${c.label} ${c.raw} ${hint(c)} ${c.desc || ''}`.toLowerCase().includes(s)); box.innerHTML = hit.length ? grid(hit.slice(0, 40)) : '<p class="muted">Нічого не знайшов. Напиши інакше.</p>'; return; }
        const popular = POPULAR.map((t) => usable.find((c) => c.type === t)).filter(Boolean);
        box.innerHTML = `<h3>Найчастіші</h3>${grid(popular)}<h3>Усе по темах</h3>${Object.entries(GROUPS).map(([k, name]) => { const hit = usable.filter((c) => c.group === k && !popular.includes(c)); return hit.length ? `<details class="blk-group"><summary><b>${name}</b><em>${hit.length}</em></summary>${grid(hit)}</details>` : ''; }).join('')}`;
      };
      q.oninput = paint; paint();
      box.onclick = (e) => { const t = e.target.closest('[data-t]')?.dataset.t; if (!t) return; close(); add(t, after); };
    });
  }
  function triggers() {
    sheet('Коли запускати', (b, close) => {
      const t = (sc.triggers ||= {}), s = sc;
      b.innerHTML = `<form><label class="lab">Фраза в чаті чи на Головній<input class="field" name="p" value="${esc((t.phrases || []).join(', '))}" placeholder="мій вечір"></label><label class="lab">Клавіші (працює в додатку)<input class="field" name="h" value="${esc((t.hotkeys || []).join(', '))}" placeholder="ctrl+alt+g"></label><p class="lab">Сам, коли щось сталося</p><div data-events></div><p class="err" hidden></p><button class="btn main">Зберегти</button></form>`;
      const events = eventRows($('[data-events]', b), t.events || []);
      b.oninput = () => { $('.err', b).hidden = true; };
      $('form', b).onsubmit = (e) => {
        e.preventDefault();
        const split = (v) => v.split(',').map((x) => x.trim()).filter(Boolean), list = events(), bad = list.find((x) => x.app === '');
        if (bad) { const p = $('.err', b); p.hidden = false; p.textContent = 'Напиши, яка програма'; return; }
        if (split(e.target.p.value).join() !== (t.phrases || []).join()) delete t.exact; // the person's own phrase may be said loosely
        t.phrases = split(e.target.p.value); t.hotkeys = split(e.target.h.value); t.events = list; save(s); close(); if (sc === s) draw();
      };
    });
  }
  const zoom = (z, cx = canvas.clientWidth / 2, cy = canvas.clientHeight / 2) => { z = clamp(z, .35, 1.8); view.x = cx - (cx - view.x) * z / view.z; view.y = cy - (cy - view.y) * z / view.z; view.z = z; apply(); };
  function fit() {
    if (!sc.nodes.length) { view = { x: 30, y: 30, z: 1 }; return apply(); }
    const xs = sc.nodes.map((n) => n.x), ys = sc.nodes.map((n) => n.y), x0 = Math.min(...xs), y0 = Math.min(...ys), w = Math.max(...xs) - x0 + W + (tails().length ? 130 : 0), h = Math.max(...ys) - y0 + 150;
    const z = clamp(Math.min((canvas.clientWidth - 60) / w, (canvas.clientHeight - 140) / h), .6, 1.2); // below .6 the text is unreadable: show from the start and let it be panned
    view = { z, x: Math.max(20, (canvas.clientWidth - w * z) / 2) - x0 * z, y: (canvas.clientHeight - 80 - h * z) / 2 - y0 * z }; apply();
  }
  const removeBlock = (id) => {
    const s = sc, back = { nodes: [...s.nodes], edges: [...s.edges] };
    s.nodes = s.nodes.filter((n) => n.id !== id); s.edges = s.edges.filter((e) => e.from !== id && e.to !== id); picked = null; save(); draw();
    toast('Блок прибрано', { label: 'Повернути', run: () => { Object.assign(s, back); save(s); if (sc === s) draw(); } });
  };

  function showEditor(s) {
    off(); sc = s; picked = null;
    main.innerHTML = `<div class="editor"><header><button type="button" class="round" data-f="back" aria-label="Усі сценарії">${icon('arrow-left', 22)}</button><button type="button" class="title" data-f="rename" title="Перейменувати"></button><span class="grow"></span><button type="button" class="chip" data-f="when">${icon('zap', 17)}<span></span></button><button type="button" class="sc-play" data-f="run"></button></header>
      <div class="canvas"><div class="world"><svg></svg></div><div class="zoom"><button type="button" class="round" data-f="out" aria-label="Менше">${icon('zoom-out', 19)}</button><button type="button" class="round" data-f="fit" aria-label="Показати все">${icon('maximize', 19)}</button><button type="button" class="round" data-f="in" aria-label="Більше">${icon('zoom-in', 19)}</button></div>
      <div class="palette-bar" aria-label="Блоки">${POPULAR.filter((t) => catalog.some((c) => c.type === t)).slice(0, PALETTE_SIZE).map((t) => `<button type="button" data-p="${t}" title="${esc(meta(t).label)}">${icon(ic(meta(t)), 22)}<span>${esc(meta(t).label)}</span></button>`).join('')}<button type="button" class="all" data-f="add" title="Усі блоки">${icon('plus', 22)}<span>Усі блоки</span></button></div></div><aside class="inspect" hidden></aside></div>`;
    canvas = $('.canvas', main); world = $('.world', main); svg = $('svg', world); inspect = $('.inspect', main);
    bind(); draw(); fit();
    const sizer = new ResizeObserver(() => { if (sc) fit(); }); let first = true;
    sizer.observe(canvas);
    off = () => sizer.disconnect();
  }

  function bind() {
    const pts = new Map(); let pinch = 0;
    canvas.addEventListener('wheel', (e) => { if (e.target.closest('.palette-bar')) return; e.preventDefault(); const r = canvas.getBoundingClientRect(); zoom(view.z * (e.deltaY < 0 ? 1.1 : .9), e.clientX - r.left, e.clientY - r.top); }, { passive: false });
    canvas.onpointerdown = (e) => {
      if (e.button || e.target.closest('.zoom,.plus,.palette-bar')) return;
      const r = canvas.getBoundingClientRect(), at = (ev) => [(ev.clientX - r.left - view.x) / view.z, (ev.clientY - r.top - view.y) / view.z];
      const out = e.target.closest('.out'), el = e.target.closest('.node'), hit = e.target.closest('[data-e]');
      const centre = el && $('i', el).getBoundingClientRect(); // the ring is the band around the tile, not the tile itself
      const ring = !out && e.target.closest('.ring,.knob') && Math.hypot(e.clientX - centre.x - centre.width / 2, e.clientY - centre.y - centre.height / 2) > centre.width * .56;
      e.preventDefault(); canvas.setPointerCapture(e.pointerId); pts.set(e.pointerId, e);
      const done = (fn) => { const up = (ev) => { if (ev.pointerId !== e.pointerId) { pts.delete(ev.pointerId); return; } pts.delete(ev.pointerId); pinch = 0; canvas.onpointermove = canvas.onpointerup = canvas.onpointercancel = null; fn?.(ev); }; canvas.onpointerup = canvas.onpointercancel = up; };
      if (ring) { // turn the number
        const n = sc.nodes.find((x) => x.id === el.dataset.n), tile = $('i', el);
        const turn = (ev) => { const b = tile.getBoundingClientRect(), deg = (Math.atan2(ev.clientX - b.x - b.width / 2, -(ev.clientY - b.y - b.height / 2)) * 180 / Math.PI + 360) % 360; let v = Math.round(deg / 3.6); if (Math.abs(v - (+n.params.value || 0)) > 50) v = v > 50 ? 0 : 100; n.params.value = v; setRing(el, v); $('small', el).textContent = shown(n); const f = $('[data-k=value]', inspect); if (f) f.value = v; };
        turn(e); canvas.onpointermove = turn; return done(() => save());
      }
      if (hit) { const s = sc, i = s.edges.findIndex((x) => x.id === hit.dataset.e), [gone] = s.edges.splice(i, 1); save(); wires(); toast('З’єднання прибрано', { label: 'Повернути', run: () => { s.edges.push(gone); save(s); if (sc === s) wires(); } }); return; }
      const x0 = e.clientX, y0 = e.clientY, vx = view.x, vy = view.y; let moved = false; const n = el && sc.nodes.find((x) => x.id === el.dataset.n); const nx = n?.x, ny = n?.y;
      canvas.onpointermove = (ev) => {
        pts.set(ev.pointerId, ev);
        if (pts.size > 1) { const [a, b] = [...pts.values()], d = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY); if (pinch) zoom(view.z * d / pinch, (a.clientX + b.clientX) / 2 - r.left, (a.clientY + b.clientY) / 2 - r.top); pinch = d; moved = true; return; }
        if (ev.pointerId !== e.pointerId || (!moved && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 5)) return;
        moved = true;
        if (out) wires([portPos(el.dataset.n, out.dataset.port), at(ev)]);
        else if (n) { n.x = Math.round(nx + (ev.clientX - x0) / view.z); n.y = Math.round(ny + (ev.clientY - y0) / view.z); el.style.left = `${n.x}px`; el.style.top = `${n.y}px`; wires(); }
        else { view.x = vx + ev.clientX - x0; view.y = vy + ev.clientY - y0; apply(); }
      };
      done((ev) => {
        if (out) {
          const under = document.elementFromPoint(ev.clientX, ev.clientY)?.closest('.node'), to = under?.dataset.n, from = el.dataset.n, port = out.dataset.port;
          if (to && to !== from && $('.in', under) && !sc.edges.some((x) => x.from === from && x.port === port && x.to === to)) { sc.edges.push({ id: uid(), from, port, to }); save(); }
          else if (!moved) toast('Потягни від кружечка до наступного блока');
          wires();
        } else if (!moved) { picked = el?.dataset.n || null; draw(); } else if (n) save();
      });
    };
    world.onclick = (e) => { const p = e.target.closest('.plus'); if (p) allBlocks(p.dataset.after); };
    world.onkeydown = (e) => {
      const el = e.target.closest('.node'); if (!el) return;
      const n = sc.nodes.find((x) => x.id === el.dataset.n), d = { ArrowLeft: [-12, 0], ArrowRight: [12, 0], ArrowUp: [0, -12], ArrowDown: [0, 12] }[e.key];
      if (d) { e.preventDefault(); n.x += d[0]; n.y += d[1]; el.style.left = `${n.x}px`; el.style.top = `${n.y}px`; wires(); save(); }
      else if (e.key === 'Enter') { picked = n.id; draw(); } else if (e.key === 'Delete') removeBlock(n.id);
    };
    inspect.oninput = (e) => {
      const n = sc.nodes.find((x) => x.id === picked), k = e.target.dataset.k; if (!n || !k) return;
      n.params[k] = e.target.type === 'checkbox' ? e.target.checked : e.target.value; save();
      const el = nodeEl(n.id); $('small', el).textContent = shown(n);
      if (k === 'value' && $('.ring', el)) setRing(el, n.params.value);
    };
    // the palette: a tap adds after the last block, dragging drops the block where it is let go
    const bar = $('.palette-bar', main);
    bar.onpointerdown = (e) => {
      const b = e.target.closest('[data-p]'); if (!b || e.button) return;
      let ghost = null;
      const move = (ev) => {
        if (!ghost && e.clientY - ev.clientY < 24) return; // sideways movement scrolls the bar
        if (!ghost) { ghost = document.createElement('i'); ghost.className = 'ghost-block'; ghost.innerHTML = icon(ic(meta(b.dataset.p)), 30); document.body.append(ghost); }
        ghost.style.left = `${ev.clientX}px`; ghost.style.top = `${ev.clientY}px`;
      };
      const up = (ev) => {
        removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', up);
        if (!ghost) return;
        ghost.remove(); b.dataset.dragged = 1;
        const r = canvas.getBoundingClientRect();
        if (ev.type === 'pointerup' && ev.clientY < bar.getBoundingClientRect().top && ev.clientY > r.top) add(b.dataset.p, null, [(ev.clientX - r.left - view.x) / view.z - W / 2, (ev.clientY - r.top - view.y) / view.z - 48]);
      };
      addEventListener('pointermove', move); addEventListener('pointerup', up); addEventListener('pointercancel', up);
    };
    bar.onclick = (e) => { const b = e.target.closest('[data-p]'); if (!b) return; if (b.dataset.dragged) { delete b.dataset.dragged; return; } add(b.dataset.p); };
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
    const f = e.target.closest('[data-f]')?.dataset.f; if (!f) return;
    if (f === 'back') showList(); else if (f === 'rename') { const s = sc, n = await ask('Назва сценарію', s.name); if (n) { s.name = n.slice(0, 80); save(s); if (sc === s) draw(); } }
    else if (f === 'add') allBlocks(); else if (f === 'run') start(sc); else if (f === 'when') triggers();
    else if (f === 'in') zoom(view.z * 1.2); else if (f === 'out') zoom(view.z / 1.2); else if (f === 'fit') fit();
    else if (f === 'close') { picked = null; draw(); } else if (f === 'del') removeBlock(picked);
  };

  showList();
  if (host.real) Promise.all([api('/scenarios/nodes'), api('/scenarios')]).then(([c, l]) => { if (!alive) return; catalog = [...c.nodes, ...c.tools].map(plain); list = remote = l; showList(); }).catch((e) => toast(e.message));
  const fresh = on('flows', () => { list = remote; if (!sc) showList(false); }); // made by the agent while the list is open
  return () => { alive = false; fresh(); off(); halt(); main.onclick = null; };
}
