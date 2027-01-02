// The interface is written in Ukrainian. In English every text and hint that appears is swapped on the screen
// by the dictionary in lang-en.json; what the person wrote and what Skynet answered stays as it is.
// A key with {0} stands for a text with something inserted.
import { store } from './lib.js';

export const inEnglish = () => store.get('lang', 'uk') === 'en';

const OWN = '.me-msg,.said,textarea,[contenteditable]:not([contenteditable=false]),pre,code,script,style,[data-own]';
const ATTRS = ['title', 'placeholder', 'aria-label', 'data-tip'];
const CYR = /[А-Яа-яІіЇїЄєҐґ]/;
const flat = (s) => s.replace(/\s+/g, ' ').trim();

/** Returns a function: Ukrainian text to English, or null when the dictionary does not know it. */
export function translator(dict) {
  const exact = new Map(), patterns = [];
  for (const [uk, en] of Object.entries(dict)) {
    exact.set(uk, en);
    // «{3}Не можна»: the inserted part is an icon, on the screen only the words are left
    const bare = uk.replace(/^(\{\d+\})+|(\{\d+\})+$/g, '').trim();
    if (bare !== uk && CYR.test(bare) && !/\{\d+\}/.test(bare) && !exact.has(bare)) exact.set(bare, en.replace(/^(\{\d+\})+|(\{\d+\})+$/g, '').trim());
    if (!/\{\d+\}/.test(uk)) continue;
    const parts = uk.split(/\{(\d+)\}/), solid = parts.filter((_, i) => !(i % 2)).join('').replace(/[^А-Яа-яІіЇїЄєҐґ]/g, '').length;
    if (solid < 3) continue; // «{0} на» would swallow half of the screen
    const names = parts.filter((_, i) => i % 2);
    const re = new RegExp(`^${parts.map((p, i) => (i % 2 ? '([\\s\\S]*?)' : p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))).join('')}$`);
    patterns.push({ re, names, en, solid });
  }
  patterns.sort((a, b) => b.solid - a.solid);
  const find = (s, deep) => {
    if (exact.has(s)) return exact.get(s);
    const counted = /^(\d+) (\S+)$/.exec(s); // «35 чатів»
    if (counted && exact.has(counted[2])) return `${counted[1]} ${exact.get(counted[2])}`;
    if (deep > 2) return null;
    if (deep && s.includes(', ')) { // «6 справ, 2 сценарії» inside a longer text
      const parts = s.split(', ').map((x) => find(x, deep + 1));
      if (parts.every((x) => x !== null)) return parts.join(', ');
    }
    for (const p of patterns) {
      const m = p.re.exec(s);
      if (m) return p.en.replace(/\{(\d+)\}/g, (_, n) => { const got = m[p.names.indexOf(n) + 1] ?? ''; return find(flat(got), deep + 1) ?? got; });
    }
    return null;
  };
  return (text) => {
    if (!CYR.test(text)) return null;
    const out = find(flat(text), 0);
    return out === null ? null : `${/^\s/.test(text) ? ' ' : ''}${out}${/\s$/.test(text) ? ' ' : ''}`;
  };
}

function watch(tr) {
  const skip = (el) => !!el?.closest(OWN);
  const word = (node) => { if (skip(node.parentElement)) return; const t = tr(node.nodeValue); if (t !== null) node.nodeValue = t; };
  const hints = (el) => { for (const a of ATTRS) { const v = el.getAttribute(a); if (v) { const t = tr(v); if (t !== null) el.setAttribute(a, t); } } };
  const all = (node) => {
    if (node.nodeType === 3) return word(node);
    if (node.nodeType !== 1) return;
    hints(node);
    const walk = document.createTreeWalker(node, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(); n; n = walk.nextNode()) if (n.nodeType === 3) word(n); else hints(n);
  };
  all(document.body);
  new MutationObserver((list) => {
    for (const m of list) {
      if (m.type === 'childList') m.addedNodes.forEach(all);
      else if (m.type === 'characterData') word(m.target);
      else hints(m.target);
    }
  }).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });
}

/** Dates and numbers that ask for Ukrainian get English. */
function dates() {
  for (const [type, name] of [[Date, 'toLocaleDateString'], [Date, 'toLocaleTimeString'], [Date, 'toLocaleString'], [Number, 'toLocaleString']]) {
    const was = type.prototype[name];
    type.prototype[name] = function (locale, options) { return was.call(this, /^uk/.test(locale) ? 'en-GB' : locale, options); };
  }
}

export async function start() {
  if (!inEnglish()) return;
  try {
    const dict = await (await fetch(new URL('../lang-en.json', import.meta.url))).json();
    dates();
    document.documentElement.lang = 'en';
    const tr = translator(dict); watch(tr);
    globalThis.skynetSay = (t) => tr(String(t)) ?? t; // for what is shown outside of the page: Android's own messages
  } catch (e) { console.warn('lang', e.message); }
}
