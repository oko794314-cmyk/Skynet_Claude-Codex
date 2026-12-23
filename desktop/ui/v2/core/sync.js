// The core is the memory of the app. Its port is new on every start, so the window's own storage
// is empty each time: before anything reads it, we fill it from the core, and every write goes back.
//   /ui-state  everything the interface keeps, under «v2.<key>» (encrypted on Windows)
//   /chats     conversations, in the shape the previous interface used, so both can open them
import { store } from './lib.js';
import { api, beacon } from './host.js';

const PREFIX = 'sk2.', NS = 'v2.';
const LOCAL = new Set(['demo3', 'chats', 'rec']); // chats travel on their own; the rest is this window's business
let dirty = new Set(), timer = 0, known = new Map();

const oldToNew = (c) => ({
  id: c.id, title: c.t || c.title || 'Чат', at: c.at || 0,
  messages: (c.msgs || []).map((m, i) => ({ id: `${c.id}-${i}`, role: m[0] === 'u' ? 'user' : 'assistant', text: String(m[1] ?? ''), at: m[2] || c.at || 0 })),
});
const asRow = (c) => ({ ...c, t: c.title, at: c.at || 0, msgs: c.messages.map((m) => [m.role === 'user' ? 'u' : 'b', m.text || '', m.at || c.at || 0]) });
// what matters for «did it change»: not the half-finished state of an answer still being written
const print = (c) => JSON.stringify([c.title, c.messages.map((m) => [m.text, m.steps?.length, m.error, m.stopped])]);

export async function load() {
  const [state, rows] = await Promise.all([api('/ui-state'), api('/chats')]);
  const saved = Object.keys(state).filter((k) => k.startsWith(NS));
  if (saved.length) {
    Object.keys(localStorage).filter((k) => k.startsWith(PREFIX)).forEach((k) => localStorage.removeItem(k));
    saved.forEach((k) => localStorage.setItem(PREFIX + k.slice(NS.length), state[k]));
  }
  const chats = rows.map((r) => (r.messages ? r : oldToNew(r))).filter((c) => c.id && c.messages?.length)
    .sort((a, b) => (b.at || 0) - (a.at || 0));
  chats.forEach((c) => { delete c.msgs; delete c.t; c.messages.forEach((m) => { delete m.busy; delete m.approval; }); known.set(c.id, print(c)); });
  localStorage.setItem(`${PREFIX}chats`, JSON.stringify(chats));
  store.onwrite = (key) => {
    if (key !== 'chats' && LOCAL.has(key)) return;
    dirty.add(key);
    clearTimeout(timer);
    timer = setTimeout(flush, key === 'chats' ? 900 : 300);
  };
  addEventListener('pagehide', () => flush(true));
  document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); });
}

let failed = false;
export async function flush(leaving = false) {
  clearTimeout(timer);
  if (!dirty.size) return;
  const keys = [...dirty]; dirty = new Set();
  const send = leaving === true ? beacon : api;
  const set = {}, remove = [];
  for (const k of keys.filter((x) => x !== 'chats')) {
    const v = localStorage.getItem(PREFIX + k);
    if (v === null) remove.push(NS + k); else set[NS + k] = v;
  }
  try {
    if (Object.keys(set).length || remove.length) await send('/ui-state', 'PUT', { set, remove });
    if (keys.includes('chats')) {
      const now = store.get('chats', []).filter((c) => c.messages.length), ids = new Set(now.map((c) => c.id));
      const changed = now.filter((c) => known.get(c.id) !== print(c));
      const deleted = [...known.keys()].filter((id) => !ids.has(id));
      if (changed.length || deleted.length) {
        await send('/chats', 'PUT', { changed: changed.map((c) => asRow({ ...c, at: Date.now() })), deleted });
        changed.forEach((c) => known.set(c.id, print(c)));
        deleted.forEach((id) => known.delete(id));
      }
    }
    failed = false;
  } catch (e) {
    keys.forEach((k) => dirty.add(k)); // try again, nothing is lost: it is still in the window
    timer = setTimeout(flush, 4000);
    if (!failed) { failed = true; console.warn('sync', e.message); }
  }
}
