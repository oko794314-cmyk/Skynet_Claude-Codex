// The window over all programs: one press, one small card at the cursor, Enter. What it shows comes from the core
// (skynet_core/quick); a question typed here goes to the main window's chat, so the conversation is the same.
import { ICONS } from './v2/core/icons.js';
import { plain } from './v2/core/blocks.js';
import { slice, spot } from './ring.js';
import { wearTint } from './v2/core/tint.js';

wearTint();

const $ = (q, r = document) => r.querySelector(q);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const icon = (n, s = 18) => `<svg class="ic" width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${ICONS[n] || ''}</svg>`;
const IPC = window.__TAURI__?.core;
const desk = (action, o) => (IPC ? IPC.invoke('desk_window', { action, ...o }).catch(() => {}) : Promise.resolve());

const hash = new URLSearchParams(location.hash.slice(1));
if (hash.get('skapi')) sessionStorage.setItem('skynet.served', JSON.stringify({ url: hash.get('skapi'), token: hash.get('sktoken') }));
const conf = JSON.parse(sessionStorage.getItem('skynet.served') || '{}');
async function api(path, method = 'GET', body) {
  let r;
  try { r = await fetch(conf.url + path, { method, headers: { Authorization: `Bearer ${conf.token}`, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) }); }
  catch { throw new Error('Скайнет не відповідає'); }
  const j = r.status === 204 ? null : await r.json().catch(() => null);
  if (!r.ok) throw new Error(j?.detail?.message || `Помилка ядра ${r.status}`);
  return j;
}

const card = $('#card'), ring = $('#ring');
let mode = '', at = [0, 0], turn = 0, openedAt = 0; // turn: an answer to a card that is already closed is dropped
let keys = () => false; // the open mode's own keys; true: handled

/* ---------- showing and hiding ---------- */
function place() {
  const r = card.getBoundingClientRect(), W = innerWidth, H = innerHeight, m = 12;
  if (mode === 'ask') { card.style.left = `${Math.max(m, (W - r.width) / 2)}px`; card.style.top = `${Math.round(H * .2)}px`; return; }
  let [x, y] = [at[0] + 6, at[1] + 18];
  if (y + r.height > H - m) y = Math.max(m, at[1] - r.height - 14);
  card.style.left = `${Math.max(m, Math.min(x, W - r.width - m))}px`;
  card.style.top = `${y}px`;
}
new ResizeObserver(() => { if (!card.hidden) place(); }).observe(card);

function close() {
  turn += 1; mode = ''; keys = () => false;
  card.hidden = true; ring.hidden = true;
  return desk('quick_hide');
}
/** Hide first: the window we came from has to be in front again before anything is typed into it. */
async function paste(body) {
  await close();
  try { if (!(await api('/quick/paste', 'POST', body)).ok) note('Вікно вже не попереду. Результат у буфері: Ctrl+V'); } catch (e) { note(e.message); }
}
const note = (text) => bc?.postMessage({ note: text });

const OPEN = { text: openText, files: openFiles, clips: openClips, ask: openAsk, ring: openRing };
/** Called by the shell: physical pixels inside this window; held: the mouse button is still down. */
async function open(what, px, py, held) {
  const k = devicePixelRatio || 1, mine = ++turn;
  mode = what; early = null; openedAt = performance.now(); at = [px / k, py / k]; keys = () => false;
  ring.hidden = true; card.hidden = what === 'ring';
  card.className = what === 'text' || what === 'ask' ? '' : 'person';
  if (what !== 'ask') card.innerHTML = '';
  if (what === 'ask') return openAsk();
  try {
    const d = await api(`/quick/now/${what}`);
    if (mine === turn) OPEN[what](d, held);
  } catch (e) { if (mine === turn) sorry(e.message); }
}
function sorry(text) { card.hidden = false; card.innerHTML = `<div class="box res"><span class="err">${esc(text)}</span></div>`; place(); }

addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { e.preventDefault(); close(); } else if (mode && keys(e)) e.preventDefault();
});
addEventListener('pointerdown', (e) => { if (mode && !card.contains(e.target) && !ring.contains(e.target)) close(); });
addEventListener('blur', () => { if (mode && performance.now() - openedAt > 400) close(); });
addEventListener('contextmenu', (e) => e.preventDefault());

