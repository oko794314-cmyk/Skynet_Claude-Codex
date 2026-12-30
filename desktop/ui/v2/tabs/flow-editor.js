// The node editor of one scenario: the canvas, and one side panel that is either the list of blocks or the settings of
// the chosen block, so nothing ever covers the canvas. What a block is comes from core/blocks.js.
import { $, $$, icon, esc, uid, clamp, calm, store } from '../core/lib.js';
import { btn, choose } from '../core/page.js';
import { host, api } from '../core/host.js';
import { SCENES } from '../core/scene.js';
import { apps } from '../core/apps.js';
import { palette, blockOf, portsOf, portName, GROUPS, DAYS } from '../core/blocks.js';
import { modes } from './modes.js';
import { art } from './flow-art.js';

const STEP = 230, ROW = 190, SNAP = 10, HISTORY = 80;
// what a person sees instead of the core's {{…}}
const WORDS = [['{{last}}', '[попередній результат]', 'Результат попереднього блока'], ['{{input.rest}}', '[мої слова]', 'Те, що я сказав після фрази'], ['{{now.time}}', '[час]', 'Котра година'],
  ['{{now.date}}', '[дата]', 'Сьогоднішня дата'], ['{{now.weekday}}', '[день]', 'День тижня'], ['{{index}}', '[номер]', 'Номер повтору'], ['{{item}}', '[елемент]', 'Елемент списку']];
const human = (v) => WORDS.reduce((s, [a, b]) => s.replaceAll(a, b), String(v ?? ''));
const core = (v) => WORDS.reduce((s, [a, b]) => s.replaceAll(b, a), String(v ?? ''));
const ringOf = (b) => b.params.find((p) => p.kind === 'ring');
const num = (v, p) => { const x = Number(v); return v === '' || v == null || Number.isNaN(x) ? p.default : clamp(x, p.min, p.max); };
const part = (v, p) => (num(v, p) - p.min) / (p.max - p.min);

const EMPTY = 'Заповни'; // the block will not work without it
/** What a block is set to, said the way a person would. */
export function shown(n, b) {
  const p = b.params.find((x) => x.kind !== 'bool' && x.kind !== 'pick') || b.params[0];
  if (n.type === 'act:click' || n.type === 'act:drag') { try { return JSON.parse(n.params.value).app.replace('store:', '').replace(/^screen$/, 'екран').slice(0, 20); } catch { return ''; } }
  if (!p) return '';
  const v = n.params[p.key] ?? p.default ?? '';
  if (v === '') return ['app', 'url', 'text', 'textarea', 'scenario'].includes(p.kind) && !p.default && p === b.params[0] && !/^(Порожн|Можна)/.test(p.hint || '') ? EMPTY : '';
  if (p.kind === 'bool') return '';
  if (b.id === 'iftime') return `${n.params.op === '<' ? 'до' : 'після'} ${v}`;
  if (p.kind === 'ring') return Number.isNaN(Number(v)) ? human(v) : `${v}${p.unit && p.unit !== '%' ? ' ' : ''}${p.unit}`;
  if (p.kind === 'scene') return SCENES[v]?.[0] || v;
  if (p.kind === 'days') return DAYS.filter(([d]) => String(v).split('|').includes(d)).map((d) => d[1]).join(', ');
  const o = p.options?.find((x) => Array.isArray(x) && x[0] === v);
  return human(o ? o[1] : v).replace(/^https?:\/\/(www\.)?/, '').replace(/\s+/g, ' ').slice(0, 24);
}
/** The name under a block: the person's own, unless it is only a copy of an address. */
export const title = (n, b) => (n.name && !/^https?:/.test(n.name) ? n.name : b.label);

