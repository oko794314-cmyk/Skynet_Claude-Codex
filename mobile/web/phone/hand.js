// The person's own hand on the computer: a touchpad, keys, sound and the lock. The computer's half is skynet/tools/by_hand.py.
// The pointer is drawn here and moves at once; the computer hears where it stopped and what was pressed, so a slow line is not felt.
import { $, esc, icon, clamp, emit, toast, sheet } from '../core/lib.js';
import { btn } from '../core/page.js';
import { native } from './native.js';

export const cur = { x: .5, y: .5, press: 0 };
export const ARROW = '<svg class="pc-cur" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 2.6 20.4 12l-7.3 1.7-3.9 6.6z"/></svg>';
const buzz = () => native('buzz', { short: true }).catch(() => {});

/** Acts go one parcel after another, in order; moves on the way are joined into the last one. */
let line = [], going = false, tell = null;
export const reach = (fn) => { tell = fn; if (!fn) line = []; };
export async function act(a) {
  if (!tell) return;
  if (a.k === 'move' && line.at(-1)?.k === 'move') line.pop();
  if (a.k === 'scroll' && line.at(-1)?.k === 'scroll') a = { ...a, d: clamp(a.d + line.pop().d, -20, 20) };
  line.push(a);
  if (going) return;
  going = true;
  while (line.length && tell) {
    const acts = line.splice(0, 30);
    try { await tell(acts); } catch (e) { line = []; toast(e.message); }
  }
  going = false;
}
const at = () => ({ x: +cur.x.toFixed(4), y: +cur.y.toFixed(4) });
const moved = () => emit('hand');
export function click(b = 'left', n = 1) { cur.press = Date.now(); moved(); buzz(); act({ k: 'click', ...at(), b, n }); }

/**
 * Fingers on an element. One finger moves the pointer (or puts it where it touches, when `spot` gives the place), a tap clicks,
 * two taps click twice, a held finger drags, and if it never moved, that is the right button. Two fingers scroll.
 */
export function fingers(el, { spot = null, side = () => false, size = () => 340 } = {}) {
  const on = new Map(); let start = null, mode = '', held = 0, rest = 0, tap = 0, from = null, rolled = 0;
  const way = (dx, dy) => (side() ? [dy, -dx] : [dx, dy]);
  const quiet = () => { clearTimeout(held); clearTimeout(rest); };
  el.onpointerdown = (e) => {
    if (e.target.closest('[data-h]')) return;
    e.preventDefault(); el.setPointerCapture(e.pointerId); on.set(e.pointerId, [e.clientX, e.clientY]);
    if (on.size === 2) { quiet(); mode = mode === 'drag' ? mode : 'scroll'; rolled = 0; return; }
    if (on.size > 2) return;
    start = [e.clientX, e.clientY]; mode = 'touch';
    if (spot && !tap) { Object.assign(cur, spot(e)); moved(); }
    held = setTimeout(() => { mode = 'held'; from = at(); buzz(); el.classList.add('held'); }, 420);
  };
  el.onpointermove = (e) => {
    const was = on.get(e.pointerId); if (!was) return;
    const [dx, dy] = way(e.clientX - was[0], e.clientY - was[1]); on.set(e.pointerId, [e.clientX, e.clientY]);
    if (mode === 'scroll') { // half the way of each of the two fingers
      rolled += dy / 2; const d = Math.trunc(rolled / 22); if (d) { rolled -= d * 22; act({ k: 'scroll', ...at(), d }); } return;
    }
    if (mode === 'touch') { if (Math.hypot(e.clientX - start[0], e.clientY - start[1]) < 7) return; clearTimeout(held); mode = 'move'; }
    if (mode === 'held') { if (Math.hypot(e.clientX - start[0], e.clientY - start[1]) < 7) return; mode = 'drag'; }
    if (mode !== 'move' && mode !== 'drag') return;
    if (spot) Object.assign(cur, spot(e));
    else { const fast = 1 + Math.min(1.4, Math.hypot(dx, dy) / 14), w = size(); cur.x = clamp(cur.x + dx * fast / w, 0, 1); cur.y = clamp(cur.y + dy * fast / w * 16 / 9, 0, 1); }
    moved(); clearTimeout(rest);
    if (mode === 'move') rest = setTimeout(() => act({ k: 'move', ...at() }), 140);
  };
  const up = (e) => {
    if (!on.delete(e.pointerId) || on.size) return;
    const did = mode; mode = ''; quiet(); el.classList.remove('held');
    if (e.type === 'pointercancel') return;
    if (did === 'drag') { const to = at(); cur.press = Date.now(); moved(); act({ k: 'drag', ...from, x2: to.x, y2: to.y }); }
    else if (did === 'held') click('right');
    else if (did === 'move') act({ k: 'move', ...at() });
    else if (did === 'touch') {
      if (tap) { clearTimeout(tap); tap = 0; click('left', 2); } else tap = setTimeout(() => { tap = 0; click(); }, 230);
    }
  };
  el.onpointerup = el.onpointercancel = up;
  el.oncontextmenu = (e) => e.preventDefault();
}