/** Up, down and Enter over the rows of a list. */
function rows(list, pick, start = 0) {
  let i = start;
  const draw = () => list().forEach((b, n) => { b.classList.toggle('on', n === i); if (n === i) b.scrollIntoView({ block: 'nearest' }); });
  draw();
  return {
    get i() { return i; }, set(n) { i = n; draw(); },
    key(e) {
      const n = list().length;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { if (n) { i = (i + (e.key === 'ArrowDown' ? 1 : n - 1)) % n; draw(); } return true; }
      if (e.key === 'Enter' && n) { pick(i, e); return true; }
      return false;
    },
  };
}

/* ---------- 1. the selected text ---------- */
const TICON = { fix: 'check-check', shorter: 'minimize', polite: 'heart', translate: 'languages', reply: 'corner-down-left' };
function openText(d) {
  if (d.error) return sorry(d.error);
  const some = !!d.text.trim();
  card.innerHTML = `<div class="box menu">${some ? d.do.map((x, i) => `<button type="button" data-do="${x.id}">${icon(TICON[x.id] || 'sparkles')}${x.name}<kbd>${i + 1}</kbd></button>`).join('') : '<p class="empty">Нічого не виділено. Скажи, що написати, і я вставлю це біля курсора.</p>'}
    <label class="own">${icon('pencil')}<input maxlength="1000" placeholder="${some ? 'Або своїми словами' : 'Привітай Олю з днем народження'}"></label></div><div class="box res" hidden></div>`;
  const wish = $('.own input', card), res = $('.res', card), list = () => [...card.querySelectorAll('[data-do]')];
  let said = '', last = null, n = 0;
  async function go(what, words = '') {
    const mine = turn, my = ++n;
    last = [what, words]; said = ''; res.hidden = false;
    res.innerHTML = '<div class="wait"><i></i><i></i></div>'; place();
    try {
      const r = await api('/quick/text', 'POST', { do: what, wish: words });
      if (mine !== turn || my !== n) return;
      said = r.text;
      res.innerHTML = `<div class="said">${esc(said.trim())}</div><div class="acts"><button type="button" class="pill main" data-a="put">Enter: вставити</button><button type="button" class="pill" data-a="again">Ще раз</button><button type="button" class="pill" data-a="copy">Копіювати</button></div>`;
    } catch (e) { if (mine === turn && my === n) res.innerHTML = `<span class="err">${esc(e.message)}</span>`; }
    place();
  }
  const nav = rows(list, (i) => go(d.do[i].id));
  const act = { put: () => paste({ text: said }), again: () => go(...last), copy: async () => { const t = said.trim(); await close(); api('/quick/copy', 'POST', { text: t }).catch((e) => note(e.message)); } };
  card.onclick = (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.a) act[b.dataset.a](); else { nav.set(list().indexOf(b)); go(b.dataset.do); }
  };
  wish.oninput = () => { if (wish.value) list().forEach((b) => b.classList.remove('on')); else nav.set(nav.i); };
  keys = (e) => {
    if (e.key === 'Enter' && wish.value.trim() && !(said && last[1] === wish.value.trim())) { go('own', wish.value.trim()); return true; }
    if (e.key === 'Enter' && said) { act.put(); return true; }
    if (/^[1-9]$/.test(e.key) && !wish.value && d.do[e.key - 1] && some) { nav.set(e.key - 1); go(d.do[e.key - 1].id); return true; }
    if (e.key.startsWith('Arrow') && (e.key === 'ArrowUp' || e.key === 'ArrowDown') && said) { said = ''; res.hidden = true; } // choosing something else
    return some ? nav.key(e) : false;
  };
  place(); wish.focus();
}

