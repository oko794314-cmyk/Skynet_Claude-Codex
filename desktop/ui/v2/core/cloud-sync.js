// What the person makes, kept in their account: chats, notes, capsules, tasks, scenarios, facts about them and the look of the app.
// The account's database holds it encrypted; every signed-in device joins its own copy with it.
//   seen  what this device and the account last agreed on: {key: [print, revision]}, '' = deleted
//   gone  deleted here, the account does not know yet: {key: revision}
//   ids   which account item each task, fact and scenario of the core is: {'task/r5@…': id}
//   skip  belongs to an account that was signed in here before; never moves to the new one by itself
import { store, emit, on, uid, toast } from './lib.js';
import { api, host } from './host.js';
import { session, v1, pushProfile } from './session.js';
import { fromOld } from './sync.js';
import { reloadPrefs } from './prefs.js';
import { restoreScene } from './scene.js';
import { weather } from './weather.js';

const SETTINGS = ['profile', 'home', 'prefs', 'scene', 'persona', 'modes', 'likes', 'city', 'candle'] // not here: apps, volume, permissions — those are this computer's
  .filter((k) => !host.phone || !['home', 'prefs', 'modes', 'candle'].includes(k)); // the phone's Home and sizes are its own
const LISTS = { chat: 'chats', note: 'notes', capsule: 'capsules' };
const CORE = { task: 'plan', fact: 'facts', scenario: 'scenarios' }; // these live in the core; the event tells the tabs to read them again
const SOON = 400; // ms of quiet after a change before it goes to the account
const MAX = 3.9e6; // bytes of one item, a little under the server's limit
export const cloud = { at: 0, busy: false, error: '', chats: 0, notes: 0, tasks: 0, flows: 0, facts: 0, skipped: 0, big: 0, unfit: 0 };

let M = null, alive = new Set(), timer = 0, carry = false;
let core = { task: null, fact: null, scenario: null }; // null: could not be read, so nothing about it may be concluded
const hash = (text) => { // cyrb53: enough to tell «changed» from «not changed»
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) { const c = text.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
};
const keep = () => store.set('sync', M);
const kindOf = (key) => key.slice(0, key.indexOf('/'));
const split = (key) => { const i = key.indexOf('/'); return [key.slice(0, i), key.slice(i + 1)]; };

/* ---------- what is here ---------- */
const message = ({ id, role, text, files, steps, error, stopped, at }) => ({ id, role, text, files, steps, error, stopped, at });
function print(kind, d) {
  if (kind === 'chat') return hash(JSON.stringify([d.title, d.messages.map(message)])); // `at` moves by itself
  return hash(JSON.stringify(d));
}
/** key -> {sig, data}; `data` is null while an answer is still being written. */
function here() {
  const out = new Map(), put = (kind, id, data) => out.set(`${kind}/${id}`, { sig: print(kind, data), data });
  for (const c of store.get('chats', [])) {
    if (!c.messages?.length) continue;
    if (c.messages.some((m) => m.busy)) out.set(`chat/${c.id}`, { sig: null, data: null });
    else put('chat', c.id, { id: c.id, title: c.title, at: c.at || 0, messages: c.messages.map(message) });
  }
  store.get('notes', []).forEach((n) => put('note', n.id, n));
  store.get('capsules', []).filter((c) => !c.agent).forEach((c) => put('capsule', c.id, c)); // Skynet's own one is made anew on each computer
  for (const k of SETTINGS) {
    let v = store.get(k, null);
    if (v === null) continue;
    if (k === 'profile') { v = { ...v }; for (const x of ['name', 'photo', 'banner', 'acc']) delete v[x]; } // those are the account's profile
    put('setting', k, v);
  }
  for (const kind of Object.keys(CORE)) for (const [lid, data] of Object.entries(core[kind] || {})) put(kind, M?.ids?.[`${kind}/${lid}`] || `?${lid}`, data);
  return out;
}
/** Reads the core's lists and gives every new thing an id of its own in the account. */
async function readCore() {
  try { core = await api('/account/local'); } catch { core = { task: null, fact: null, scenario: null }; }
  const hidden = new Set(store.get('tasks-hidden', []));
  for (const lid of Object.keys(core.task || {})) if (hidden.has(lid.split('@')[0])) delete core.task[lid];
  for (const kind of Object.keys(CORE)) {
    if (!core[kind]) continue;
    for (const lid of Object.keys(core[kind])) M.ids[`${kind}/${lid}`] ||= uid();
    for (const k of Object.keys(M.ids)) if (kindOf(k) === kind && !(k.slice(kind.length + 1) in core[kind])) delete M.ids[k];
  }
}
/** Things that were on screen and are not any more were deleted by the person. */
function noteGone(now = here()) {
  if (!M) return now;
  let some = false;
  for (const k of alive) {
    if (now.has(k) || k.startsWith('setting/') || core[kindOf(k)] === null) continue;
    if (M.seen[k]?.[0]) { M.gone[k] = M.seen[k][1]; M.seen[k] = ['', M.seen[k][1]]; some = true; }
    delete M.skip[k];
  }
  for (const k of Object.keys(M.gone)) if (now.has(k)) { delete M.gone[k]; some = true; } // «Повернути»
  alive = new Set(now.keys());
  if (some) keep();
  return now;
}

