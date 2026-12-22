// Scenarios: the node editor of the core (same node types, ports and saved format), restyled.
// In the app scenarios are saved and run by the core; in a browser a small runner walks the graph here.
import { $, $$, icon, esc, store, uid, toast, clamp, sheet } from '../core/lib.js';
import { btn, ask, choose } from '../core/page.js';
import { host, api, stream } from '../core/host.js';
import { say } from '../core/shell.js';
import { run as runAct, speak } from '../core/actions.js';
import { log } from '../core/log.js';

const P = (key, label, def = '', kind = 'text', options) => ({ key, label, default: def, kind, options });
// the browser catalog: a part of the core's nodes plus the actions this window can really do
const LOCAL = [
  ['start', 'Старт', 'flow', 'play', [], ['out']], ['wait', 'Пауза', 'flow', 'clock', [P('seconds', 'Секунди', 2, 'number')], ['out']],
  ['if', 'Умова', 'flow', 'split', [P('left', 'Ліворуч', '{{last}}'), P('op', 'Порівняння', '==', 'select', ['==', '!=', 'містить', '>', '<']), P('right', 'Праворуч')], ['true', 'false']],
  ['confirm', 'Спитати «Так/Ні»', 'flow', 'help', [P('question', 'Запитання', 'Продовжити?', 'textarea')], ['yes', 'no']],
  ['loop', 'Повторити N разів', 'flow', 'repeat', [P('count', 'Скільки разів', 3, 'number')], ['body', 'done']],
  ['template', 'Текст із шаблону', 'text', 'text', [P('text', 'Шаблон', '{{last}}', 'textarea')], ['out']],
  ['now', 'Зараз', 'time', 'clock', [], ['out']], ['notify', 'Сповіщення', 'net', 'bell', [P('text', 'Текст', '{{last}}', 'textarea')], ['out']],
  ['act:music', 'Увімкнути музику', 'app', 'music', [], ['out']], ['act:volume', 'Гучність', 'app', 'volume-2', [P('value', 'Від 0 до 100', 35, 'number')], ['out']],
  ['act:warmth', 'Тепліший екран', 'app', 'sun', [P('value', 'Від 0 до 100', 40, 'number')], ['out']], ['act:app', 'Відкрити програму', 'app', 'app-window', [P('value', 'Назва з Головної', 'Chrome')], ['out']],
  ['act:url', 'Відкрити сайт', 'app', 'globe', [P('value', 'Адреса', 'https://youtube.com')], ['out']], ['act:speak', 'Сказати вголос', 'app', 'message-square', [P('value', 'Текст', 'Все готово')], ['out']],
  ['act:timer', 'Таймер', 'app', 'timer', [P('value', 'Хвилини', 25, 'number')], ['out']], ['act:scene', 'Фон', 'app', 'image', [P('value', 'Фон', 'nich', 'select', ['hory', 'lis', 'more', 'siayvo', 'misto', 'nich', 'dyuny', 'snih'])], ['out']],
].map(([type, label, category, ic, params, ports]) => ({ type, label, category, icon: ic, params, ports }));
const CATS = { flow: 'Потік', vars: 'Змінні', text: 'Текст', data: 'Дані', time: 'Час', net: 'Мережа й повідомлення', app: 'Дії у вікні' };
const PORTS = { true: 'Так', false: 'Ні', yes: 'Так', no: 'Ні', body: 'Тіло', done: 'Готово', try: 'Спроба', catch: 'Помилка', default: 'Інакше' };
const NICONS = { play: 'play', key: 'keyboard', flag: 'flag', split: 'split', repeat: 'repeat', stop: 'square', skip: 'skip-forward', clock: 'clock', shield: 'shield', branch: 'git-branch', merge: 'merge', link: 'link', note: 'sticky-note', help: 'circle-help', var: 'variable', plus: 'plus', calc: 'calculator', dice: 'dice-5', text: 'type', regex: 'regex', braces: 'braces', list: 'list', globe: 'globe', bell: 'bell', tool: 'wrench' };
const W = 190;

