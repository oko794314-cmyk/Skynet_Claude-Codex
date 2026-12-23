// Side panel and island: the frame around every tab.
import { $, $$, icon, store, emit, on, toast, esc, pad, dayKey } from './lib.js';
import { timer, beep } from './timer.js';
import { music } from './music.js';
import { weather } from './weather.js';
import { tasks } from './tasks.js';
import './sound.js';
import { quiet } from './actions.js';
import { openSearch } from '../tabs/search.js';

// id, name, icon, and (for groups) the sections inside
const MENU = [
  ['home', 'Головна', 'house'], ['chat', 'Чат', 'message-square', []], ['notes', 'Нотатки', 'notebook-text'],
  ['flows', 'Сценарії', 'workflow'], ['plugins', 'Плагіни', 'plug'], null,
  ['day', 'Мій день', 'sun', [['morning', 'Ранок'], ['history', 'Історія дня'], ['week', 'Твій тиждень'], ['athome', 'Я вдома']]],
  ['pc', 'Комп’ютер', 'monitor', [['apps', 'Програми'], ['modes', 'Режими'], ['tidy', 'Прибрати стіл']]],
  ['soul', 'Для душі', 'sparkles', [['music', 'Музика'], ['candle', 'Свічка'], ['capsule', 'Капсула часу']]],
  ['sky', 'Скайнет', 'brain', [['memory', 'Пам’ять'], ['showonce', 'Покажи раз'], ['lens', 'Лінза']]],
];
const NAMES = Object.fromEntries(MENU.filter(Boolean).flatMap((m) => [[m[0], m[1]], ...(m[3] || []).map((x) => [x[0], x[1]])]));
NAMES.chat = 'Чат';
NAMES.settings = 'Налаштування'; NAMES.account = 'Акаунт'; NAMES.search = 'Пошук';
let tabs = {}, open = store.get('menu', {}), folded = store.get('folded', false), forced = false, current = '', leave = null;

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
}

/** A tab can ask for more room (editing Home); the person's own choice comes back afterwards. */
export function needRoom(yes) { forced = yes; applyFold(); }
function applyFold() {
  const f = folded || forced;
  document.body.classList.toggle('folded', f);
  $('#fold').setAttribute('aria-label', f ? 'Розгорнути панель' : 'Згорнути панель');
  $('#fold').innerHTML = icon(f ? 'panel-left-open' : 'panel-left-close', 19);
  emit('layout');
}

function drawSide() {
  MENU[1][3] = [['chat', '＋ Новий чат', 'new'], ...store.get('chats', []).slice(0, 5).map((c) => ['chat', c.title, c.id])];
  $('#side').innerHTML = `
  <div class="brand"><img src="mascot.webp" width="36" height="36" alt=""><b>SkyNet</b><button type="button" id="fold" class="round"></button></div>
  <button type="button" class="find" data-go="search">${icon('search', 17)}<span>Знайти</span><kbd>Ctrl K</kbd></button>
  <nav>${MENU.map((m) => !m ? '<hr>' : m[3]
    ? `<div class="grp ${open[m[0]] ? 'open' : ''}" data-g="${m[0]}"><button type="button" class="it" aria-expanded="${!!open[m[0]]}" title="${m[1]}">${icon(m[2], 19)}<span>${m[1]}</span>${icon('chevron-right', 16)}</button><div class="sub"><div><b>${m[1]}</b>${m[3].map(([i, n, c]) => `<button type="button" data-go="${i}" ${c ? `data-chat="${esc(c)}"` : ''}>${esc(n)}</button>`).join('')}</div></div></div>`
    : `<button type="button" class="it" data-go="${m[0]}" title="${m[1]}">${icon(m[2], 19)}<span>${m[1]}</span></button>`).join('')}</nav>
  <div class="me"><button type="button" class="who" data-go="account"><i>S</i><span>Svat</span></button><button type="button" class="round" data-go="settings" aria-label="Налаштування">${icon('settings', 20)}</button></div>`;
}

/* ---------- island: one place for time, timer, music and messages ---------- */
let notice = null, pinned = null, noticeAt = 0, shown = '', battery = null;
/** Message in the island: {icon, text, actions:[{label, run or href}]}. It leaves by itself unless `keep`. */
export function say(n) {
  if (quiet.on && !n.always && !n.actions) return;
  notice = n; shown = '';
  clearTimeout(noticeAt);
  if (!n.keep) noticeAt = setTimeout(() => { notice = null; drawIsle(); }, n.ms || 7000);
  drawIsle();
}
/** What the island shows while a tab is in a special state; ordinary messages still come over it. */
export function pin(n) { pinned = n; shown = ''; drawIsle(); }
const endNotice = () => { notice = null; shown = ''; drawIsle(); };

