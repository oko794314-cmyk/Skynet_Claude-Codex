// Side panel and island: the frame around every tab.
import { $, $$, icon, store, emit, on, toast, esc, pad, dayKey, calm } from './lib.js';
import { timer, beep } from './timer.js';
import { music } from './music.js';
import { weather } from './weather.js';
import { tasks } from './tasks.js';
import './sound.js';
import { quiet } from './actions.js';
import { openSearch } from '../tabs/search.js';
import { pref, sleeping } from './prefs.js';
import { host } from './host.js';
import { news, loadNews } from './news.js';
import { profile } from './profile.js';
import { session } from './session.js';
import { update, short, check, offer } from './update.js';

// id, name, icon, and (for groups) the sections inside
const MENU = [
  ['home', 'Головна', 'house'], ['chat', 'Чат', 'message-square', []], ['notes', 'Нотатки', 'notebook-text'],
  ['flows', 'Сценарії', 'workflow'], ['plugins', 'Плагіни', 'plug'], null,
  ['day', 'Мій день', 'sun', [['morning', 'Ранок'], ['history', 'Історія дня'], ['week', 'Твій тиждень']]],
  ['pc', 'Комп’ютер', 'monitor', [['apps', 'Програми'], ['modes', 'Режими'], ['tidy', 'Прибрати стіл']]],
  ['soul', 'Для душі', 'sparkles', [['music', 'Музика'], ['capsule', 'Капсула часу']]],
  ['sky', 'Скайнет', 'brain', [['memory', 'Пам’ять'], ['showonce', 'Покажи раз']]],
];
const NAMES = Object.fromEntries(MENU.filter(Boolean).flatMap((m) => [[m[0], m[1]], ...(m[3] || []).map((x) => [x[0], x[1]])]));
NAMES.chat = 'Чат'; NAMES.defense = 'Захист';
NAMES.settings = 'Налаштування'; NAMES.account = 'Акаунт'; NAMES.search = 'Пошук';
let tabs = {}, open = store.get('menu', {}), folded = store.get('folded', false), forced = false, current = '', leave = null;

export const sections = () => MENU.filter(Boolean).map((m) => [m[0], m[1]]);
/** The phone has fewer sections: only those whose tab exists stay in the menu. */
function fit() {
  for (let i = MENU.length - 1; i >= 0; i--) {
    const m = MENU[i]; if (!m || m[0] === 'chat') continue;
    if (m[3]) m[3] = m[3].filter(([id]) => tabs[id]);
    if (m[3] ? !m[3].length : !tabs[m[0]]) MENU.splice(i, 1);
    else if (m[3]?.length === 1) MENU[i] = [...m[3][0], m[2]]; // one section needs no list
  }
  MENU.splice(2, 0, ['defense', NAMES.defense, 'shield']);
  NAMES.pc = 'Мій ПК';
}
/** The menu in the person's order, without what they hid. Home always stays. */
function menu() {
  const hidden = new Set(pref('sideHidden').filter((id) => id !== 'home')), order = pref('sideOrder');
  if (!order.length) return MENU.filter((m, i) => m ? !hidden.has(m[0]) : i > 0);
  const at = (m) => { const i = order.indexOf(m[0]); return i < 0 ? 99 : i; };
  return MENU.filter((m) => m && !hidden.has(m[0])).sort((a, b) => at(a) - at(b));
}

