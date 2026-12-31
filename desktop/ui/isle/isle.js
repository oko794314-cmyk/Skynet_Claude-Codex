// The island of Skynet: what the pill shows, when it opens, and the messages that come out of it.
// It lives in its own window over all programs (ui/island.html) or at the top of the app (v2/core/island.js).
import { $, $$, S, api, stream, choose, clamp, esc, fire, icon, isReal, mmss, note, on, oops, pad, raw, run, size, tell } from './core.js';
import { Liquid } from './liquid.js';
import { Face } from '../v2/core/faces.js';
import { TABS } from './tabs.js';
import { position, line, words, wantLyrics, player } from './music.js';

const isle = $('#isle'), pill = $('#pill'), card = $('#card'), panel = $('#panel'), view = $('#view'), asks = $('#asks'), job = $('#work');
const K = { small: 0.88, normal: 1, big: 1.14 };
const scale = () => K[S.look.size] || 1;
const ink = new Liquid($('#ink'), (w, h, y) => {
  const k = scale();
  isle.style.width = `${(w / k).toFixed(1)}px`; isle.style.height = `${(h / k).toFixed(1)}px`;
  isle.style.transform = `translate(-50%, ${y.toFixed(1)}px) scale(${k})`;
  tellPlace();
});
const go = (w, h, r = 22) => ink.size(w * scale(), h * scale(), r * scale());

/* ---------- where it is: the shell lets clicks through everywhere else ---------- */
let told = 0;
function tellPlace() { const t = performance.now(); if (t - told > 40) { told = t; window.__placed?.(); } else { clearTimeout(tellPlace.t); tellPlace.t = setTimeout(() => window.__placed?.(), 60); } }
window.__isle = {
  get open() { return S.open; },
  /** The visible body, CSS px of this page; null while it is hidden. */
  rect() { const w = ink.w.v, h = ink.h.v, y = ink.y.v, c = innerWidth / 2; return y + h < 2 || ghost() ? null : { left: c - w / 2, right: c + w / 2, top: Math.max(0, y), bottom: y + h + 6 }; },
};