const node = (type, x, y, params = {}) => ({ id: `n${uid()}`, type, name: '', x, y, params });
const example = () => {
  const a = node('start', 40, 120), b = node('act:music', 300, 60), c = node('act:volume', 300, 220, { value: 30 }), d = node('notify', 560, 120, { text: 'Вечір почався' });
  const e = (f, t) => ({ id: uid(), from: f.id, port: 'out', to: t.id });
  return { id: 'ex', name: 'Мій вечір', nodes: [a, b, c, d], edges: [e(a, b), e(b, c), e(c, d)], triggers: { phrases: ['мій вечір'] } };
};
export const flows = {
  all: () => store.get('flows', null) || [example()],
  save: (l) => store.set('flows', l),
};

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
    if (t.startsWith('act:')) { const kind = t.slice(4), num = ['volume', 'warmth', 'timer'].includes(kind); vars.last = runAct({ kind, value: num ? +p.value || 0 : fill(p.value, vars) }, sc.name); }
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

export function mount(main) {
  let list = [], sc = null, catalog = LOCAL, view = { x: 20, y: 20, z: 1 }, picked = null, running = null, alive = true;
  main.innerHTML = `<div class="flows"><header><button type="button" class="chip" data-f="list">${icon('workflow', 17)}<span></span>${icon('chevron-down', 15)}</button><button type="button" class="chip" data-f="when">${icon('zap', 17)}Коли запускати</button><span class="grow"></span><button type="button" class="chip" data-f="add">${icon('plus', 17)}Блок</button><button type="button" class="btn main" data-f="run"></button></header>
    <div class="canvas"><div class="world"><svg></svg></div><div class="zoom"><button type="button" class="round" data-f="out" aria-label="Менше">${icon('zoom-out', 19)}</button><button type="button" class="round" data-f="fit" aria-label="Показати все">${icon('maximize', 19)}</button><button type="button" class="round" data-f="in" aria-label="Більше">${icon('zoom-in', 19)}</button></div><p class="tip">Тягни від кружечка до іншого блока, щоб з’єднати</p></div><aside class="inspect" hidden></aside></div>`;
  const canvas = $('.canvas', main), world = $('.world', main), svg = $('svg', world), inspect = $('.inspect', main);
  const meta = (t) => catalog.find((c) => c.type === t) || { type: t, label: t.replace(/^tool:/, ''), icon: 'tool', params: [], ports: ['out'] };
  const ic = (c) => NICONS[c.icon] || c.icon;

  async function save() {
    if (!host.real) return flows.save(list);
    clearTimeout(save.t);
    const s = sc;
    save.t = setTimeout(async () => { try { const out = s.id.startsWith('new') || s.id === 'ex' ? await api('/scenarios', 'POST', s) : await api(`/scenarios/${s.id}`, 'PUT', s); s.id = out.id; } catch (e) { toast(e.message); } }, 500);
  }
  const apply = () => { world.style.transform = `translate(${view.x}px,${view.y}px) scale(${view.z})`; canvas.style.backgroundPosition = `${view.x}px ${view.y}px`; canvas.style.backgroundSize = `${24 * view.z}px ${24 * view.z}px`; };
  const nodeEl = (id) => $(`[data-n="${id}"]`, world);
  const portPos = (id, port) => { const el = nodeEl(id); if (!el) return null; const n = sc.nodes.find((x) => x.id === id), dot = port === null ? $('.in', el) : $(`.out[data-port="${port}"]`, el); if (!dot) return null; return [n.x + dot.offsetLeft + 9, n.y + dot.offsetTop + 9]; };
  const curve = (a, b) => { const k = Math.max(50, Math.abs(b[0] - a[0]) / 2); return `M${a} C${a[0] + k},${a[1]} ${b[0] - k},${b[1]} ${b}`; };
  function wires(temp) {
    svg.innerHTML = sc.edges.map((e) => { const a = portPos(e.from, e.port), b = portPos(e.to, null); return a && b ? `<path class="hit" data-e="${e.id}" d="${curve(a, b)}"/><path class="w ${running ? 'flow' : ''}" d="${curve(a, b)}"/>` : ''; }).join('') + (temp ? `<path class="w temp" d="${curve(...temp)}"/>` : '');
  }
  function draw() {
    $('[data-f=list] span', main).textContent = sc.name;
    $('[data-f=run]', main).innerHTML = running ? `${icon('square', 16)}Стоп` : `${icon('play', 17)}Запустити`;
    $$('.node', world).forEach((e) => e.remove());
    for (const n of sc.nodes) {
      const c = meta(n.type), el = document.createElement('div');
      el.className = `node ${n.id === picked ? 'sel' : ''}`; el.dataset.n = n.id; el.style.left = `${n.x}px`; el.style.top = `${n.y}px`; el.tabIndex = 0;
      const first = Object.values(n.params).find((v) => v !== '' && v !== undefined);
      el.innerHTML = `<i>${icon(ic(c), 22)}</i><span><b>${esc(n.name || c.label)}</b>${first !== undefined ? `<small>${esc(String(first).slice(0, 26))}</small>` : ''}</span>${n.type === 'start' || n.type === 'hotkey' ? '' : '<u class="dot in"></u>'}<div class="outs">${c.ports.map((p) => `<u class="dot out" data-port="${p}" title="${PORTS[p] || ''}">${c.ports.length > 1 ? `<em>${PORTS[p] || p}</em>` : ''}</u>`).join('')}</div>`;
      world.append(el);
    }
    wires(); apply(); drawInspect();
  }
  function drawInspect() {
    const n = sc.nodes.find((x) => x.id === picked);
    inspect.hidden = !n;
    if (!n) return;
    const c = meta(n.type), params = c.params?.length ? c.params : Object.entries(c.schema?.properties || {}).map(([k, v]) => P(k, v.description || k, '', v.type === 'boolean' ? 'bool' : 'text'));
    inspect.innerHTML = `<header><i>${icon(ic(c), 20)}</i><b>${esc(c.label)}</b><button type="button" class="round" data-f="close" aria-label="Закрити">${icon('x', 18)}</button></header>${c.desc ? `<p class="muted">${esc(c.desc)}</p>` : ''}
      ${params.map((p) => { const v = n.params[p.key] ?? p.default ?? ''; return `<label class="lab">${esc(p.label)}${p.kind === 'textarea' ? `<textarea class="field" rows="3" data-k="${p.key}">${esc(v)}</textarea>` : p.kind === 'select' ? `<select class="field" data-k="${p.key}">${p.options.map((o) => `<option ${o === v ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>` : p.kind === 'bool' ? `<input type="checkbox" class="tog" data-k="${p.key}" ${v ? 'checked' : ''}>` : `<input class="field" data-k="${p.key}" value="${esc(v)}" ${p.kind === 'number' ? 'inputmode="decimal"' : ''}>`}</label>`; }).join('')}
      ${btn('Прибрати блок', 'trash-2', 'data-f="del"')}`;
  }
  inspect.oninput = (e) => {
    const n = sc.nodes.find((x) => x.id === picked), k = e.target.dataset.k; if (!n || !k) return;
    n.params[k] = e.target.type === 'checkbox' ? e.target.checked : e.target.value; save();
    const small = $('small', nodeEl(n.id)), v = String(Object.values(n.params).find((x) => x !== '') ?? '').slice(0, 26); if (small) small.textContent = v;
  };
  const remove = (id) => {
    const back = { nodes: [...sc.nodes], edges: [...sc.edges] };
    sc.nodes = sc.nodes.filter((n) => n.id !== id); sc.edges = sc.edges.filter((e) => e.from !== id && e.to !== id); picked = null; save(); draw();
    const s = sc; toast('Блок прибрано', { label: 'Повернути', run: () => { Object.assign(s, back); save(); draw(); } });
  };
  const zoom = (z, cx = canvas.clientWidth / 2, cy = canvas.clientHeight / 2) => { z = clamp(z, .35, 1.8); view.x = cx - (cx - view.x) * z / view.z; view.y = cy - (cy - view.y) * z / view.z; view.z = z; apply(); };
  function fit() {
    if (!sc.nodes.length) { view = { x: 30, y: 30, z: 1 }; return apply(); }
    const xs = sc.nodes.map((n) => n.x), ys = sc.nodes.map((n) => n.y), x0 = Math.min(...xs), y0 = Math.min(...ys), w = Math.max(...xs) - x0 + W, h = Math.max(...ys) - y0 + 90;
    const z = clamp(Math.min((canvas.clientWidth - 60) / w, (canvas.clientHeight - 90) / h), .7, 1.15); // below .7 the text is unreadable: show from the start and let it be panned
    view = { z, x: Math.max(20, (canvas.clientWidth - w * z) / 2) - x0 * z, y: (canvas.clientHeight - h * z) / 2 - y0 * z }; apply();
  }
  const pts = new Map(); let pinch = 0;
  canvas.addEventListener('wheel', (e) => { e.preventDefault(); const r = canvas.getBoundingClientRect(); zoom(view.z * (e.deltaY < 0 ? 1.1 : .9), e.clientX - r.left, e.clientY - r.top); }, { passive: false });
  canvas.onpointerdown = (e) => {
    if (e.button || e.target.closest('.zoom')) return;
    const r = canvas.getBoundingClientRect(), at = (ev) => [(ev.clientX - r.left - view.x) / view.z, (ev.clientY - r.top - view.y) / view.z];
    const out = e.target.closest('.out'), el = e.target.closest('.node'), hit = e.target.closest('[data-e]');
    e.preventDefault(); canvas.setPointerCapture(e.pointerId); pts.set(e.pointerId, e);
    if (hit) { const i = sc.edges.findIndex((x) => x.id === hit.dataset.e), [gone] = sc.edges.splice(i, 1); save(); wires(); const s = sc; toast('З’єднання прибрано', { label: 'Повернути', run: () => { s.edges.push(gone); save(); wires(); } }); return; }
    const x0 = e.clientX, y0 = e.clientY, vx = view.x, vy = view.y; let moved = false, n = el && sc.nodes.find((x) => x.id === el.dataset.n); const nx = n?.x, ny = n?.y;
    const move = (ev) => {
      if (ev.pointerId !== e.pointerId) { pts.set(ev.pointerId, ev); return; }
      pts.set(ev.pointerId, ev);
      if (pts.size > 1) { const [a, b] = [...pts.values()], d = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY); if (pinch) zoom(view.z * d / pinch, (a.clientX + b.clientX) / 2 - r.left, (a.clientY + b.clientY) / 2 - r.top); pinch = d; moved = true; return; }
      if (!moved && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 5) return;
      moved = true;
      if (out) wires([portPos(el.dataset.n, out.dataset.port), at(ev)]);
      else if (n) { n.x = Math.round(nx + (ev.clientX - x0) / view.z); n.y = Math.round(ny + (ev.clientY - y0) / view.z); el.style.left = `${n.x}px`; el.style.top = `${n.y}px`; wires(); }
      else { view.x = vx + ev.clientX - x0; view.y = vy + ev.clientY - y0; apply(); }
    };
    const up = (ev) => {
      pts.delete(ev.pointerId); if (ev.pointerId !== e.pointerId) return;
      pinch = 0; canvas.removeEventListener('pointermove', move); canvas.removeEventListener('pointerup', up); canvas.removeEventListener('pointercancel', up);
      if (out) {
        const under = document.elementFromPoint(ev.clientX, ev.clientY)?.closest('.node'), to = under?.dataset.n, from = el.dataset.n, port = out.dataset.port;
        if (to && to !== from && $('.in', under) && !sc.edges.some((x) => x.from === from && x.port === port && x.to === to)) { sc.edges.push({ id: uid(), from, port, to }); save(); }
        else if (!moved) toast('Потягни від кружечка до наступного блока');
        wires();
      } else if (!moved) { picked = el?.dataset.n || null; $$('.node', world).forEach((x) => x.classList.toggle('sel', x.dataset.n === picked)); drawInspect(); } else if (n) save();
    };
    canvas.addEventListener('pointermove', move); canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up);
  };
  world.onkeydown = (e) => {
    const el = e.target.closest('.node'); if (!el) return;
    const n = sc.nodes.find((x) => x.id === el.dataset.n), d = { ArrowLeft: [-12, 0], ArrowRight: [12, 0], ArrowUp: [0, -12], ArrowDown: [0, 12] }[e.key];
    if (d) { e.preventDefault(); n.x += d[0]; n.y += d[1]; el.style.left = `${n.x}px`; el.style.top = `${n.y}px`; wires(); save(); }
    else if (e.key === 'Enter') { picked = n.id; drawInspect(); } else if (e.key === 'Delete') remove(n.id);
  };
  function addBlock() {
    sheet('Додати блок', (b, close) => {
      b.innerHTML = '<input class="field" type="search" placeholder="Знайти блок" aria-label="Знайти блок"><div class="found"></div>';
      const box = $('.found', b), q = $('input', b);
      const paint = () => { const s = q.value.toLowerCase(), hit = catalog.filter((c) => c.label.toLowerCase().includes(s)); const cats = [...new Set(hit.map((c) => c.category))]; box.innerHTML = cats.map((k) => `<p class="muted">${esc(CATS[k] || String(k || 'Інше').replace('tool:', 'Інструменти: '))}</p>${hit.filter((c) => c.category === k).map((c) => `<button type="button" class="pick" data-t="${esc(c.type)}">${icon(ic(c), 20)}<span>${esc(c.label)}</span></button>`).join('')}`).join('') || 'Такого блока немає'; };
      q.oninput = paint; paint();
      box.onclick = (e) => {
        const t = e.target.closest('[data-t]')?.dataset.t; if (!t) return;
        const last = sc.nodes.find((x) => x.id === picked) || sc.nodes.at(-1), c = meta(t);
        const n = node(t, (last?.x ?? 20) + W + 60, last?.y ?? 120, Object.fromEntries((c.params || []).map((p) => [p.key, p.default])));
        sc.nodes.push(n);
        const port = last && meta(last.type).ports.find((p) => !sc.edges.some((x) => x.from === last.id && x.port === p));
        if (port && t !== 'start') sc.edges.push({ id: uid(), from: last.id, port, to: n.id });
        picked = n.id; save(); close(); draw(); fit();
      };
    });
  }
  function when() {
    sheet('Коли запускати', (b, close) => {
      const t = (sc.triggers ||= {});
      b.innerHTML = `<form><label class="lab">Фраза в чаті чи на Головній<input class="field" name="p" value="${esc((t.phrases || []).join(', '))}" placeholder="мій вечір"></label><label class="lab">Клавіші (працює в додатку)<input class="field" name="h" value="${esc((t.hotkeys || []).join(', '))}" placeholder="ctrl+alt+1"></label><button class="btn main">Зберегти</button></form>`;
      $('form', b).onsubmit = (e) => { e.preventDefault(); const split = (v) => v.split(',').map((x) => x.trim()).filter(Boolean); t.phrases = split(e.target.p.value); t.hotkeys = split(e.target.h.value); save(); close(); };
    });
  }
  const create = (name) => { sc = { id: `new${uid()}`, name, nodes: [node('start', 40, 120)], edges: [], triggers: { phrases: [] } }; list.unshift(sc); picked = null; save(); draw(); fit(); };
  function chooser() {
    choose('Сценарії', [{ id: '+', name: 'Новий сценарій', icon: 'plus' }, ...list.map((s) => ({ id: s.id, name: s.name, icon: 'workflow', note: s === sc ? 'відкритий' : '' })), { id: 'ren', name: 'Перейменувати відкритий', icon: 'pencil' }, { id: 'del', name: 'Видалити відкритий', icon: 'trash-2' }], async (id) => {
      if (id === '+') { const n = await ask('Назва сценарію', '', 'Наприклад: Робота'); if (n) create(n.slice(0, 80)); }
      else if (id === 'ren') { const n = await ask('Назва сценарію', sc.name); if (n) { sc.name = n.slice(0, 80); save(); draw(); } }
      else if (id === 'del') { const i = list.indexOf(sc), gone = sc; list.splice(i, 1); if (host.real && !gone.id.startsWith('new')) api(`/scenarios/${gone.id}`, 'DELETE').catch((e) => toast(e.message)); else flows.save(list); if (!list.length) create('Мій сценарій'); else { sc = list[0]; picked = null; draw(); fit(); } toast(`«${gone.name}» видалено`, { label: 'Повернути', run: () => { if (host.real) gone.id = `new${uid()}`; list.unshift(gone); sc = gone; save(); draw(); fit(); } }); }
      else { sc = list.find((s) => s.id === id); picked = null; draw(); fit(); }
    });
  }
  const mark = (id, state) => { const el = nodeEl(id); if (el) { el.classList.remove('run', 'ok', 'bad'); el.classList.add(state); } };
  const approve = (run, a) => sheet(a.label || 'Продовжити?', (b, close) => { // closing the question means «Ні»
    let yes = false;
    b.innerHTML = `${btn('Так', 'check', 'data-y', true)}${btn('Ні', 'x', 'data-n')}`;
    b.onclick = (e) => { if (e.target.closest('button')) { yes = !!e.target.closest('[data-y]'); close(); } };
    b.closest('dialog').addEventListener('close', () => api(`/runs/${run}/approvals/${a.id}`, 'POST', { approved: yes }).catch((e) => toast(e.message)));
  });
  async function start() {
    if (running) { running.abort.abort(); if (running.id) api(`/runs/${running.id}/cancel`, 'POST').catch(() => {}); running = null; draw(); return; }
    const me = (running = { abort: new AbortController() }); picked = null; draw();
    try {
      if (host.real) {
        const r = await api('/scenario-drafts/run', 'POST', { scenario: sc, text: '' }); me.id = r.run_id;
        await stream(`/runs/${r.run_id}/events`, me.abort.signal, (kind, d) => {
          if (kind === 'scenario.node') mark(d.node, d.status === 'running' ? 'run' : d.status === 'ok' ? 'ok' : 'bad');
          else if (kind === 'approval.requested') approve(r.run_id, d);
          else if (kind === 'error') toast(d.message);
          else if (kind === 'message.completed') say({ icon: 'workflow', text: d.text.slice(0, 160), always: true });
        });
      } else await runLocal(sc, mark, () => alive && running === me);
    } catch (e) { if (!me.abort.signal.aborted) toast(e.message); }
    if (running === me) { running = null; $('[data-f=run]', main).innerHTML = `${icon('play', 17)}Запустити`; wires(); }
  }
  main.onclick = (e) => {
    const f = e.target.closest('[data-f]')?.dataset.f; if (!f) return;
    if (f === 'add') addBlock(); else if (f === 'run') start(); else if (f === 'list') chooser(); else if (f === 'when') when();
    else if (f === 'in') zoom(view.z * 1.2); else if (f === 'out') zoom(view.z / 1.2); else if (f === 'fit') fit();
    else if (f === 'close') { picked = null; draw(); } else if (f === 'del') remove(picked);
  };
  list = flows.all(); sc = list[0];
  draw(); fit();
  if (host.real) Promise.all([api('/scenarios/nodes'), api('/scenarios')]).then(([c, l]) => { if (!alive) return; catalog = [...c.nodes, ...c.tools]; list = l; sc = list[0]; if (sc) { draw(); fit(); } else create('Мій сценарій'); }).catch((e) => toast(e.message));
  return () => { alive = false; running?.abort.abort(); main.onclick = null; };
}
