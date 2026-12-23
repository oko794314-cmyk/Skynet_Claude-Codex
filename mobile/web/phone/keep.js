// Where the phone keeps things. Chats, notes and the plan: the app's own IndexedDB (Android closes it to other apps).
// Everything secret (the account session, the account key, the model keys): Android Keystore, through secret.get and secret.set.
import { native } from './native.js';

let base = null;
const open = () => (base ||= new Promise((yes, no) => {
  const r = indexedDB.open('skynet', 1);
  r.onupgradeneeded = () => ['state', 'chats', 'data', 'files'].forEach((n) => r.result.createObjectStore(n));
  r.onsuccess = () => yes(r.result);
  r.onerror = () => no(new Error('Пам’ять телефона не відкрилась'));
}));
/** Several writes at once: all of them or none. */
export async function write(name, put = {}, remove = []) {
  const t = (await open()).transaction(name, 'readwrite'), s = t.objectStore(name);
  Object.entries(put).forEach(([k, v]) => s.put(v, k)); remove.forEach((k) => s.delete(k));
  await new Promise((yes, no) => { t.oncomplete = yes; t.onerror = t.onabort = () => no(new Error('На телефоні закінчилось місце')); });
}
export async function read(name) {
  const s = (await open()).transaction(name).objectStore(name), keys = s.getAllKeys(), values = s.getAll();
  return new Promise((yes, no) => { values.onsuccess = () => yes(Object.fromEntries(keys.result.map((k, i) => [k, values.result[i]]))); values.onerror = () => no(values.error); });
}
export async function one(name, key) {
  const r = (await open()).transaction(name).objectStore(name).get(key);
  return new Promise((yes, no) => { r.onsuccess = () => yes(r.result); r.onerror = () => no(r.error); });
}

export const secret = {}; // {account: {...}, keys: {provider: {key, base}}}
export async function openSecret() { Object.assign(secret, { account: {}, keys: {} }, JSON.parse((await native('secret.get')) || '{}')); }
let saving = Promise.resolve();
export const saveSecret = () => (saving = saving.catch(() => {}).then(() => native('secret.set', { value: JSON.stringify(secret) })));

export const data = { tasks: [], facts: [], journal: [], usage: [], last: 0 };
export async function openData() { Object.assign(data, await read('data')); }
export const saveData = (...keys) => write('data', Object.fromEntries(keys.map((k) => [k, structuredClone(data[k])])));
export const nextId = () => { data.last += 1; saveData('last'); return data.last; };