/* ---------- colours ---------- */
const INKS = { black: ['#050505', '#fff'], plum: ['#241433', '#f3e8ff'], sea: ['#0b2233', '#e6f5ff'], forest: ['#10241a', '#e9fbea'], wine: ['#2d1018', '#ffecef'], light: ['#f7f2ea', '#2a211a'] };
export const COLORS = Object.keys(INKS);
function dress() {
  const t = S.tint || { h: 28, sat: 1, p: '#f0b486', p1: '#f8c79f', p2: '#e79f6b' }, own = INKS[S.look.color] || (/^#[0-9a-f]{6}$/i.test(S.look.color) && [S.look.color, bright(S.look.color) > 150 ? '#1d1712' : '#fff6ec']);
  const bg = own ? own[0] : `hsl(${t.h} ${17 * t.sat}% 6.5%)`, fg = own ? own[1] : `hsl(${t.h} ${55 * t.sat}% 92%)`;
  const r = document.documentElement.style;
  r.setProperty('--bg', bg); r.setProperty('--ink', fg); r.setProperty('--p', t.p); r.setProperty('--p1', t.p1); r.setProperty('--p2', t.p2);
  document.documentElement.classList.toggle('light', S.look.color === 'light' || (!!own && bright(own[0]) > 150));
  document.documentElement.classList.toggle('calm', !!S.look.calm);
  ink.color.rim = fg; ink.on = S.look.liquid !== false && !S.look.calm && !S.game && !matchMedia('(prefers-reduced-motion: reduce)').matches; ink.g.fillStyle = bg; base = ink.g.fillStyle;
  for (const f of [face, big]) { f.calm = !!S.look.calm || !!S.game; if (f.head) { f.head.calm = f.calm; f.head.wake(); } }
  mood(); layout();
}
let base = '#120f0d';
function bright(hex) { const n = parseInt(hex.slice(1), 16); return ((n >> 16) * 299 + ((n >> 8) & 255) * 587 + (n & 255) * 114) / 1000; }
const blend = (a, b, k) => { const c = document.createElement('canvas').getContext('2d'); const rgb = (x) => { c.fillStyle = x; const n = parseInt(c.fillStyle.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255]; }; const A = rgb(a), B = rgb(b); return `rgb(${A.map((v, i) => Math.round(v * (1 - k) + B[i] * k)).join()})`; };

/* ---------- the face ---------- */
const face = new Face(32, 1.12), big = new Face(50, 1.05);
let glad = 0;
function mood() {
  const playing = S.media?.playing, m = shown ? shown.mood || 'look' : S.ask ? 'ask' : Date.now() < glad ? 'glad' : S.act?.kind === 'agent' ? (S.act.done ? 'glad' : S.act.quiet ? 'look' : 'think') : playing ? 'music' : new Date().getHours() < 6 && new Date().getHours() >= 1 ? 'sleep' : 'calm';
  face.set(S.look.face, m); big.set(S.look.face, m);
  // the edge of the island says the same as the face
  ink.color.a = ink.color.b = base;
  const tone = shown?.tone || '';
  if (shown?.alarm) ink.set('alarm', tone || '#f2a33a', 1);
  else if (S.ask) ink.set('work', '#ff9b7a', 0.5);
  else if (shown && shown.kind !== 'mini') ink.set('calm', tone);
  else if (S.rec) ink.set('record', '#ff5d52');
  else if (S.act?.kind === 'agent' && !S.act.done) ink.set('work', '#bba0dc');
  else if (playing) { ink.color.b = blend(base, S.media.color || S.tint?.p || '#f0b486', shown?.kind === 'mini' || S.open ? 0.3 : 0.12); ink.set('music', S.media.color || S.tint?.p || '#f0b486'); }
  else ink.set('calm');
}
let busyLook = false, shy = false, near = 0, seen = { x: -1, y: -1, at: 0 }; // seen: when the cursor last moved, so somebody is at the computer
// over a game it only shows: clicks go to the game until the cursor touches the top edge or there is something to answer
const ghost = () => !!S.game && !S.open && !shown && !S.ask && Date.now() - near > 1500;
let ghostly = false;
setInterval(async () => { // it looks at the cursor and steps aside when a film or a game takes the whole screen
  if (busyLook || document.hidden || !isReal()) return;
  busyLook = true;
  try {
    const c = await api('/system/cursor'), dx = c.x - 0.5, dy = c.y;
    if (Math.abs(c.x - seen.x) + Math.abs(c.y - seen.y) > 0.002) seen = { x: c.x, y: c.y, at: Date.now() };
    if (S.look.eyes) gaze(clamp(dx * 2.6, -1, 1), clamp(dy * 1.9 - 0.25, -1, 1));
    const top = c.y < 0.004 && Math.abs(dx) < 0.16;
    if (top) near = Date.now();
    if (!!c.game !== !!S.game) { S.game = !!c.game; dress(); } // the game needs the graphics card more: no waves, a still face
    if (ghost() !== ghostly) { ghostly = ghost(); tellPlace(); }
    const want = !!c.full && S.look.full && !(c.game && S.look.games) && !S.open && !shown && !S.ask && Date.now() - near > 1500;
    if (want !== shy) { shy = want; ink.hide(hidden()); if (!shy) ink.push(0.5, 200); }
  } catch { /* the next look */ }
  busyLook = false;
}, 400);
function gaze(x, y) { face.look(x, y); big.look(x, y); }
addEventListener('pointermove', (e) => { seen.at = Date.now(); if (!isReal()) gaze(clamp((e.clientX / innerWidth - 0.5) * 3, -1, 1), clamp(e.clientY / 260 - 0.3, -1, 1)); });
let away = false; // it steps aside for the moment of a screenshot
const hidden = () => shy || away || S.look.show === false && !S.open && !shown && !S.ask && !S.act && !S.rec && !S.media?.playing;
/** Out of the way until the returned function is called. */
export async function stepAside() { close(true); shown = null; away = true; ink.hide(true); await new Promise((r) => setTimeout(r, 420)); return () => { away = false; ink.hide(hidden()); layout(); }; }

/* ---------- the pill ---------- */
const clock = () => { const d = new Date(); return `${pad(d.getHours())}:${pad(d.getMinutes())}${S.look.seconds ? `:${pad(d.getSeconds())}` : ''}`; };
const WX = { sun: '#ffc94d', 'cloud-sun': '#ffd98a', cloud: '#c9d3e0', 'cloud-fog': '#c9d3e0', 'cloud-rain': '#86b8f0', 'cloud-snow': '#d7ebff', 'cloud-lightning': '#d9b3ff' };
const ring = (k, inner = '') => `<span class="ring" style="--k:${clamp(k, 0, 1)}"><svg viewBox="0 0 36 36"><circle cx="18" cy="18" r="15"/><circle cx="18" cy="18" r="15" pathLength="100"/></svg>${inner}</span>`;
const bars = '<span class="eq" aria-hidden="true"><i></i><i></i><i></i><i></i></span>';
const actBtn = () => `<button type="button" class="stop ${S.act.bad ? '' : 'ok'}" data-p="act">${S.act.bad ? icon('stopf', 13) : ''}${esc(S.act.btn)}</button>`;
/** What the agent does, in the open island: the step now, those before it, and Stop. */
function drawWork() {
  const a = S.act?.kind === 'agent' && !S.act.done ? S.act : null, steps = a?.steps || [];
  const html = a ? `<div class="job"><i class="${a.quiet ? '' : 'turn'}"></i><span class="tx"><b>${esc(a.label)}</b>${a.title ? `<small>${esc(a.title)}</small>` : ''}</span>${a.btn ? actBtn() : ''}${steps.length > 1 ? `<ol>${steps.slice(-4).map((s) => `<li class="${s.ok === undefined ? 'run' : s.ok ? 'ok' : 'bad'}">${s.ok === undefined ? '<i></i>' : icon(s.ok ? 'check' : 'x', 12, 2.6)}<span>${esc(s.label)}</span></li>`).join('')}</ol>` : ''}</div>` : '';
  if (html === drawWork.html) return;
  drawWork.html = html; job.innerHTML = html;
}
job.onclick = (e) => { if (e.target.closest('[data-p=act]')) tell({ type: 'isle-act' }); };
let kind = '';
function drawPill() {
  drawWork();
  const L = S.look, m = S.media, w = S.weather, bits = [], time = L.clock ? `<time>${clock()}</time>` : '';
  const sky = L.weather && w && !w.sample ? `<span class="wx">${`<i style="color:${WX[w.icon]}">${icon(w.icon, 17, 2)}</i>`}<b>${w.t}°</b></span>` : '';
  let k;
  if (S.rec) { k = 'rec'; bits.push('<i class="dot"></i>', `<b class="num">${mmss(Date.now() / 1000 - S.rec.at)}</b>`, '<small>MP4</small>', `<button type="button" class="stop" data-p="recstop">${icon('stopf', 13)}Стоп</button>`); }
  else if (S.ask && !shown) { k = 'ask'; bits.push('<span class="slot"></span>', '<b>Чекаю на твою відповідь</b>'); }
  else if (S.act?.kind === 'agent') { k = 'agent'; bits.push('<span class="slot"></span>', `<span class="say ${S.act.done || S.act.quiet ? '' : 'shine'}">${esc(S.act.label)}</span>`, S.act.btn ? actBtn() : time); }
  else if (S.act) { k = 'timer'; bits.push('<span class="slot"></span>', `<b class="num big">${esc(S.act.time || '')}</b>`, ring(S.act.left && S.act.total ? S.act.left / S.act.total : 1, icon('timer', 11, 2.2))); }
  else if (S.load) { k = 'load'; bits.push(`<span class="spin">${icon('download', 15, 2.2)}</span>`, `<span class="say">${esc(S.load.name)}</span>`, `<small class="num">${size(S.load.size)}${S.load.speed ? ` · ${size(S.load.speed)}/с` : ''}</small>`); }
  else if (m?.playing) { k = 'music'; bits.push(`<span class="cov" style="${m.cover ? `background-image:url('${m.cover}')` : ''}">${m.cover ? '' : icon('music', 15)}</span>`, `<span class="say ly">${words() || esc(m.title)}</span>`, bars); }
  else { k = 'idle'; bits.push('<span class="slot"></span>', time, sky, L.battery && S.battery ? `<small class="num">${S.battery}</small>` : ''); }
  if (S.unseen && !S.rec) bits.push(`<span class="badge">${Math.min(9, S.unseen)}</span>`);
  const html = `<div class="row ${k}">${bits.join('')}</div>`;
  if (html === drawPill.html) return;
  drawPill.html = html;
  const soft = k === kind; kind = k;
  pill.innerHTML = html;
  $('.slot', pill)?.append(face.el);
  if (!soft) { pill.classList.remove('swap'); void pill.offsetWidth; pill.classList.add('swap'); }
  if (!S.open && !shown) layout();
}
/** The island takes the size of what it shows. */
function layout() {
  ink.hide(hidden());
  if (S.open) { const v = TABS[S.tab]; go(v.w || 640, Math.min(panel.offsetHeight, innerHeight / scale() - 60), 28); return; }
  if (shown) { const b = card.firstElementChild; if (b) go(b.offsetWidth, b.offsetHeight, 28); return; }
  const r = pill.firstElementChild; if (r) go(clamp(r.offsetWidth, 96, 470), 40, 20);
}
new ResizeObserver(() => { if (!S.open) return; view.style.setProperty('--over', `${view.offsetTop - $('#tabs').offsetTop - $('#tabs').offsetHeight - 8}px`); layout(); }).observe(panel);

/* ---------- a message ---------- */
const queue = [];
let shown = null, off = 0;
/** {mood, title, sub, thumb, tone, alarm, ms (0: stays), actions: [{icon or label, main, run}]} */
on('note', (n) => {
  if (n.hold) { if (shown && shown.ms === 0 && !shown.kind) queue.unshift(shown); return put(n); } // the alarm clock waits for nobody
  if (S.open && !n.alarm) { hint(n); if (n.mood === 'glad') glad = Date.now() + 2500; return; }
  if (n.tag && n.tag === shown?.tag) return again(n); // «Качаю: 12%» after «Качаю: 11%» is the same card
  if (n.tag && n.tag === gone) return; // it has already folded once: the rest of the numbers do not bring it back
  if (n.tag) { const i = queue.findIndex((x) => x.tag === n.tag); if (i >= 0) { queue[i] = n; return; } }
  if (shown && shown.kind !== 'mini') { if (queue.length < 6) queue.push(n); if (shown.ms) { clearTimeout(off); off = setTimeout(next, 900); } return; }
  put(n);
});
let gone = '';
function again(n) { shown.sub = n.sub; const t = $('.tx b', card), s = $('.tx small', card); if (t) t.textContent = n.title; if (s) s.textContent = n.sub || ''; }
/** A card that «stays» still folds by itself when it asks nothing: after half a minute, once somebody was there to see it. */
const STAY = 30000;
function linger(n, since = Date.now()) {
  clearTimeout(off);
  off = setTimeout(function look() { if (shown !== n) return; if (n.tag || seen.at > since) next(); else off = setTimeout(look, 3000); }, n.tag ? 9000 : STAY);
}
function put(n) {
  if (S.open) close(true);
  shown = n; clearTimeout(off);
  const acts = (n.actions || []).map((a, i) => `<button type="button" class="${a.label ? 'word' : 'round'} ${a.main ? 'main' : ''}" data-n="${i}" ${a.label ? '' : `aria-label="${esc(a.name)}" title="${esc(a.name)}"`}>${a.icon ? icon(a.icon, 17, 2) : ''}${esc(a.label || '')}</button>`).join('');
  card.innerHTML = `<div class="note ${n.code ? 'tall' : ''}"><span class="who">${n.thumb ? `<img src="${n.thumb}" alt="">` : ''}</span><span class="tx"><b>${esc(n.title)}</b>${n.sub ? `<small>${esc(n.sub)}</small>` : ''}${n.value != null ? `<u style="--v:${clamp(n.value, 0, 100)}%"></u>` : ''}</span><span class="acts">${acts}</span>${n.code ? `<code>${esc(n.code)}</code>` : ''}${n.list ? `<div class="list">${n.list.map((x, i) => `<button type="button" data-l="${i}">${esc(x)}</button>`).join('')}</div>` : ''}</div>`;
  if (!n.thumb) $('.who', card).append(big.el);
  $$('[data-n]', card).forEach((b) => { b.onclick = (e) => { e.stopPropagation(); const a = n.actions[+b.dataset.n]; if (!a.stay) next(); a.run?.(); }; });
  $$('[data-l]', card).forEach((b) => { b.onclick = (e) => { e.stopPropagation(); next(); n.pick(n.list[+b.dataset.l]); }; });
  state(); mood(); layout();
  if (n.mood === 'glad' || n.drop) { ink.drop(0.5, 5.5); setTimeout(() => shown === n && ink.drop(0.5, 4), 900); }
  if (n.tag !== gone) gone = '';
  if (n.ms !== 0) off = setTimeout(next, n.ms || 5000); else if (!n.ask && !n.list && !n.hold) linger(n);
}
/** It was answered elsewhere. */
function drop(id) { const i = queue.findIndex((n) => n.id === id); if (i >= 0) queue.splice(i, 1); if (shown?.id === id) next(); }
function next() {
  clearTimeout(off); const was = shown; shown = null; if (was?.tag) gone = was.tag; if (was?.mood === 'glad') glad = Date.now() + 1200;
  const n = queue.shift();
  if (n) return put(n);
  if (S.ask) return showAsk();
  state(); mood(); drawPill(); layout();
}
/** While the panel is open the same words come as one line at its bottom. */
function hint(n) {
  $('.hint', panel)?.remove();
  const d = document.createElement('div'); d.className = 'hint'; d.innerHTML = `<b>${esc(n.title)}</b><span>${esc(n.sub || '')}</span>`;
  for (const a of (n.actions || []).filter((x) => x.run).slice(0, 2)) { const b = document.createElement('button'); b.type = 'button'; b.className = 'word'; b.textContent = a.label || a.name; b.onclick = () => { d.remove(); a.run(); }; d.append(b); }
  panel.append(d); setTimeout(() => { d.classList.add('out'); setTimeout(() => d.remove(), 260); }, n.ms || 3600);
}
const state = () => { isle.dataset.show = S.open ? 'panel' : shown ? 'card' : 'pill'; isle.classList.toggle('is-open', S.open); window.__placed?.(); };

/* ---------- the agent asks ---------- */
const answer = (a, yes) => { S.ask = null; drawAsk(); if (shown?.ask) next(); mood(); drawPill(); return run(api(`/runs/${a.run}/approvals/${encodeURIComponent(a.id)}`, 'POST', { approved: yes }), () => yes && note({ mood: 'glad', title: 'Роблю далі', ms: 1600, tone: '#9fd6a6' })); };
function showAsk() {
  const a = S.ask;
  put({ ask: true, mood: 'ask', title: 'Скайнет просить дозвіл', sub: a.label, code: a.detail || '', ms: 0, tone: '#ff9b7a',
    actions: [{ icon: 'x', name: 'Ні', run: () => answer(a, false) }, { icon: 'check', name: 'Так', main: true, run: () => answer(a, true) }] });
}
function drawAsk() {
  const a = S.ask;
  asks.innerHTML = a ? `<div class="askrow"><span class="tx"><b>Дозволити? ${esc(a.label)}</b>${a.detail ? `<small>${esc(a.detail)}</small>` : ''}</span><button type="button" class="word" data-y="0">Ні</button><button type="button" class="word main" data-y="1">Так</button></div>` : '';
  $$('[data-y]', asks).forEach((b) => { b.onclick = () => answer(a, b.dataset.y === '1'); });
}

/* ---------- open and close ---------- */
let born = 0, unmount = null, hovering = false, enter = 0, leave = 0;
// only words being written hold it open: a volume bar is an input too, and an empty chat line is not a reason
let typed = 0, met = false, alone = 0;
const field = (a) => a?.matches?.('textarea, input:not([type=range]):not([type=checkbox])');
const typing = () => Date.now() - typed < 15000 && document.hasFocus() && field(document.activeElement) && !!document.activeElement.value;
isle.addEventListener('input', (e) => { if (field(e.target)) typed = Date.now(); });
export function open(tab = S.tab) {
  if (away) return;
  clearTimeout(off); if (shown?.kind === 'mini') shown = null;
  const first = !S.open; if (first) { born = Date.now(); met = hovering; alone = 0; } S.open = true; S.tab = TABS[tab] ? tab : 'home'; S.unseen = S.tab === 'events' ? 0 : S.unseen;
  tabs(); drawAsk();
  unmount?.(); unmount = null;
  const old = view.firstElementChild, v = document.createElement('div'), order = Object.keys(TABS), dir = Math.sign(order.indexOf(S.tab) - order.indexOf(open.was ?? S.tab));
  open.was = S.tab; v.className = 'tab'; v.style.setProperty('--dx', first ? '0px' : `${dir * 34}px`);
  panel.style.width = `${TABS[S.tab].w || 640}px`;
  if (old) old.remove();
  view.append(v); unmount = TABS[S.tab].mount(v) || null;
  state(); mood(); layout();
}
export function close(now) {
  clearTimeout(leave);
  if (!S.open) { if (shown?.kind === 'mini') next(); return; }
  if (!now && (S.pinned || typing())) return;
  S.open = false; unmount?.(); unmount = null; document.activeElement?.blur?.();
  setTimeout(() => { if (!S.open) view.replaceChildren(); }, 260);
  state(); mood(); drawPill(); layout();
  setTimeout(() => ink.on && !S.open && ink.drop(0.5, 4), 170);
}
function tabs() {
  const nav = $('#tabs');
  if (!nav.firstChild) {
    nav.innerHTML = `<i class="ind"></i>${Object.entries(TABS).map(([k, t]) => `<button type="button" role="tab" data-t="${k}" title="${t.name}" aria-label="${t.name}">${icon(t.icon, 16)}<span>${t.name}</span></button>`).join('')}<span class="gap"></span>
      <button type="button" data-x="talk" title="Говорити зі Скайнетом" aria-label="Говорити зі Скайнетом">${icon('mic', 16)}</button><button type="button" data-x="pin" title="Не згортати" aria-label="Не згортати">${icon('pinit', 16)}</button><button type="button" data-x="set" title="Налаштування острівця" aria-label="Налаштування острівця">${icon('sliders-horizontal', 16)}</button>`;
    nav.onclick = (e) => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.t) { if (b.dataset.t !== S.tab) open(b.dataset.t); }
      else if (b.dataset.x === 'pin') { S.pinned = !S.pinned; tabs(); }
      else if (b.dataset.x === 'set') { tell({ type: 'skynet-island-act', action: 'settings' }); close(true); }
      else run(api('/quick/press', 'POST', { do: 'do:talk' }), () => close(true));
    };
  }
  $$('[data-t]', nav).forEach((b) => b.setAttribute('aria-selected', b.dataset.t === S.tab));
  $('[data-x=pin]', nav).setAttribute('aria-pressed', S.pinned);
  requestAnimationFrame(() => { const b = $(`[data-t=${S.tab}]`, nav), i = $('.ind', nav); i.style.transform = `translateX(${b.offsetLeft}px)`; i.style.width = `${b.offsetWidth}px`; setTimeout(() => { i.style.width = `${b.offsetWidth}px`; i.style.transform = `translateX(${b.offsetLeft}px)`; }, 260); });
}
on('tab', open);
on('close', () => close(true));