/** ctx: {raw, save(s), run(s, only), state(): {on, lit}, note(id), back(), rename(), triggers(), when(), others()} */
export function openEditor(main, sc, ctx) {
  const pal = palette(ctx.raw), of = (n) => { const b = blockOf(n, ctx.raw); return b.id === 'comment' ? { ...b, ports: [] } : b; };
  let view = { x: 20, y: 20, z: 1 }, sel = null, wire = null, after = null, group = store.get('flow-group', 'top'), query = '', drawn = 0, peeked = null, bye = new AbortController();
  const Z = () => +getComputedStyle(document.documentElement).zoom || 1; // «Розмір усього» in the settings: the mouse is measured before it, our places after
  const snap = () => JSON.stringify({ nodes: sc.nodes, edges: sc.edges });
  let hist = [snap()], at = 0;
  const byId = (id) => sc.nodes.find((x) => x.id === id);

  main.innerHTML = `<div class="editor"><header><button type="button" class="round" data-f="back" aria-label="Усі сценарії">${icon('arrow-left', 22)}</button><button type="button" class="title" data-f="rename" title="Перейменувати"></button><span class="grow"></span><button type="button" class="chip" data-f="when" title="Коли запускати">${icon('zap', 17)}<span></span></button><button type="button" class="sc-play" data-f="run"></button></header>
    <div class="ed-body"><div class="canvas"><div class="world"><svg></svg></div>
      <div class="ed-tools"><button type="button" class="round only-small" data-f="lib" aria-label="Блоки">${icon('plus', 20)}</button><button type="button" class="round" data-f="undo" aria-label="Скасувати" title="Скасувати, Ctrl+Z">${icon('undo-2', 19)}</button><button type="button" class="round flip" data-f="redo" aria-label="Повернути" title="Повернути, Ctrl+Y">${icon('undo-2', 19)}</button><u></u><button type="button" class="round" data-f="tidy" aria-label="Розставити рівно" title="Розставити рівно">${icon('wand-sparkles', 19)}</button><u></u><button type="button" class="round" data-f="out" aria-label="Менше">${icon('zoom-out', 19)}</button><button type="button" class="round" data-f="fit" aria-label="Показати все" title="Показати все">${icon('maximize', 19)}</button><button type="button" class="round" data-f="in" aria-label="Більше">${icon('zoom-in', 19)}</button></div>
    </div><aside class="ed-side"></aside></div></div>`;
  const box = $('.editor', main), canvas = $('.canvas', main), world = $('.world', main), svg = $('svg', world), side = $('.ed-side', main);

  /* ---------- drawing ---------- */
  const apply = () => { world.style.setProperty('--k', clamp(.86 / view.z, 1, 1.6)); world.style.transform = `translate(${view.x}px,${view.y}px) scale(${view.z})`; canvas.style.backgroundPosition = `${view.x}px ${view.y}px`; canvas.style.backgroundSize = `${40 * view.z}px ${40 * view.z}px`; };
  const nodeEl = (id) => $(`[data-n="${id}"]`, world);
  /** Where a dot of a node is, relative to the node; on a block with a ring the dots stand outside of it. */
  function dot(n, b, port) {
    const far = ringOf(b) ? 87 : 48;
    if (port === null) return [56 - far, 48];
    const l = portsOf(n, b), i = Math.max(0, l.indexOf(port));
    return [56 + far, 48 + (i - (l.length - 1) / 2) * 38];
  }
  const pos = (n, port) => { const d = dot(n, of(n), port); return [n.x + d[0], n.y + d[1]]; };
  const bend = (a, b) => Math.max(40, Math.abs(b[0] - a[0]) / 2);
  const curve = (a, b) => { const k = bend(a, b); return `M${a} C${a[0] + k},${a[1]} ${b[0] - k},${b[1]} ${b}`; };
  const along = (a, b, t) => { const k = bend(a, b), u = 1 - t, f = (p0, p1, p2, p3) => u * u * u * p0 + 3 * u * u * t * p1 + 3 * u * t * t * p2 + t * t * t * p3; return [f(a[0], a[0] + k, b[0] - k, b[0]), f(a[1], a[1], b[1], b[1])]; };
  const ends = (e) => { const f = byId(e.from), t = byId(e.to); return f && t && portsOf(f, of(f)).includes(e.port) ? [pos(f, e.port), pos(t, null)] : null; };
  const free = (n) => portsOf(n, of(n)).filter((p) => !sc.edges.some((e) => e.from === n.id && e.port === p));

  function wires(temp) {
    const on = ctx.state().on, beads = !calm() && sc.edges.length < 40;
    svg.innerHTML = sc.edges.map((e) => { const p = ends(e); if (!p) return ''; const d = curve(...p); return `<path class="hit" data-e="${e.id}" d="${d}"/><path class="glow" d="${d}"/><path class="w ${on ? 'flow' : ''} ${wire === e.id ? 'pick' : ''}" d="${d}"/>${beads ? `<circle class="bead" r="5"><animateMotion dur="2.6s" repeatCount="indefinite" path="${d}"/></circle>` : ''}`; }).join('') + (temp ? `<path class="w temp" d="${curve(...temp)}"/>` : '');
    $$('.plus,.fmid', world).forEach((x) => x.remove());
    if (!temp) for (const n of sc.nodes) { // every way out that leads nowhere yet has a «+»
      const many = portsOf(n, of(n)).length > 1;
      for (const p of free(n)) { const a = pos(n, p); world.insertAdjacentHTML('beforeend', `<button type="button" class="plus ${many ? 'mini' : ''} ${after?.id === n.id && after.port === p ? 'here' : ''}" data-after="${n.id}" data-port="${p}" style="left:${a[0] + (many ? 76 : 34)}px;top:${a[1]}px" aria-label="Додати блок після «${esc(title(n, of(n)))}»${many ? `, ${esc(portName(n, p))}` : ''}">${icon('plus', many ? 15 : 20)}</button>`); }
    }
    const e = wire && sc.edges.find((x) => x.id === wire), p = e && ends(e);
    if (p) { const m = along(...p, .5); world.insertAdjacentHTML('beforeend', `<div class="fmid" style="left:${m[0]}px;top:${m[1]}px"><button type="button" data-w="add" aria-label="Вставити блок сюди" title="Вставити блок сюди">${icon('plus', 18)}</button><button type="button" data-w="del" aria-label="Прибрати лінію" title="Прибрати лінію">${icon('scissors', 17)}</button></div>`); }
  }
  const small = (n, b) => { const t = shown(n, b); return `<small class="${t === EMPTY ? 'todo' : ''}">${esc(t)}</small>`; };
  const ringHtml = (v, p) => { const k = part(v, p); return `<svg class="fr" viewBox="-75 -75 150 150"><path class="rail" pathLength="100" d="M-47.4 47.4A67 67 0 1 1 47.4 47.4"/><path class="lvl" pathLength="100" stroke-dasharray="${k * 100} 200" d="M-47.4 47.4A67 67 0 1 1 47.4 47.4"/><path class="grab" d="M-47.4 47.4A67 67 0 1 1 47.4 47.4"/></svg><u class="fk" style="--a:${-135 + 270 * k}deg"></u>`; };
  function setRing(el, n, p) {
    const v = n.params[p.key], k = part(v, p);
    $('.lvl', el).setAttribute('stroke-dasharray', `${k * 100} 200`); $('.fk', el).style.setProperty('--a', `${-135 + 270 * k}deg`); $('.tile em', el).textContent = shown(n, of(n));
  }
  const kind = (n, b) => (n.type === 'start' || n.type === 'hotkey' ? 'first' : ['logic', 'pro'].includes(b.group) ? 'logic' : b.group === 'sky' ? 'agent' : '');
  function draw() {
    const s = ctx.state();
    $('.title', main).textContent = sc.name; $('[data-f=when] span', main).textContent = ctx.when();
    const run = $('[data-f=run]', main); run.innerHTML = icon(s.on ? 'square' : 'play', s.on ? 18 : 21, 2.2); run.setAttribute('aria-label', s.on ? 'Стоп' : 'Запустити');
    $$('.node', world).forEach((e) => e.remove());
    for (const n of sc.nodes) {
      const b = of(n), r = ringOf(b), el = document.createElement('div'), ports = portsOf(n, b), first = kind(n, b) === 'first';
      el.className = `node ${n.id === sel ? 'sel' : ''} ${kind(n, b)} ${r ? 'ringed' : ''} ${s.on && s.lit[n.id] ? s.lit[n.id] : ''}`;
      el.dataset.n = n.id; el.tabIndex = 0; el.setAttribute('aria-label', `${title(n, b)} ${shown(n, b)}`); el.style.left = `${n.x}px`; el.style.top = `${n.y}px`;
      const spot = (p) => { const [x, y] = dot(n, b, p); return `style="left:${x - 9}px;top:${y - 9}px"`; };
      el.innerHTML = `<i class="tile">${icon(b.icon, r ? 30 : 38)}${r ? `<em>${esc(shown(n, b))}</em>` : ''}</i>${r ? ringHtml(n.params[r.key], r) : ''}<b>${esc(title(n, b))}</b>${r ? '' : small(n, b)}${first || b.id === 'comment' ? '' : `<u class="dot in" ${spot(null)}></u>`}${ports.map((p) => `<u class="dot out" data-port="${p}" ${spot(p)}>${ports.length > 1 ? `<em>${esc(portName(n, p))}</em>` : ''}</u>`).join('')}`;
      world.append(el);
    }
    wires(); apply(); drawSide(); tools();
  }
  const tools = () => { $('[data-f=undo]', main).disabled = !at; $('[data-f=redo]', main).disabled = at >= hist.length - 1; };

  /* ---------- changes, and the way back ---------- */
  function commit() {
    ctx.save(sc);
    const s = snap(); if (s === hist[at]) return;
    hist = [...hist.slice(0, at + 1), s].slice(-HISTORY); at = hist.length - 1; tools();
  }
  function travel(d) {
    if (!hist[at + d]) return;
    at += d; Object.assign(sc, JSON.parse(hist[at])); if (!byId(sel)) sel = null; wire = after = null; ctx.save(sc); draw();
  }
  const taken = (x, y) => sc.nodes.some((n) => Math.abs(n.x - x) < 150 && Math.abs(n.y - y) < 130);
  function add(id, to = after) {
    const b = pal.find((x) => x.id === id); if (!b) return;
    const edge = to?.edge && sc.edges.find((e) => e.id === to.edge), last = !to && sc.nodes.filter((n) => free(n).length && !['start'].includes(n.type) || n.type === 'start' && free(n).length).sort((p, q) => p.x - q.x).at(-1);
    const prev = edge ? byId(edge.from) : to?.id ? byId(to.id) : last, port = edge ? edge.port : to?.port ?? (prev && free(prev)[0]);
    let x = 40, y = 140;
    if (edge) { const next = byId(edge.to), gap = 2 * STEP - (next.x - prev.x); x = prev.x + STEP; y = Math.round((prev.y + next.y) / 2); if (gap > 0) for (const m of downstream(next)) m.x += gap; }
    else if (to?.at) [x, y] = to.at;
    else if (prev) { const l = portsOf(prev, of(prev)); x = prev.x + STEP; y = prev.y + (l.indexOf(port) - (l.length - 1) / 2) * ROW; while (taken(x, y)) y += ROW; }
    const n = { id: `n${uid()}`, type: b.type, name: '', x: snapTo(x), y: snapTo(y), params: { ...Object.fromEntries(b.params.map((p) => [p.key, p.default])), ...b.set } };
    sc.nodes.push(n);
    if (edge) { sc.edges = sc.edges.filter((e) => e !== edge); sc.edges.push({ id: uid(), from: edge.from, port: edge.port, to: n.id }); const out = portsOf(n, of(n))[0]; if (out) sc.edges.push({ id: uid(), from: n.id, port: out, to: edge.to }); }
    else if (prev && port && of(n).id !== 'comment') sc.edges.push({ id: uid(), from: prev.id, port, to: n.id });
    sel = n.id; after = wire = null; commit(); draw(); reveal(n);
    $('.tile', nodeEl(n.id)).animate?.([{ scale: .3, opacity: 0 }, { scale: 1.08, opacity: 1, offset: .7 }, { scale: 1 }], { duration: calm() ? 0 : 360, easing: 'cubic-bezier(.2,.8,.2,1)' });
  }
  const snapTo = (v) => Math.round(v / SNAP) * SNAP;
  function downstream(n, seen = new Set()) { if (n && !seen.has(n)) { seen.add(n); sc.edges.filter((e) => e.from === n.id).forEach((e) => downstream(byId(e.to), seen)); } return seen; }
  function remove(id) {
    const n = byId(id); if (!n) return;
    const into = sc.edges.filter((e) => e.to === id), out = sc.edges.filter((e) => e.from === id);
    sc.nodes = sc.nodes.filter((x) => x !== n); sc.edges = sc.edges.filter((e) => e.from !== id && e.to !== id);
    if (out.length === 1) into.forEach((e) => { if (e.from !== out[0].to) sc.edges.push({ ...e, id: uid(), to: out[0].to }); }); // the chain closes over the gap
    sel = null; commit(); draw(); hint();
  }
  function twin(id) {
    const n = byId(id); if (!n || n.type === 'start') return;
    const c = { ...structuredClone(n), id: `n${uid()}`, x: n.x + 30, y: n.y + ROW }; sc.nodes.push(c); sel = c.id; commit(); draw(); reveal(c);
  }
  /** Columns by the order of work, branches one under another. */
  function tidy() {
    const done = new Map(); let row = 0;
    const place = (n, col) => {
      if (!n || done.has(n)) return null;
      done.set(n, null);
      const ys = portsOf(n, of(n)).flatMap((p) => sc.edges.filter((e) => e.from === n.id && e.port === p)).map((e) => place(byId(e.to), col + 1)).filter((y) => y !== null);
      const y = ys.length ? (ys[0] + ys.at(-1)) / 2 : row++ * ROW;
      done.set(n, [40 + col * STEP, 60 + y]); return y;
    };
    const into = new Set(sc.edges.map((e) => e.to));
    [...sc.nodes].sort((a, b) => (b.type === 'start') - (a.type === 'start') || into.has(a.id) - into.has(b.id)).forEach((n) => place(n, 0));
    const was = new Map(sc.nodes.map((n) => [n, [n.x, n.y]])), t0 = performance.now(), ms = calm() ? 1 : 380;
    const goal = new Map([...done].map(([n, p]) => [n, p.map(snapTo)]));
    const step = (t) => {
      const k = Math.min(1, Math.max(0, (t - t0) / ms)), q = 1 - (1 - k) ** 3;
      for (const [n, g] of goal) { const w = was.get(n); n.x = w[0] + (g[0] - w[0]) * q; n.y = w[1] + (g[1] - w[1]) * q; const el = nodeEl(n.id); if (el) { el.style.left = `${n.x}px`; el.style.top = `${n.y}px`; } }
      if (!main.contains(box)) { for (const [n, g] of goal) [n.x, n.y] = g; return ctx.save(sc); }
      if (k < 1) { wires(); return requestAnimationFrame(step); }
      commit(); wires(); fit();
    };
    requestAnimationFrame(step);
  }

  /* ---------- the view ---------- */
  const place = (ev, r) => [((ev.clientX - r.left) / Z() - view.x) / view.z, ((ev.clientY - r.top) / Z() - view.y) / view.z];
  const zoom = (z, cx = canvas.clientWidth / 2, cy = canvas.clientHeight / 2) => { z = clamp(z, .35, 1.8); view.x = cx - (cx - view.x) * z / view.z; view.y = cy - (cy - view.y) * z / view.z; view.z = z; apply(); };
  function fit() {
    const xs = sc.nodes.map((n) => n.x), ys = sc.nodes.map((n) => n.y); if (!xs.length) { view = { x: 30, y: 30, z: 1 }; return apply(); }
    const x0 = Math.min(...xs) - 45, y0 = Math.min(...ys) - 35, w = Math.max(...xs) - x0 + 250, h = Math.max(...ys) - y0 + 170, W = canvas.clientWidth, H = canvas.clientHeight - 70;
    const z = clamp(Math.min((W - 30) / w, (H - 30) / h) , .52, 1.15); // below .52 the text is unreadable: show from the start and let it be panned
    view = { z, x: Math.max(12, (W - w * z) / 2) - x0 * z, y: Math.max(12, (H - h * z) / 2) - y0 * z }; apply();
  }
  /** Something was removed: the way back blinks (a toast would lie on the tools). */
  function hint() { const u = $('[data-f=undo]', box); u?.animate?.([{ scale: 1 }, { scale: 1.35, color: 'var(--p)' }, { scale: 1 }], { duration: calm() ? 0 : 700 }); }
  function reveal(n) { // pan so that the block and its «+» are in sight
    const x = view.x + n.x * view.z, y = view.y + n.y * view.z, W = canvas.clientWidth, H = canvas.clientHeight - (getComputedStyle(side).position === 'absolute' && box.classList.contains('open') ? side.offsetHeight - 70 : 0); // in a narrow window the panel lies on the field
    if (x < 40) view.x += 60 - x; else if (x + 250 * view.z > W) view.x -= x + 260 * view.z - W;
    if (y < 40 || y + 150 * view.z > H - 70) view.y += H * .38 - y;
    apply();
  }

  /* ---------- the side panel ---------- */
  function drawSide() {
    box.classList.toggle('open', !!(sel || after));
    const n = byId(sel);
    if (n) settings(n); else library();
  }
  const cardOf = (b, i) => `<button type="button" class="lb" data-b="${esc(b.id)}" style="--i:${Math.min(i, 14)}"><i>${icon(b.icon, 22)}</i><span>${esc(b.label)}</span></button>`;
  function library() {
    if (!$('.flib', side)) {
      peeked = null;
      side.innerHTML = `<div class="flib"><p class="where"></p><input class="field" type="search" placeholder="Що зробити?" aria-label="Знайти блок"><div class="gs">${[['top', ['Найчастіші', 'star']], ...Object.entries(GROUPS).filter(([k]) => pal.some((b) => b.group === k))].map(([k, [name, ic]]) => `<button type="button" data-g="${k}" title="${name}" aria-label="${name}">${icon(ic, 19)}</button>`).join('')}</div><h3></h3><div class="lbs"></div><div class="fpeek"></div></div>`;
      $('input', side).value = query;
    }
    const n = byId(after?.id), e = after?.edge;
    $('.where', side).innerHTML = e ? `<span>Вставлю сюди</span>` : n ? `<span>Після «${esc(title(n, of(n)))}»${after.port !== 'out' && portName(n, after.port) ? `, ${esc(portName(n, after.port))}` : ''}</span>` : '';
    if (after) $('.where', side).insertAdjacentHTML('beforeend', `<button type="button" data-f="nowhere" aria-label="Скасувати">${icon('x', 15)}</button>`);
    fillLib();
  }
  function fillLib() {
    const s = query.toLowerCase().trim(), top = pal.filter((b) => b.top), stem = (w) => (w.length > 4 ? w.slice(0, -1) : w), want = s.split(/\s+/).map(stem);
    const near = (b) => { const l = b.label.toLowerCase(); return l === s ? 3 : l.startsWith(want[0]) ? 2 : +l.includes(want[0]); }, seek = (cut) => pal.filter((b) => { const hay = `${b.label} ${b.hint} ${b.words}`.toLowerCase(); return want.every((w) => hay.includes(cut ? w.slice(0, cut) : w)); }), hits = s ? seek() : [];
    const list = s ? (hits.length ? hits : seek(4)).sort((a, b) => near(b) - near(a)) : group === 'top' ? top : pal.filter((b) => b.group === group);
    $$('.gs button', side).forEach((x) => x.setAttribute('aria-pressed', !s && x.dataset.g === group));
    $('h3', side).textContent = s ? (list.length ? 'Знайшов' : '') : group === 'top' ? 'Найчастіші' : GROUPS[group]?.[0] || '';
    $('.lbs', side).innerHTML = list.map(cardOf).join('') || '<p class="muted">Нічого не знайшов. Напиши інакше.</p>';
    if (list[0]) peek(list[0]);
  }
  const sample = (b) => { const p = b.params.find((x) => ['app', 'url', 'text', 'textarea', 'keys'].includes(x.kind)); return p ? p.default || p.hint?.replace(/^Напр\. |^Порожньо.*|^Можна.*/, '') || '' : ''; };
  function peek(b) {
    if (peeked === b.id) return;
    peeked = b.id;
    const r = ringOf(b);
    $('.fpeek', side).innerHTML = `${art(b, sample(b), r ? part(r.default, r) * 100 : 60)}<b>${esc(b.label)}</b><p>${esc(b.hint)}${b.asks ? '<span> Спершу спитає дозволу.</span>' : ''}</p>`;
  }
  function field(n, p) {
    const v = n.params[p.key] ?? p.default ?? '', k = `data-k="${esc(p.key)}"`, chips = (l, on) => `<div class="picks" ${k}>${l.map(([val, name]) => `<button type="button" data-v="${esc(val)}" aria-pressed="${on(val)}">${esc(name)}</button>`).join('')}</div>`;
    const wrap = (inner, extra = '') => `<div class="lab"><span>${esc(p.label)}${extra}</span>${inner}</div>`, input = (more = '') => `<input class="field" ${k} value="${esc(human(v))}" placeholder="${esc(p.hint || '')}" aria-label="${esc(p.label)}" ${more}>`;
    const put = `<button type="button" class="fput" data-put="${esc(p.key)}" title="Підставити результат, час чи свої слова">${icon('braces', 14)}Підставити</button>`;
    const list = (l) => `<select class="field" ${k} aria-label="${esc(p.label)}">${(l.some(([a]) => a === v) || v === '' && l.unshift(['', 'Вибери']) ? l : [[v, human(v)], ...l]).map(([a, name]) => `<option value="${esc(a)}" ${a === v ? 'selected' : ''}>${esc(name)}</option>`).join('')}</select>`;
    const opts = () => p.options.map((o) => (Array.isArray(o) ? o : [o, o]));
    switch (p.kind) {
      case 'ring': return `<div class="lab"><span>${esc(p.label)}<em data-out="${esc(p.key)}">${esc(shown(n, { params: [p] }))}</em></span><input type="range" ${k} min="${p.min}" max="${p.max}" step="${p.step}" value="${num(v, p)}" style="--v:${part(v, p) * 100}%" aria-label="${esc(p.label)}"></div>`;
      case 'pick': case 'select': return wrap(p.options.length < 5 && p.options.every((o) => String(Array.isArray(o) ? o[1] : o).length < 14) ? chips(opts(), (x) => x === v) : list(opts()));
      case 'days': return wrap(chips(DAYS, (x) => String(v).split('|').includes(x)));
      case 'mode': return wrap(list(modes.all().map((m) => [m.name, m.name])));
      case 'scenario': return wrap(list(ctx.others().map((x) => [x, x])));
      case 'scene': return wrap(list(Object.entries(SCENES).map(([a, s]) => [a, s[0]])));
      case 'bool': return `<label class="lab row1"><span>${esc(p.label)}</span><span class="sw"><input type="checkbox" ${k} ${v ? 'checked' : ''}><i></i></span></label>`;
      case 'textarea': return wrap(`<textarea class="field" rows="3" ${k} placeholder="${esc(p.hint || '')}" aria-label="${esc(p.label)}">${esc(human(v))}</textarea>`, put);
      case 'app': return wrap(input('list="fe-apps"'));
      case 'time': return wrap(/^(\d\d:\d\d)?$/.test(v) ? input('type="time"') : input());
      case 'keys': return wrap(`<div class="keys">${input()}<button type="button" class="btn" title="Записати: натисни клавіші" aria-label="Записати клавіші" data-rec="${esc(p.key)}">${icon('keyboard', 18)}</button></div>`);
      case 'number': return wrap(input('inputmode="decimal"'));
      default: return wrap(input(p.kind === 'url' ? 'inputmode="url"' : ''), put);
    }
  }
  function settings(n) {
    const b = of(n), r = ringOf(b), note = ctx.note(n.id), first = kind(n, b) === 'first';
    side.innerHTML = `<div class="fset"><header><button type="button" class="round" data-f="close" aria-label="До списку блоків" title="До списку блоків">${icon('arrow-left', 19)}</button><b>${esc(b.label)}</b>${first ? '' : `<button type="button" class="round" data-f="twin" aria-label="Зробити копію" title="Зробити копію, Ctrl+D">${icon('copy', 18)}</button>`}${n.type === 'start' ? '' : `<button type="button" class="round" data-f="del" aria-label="Прибрати блок" title="Прибрати, Delete">${icon('trash-2', 18)}</button>`}</header>
      ${art(b, sampleOf(n, b), r ? part(n.params[r.key], r) * 100 : 60)}<p class="muted">${esc(b.hint)}${b.asks ? '<span> Спершу спитає дозволу.</span>' : ''}</p>${b.params.map((p) => field(n, p)).join('')}
      ${n.type.startsWith('tool:') ? `<label class="lab row1"><span>Не вийшло: іти далі</span><span class="sw"><input type="checkbox" data-go ${n.params.onError === 'continue' ? 'checked' : ''}><i></i></span></label>` : ''}
      ${first ? '' : `<div class="lab"><span>Свій підпис</span><input class="field" data-name maxlength="40" value="${esc(n.name)}" placeholder="${esc(b.label)}" aria-label="Свій підпис"></div>`}
      ${first || !b.ports.length || b.ports.length > 1 ? '' : btn('Спробувати цей блок', 'play', 'data-f="try"', true)}<p class="said ${note?.bad ? 'bad' : ''}" ${note ? '' : 'hidden'}>${esc(note?.text || '')}</p><datalist id="fe-apps"></datalist></div>`;
    if (b.params.some((p) => p.kind === 'app')) names().then((l) => { const d = $('#fe-apps', side); if (d) d.innerHTML = l.map((x) => `<option value="${esc(x)}">`).join(''); });
  }
  const sampleOf = (n, b) => { const p = b.params.find((x) => ['app', 'url', 'text', 'textarea', 'keys'].includes(x.kind)); return p ? n.params[p.key] || sample(b) : ''; };
  let known = null;
  const names = async () => (known ||= host.real ? await apps.installed().then((l) => l.map((x) => x.name)).catch(() => []) : apps.all().map((x) => x.n));

  /** A setting has changed: the block on the canvas, its picture and its name follow. */
  function put(n, key, v) {
    const old = n.params[key], b = of(n), p = b.params.find((x) => x.key === key);
    n.params[key] = v;
    if (n.name && old !== '' && old != null && n.name.toLowerCase().includes(String(old).toLowerCase().replace(/\.exe$/, ''))) { n.name = ''; const f = $('[data-name]', side); if (f) f.value = ''; } // «гучність 30%» is not true any more
    const el = nodeEl(n.id), r = ringOf(b);
    if (p?.kind === 'ring' && r?.key === key) { setRing(el, n, r); $('.fa', side)?.style.setProperty('--v', part(v, r) * 100); }
    else if ($('small', el)) $('small', el).outerHTML = small(n, b);
    $('b', el).textContent = title(n, b);
    const out = $(`[data-out="${key}"]`, side), range = $(`input[type=range][data-k="${key}"]`, side);
    if (out) out.textContent = shown(n, { params: [p] });
    if (range) { range.value = num(v, p); range.style.setProperty('--v', `${part(v, p) * 100}%`); }
    if (n.type === 'switch' || n.type === 'parallel') { // its ways out have changed
      const l = portsOf(n, b); sc.edges = sc.edges.filter((e) => e.from !== n.id || l.includes(e.port));
      $$('.out', el).forEach((x) => x.remove()); el.insertAdjacentHTML('beforeend', l.map((q) => { const [x, y] = dot(n, b, q); return `<u class="dot out" data-port="${q}" style="left:${x - 9}px;top:${y - 9}px"><em>${esc(portName(n, q))}</em></u>`; }).join('')); wires();
    }
  }
  let typing = 0;
  const soon = () => { clearTimeout(typing); ctx.save(sc); typing = setTimeout(() => { if (main.contains(box)) commit(); }, 500); };
  side.oninput = (e) => {
    const n = byId(sel), t = e.target;
    if (t.type === 'search') { query = t.value; return fillLib(); }
    if (!n) return;
    if ('name' in t.dataset) { n.name = t.value; $('b', nodeEl(n.id)).textContent = title(n, of(n)); return soon(); }
    if ('go' in t.dataset) { if (t.checked) n.params.onError = 'continue'; else delete n.params.onError; return commit(); }
    const k = t.dataset.k; if (!k) return;
    put(n, k, t.type === 'checkbox' ? t.checked : t.type === 'range' ? +t.value : core(t.value)); soon();
  };
  side.onpointerover = (e) => { const b = e.target.closest('.lb'); if (b) peek(pal.find((x) => x.id === b.dataset.b)); };
  side.addEventListener('focusin', side.onpointerover);
  side.addEventListener('click', (e) => {
    const g = e.target.closest('[data-g]'), v = e.target.closest('.picks [data-v]'), p = e.target.closest('[data-put]'), rec = e.target.closest('[data-rec]'), card = e.target.closest('.lb'), n = byId(sel);
    if (g) { group = g.dataset.g; query = $('input', side).value = ''; store.set('flow-group', group); fillLib(); $('.lbs', side).scrollTop = 0; }
    else if (card) { if (card.dataset.dragged) delete card.dataset.dragged; else add(card.dataset.b); }
    else if (v && n) {
      const row = v.parentElement, k = row.dataset.k, days = of(n).params.find((x) => x.key === k)?.kind === 'days';
      if (days) { const l = new Set(String(n.params[k] || '').split('|').filter(Boolean)); if (!l.delete(v.dataset.v)) l.add(v.dataset.v); if (!l.size) return; put(n, k, DAYS.map((d) => d[0]).filter((d) => l.has(d)).join('|')); } else put(n, k, v.dataset.v);
      $$('button', row).forEach((x) => x.setAttribute('aria-pressed', days ? String(n.params[k]).split('|').includes(x.dataset.v) : x === v)); commit();
    } else if (p && n) {
      const f = $(`[data-k="${p.dataset.put}"]`, side), at0 = f.selectionStart ?? f.value.length, at1 = f.selectionEnd ?? at0;
      choose('Що підставити', WORDS.slice(0, 6).map(([a, , name]) => ({ id: a, name, icon: { '{{last}}': 'arrow-right', '{{input.rest}}': 'message-square', '{{now.time}}': 'clock', '{{now.date}}': 'calendar', '{{now.weekday}}': 'calendar-days', '{{index}}': 'repeat' }[a] })), (id) => { f.value = f.value.slice(0, at0) + human(id) + f.value.slice(at1); put(n, p.dataset.put, core(f.value)); commit(); f.focus(); });
    } else if (rec && n) record(rec, n);
  });
  /** «Записати»: the next combination pressed becomes the value. */
  function record(b, n) {
    const f = $(`[data-k="${b.dataset.rec}"]`, side), stop = new AbortController(), was = b.innerHTML;
    b.textContent = '…'; b.focus();
    const end = () => { stop.abort(); b.innerHTML = was; };
    addEventListener('keydown', (e) => {
      e.preventDefault(); e.stopImmediatePropagation();
      if (/^(Control|Alt|Shift|Meta)/.test(e.key)) return;
      const key = /^Key/.test(e.code) ? e.code.slice(3) : /^Digit/.test(e.code) ? e.code.slice(5) : { Escape: 'esc', ' ': 'space', ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' }[e.key] || e.key;
      f.value = [e.ctrlKey && 'ctrl', e.altKey && 'alt', e.shiftKey && 'shift', e.metaKey && 'win', key.toLowerCase()].filter(Boolean).join('+'); put(n, b.dataset.rec, f.value); commit(); end();
    }, { capture: true, signal: stop.signal });
    b.addEventListener('blur', end, { signal: stop.signal }); bye.signal.addEventListener('abort', end, { signal: stop.signal });
  }
  // a block can be dragged from the list to any place, also onto a line
  side.onpointerdown = (e) => {
    const card = e.target.closest('.lb'); if (!card || e.button) return;
    const b = pal.find((x) => x.id === card.dataset.b), stop = new AbortController(); let ghost = null;
    const spot = (ev) => { const r = canvas.getBoundingClientRect(); return ev.clientX > r.left && ev.clientX < r.right && ev.clientY > r.top && ev.clientY < r.bottom ? place(ev, r) : null; };
    const near = (p) => p && sc.edges.find((x) => { const q = ends(x); return q && [...Array(17)].some((_, i) => { const m = along(...q, i / 16); return Math.hypot(m[0] - p[0], m[1] - p[1]) < 34; }); });
    addEventListener('pointermove', (ev) => {
      if (!ghost && Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) < 8) return;
      if (!ghost) { ghost = document.createElement('i'); ghost.className = 'ghost-block'; ghost.innerHTML = icon(b.icon, 30); document.body.append(ghost); }
      ghost.style.left = `${ev.clientX / Z()}px`; ghost.style.top = `${ev.clientY / Z()}px`;
      const w = near(spot(ev))?.id || null; if (w !== wire) { wire = w; wires(); }
    }, { signal: stop.signal });
    const up = (ev) => {
      stop.abort(); if (!ghost) return;
      ghost.remove(); card.dataset.dragged = 1; setTimeout(() => delete card.dataset.dragged);
      const p = ev.type === 'pointerup' && spot(ev), w = wire; wire = null;
      if (w) add(b.id, { edge: w }); else if (p) add(b.id, { at: [p[0] - 56, p[1] - 48] }); else wires();
    };
    ['pointerup', 'pointercancel'].forEach((t) => addEventListener(t, up, { signal: stop.signal }));
  };

  /* ---------- the canvas under the hand ---------- */
  const pts = new Map(); let pinch = 0;
  canvas.addEventListener('wheel', (e) => { if (e.target.closest('.ed-tools')) return; e.preventDefault(); const r = canvas.getBoundingClientRect(); zoom(view.z * (e.deltaY < 0 ? 1.1 : .9), (e.clientX - r.left) / Z(), (e.clientY - r.top) / Z()); }, { passive: false });
  canvas.onpointerdown = (e) => {
    if (e.button || e.target.closest('.ed-tools,.plus,.fmid')) return;
    document.activeElement?.blur?.();
    const r = canvas.getBoundingClientRect(), here = (ev) => place(ev, r), q = Z();
    const out = e.target.closest('.out'), el = e.target.closest('.node'), hit = e.target.closest('[data-e]'), n = el && byId(el.dataset.n);
    e.preventDefault(); canvas.setPointerCapture(e.pointerId); pts.set(e.pointerId, e);
    const done = (fn) => { canvas.onpointerup = canvas.onpointercancel = (ev) => { pts.delete(ev.pointerId); if (ev.pointerId !== e.pointerId) return; pinch = 0; canvas.onpointermove = canvas.onpointerup = canvas.onpointercancel = null; fn(ev); }; };
    if (n && e.target.closest('.grab,.fk')) { // turn the number
      const p = ringOf(of(n)), tile = $('.tile', el); el.classList.add('turning');
      const turn = (ev) => {
        const b = tile.getBoundingClientRect(), a = Math.atan2(ev.clientX - b.x - b.width / 2, -(ev.clientY - b.y - b.height / 2)) * 180 / Math.PI, k = clamp((a + 135) / 270, 0, 1), was = part(n.params[p.key], p);
        if (ev !== e && Math.abs(k - was) > .5) return; // through the gap at the bottom it does not jump from 0 to 100
        const v = clamp(Math.round((p.min + k * (p.max - p.min)) / p.step) * p.step, p.min, p.max); if (v !== n.params[p.key]) put(n, p.key, v);
      };
      turn(e); canvas.onpointermove = turn;
      return done(() => { el.classList.remove('turning'); commit(); if (sel !== n.id) { sel = n.id; wire = after = null; draw(); } });
    }
    if (hit) return done(() => { wire = wire === hit.dataset.e ? null : hit.dataset.e; sel = after = null; draw(); });
    const x0 = e.clientX, y0 = e.clientY, vx = view.x, vy = view.y, nx = n?.x, ny = n?.y; let moved = false, frame = 0;
    canvas.onpointermove = (ev) => {
      pts.set(ev.pointerId, ev);
      if (pts.size > 1) { const [a, b] = [...pts.values()], d = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY); if (pinch) zoom(view.z * d / pinch, ((a.clientX + b.clientX) / 2 - r.left) / q, ((a.clientY + b.clientY) / 2 - r.top) / q); pinch = d; moved = true; return; }
      if (ev.pointerId !== e.pointerId || (!moved && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 5)) return;
      moved = true;
      if (!out && !n) { view.x = vx + (ev.clientX - x0) / q; view.y = vy + (ev.clientY - y0) / q; return apply(); }
      if (n && !out) { n.x = snapTo(nx + (ev.clientX - x0) / q / view.z); n.y = snapTo(ny + (ev.clientY - y0) / q / view.z); el.style.left = `${n.x}px`; el.style.top = `${n.y}px`; }
      cancelAnimationFrame(frame); frame = requestAnimationFrame(() => wires(out ? [pos(n, out.dataset.port), here(ev)] : undefined)); // one redraw of the lines per frame
    };
    done((ev) => {
      cancelAnimationFrame(frame);
      if (out) {
        const under = document.elementFromPoint(ev.clientX, ev.clientY)?.closest('.node'), to = under?.dataset.n, port = out.dataset.port;
        if (to && to !== n.id && $('.in', under)) { if (!sc.edges.some((x) => x.from === n.id && x.port === port && x.to === to)) { sc.edges.push({ id: uid(), from: n.id, port, to }); commit(); } wires(); }
        else if (!to) { const p = here(ev); sel = wire = null; after = { id: n.id, port, ...(moved ? { at: [p[0], p[1] - 48] } : {}) }; draw(); $('input', side)?.focus({ preventScroll: true }); } // let go in an empty place: what should be here?
        else wires();
      } else if (!moved) { sel = n?.id || null; wire = after = null; draw(); if (n && getComputedStyle(side).position === 'absolute') reveal(n); if (n) nodeEl(n.id).focus({ preventScroll: true }); } else if (n) { wires(); commit(); }
    });
  };
  world.onclick = (e) => {
    const p = e.target.closest('.plus'), w = e.target.closest('[data-w]');
    if (p) { sel = wire = null; after = { id: p.dataset.after, port: p.dataset.port }; draw(); $('input', side)?.focus({ preventScroll: true }); }
    else if (w?.dataset.w === 'add') { after = { edge: wire }; sel = null; draw(); }
    else if (w) { sc.edges = sc.edges.filter((x) => x.id !== wire); wire = null; commit(); wires(); hint(); }
  };
  addEventListener('keydown', (e) => {
    if (document.querySelector('dialog[open]') || e.target.closest?.('input,textarea,select,[contenteditable]')) return;
    const key = e.code, n = byId(sel);
    if ((e.ctrlKey || e.metaKey) && !e.altKey) {
      if (key === 'KeyZ') { e.preventDefault(); travel(e.shiftKey ? 1 : -1); } else if (key === 'KeyY') { e.preventDefault(); travel(1); } else if (key === 'KeyD' && n) { e.preventDefault(); twin(sel); }
      return;
    }
    if (e.key === 'Escape' && (sel || wire || after)) { sel = wire = after = null; draw(); }
    else if (e.key === 'Enter' && e.target.matches?.('.node')) { sel = e.target.dataset.n; draw(); }
    else if ((e.key === 'Delete' || e.key === 'Backspace') && n && n.type !== 'start') remove(sel);
    else if (/^Arrow/.test(e.key) && n) { const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]; e.preventDefault(); n.x += d[0] * SNAP; n.y += d[1] * SNAP; const el = nodeEl(n.id); el.style.left = `${n.x}px`; el.style.top = `${n.y}px`; wires(); soon(); }
  }, { signal: bye.signal });
  $('.editor', main).addEventListener('click', (e) => {
    const f = e.target.closest('[data-f]')?.dataset.f; if (!f) return;
    ({ back: ctx.back, rename: ctx.rename, when: ctx.triggers, run: () => ctx.run(), undo: () => travel(-1), redo: () => travel(1), tidy, fit, in: () => zoom(view.z * 1.2), out: () => zoom(view.z / 1.2),
      close: () => { sel = null; draw(); }, nowhere: () => { after = null; draw(); }, lib: () => { sel = null; after = null; draw(); box.classList.toggle('open', true); }, del: () => remove(sel), twin: () => twin(sel), try: () => ctx.run(byId(sel)) })[f]?.();
  });

  draw();
  const sizer = new ResizeObserver(() => { const w = canvas.clientWidth; if (w && Math.abs(w - drawn) > 4) { drawn = w; fit(); } }); sizer.observe(canvas);
  return {
    draw,
    /** A run has something to say about a block: its answer or why it failed. */
    said(id) { if (id !== sel) return; const n = ctx.note(id), p = $('.said', side); if (p && n) { p.hidden = false; p.textContent = n.text; p.classList.toggle('bad', !!n.bad); } },
    close() { clearTimeout(typing); bye.abort(); sizer.disconnect(); },
  };
}
