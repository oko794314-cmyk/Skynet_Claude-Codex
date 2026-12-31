// «Режими»: a big dial. The chosen mode stays until it is switched off.
import { $, $$, icon, esc, store, on, emit, toast, calm, plural, sheet, uid } from '../core/lib.js';
import { btn, mascot } from '../core/page.js';
import { apps } from '../core/apps.js';
import { run, quiet } from '../core/actions.js';
import { SCENES, setScene } from '../core/scene.js';
import { levels } from '../core/sound.js';
import { log } from '../core/log.js';
import { pref, setPref } from '../core/prefs.js';
import { host, api } from '../core/host.js';
import { openTab, say } from '../core/shell.js';
import { music } from '../core/music.js';
import { startMoment } from '../core/player.js';
import { flows, runRemote, runLocal } from './flows.js';

const BASE = [
  { id: 'work', name: 'Робота', icon: 'briefcase', volume: 25, warmth: 10, quiet: true, scene: 'hory', apps: [] },
  { id: 'game', name: 'Гра', icon: 'gamepad-2', volume: 70, warmth: 0, quiet: true, scene: 'dyuny', apps: [] },
  { id: 'chill', name: 'Чіл', icon: 'coffee', volume: 40, warmth: 45, quiet: false, scene: 'more', music: true, apps: [] },
  { id: 'night', name: 'Ніч', icon: 'moon', volume: 10, warmth: 75, quiet: true, scene: 'nich', apps: [] },
  { id: 'study', name: 'Навчання', icon: 'graduation-cap', volume: 15, warmth: 20, quiet: true, scene: 'lis', apps: [], timer: 45 },
  { id: 'film', name: 'Кіно', icon: 'clapperboard', volume: 80, warmth: 35, quiet: true, scene: 'nich', apps: [] },
  { id: 'stream', name: 'Стрім', icon: 'radio', volume: 55, warmth: 0, quiet: true, scene: 'siayvo', apps: [] },
  { id: 'sport', name: 'Спорт', icon: 'dumbbell', volume: 90, warmth: 0, quiet: true, scene: 'dyuny', music: true, apps: [], timer: 30 },
  { id: 'read', name: 'Читання', icon: 'book-open', volume: 10, warmth: 60, quiet: true, scene: 'snih', apps: [] },
  { id: 'call', name: 'Дзвінок', icon: 'phone', volume: 60, warmth: 10, quiet: true, scene: 'more', apps: [], pause: true },
  { id: 'own', name: 'Своя', icon: 'sparkles', volume: 50, warmth: 20, quiet: false, scene: 'siayvo', apps: [] },
];
/** What a mode can do besides its name and icon; the agent reads this to know what it may set. */
export const MODE_FIELDS = {
  volume: { name: 'Гучність', type: 'number', min: 0, max: 100 },
  music: { name: 'Увімкнути музику', type: 'bool' },
  pause: { name: 'Зупинити музику', type: 'bool' },
  song: { name: 'Що саме ввімкнути', type: 'text' },
  warmth: { name: 'Тепло екрана', type: 'number', min: 0, max: 100 },
  scene: { name: 'Фон', type: 'text', values: Object.keys(SCENES) },
  accent: { name: 'Колір кнопок', type: 'text', values: ['', '#f0b486', '#a9cf9a', '#8fe0c2', '#a9cbea', '#c3b1f2', '#f0a3b8', '#f2d36b'] },
  dots: { name: 'Зірки й сніг', type: 'text', values: ['', 'on', 'off'] },
  motion: { name: 'Анімації', type: 'text', values: ['', 'full', 'less', 'off'] },
  quiet: { name: 'Тиша', type: 'bool' },
  quietFor: { name: 'Тиша, хвилин', type: 'number', min: 0, max: 600 },
  apps: { name: 'Програми', type: 'list' },
  sites: { name: 'Сайти', type: 'list' },
  keys: { name: 'Клавіші', type: 'text' },
  scenario: { name: 'Сценарій (id)', type: 'text' },
  phrase: { name: 'Сказати вголос', type: 'text' },
  timer: { name: 'Таймер, хвилин', type: 'number', min: 0, max: 600 },
  tab: { name: 'Відкрити вкладку', type: 'text', values: ['', 'home', 'chat', 'notes', 'flows', 'morning', 'music'] },
  at: { name: 'Вмикати о (ГГ:ХХ)', type: 'text' },
  days: { name: 'Дні, 1 це понеділок', type: 'list' },
};
const DAYS = ['пн', 'вт', 'ср', 'чт', 'пт', 'сб', 'нд'];
const TABS_ = [['', 'Нічого'], ['home', 'Головну'], ['chat', 'Чат'], ['notes', 'Нотатки'], ['flows', 'Сценарії'], ['morning', 'Ранок'], ['music', 'Музику']];
const PICK = ['sparkles', 'star', 'heart', 'rocket', 'brain', 'headphones', 'book-open', 'coffee', 'gamepad-2', 'sprout'];
const SAY = { work: 'йду працювати', game: 'йду грати', chill: 'відпочиваю', night: 'на добраніч', own: 'мій режим', study: 'вчитися', film: 'дивимось кіно', stream: 'починаю стрім', sport: 'тренування', read: 'почитаю', call: 'у мене дзвінок' };
export const modes = {
  /** Saved modes plus the ready ones that appeared later. */
  all() {
    const mine = store.get('modes', null);
    return mine ? [...mine, ...BASE.filter((b) => !mine.some((m) => m.id === b.id))] : BASE;
  },
  save: (l) => { store.set('modes', l); emit('modes'); },
  get active() { return store.get('mode', null); },
  enter(id) {
    const m = this.all().find((x) => x.id === id); if (!m) return;
    if (!this.active) store.set('before-mode', { volume: levels.get('volume'), warmth: levels.get('warmth'), accent: pref('accent'), dots: pref('dots'), motion: pref('motion') });
    const was = store.get('before-mode', {});
    store.set('mode', id);
    run({ kind: 'volume', value: m.volume }, m.name); run({ kind: 'warmth', value: m.warmth }, m.name);
    setPref('accent', m.accent || was.accent || ''); // before the scene, so that the scene paints over it correctly
    run({ kind: 'scene', value: m.scene }, m.name);
    run({ kind: 'quiet', value: m.quiet ? m.quietFor || 600 : 0 }, m.name);
    // the look: what this mode does not choose goes back to the person's own
    setPref('dots', m.dots ? m.dots === 'on' : was.dots ?? true);
    setPref('motion', m.motion || was.motion || 'full');
    if ((m.song || m.music) && !music.now?.playing) {
      const start = () => (!host.real ? run({ kind: 'music' }, m.name) : (m.song ? api('/music/play', 'POST', { query: m.song }) : startMoment('mode', m.name)).catch((e) => toast(e.message)));
      // a song the person named for this mode is their own order; «якусь музику» is asked about first, unless they allowed it
      if (m.song || pref('musicSelf')) start(); else say({ icon: 'music', text: `Увімкнути музику для режиму «${m.name}»?`, ms: 12000, actions: [{ label: 'Увімкни', run: start }, { label: 'Не треба', run: () => {} }] });
    }
    if (m.pause) run({ kind: 'music', value: 'pause' }, m.name);
    if (m.timer) run({ kind: 'timer', value: m.timer }, m.name);
    (m.sites || []).forEach((u) => run({ kind: 'url', value: /^https?:/.test(u) ? u : `https://${u}` }, m.name));
    if (m.keys) run({ kind: 'keys', value: m.keys }, m.name);
    if (m.phrase) run({ kind: 'speak', value: m.phrase }, m.name);
    const sc = m.scenario && flows.all().find((x) => String(x.id) === m.scenario);
    if (sc) (host.real ? runRemote : runLocal)(sc)?.catch?.((e) => toast(e.message));
    if (m.tab) openTab(m.tab);
    [...new Set([...(m.apps || []), ...(id === 'own' ? store.get('pins', []) : [])])].forEach((a) => run({ kind: 'app', value: a }, m.name));
    emit('shape', { icon: 'mode', label: `Режим «${m.name}»` });
    emit('modes');
  },
  leave() { const b = store.get('before-mode', null); store.set('mode', null); quiet.set(0); if (b) { levels.set('volume', b.volume); levels.set('warmth', b.warmth); if ('accent' in b) { setPref('accent', b.accent); setScene({}); setPref('dots', b.dots); setPref('motion', b.motion); } } log.add('power', 'Вимкнув режим'); emit('shape', { icon: 'power', label: 'Режим вимкнено' }); emit('modes'); },
};