export const tabName = (id = current) => NAMES[id];
export const tabIds = () => Object.keys(NAMES);
export function openTab(id) {
  document.body.classList.remove('drawer');
  if (!tabs[id] || id === current) return;
  leave?.();
  current = id;
  const main = $('#main');
  main.className = `t-${id}`;
  main.innerHTML = '';
  main.scrollTop = 0;
  document.body.classList.remove('scrolled');
  store.set('tab', id);
  document.title = `SkyNet: ${NAMES[id]}`;
  leave = tabs[id].mount(main) || null;
  $$('[data-go]').forEach((b) => b.dataset.go === id && !b.dataset.chat ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'));
  emit('tab', id);
}

/** A tab can ask for more room (editing Home); the person's own choice comes back afterwards. */
export function needRoom(yes) { forced = yes; slide(applyFold); }
function applyFold() {
  const f = folded || forced;
  document.body.classList.toggle('folded', f);
  $('#fold').setAttribute('aria-label', f ? 'Розгорнути панель' : 'Згорнути панель');
  $('#fold').innerHTML = icon(f ? 'panel-left-open' : 'panel-left-close', 19);
  emit('layout');
}
/** The panel changes width; the page jumps to its new place once and slides there, so nothing re-lays out on every frame. */
function slide(change) {
  const main = $('#main'), from = main.getBoundingClientRect().left;
  change();
  const d = from - main.getBoundingClientRect().left;
  if (d && !calm()) main.animate([{ transform: `translateX(${d}px)` }, { transform: 'none' }], { duration: 320, easing: 'cubic-bezier(.2,.8,.2,1)' });
}
export function toggleSide() {
  if (innerWidth <= 760) { document.body.classList.toggle('drawer'); return; }
  folded = !(folded || forced); forced = false; store.set('folded', folded); closeFly(); slide(applyFold);
}

function drawSide() {
  MENU[1][3] = [['chat', '＋ Новий чат', 'new'], ...store.get('chats', []).slice(0, 5).map((c) => ['chat', c.title, c.id])];
  const me = store.get('profile', {}), nick = profile.nick, name = nick ? `@${nick}` : me.name || 'Мій акаунт', mail = session.signed ? session.me?.email : host.real && session.ready ? 'Увійти' : '';
  $('#side').innerHTML = `
  <div class="brand"><img src="mascot.webp" width="36" height="36" alt=""><b>SkyNet</b><button type="button" id="fold" class="round"></button></div>
  <button type="button" class="find" data-go="search">${icon('search', 17)}<span>Знайти</span><kbd>Ctrl K</kbd></button>
  <nav>${menu().map((m) => !m ? '<hr>' : m[3]
    ? `<div class="grp ${open[m[0]] ? 'open' : ''}" data-g="${m[0]}"><button type="button" class="it" aria-expanded="${!!open[m[0]]}" title="${m[1]}">${icon(m[2], 19)}<span>${m[1]}</span>${icon('chevron-right', 16)}</button><div class="sub"><div><b>${m[1]}</b>${m[3].map(([i, n, c]) => `<button type="button" data-go="${i}" ${c ? `data-chat="${esc(c)}"` : ''}>${esc(n)}</button>`).join('')}</div></div></div>`
    : `<button type="button" class="it" data-go="${m[0]}" title="${m[1]}">${icon(m[2], 19)}<span>${m[1]}</span></button>`).join('')}</nav>
  <div class="me"><button type="button" class="who ${news.unread ? 'fresh' : ''}" data-go="account"><i ${me.photo ? `style="background-image:url('${me.photo}')"` : ''}>${me.photo ? '' : esc(name.replace('@', '')[0].toUpperCase())}</i><span><b>${esc(name)}</b>${mail ? `<small>${esc(mail)}</small>` : ''}</span></button><button type="button" class="round upd" id="upd" ${update.latest ? '' : 'hidden'} aria-label="Оновлення ${esc(update.latest)}" title="Оновити до ${esc(short(update.latest))}">${icon('download', 20)}</button><button type="button" class="round" data-go="settings" aria-label="Налаштування">${icon('settings', 20)}</button></div>`;
}

/* ---------- island: one place for time, timer, music and messages ---------- */
let notice = null, pinned = null, noticeAt = 0, shown = '', battery = null, doing = null, unfolded = false;
let elsewhere = null;
/** Who else can show messages: fn(n) returns true when it took one. */
export const handOver = (fn) => { elsewhere = fn; };
/** Message in the island: {icon, text, actions:[{label, run or href}]}. It leaves by itself unless `keep`. */
export function say(n) {
  if ((quiet.on || sleeping()) && !n.always && !n.actions) return;
  emit('say', n);
  if (elsewhere?.(n)) return; // the living island (core/island.js) shows it
  notice = n; shown = '';
  clearTimeout(noticeAt);
  if (!n.keep) noticeAt = setTimeout(() => { notice = null; drawIsle(); }, n.ms || 7000);
  drawIsle();
}
/** Takes back a message that was answered elsewhere. */
export function unsay(n) { emit('unsay', n); if (notice === n) endNotice(); }
/** What the island shows while a tab is in a special state; ordinary messages still come over it. */
export function pin(n) { pinned = n; shown = ''; emit('pin', n); drawIsle(); }
/** What the agent is doing right now, seen on every tab:
    null or {icon, text, detail, steps:[{label, ok}], actions:[{label, run, main, bad}], fresh}.
    `fresh` (a new task or a question) takes the place of a message that would leave by itself anyway. */
export function work(w) {
  doing = w; if (!w) unfolded = false;
  if (w?.fresh && notice && !notice.keep) { clearTimeout(noticeAt); notice = null; }
  emit('work', w); drawIsle();
}
const endNotice = () => { notice = null; shown = ''; drawIsle(); };

const bubble = (inner, cls = '') => `<i class="ib ${cls}">${inner}</i>`;
const lines = (top, under) => `<span class="tx"><b>${top}</b>${under ? `<small>${under}</small>` : ''}</span>`;
const pillOf = (a, i) => `<button type="button" class="pill ${a.bad ? 'bad' : a.main ?? !i ? 'main' : ''}" data-a="${i}">${esc(a.label)}</button>`;

/** The working layer is patched in place: its text changes every second or two and must not make the island jump. */
function drawWork(box) {
  if (box.dataset.kind !== 'work') {
    box.dataset.kind = 'work';
    box.innerHTML = `<div class="wk"><div class="wk-top">${bubble('', 'spin')}${lines('', ' ')}<span class="wk-acts"></span></div><ol class="wk-steps"></ol></div>`;
  }
  shown = 'work';
  const w = doing, put = (el, html) => { if (el.dataset.h !== html) { el.dataset.h = html; el.innerHTML = html; } };
  put($('.ib', box), icon(w.icon || 'sparkles', 17));
  put($('.tx b', box), esc(w.text || 'Працюю'));
  const steps = w.steps || [];
  put($('.tx small', box), esc(w.detail || (steps.length ? `крок ${steps.length}` : '')));
  put($('.wk-acts', box), (w.actions || []).map(pillOf).join(''));
  put($('.wk-steps', box), steps.slice(-8).map((s) => `<li class="${s.ok === undefined ? 'run' : s.ok ? 'ok' : 'bad'}">${icon(s.ok === undefined ? 'loader' : s.ok ? 'check' : 'x', 14, 2.4)}<span>${esc(s.label)}</span></li>`).join(''));
  const open_ = unfolded && steps.length > 0;
  box.classList.toggle('unfolded', open_);
  box.style.width = `${Math.min(460, innerWidth - 24)}px`;
  box.style.height = `${$('.wk-top', box).offsetHeight + (open_ ? $('.wk-steps', box).offsetHeight : 0) + 2}px`;
}

function drawIsle() {
  const box = $('#isle'), now = new Date(), hm = now.toLocaleTimeString('uk', { hour: '2-digit', minute: '2-digit', hour12: pref('hour12'), ...(pref('isleSeconds') ? { second: '2-digit' } : {}) });
  let kind, html;
  if (!notice && doing) return drawWork(box);
  if (box.classList.contains('unfolded')) box.classList.remove('unfolded');
  box.style.height = '';
  const n = notice || pinned;
  if (n) {
    kind = 'say|' + n.text;
    html = `${bubble(icon(n.icon || 'bell', 17))}<span class="grow">${esc(n.text)}</span>${(n.actions || []).map((a, i) => a.href ? `<a class="pill main" href="${esc(a.href)}" target="_blank" rel="noopener" data-a="${i}">${esc(a.label)}</a>` : pillOf(a, i)).join('')}${n.actions ? '' : `<button type="button" class="pill" data-a="x">Гаразд</button>`}`;
  } else if (timer.on) {
    kind = 'timer|' + timer.paused;
    html = `${bubble(icon(timer.paused ? 'pause' : 'timer', 15), 'cd')}<b class="big" data-left>${timer.text()}</b><button type="button" class="pill bad" data-a="stop">Стоп</button>`;
  } else if (music.now?.playing) {
    const m = music.now;
    kind = 'music|' + m.title + (m.cover || '');
    html = `${m.cover ? bubble(`<img src="${esc(m.cover)}" alt="">`) : bubble('<i class="eq"><i></i><i></i><i></i></i>')}<span class="grow">${lines(esc(m.title), esc(m.artist || ''))}</span><button type="button" class="round" data-a="pause" aria-label="Пауза">${icon('pause', 17, 2.2)}</button>`;
  } else {
    const w = weather.now;
    kind = `idle${hm.length}${w?.t}${battery?.level}${battery?.charging}`;
    kind += `${pref('isleWeather')}${pref('isleBattery')}${pref('isleClock')}`;
    html = `${w && !w.sample && pref('isleWeather') ? `<span>${w.t}°</span>` : ''}${battery && pref('isleBattery') ? `<span class="bat${battery.charging ? ' on' : ''}"><i style="--v:${Math.round(battery.level * 100)}%"></i>${Math.round(battery.level * 100)}</span>` : ''}${pref('isleClock') ? `<b class="clock">${hm}</b>` : ''}` || '<b>SkyNet</b>';
  }
  if (kind !== shown) {
    const was = shown.replace(/[^a-z].*$/s, ''), is = kind.replace(/[^a-z].*$/s, '');
    shown = kind;
    box.innerHTML = `<div class="${was === is ? 'same' : ''}">${html}</div>`;
    box.dataset.kind = is;
    const line = $('div', box);
    line.style.minWidth = 0; // its natural width, not the one stretched to the old island
    box.style.width = `${Math.min(Math.max(150, line.offsetWidth + 2), innerWidth - 24)}px`;
    line.style.minWidth = '';
  } else if (timer.on && !n) $('[data-left]', box).textContent = timer.text();
  else if (kind.startsWith('idle')) { const c = $('.clock', box); if (c && c.textContent !== hm) c.textContent = hm; } // only the digits change: a rebuild each second shook the island
  if (timer.on && !n) $('.ib', box)?.style.setProperty('--q', `${(timer.left / (timer.total || 1)) * 100}%`);
}

/* Fly-out lists of the folded panel. Moving the pointer toward an open list must not swap it for a neighbour's. */
let openT = 0, closeT = 0, pinnedFly = false, trail = [];
function closeFly() { clearTimeout(openT); clearTimeout(closeT); pinnedFly = false; $$('.grp.fly').forEach((g) => g.classList.remove('fly')); }
const isRail = () => document.body.classList.contains('folded') && innerWidth > 760;
function openFly(g) {
  closeFly();
  g.classList.add('fly');
  const list = $('.sub', g);
  list.style.top = '-8px';
  const over = g.getBoundingClientRect().top - 8 + list.offsetHeight - (innerHeight - 10);
  if (over > 0) list.style.top = `${-8 - over}px`;
}
/** Is the pointer travelling into this list? (Inside the triangle «where it was → the list's near edge».) */
function aiming(list) {
  const a = trail[0], p = trail[trail.length - 1];
  if (!a || a === p || performance.now() - p.t > 120) return false;
  const r = list.getBoundingClientRect(), x = document.body.classList.contains('side-right') ? r.right : r.left;
  const side = (p1, p2, p3) => (p1.x - p3.x) * (p2.y - p3.y) - (p2.x - p3.x) * (p1.y - p3.y);
  const b = { x, y: r.top - 30 }, c = { x, y: r.bottom + 30 };
  const d = [side(p, a, b), side(p, b, c), side(p, c, a)];
  return !(d.some((v) => v < 0) && d.some((v) => v > 0));
}
function wireGroups() {
  $$('.grp').forEach((g) => {
    const headBtn = $('.it', g);
    headBtn.onclick = () => {
      if (isRail()) { // a click keeps the list open until something is chosen or clicked elsewhere
        if (pinnedFly && g.classList.contains('fly')) closeFly(); else { openFly(g); pinnedFly = true; }
        return;
      }
      if (g.dataset.g === 'chat' && current !== 'chat') { openTab('chat'); open.chat = true; }
      else open[g.dataset.g] = !g.classList.contains('open');
      g.classList.toggle('open', !!open[g.dataset.g]);
      headBtn.setAttribute('aria-expanded', !!open[g.dataset.g]);
      store.set('menu', open);
    };
    g.onpointerenter = (e) => {
      if (e.pointerType !== 'mouse' || !isRail()) return;
      clearTimeout(closeT); clearTimeout(openT);
      if (g.classList.contains('fly') || pinnedFly) return;
      const attempt = () => {
        const other = $('.grp.fly');
        if (other && aiming($('.sub', other))) { openT = setTimeout(attempt, 100); return; }
        openFly(g);
      };
      if ($('.grp.fly')) openT = setTimeout(attempt, 140); else openFly(g);
    };
    g.onpointerleave = (e) => {
      if (e.pointerType !== 'mouse') return;
      clearTimeout(openT);
      if (g.classList.contains('fly') && !pinnedFly) closeT = setTimeout(closeFly, 350);
    };
  });
  $$('#side [data-go]').forEach((b) => { if (b.dataset.go === current && !b.dataset.chat) b.setAttribute('aria-current', 'page'); });
}
const redraw = () => { closeFly(); drawSide(); applyFold(); wireGroups(); };

export const hasTab = (id) => !!tabs?.[id];
export function startShell(list) {
  tabs = list;
  if (host.phone) fit();
  drawSide();
  const bar = document.createElement('div');
  bar.id = 'bar';
  // the phone has only the basics, so all of them fit here and there is no drawer
  bar.innerHTML = [['home', 'Головна', 'house'], ['chat', 'Чат', 'message-square'], ...(host.phone ? [['pc', 'ПК', 'monitor'], ['morning', 'План', 'list-checks']] : []), ['notes', 'Нотатки', 'notebook-text'], ...(host.phone ? [['defense', NAMES.defense, 'shield']] : [])]
    .map(([i, n, c]) => `<button type="button" data-go="${i}">${icon(c, 22)}<span>${n}</span></button>`).join('') + (host.phone ? '' : `<button type="button" id="more">${icon('menu', 22)}<span>Усе</span></button>`);
  document.body.append(bar);
  applyFold();

  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-go]'); if (!b) return;
    closeFly();
    document.body.classList.remove('drawer');
    if (b.dataset.go === 'search') { openSearch(); return; }
    openTab(b.dataset.go);
    if (b.dataset.chat) emit('open-chat', b.dataset.chat);
  });
  // on the panel itself: it is redrawn whenever chats or settings change, and the button must survive that
  $('#side').addEventListener('click', (e) => { if (e.target.closest('#fold')) toggleSide(); if (e.target.closest('#upd')) offer(); });
  on('update', () => { const b = $('#upd'); if (b) { b.hidden = !update.latest; b.title = `Оновити до ${short(update.latest)}`; } });
  on('news', () => $('#side .who')?.classList.toggle('fresh', news.unread));
  loadNews();
  on('host', () => check()); // and again while the app stays open, so a new version shows up the same evening
  setInterval(check, 15 * 60e3);
  addEventListener('focus', () => check()); // the core answers from memory unless ten minutes have passed
  check();
  addEventListener('pointermove', (e) => { trail = [...trail.slice(-3), { x: e.clientX, y: e.clientY, t: performance.now() }]; }, { passive: true });
  if (!host.phone) $('#more').onclick = () => document.body.classList.toggle('drawer');
  $('#main').addEventListener('scroll', () => document.body.classList.toggle('scrolled', $('#main').scrollTop > 40), { passive: true });
  $('#veil').onclick = () => document.body.classList.remove('drawer');

  wireGroups();
  on('chats', redraw); on('profile', redraw);
  let was = ''; on('session', () => { const now = `${session.ready}${session.signed}${session.me?.email}`; if (now !== was) { was = now; redraw(); } });
  on('home-remote', () => { // widgets were arranged on another device
    if (current !== 'home' || $('#main').contains(document.activeElement)) return;
    current = ''; openTab('home');
  }); on('side', () => slide(redraw));
  document.addEventListener('pointerdown', (e) => { if (!e.target.closest('.grp')) closeFly(); });
  addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { closeFly(); document.body.classList.remove('drawer'); }
    if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
    if (e.code === 'KeyK') { e.preventDefault(); openSearch(); }
    if (!pref('hotkeys')) return;
    if (e.code === 'KeyB') { e.preventDefault(); toggleSide(); }
    else if (e.code === 'Comma') { e.preventDefault(); openTab('settings'); }
    else if (/^Digit[1-9]$/.test(e.code)) {
      const id = $$('#side nav > .it, #side nav > .grp > .sub button[data-go]:not([data-chat])').map((b) => b.dataset.go)[+e.code.slice(5) - 1];
      if (id) { e.preventDefault(); openTab(id); }
    }
  });

  $('#isle').onclick = (e) => {
    const a = e.target.closest('[data-a]')?.dataset.a;
    if (shown === 'work') {
      if (a) doing?.actions?.[a]?.run?.();
      else { unfolded = !unfolded; drawIsle(); }
      return;
    }
    if (!a) return;
    if (a === 'stop') timer.stop();
    else if (a === 'pause') music.toggle();
    else { const act = (notice || pinned)?.actions?.[a]; if (notice) endNotice(); act?.run?.(); }
  };
  navigator.getBattery?.().then((b) => { battery = b; b.onlevelchange = b.onchargingchange = drawIsle; drawIsle(); }).catch(() => {});
  on('timer', drawIsle); on('music', drawIsle); on('weather', drawIsle); on('prefs', () => { shown = ''; drawIsle(); });
  on('timer-end', () => say({ icon: 'timer', text: 'Час вийшов', keep: true, actions: [{ label: 'Добре', run: () => {} }, { label: 'Ще 5 хв', run: () => timer.start(300) }] }));
  on('evening', () => say({ icon: 'sun', text: 'Вечір: повернув твої гучність і тепло екрана' }));
  setInterval(() => {
    const d = new Date(), due = tasks.due(`${pad(d.getHours())}:${pad(d.getMinutes())}`, dayKey(d));
    if (!due.length || !pref('reminders')) return;
    if (!quiet.on && !sleeping()) beep();
    emit('due');
    say({ icon: 'bell', text: due.map((t) => t.title).join(', '), keep: true, actions: [
      { label: 'Готово', run: () => due.forEach((t) => tasks.done(t.id, true)) }, { label: 'Ще 10 хв', run: () => due.forEach((t) => tasks.snooze(t)) }] });
  }, 5000);
  addEventListener('resize', () => { shown = ''; drawIsle(); });
  setInterval(drawIsle, 1000);
  document.fonts?.ready.then(() => { shown = ''; drawIsle(); });
  drawIsle();
}
