// A place on the screen: the person marks it and asks. The question goes to the chat of the main window with a photo of the
// place, so the same agent answers, with its model, tools and permissions (v2/tabs/chat.js, look). Reading the text,
// translating in place and watching for changes are single looks by the model of the chat (skynet_core/zone.py).
import { ICONS } from './v2/core/icons.js';
import { wearTint } from './v2/core/tint.js';
import { write } from './v2/core/markdown.js';

const $ = (q, r = document) => r.querySelector(q);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const icon = (n, s = 17) => `<svg class="ic" width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[n] || ''}</svg>`;
const IPC = window.__TAURI__?.core;
const desk = (action, o) => (IPC ? IPC.invoke('desk_window', { action, ...o }).catch(() => {}) : Promise.resolve());
wearTint();

const hash = new URLSearchParams(location.hash.slice(1));
if (hash.get('skapi')) { sessionStorage.setItem('skynet.served', JSON.stringify({ url: hash.get('skapi'), token: hash.get('sktoken') })); history.replaceState(null, '', location.pathname); }
const conf = JSON.parse(sessionStorage.getItem('skynet.served') || '{}');
async function api(path, body) {
  let r;
  try { r = await fetch(conf.url + path, { method: body ? 'POST' : 'GET', headers: { Authorization: `Bearer ${conf.token}`, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) }); }
  catch { throw new Error('Скайнет не відповідає'); }
  const j = await r.json().catch(() => null);
  if (!r.ok) throw new Error(j?.detail?.message || `Помилка ядра ${r.status}`);
  if (j?.ok === false) throw new Error(j.answer);
  return j;
}

const B = document.body, sel = $('#sel'), over = $('#over'), panel = $('#panel'), out = $('#out'), q = $('#q'), chips = $('#chips');
const bc = 'BroadcastChannel' in window ? new BroadcastChannel('skynet-quick') : null;
const JOBS = {
  tell: ['Пояснити', 'sparkles', 'Поясни простими словами, що тут. Якщо це помилка, скажи, як виправити; якщо завдання, розв’яжи.'],
  translate: ['Перекласти', 'languages'], text: ['Текст', 'text'],
  find: ['Схоже', 'search', 'Знайди в інтернеті, що це, і де таке є чи продається: кілька варіантів з цінами й посиланнями. Нічого не купуй.'],
  watch: ['Стежити', 'eye'],
};
let mode = 'ask', r = null, act = null, id = '', shown = false; // r: the place; id: this place's talk; shown: its photo is already in the chat
let turn = 0, silent = 0, free = false, said = '', watching = null; // turn: an answer to an earlier place is dropped

