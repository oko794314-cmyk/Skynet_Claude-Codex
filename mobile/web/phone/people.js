// Whom the person means: «подзвони на шлагбаум два», «напиши Олегу». Contacts are read on the phone and their numbers stay on it:
// the model hears only names.
import { native } from './native.js';

const COUNT = { нуль: '0', один: '1', одна: '1', перший: '1', два: '2', дві: '2', другий: '2', три: '3', третій: '3', чотири: '4', "п'ять": '5', пять: '5', шість: '6', сім: '7', вісім: '8', "дев'ять": '9', девять: '9', десять: '10' };
const EMPTY = new Set(['на', 'до', 'номер', 'контакт', 'контакту', 'телефон', 'до', 'будь', 'ласка', 'мені', 'the', 'to']);
export const words = (t) => String(t).toLowerCase().replace(/[ʼ’`]/g, "'").match(/[\p{L}']+|\d+/gu)?.map((w) => COUNT[w] || w) || [];
const ENDING = /^[аеєиіїоуюяйьвмхс]{0,3}$/;
/** The same word in another case: Олег and Олегу, мама and мамі, but not Олег and Олена. */
export function same(a, b) {
  if (a === b) return true;
  if (/\d/.test(a + b)) return false;
  let n = 0; while (n < a.length && a[n] === b[n]) n++;
  return n >= Math.min(3, a.length, b.length) && n >= 2 && ENDING.test(a.slice(n)) && ENDING.test(b.slice(n));
}
/** Contacts that fit, the best ones only. */
export function find(list, said) {
  const q = words(said), need = q.filter((w) => !EMPTY.has(w)), ask = need.length ? need : q; if (!ask.length) return [];
  const hits = list.map((c) => {
    const has = words(c.name);
    if (!ask.every((w) => has.some((h) => same(w, h)))) return null;
    return { c, score: (has.length === ask.length ? 4 : 0) + (ask.every((w) => has.includes(w)) ? 2 : 0) + (same(ask[0], has[0]) ? 1 : 0) };
  }).filter(Boolean), top = Math.max(...hits.map((h) => h.score));
  return hits.filter((h) => h.score === top || top < 4).sort((a, b) => b.score - a.score).map((h) => h.c);
}
let book = null, readAt = 0;
export async function contacts() {
  if (!book || Date.now() - readAt > 60000) { book = await native('contacts'); readAt = Date.now(); }
  return book;
}
/** A number the person dictated: digits with an optional plus, never a service code with * or #. */
export const dictated = (t) => { const n = String(t).replace(/[\s()-]/g, ''); return /^\+?\d{3,15}$/.test(n) ? n : ''; };
export const tail = (n) => `··${String(n).replace(/\D/g, '').slice(-4)}`;