/* ---------- the panels under the picture ---------- */
export const TOOLS = [['mouse', 'mouse', 'Миша'], ['keys', 'keyboard', 'Клавіші'], ['sound', 'volume-2', 'Звук'], ['lock', 'lock', 'Замок']];
const KEYS = [['esc', 'Esc'], ['tab', 'Tab'], ['win', 'Win'], ['alt+tab', 'Вікна', 'app-window'], ['ctrl+z', 'Назад', 'undo-2'],
  ['ctrl+c', 'Копія', 'copy'], ['ctrl+v', 'Вставити', 'clipboard'], ['left', '', 'arrow-left', 'Вліво'], ['up', '', 'arrow-up', 'Вгору'], ['down', '', 'arrow-down', 'Вниз'], ['right', '', 'arrow-right', 'Вправо']];
const SOUND = [['prev', 'skip-back', 'Попередня'], ['play', 'play', 'Грати або пауза'], ['next', 'skip-forward', 'Наступна']];

export function mouse(box, { size }) {
  box.className = 'pc-hand mouse';
  box.innerHTML = `<div class="pad" role="application" aria-label="Тачпад">${icon('mouse-pointer-click', 34, 1.5)}<b>Тачпад</b><small>Тап: клік. Два пальці: прокрутка.<br>Затисни й веди: перетягнути</small></div>
    <div class="pair"><button type="button" data-h="left">Ліва</button><button type="button" data-h="right">Права</button></div>`;
  fingers($('.pad', box), { size });
  box.onclick = (e) => { const b = e.target.closest('[data-h]'); if (b) click(b.dataset.h); };
}
export function keys(box) {
  box.className = 'pc-hand keys';
  box.innerHTML = `<form class="line"><input aria-label="Текст для ПК" placeholder="Напиши, і це з’явиться на ПК" autocomplete="off" autocapitalize="sentences" enterkeyhint="send" maxlength="2000"><button type="button" class="round" data-h="hide" aria-label="Сховати текст">${icon('eye-off', 19)}</button><button class="go" aria-label="Надрукувати на ПК">${icon('arrow-up', 20, 2.4)}</button></form>
    <div class="caps">${KEYS.map(([k, t, i, name]) => `<button type="button" data-h="${k}" ${name ? `aria-label="${name}"` : ''}>${i ? icon(i, 18) : ''}${t}</button>`).join('')}</div>
    <div class="pair"><button type="button" data-h="backspace">Стерти</button><button type="button" data-h="enter" class="main">${icon('corner-down-left', 19)}Enter</button></div>`;
  const input = $('input', box);
  $('form', box).onsubmit = (e) => { e.preventDefault(); if (!input.value) return; buzz(); act({ k: 'text', t: input.value }); input.value = ''; };
  box.onpointerdown = (e) => { if (e.target.closest('.caps, .pair')) e.preventDefault(); }; // the keyboard of the phone stays
  box.onclick = (e) => {
    const k = e.target.closest('[data-h]')?.dataset.h; if (!k) return;
    if (k === 'hide') { const on = input.type === 'text'; input.type = on ? 'password' : 'text'; e.target.closest('button').classList.toggle('rec', on); return; }
    buzz(); act({ k: 'key', t: k });
  };
}
export function sound(box) {
  box.className = 'pc-hand sound';
  box.innerHTML = `<div class="play">${SOUND.map(([k, i, t]) => `<button type="button" class="${k === 'play' ? 'main' : ''}" data-h="${k}" aria-label="${t}">${icon(i, k === 'play' ? 34 : 26)}</button>`).join('')}</div>
    <div class="loud"><button type="button" data-h="quieter" aria-label="Тихіше">${icon('volume-1', 26)}<span>Тихіше</span></button><button type="button" data-h="mute" aria-label="Без звуку">${icon('volume-x', 24)}</button><button type="button" data-h="louder" aria-label="Гучніше">${icon('volume-2', 26)}<span>Гучніше</span></button></div>`;
  box.onclick = (e) => { const k = e.target.closest('[data-h]')?.dataset.h; if (k) { buzz(); act({ k: 'media', t: k }); } };
}
export const lockIt = (name) => sheet('Заблокувати ПК?', (b, close) => {
  b.innerHTML = `<p>«${esc(name)}» попросить пароль Windows. Відкрити його знову можна лише за ним самим, і до того Скайнет на ньому мало що зможе.</p><div class="chips-row">${btn('Заблокувати', 'lock', 'data-x="yes"', true)}${btn('Ні', 'x', 'data-x="no"')}</div>`;
  b.onclick = (e) => { const x = e.target.closest('[data-x]')?.dataset.x; if (!x) return; close(); if (x === 'yes') act({ k: 'lock' }); };
});
