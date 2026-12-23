// Settings of what works over any program: which key or mouse button does what, the ring menu, the copied things.
import { icon, esc, toast, sheet, emit, $, $$ } from '../core/lib.js';
import { choose } from '../core/page.js';
import { host, api } from '../core/host.js';

const NAMES = { ctrl: 'Ctrl', alt: 'Alt', shift: 'Shift', win: 'Win', space: 'Пробіл', left: '←', right: '→', up: '↑', down: '↓', multiply: 'Num *', add: 'Num +', subtract: 'Num -', divide: 'Num /', decimal: 'Num .' };
const BUTTONS = { forward: 'Бокова вперед', back: 'Бокова назад', middle: 'Коліщатко' };
const HOW = { hold: 'затиснути', click: 'клік' };
/** «ctrl+alt+w» -> [Ctrl, Alt, W]; «mouse:back:hold» -> [Бокова назад, затиснути]. */
const parts = (on) => (on.startsWith('mouse:') ? [BUTTONS[on.split(':')[1]], HOW[on.split(':')[2]]] : on.split('+').map((k) => NAMES[k] || (/^num\d$/.test(k) ? `Num ${k[3]}` : k[0].toUpperCase() + k.slice(1))));
const CODES = { Space: 'space', Enter: 'enter', Tab: 'tab', Escape: 'esc', Backspace: 'backspace', Delete: 'delete', Insert: 'insert', Home: 'home', End: 'end', PageUp: 'pageup', PageDown: 'pagedown', ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down', Pause: 'pause', ScrollLock: 'scrolllock', PrintScreen: 'printscreen', NumpadMultiply: 'multiply', NumpadAdd: 'add', NumpadSubtract: 'subtract', NumpadDecimal: 'decimal', NumpadDivide: 'divide', Backquote: '`', Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']', Backslash: '\\', Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Slash: '/' };
const codeName = (c) => CODES[c] || (/^Key[A-Z]$/.test(c) ? c[3].toLowerCase() : /^Digit\d$/.test(c) ? c[5] : /^Numpad\d$/.test(c) ? `num${c[6]}` : /^F\d+$/.test(c) ? c.toLowerCase() : '');
const alone = (k) => /^f\d+$/.test(k) || ['pause', 'scrolllock', 'insert'].includes(k);

/* In a browser there is no core: the board still answers, nothing is registered. */
const DO = [['ring', 'Меню', 'circle-dot', 'Меню швидких дій'], ['zone', 'Зона', 'scan', 'Виділити місце на екрані й спитати'], ['captions', 'Субтитри', 'captions', 'Живі субтитри'], ['dictate', 'Диктувати', 'mic', 'Диктувати в будь-яке вікно'], ['record', 'Запис', 'circle-stop', 'Записати розмову з підсумком'], ['ask', 'Спитати', 'sparkles', 'Рядок поверх усього'], ['text', 'Текст', 'type', 'Переписати виділений текст'], ['clips', 'Копії', 'copy', 'Усе, що копіював'], ['app', 'SkyNet', 'app-window', 'Показати чи сховати SkyNet'], ['pause', 'Пауза', 'pause', 'Музика: пауза'], ['silent', 'Тиша', 'volume-x', 'Вимкнути звук']]
  .map(([id, name, ic, long]) => ({ id, name, icon: ic, long }));
let sample = null;
const demo = () => (sample ||= { binds: [['mouse:forward:hold', 'ring'], ['mouse:back:hold', 'zone'], ['ctrl+alt+q', 'ring'], ['ctrl+alt+z', 'zone'], ['ctrl+alt+c', 'captions'], ['ctrl+alt+d', 'dictate'], ['ctrl+alt+r', 'record'], ['ctrl+alt+space', 'ask'], ['ctrl+alt+e', 'ask'], ['ctrl+alt+w', 'text'], ['ctrl+alt+v', 'clips']].map(([on, d]) => ({ on, do: d })),
  do: DO, history: true, keep: false, hold: 170, games: false, size: 'normal', slots: DO.slice(1, 9).map((d) => ({ ...d, id: `do:${d.id}` })) });
const get = () => (host.real ? api('/quick/settings') : structuredClone(demo()));
const put = async (change) => {
  if (host.real) return api('/quick/settings', 'PUT', change);
  Object.assign(demo(), change);
  if (change.ring) sample.slots = change.ring.map((id) => ({ ...DO.find((x) => `do:${x.id}` === id), id })).filter((x) => x.name);
  return structuredClone(sample);
};
const quiet = (on) => (host.real ? api(`/quick/pause/${on}`, 'POST').catch(() => {}) : null);

/** Asks for a key or a mouse button. Resolves with «ctrl+alt+w» / «mouse:back:hold», or null. `taken(on)` says who has it. */
function capture(title, taken) {
  return new Promise((res) => {
    let on = '', out = null, bad = '';
    quiet(true);
    const again = setInterval(() => quiet(true), 20000); // the core lets the old keys back after 30 s by itself
    sheet(title, (b, close) => {
      const d = b.closest('dialog');
      const draw = (held = '') => {
        const mouse = on.startsWith('mouse:'), who = on && !bad ? taken(on) : '';
        b.innerHTML = `<div class="cap ${on ? 'got' : ''}" data-pad aria-live="polite">${on || held ? (on ? parts(on).slice(0, mouse ? 1 : 9) : parts(held)).map((p) => `<kbd>${esc(p)}</kbd>`).join('') : `<span>${icon('mouse', 30, 1.5)}${icon('keyboard', 34, 1.5)}</span><b>Натисни будь-що</b><small>Комбінацію, F-клавішу, бокову кнопку миші чи коліщатко</small>`}</div>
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
        bad = mods.some((m) => m !== 'shift') || alone(k) ? '' : 'Сама ця клавіша потрібна, щоб друкувати. Додай Ctrl, Alt чи Win';
        draw();
      };
      const up = (e) => { if (!on) { stop(e); draw(); } };
      const mouse = (e) => {
        const name = { 1: 'middle', 3: 'back', 4: 'forward' }[e.button];
        if (!name) return;
        stop(e);
        if (e.type === 'mousedown') { on = `mouse:${name}:${on.endsWith('click') ? 'click' : 'hold'}`; bad = ''; draw(); }
      };
      const all = [['keydown', key], ['keyup', up], ['mousedown', mouse], ['mouseup', mouse], ['auxclick', mouse]];
      all.forEach(([n, f]) => addEventListener(n, f, true));
      b.onclick = (e) => {
        const x = e.target.closest('button'); if (!x) return;
        if (x.dataset.how) { on = on.replace(/[a-z]+$/, x.dataset.how); draw(); } else if ('ok' in x.dataset) { out = on; close(); }
      };
      d.addEventListener('close', () => { all.forEach(([n, f]) => removeEventListener(n, f, true)); clearInterval(again); if (!out) quiet(false); res(out); });
      draw();
    });
  });
}