function inside(yes) {
  if (yes) met = true;
  if (hovering === yes) return; hovering = yes; clearTimeout(enter); clearTimeout(leave);
  if (yes) {
    if (S.open || S.ask || (shown && shown.kind !== 'mini')) return;
    enter = setTimeout(() => { if (hovering && !S.open && !shown && !S.rec) { if (S.media?.playing && S.look.mini !== false) mini(); else open(S.look.tab === 'last' ? S.tab : 'home'); } }, 130);
  } else leave = setTimeout(() => !hovering && !dragging && close(), 420);
}
function mini() { // music: first the small player; a click opens everything
  shown = { kind: 'mini', mood: 'music', ms: 0 }; card.innerHTML = '<div class="mini"></div>';
  const stop = player(card.firstChild, 'mini'); const wait = setInterval(() => { if (shown?.kind !== 'mini' || !S.media) { clearInterval(wait); stop(); if (shown?.kind === 'mini') next(); } }, 200);
  state(); mood(); layout();
}
// Over the desktop only the shell knows where the cursor is: a page that no longer gets the mouse still believes it is
// where it was, and «enters» again when the island moves under that place. That is how it stayed open.
const byShell = () => { try { return !!parent.__skIn && !!parent.__TAURI__; } catch { return false; } };
isle.addEventListener('pointerenter', (e) => e.pointerType === 'mouse' && !byShell() && inside(true));
isle.addEventListener('pointerleave', (e) => e.pointerType === 'mouse' && !byShell() && inside(false));
// whatever was missed, it folds: nobody on it, not pinned, nothing being written
setInterval(() => {
  if (!(S.open || shown?.kind === 'mini') || hovering || dragging || S.pinned || typing()) { alone = 0; return; }
  alone ||= Date.now(); if (Date.now() - alone > (met ? 700 : 8000)) { alone = 0; close(); } // opened by a key: time to reach it
}, 350);
window.__skIn = () => inside(true); window.__skOut = () => inside(false); // the window lets the mouse through, so the shell says it
isle.addEventListener('pointermove', (e) => { const r = window.__isle.rect(); if (r && e.clientY > r.bottom - 22 && Math.random() < 0.3) ink.push((e.clientX - r.left) / (r.right - r.left), 46, 0.05); });
// it opens under the cursor: the click that was meant for the pill must not press what has just appeared there
panel.addEventListener('click', (e) => { if (e.detail && Date.now() - born < 450) { e.stopPropagation(); e.preventDefault(); } }, true);
pill.onclick = (e) => { if (e.target.closest('[data-p=recstop]')) return void fire('rec-stop'); if (e.target.closest('[data-p=act]')) return void tell({ type: 'isle-act' }); clearTimeout(enter); if (S.ask) return showAsk(); open(); };
pill.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } };
card.onclick = (e) => { if (e.target.closest('button,input')) return; if (shown?.kind === 'mini') open('home'); else if (shown && !shown.ask && !shown.list) next(); };
addEventListener('keydown', (e) => { if (e.key === 'Escape') { S.pinned = false; close(true); } });
document.addEventListener('pointerdown', (e) => { if (!isle.contains(e.target)) { S.pinned = false; close(true); } });

