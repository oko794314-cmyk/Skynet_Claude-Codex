// «Режими»: a big dial. The chosen mode stays until it is switched off.
import { $, $$, icon, esc, store, on, emit, calm, plural, sheet, uid } from '../core/lib.js';
import { btn, mascot } from '../core/page.js';
import { apps } from '../core/apps.js';
import { run, quiet } from '../core/actions.js';
import { SCENES } from '../core/scene.js';
import { levels } from '../core/sound.js';
import { log } from '../core/log.js';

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
    if (!this.active) store.set('before-mode', { volume: levels.get('volume'), warmth: levels.get('warmth') });
    store.set('mode', id);
    run({ kind: 'volume', value: m.volume }, m.name); run({ kind: 'warmth', value: m.warmth }, m.name); run({ kind: 'scene', value: m.scene }, m.name);
    run({ kind: 'quiet', value: m.quiet ? 600 : 0 }, m.name);
    if (m.music) run({ kind: 'music' }, m.name);
    if (m.pause) run({ kind: 'music', value: 'pause' }, m.name);
    if (m.timer) run({ kind: 'timer', value: m.timer }, m.name);
    [...new Set([...(m.apps || []), ...(id === 'own' ? store.get('pins', []) : [])])].forEach((a) => run({ kind: 'app', value: a }, m.name));
    emit('modes');
  },
  leave() { const b = store.get('before-mode', null); store.set('mode', null); quiet.set(0); if (b) { levels.set('volume', b.volume); levels.set('warmth', b.warmth); } log.add('power', 'Вимкнув режим'); emit('modes'); },
};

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
      b.innerHTML = `<form><label class="lab">Гучність<input type="range" name="volume" min="0" max="100" value="${m.volume}" style="--v:${m.volume}%"></label><label class="lab">Тепло екрана<input type="range" name="warmth" min="0" max="100" value="${m.warmth}" style="--v:${m.warmth}%"></label><label class="lab">Фон<select class="field" name="scene">${Object.entries(SCENES).map(([k, s]) => `<option value="${k}" ${k === m.scene ? 'selected' : ''}>${s[0]}</option>`).join('')}</select></label><label class="row"><span>Тиша</span><input type="checkbox" class="tog" name="quiet" ${m.quiet ? 'checked' : ''}></label><label class="row"><span>Увімкнути музику</span><input type="checkbox" class="tog" name="music" ${m.music ? 'checked' : ''}></label><p class="muted">Відкрити програми</p><div class="chips-row">${apps.all().map((a) => `<label class="chip check"><input type="checkbox" name="app" value="${a.id}" ${m.apps?.includes(a.id) ? 'checked' : ''}>${esc(a.n)}</label>`).join('')}</div><button class="btn main">Зберегти</button></form>`;
      b.oninput = (e) => { if (e.target.type === 'range') e.target.style.setProperty('--v', `${e.target.value}%`); };
      $('form', b).onsubmit = (e) => { e.preventDefault(); const f = new FormData(e.target); Object.assign(m, { volume: +f.get('volume'), warmth: +f.get('warmth'), scene: f.get('scene'), quiet: f.has('quiet'), music: f.has('music'), apps: f.getAll('app') }); modes.save(l); close(); draw(); };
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