/* ---------- 5. files ---------- */
function openFiles(d) {
  if (d.error) return sorry(d.error);
  if (d.job) return follow();
  if (!d.files.length) return sorry('Спершу виділи файли в Провіднику чи на робочому столі');
  const more = d.files.length - 5;
  card.innerHTML = `<div class="box menu files"><div class="names">${d.files.slice(0, 5).map((f) => `<span>${esc(f.name)}</span>`).join('')}${more > 0 ? `<span>ще ${more}</span>` : ''}</div>${d.do.length ? d.do.map((x) => `<button type="button" data-do="${x.id}">${icon(x.icon)}${x.name}</button>`).join('') : '<p class="empty">Такі файли перетворювати не вмію. Можу картинки, відео, звук і PDF.</p>'}</div>`;
  const list = () => [...card.querySelectorAll('[data-do]')];
  const go = async (i) => { const mine = turn; try { await api('/quick/files', 'POST', { do: d.do[i].id }); if (mine === turn) follow(); } catch (e) { if (mine === turn) sorry(e.message); } };
  const nav = rows(list, go);
  card.onclick = (e) => { const b = e.target.closest('[data-do]'); if (b) go(list().indexOf(b)); };
  keys = nav.key;
  place();
}
async function follow() {
  const mine = turn;
  keys = () => false;
  for (;;) {
    let j; try { j = await api('/quick/files'); } catch (e) { return mine === turn && sorry(e.message); }
    if (mine !== turn) return;
    const busy = j.state === 'running', made = j.made?.length;
    const whole = j.do === 'pdf'; // many files, one result
    const list = whole ? [{ name: 'PDF', share: busy ? .5 : 1, out: j.files.at(-1)?.out || '', err: j.error }] : j.files;
    card.innerHTML = `<div class="box files"><div class="list">${list.slice(0, 40).map((f) => `<div class="file ${f.err ? 'bad' : ''}"><div>${f.share < 1 ? '' : icon(f.err ? 'x' : 'check', 16)}<span>${esc(f.out || f.name)}</span></div>${f.err ? `<small>${esc(f.err)}</small>` : f.share < 1 ? `<div class="bar" style="--v:${f.share}"><i></i></div>` : ''}</div>`).join('')}</div>
      <div class="acts" style="padding:4px 8px 6px;margin-top:6px">${busy ? '<button type="button" class="pill" data-a="stop">Зупинити</button>' : `${made ? '<button type="button" class="pill main" data-a="show">Показати в теці</button>' : ''}<button type="button" class="pill" data-a="ok">Готово</button>`}</div></div>`;
    card.onclick = (e) => {
      const a = e.target.closest('[data-a]')?.dataset.a; if (!a) return;
      if (a === 'stop') api('/quick/files/cancel', 'POST').catch(() => {});
      else { close(); if (a === 'show') api('/quick/files/show', 'POST').catch((x) => note(x.message)); }
    };
    place();
    if (!busy) { keys = (e) => e.key === 'Enter' && ($('.acts .main', card) || $('.acts .pill', card)).click() === undefined; return; }
    await new Promise((r) => setTimeout(r, 250));
  }
}

