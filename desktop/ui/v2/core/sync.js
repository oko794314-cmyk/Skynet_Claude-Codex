// The core is the memory of the app. Its port is new on every start, so the window's own storage
// is empty each time: the app keeps its things in memory, filled from the core here, and every write goes back.
//   /ui-state  everything the interface keeps, under «v2.<key>» (encrypted on Windows)
//   /chats     conversations, in the shape the previous interface used, so both can open them
import { store, emit } from './lib.js';
import { api, beacon } from './host.js';

const NS = 'v2.';
const LOCAL = new Set(['demo3', 'chats', 'rec']); // chats travel on their own; the rest is this window's business
let dirty = new Set(), timer = 0, known = new Map();

export const fromOld = (c) => ({
  id: c.id, title: c.t || c.title || 'Чат', at: c.at || 0,
  messages: (c.msgs || []).map((m, i) => ({ id: `${c.id}-${i}`, role: m[0] === 'u' ? 'user' : 'assistant', text: String(m[1] ?? ''), at: m[2] || c.at || 0 })),
});
const asRow = (c) => ({ ...c, t: c.title, at: c.at || 0, msgs: c.messages.map((m) => [m.role === 'user' ? 'u' : 'b', m.text || '', m.at || c.at || 0]) });
// what matters for «did it change»: not the half-finished state of an answer still being written
const print = (c) => JSON.stringify([c.title, c.messages.map((m) => [m.text, m.steps?.length, m.error, m.stopped])]);

export async function load() {
  const [state, rows] = await Promise.all([api('/ui-state'), api('/chats')]);
  const saved = Object.keys(state).filter((k) => k.startsWith(NS));
  store.use(new Map(saved.length ? saved.map((k) => [k.slice(NS.length), state[k]]) : Object.entries(store.dump())));
  // a conversation continued in the previous interface has more in «msgs» than in «messages»
  const chats = rows.map((r) => (r.messages && r.messages.length >= (r.msgs || []).length ? r : fromOld(r))).filter((c) => c.id && c.messages?.length)
    .sort((a, b) => (b.at || 0) - (a.at || 0));
  chats.forEach((c) => { delete c.msgs; delete c.t; c.messages.forEach((m) => { delete m.busy; delete m.approval; }); known.set(c.id, print(c)); });
  store.set('chats', chats);
  store.onwrite = (key) => {
    if (key !== 'chats' && LOCAL.has(key)) return;
    dirty.add(key);
    clearTimeout(timer);
    timer = setTimeout(flush, key === 'chats' ? 900 : 300);
    emit('stored', key); // the account wants to know too (core/cloud-sync.js)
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
    const v = store.raw(k);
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

/** Import and «erase everything»: what the window keeps is replaced by `data` ({key: text}). */
export async function replaceAll(data) {
  const old = Object.keys(store.dump()), agreed = store.get('sync', null);
  clearTimeout(timer); dirty = new Set();
  data = { ...data };
  delete data.sync; // where this device stands with the account is not a part of the copy
  if (agreed) { // what is not in the new data was deleted by the person, in the account too
    const has = (key) => { try { return JSON.parse(data[key] || 'null') || []; } catch { return []; } };
    const now = new Set([['chat', 'chats'], ['note', 'notes'], ['capsule', 'capsules']].flatMap(([kind, key]) => has(key).map((x) => `${kind}/${x.id}`)));
    for (const [k, [sig, rev]] of Object.entries(agreed.seen)) if (sig && /^(chat|note|capsule)\//.test(k) && !now.has(k)) { agreed.gone[k] = rev; agreed.seen[k] = ['', rev]; }
    data.sync = JSON.stringify(agreed);
  }
  store.load(data);
  if (!store.onwrite) return; // a plain browser: nothing else to tell
  store.onwrite = null; // nothing written by the dying page may undo this
  const gone = old.filter((k) => k !== 'chats' && !(k in data));
  const set = Object.fromEntries(Object.entries(data).filter(([k]) => k !== 'chats').map(([k, v]) => [NS + k, v]));
  await api('/ui-state', 'PUT', { set, remove: gone.map((k) => NS + k) });
  const chats = JSON.parse(data.chats || '[]'), ids = new Set(chats.map((c) => c.id));
  await api('/chats', 'PUT', { changed: chats.map((c) => asRow({ ...c, at: c.at || Date.now() })), deleted: [...known.keys()].filter((id) => !ids.has(id)) });
}