/* ---------- files dropped on it go to the shelf ---------- */
let dragging = 0;
addEventListener('dragover', (e) => { if (!e.dataTransfer?.types.includes('Files') || window.__own) return; e.preventDefault(); if (!dragging) { open('shelf'); isle.classList.add('drop'); } clearTimeout(dragging); dragging = setTimeout(() => { dragging = 0; isle.classList.remove('drop'); if (!hovering) close(); }, 600); });
addEventListener('drop', (e) => { if (window.__own) return; e.preventDefault(); if (e.dataTransfer.files.length) fire('files', [...e.dataTransfer.files]); });
addEventListener('paste', (e) => { const f = [...(e.clipboardData?.files || [])]; if (f.length && S.tab !== 'chat') { e.preventDefault(); open('shelf'); fire('files', f); } });

/* ---------- what the app says ---------- */
const PEEK = { volume: 'volume-2', sun: 'sun', mode: 'sparkles', check: 'check', 'circle-dot': 'circle-dot' };
function peek({ label, value }) { // the volume wheel sends many: the same card is refreshed
  if (S.look.shapes === false || S.open) return;
  if (shown?.peek) { $('.tx b', card).textContent = label; const u = $('u', card); if (u && value != null) u.style.setProperty('--v', `${value}%`); clearTimeout(off); off = setTimeout(next, 1500); return; }
  if (!shown) put({ peek: true, mood: 'look', title: label, value, ms: value == null ? 2400 : 1500 });
}
const TONE = { alert: '#e8836f', error: '#e8836f', done: '#9fd6a6', message: '#c9b6e8', reminder: '#f2c09b' };
addEventListener('message', ({ data: m, source }) => {
  if (!m || typeof m !== 'object' || (source !== parent && source !== window)) return;
  if (m.type === 'skynet-look') { const { type, tint, model, persona, ...look } = m; Object.assign(S.look, Object.fromEntries(Object.entries(look).filter(([, v]) => v !== undefined))); if (tint) S.tint = tint; if (model !== undefined) { S.model = model; S.persona = persona || ''; } dress(); drawPill(); fire('look'); }
  else if (m.type === 'skynet-media') { const was = S.media, n = m.now?.title ? m.now : null; S.media = n && { ...n, color: n.cover && n.cover === was?.cover ? was.color : '' }; if (n?.cover && !S.media.color) paint(n.cover); wantLyrics(); fire('media'); if (!!was?.playing !== !!n?.playing || was?.title !== n?.title) { mood(); drawPill(); pulse(); } }
  else if (m.type === 'skynet-activity') { const was = S.act; S.act = m.act; if (m.act?.done && !was?.done) { glad = Date.now() + 2500; ink.drop(0.5, 5); } fire('act'); mood(); drawPill(); }
  else if (m.type === 'skynet-tasks') { S.tasks = m.items || []; fire('tasks'); }
  else if (m.type === 'skynet-weather') { S.weather = m.now; fire('weather'); drawPill(); }
  else if (m.type === 'skynet-apps') { S.apps = m.items || []; fire('apps'); }
  else if (m.type === 'skynet-ask') { S.ask = m.ask; drawAsk(); if (m.ask) { if (!S.open && !(shown && !shown.kind)) showAsk(); } else if (shown?.ask) next(); mood(); drawPill(); }
  else if (m.type === 'skynet-choice') note({ mood: 'ask', title: m.question, sub: 'Обери тут, вікно можна не відкривати', list: m.options.slice(0, 5), ms: 0, tone: '#ff9b7a', pick: (text) => tell({ type: 'isle-say', text }), actions: [{ icon: 'x', name: 'Потім' }] });
  else if (m.type === 'skynet-shape') peek(m);
  else if (m.type === 'skynet-note') note({ ...m.note, actions: (m.note.actions || []).map((a, i) => ({ ...a, run: () => tell({ type: 'isle-press', id: m.note.id, i }) })) });
  else if (m.type === 'skynet-note-off') drop(m.id);
  else if (m.type === 'skynet-demo') demo(m.what);
});
/** The main colour of the cover: the edge and the player take it. */
function paint(src) {
  const img = new Image();
  img.onload = () => {
    const c = document.createElement('canvas'), g = c.getContext('2d', { willReadFrequently: true }); c.width = c.height = 24; g.drawImage(img, 0, 0, 24, 24);
    let best = [240, 180, 134], top = -1; const bins = {};
    try {
      const d = g.getImageData(0, 0, 24, 24).data;
      for (let i = 0; i < d.length; i += 4) { const [r, gg, b] = [d[i], d[i + 1], d[i + 2]], mx = Math.max(r, gg, b), mn = Math.min(r, gg, b), k = `${r >> 5},${gg >> 5},${b >> 5}`, q = (bins[k] ||= [0, 0, 0, 0]); q[0] += r; q[1] += gg; q[2] += b; q[3] += (mx - mn) / 255 + 0.02; const n = q[3]; if (n > top && mx > 70) { top = n; const cnt = (q[4] = (q[4] || 0) + 1); best = [q[0] / cnt, q[1] / cnt, q[2] / cnt]; } else q[4] = (q[4] || 0) + 1; }
    } catch { return; }
    const mx = Math.max(...best), up = mx < 200 ? 215 / mx : 1; // light enough to be seen on the dark body
    if (S.media?.cover === src) { S.media.color = `#${best.map((v) => Math.min(255, Math.round(v * up)).toString(16).padStart(2, '0')).join('')}`; mood(); fire('media'); }
  };
  img.src = src;
}