/* ---------- 6. what was copied ---------- */
const CICON = { files: 'file', text: 'type', image: 'image' };
const ago = (t) => { const s = (Date.now() - t) / 1000; return s < 60 ? 'щойно' : s < 3600 ? `${Math.floor(s / 60)} хв` : s < 86400 ? `${Math.floor(s / 3600)} год` : `${Math.floor(s / 86400)} дн`; };
function openClips(d) {
  let items = d.items, nav, seek = 0;
  card.innerHTML = `<div class="box clips"><label class="find">${icon('search')}<input placeholder="Знайти скопійоване" maxlength="200"></label><div class="list"></div><div class="foot"><span>Enter вставити</span><span>Shift+Enter без стилю</span><button type="button" data-a="wipe">Стерти все</button></div></div>`;
  const box = $('.list', card), q = $('input', card), list = () => [...box.querySelectorAll('.clip')];
  const pick = (i, e) => paste({ clip: items[i].id, plain: !!e?.shiftKey });
  const draw = (i = 0) => {
    box.innerHTML = items.length ? items.map((x) => `<div class="clip ${x.pin ? 'pin' : ''}" data-id="${x.id}">${x.thumb ? `<img src="${x.thumb}" alt="">` : icon(CICON[x.kind])}<span>${esc(x.name)}</span><small>${ago(x.at)}</small><b data-a="pin" title="Закріпити">${icon('pin', 15)}</b></div>`).join('')
      : `<p class="empty">${q.value ? 'Такого не копіював' : d.history ? 'Поки порожньо. Скопіюй щось, і воно з’явиться тут.' : 'Історію вимкнено в Налаштуваннях → Клавіші'}</p>`;
    nav = rows(list, pick, Math.max(0, Math.min(i, items.length - 1))); place();
  };
  const load = async (i) => { const my = ++seek, mine = turn; try { const l = await api(`/quick/clips?find=${encodeURIComponent(q.value)}`); if (my === seek && mine === turn) { items = l; draw(i); } } catch (e) { note(e.message); } };
  q.oninput = () => load(0);
  card.onclick = async (e) => {
    const a = e.target.closest('[data-a]')?.dataset.a, id = +e.target.closest('.clip')?.dataset.id, i = items.findIndex((x) => x.id === id);
    if (a === 'wipe') { await api('/quick/clips', 'DELETE').catch(() => {}); load(0); }
    else if (a === 'pin') { await api(`/quick/clips/${id}`, 'PATCH', { pin: !items[i].pin }).catch(() => {}); load(i); }
    else if (i >= 0) pick(i, e);
  };
  keys = (e) => {
    if (e.key === 'Delete' && !q.value && items[nav.i]) { const i = nav.i; api(`/quick/clips/${items[i].id}`, 'DELETE').then(() => load(i), () => {}); return true; }
    return nav.key(e);
  };
  draw(); q.focus();
}