/** A mode that has its own time switches itself on, once that day. */
function onTime() {
  const d = new Date(), hm = d.toTimeString().slice(0, 5), day = (d.getDay() + 6) % 7 + 1, today = d.toDateString();
  const done = store.get('mode-ran', {});
  const m = modes.all().find((x) => x.at === hm && (!x.days?.length || x.days.map(Number).includes(day)) && done[x.id] !== today);
  if (!m) return;
  store.set('mode-ran', { ...done, [m.id]: today });
  if (modes.active !== m.id) { modes.enter(m.id); toast(`Увімкнув режим «${m.name}»`, { label: 'Вимкнути', run: () => modes.leave() }); }
}
setInterval(onTime, 15e3);

// the dial: ten places around the circle (the five modes twice), so it turns without ever jumping
const STEP = 36, C = 500, R = 480, IN = 320;
const pt = (r, a) => `${(C + r * Math.sin(a * Math.PI / 180)).toFixed(1)},${(C - r * Math.cos(a * Math.PI / 180)).toFixed(1)}`;
const wedge = (a, b) => `M${pt(R - 34, a)}A${R - 34},${R - 34} 0 0 1 ${pt(R - 34, b)}L${pt(IN + 14, b)}A${IN + 14},${IN + 14} 0 0 0 ${pt(IN + 14, a)}Z`;
const mod = (n, m) => ((n % m) + m) % m;

