// Against guessing a password. The real lock is on the server (Firebase and the rules of the base count the tries),
// this one stops a person or a script at this very screen and does not forget after a restart.
import { store } from './lib.js';

const FREE = 4, REST = [15, 30, 60, 300, 900]; // seconds after the 5th, 6th… wrong password in a row
const COMMON = 'password passw0rd parol пароль qwerty qwertyui йцукен iloveyou letmein welcome admin football dragon monkey sunshine princess skynet скайнет ukraine україна'.split(' ');

export const guard = {
  /** Whole seconds to wait, 0 = go on. */
  left() { const { until = 0 } = store.get('guard', {}), n = Math.ceil((until - Date.now()) / 1000); return n > 0 ? Math.min(n, REST.at(-1)) : 0; },
  wrong(code) {
    if (code !== 'wrong' && code !== 'slow_down') return;
    const n = (store.get('guard', {}).n || 0) + 1, rest = code === 'slow_down' ? Math.max(60, REST[n - FREE - 1] || 0) : REST[Math.min(n - FREE, REST.length) - 1] || 0;
    store.set('guard', { n, until: rest ? Date.now() + rest * 1000 : 0 });
  },
  right() { store.set('guard', {}); },
};

/** A password from the top of every list: one symbol, a run like 12345678, a common word with digits, or the address itself. */
export function easy(password, email = '') {
  const p = password.toLowerCase(), word = p.replace(/[^\p{L}]+$/u, ''), steps = new Set([...p].slice(1).map((c, i) => c.charCodeAt(0) - p.charCodeAt(i)));
  return new Set(p).size < 4 || steps.size === 1 || /^(0?1234567|987654|qwerty|йцукен|1q2w3e|abcd1234)/.test(p) || COMMON.includes(word) || (email && p.replace(/\d+$/, '') === email.toLowerCase().split('@')[0]);
}
