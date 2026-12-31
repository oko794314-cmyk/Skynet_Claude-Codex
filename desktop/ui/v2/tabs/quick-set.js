// Settings of what works over any program, in four parts: which key or mouse button does what, the round menu,
// how scenarios behave on their buttons, and the person's own small actions.
import { icon, esc, toast, sheet, emit, on as hear, plural, uid, calm, $, $$ } from '../core/lib.js';
import { choose, glide } from '../core/page.js';
import { host, api, post } from '../core/host.js';
import { openTab } from '../core/shell.js';
import { apps } from '../core/apps.js';
import { plain } from '../core/blocks.js';
import { SOUNDS, playSound } from '../core/jingle.js';
import { MOVES, movesNow, petMove } from '../core/pet.js';
import { slice, spot } from '../../ring.js';

const NAMES = { ctrl: 'Ctrl', alt: 'Alt', shift: 'Shift', win: 'Win', space: 'Пробіл', left: '←', right: '→', up: '↑', down: '↓', multiply: 'Num *', add: 'Num +', subtract: 'Num -', divide: 'Num /', decimal: 'Num .' };
const BUTTONS = { forward: 'Бокова вперед', back: 'Бокова назад', middle: 'Коліщатко' };
const HOW = { hold: 'затиснути', click: 'клік' };
/** «ctrl+alt+w» -> [Ctrl, Alt, W]; «mouse:back:hold» -> [Бокова назад, затиснути]. */
const parts = (on) => (on.startsWith('mouse:') ? [BUTTONS[on.split(':')[1]], HOW[on.split(':')[2]]] : on.split('+').map((k) => NAMES[k] || (/^num\d$/.test(k) ? `Num ${k[3]}` : k[0].toUpperCase() + k.slice(1))));
const CODES = { Space: 'space', Enter: 'enter', Tab: 'tab', Escape: 'esc', Backspace: 'backspace', Delete: 'delete', Insert: 'insert', Home: 'home', End: 'end', PageUp: 'pageup', PageDown: 'pagedown', ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down', Pause: 'pause', ScrollLock: 'scrolllock', PrintScreen: 'printscreen', NumpadMultiply: 'multiply', NumpadAdd: 'add', NumpadSubtract: 'subtract', NumpadDecimal: 'decimal', NumpadDivide: 'divide', Backquote: '`', Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']', Backslash: '\\', Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Slash: '/' };
const codeName = (c) => CODES[c] || (/^Key[A-Z]$/.test(c) ? c[3].toLowerCase() : /^Digit\d$/.test(c) ? c[5] : /^Numpad\d$/.test(c) ? `num${c[6]}` : /^F\d+$/.test(c) ? c.toLowerCase() : '');
const alone = (k) => /^f\d+$/.test(k) || ['pause', 'scrolllock', 'insert'].includes(k);

const COLORS = ['#f0b486', '#bba0dc', '#9fcf9b', '#8fc1e3', '#f29a9a', '#ead27a'];
const PICTURES = 'workflow star zap flame heart rocket briefcase laptop code terminal gamepad-2 crosshair trophy shield headphones music mic volume-2 radio film clapperboard camera image palette moon sun coffee leaf home clock timer calendar message-square send mail bell globe link folder file-text clipboard notebook-text book-open graduation-cap calculator keyboard mouse monitor smartphone bot brain sparkles wand-sparkles dices lock power dumbbell'.split(' ');
/** kind -> [name, icon, field's name, placeholder, an example to start from, the name it gets] */
const KINDS = {
  open: ['Відкрити', 'app-window', 'Програма, сайт або тека', 'Discord, youtube.com, C:\\Ігри', 'youtube.com', 'YouTube'],
  type: ['Надрукувати', 'type', 'Текст', 'Його вставить, де стоїть курсор', 'Дякую, гляну ввечері', 'Швидка відповідь'],
  keys: ['Натиснути', 'keyboard', 'Комбінація', '', 'ctrl+shift+m', 'Мут у Discord'],
  agent: ['Сказати агенту', 'sparkles', 'Що зробити', 'Знайди, що нового в CS2', 'Що сьогодні за погода?', 'Погода'],
  sound: ['Звук', 'volume-2', 'Який звук', '', 'drum', 'Барабани'],
  pet: ['Рух пета', 'bot', 'Що зробить', '', 'dance', 'Танцюй'],
};
const NOTE = { open: 'Запустить одним натисканням', type: 'Вставить готову фразу', keys: 'Клавіші для іншої програми', agent: 'Одразу піде в чат', sound: 'Твій файл або готовий', pet: 'Танець, помахати, свято' };
const said = (d) => (d.kind === 'sound' ? SOUNDS[d.value] || 'Свій файл' : d.kind === 'pet' ? MOVES[d.value]?.[0] : d.kind === 'keys' ? parts(d.value).join(' + ') : d.value);
const stepName = (n) => n.name || plain({ type: n.type, label: 'Крок' }).label;

/* In a browser there is no core: the board still answers, nothing is registered. */
const DO = [['ring', 'Меню', 'circle-dot', 'Меню швидких дій'], ['zone', 'Зона', 'scan', 'Виділити місце на екрані й спитати'], ['words', 'Текст з екрана', 'text', 'Виділити місце й забрати з нього текст'], ['captions', 'Субтитри', 'captions', 'Живі субтитри'], ['dictate', 'Диктувати', 'mic', 'Диктувати в будь-яке вікно'], ['record', 'Запис', 'circle-stop', 'Записати розмову з підсумком'], ['ask', 'Спитати', 'sparkles', 'Рядок поверх усього'], ['text', 'Текст', 'type', 'Переписати виділений текст'], ['clips', 'Копії', 'copy', 'Усе, що копіював'], ['silent', 'Тиша', 'volume-x', 'Вимкнути звук'], ['app', 'SkyNet', 'app-window', 'Показати чи сховати SkyNet'], ['pause', 'Пауза', 'pause', 'Музика: пауза'], ['next', 'Далі', 'skip-forward', 'Музика: наступна'], ['louder', 'Гучніше', 'volume-2', 'Гучніше'], ['quieter', 'Тихіше', 'volume-1', 'Тихіше'], ['layout', 'Розкладка', 'languages', 'Виправити «ghbdsn» на «привіт»'], ['save', 'У нотатки', 'notebook-text', 'Виділений текст у нотатки'], ['read', 'Вголос', 'headphones', 'Прочитати виділене вголос'], ['top', 'Поверх', 'pin', 'Закріпити вікно поверх усіх'], ['boss', 'Сховати', 'eye-off', 'Згорнути все й поставити музику на паузу'], ['focus', 'Фокус', 'timer', 'Таймер на 25 хвилин']]
  .map(([id, name, ic, long]) => ({ id, name, icon: ic, long }));
let sample = null, sampleFlows = {}, sampleOrder = { sc: [], my: [] };
const demo = () => (sample ||= { binds: [['mouse:forward:hold', 'ring'], ['mouse:back:hold', 'zone'], ['mouse:middle:hold', 'my:m1'], ['ctrl+alt+q', 'ring'], ['ctrl+alt+z', 'zone'], ['ctrl+alt+c', 'captions'], ['ctrl+alt+d', 'dictate'], ['ctrl+alt+r', 'record'], ['ctrl+alt+space', 'ask'], ['ctrl+alt+w', 'text'], ['ctrl+alt+v', 'clips'], ['f9', 'my:m2']].map(([on, d]) => ({ on, do: d })),
  mine: [['m1', 'Мут у Discord', 'mic', 4, 'keys', 'ctrl+shift+m'], ['m2', 'Барабани', 'music', 5, 'sound', 'drum'], ['m3', 'Швидка відповідь', 'send', 3, 'type', 'Дякую, гляну ввечері'], ['m4', 'Танцюй', 'bot', 1, 'pet', 'dance']].map(([id, name, ic, c, kind, value]) => ({ id, name, icon: ic, color: COLORS[c], kind, value, menu: true, pet: false })),
  do: DO, history: true, keep: false, hold: 170, games: false, size: 'normal', slots: DO.slice(1, 9).map((d) => ({ ...d, id: `do:${d.id}` })) });
const paged = (x) => {
  const of = (p, all) => { const o = sampleOrder[p], at = (d) => { const i = o.indexOf(`${p}:${d.id}`); return i < 0 ? 8 : i; }; return all.filter((d) => d.menu && d.enabled !== false).sort((a, b) => at(a) - at(b)).slice(0, 8).map((d) => ({ ...d, id: `${p}:${d.id}` })); };
  return { ...x, pages: [{ id: 'do', slots: x.slots }, { id: 'sc', slots: of('sc', x.flows) }, { id: 'my', slots: of('my', x.mine) }] };
};
const shape = (list) => paged({ ...structuredClone(demo()), flows: list().map((f, i) => ({ id: String(f.id), name: f.name, icon: 'workflow', color: COLORS[(i + 1) % 6], menu: true, twice: true, show: true, sure: false, risky: false, live: false, enabled: f.enabled !== false, steps: (f.nodes || []).filter((n) => !['start', 'hotkey', 'comment'].includes(n.type)).map((n) => ({ name: n.name || '', type: n.type })), ...sampleFlows[f.id] })) });
const get = (list) => (host.real ? api('/quick/settings') : shape(list));
const put = async (change, list) => {
  if (host.real) return api('/quick/settings', 'PUT', change);
  const { flows = {}, pages = {}, ...rest } = change;
  Object.assign(sampleOrder, pages);
  if (pages.sc) for (const f of list()) sampleFlows[f.id] = { ...sampleFlows[f.id], menu: pages.sc.includes(`sc:${f.id}`) };
  if (pages.my) demo().mine.forEach((d) => { d.menu = pages.my.includes(`my:${d.id}`); });
  for (const [id, f] of Object.entries(flows)) sampleFlows[id] = { ...sampleFlows[id], ...f };
  Object.assign(demo(), rest);
  if (rest.ring) sample.slots = (rest.ring.length ? rest.ring : DO.slice(1, 9).map((d) => `do:${d.id}`)).map((id) => ({ ...DO.find((x) => `do:${x.id}` === id), id })).filter((x) => x.name);
  return shape(list);
};
const quiet = (on) => (host.real ? api(`/quick/pause/${on}`, 'POST').catch(() => {}) : null);
const named = (s) => (id) => s.do.find((x) => x.id === id) || s.flows.map((f) => ({ ...f, id: `sc:${f.id}`, long: f.name })).find((x) => x.id === id) || s.mine.map((d) => ({ ...d, id: `my:${d.id}`, long: d.name })).find((x) => x.id === id) || { id, name: 'Уже видалено', long: 'Уже видалено', icon: 'x' };
const tellBinds = (s) => emit('binds', s.binds.map((b) => ({ on: b.on, name: named(s)(b.do).name })));
/** For the picture of the whole keyboard on another page. */
export const loadBinds = async (flows) => { try { tellBinds(await get(flows)); } catch { /* the board shows its own keys */ } };

/** Asks for a key or a mouse button. Resolves with «ctrl+alt+w» / «mouse:back:hold», or null. `taken(on)` says who has it. */
function capture(title, taken, { send = false } = {}) { // send: keys to press for the person, so anything goes and the mouse does not
  return new Promise((res) => {
    let on = '', out = null, bad = '';
    quiet(true);
    const again = setInterval(() => quiet(true), 20000); // the core lets the old keys back after 30 s by itself
    sheet(title, (b, close) => {
      const d = b.closest('dialog');
      const draw = (held = '') => {
        const mouse = on.startsWith('mouse:'), who = on && !bad ? taken(on) : '';
        b.innerHTML = `<div class="cap ${on ? 'got' : ''}" data-pad aria-live="polite">${on || held ? (on ? parts(on).slice(0, mouse ? 1 : 9) : parts(held)).map((p) => `<kbd>${esc(p)}</kbd>`).join('') : `<span>${icon('mouse', 30, 1.5)}${icon('keyboard', 34, 1.5)}</span><b>Натисни будь-що</b><small>${send ? 'Комбінацію, яку розуміє та програма' : 'Комбінацію, F-клавішу, бокову кнопку миші чи коліщатко'}</small>`}</div>
          ${mouse ? `<div class="seg" aria-label="Як натискати">${Object.entries({ hold: 'Затиснути', click: 'Клікнути' }).map(([k, n]) => `<button type="button" data-how="${k}" aria-pressed="${on.endsWith(k)}">${n}</button>`).join('')}</div><p class="muted">${on.endsWith('hold') ? 'Звичайний короткий клік працюватиме, як і раніше.' : 'Звичайний клік цієї кнопки в програмах більше не спрацює.'}</p>` : ''}
          ${bad ? `<p class="err">${bad}</p>` : who ? `<p class="muted">Зараз тут «${esc(who)}». Заміню.</p>` : ''}
          <div class="cap-do"><button type="button" class="btn main" data-ok ${on && !bad ? '' : 'disabled'}>${who ? 'Замінити' : 'Готово'}</button></div>`;
      };
      const stop = (e) => { e.preventDefault(); e.stopImmediatePropagation(); };
      const key = (e) => {
        const mods = [e.ctrlKey && 'ctrl', e.altKey && 'alt', e.shiftKey && 'shift', e.metaKey && 'win'].filter(Boolean);
        if (!mods.length && ['Escape', 'Tab', 'Enter', 'Space'].includes(e.code)) return; // the dialog itself needs these
        stop(e);
        if (e.repeat) return;
        const k = codeName(e.code);
        if (!k) { if (!on) draw(mods.join('+')); return; }
        on = [...mods, k].join('+');
        bad = send || mods.some((m) => m !== 'shift') || alone(k) ? '' : 'Сама ця клавіша потрібна, щоб друкувати. Додай Ctrl, Alt чи Win';
        draw();
      };
      const up = (e) => { if (!on) { stop(e); draw(); } };
      const mouse = (e) => {
        const name = { 1: 'middle', 3: 'back', 4: 'forward' }[e.button];
        if (!name || send) return;
        stop(e);
        if (e.type === 'mousedown') { on = `mouse:${name}:${on.endsWith('click') ? 'click' : 'hold'}`; bad = ''; draw(); }
      };
      const all = [['keydown', key], ['keyup', up], ['mousedown', mouse], ['mouseup', mouse], ['auxclick', mouse]];
      all.forEach(([n, f]) => addEventListener(n, f, true));
      b.onclick = (e) => {
        const x = e.target.closest('button'); if (!x) return;
        if (x.dataset.how) { on = on.replace(/[a-z]+$/, x.dataset.how); draw(); } else if ('ok' in x.dataset) { out = on; close(); }
      };
      d.addEventListener('close', () => { all.forEach(([n, f]) => removeEventListener(n, f, true)); clearInterval(again); if (!out || send) quiet(false); res(out); });
      draw();
    });
  });
}

const MOUSE = `<svg class="mo-pic" viewBox="0 0 150 230" aria-hidden="true">
  <rect class="body" x="22" y="8" width="112" height="212" rx="56"/><path class="line" d="M78 8v74M24 82h108"/>
  <rect class="hot" data-of="middle" x="69" y="32" width="18" height="38" rx="9"/>
  <rect class="hot" data-of="forward" x="13" y="88" width="17" height="36" rx="8"/><rect class="hot" data-of="back" x="13" y="129" width="17" height="36" rx="8"/></svg>`;

const VIEWS = [['binds', 'Кнопки'], ['menu', 'Меню'], ['flows', 'Сценарії'], ['mine', 'Свої дії']];
let view = 'binds', pickF = '', pickM = ''; // the same place after another section was looked at

export function quickBoard(box, { flows }) {
  const want = sessionStorage.getItem('sk-quick'); if (want) { view = want; sessionStorage.removeItem('sk-quick'); }
  let s = null, more = false, watch = 0, live = null, spots = new Map();
  const what = (id) => named(s)(id);
  const have = (x) => { s = x; draw(); tellBinds(s); };
  /** One change after another: a click may come while the name typed before it is still being saved. A function gets the newest state. */
  let line = Promise.resolve();
  const save = (change) => (line = line.then(() => put(typeof change === 'function' ? change() : change, flows)));
  const set = async (change) => { const p = save(change).then(have); line = p.catch(() => {}); try { await p; return true; } catch (e) { toast(e.message); return false; } };
  const bare = () => s.binds.map(({ on, do: d }) => ({ on, do: d }));
  const bind = (on, id) => set({ binds: [...bare().filter((b) => b.on !== on), ...(id ? [{ on, do: id }] : [])] });
  const row = (name, hint, ctl, ic) => `<div class="set">${ic ? `<i class="mk">${icon(ic, 19)}</i>` : ''}<span><b>${name}</b>${hint ? `<small>${hint}</small>` : ''}</span><div class="ctl">${ctl}</div></div>`;
  const sw = (key, on, name, off) => `<label class="sw"><input type="checkbox" data-q="${key}" aria-label="${name}" ${on ? 'checked' : ''} ${off ? 'disabled' : ''}><i></i></label>`;
  const seg = (key, now, of) => `<div class="seg">${of.map(([v, n]) => `<button type="button" data-seg="${key}" data-v="${v}" aria-pressed="${String(now) === String(v)}">${n}</button>`).join('')}</div>`;
  const cap = (b) => `<button type="button" class="cap-key ${b.busy ? 'busy' : ''}" data-drop="${esc(b.on)}" aria-label="Прибрати ${esc(parts(b.on).join(' '))}">${b.on.startsWith('mouse:') ? icon('mouse', 15) : ''}${parts(b.on).map((p) => `<kbd>${esc(p)}</kbd>`).join('')}${icon('x', 13)}</button>`;
  const tile = (x, size = 20, cls = '') => `<i class="mk ${cls}" style="--c:${esc(x.color || 'var(--p)')}">${icon(x.icon, size)}</i>`;

  /* ---------- 1. buttons ---------- */
  function binds() {
    const of = (on) => s.binds.find((b) => b.on === on);
    const side = (k) => `<div class="mo-b" data-of="${k}"><b>${BUTTONS[k]}</b>${['hold', 'click'].map((h) => { const b = of(`mouse:${k}:${h}`), w = b && what(b.do); return `<button type="button" data-on="mouse:${k}:${h}" class="${b ? 'on' : ''}"><small>${h === 'hold' ? 'Затиснути' : 'Клік'}</small><span ${w?.color ? `style="--p:${esc(w.color)}"` : ''}>${w ? `${icon(w.icon, 17)}${esc(w.name)}` : 'як завжди'}</span></button>`; }).join('')}</div>`;
    const used = [...new Set([...s.do.map((x) => x.id), ...s.binds.map((b) => b.do)])].map((id) => [what(id), s.binds.filter((b) => b.do === id)]);
    const line = ([x, list]) => `<div class="set act">${tile(x, 19)}<span><b>${esc(x.long || x.name)}</b>${list.some((b) => b.busy) ? '<small class="err">Комбінацію тримає інша програма, обери іншу</small>' : ''}</span><div class="ctl">${list.map(cap).join('')}<button type="button" class="round" data-give="${esc(x.id)}" aria-label="Призначити кнопку: ${esc(x.long || x.name)}">${icon('plus', 19)}</button></div></div>`;
    const rest = used.filter(([, l]) => !l.length);
    return `<div class="mo">${MOUSE}<div class="mo-bs">${['forward', 'back', 'middle'].map(side).join('')}</div></div>
      <div class="qacts">${used.filter(([, l]) => l.length).map(line).join('')}${more ? rest.map(line).join('') : ''}</div>
      <div class="acts-do">${rest.length ? `<button type="button" class="btn" data-more aria-expanded="${more}">${more ? 'Згорнути' : `Ще ${rest.length} без кнопки`}</button>` : ''}<button type="button" class="btn" data-reset>${icon('rotate-ccw', 17)}Як було</button></div>
      <h3>Миша</h3>${row('Скільки тримати кнопку миші', 'Коротший клік лишається звичайним', seg('hold', s.hold, [[110, 'Мить'], [170, 'Звично'], [280, 'Довше']]), 'timer')}
      ${row('Кнопки миші в іграх', 'І над будь-яким повноекранним вікном', sw('games', s.games, 'Кнопки миші в іграх'), 'gamepad-2')}
      <h3>Скопійоване</h3>${row('Пам’ятати скопійоване', 'Паролі з менеджерів паролів, ключі й номери карток не записую', sw('history', s.history, 'Пам’ятати скопійоване'), 'copy')}
      ${row('І після перезапуску', 'Лежить на цьому комп’ютері зашифрованим', sw('keep', s.keep, 'Пам’ятати після перезапуску'), 'lock')}`;
  }

  /* ---------- 2. the menu, three pages the way they open ---------- */
  const PAGES = { do: ['Дії', 'Перша сторінка'], sc: ['Сценарії', 'Запускаються звідси'], my: ['Моє', 'Твої власні дії'] };
  const page = (p) => s.pages.find((x) => x.id === p).slots;
  const arrange = (p, ids) => set(p === 'do' ? { ring: ids } : { pages: { [p]: ids } });
  function wheel(p) {
    const slots = page(p), n = slots.length;
    if (!n) return `<button type="button" class="rnone" data-add="${p}">${icon('plus', 26)}<b>Додати</b></button>`;
    return `<div class="ri" data-page="${p}"><svg viewBox="0 0 260 260" aria-hidden="true">${slots.map((x, i) => `<path data-at="${i}" style="--i:${i};--c:${esc(x.color || 'var(--p)')}" d="${slice(130, i, n, 52, 122, 11)}"/>`).join('')}</svg>
      ${slots.map((x, i) => { const [l, t] = spot(130, i, n, 86), in_ = `${icon(x.icon, 20)}<span>${esc(x.name)}</span>`, at = `style="left:${(l / 2.6).toFixed(2)}%;top:${(t / 2.6).toFixed(2)}%;--c:${esc(x.color || 'var(--p)')}"`; const [a, b] = spot(130, i + Math.min(.35, 28 * n / 360), n, 119); /* the corner of its slice, away from the name */ return `<button type="button" data-at="${i}" ${at} aria-label="${esc(x.name)}: змінити">${in_}</button>${p === 'do' && n < 2 ? '' : `<button type="button" class="rx" data-rx="${i}" style="left:${(a / 2.6).toFixed(2)}%;top:${(b / 2.6).toFixed(2)}%" aria-label="Прибрати з меню: ${esc(x.name)}">${icon('x', 13, 2.6)}</button>`}`; }).join('')}
      ${n < 8 ? `<button type="button" class="mid" data-add="${p}" aria-label="Додати в меню">${icon('plus', 24)}</button>` : `<span class="mid full">8 з 8</span>`}</div>`;
  }
  function menu() {
    return `<p class="muted">Плюс посередині додає, хрестик прибирає, а перетягнути можна на будь-яке місце. Сам сценарій чи дія при цьому не видаляється.</p>
      <div class="rpages">${Object.entries(PAGES).map(([p, [name, hint]]) => `<div class="rpage"><b>${name}</b><small>${hint}</small>${wheel(p)}</div>`).join('')}</div>
      ${row('Розмір меню', '', seg('size', s.size, [['small', 'Мале'], ['normal', 'Звичне'], ['big', 'Велике']]), 'circle-dot')}`;
  }

  /* ---------- 3 and 4: a list on the left, the chosen one on the right ---------- */
  const keysOf = (id) => s.binds.filter((b) => b.do === id);
  const badge = (id) => keysOf(id).slice(0, 1).map((b) => `<em>${b.on.startsWith('mouse:') ? icon('mouse', 14) : ''}${esc(b.on.startsWith('mouse:') ? parts(b.on)[0] : parts(b.on).join(' '))}</em>`).join('');
  const item = (x, id, on, hint) => `<button type="button" class="qi" data-pick="${esc(x.id)}" aria-pressed="${on}" ${x.enabled === false ? 'data-off' : ''}>${tile(x, 21)}<span><b>${esc(x.name)}</b><small>${esc(hint)}</small></span>${badge(id)}</button>`;
  const looks = (x) => `<div class="qlook"><button type="button" class="qpic" data-pic style="--c:${esc(x.color)}" aria-label="Змінити значок">${icon(x.icon, 30)}<i>${icon('pencil', 13)}</i></button><div>`;
  const dots = (x) => `<div class="qdots" role="group" aria-label="Колір">${COLORS.map((c, i) => `<button type="button" data-color="${c}" style="--c:${c}" aria-label="Колір ${i + 1}" aria-pressed="${x.color === c}"></button>`).join('')}</div></div></div>`;
  const button = (id) => row('Кнопка', '', `${keysOf(id).map(cap).join('')}<button type="button" class="${keysOf(id).length ? 'round' : 'btn small'}" data-give="${esc(id)}" aria-label="Призначити кнопку">${icon('plus', 18)}${keysOf(id).length ? '' : 'Призначити'}</button>`);
  const crowd = (p, x) => x.menu && x.enabled !== false && !page(p).some((y) => y.id === `${p}:${x.id}`);

  function flowsView() {
    if (!s.flows.length) return `<div class="qnone">${icon('workflow', 34, 1.5)}<b>Сценаріїв ще немає</b><p class="muted">Збери перший, і він стане на кнопку.</p><button type="button" class="btn main" data-go-flows>${icon('plus', 18)}До сценаріїв</button></div>`;
    const x = s.flows.find((f) => f.id === pickF) || s.flows[0]; pickF = x.id;
    return `<div class="qtwo"><div class="qlist">${s.flows.map((f) => item(f, `sc:${f.id}`, f === x, `${f.steps.length} ${plural(f.steps.length, 'крок', 'кроки', 'кроків')}${f.live ? ', працює' : f.enabled ? '' : ', вимкнений'}`)).join('')}</div>
      <div class="qcard" style="--c:${esc(x.color)}">${looks(x)}<h2>${esc(x.name)}</h2>${dots(x)}
      <ol class="qsteps">${x.steps.slice(0, 6).map((n) => `<li>${esc(stepName(n))}</li>`).join('')}${x.steps.length > 6 ? `<li class="muted">і ще ${x.steps.length - 6}</li>` : ''}</ol>
      <div>${button(`sc:${x.id}`)}
      ${row('У меню', crowd('sc', x) ? '<span class="err">Там лише 8 місць, цей не вліз</span>' : 'На сторінці «Сценарії»', sw('f:menu', x.menu, 'У меню'))}
      ${row('Ще раз зупиняє', 'Та сама кнопка', sw('f:twice', x.twice, 'Ще раз зупиняє'))}
      ${row('Показувати хід', 'Кроки в острівці', sw('f:show', x.show, 'Показувати хід'))}
      ${row('Перепитати', x.risky ? 'Він може вимкнути ПК, видалити чи надіслати, тому питаю завжди' : 'Щоб не запустити випадково', sw('f:sure', x.sure || x.risky, 'Перепитати', x.risky))}</div>
      <div class="qgo"><button type="button" class="btn main" data-try="sc:${esc(x.id)}">${icon(x.live ? 'square' : 'play', 17)}${x.live ? 'Зупинити' : 'Спробувати'}</button><button type="button" class="btn" data-go-flows>${icon('pencil', 17)}Кроки</button></div>
      <div class="qrun" ${x.live ? '' : 'hidden'}><i></i><span></span></div></div></div>`;
  }

  function value(x) {
    const k = KINDS[x.kind], f = (inner) => `<label class="lab">${k[2]}${inner}</label>`;
    if (x.kind === 'pet') return f(`<select class="field" data-val>${Object.entries(movesNow(x.value)).map(([id, m]) => `<option value="${id}" ${id === x.value ? 'selected' : ''}>${m[0]}</option>`).join('')}</select>`);
    if (x.kind === 'sound') return f(`<select class="field" data-val>${x.value.startsWith('file:') ? `<option value="${esc(x.value)}" selected>Свій файл</option>` : ''}${Object.entries(SOUNDS).map(([id, n]) => `<option value="${id}" ${id === x.value ? 'selected' : ''}>${n}</option>`).join('')}</select>`) + `<button type="button" class="btn small" data-file>${icon('upload', 17)}Свій звук з файлу</button>`;
    if (x.kind === 'keys') return `<div class="lab">${k[2]}<button type="button" class="field qkeys" data-keys>${parts(x.value).map((p) => `<kbd>${esc(p)}</kbd>`).join('')}<span>${icon('pencil', 15)}</span></button></div>`;
    if (x.kind === 'type') return f(`<textarea class="field" rows="3" maxlength="4000" data-val placeholder="${esc(k[3])}">${esc(x.value)}</textarea>`);
    return f(`<input class="field" maxlength="${x.kind === 'open' ? 400 : 1000}" data-val value="${esc(x.value)}" placeholder="${esc(k[3])}" ${x.kind === 'open' ? 'list="q-apps"' : ''}>`) + (x.kind === 'open' ? `<datalist id="q-apps">${apps.all().map((a) => `<option value="${esc(a.n)}">`).join('')}</datalist>` : '');
  }
  function mineView() {
    const kinds = (now) => Object.entries(KINDS).map(([id, k]) => `<button type="button" class="chip" data-kind="${id}" aria-pressed="${id === now}">${icon(k[1], 17)}${k[0]}</button>`).join('');
    if (!s.mine.length) return `<div class="qnone">${icon('wand-sparkles', 34, 1.5)}<b>Зроби свою кнопку</b><p class="muted">Відкрити гру, вставити фразу, увімкнути звук. Обери, що вона робитиме.</p>${tiles()}</div>`;
    const x = s.mine.find((d) => d.id === pickM) || s.mine[0]; pickM = x.id;
    return `<div class="qtwo"><div class="qlist">${s.mine.map((d) => item(d, `my:${d.id}`, d === x, `${KINDS[d.kind][0]}: ${said(d)}`)).join('')}<button type="button" class="qi add" data-new>${icon('plus', 21)}<span><b>Нова дія</b></span></button></div>
      <div class="qcard" style="--c:${esc(x.color)}">${looks(x)}<input class="field qname" maxlength="40" data-name aria-label="Назва" value="${esc(x.name)}">${dots(x)}
      <div class="qkinds" role="group" aria-label="Що робить">${kinds(x.kind)}</div>${value(x)}
      <div>${button(`my:${x.id}`)}
      ${row('У меню', crowd('my', x) ? '<span class="err">Там лише 8 місць, ця не влізла</span>' : 'На сторінці «Моє»', sw('m:menu', x.menu, 'У меню'))}
      ${x.kind === 'pet' ? '' : row('І пет реагує', 'Зрадіє, коли натиснеш', sw('m:pet', x.pet, 'І пет реагує'))}</div>
      <div class="qgo"><button type="button" class="btn main" data-try="my:${esc(x.id)}">${icon('play', 17)}Спробувати</button><button type="button" class="round" data-del aria-label="Видалити «${esc(x.name)}»">${icon('trash-2', 19)}</button></div></div></div>`;
  }
  const tiles = () => `<div class="qtiles">${Object.entries(KINDS).map(([id, k], i) => `<button type="button" data-make="${id}" style="--c:${COLORS[i]}"><i class="mk">${icon(k[1], 23)}</i><b>${k[0]}</b><small>${NOTE[id]}</small></button>`).join('')}</div>`;

  /* ---------- drawing ---------- */
  let was = '';
  function draw() {
    if (!box.isConnected || !s) return;
    const top = box.querySelector('.qlist')?.scrollTop || 0;
    box.innerHTML = `<div class="seg qviews" role="group">${VIEWS.map(([id, n]) => `<button type="button" data-view="${id}" aria-pressed="${id === view}">${n}</button>`).join('')}</div><div class="qbody ${was === view ? 'same' : ''}">${{ binds, menu, flows: flowsView, mine: mineView }[view]()}</div>`;
    if ($('.qlist', box)) $('.qlist', box).scrollTop = top;
    if (was !== view && was && !calm()) $('.qbody', box).animate([{ opacity: 0, transform: 'translateY(10px)' }, { opacity: 1, transform: 'none' }], { duration: 260, easing: 'ease-out' });
    was = view;
    glide($$('.seg', box), spots);
    clearInterval(watch); watch = 0;
    if (view === 'flows' && s.flows.some((f) => f.live)) { watch = setInterval(look, 600); look(); }
  }
  /** The step of the running scenario; when it ends the card says «Спробувати» again. */
  async function look() {
    if (!box.isConnected) return clearInterval(watch);
    const was_ = live; live = (await api('/quick/live').catch(() => ({ live: was_ }))).live;
    if (!live) { clearInterval(watch); return again(); }
    const r = $('.qrun', box); if (!r || live.id !== `sc:${pickF}`) return;
    $('i', r).style.width = `${live.at / (live.total || 1) * 100}%`; $('span', r).textContent = live.at ? `${stepName(live)}, ${live.at} з ${live.total}` : 'Чекаю черги';
  }
  const again = async () => { try { if (box.isConnected && !box.contains(document.activeElement?.closest('input:not([type=checkbox]),textarea'))) have(await get(flows)); } catch { /* the next change asks again */ } };
  const offs = [hear('flows', () => { if (!box.isConnected) offs.forEach((f) => f()); else again(); })];

  /* ---------- changing ---------- */
  const flow = (change) => set({ flows: { [pickF]: change } });
  const one = () => s.mine.find((d) => d.id === pickM);
  const edited = (c, id = pickM) => () => ({ mine: s.mine.map((d) => (d.id === id ? { ...d, ...c } : d)) });
  const own = (change) => set(edited(change));
  const change = (c) => (view === 'flows' ? flow(c) : own(c));
  /** A typed name or value: only the list is drawn again, because a full redraw would swallow the click that ended the typing. */
  async function typed(c) {
    const id = pickM, p = save(edited(c)).then((x) => { s = x; });
    line = p.catch(() => {});
    try { await p; } catch (e) { return toast(e.message); }
    const d = s.mine.find((y) => y.id === id), li = $(`.qi[data-pick="${id}"]`, box); if (!d || !li) return;
    $('b', li).textContent = d.name; $('small', li).textContent = `${KINDS[d.kind][0]}: ${said(d)}`;
    tellBinds(s);
  }
  async function make(kind) {
    const k = KINDS[kind], id = uid().replace(/[^a-z0-9]/g, '').slice(-20);
    pickM = id; view = 'mine';
    if (await set(() => ({ mine: [...s.mine, { id, name: k[5], icon: k[1], color: COLORS[s.mine.length % 6], kind, value: k[4], menu: true, pet: false }] }))) { const f = $('.qname', box); f?.focus(); f?.select(); }
  }
  async function attempt(id, b) {
    const d = id.startsWith('my:') && s.mine.find((x) => `my:${x.id}` === id);
    if (!host.real) { if (d?.kind === 'sound') playSound(d.value); else toast(d ? `${d.name}: спрацює в додатку` : 'Сценарій запуститься в додатку'); return; }
    b.disabled = true;
    try {
      if (d && ['keys', 'type'].includes(d.kind)) { // it goes to the window in front, and that is still this one
        for (let n = 3; n; n--) { b.textContent = `Перейди в потрібне вікно: ${n}`; await new Promise((r) => setTimeout(r, 1000)); }
      }
      await api('/quick/press', 'POST', { do: id });
    } catch (e) { toast(e.message); }
    setTimeout(again, id.startsWith('sc:') ? 700 : 50);
  }
  async function give(id) {
    const x = what(id), on = await capture(x.long || x.name, (o) => { const b = s.binds.find((y) => y.on === o); return b && b.do !== id ? what(b.do).long : ''; });
    if (on && !(await bind(on, id))) quiet(false);
  }
  /** Every action, scenario and own action, for a list to choose from. */
  const list = (extra = []) => [...extra, ...s.do.map((x) => ({ ...x, name: x.long })), ...s.flows.map((f) => ({ id: `sc:${f.id}`, name: f.name, icon: f.icon, note: 'сценарій' })), ...s.mine.map((d) => ({ id: `my:${d.id}`, name: d.name, icon: d.icon, note: 'своє' }))];
  const kindSheet = () => sheet('Що вона робитиме?', (q, close) => { q.innerHTML = tiles(); q.onclick = (ev) => { const k = ev.target.closest('[data-make]')?.dataset.make; if (k) { close(); make(k); } }; });
  /** One place of the menu: `at` is the one to change, without it a new one is added. */
  function slot(p, at) {
    const now = page(p).map((x) => x.id), cur = now[at], full = (x) => (x.id.includes(':') ? x.id : `do:${x.id}`);
    const off = new Set(s.flows.filter((f) => f.enabled === false).map((f) => `sc:${f.id}`));
    const items = list().map((x) => ({ ...x, id: full(x), ...(p === 'do' ? {} : { note: '' }) })).filter((x) => x.id !== 'do:ring' && !now.includes(x.id) && !off.has(x.id) && (p === 'do' || x.id.startsWith(p)));
    if (cur && !cur.startsWith('do:')) items.unshift({ id: 'edit', name: 'Змінити саму дію', icon: 'pencil' });
    if (cur && (p !== 'do' || now.length > 1)) items.unshift({ id: 'none', name: 'Прибрати з меню', icon: 'x' });
    if (!cur && p !== 'do') items.unshift(p === 'my' ? { id: 'new', name: 'Нова дія', icon: 'plus' } : { id: 'new', name: 'Новий сценарій', icon: 'plus' });
    choose(cur ? page(p)[at].name : 'Додати в меню', items, (id) => {
      if (id === 'none') return off_(p, at);
      if (id === 'new') return p === 'my' ? kindSheet() : openTab('flows');
      if (id === 'edit') { if (cur.startsWith('sc:')) { pickF = cur.slice(3); view = 'flows'; } else { pickM = cur.slice(3); view = 'mine'; } return draw(); }
      if (cur) now[at] = id; else now.push(id);
      arrange(p, now);
    });
  }
  /** Taken off the menu. «Повернути» puts back this one alone: other places may have changed since. */
  const off_ = (p, at) => { const x = page(p)[at], ids = () => page(p).map((y) => y.id).filter((id) => id !== x.id); arrange(p, ids()).then((ok) => ok && toast(`«${x.name}» більше не в меню`, { label: 'Повернути', run: () => { const now = ids(); if (now.length >= 8) return toast('У меню вже 8 пунктів'); now.splice(at, 0, x.id); return arrange(p, now); } })); };
  function move(p, from, to) { const ids = page(p).map((x) => x.id); if (from === to || to < 0 || to >= ids.length) return null; ids.splice(to, 0, ids.splice(from, 1)[0]); return arrange(p, ids); }
  /** A slot follows the mouse, and the place it would take lights up. */
  let dragged = 0;
  box.onpointerdown = (e) => {
    const el = e.target.closest('[data-at]'), ri = el?.closest('.ri'); if (!ri || e.button || e.pointerType === 'touch') return;
    const p = ri.dataset.page, from = +el.dataset.at, n = page(p).length, b = $(`button[data-at="${from}"]`, ri), paths = $$('path[data-at]', ri);
    let to = from, on = false;
    const go = (ev) => {
      const dx = ev.clientX - e.clientX, dy = ev.clientY - e.clientY;
      if (!on && Math.hypot(dx, dy) < 7) return;
      on = true; ri.classList.add('drag'); b.classList.add('held'); b.style.transform = `translate(${dx}px,${dy}px) scale(1.12)`;
      const r = ri.getBoundingClientRect(), a = Math.atan2(ev.clientX - r.left - r.width / 2, r.top + r.height / 2 - ev.clientY) * 180 / Math.PI;
      to = Math.round(((a + 360) % 360) / (360 / n)) % n;
      paths.forEach((x, i) => x.classList.toggle('to', i === to && i !== from));
    };
    const end = (ev) => {
      removeEventListener('pointermove', go); removeEventListener('pointerup', end); removeEventListener('pointercancel', end);
      if (!on) return;
      dragged = Date.now();
      if (ev.type === 'pointercancel' || !move(p, from, to)) { ri.classList.remove('drag'); b.classList.remove('held'); b.style.transform = ''; paths.forEach((x) => x.classList.remove('to')); }
    };
    addEventListener('pointermove', go); addEventListener('pointerup', end); addEventListener('pointercancel', end);
  };
  box.onkeydown = (e) => { // the same with the keyboard: arrows carry the slot around
    const b = e.target.closest?.('button[data-at]'), d = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (!b || !d) return;
    e.preventDefault(); const p = b.closest('.ri').dataset.page, to = +b.dataset.at + d;
    move(p, +b.dataset.at, to)?.then(() => $(`.ri[data-page="${p}"] button[data-at="${to}"]`, box)?.focus());
  };
  function picture() {
    const x = view === 'flows' ? s.flows.find((f) => f.id === pickF) : one();
    sheet('Значок', (b, close) => {
      b.innerHTML = `<div class="qpics" style="--c:${esc(x.color)}">${PICTURES.map((n) => `<button type="button" data-n="${n}" aria-label="${n}" aria-pressed="${n === x.icon}">${icon(n, 23)}</button>`).join('')}</div>`;
      b.onclick = (e) => { const n = e.target.closest('[data-n]')?.dataset.n; if (n) { close(); change({ icon: n }); } };
    });
  }
  function file() {
    const f = document.createElement('input'); f.type = 'file'; f.accept = '.mp3,.wav,.ogg,.m4a';
    f.onchange = async () => {
      if (!host.real) return toast('Свої файли працюють у додатку');
      try { const { sound } = await (await post(`/quick/sounds?name=${encodeURIComponent(f.files[0].name)}`, f.files[0], 'application/octet-stream')).json(); if (await own({ value: sound })) playSound(sound); } catch (e) { toast(e.message); }
    };
    f.click();
  }
  box.onclick = (e) => {
    e.stopPropagation(); // the button may be redrawn by now, and the settings around would not know it was from here
    const b = e.target.closest('button,[data-at]'); if (!b || !s || Date.now() - dragged < 80) return;
    const d = b.dataset;
    if (d.view) { view = d.view; draw(); }
    else if (d.pick) { if (view === 'flows') pickF = d.pick; else pickM = d.pick; draw(); if (innerWidth < 900) $('.qcard', box)?.scrollIntoView({ block: 'nearest', behavior: calm() ? 'auto' : 'smooth' }); }
    else if ('pic' in d) picture();
    else if (d.color) change({ color: d.color });
    else if (d.kind) { if (d.kind !== one().kind) own({ kind: d.kind, value: KINDS[d.kind][4], ...(one().icon === KINDS[one().kind][1] ? { icon: KINDS[d.kind][1] } : {}) }); }
    else if (d.make) make(d.make);
    else if ('new' in d) kindSheet();
    else if ('keys' in d) capture(one().name, () => '', { send: true }).then((on) => on && own({ value: on }));
    else if ('file' in d) file();
    else if (d.try) attempt(d.try, b);
    else if ('del' in d) { const all = s.mine, keys = bare(); set({ mine: all.filter((x) => x.id !== pickM) }).then((ok) => ok && toast('Дію видалено', { label: 'Повернути', run: () => set({ mine: all, binds: keys }) })); }
    else if ('goFlows' in d) openTab('flows');
    else if (d.give) give(d.give);
    else if (d.drop) { const old = bare(); bind(d.drop, '').then((ok) => ok && toast('Кнопку звільнено', { label: 'Повернути', run: () => set({ binds: old }) })); }
    else if (d.on) choose(parts(d.on).join(': '), list(s.binds.some((x) => x.on === d.on) ? [{ id: '', name: 'Як завжди', icon: 'x' }] : []), (id) => bind(d.on, id));
    else if (d.rx) off_(b.closest('.ri').dataset.page, +d.rx);
    else if (d.at) slot(b.closest('.ri').dataset.page, +d.at);
    else if (d.add) slot(d.add);
    else if (d.seg) set({ [d.seg]: d.seg === 'hold' ? +d.v : d.v });
    else if ('more' in d) { more = !more; draw(); }
    else if ('reset' in d) { const old = bare(), ring = s.slots.map((x) => x.id); set({ binds: s.usual || bare(), ring: [] }).then((ok) => ok && toast('Повернув звичні кнопки', { label: 'Скасувати', run: () => set({ binds: old, ring }) })); }
  };
  box.onchange = (e) => {
    e.stopPropagation();
    const t = e.target, k = t.dataset.q;
    if (k?.includes(':')) change({ [k.slice(2)]: t.checked });
    else if (k) set({ [k]: t.checked });
    else if ('name' in t.dataset) typed({ name: t.value.trim() || 'Без назви' });
    else if ('val' in t.dataset) { typed({ value: t.value }); if (one().kind === 'sound') playSound(t.value); else if (one().kind === 'pet') petMove(t.value); }
  };
  const lit = (e) => { const k = e.target.closest?.('[data-of]')?.dataset.of; $$('.hot', box).forEach((h) => h.classList.toggle('on', h.dataset.of === k)); };
  box.onpointerover = lit; box.onfocusin = lit;
  return Promise.resolve(get(flows)).then(have);
}