/* ---------- 7. the line over everything ---------- */
const bc = 'BroadcastChannel' in window ? new BroadcastChannel('skynet-quick') : null;
let draft = localStorage.getItem('sk-quick-draft') || '', talk = null, asked = false;
function openAsk() {
  card.innerHTML = `<div class="box ask"><label class="top">${icon('sparkles', 23)}<input maxlength="4000" placeholder="Спитай або попроси щось зробити"></label><div class="count" hidden></div><div class="out" hidden></div></div>`;
  const q = $('input', card), count = $('.count', card); let n = 0;
  q.value = draft;
  const sum = async () => {
    const my = ++n, t = q.value;
    const said = /\d/.test(t) ? (await api('/quick/count', 'POST', { text: t }).catch(() => ({}))).said : '';
    if (my === n && q.isConnected) { count.hidden = !said; count.textContent = said || ''; }
  };
  q.oninput = () => { draft = q.value; localStorage.setItem('sk-quick-draft', draft); sum(); };
  const send = (text) => {
    if (!text.trim()) return;
    if (!bc) return sorry('Чат недоступний');
    draft = ''; localStorage.removeItem('sk-quick-draft'); q.value = ''; count.hidden = true; asked = true;
    talk = { asked: text, msg: { text: '', steps: [], busy: true } }; paintAsk();
    bc.postMessage({ ask: text });
  };
  keys = (e) => { if (e.key === 'Enter' && !e.isComposing) { send(q.value); return true; } return false; };
  card.onclick = async (e) => {
    const b = e.target.closest('[data-a]'); if (!b) return;
    const a = b.dataset.a;
    if (a === 'yes' || a === 'no') bc.postMessage({ allow: a === 'yes' });
    else if (a === 'pick') send(b.textContent);
    else if (a === 'stop') bc.postMessage({ stop: true });
    else if (a === 'chat') { await close(); bc.postMessage({ open: true }); desk('focus_main'); }
    else if (a === 'new') { talk = null; asked = false; bc.postMessage({ fresh: true }); paintAsk(); q.focus(); }
  };
  place(); q.focus(); q.select(); sum();
  if (asked) paintAsk();
  bc?.postMessage({ hello: true });
}
function paintAsk() {
  const out = $('.ask .out', card); if (!out) return;
  const m = asked && talk?.msg; out.hidden = !m; if (!m) return place();
  const s = m.steps || [], small = m.text && !s.length && m.text.trim().length < 18 && !m.busy;
  out.innerHTML = `${s.length ? `<ul class="steps">${s.slice(-6).map((x) => `<li class="${x.ok === undefined ? (m.busy ? 'run' : '') : x.ok ? '' : 'bad'}">${icon(x.ok === undefined ? (m.busy ? 'loader' : 'square') : x.ok ? 'check' : 'x', 15)}${esc(x.label)}</li>`).join('')}</ul>` : ''}
    ${m.text ? `<div class="said ${small ? 'big' : ''}">${esc(m.choice ? m.choice.question : m.text).replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')}</div>` : m.busy && !m.approval && !s.length ? '<div class="wait"><i></i></div>' : ''}
    ${m.choice && !m.busy ? `<div class="acts" style="flex-wrap:wrap">${m.choice.options.map((o) => `<button type="button" class="pill" data-a="pick">${esc(o)}</button>`).join('')}</div>` : ''}
    ${m.approval ? `<div class="allow"><b>Дозволити?</b><div>${esc(m.approval.label)}</div>${m.approval.what ? `<small class="muted">${esc(m.approval.what)}</small>` : ''}<div class="acts"><button type="button" class="pill main" data-a="yes">Дозволити</button><button type="button" class="pill" data-a="no">Ні</button></div></div>` : ''}
    ${m.error ? `<p class="err">${esc(m.error)}</p>` : ''}
    <div class="acts" style="margin-top:10px">${m.busy ? '<button type="button" class="pill" data-a="stop">Стоп</button>' : '<button type="button" class="pill" data-a="new">Нова розмова</button>'}<button type="button" class="pill" data-a="chat">Відкрити в чаті</button></div>`;
  const t = $('.said', out); if (t && m.busy) t.scrollTop = t.scrollHeight;
  place();
}
if (bc) bc.onmessage = ({ data }) => { if (data.state) { talk = data.state; if (data.state.msg?.busy) asked = true; if (mode === 'ask') paintAsk(); } };

/* ---------- 4. the ring ---------- */
let pages = [], page = 0, slots = [], over = -1, sure = -1, late = 0, holding = false, early = null, live = null, asking = 0, turned = 0, lean = 0;
const SIZE = 392, MID = SIZE / 2, R1 = 79, R2 = 186, ARC = 2 * Math.PI * 65, ZOOM = { small: .82, normal: 1, big: 1.22 };
const EMPTY = { sc: ['workflow', 'Сценаріїв тут немає', 'Обрати, які показувати'], my: ['plus', 'Своїх дій ще немає', 'Зробити першу'] };
const MOUSE = { 'mouse:forward': 'Бокова вперед', 'mouse:back': 'Бокова назад', 'mouse:middle': 'Коліщатко' };
let zoom = 1;
const keyName = (k) => MOUSE[k.replace(/:[a-z]+$/, '')] || k.split('+').map((x) => x[0].toUpperCase() + x.slice(1)).join(' + ');
const stepName = (l) => (!l.at ? 'Чекаю черги' : l.name || plain({ type: l.type, label: 'Виконую крок', category: '' }).label);

function openRing(d, held) {
  pages = d.pages; live = d.live; holding = !!held; zoom = ZOOM[d.size] || 1;
  const half = MID * zoom + 8;
  at = [Math.max(half, Math.min(at[0], innerWidth - half)), Math.max(half, Math.min(at[1], innerHeight - half - 58 * zoom))];
  ring.style.left = `${at[0]}px`; ring.style.top = `${at[1]}px`; ring.style.transform = `scale(${zoom})`;
  ring.innerHTML = `<div class="wheel"></div><div class="mid" aria-live="polite"></div>
    <div class="pages">${pages.map((p, i) => `<button type="button" data-page="${i}">${esc(p.name)}</button>`).join('')}</div>`;
  ring.hidden = false;
  turnTo(live ? 1 : 0); // something runs: its page first, so that one press stops it
  clearInterval(asking);
  if (live) { const mine = turn; asking = setInterval(() => watchLive(mine), 500); }
  if (early) { const p = early; early = null; release(...p); }
}
/** The step of the scenario that runs, while the menu is open. */
async function watchLive(mine) {
  const d = await api('/quick/live').catch(() => null);
  if (mine !== turn || mode !== 'ring') return clearInterval(asking);
  if (!d) return;
  live = d.live;
  if (!live) { clearInterval(asking); slots.forEach((s) => { if (s.id.startsWith('sc:')) s.live = false; }); drawWheel(); }
  aim(over);
}
function turnTo(n, way = 0) {
  page = (n + pages.length) % pages.length; slots = pages[page].slots; sure = -1;
  ring.querySelectorAll('[data-page]').forEach((b, i) => b.setAttribute('aria-pressed', i === page));
  drawWheel(way); aim(-1);
}
function drawWheel(way = 0) {
  const w = $('.wheel', ring), n = slots.length;
  w.innerHTML = n ? `<svg viewBox="0 0 ${SIZE} ${SIZE}">${slots.map((s, i) => `<path data-i="${i}" class="${s.live ? 'live' : ''}" style="--i:${i};--c:${esc(s.color || 'var(--p)')}" d="${slice(MID, i, n, R1, R2, 15)}"/>`).join('')}</svg>${slots.map((s, i) => {
    const [x, y] = spot(MID, i, n, (R1 + R2) / 2 + 2);
    return `<div class="slot ${s.live ? 'live' : ''}" style="left:${x}px;top:${y}px;--i:${i};--c:${esc(s.color || 'var(--p)')}">${icon(s.live ? 'square' : s.icon, 26)}<span>${esc(s.live ? 'Стоп' : s.name)}</span></div>`;
  }).join('')}` : `<svg viewBox="0 0 ${SIZE} ${SIZE}"><path class="none" d="${slice(MID, 0, 1, R1, R2, 0)}" fill-rule="evenodd"/></svg>`;
  if (way && !matchMedia('(prefers-reduced-motion: reduce)').matches) w.animate([{ transform: `rotate(${way * 26}deg) scale(.94)`, opacity: .2 }, { transform: 'none', opacity: 1 }], { duration: 240, easing: 'cubic-bezier(.2,.9,.3,1.1)' });
}
function aim(i) {
  over = i;
  ring.querySelectorAll('path[data-i]').forEach((p, n) => { p.classList.toggle('on', n === i && n !== sure); p.classList.toggle('risk', n === sure); });
  ring.querySelectorAll('.slot').forEach((p, n) => p.classList.toggle('on', n === i || n === sure));
  const s = slots[i], ears = slots.filter((x) => x.live && x.id.startsWith('do:')).map((x) => x.name), hint = !slots.length && EMPTY[pages[page].id], mid = $('.mid', ring);
  const steps = live && (!s || s.id === live.id), share = steps ? Math.max(.03, Math.min(1, live.at / (live.total || 1))) : 0;
  mid.style.setProperty('--c', (steps ? live.color : s?.color) || 'var(--p)');
  mid.innerHTML = `${steps ? `<svg viewBox="0 0 138 138"><circle cx="69" cy="69" r="65"/><circle class="v" cx="69" cy="69" r="65" stroke-dasharray="${(ARC * share).toFixed(1)} ${ARC.toFixed(1)}"/></svg>` : ''}${
    sure >= 0 ? '<b>Точно?</b><small>Натисни ще раз</small>'
      : steps ? `<b>${esc(stepName(live))}</b><small>${live.at ? `${live.at} з ${live.total}` : esc(live.name)}</small>`
        : s ? `<b>${esc(s.live ? `${s.name}: стоп` : s.long || s.name)}</b>${s.key ? `<small>${esc(keyName(s.key))}</small>` : s.steps ? `<small>${s.steps} ${s.steps % 10 === 1 && s.steps % 100 !== 11 ? 'крок' : s.steps % 10 > 1 && s.steps % 10 < 5 && (s.steps % 100 < 10 || s.steps % 100 > 20) ? 'кроки' : 'кроків'}</small>` : ''}`
          : hint ? `<button type="button" data-setup="${pages[page].id}">${icon(hint[0], 22)}<b>${hint[1]}</b><small>${hint[2]}</small></button>`
            : ears.length ? `<b>Працює</b><small>${esc(ears.join(', ').toLowerCase())}</small>` : `<b>${esc(pages[page].name)}</b><small>Коліщатко гортає</small>`}`;
}
/** Which slot lies in this direction; the middle and the page buttons are «nothing». */
function slotAt(x, y) {
  const dx = x - at[0], dy = y - at[1], far = Math.hypot(dx, dy);
  if (!slots.length || far < 46 * zoom || (dy > R2 * zoom && far > (R2 + 10) * zoom && Math.abs(dx) < 150 * zoom)) return -1;
  return Math.round((Math.atan2(dx, -dy) * 180 / Math.PI + 360) % 360 / (360 / slots.length)) % slots.length;
}
async function choose(i) {
  if (i < 0) return close();
  const s = slots[i];
  if (s.risky && !s.live && sure !== i) { // deleting, sending, switching off: one press by mistake must not be enough
    sure = i; aim(i); clearTimeout(late);
    const mine = turn; late = setTimeout(() => { if (mine === turn) close(); }, 30000);
    return;
  }
  await close();
  api('/quick/press', 'POST', { do: s.id }).catch((e) => note(e.message));
}
const pageAt = (x, y) => document.elementFromPoint(x, y)?.closest('#ring [data-page]');
addEventListener('pointermove', (e) => {
  if (mode !== 'ring' || ring.hidden) return;
  const i = slotAt(e.clientX, e.clientY); if (i !== over) aim(i);
  const tab = pageAt(e.clientX, e.clientY)?.dataset.page; // with the button held nothing can be clicked: resting on a name turns the page
  if (tab == null || +tab === page || !holding) { clearTimeout(lean); lean = 0; } else lean ||= setTimeout(() => { lean = 0; if (mode === 'ring') turnTo(+tab, +tab > page ? 1 : -1); }, 160);
});
addEventListener('wheel', (e) => {
  if (mode !== 'ring' || ring.hidden || pages.length < 2 || performance.now() - turned < 180) return;
  turned = performance.now(); const way = e.deltaY > 0 ? 1 : -1; turnTo(page + way, way);
}, { passive: true });
ring.addEventListener('click', (e) => {
  if (mode !== 'ring' || holding) return;
  const b = e.target.closest('button');
  if (b?.dataset.page) return turnTo(+b.dataset.page, +b.dataset.page > page ? 1 : -1);
  if (b?.dataset.setup) { bc?.postMessage({ setup: b.dataset.setup }); return close().then(() => desk('focus_main')); }
  if (Math.hypot(e.clientX - at[0], e.clientY - at[1]) <= (R2 + 6) * zoom) choose(slotAt(e.clientX, e.clientY)); else close();
});
/** The side button was let go: do what the cursor points at. */
function release(px, py) {
  if (mode !== 'ring') return;
  if (ring.hidden) { early = [px, py]; return; } // let go before the ring was drawn
  holding = false; clearTimeout(lean); lean = 0;
  const k = devicePixelRatio || 1, x = px / k, y = py / k;
  if (pageAt(x, y) || (!slots.length && Math.hypot(x - at[0], y - at[1]) < R1 * zoom)) return; // it stays open: now everything can be clicked
  choose(slotAt(x, y));
}

/** A mouse button with an action of its own: the core knows which. */
const fire = (on) => { api('/quick/fire', 'POST', { do: on }).catch(() => {}); };
/** Digits pick a slot, arrows and Tab turn the pages. */
addEventListener('keydown', (e) => {
  if (mode !== 'ring' || ring.hidden) return;
  const way = { ArrowRight: 1, ArrowLeft: -1, Tab: e.shiftKey ? -1 : 1 }[e.key];
  if (way) { e.preventDefault(); turnTo(page + way, way); } else if (+e.key >= 1 && +e.key <= slots.length) choose(+e.key - 1);
});

window.SkQuick = { open, release, fire };
api('/quick/settings').then((s) => desk('quick_mouse', { name: s.mouse })).catch(() => {});