function drawIsle() {
  const box = $('#isle'), now = new Date(), hm = now.toLocaleTimeString('uk', { hour: '2-digit', minute: '2-digit' });
  let kind, html;
  const n = notice || pinned;
  if (n) {
    kind = 'say' + n.text;
    html = `${icon(n.icon || 'bell', 19)}<span class="grow">${esc(n.text)}</span>${(n.actions || []).map((a, i) => a.href ? `<a class="pill main" href="${esc(a.href)}" target="_blank" rel="noopener" data-a="${i}">${esc(a.label)}</a>` : `<button type="button" class="pill ${i ? '' : 'main'}" data-a="${i}">${esc(a.label)}</button>`).join('')}${n.actions ? '' : `<button type="button" class="pill" data-a="x">Гаразд</button>`}`;
  } else if (timer.on) {
    kind = 'timer' + timer.paused;
    html = `${icon('timer', 18)}<span>${timer.paused ? 'Таймер на паузі' : 'Таймер'}</span><b class="big" data-left>${timer.text()}</b><button type="button" class="pill bad" data-a="stop">Стоп</button>`;
  } else if (music.now?.playing) {
    kind = 'music' + music.now.title;
    html = `<i class="eq"><i></i><i></i><i></i></i><span class="grow">${esc(music.now.title)}</span><button type="button" class="round" data-a="pause" aria-label="Пауза">${icon('pause', 18, 2.2)}</button>`;
  } else {
    const w = weather.now;
    kind = `idle${hm}${w?.t}${battery?.level}${battery?.charging}`;
    html = `${w && !w.sample ? `<span>${w.t}°</span>` : ''}${battery ? `<span>${Math.round(battery.level * 100)}%</span>` : ''}<b>${hm}</b>`;
  }
  if (kind !== shown) {
    shown = kind;
    box.innerHTML = `<div>${html}</div>`;
    box.dataset.kind = kind.replace(/[^a-z].*$/s, '');
    const line = $('div', box);
    line.style.minWidth = 0; // its natural width, not the one stretched to the old island
    box.style.width = `${Math.min(Math.max(150, line.offsetWidth + 2), innerWidth - 24)}px`;
    line.style.minWidth = '';
  } else if (timer.on && !n) $('[data-left]', box).textContent = timer.text();
}

const closeFly = () => $$('.grp.fly').forEach((g) => g.classList.remove('fly'));
const isRail = () => document.body.classList.contains('folded') && innerWidth > 760;
function wireGroups() {
  $$('.grp').forEach((g) => {
    const headBtn = $('.it', g);
    headBtn.onclick = () => {
      if (isRail()) { const was = g.classList.contains('fly'); closeFly(); g.classList.toggle('fly', !was); return; }
      if (g.dataset.g === 'chat' && current !== 'chat') { openTab('chat'); open.chat = true; }
      else open[g.dataset.g] = !g.classList.contains('open');
      g.classList.toggle('open', !!open[g.dataset.g]);
      headBtn.setAttribute('aria-expanded', !!open[g.dataset.g]);
      store.set('menu', open);
    };
    let t;
    g.onpointerenter = (e) => { if (e.pointerType === 'mouse' && isRail()) { clearTimeout(t); closeFly(); g.classList.add('fly'); } };
    g.onpointerleave = (e) => { if (e.pointerType === 'mouse') t = setTimeout(() => g.classList.remove('fly'), 180); };
  });
  $$('#side [data-go]').forEach((b) => { if (b.dataset.go === current && !b.dataset.chat) b.setAttribute('aria-current', 'page'); });
}

export const hasTab = (id) => !!tabs?.[id];
export function startShell(list) {
  tabs = list;
  drawSide();
  const bar = document.createElement('div');
  bar.id = 'bar';
  bar.innerHTML = [['home', 'Головна', 'house'], ['chat', 'Чат', 'message-square'], ['notes', 'Нотатки', 'notebook-text']]
    .map(([i, n, c]) => `<button type="button" data-go="${i}">${icon(c, 22)}<span>${n}</span></button>`).join('') + `<button type="button" id="more">${icon('menu', 22)}<span>Усе</span></button>`;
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
  $('#fold').onclick = () => {
    if (innerWidth <= 760) { document.body.classList.remove('drawer'); return; }
    folded = !(folded || forced); forced = false; store.set('folded', folded); closeFly(); applyFold();
  };
  $('#more').onclick = () => document.body.classList.toggle('drawer');
  $('#main').addEventListener('scroll', () => document.body.classList.toggle('scrolled', $('#main').scrollTop > 40), { passive: true });
  $('#veil').onclick = () => document.body.classList.remove('drawer');

  wireGroups();
  on('chats', () => { drawSide(); applyFold(); wireGroups(); });
  document.addEventListener('pointerdown', (e) => { if (!e.target.closest('.grp')) closeFly(); });
  addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { closeFly(); document.body.classList.remove('drawer'); }
    if ((e.ctrlKey || e.metaKey) && e.code === 'KeyK') { e.preventDefault(); openSearch(); }
  });

  $('#isle').onclick = (e) => {
    const a = e.target.closest('[data-a]')?.dataset.a;
    if (!a) return;
    if (a === 'stop') timer.stop();
    else if (a === 'pause') music.toggle();
    else { const act = (notice || pinned)?.actions?.[a]; if (notice) endNotice(); act?.run?.(); }
  };
  navigator.getBattery?.().then((b) => { battery = b; b.onlevelchange = b.onchargingchange = drawIsle; drawIsle(); }).catch(() => {});
  on('timer', drawIsle); on('music', drawIsle); on('weather', drawIsle);
  on('timer-end', () => say({ icon: 'timer', text: 'Час вийшов', keep: true, actions: [{ label: 'Добре', run: () => {} }, { label: 'Ще 5 хв', run: () => timer.start(300) }] }));
  on('evening', () => say({ icon: 'sun', text: 'Вечір: повернув твої гучність і тепло екрана' }));
  setInterval(() => {
    const d = new Date(), due = tasks.due(`${pad(d.getHours())}:${pad(d.getMinutes())}`, dayKey(d));
    if (!due.length) return;
    if (!quiet.on) beep();
    say({ icon: 'bell', text: due.map((t) => t.title).join(', '), keep: true, actions: [
      { label: 'Готово', run: () => due.forEach((t) => tasks.done(t.id, true)) }, { label: 'Ще 10 хв', run: () => due.forEach((t) => tasks.snooze(t)) }] });
  }, 5000);
  addEventListener('resize', () => { shown = ''; drawIsle(); });
  setInterval(drawIsle, 1000);
  document.fonts?.ready.then(() => { shown = ''; drawIsle(); });
  drawIsle();
}
