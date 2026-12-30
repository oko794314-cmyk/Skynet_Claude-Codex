// This phone's side of the account: the same answers as skynet_core/accounts/client.py gives on a computer.
// The accounts live on the person's computer (opened through a tunnel), on an own server, or on Firebase (fire.js).
import { http, native } from './native.js';
import { secret, saveSecret } from './keep.js';
import { connect } from './fire.js';

const fail = (status, code, message, extra = {}) => Object.assign(new Error(message), { status, code, ...extra });
/** An address that is not our cloud did not answer. Whether the internet works is asked, not guessed: the cloud answers anybody. */
async function off(why) {
  console.warn('account:', secret.account.server, why?.message || why);
  const net = !!home && await http(`https://identitytoolkit.googleapis.com/v1/projects?key=${ours.apiKey}`).then(() => true, () => false);
  return fail(502, 'offline', net || !home ? 'Цей акаунт живе лише на комп’ютері, а комп’ютер не відповідає. Онови там Скайнет, увійди поштою і відкрий новий QR' : 'Телефон зараз без інтернету. Перевір Wi-Fi або мобільні дані');
}
const WITH_DEVICE = new Set(['register', 'login', 'restart', 'by-letter', 'reset', 'claim', 'google/finish']);
let phone = { name: 'Телефон' }, fire = null, home = '', ours = null;

export async function open() {
  phone = await native('device');
  ours = await fetch(new URL('home.json', import.meta.url)).then((r) => (r.ok ? r.json() : null)).catch(() => null); // the same file as on the computer
  home = ours?.apiKey ? ours.url : '';
  const a = secret.account;
  a.known ||= {};
  if (!a.token && home) a.server = home; // signed out: the cloud, not the computer that was scanned long ago
}
export const device = () => ({ name: phone.name, kind: 'phone' });