/* ---------- marking the place ---------- */
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
function draw() { sel.hidden = !r; if (r) Object.assign(sel.style, { left: `${r.x}px`, top: `${r.y}px`, width: `${r.w}px`, height: `${r.h}px` }); }
/** Below the place, above it, beside it, or over its lower edge. It grows away from the place, so nothing under the hand jumps. */
function place() {
  const W = innerWidth, H = innerHeight, m = 12, gap = 16, w = Math.min(540, W - 2 * m), below = H - r.y - r.h - gap - m, above = r.y - gap - m;
  const need = Math.min(400, H * .45), s = { left: 'auto', top: 'auto', bottom: 'auto' }, mid = clamp(r.x + r.w / 2 - w / 2, m, W - w - m);
  let high;
  if (below >= need) { s.left = mid; s.top = r.y + r.h + gap; high = below; }
  else if (above >= need) { s.left = mid; s.bottom = H - r.y + gap; high = above; }
  else if (W - r.x - r.w - gap - m >= w || r.x - gap - m >= w) { s.left = W - r.x - r.w - gap - m >= w ? r.x + r.w + gap : r.x - gap - w; if (r.y < H / 2) { s.top = clamp(r.y, m, H - need - m); high = H - s.top - m; } else { s.bottom = clamp(H - r.y - r.h, m, H - need - m); high = H - s.bottom - m; } }
  else { s.left = mid; s.bottom = clamp(H - r.y - r.h + gap, m + 12, H - need); high = H - s.bottom - m; }
  for (const [k, v] of Object.entries(s)) panel.style[k] = typeof v === 'number' ? `${v}px` : v;
  panel.style.maxHeight = `${Math.min(high, 640)}px`;
}
addEventListener('pointerdown', (e) => {
  if (e.button || free || panel.contains(e.target)) return;
  const grip = e.target.dataset?.g, inside = r && !grip && sel.contains(e.target);
  e.preventDefault();
  act = { x: e.clientX, y: e.clientY, was: r && { ...r }, grip, inside, moved: false };
  if (!r) B.classList.add('drag');
});
addEventListener('pointermove', (e) => {
  if (!act) return;
  const dx = e.clientX - act.x, dy = e.clientY - act.y, X = clamp(e.clientX, 0, innerWidth), Y = clamp(e.clientY, 0, innerHeight);
  if (!act.moved && Math.hypot(dx, dy) < 5) return;
  if (!act.moved) { act.moved = true; B.classList.add('drag'); B.classList.remove('pick'); panel.hidden = true; forget(); }
  if (act.inside) r = { ...act.was, x: clamp(act.was.x + dx, 0, innerWidth - act.was.w), y: clamp(act.was.y + dy, 0, innerHeight - act.was.h) };
  else {
    const w = act.was, g = act.grip, ax = !g ? act.x : g.includes('w') ? w.x + w.w : w.x, ay = !g ? act.y : g.includes('n') ? w.y + w.h : w.y;
    r = { x: Math.min(ax, X), y: Math.min(ay, Y), w: Math.abs(X - ax), h: Math.abs(Y - ay) };
  }
  draw();
});
addEventListener('pointerup', () => {
  if (!act) return;
  const a = act; act = null; B.classList.remove('drag');
  if (!a.moved) { if (a.was) return; r = { x: 6, y: 6, w: innerWidth - 12, h: innerHeight - 12 }; } // a click: the whole screen
  else if (r.w < 12 || r.h < 12) { r = a.was; if (!r) { draw(); B.classList.add('pick'); return; } }
  draw(); openPanel();
});

/* ---------- the panel ---------- */
const FIELD = { ask: 'Спитай про це місце', text: 'Спитай про цей текст' };
chips.innerHTML = Object.entries(JOBS).map(([k, [n, i]]) => `<button type="button" data-job="${k}">${icon(i)}${n}</button>`).join('');
$('#send').innerHTML = icon('arrow-up', 20);
function openPanel() {
  B.classList.remove('pick');
  id = Date.now().toString(36) + Math.random().toString(36).slice(2, 5); shown = false;
  q.placeholder = FIELD[mode];
  panel.hidden = false; place(); grow(); q.focus();
  const mine = turn;
  api('/zone/destination').then((d) => {
    if (mine !== turn) return;
    $('#model').textContent = !d.available ? 'Керування комп’ютером вимкнено' : d.blocked ? 'Увімкнено «тільки локально», а модель хмарна' : d.model ? `Відповідає ${d.model.split('/').pop()}, як у чаті` : 'Немає моделі: додай у Налаштуваннях';
  }).catch((e) => { if (mine === turn) $('#model').textContent = e.message; });
  if (mode === 'text') takeText();
}
function grow() { q.style.height = '48px'; q.style.height = `${Math.min(140, Math.max(48, q.scrollHeight))}px`; }
q.oninput = grow;
q.onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); ask(q.value); } };
$('#ask').onsubmit = (e) => { e.preventDefault(); ask(q.value); };
$('#send').onclick = (e) => { e.preventDefault(); ask(q.value); };
chips.onclick = (e) => {
  const k = e.target.closest('button')?.dataset.job; if (!k) return;
  if (k === 'text') takeText(); else if (k === 'translate') translate(); else if (k === 'watch') (watching ? unwatch() : watch(q.value.trim()));
  else ask(JOBS[k][2]);
};
const frame = () => { const k = devicePixelRatio || 1, ox = (window.screenX || 0) * k, oy = (window.screenY || 0) * k; return { left: Math.round(ox + r.x * k), top: Math.round(oy + r.y * k), width: Math.round(r.w * k), height: Math.round(r.h * k), allow_cloud: true }; };
/** The parts of an answer keep their places, so the text under the eyes is not drawn again with every word. */
function paint({ steps = [], state = '', busy = false, text = '', more = '' }) {
  if (!$('.steps', out)) out.innerHTML = '<ul class="steps"></ul><div class="state"></div><div class="text"></div><div class="more"></div>';
  const put = (c, h) => { const el = $(c, out); if (el.dataset.h !== h) { el.dataset.h = h; el.innerHTML = h; } };
  const low = out.scrollHeight - out.scrollTop - out.clientHeight < 30;
  put('.steps', steps.slice(-4).map((s) => `<li class="${s.ok === undefined ? (busy ? 'run' : '') : s.ok ? '' : 'bad'}">${icon(s.ok === undefined ? (busy ? 'loader' : 'square') : s.ok ? 'check' : 'x', 15)}${esc(s.label)}</li>`).join(''));
  $('.state', out).className = `state ${busy ? 'run' : ''}`; put('.state', state && `${icon(busy ? 'loader' : 'info', 16)}<span>${esc(state)}</span>`);
  write($('.text', out), text); put('.more', more);
  out.hidden = false; sel.classList.toggle('look', busy);
  if (busy && low) out.scrollTop = out.scrollHeight;
  if (free) hits();
}
const fail = (e) => paint({ state: e.message });
const pill = (a, n, i, main) => `<button type="button" class="pill ${main ? 'main' : ''}" data-a="${a}">${i ? icon(i, 15) : ''}${esc(n)}</button>`;