/** The person deleted it: written down at once, so that closing the window right after does not bring it back. */
export function forget(kind, lid) {
  M ||= store.get('sync', null);
  if (!M?.ids) return;
  for (const [x, id] of Object.entries(M.ids)) {
    if (kindOf(x) !== kind || x.slice(kind.length + 1).split('@')[0] !== lid) continue;
    const k = `${kind}/${id}`;
    if (M.seen[k]?.[0]) { M.gone[k] = M.seen[k][1]; M.seen[k] = ['', M.seen[k][1]]; }
    alive.delete(k);
  }
  keep();
  clearTimeout(timer); timer = setTimeout(syncNow, SOON);
}

/* ---------- what came from the account ---------- */
const FREE = new Set(['title', 'artist', 'text', 'tab', 'name', 'nick', 'bio', 'note', 'persona', 'label', 'error', 'items', 'likes']); // shown escaped
const LINK = new Set(['src', 'photo', 'cover', 'url']);
/** The interface writes some fields into the page as they are, so nothing that looks like markup may arrive in them. */
function safe(v, key = '') {
  if (typeof v === 'string') return FREE.has(key) || (LINK.has(key) ? !v || /^(data:(image|audio)\/[\w.+-]+;[\w=;,.+/-]*|https:\/\/[^\s"'<>`\\]+)$/.test(v) : !/["<>`\\]/.test(v));
  if (Array.isArray(v)) return v.every((x) => safe(x, key));
  if (v && typeof v === 'object') return Object.entries(v).every(([k, x]) => /^[\w.:-]{1,60}$/.test(k) && safe(x, k));
  return true;
}
const good = (kind, id, d) => /^[\w.-]{1,80}$/.test(id) && safe(d, id) && (
  kind === 'setting' ? SETTINGS.includes(id)
    : d && typeof d === 'object' && (kind === 'chat' ? Array.isArray(d.messages) && d.messages.every((m) => m && typeof m.text === 'string' && /^[\w.-]{1,90}$/.test(m.id))
      : kind === 'note' ? Array.isArray(d.items) : kind === 'capsule'));

/** One conversation continued on two devices: every message once, in the order they were written. */
function join(mine, theirs) {
  const all = new Map(theirs.messages.map((m) => [m.id, m]));
  mine.messages.forEach((m) => all.set(m.id, m));
  return { ...theirs, title: mine.title, at: Math.max(mine.at || 0, theirs.at || 0), messages: [...all.values()].sort((a, b) => (a.at || 0) - (b.at || 0)) };
}
/** Tasks, facts and scenarios: the same rules, but each change is made by the core. */
async function applyCore(items) {
  const now = noteGone(), touched = new Set();
  let fresh = 0;
  for (const it of items) {
    const { kind, id, rev, data } = it, k = `${kind}/${id}`;
    if (!core[kind]) { M.missed = true; continue; } // will be read again when the core can keep it
    if (k in M.gone) {
      if (data === null || rev <= M.gone[k]) { if (data === null) { delete M.gone[k]; M.seen[k] = ['', rev]; } continue; }
      delete M.gone[k];
    }
    const local = (key) => Object.keys(M.ids).find((x) => kindOf(x) === kind && M.ids[x] === key)?.slice(kind.length + 1);
    const send = async (lid, value) => {
      const r = await api('/account/local', 'POST', { kind, id: lid || '', data: value && { ...value, key: id } });
      if (lid && lid !== r.id) { delete M.ids[`${kind}/${lid}`]; delete core[kind][lid]; }
      touched.add(kind);
      return r.id;
    };
    const mine = now.get(k);
    let lid = local(id);
    const changed = !!mine && mine.sig !== M.seen[k]?.[0] && !(k in M.skip);
    delete M.skip[k];
    if (data === null) {
      M.seen[k] = ['', rev];
      if (mine && !changed) { await send(lid, null); now.delete(k); }
      continue;
    }
    const sig = print(kind, data);
    if (!mine) { // the same thing written down on both devices before they met is one thing
      const twin = Object.keys(core[kind]).find((x) => !M.seen[`${kind}/${M.ids[`${kind}/${x}`]}`] && print(kind, core[kind][x]) === sig);
      if (twin) { now.delete(`${kind}/${M.ids[`${kind}/${twin}`]}`); M.ids[`${kind}/${twin}`] = id; M.seen[k] = [sig, rev]; now.set(k, { sig, data }); continue; }
    }
    if (mine?.sig === sig) { M.seen[k] = [sig, rev]; continue; }
    let value = data;
    if (changed && kind === 'task') value = { ...mine.data, done: mine.data.done || data.done, days: [...new Set([...mine.data.days, ...(data.days || [])])].sort() };
    else if (changed && kind === 'fact') { M.seen[k] = [sig, rev]; continue; } // ours is the later wording and goes up
    else if (changed) lid = ''; // both changed a scenario: both stay, theirs under a name of its own
    try {
      const at = await send(lid, value), key = `${kind}/${at}`, other = M.ids[key];
      if (changed && kind === 'scenario') { M.ids[key] = uid(); M.seen[k] = [sig, rev]; } // ours keeps the id and goes up
      else if (other && other !== id) { // the core already had it under another id: every device keeps the smaller one
        const [one, drop] = other < id ? [other, id] : [id, other];
        M.ids[key] = one;
        M.seen[k] = [sig, rev];
        const was = M.seen[`${kind}/${drop}`];
        if (was) M.gone[`${kind}/${drop}`] = was[1];
        now.delete(`${kind}/${drop}`);
      } else { M.ids[key] = id; M.seen[k] = [sig, rev]; if (kind === 'scenario') fresh++; }
      delete M.unfit[k];
    } catch (e) {
      if (e.code !== 'unfit') throw e;
      M.seen[k] = ['?', rev]; M.unfit[k] = 1; // a program or a hotkey this computer does not have
    }
  }
  if (!touched.size) return;
  await readCore();
  alive = new Set(here().keys());
  touched.forEach((kind) => emit(CORE[kind]));
  if (fresh) toast(fresh === 1 ? 'Сценарій з іншого пристрою чекає у «Сценаріях»' : `Сценарії з іншого пристрою чекають у «Сценаріях»: ${fresh}`);
}
function apply(items) {
  const now = noteGone(), touched = new Set();
  const lists = Object.fromEntries(Object.entries(LISTS).map(([k, name]) => [k, store.get(name, [])]));
  for (const it of items) {
    const { kind, id, rev } = it, k = `${kind}/${id}`;
    let data = it.data;
    if (kind === 'chat' && data?.msgs && !data.messages) data = fromOld(data); // saved by the previous interface
    if (data !== null && !good(kind, id, data)) { M.seen[k] = ['?', rev]; continue; } // not shown, and ours, if there is one, replaces it
    if (k in M.gone) {
      if (data === null || rev <= M.gone[k]) { if (data === null) { delete M.gone[k]; M.seen[k] = ['', rev]; } continue; }
      delete M.gone[k]; // changed elsewhere after we deleted it: a change is worth more
    }
    const mine = now.get(k), seen = M.seen[k];
    if (mine && !mine.data) continue; // an answer is being written into it; the push will find out and pull again
    const changed = !!mine && mine.sig !== seen?.[0] && !(k in M.skip);
    delete M.skip[k];
    const list = lists[kind], i = list ? list.findIndex((x) => x.id === id) : -1;
    if (data === null) {
      M.seen[k] = ['', rev];
      if (mine && !changed && list) { list.splice(i, 1); touched.add(kind); }
      continue;
    }
    const sig = print(kind, data);
    M.seen[k] = [sig, rev];
    if (mine?.sig === sig) continue;
    if (kind === 'setting') {
      if (changed && seen) continue; // ours is a later choice and goes up; on the first meeting the account is right
      store.set(id, id === 'profile' ? { ...store.get('profile', {}), ...data } : data);
      touched.add(id);
      continue;
    }
    touched.add(kind);
    if (!mine) list.unshift(data);
    else if (kind === 'chat') {
      const paths = new Map(list[i].messages.map((m) => [m.id, m])); // files and shown cards lie on this computer, the account does not know them
      const next = changed ? join(mine.data, data) : data;
      next.messages.forEach((m) => { for (const k of ['paths', 'cards']) if (paths.get(m.id)?.[k] && !m[k]) m[k] = paths.get(m.id)[k]; });
      list[i] = next;
    } else if (changed) list.splice(i + 1, 0, { ...data, id: uid(), title: `${data.title || 'Без назви'} (з іншого пристрою)` }); // both versions stay
    else list[i] = data;
  }
  if (touched.has('chat')) { lists.chat.sort((a, b) => (b.at || 0) - (a.at || 0)); store.set('chats', lists.chat); emit('chats-remote'); }
  if (touched.has('note')) { store.set('notes', lists.note); emit('notes'); }
  if (touched.has('capsule')) { store.set('capsules', lists.capsule); emit('capsules'); }
  if (touched.has('prefs')) reloadPrefs();
  if (touched.has('scene')) restoreScene(store.get('scene', {}));
  if (touched.has('city')) weather.setCity(store.get('city', weather.city));
  if (touched.has('profile')) emit('profile');
  if (touched.has('modes')) emit('modes');
  if (touched.has('home')) emit('home-remote');
  alive = new Set(here().keys());
}

/* ---------- the exchange ---------- */
async function pull() {
  for (let more = true; more;) {
    const p = await v1(`sync?since=${M.rev}`);
    apply(p.items.filter((x) => !(x.kind in CORE)));
    await applyCore(p.items.filter((x) => x.kind in CORE));
    M.rev = p.rev; more = p.more; keep();
  }
}
/** Returns true when the account had something newer and we have to look again. */
async function push() {
  const now = noteGone(), out = [];
  cloud.big = 0;
  for (const [k, v] of now) {
    if (!v.data || v.sig === M.seen[k]?.[0]) continue;
    if (k in M.skip) { if (k.startsWith('setting/') && M.skip[k] !== v.sig) delete M.skip[k]; else continue; }
    const size = new Blob([JSON.stringify(v.data)]).size;
    if (size > MAX) { cloud.big++; continue; }
    out.push({ k, sig: v.sig, size, data: v.data, base: M.seen[k]?.[1] || 0 });
  }
  for (const [k, rev] of Object.entries(M.gone)) out.push({ k, sig: '', size: 0, data: null, base: rev });
  let stale = false;
  while (out.length) {
    const part = [];
    for (let size = 0; out.length && part.length < 50 && (!part.length || size + out[0].size < 8e6);) { size += out[0].size; part.push(out.shift()); }
    const r = await v1('sync', { items: part.map(({ k, data, base }) => { const [kind, id] = split(k); return { kind, id, data, base, updated: Date.now() / 1000 }; }) });
    part.forEach((x) => {
      if (!(x.k in r.revs)) return;
      M.seen[x.k] = [x.sig, r.revs[x.k]];
      if (x.sig === '') delete M.gone[x.k];
    });
    stale ||= r.stale.length > 0;
    keep();
  }
  return stale;
}

export async function syncNow() {
  clearTimeout(timer);
  const me = session.signed && session.me;
  if (!me || !store.onwrite) return; // signed out, or the window is about to reload with other data
  cloud.off = me.plan?.active && me.plan.title === 'Про';
  if (cloud.off) { cloud.error = ''; emit('synced'); return; }
  if (cloud.busy) { timer = setTimeout(syncNow, 300); return; }
  cloud.busy = true;
  let again = 0;
  try {
    M ||= store.get('sync', null) || { acc: null, rev: 0, seen: {}, gone: {}, skip: {} };
    M.ids ||= {}; M.unfit ||= {};
    await readCore();
    if (M.missed && core.task && core.scenario) { M.missed = false; M.rev = 0; }
    if (M.acc !== me.id) {
      const first = !M.acc || carry, now = here(); // carry: the old account was this computer's own, all of it goes on
      carry = false;
      M = { acc: me.id, rev: 0, seen: {}, gone: {}, unfit: {}, ids: M.ids, skip: first ? {} : { ...M.skip, ...Object.fromEntries([...now].map(([k, v]) => [k, v.sig])) } };
      const mine = store.get('profile', {}), add = [!me.profile.avatar && mine.photo && 'photo', !me.profile.banner && mine.banner && 'banner'].filter(Boolean);
      if (first && add.length) pushProfile(add);
    }
    if (!alive.size) { // the first look after a start: a chat we agreed on is not here, so the last write was cut short
      const now = here();
      const lost = Object.keys(M.seen).filter((k) => k.startsWith('chat/') && M.seen[k][0].length > 1 && !now.has(k));
      if (lost.length) { lost.forEach((k) => delete M.seen[k]); M.rev = 0; }
      alive = new Set(now.keys());
      for (const kind of Object.keys(CORE)) { // removed while the window was closed; all of them at once means the core lost its file
        const had = Object.keys(M.seen).filter((k) => kindOf(k) === kind && M.seen[k][0].length > 1);
        if (!core[kind]) continue;
        if (had.length > 1 && !had.some((k) => now.has(k))) { had.forEach((k) => delete M.seen[k]); M.rev = 0; } else had.forEach((k) => alive.add(k));
      }
    }
    await pull();
    for (let i = 0; await push(); i++) {
      if (i > 2) throw new Error('Дані змінюються на іншому пристрої, спробую ще раз');
      if (i) M.rev = 0; // still behind after a normal pull: read everything once more
      await pull();
    }
    const now = here(), n = (kind) => [...now.keys()].filter((k) => k.startsWith(kind) && !(k in M.skip)).length;
    Object.assign(cloud, { at: Date.now(), error: '', chats: n('chat/'), notes: n('note/'), tasks: n('task/'), flows: n('scenario/'), facts: n('fact/'), unfit: Object.keys(M.unfit).length, skipped: Object.keys(M.skip).filter((k) => now.has(k) && !k.startsWith('setting/')).length });
    keep();
  } catch (e) { cloud.error = e.message; again = 8000; }
  cloud.busy = false;
  if (again && session.signed) { clearTimeout(timer); timer = setTimeout(syncNow, again); }
  emit('synced');
}
/** The person wants the things of the previous account in this one too. */
export function takeAll() { if (M) { M.skip = {}; keep(); syncNow(); } }

const WATCHED = new Set([...SETTINGS, ...Object.values(LISTS)]);
on('stored', (key) => { if (WATCHED.has(key) && session.signed) { clearTimeout(timer); timer = setTimeout(syncNow, SOON); } });
for (const e of ['tasks', 'scenarios', 'facts']) on(e, () => { if (host.real && session.signed) { clearTimeout(timer); timer = setTimeout(syncNow, SOON); } });
// what the other devices and the agent changed by itself: every 20 s while the window is looked at, every minute behind
let looked = 0;
const soon = (age) => { if (session.signed && !cloud.busy && Date.now() - looked >= age) { looked = Date.now(); syncNow(); } };
setInterval(() => soon(document.hidden ? 59000 : 19000), 10000);
addEventListener('focus', () => soon(3000)); // coming back to the window shows the news at once
document.addEventListener('visibilitychange', () => { if (!document.hidden) soon(3000); });
on('session', () => { if (session.signed && session.moved) carry = true; if (session.signed && session.me && M?.acc !== session.me.id) syncNow(); });
on('defense', () => { if (M && session.defense?.rev > M.rev) syncNow(); });
on('account-deleted', () => { M = null; alive = new Set(); store.set('sync', null); });
addEventListener('pagehide', () => { if (session.signed) noteGone(); }, true); // before the last write in core/sync.js
