// The window over all programs: one press, one small card at the cursor, Enter. What it shows comes from the core
// (skynet_core/quick); a question typed here goes to the main window's chat, so the conversation is the same.
import { ICONS } from './v2/core/icons.js';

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
let slots = [], over = -1, sure = -1, late = 0, holding = false, early = null;
const SIZE = 348, MID = SIZE / 2, R1 = 66, R2 = 168, ZOOM = { small: .82, normal: 1, big: 1.25 };
let zoom = 1;
const keyName = (k) => k.split('+').map((x) => x[0].toUpperCase() + x.slice(1)).join(' + ');
const spot = (deg, r) => [MID + r * Math.sin(deg * Math.PI / 180), MID - r * Math.cos(deg * Math.PI / 180)].map((v) => v.toFixed(1));
function openRing(d, held) {
  slots = d.slots; over = sure = -1; holding = !!held; zoom = ZOOM[d.size] || 1;
  const half = MID * zoom + 6;
  at = [Math.max(half, Math.min(at[0], innerWidth - half)), Math.max(half, Math.min(at[1], innerHeight - half))];
  const w = 360 / slots.length, gap = 1.4;
  ring.style.left = `${at[0]}px`; ring.style.top = `${at[1]}px`; ring.style.transform = `scale(${zoom})`;
  ring.innerHTML = `<svg viewBox="0 0 ${SIZE} ${SIZE}">${slots.map((s, i) => {
    const a = i * w - w / 2 + gap, b = i * w + w / 2 - gap, big = w - 2 * gap > 180 ? 1 : 0;
    return `<path data-i="${i}" class="${s.live ? 'live' : ''}" style="--i:${i}" d="M${spot(a, R1)}L${spot(a, R2)}A${R2} ${R2} 0 ${big} 1 ${spot(b, R2)}L${spot(b, R1)}A${R1} ${R1} 0 ${big} 0 ${spot(a, R1)}Z"/>`;
  }).join('')}</svg>${slots.map((s, i) => { const [x, y] = spot(i * w, (R1 + R2) / 2 + 3); return `<div class="slot ${s.live ? 'live' : ''}" style="left:${x}px;top:${y}px;--i:${i}">${icon(s.live ? 'square' : s.icon, 24)}<span>${esc(s.live ? 'Стоп' : s.name)}</span></div>`; }).join('')}<div class="mid"></div>`;
  ring.hidden = false; aim(-1);
  if (early) { const p = early; early = null; release(...p); }
}
function aim(i) {
  over = i;
  ring.querySelectorAll('svg>path[data-i]').forEach((p, n) => { p.classList.toggle('on', n === i && n !== sure); p.classList.toggle('risk', n === sure); });
  ring.querySelectorAll('.slot').forEach((p, n) => p.classList.toggle('on', n === i || n === sure));
  const s = slots[i], live = slots.filter((x) => x.live).map((x) => x.name);
  $('.mid', ring).innerHTML = sure >= 0 ? '<b>Точно?</b><small>Натисни ще раз</small>'
    : s ? `<b>${esc(s.live ? `${s.name}: стоп` : s.long || s.name)}</b>${s.key ? `<small>${esc(keyName(s.key))}</small>` : ''}`
      : live.length ? `<b>Працює</b><small>${esc(live.join(', ').toLowerCase())}</small>` : '<small>Веди до потрібного</small>';
}
/** Which slot lies in this direction; the middle is «nothing». */
function slotAt(x, y) {
  const dx = x - at[0], dy = y - at[1];
  if (Math.hypot(dx, dy) < 40 * zoom) return -1;
  return Math.round((Math.atan2(dx, -dy) * 180 / Math.PI + 360) % 360 / (360 / slots.length)) % slots.length;
}
async function choose(i) {
  if (i < 0) return close();
  const s = slots[i];
  if (s.risky && sure !== i) { // deleting, sending, switching off: one press by mistake must not be enough
    sure = i; aim(i); clearTimeout(late);
    const mine = turn; late = setTimeout(() => { if (mine === turn) close(); }, 30000);
    return;
  }
  await close();
  api('/quick/press', 'POST', { do: s.id }).catch((e) => note(e.message));
}
addEventListener('pointermove', (e) => { if (mode === 'ring' && !ring.hidden) { const i = slotAt(e.clientX, e.clientY); if (i !== over) aim(i); } });
ring.addEventListener('click', (e) => { if (mode === 'ring' && !holding) choose(slotAt(e.clientX, e.clientY)); });
/** The side button was let go: do what the cursor points at. */
function release(px, py) {
  if (mode !== 'ring') return;
  if (ring.hidden) { early = [px, py]; return; } // let go before the ring was drawn
  holding = false;
  const k = devicePixelRatio || 1;
  choose(slotAt(px / k, py / k));
}

/** A mouse button with an action of its own: the core knows which. */
const fire = (on) => { api('/quick/fire', 'POST', { do: on }).catch(() => {}); };
/** Digits pick a slot too. */
addEventListener('keydown', (e) => { if (mode === 'ring' && !ring.hidden && +e.key >= 1 && +e.key <= slots.length) choose(+e.key - 1); });

window.SkQuick = { open, release, fire };
api('/quick/settings').then((s) => desk('quick_mouse', { name: s.mouse })).catch(() => {});