const spot = (deg, r) => { const a = (deg - 90) * Math.PI / 180; return [(130 + r * Math.cos(a)).toFixed(1), (130 + r * Math.sin(a)).toFixed(1)]; };
const MOUSE = `<svg class="mo-pic" viewBox="0 0 150 230" aria-hidden="true">
  <rect class="body" x="22" y="8" width="112" height="212" rx="56"/><path class="line" d="M78 8v74M24 82h108"/>
  <rect class="hot" data-of="middle" x="69" y="32" width="18" height="38" rx="9"/>
  <rect class="hot" data-of="forward" x="13" y="88" width="17" height="36" rx="8"/><rect class="hot" data-of="back" x="13" y="129" width="17" height="36" rx="8"/></svg>`;

export function quickBoard(box, { flows }) {
  let s = null, more = false;
  const what = (id) => s.do.find((x) => x.id === id) || (() => { const f = id.startsWith('sc:') && flows().find((x) => `sc:${x.id}` === id); return f ? { id, name: f.name, long: f.name, icon: 'workflow' } : { id, name: 'Сценарій видалено', long: 'Сценарій видалено', icon: 'x' }; })();
  const have = (x) => { s = x; draw(); emit('binds', s.binds.map((b) => ({ on: b.on, name: what(b.do).name }))); };
  const set = async (change) => { try { have(await put(change)); return true; } catch (e) { toast(e.message); return false; } };
  const bare = () => s.binds.map(({ on, do: d }) => ({ on, do: d }));
  const bind = (on, id) => set({ binds: [...bare().filter((b) => b.on !== on), ...(id ? [{ on, do: id }] : [])] });
  const row = (name, hint, ctl, ic) => `<div class="set"><i class="mk">${icon(ic, 19)}</i><span><b>${name}</b>${hint ? `<small>${hint}</small>` : ''}</span><div class="ctl">${ctl}</div></div>`;
  const sw = (key, on, name) => `<label class="sw"><input type="checkbox" data-q="${key}" aria-label="${name}" ${on ? 'checked' : ''}><i></i></label>`;
  const seg = (key, now, of) => `<div class="seg">${of.map(([v, n]) => `<button type="button" data-seg="${key}" data-v="${v}" aria-pressed="${String(now) === String(v)}">${n}</button>`).join('')}</div>`;
  const cap = (b) => `<button type="button" class="cap-key ${b.busy ? 'busy' : ''}" data-drop="${esc(b.on)}" aria-label="Прибрати ${esc(parts(b.on).join(' '))}">${b.on.startsWith('mouse:') ? icon('mouse', 15) : ''}${parts(b.on).map((p) => `<kbd>${esc(p)}</kbd>`).join('')}${icon('x', 13)}</button>`;
  function wheel() {
    const n = s.slots.length, w = 360 / n;
    return `<div class="ri"><svg viewBox="0 0 260 260" aria-hidden="true">${s.slots.map((x, i) => { const a = i * w - w / 2 + 1.4, b = i * w + w / 2 - 1.4, big = w > 182 ? 1 : 0; return `<path data-at="${i}" style="--i:${i}" d="M${spot(a, 52)}L${spot(a, 126)}A126 126 0 ${big} 1 ${spot(b, 126)}L${spot(b, 52)}A52 52 0 ${big} 0 ${spot(a, 52)}Z"/>`; }).join('')}</svg>
      ${s.slots.map((x, i) => { const [l, t] = spot(i * w, 91); return `<button type="button" data-at="${i}" style="left:${(l / 2.6).toFixed(2)}%;top:${(t / 2.6).toFixed(2)}%" aria-label="${esc(x.name)}: змінити">${icon(x.icon, 20)}<span>${esc(x.name)}</span></button>`; }).join('')}
      ${n < 8 ? `<button type="button" class="mid" data-add aria-label="Додати в меню">${icon('plus', 24)}</button>` : ''}</div>`;
  }
  function draw() {
    if (!box.isConnected) return;
    const of = (on) => s.binds.find((b) => b.on === on);
    const side = (k) => `<div class="mo-b" data-of="${k}"><b>${BUTTONS[k]}</b>${['hold', 'click'].map((h) => { const b = of(`mouse:${k}:${h}`), w = b && what(b.do); return `<button type="button" data-on="mouse:${k}:${h}" class="${b ? 'on' : ''}"><small>${h === 'hold' ? 'Затиснути' : 'Клік'}</small><span>${w ? `${icon(w.icon, 17)}${esc(w.name)}` : 'як завжди'}</span></button>`; }).join('')}</div>`;
    const used = [...new Set([...s.do.map((x) => x.id), ...s.binds.map((b) => b.do)])].map((id) => [what(id), s.binds.filter((b) => b.do === id)]);
    const line = ([x, list]) => `<div class="set act"><i class="mk">${icon(x.icon, 19)}</i><span><b>${esc(x.long || x.name)}</b>${list.some((b) => b.busy) ? '<small class="err">Комбінацію тримає інша програма, обери іншу</small>' : ''}</span><div class="ctl">${list.map(cap).join('')}<button type="button" class="round" data-give="${esc(x.id)}" aria-label="Призначити кнопку: ${esc(x.long || x.name)}">${icon('plus', 19)}</button></div></div>`;
    const rest = used.filter(([, l]) => !l.length);
    box.innerHTML = `<div class="mo">${MOUSE}<div class="mo-bs">${['forward', 'back', 'middle'].map(side).join('')}</div></div>
      <div class="qacts">${used.filter(([, l]) => l.length).map(line).join('')}${more ? rest.map(line).join('') : ''}</div>
      <div class="acts-do">${rest.length ? `<button type="button" class="btn" data-more aria-expanded="${more}">${more ? 'Згорнути' : `Ще ${rest.length} без кнопки`}</button>` : ''}<button type="button" class="btn" data-flow>${icon('workflow', 17)}Сценарій на кнопку</button><button type="button" class="btn" data-reset>${icon('rotate-ccw', 17)}Як було</button></div>
      <h3>Меню швидких дій</h3><div class="ri-set">${wheel()}<div>${row('Розмір меню', '', seg('size', s.size, [['small', 'Мале'], ['normal', 'Звичне'], ['big', 'Велике']]), 'circle-dot')}
      ${row('Скільки тримати кнопку миші', 'Коротший клік лишається звичайним', seg('hold', s.hold, [[110, 'Мить'], [170, 'Звично'], [280, 'Довше']]), 'timer')}
      ${row('Кнопки миші в іграх', 'І над будь-яким повноекранним вікном', sw('games', s.games, 'Кнопки миші в іграх'), 'gamepad-2')}</div></div>
      <h3>Скопійоване</h3>${row('Пам’ятати скопійоване', 'Паролі з менеджерів паролів, ключі й номери карток не записую', sw('history', s.history, 'Пам’ятати скопійоване'), 'copy')}
      ${row('І після перезапуску', 'Лежить на цьому комп’ютері зашифрованим', sw('keep', s.keep, 'Пам’ятати після перезапуску'), 'lock')}`;
  }
  /** Every action and every scenario, for a list to choose from. */
  const list = (extra = []) => [...extra, ...s.do.map((x) => ({ ...x, name: x.long })), ...flows().map((f) => ({ id: `sc:${f.id}`, name: f.name, icon: 'workflow' }))];
  async function give(id) {
    const x = what(id), on = await capture(x.long || x.name, (o) => { const b = s.binds.find((y) => y.on === o); return b && b.do !== id ? what(b.do).long : ''; });
    if (on && !(await bind(on, id))) quiet(false);
  }
  function slot(at) {
    const now = s.slots.map((x) => x.id);
    const items = list().filter((x) => x.id !== 'ring').map((x) => ({ ...x, id: x.id.startsWith('sc:') ? x.id : `do:${x.id}` })).filter((x) => !now.includes(x.id));
    if (at != null && now.length > 2) items.unshift({ id: 'none', name: 'Прибрати з меню', icon: 'x' });
    choose(at == null ? 'Додати в меню' : s.slots[at].name, items, (id) => {
      if (at == null) now.push(id); else if (id === 'none') now.splice(at, 1); else now[at] = id;
      set({ ring: now });
    });
  }
  box.onclick = (e) => {
    const b = e.target.closest('button,[data-at]'); if (!b || !s) return;
    const d = b.dataset;
    if (d.give) give(d.give);
    else if (d.drop) { const was = bare(); bind(d.drop, '').then((ok) => ok && toast('Кнопку звільнено', { label: 'Повернути', run: () => set({ binds: was }) })); }
    else if (d.on) choose(parts(d.on).join(': '), list(s.binds.some((x) => x.on === d.on) ? [{ id: '', name: 'Як завжди', icon: 'x' }] : []), (id) => bind(d.on, id));
    else if (d.at) slot(+d.at);
    else if ('add' in d) slot();
    else if (d.seg) set({ [d.seg]: d.seg === 'hold' ? +d.v : d.v });
    else if ('more' in d) { more = !more; draw(); }
    else if ('flow' in d) { const mine = flows(); if (mine.length) choose('Який сценарій?', mine.map((f) => ({ id: `sc:${f.id}`, name: f.name, icon: 'workflow' })), give); else toast('Сценаріїв ще немає. Створи перший у розділі «Сценарії»'); }
    else if ('reset' in d) { const was = bare(), ring = s.slots.map((x) => x.id); set({ binds: s.usual || bare(), ring: [] }).then((ok) => ok && toast('Повернув звичні кнопки', { label: 'Скасувати', run: () => set({ binds: was, ring }) })); }
  };
  box.onchange = (e) => { e.stopPropagation(); const k = e.target.dataset.q; if (k) set({ [k]: e.target.checked }); };
  const light = (e) => { const k = e.target.closest?.('[data-of]')?.dataset.of; $$('.hot', box).forEach((h) => h.classList.toggle('on', h.dataset.of === k)); };
  box.onpointerover = light; box.onfocusin = light;
  return Promise.resolve(get()).then(have);
}