/* ---------- the beat: how loud the computer plays right now ---------- */
let ear = null;
async function pulse() {
  const want = S.media?.playing && !document.hidden && ink.on;
  if (!want) { ear?.abort(); ear = null; return; }
  if (ear) return;
  const mine = (ear = new AbortController());
  let heard = 0;
  const imagine = setInterval(() => { // no sound meter here: a steady calm beat
    if (Date.now() - heard < 1200) return;
    const t = performance.now() / 1000 * 1.9 % 1; ink.level = 0.35 + 0.55 * Math.exp(-t * 5) + 0.15 * Math.random();
  }, 40);
  mine.signal.addEventListener('abort', () => { clearInterval(imagine); ink.level = 0; });
  while (!mine.signal.aborted && isReal()) {
    try { await stream('/isle/pulse', mine.signal, (_, d) => { if (d.v > 0.002) heard = Date.now(); ink.level = clamp(d.v ** 0.7 * 1.25, 0, 1.1); isle.style.setProperty('--beat', ink.level.toFixed(2)); }); } catch { /* below */ }
    if (!mine.signal.aborted) await new Promise((r) => setTimeout(r, 4000));
  }
}
document.addEventListener('visibilitychange', pulse);

/* ---------- what the core tells: messages, downloads, a recording ---------- */
let seq = 0, first = true, last = null, was = null;
async function news() {
  try {
    const list = await api(`/notifications?after=${seq}`);
    if (list?.length) {
      seq = list.at(-1).seq;
      S.events = [...list.map((n) => ({ title: n.title || 'Скайнет', text: n.text || '', kind: n.kind, at: (n.ts || Date.now() / 1000) * 1000 })).reverse(), ...S.events].slice(0, 40);
      if (!first) { S.unseen += list.length; list.slice(-3).forEach((n) => note({ mood: n.kind === 'done' ? 'glad' : n.kind === 'alert' ? 'alarm' : 'look', title: n.title || 'Скайнет', sub: n.text, tone: TONE[n.kind] || '', drop: true, ms: 5200, actions: [{ icon: 'check', name: 'Бачу', main: true }] })); }
      fire('events'); drawPill();
    }
    first = false;
  } catch { /* the next look */ }
}
async function loads() {
  try {
    const d = await api('/isle/downloads'), f = d.files[0], t = Date.now();
    if (f) { const same = was?.name === f.name; S.load = { name: /^Unconfirmed|^Не підтверджено/i.test(f.name) ? 'Завантажую файл' : f.name, size: f.size, speed: same ? Math.max(0, (f.size - was.size) / ((t - was.t) / 1000)) : 0 }; was = { ...f, t }; } else { S.load = null; was = null; }
    if (last && d.last.at > last.at && d.last.name !== last.name) note({ mood: 'glad', title: 'Завантажено', sub: d.last.name, tone: '#9fd6a6', ms: 6000, actions: [{ icon: 'tray', name: 'На полицю', run: () => run(api('/isle/shelf/take', 'POST', { name: d.last.name }), () => open('shelf')) }, { icon: 'folder', name: 'Показати в теці', main: true, run: () => run(api('/isle/show', 'POST', { name: d.last.name })) }] });
    last = d.last; drawPill();
  } catch { /* the next look */ }
}
async function recState() { try { const r = await api('/isle/rec'); if (!!r?.on !== !!S.rec) { S.rec = r?.on ? r : null; mood(); drawPill(); } } catch { /* an older core */ } }
on('rec', (r) => { S.rec = r; mood(); drawPill(); });
on('rec-stop', () => run(api('/isle/rec/stop', 'POST'), (r) => { fire('rec', null); if (r) note({ mood: 'glad', title: 'Запис готовий', sub: `MP4 · ${mmss(r.seconds)} · ${size(r.size)}`, tone: '#9fd6a6', ms: 9000, actions: [{ icon: 'tray', name: 'На полицю', run: () => run(api('/isle/shelf/take', 'POST', { path: r.path }), () => open('shelf')) }, { icon: 'folder', name: 'Показати в теці', main: true, run: () => run(api('/isle/show', 'POST', { path: r.path })) }] }); }));
/** The page of a screenshot (shot.html) says what became of it. */
if ('BroadcastChannel' in window) new BroadcastChannel('skynet-shot').onmessage = ({ data: m }) => {
  if (m.type === 'ready') note({ mood: 'glad', thumb: m.thumb, title: 'Знімок готовий', sub: `У буфері й у теці · ${m.w}×${m.h}`, tone: '#9fd6a6', ms: 7000, actions: [{ icon: 'tray', name: 'На полицю', run: () => run(api('/isle/shelf/take', 'POST', { path: m.path }), () => open('shelf')) }, { icon: 'folder', name: 'Показати в теці', main: true, run: () => run(api('/isle/show', 'POST', { path: m.path })) }] });
  else if (m.type === 'text') { S.draft = m.text; note({ mood: 'glad', title: 'Текст скопійовано', sub: m.text.slice(0, 90), tone: '#9fd6a6', ms: 7000, actions: [{ label: 'Змінити', main: true, run: () => open('text') }] }); }
  else if (m.type === 'color') note({ mood: 'glad', title: m.color, sub: 'Колір у буфері', tone: m.color, ms: 4000 });
  else if (m.type === 'over') fire('back');
  else if (m.type === 'error') { fire('back'); oops(new Error(m.message)); }
};