function cleanServer(url) {
  let u; try { u = new URL(String(url).trim()); } catch { throw fail(400, 'server', 'Не схоже на адресу Скайнета'); }
  const test = globalThis.skynetTest && u.hostname === '127.0.0.1';
  if ((u.protocol !== 'https:' && !test) || u.pathname !== '/' || u.search || u.username) throw fail(400, 'server', 'Адреса має починатися з https://');
  return u.origin;
}
/** Firebase Hosting tells the project's public settings itself; anything else is an accounts server. */
async function firebase() {
  const a = secret.account;
  if (!a.server) return null;
  if (a.site?.url !== a.server) {
    let config = null;
    if (a.server === home) config = ours;
    else {
      let r; try { r = await http(`${a.server}/__/firebase/init.json`); } catch (e) { throw await off(e); }
      if (r.status >= 500) throw await off(r.status);
      try { const c = r.json(); if (r.ok && c.apiKey && c.databaseURL) config = c; } catch { /* a server of ours */ }
    }
    a.site = { url: a.server, config }; await saveSecret();
  }
  if (!a.site.config) return null;
  if (fire?.url !== a.server) { fire?.quiet(); fire = connect(a.server, { ...a.site.config, device: phone.id, pay: a.server === home ? ours.pay : '', free: a.server === home ? freeAt() : '' }, a, saveSecret); }
  return fire;
}
async function print(email) {
  const raw = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${secret.account.server}|${String(email).trim().toLowerCase()}`));
  return [...new Uint8Array(raw)].slice(0, 12).map((x) => x.toString(16).padStart(2, '0')).join('');
}
async function ask(server, token, method, path, body) {
  let r;
  try {
    r = await http(`${server}/v1/${path}`, { method, body: body === undefined || body === null ? null : JSON.stringify(body),
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) } });
    return [r.status, r.json()];
  } catch (e) { throw await off(e); } // no network, or the tunnel answers with a page of its own
}
async function call(method, path, body) {
  const a = secret.account;
  if (!a.server) throw fail(401, 'signed_out', 'Телефон ще не під’єднано');
  if (body && WITH_DEVICE.has(path)) {
    body = { ...body, device: device() };
    if (path === 'login' || path === 'reset') body.known = a.known[await print(body.email || '')] || '';
  }
  const f = await firebase(), token = a.token;
  const [status, d] = f ? await f.handle(method, path, body) : await ask(a.server, token, method, path, body);
  if (d && typeof d === 'object' && !Array.isArray(d)) {
    if (token && token === a.token && (d.signed_out || (status === 401 && d.error?.code === 'signed_out'))) { a.token = ''; await saveSecret(); }
    if (d.token) { a.token = d.token; a.me = d.me.id; a.known[await print(d.me.email)] = d.known || ''; delete d.token; delete d.known; await saveSecret(); }
  }
  if (status >= 400) { const { code, message, ...extra } = d?.error || {}; throw fail(status, code || 'server', message || 'Щось пішло не так', extra); }
  return d;
}

/** Skynet Free: the address (empty: not working yet) and a ticket, which is the key for some hours. */
export const freeAt = () => String(ours?.free || '').replace(/\/+$/, '');
let held = null;
export async function freeTicket(fresh = false) {
  const f = await firebase();
  if (!f || f.url !== home) throw fail(400, 'signin', 'Безкоштовна модель працює з акаунтом Скайнета. Увійди в акаунт');
  if (fresh || !held || held.acc !== secret.account.fire?.acc || held.at < Date.now() - 11 * 36e5) held = { ...await f.free(), at: Date.now() };
  return held;
}

/** The computer's screen as it changes: fn({id, jpeg, at}) until `signal`. */
export async function watchPc(pc, signal, fn) { const f = await firebase(); if (f) await f.watchPc(pc, signal, fn); }

/** What a QR or a typed line means: {base, code}. A bare code belongs to the server the phone already knows. */
export function readCode(text) {
  const line = String(text).trim(), m = line.match(/^(https?:\/\/[^/\s]+)\/d#([A-Za-z0-9-]{8,9})$/);
  if (m) return { base: cleanServer(m[1]), code: m[2] };
  if (/^[A-Za-z0-9]{4}-?[A-Za-z0-9]{4}$/.test(line)) return { base: (secret.account.token && secret.account.server) || home || secret.account.server, code: line };
  throw fail(400, 'code', 'Це не код Скайнета. Відкрий на комп’ютері Акаунт → Пристрої → Додати пристрій');
}
let old = null; // where the phone was signed in before a new code; comes back if the code does not work out
/** Shows the code to its server. The key of the present account never goes to an address from a QR. */
export async function join({ base, code }) {
  if (!base) throw fail(400, 'server', 'Для цього акаунта наведи камеру на QR з комп’ютера');
  old = structuredClone(secret.account);
  if (base !== old.server) { fire?.quiet(); fire = null; secret.account = { server: base, token: '', known: old.known }; }
  else secret.account.token = '';
  try { return await call('POST', 'claim', { code }); } catch (e) { await back(); throw e; }
}
export async function back() { if (old) { fire?.quiet(); fire = null; secret.account = old; old = null; await saveSecret(); } }
export async function joined(ticket) {
  const d = await call('POST', 'wait', { id: ticket.id, secret: ticket.secret });
  if (d.status === 'approved') {
    // the computer's address changes with every opening: this phone's former place in the same account is given back
    if (old?.token && old.token !== 'firebase' && old.me === d.me.id) ask(secret.account.server, old.token, 'POST', 'logout', {}).catch(() => {});
    old = null; await saveSecret();
  }
  else if (d.status !== 'pending') await back();
  return d;
}

export async function route(method, path, body) {
  const a = secret.account;
  if (path === 'session') {
    const out = { signed_in: !!a.token, server: a.server || '', device: device(), shared: '' };
    if (out.signed_in) {
      try { out.me = await call('GET', 'me'); }
      catch (e) { if (!secret.account.token) Object.assign(out, { signed_in: false, removed: true }); else out.problem = e.message; }
    }
    return out;
  }
  if (path === 'info') return a.server ? { ...await call('GET', 'info'), google: '' } : {}; // Google sends its answer to a computer only
  if (path === 'server' && method === 'PUT') {
    const was = structuredClone(a), url = body.url ? cleanServer(body.url) : '';
    if (url !== a.server) { fire?.quiet(); fire = null; secret.account = { server: url, token: '', known: a.known }; }
    if (url) {
      try { if ((await call('GET', 'info')).skynet !== 'accounts') throw fail(400, 'server', 'За цією адресою немає Скайнета'); }
      catch (e) { secret.account = was; throw e; }
    }
    await saveSecret(); return { server: url };
  }
  if (path.startsWith('v1/')) return call(method, path.slice(3), body);
  throw fail(404, 'route', 'На телефоні цього немає');
}
