// A PIN on the window and a veil while the person looks elsewhere. It keeps curious eyes out;
// it does not encrypt anything. A spare code, shown once, opens it when the PIN is forgotten.
import { $, store, icon, toast, calm } from './lib.js';
import { pref } from './prefs.js';

const hash = async (text, salt) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${salt}:${text}`))), (b) => b.toString(16).padStart(2, '0')).join('');
const random = (n) => Array.from(crypto.getRandomValues(new Uint8Array(n)), (b) => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[b % 32]).join('');
const saved = () => store.get('lock', null);
export const hasPin = () => !!saved();
let box = null, idle = 0, tries = 0;

/** Returns the spare code to show once. */
export async function setPin(pin) {
  const salt = random(16), spare = random(8);
  store.set('lock', { salt, pin: await hash(pin, salt), spare: await hash(spare, salt) });
  arm();
  return spare;
}
export async function removePin(code) {
  if (!(await opens(code))) return false;
  store.set('lock', null); arm();
  return true;
}
async function opens(code) {
  const l = saved(); if (!l) return true;
  const c = String(code).trim();
  return (await hash(c, l.salt)) === l.pin || (await hash(c.toUpperCase(), l.salt)) === l.spare;
}

export function lock() {
  if (!hasPin() || box) return;
  document.querySelectorAll('dialog[open]').forEach((d) => d.close());
  box = document.createElement('dialog');
  box.className = 'lock';
  box.innerHTML = `<form><i>${icon('shield', 34)}</i><h2>Скайнет замкнений</h2><p>Введи свій код</p><input class="field" type="password" inputmode="numeric" autocomplete="off" aria-label="Код" maxlength="12"><button type="submit" class="btn main">Відчинити</button><p class="err" aria-live="polite"></p><small>Забув код? Введи запасний, який Скайнет показав, коли ти його ставив.</small></form>`;
  document.body.append(box);
  const input = $('input', box), err = $('.err', box);
  box.addEventListener('cancel', (e) => e.preventDefault());
  box.addEventListener('close', () => { if (box && hasPin()) box.showModal(); }); // a second Esc closes a dialog anyway
  $('form', box).onsubmit = async (e) => {
    e.preventDefault();
    if (input.disabled) return;
    if (await opens(input.value)) {
      const b = box; box = null; tries = 0;
      if (!calm()) await b.animate([{ opacity: 1 }, { opacity: 0, transform: 'scale(1.06)' }], { duration: 280, easing: 'ease-out' }).finished;
      b.close(); b.remove(); arm();
      return;
    }
    input.value = '';
    err.textContent = 'Не той код';
    if (!calm()) $('form', box).animate([{ translate: '-12px' }, { translate: '10px' }, { translate: '-6px' }, { translate: '0' }], { duration: 320 });
    if (++tries % 5 === 0) { input.disabled = true; err.textContent = 'Забагато спроб. Зачекай пів хвилини'; setTimeout(() => { input.disabled = false; err.textContent = ''; input.focus(); }, 30000); }
  };
  box.showModal();
  input.focus();
}

function arm() {
  clearTimeout(idle);
  const min = pref('lockAfter');
  if (min && hasPin() && !box) idle = setTimeout(lock, min * 60000);
}

export function startLock() {
  let last = 0;
  const touch = () => { if (Date.now() - last > 5000) { last = Date.now(); arm(); } };
  ['pointerdown', 'pointermove', 'keydown', 'wheel'].forEach((e) => addEventListener(e, touch, { passive: true }));
  addEventListener('keydown', (e) => {
    if (box && (e.ctrlKey || e.metaKey || e.altKey)) { e.preventDefault(); e.stopImmediatePropagation(); }
    else if (!box && e.ctrlKey && !e.shiftKey && !e.altKey && e.code === 'KeyL' && hasPin()) { e.preventDefault(); lock(); }
  }, true);
  addEventListener('blur', () => setTimeout(() => { if (pref('privacyBlur') && !document.hasFocus()) document.body.classList.add('veil'); }, 150));
  addEventListener('focus', () => document.body.classList.remove('veil'));
  addEventListener('pointerdown', () => document.body.classList.remove('veil'), true);
  lock();
  arm();
}