/* ---------- a question: the chat answers ---------- */
async function ask(text) {
  text = text.trim() || JOBS.tell[2];
  unwatch(); over.innerHTML = ''; said = '';
  const mine = ++turn;
  q.value = ''; grow(); paint({ state: 'Дивлюсь', busy: true });
  if (!bc) return fail(new Error('Чат недоступний'));
  try {
    const photo = shown ? undefined : await api('/zone/photo', { ...frame(), question: text });
    if (mine !== turn) return;
    shown = true;
    bc.postMessage({ look: { id, text, photo } });
    clearTimeout(silent); silent = setTimeout(() => { if (mine === turn) { shown = false; fail(new Error('Чат не відповідає. Відкрий SkyNet і спробуй ще раз')); } }, 4000);
  } catch (e) { if (mine === turn) fail(e); }
}
if (bc) bc.onmessage = ({ data: { zone: m } }) => {
  if (!m || m.id !== id || panel.hidden) return;
  clearTimeout(silent);
  if (m.wait) return paint({ state: 'Скайнет ще робить інше завдання. Відповім одразу після нього', busy: true, more: pill('stop', 'Зупинити те завдання') });
  said = m.choice ? m.choice.question : m.text || '';
  const a = m.approval;
  const more = a ? `<div class="allow"><b>Дозволити?</b><div>${esc(a.label)}</div>${a.what ? `<small class="muted">${esc(a.what)}</small>` : ''}<div class="acts">${pill('yes', 'Дозволити', '', true)}${pill('no', 'Ні')}</div></div>`
    : m.busy ? pill('stop', 'Стоп', 'square')
      : m.choice ? m.choice.options.map((o) => pill('pick', o)).join('') : `${said ? pill('copy', 'Копіювати', 'copy') : ''}${pill('chat', m.cards ? 'Картинки в чаті' : 'Відкрити в чаті', 'message-square')}`;
  paint({ steps: a ? m.steps.filter((s) => s.ok !== undefined) : m.steps, busy: m.busy && !a, text: said, more, state: m.pay || m.error || (m.stopped ? 'Зупинено' : m.busy && !a && !said && !m.steps?.some((s) => s.ok === undefined) ? m.status || 'Думаю' : '') });
  if (m.busy && m.steps?.length) letGo(); // the agent may open something: it must not end up under this window
};
out.onclick = (e) => {
  const link = e.target.closest('a'); if (link) { e.preventDefault(); api('/system/open-url', { url: link.href }).catch(fail); return letGo(); }
  const b = e.target.closest('[data-a]'), a = b?.dataset.a; if (!a) return;
  if (a === 'yes' || a === 'no') bc.postMessage({ zoneAllow: a === 'yes' });
  else if (a === 'stop') { if (watching) unwatch(); else bc.postMessage({ zoneStop: true }); }
  else if (a === 'pick') ask(b.textContent);
  else if (a === 'copy') copy($('.got', out)?.value ?? said, b);
  else if (a === 'chat') { bc.postMessage({ zoneOpen: true }); close(); desk('focus_main'); }
};
async function copy(text, b) {
  try { await navigator.clipboard.writeText(text); } catch { try { await fetch(`${conf.url}/isle/shot/copy`, { method: 'POST', headers: { Authorization: `Bearer ${conf.token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ text }) }); } catch (e) { return fail(e); } }
  b.innerHTML = `${icon('check', 15)}Скопійовано`;
}

/* ---------- single looks: the text, the translation, watching ---------- */
async function takeText() {
  unwatch(); over.innerHTML = '';
  const mine = ++turn; paint({ state: 'Читаю текст', busy: true });
  try {
    const t = await api('/zone/text', frame()); if (mine !== turn) return;
    sel.classList.remove('look');
    out.innerHTML = `<textarea class="got" aria-label="Текст з екрана" spellcheck="false"></textarea><div class="more"><button type="button" class="pill main" data-a="copy">${icon(t.copied ? 'check' : 'copy', 15)}${t.copied ? 'Скопійовано' : 'Копіювати'}</button></div>`;
    const box = $('.got', out); box.value = t.text;
    box.oninput = () => { $('[data-a=copy]', out).innerHTML = `${icon('copy', 15)}Копіювати`; };
  } catch (e) { if (mine === turn) fail(e); }
}
async function translate() {
  unwatch(); over.innerHTML = '';
  const mine = ++turn; paint({ state: 'Перекладаю', busy: true });
  try {
    const { items } = await api('/zone/translate', frame()); if (mine !== turn) return;
    if (!items.length) return fail(new Error('Тексту тут не видно'));
    for (const t of items) {
      const el = document.createElement('span'), h = t.h * r.h, w = t.w * r.w; el.textContent = t.text;
      Object.assign(el.style, { left: `${t.x * 100}%`, top: `${t.y * 100}%`, width: `${w}px`, minHeight: `${h}px`, fontSize: `${clamp(h * .78, 11, 40)}px` });
      over.append(el);
      for (let f = parseFloat(el.style.fontSize); f > 11 && (el.scrollHeight > h + 3 || el.scrollWidth > w + 1); f -= 1) el.style.fontSize = `${f - 1}px`; // a longer translation gets smaller, not onto its neighbour
    }
    said = items.map((t) => t.text).join('\n');
    paint({ state: 'Переклад стоїть на місці тексту', more: pill('copy', 'Копіювати', 'copy') });
  } catch (e) { if (mine === turn) fail(e); }
}
async function watch(question) {
  over.innerHTML = '';
  const mine = ++turn; q.value = ''; grow(); paint({ state: 'Починаю стежити', busy: true });
  try {
    const s = await api('/zone/live', { ...frame(), question: question || 'Повідом, коли тут щось зміниться, і що саме.', interval: .8 });
    if (mine !== turn) return api('/zone/live/stop', {}).catch(() => {});
    if (s.chat) return paint({ text: s.answer });
  } catch (e) { if (mine === turn) fail(e); return; }
  watching = new AbortController(); chips.querySelector('[data-job=watch]').classList.add('on');
  letGo(); listen(watching);
}
async function listen(mine) {
  let text = '', state = 'Стежу за цим місцем';
  const show = () => { said = text; paint({ state, busy: true, text, more: pill('stop', 'Досить', 'square') }); };
  show();
  while (watching === mine) {
    try {
      const reader = (await fetch(`${conf.url}/zone/live/events`, { headers: { Authorization: `Bearer ${conf.token}` }, signal: mine.signal })).body.pipeThrough(new TextDecoderStream()).getReader();
      for (let buf = ''; ;) {
        const { value, done } = await reader.read(); if (done) break;
        buf += value;
        for (let i; (i = buf.indexOf('\n\n')) >= 0;) {
          const line = buf.slice(0, i); buf = buf.slice(i + 2);
          if (!line.startsWith('data:')) continue;
          const ev = JSON.parse(line.slice(5));
          if (ev.state === 'looking') state = 'Щось змінилось, дивлюсь'; else if (ev.state === 'answer') { text = ev.text; state = 'Стежу за цим місцем'; } else if (ev.state === 'error') state = ev.error;
          else if (ev.state === 'stopped' && watching === mine) { unwatch(); return paint({ state: ev.reason || 'Зупинено', text }); }
          if (watching === mine) show();
        }
      }
    } catch { /* the stream broke: again in a moment */ }
    await new Promise((f) => setTimeout(f, 1200));
  }
}
function unwatch() {
  if (!watching) return;
  watching.abort(); watching = null; chips.querySelector('[data-job=watch]').classList.remove('on'); sel.classList.remove('look');
  api('/zone/live/stop', {}).catch(() => {});
  if ($('.steps', out)) paint({ state: 'Більше не стежу', text: said });
}

/* ---------- the mouse belongs to the programs again, except over the panel ---------- */
function hits() { const b = panel.getBoundingClientRect(), k = devicePixelRatio || 1; desk('zone_hit', { rects: [[b.left, b.top, b.width, b.height].map((v) => Math.round(v * k))] }); }
function letGo() { if (free) return; free = true; B.classList.add('free'); hits(); }
new ResizeObserver(() => { if (free && !panel.hidden) hits(); }).observe(panel);
panel.addEventListener('pointerdown', (e) => { // the panel moves by its lower edge
  if (e.button || !e.target.closest('footer') || e.target.closest('button')) return;
  const b = panel.getBoundingClientRect(), dx = e.clientX - b.left, dy = e.clientY - b.top; e.preventDefault(); panel.setPointerCapture(e.pointerId);
  const mv = (ev) => { const y = clamp(ev.clientY - dy, 8, innerHeight - b.height - 8); Object.assign(panel.style, { left: `${clamp(ev.clientX - dx, 8, innerWidth - b.width - 8)}px`, top: `${y}px`, bottom: 'auto', maxHeight: `${innerHeight - y - 8}px` }); };
  const up = () => { panel.removeEventListener('pointermove', mv); panel.removeEventListener('pointerup', up); if (free) hits(); };
  panel.addEventListener('pointermove', mv); panel.addEventListener('pointerup', up);
});

/* ---------- opening and closing ---------- */
/** What was about the earlier place is over; an answer being written goes on in the chat. */
function forget() { turn += 1; clearTimeout(silent); unwatch(); if (id) bc?.postMessage({ leave: id }); id = ''; said = ''; over.innerHTML = ''; out.innerHTML = ''; out.hidden = true; sel.classList.remove('look'); }
function start() {
  forget(); act = null; r = null; free = false; draw(); panel.hidden = true; q.value = '';
  mode = localStorage.getItem('sk-zone-mode') === 'text' ? 'text' : 'ask';
  $('#hint').innerHTML = `${mode === 'text' ? 'Виділи текст' : 'Виділи місце, про яке спитати'}<small>Клік бере весь екран, Esc закриває</small>`;
  B.className = 'pick';
}
function close() { start(); B.className = ''; return desk('zone_hide'); }
$('#close').onclick = close;
addEventListener('keydown', (e) => { if (e.key !== 'Escape') return; e.preventDefault(); if (over.children.length) { over.innerHTML = ''; out.hidden = true; } else close(); });
addEventListener('contextmenu', (e) => { if (!panel.contains(e.target)) { e.preventDefault(); if (!free) close(); } });
addEventListener('focus', () => { if (panel.hidden && !act) start(); });
addEventListener('storage', (e) => { if (e.key === 'sk-zone-at' && !watching) start(); }); // the key was pressed again
start();