/* ---------- a taste of a setting: Settings of the app ask for it while the cursor is on a row ---------- */
let trying = 0;
function demo(what) {
  clearTimeout(trying);
  if (!what) { if (shown?.demo) next(); return; }
  if (S.open || (shown && !shown.demo)) return;
  shown = null;
  if (what === 'liquid') { ink.push(0.5, 620, 0.12); ink.drop(0.5, 6); }
  else if (what === 'color') put({ demo: true, mood: 'look', title: 'Такий колір', sub: 'Кнопки й край беруть його теж', ms: 2600, actions: [{ icon: 'check', name: 'Добре', main: true }] });
  else if (what === 'face') put({ demo: true, mood: 'glad', title: 'Привіт!', sub: 'Тепер тут живу я', ms: 2600 });
  else if (what === 'alarm') put({ demo: true, alarm: true, mood: 'alarm', title: 'Час вийшов', sub: 'Так виглядає таймер', tone: '#f2a33a', ms: 2600 });
}
window.__demo = { put: (n) => { shown = null; put(n); }, open, close: () => close(true), next, S, ink, fire, mood, drawPill };

/* ---------- start ---------- */
if (navigator.getBattery) navigator.getBattery().then((b) => { const t = () => { S.battery = b.level === 1 && b.charging && b.dischargingTime === Infinity ? null : `${Math.round(b.level * 100)}%`; drawPill(); }; t(); b.addEventListener('levelchange', t); b.addEventListener('chargingchange', t); }).catch(() => {});
dress(); state(); drawPill();
document.fonts?.ready.then(() => { drawPill.html = ''; drawPill(); });
setInterval(() => { if (!S.open && !shown) drawPill(); }, 250);
addEventListener('resize', () => layout());
tell({ type: 'skynet-tasks-hello' });
(async () => { try { await parent.SkBackend?.ready; } catch { return; } news(); loads(); recState(); setInterval(news, 3000); setInterval(loads, 1500); setInterval(recState, 5000); })();