export const modesTab = { mount(main) {
  const n = () => modes.all().length;
  let pos = Math.max(0, modes.all().findIndex((m) => m.id === modes.active));
  if (!modes.active) pos = 1;
  const cur = () => modes.all()[mod(pos, n())];
  main.innerHTML = `<div class="page dialpage"><header class="mh"><h1></h1><div><p></p><div class="chips-row"></div></div></header><div class="facts"></div>
    <div class="dial" tabindex="0" role="slider" aria-label="Режим"><svg viewBox="0 0 1000 430" aria-hidden="true">
      <circle cx="${C}" cy="${C}" r="${R}" class="disc"/><circle cx="${C}" cy="${C}" r="${IN}" class="hole"/>
      <path d="${wedge(-16, 16)}" class="sel"/>
      <g class="wheel">${Array.from({ length: 72 }, (_, i) => `<line x1="${C}" y1="${C - R + 8}" x2="${C}" y2="${C - R + (i % 6 ? 20 : 28)}" transform="rotate(${i * 5} ${C} ${C})" class="tick"/>`).join('')}
      ${Array.from({ length: 10 }, (_, j) => `<g class="slot" data-j="${j}" transform="rotate(${j * STEP} ${C} ${C})"><path d="${wedge(-15, 15)}" class="hit"/><g class="ico" transform="translate(${C - 16} ${C - R + 62})"></g><text x="${C}" y="${C - R + 124}"></text><circle cx="${C}" cy="${C - R + 142}" r="5" class="live"/></g>`).join('')}</g>
      <path d="M${C - 13},0h26l-13,18z" class="mark"/></svg>${mascot(190)}</div></div>`;
  const wheel = $('.wheel', main), dial = $('.dial', main);
  function draw() {
    const m = cur(), act = modes.active === m.id, page = $('.page', main);
    page.classList.toggle('night', m.id === 'night');
    $('h1', main).textContent = m.name;
    $('.mh p', main).innerHTML = `Крути коліщатко або скажи «${SAY[m.id] || m.name.toLowerCase()}».<br>Комп’ютер сам підлаштується.`;
    $('.mh .chips-row', main).innerHTML = btn(act ? 'Вимкнути' : 'Увімкнути', act ? 'power' : 'play', 'data-m="on"', !act) + [['edit', 'sliders-horizontal', 'Налаштувати режим'], ['new', 'plus', 'Новий режим']].map(([k, i, t]) => `<button type="button" class="round edge" data-m="${k}" aria-label="${t}" title="${t}">${icon(i, 20)}</button>`).join('');
    const names = apps.all().filter((a) => m.apps?.includes(a.id)).map((a) => a.n);
    $('.facts', main).innerHTML = [
      [m.quiet ? 'bell-off' : 'bell', m.quiet ? 'Тиша' : 'Усе чутно', m.quiet ? 'Не відволікаю' : 'Сповіщення приходять'],
      ['volume-2', `Звук ${m.volume}`, m.music ? 'і музика' : 'гучність комп’ютера'],
      ['sun', m.warmth > 40 ? 'Тепле світло' : 'Ясне світло', `тепло екрана ${m.warmth}`],
      ['app-window', names.length ? `${names.length} ${plural(names.length, 'програма', 'програми', 'програм')}` : 'Без програм', names.join(', ') || 'додай у «Налаштувати»'],
      ...(m.at ? [['timer', `О ${m.at}`, m.days?.length ? m.days.map((n) => DAYS[n - 1]).join(' ') : 'щодня']] : []),
    ].map(([i, t, s], k) => `<div style="--i:${k}">${icon(i, 24)}<b>${t}</b><small>${esc(s)}</small></div>`).join('');
    wheel.style.transform = `rotate(${-pos * STEP}deg)`;
    $$('.slot', main).forEach((g) => {
      const d = mod(+g.dataset.j - pos + 5, 10) - 5, it = modes.all()[mod(pos + d, n())];
      if (g.dataset.id !== `${it.id}${it.icon}${it.name}`) {
        g.dataset.id = `${it.id}${it.icon}${it.name}`;
        $('.ico', g).innerHTML = icon(it.icon, 32);
        $('text', g).textContent = it.name;
      }
      g.classList.toggle('on', d === 0);
      g.classList.toggle('active', modes.active === it.id);
    });
    dial.setAttribute('aria-valuetext', m.name);
  }
  const go = (d) => { if (d) { pos += d; draw(); } };
  main.onclick = (e) => {
    const s = e.target.closest('.slot');
    if (s) { if (!dragged) go(mod(+s.dataset.j - pos + 5, 10) - 5); return; }
    const b = e.target.closest('[data-m]'); if (!b) return;
    if (b.dataset.m === 'on') { const m = cur(); if (modes.active === m.id) modes.leave(); else modes.enter(m.id); draw(); }
    else if (b.dataset.m === 'new') create(); else edit();
  };
  function create() {
    sheet('Новий режим', (b, close) => {
      let ic = PICK[0];
      b.innerHTML = `<form><input class="field" name="n" maxlength="14" required aria-label="Назва режиму" placeholder="Назва, напр. Малювання"><div class="chips-row">${PICK.map((p) => `<button type="button" class="chip" data-ic="${p}" aria-pressed="${p === ic}" aria-label="${p}">${icon(p, 20)}</button>`).join('')}</div><button class="btn main">Створити</button></form>`;
      $('form', b).onclick = (e) => { const c = e.target.closest('[data-ic]'); if (!c) return; ic = c.dataset.ic; $$('[data-ic]', b).forEach((x) => x.setAttribute('aria-pressed', x === c)); };
      $('form', b).onsubmit = (e) => {
        e.preventDefault();
        const name = e.target.n.value.trim(); if (!name) return;
        const l = [...modes.all(), { id: `m${uid()}`, name, icon: ic, volume: 40, warmth: 20, quiet: false, scene: 'hory', apps: [] }];
        modes.save(l); pos = l.length - 1; close(); draw(); edit();
      };
    });
  }
  function edit() {
    const l = modes.all(), m = l[mod(pos, l.length)];
    sheet(`Режим «${m.name}»`, (b, close) => {
      const range = (name, v) => `<input type="range" name="${name}" min="0" max="100" value="${v}" style="--v:${v}%">`;
      const select = (name, v, list) => `<select class="field" name="${name}">${list.map(([k, n]) => `<option value="${esc(k)}" ${String(k) === String(v ?? '') ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select>`;
      const text = (name, v, hint) => `<input class="field" name="${name}" value="${esc(v || '')}" placeholder="${esc(hint)}">`;
      const lab = (ic, title, control) => `<label class="lab"><span>${icon(ic, 17)}${title}</span>${control}</label>`;
      const tog = (ic, title, name, on_) => `<label class="row"><span>${icon(ic, 17)}${title}</span><input type="checkbox" class="tog" name="${name}" ${on_ ? 'checked' : ''}></label>`;
      const group = (ic, title, body, open) => `<details class="mgroup" ${open ? 'open' : ''}><summary>${icon(ic, 19)}<b>${title}</b>${icon('chevron-down', 17)}</summary><div>${body}</div></details>`;
      b.innerHTML = `<form class="mode-edit">
        ${group('volume-2', 'Звук', lab('volume-2', 'Гучність', range('volume', m.volume)) + tog('music', 'Увімкнути музику', 'music', m.music) + tog('pause', 'Зупинити те, що грає', 'pause', m.pause) + lab('search', 'Що саме ввімкнути', text('song', m.song, 'Напр. lofi для навчання')), true)}
        ${group('monitor', 'Екран і вигляд', lab('sun', 'Тепло екрана', range('warmth', m.warmth)) + lab('image', 'Фон', select('scene', m.scene, Object.entries(SCENES).map(([k, x]) => [k, x[0]]))) + lab('palette', 'Колір кнопок', select('accent', m.accent, MODE_FIELDS.accent.values.map((c, i) => [c, ['За фоном', 'Персиковий', 'Зелений', 'М’ятний', 'Блакитний', 'Бузковий', 'Рожевий', 'Жовтий'][i]]))) + lab('sparkles', 'Зірки й сніг', select('dots', m.dots, [['', 'Як завжди'], ['on', 'Увімкнути'], ['off', 'Прибрати']])) + lab('wand-sparkles', 'Анімації', select('motion', m.motion, [['', 'Як завжди'], ['full', 'Всі'], ['less', 'Менше'], ['off', 'Без']])))}
        ${group('bell-off', 'Тиша', tog('bell-off', 'Не турбувати', 'quiet', m.quiet) + lab('hourglass', 'Як довго', select('quietFor', m.quietFor || 600, [[30, '30 хвилин'], [60, '1 година'], [120, '2 години'], [600, 'Поки режим увімкнений']])))}
        ${group('rocket', 'Що запустити', `<p class="muted">Програми</p><div class="chips-row">${apps.all().map((a) => `<label class="chip check"><input type="checkbox" name="app" value="${a.id}" ${m.apps?.includes(a.id) ? 'checked' : ''}>${esc(a.n)}</label>`).join('') || '<span class="muted">Додай програми на вкладці «Програми»</span>'}</div>`
          + lab('globe', 'Сайти, по одному в рядку', `<textarea class="field" name="sites" rows="2" placeholder="youtube.com">${esc((m.sites || []).join('\n'))}</textarea>`) + lab('workflow', 'Сценарій', select('scenario', m.scenario, [['', 'Без сценарію'], ...flows.all().map((x) => [String(x.id), x.name])])) + lab('keyboard', 'Натиснути клавіші', text('keys', m.keys, 'Напр. win+d')) + lab('message-square', 'Сказати вголос', text('phrase', m.phrase, 'Напр. Гарної роботи')) + lab('timer', 'Таймер, хвилин', `<input class="field" type="number" name="timer" min="0" max="600" value="${m.timer || ''}" placeholder="0">`) + lab('layout', 'Відкрити вкладку', select('tab', m.tab, TABS_)))}
        ${group('calendar-days', 'Вмикати самому', lab('timer', 'О котрій', `<input class="field" type="time" name="at" value="${m.at || ''}">`) + `<div class="chips-row">${DAYS.map((d, i) => `<label class="chip check"><input type="checkbox" name="day" value="${i + 1}" ${m.days?.map(Number).includes(i + 1) ? 'checked' : ''}>${d}</label>`).join('')}</div><p class="muted">Спрацює, поки Скайнет відкритий. Без днів означає щодня.</p>`)}
        <button class="btn main">Зберегти</button></form>`;
      b.oninput = (e) => { if (e.target.type === 'range') e.target.style.setProperty('--v', `${e.target.value}%`); };
      $('form', b).onsubmit = (e) => {
        e.preventDefault();
        const f = new FormData(e.target), t = (k) => String(f.get(k) || '').trim();
        Object.assign(m, { volume: +f.get('volume'), warmth: +f.get('warmth'), scene: t('scene'), accent: t('accent'), dots: t('dots'), motion: t('motion'), quiet: f.has('quiet'), quietFor: +f.get('quietFor'), music: f.has('music'), pause: f.has('pause'), song: t('song'), apps: f.getAll('app'), sites: t('sites').split(/\s+/).filter(Boolean), keys: t('keys'), scenario: t('scenario'), phrase: t('phrase'), timer: +f.get('timer') || 0, tab: t('tab'), at: t('at'), days: f.getAll('day').map(Number) });
        modes.save(l); close(); draw();
      };
    });
  }
  let acc = 0, last = 0, dragged = false, x0 = null;
  const onWheel = (e) => { if (!e.target.closest('.dial')) return; e.preventDefault(); acc += e.deltaY || e.deltaX; if (Math.abs(acc) > 40 && e.timeStamp - last > 120) { go(Math.sign(acc)); acc = 0; last = e.timeStamp; } };
  main.addEventListener('wheel', onWheel, { passive: false });
  dial.onkeydown = (e) => { if (e.key.startsWith('Arrow')) { e.preventDefault(); go(e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 1); } };
  dial.onpointerdown = (e) => { x0 = e.clientX; dragged = false; };
  const up = (e) => { if (x0 === null) return; const d = e.clientX - x0; x0 = null; if (Math.abs(d) > 40) { dragged = true; go(-Math.sign(d) * Math.max(1, Math.round(Math.abs(d) / 220))); setTimeout(() => { dragged = false; }); } };
  addEventListener('pointerup', up);
  draw();
  const off = on('apps', draw);
  // the agent can switch a mode on while this tab is open: turn the dial to it, the short way
  let seen = modes.active;
  const offMode = on('modes', () => {
    const now = modes.active;
    if (now && now !== seen) { const k = n(), i = modes.all().findIndex((m) => m.id === now); if (i >= 0) pos += mod(i - mod(pos, k) + Math.floor(k / 2), k) - Math.floor(k / 2); }
    seen = now; draw();
  });
  return () => { off(); offMode(); removeEventListener('pointerup', up); main.removeEventListener('wheel', onWheel); main.onclick = null; };
} };
