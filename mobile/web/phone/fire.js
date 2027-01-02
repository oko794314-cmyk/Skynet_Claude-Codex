// Accounts on Firebase without a server of our own: a translation of skynet_core/accounts/fire.py, so that a phone is
// a full device. The same places in the base, the same encryption (seal.js), the same rules (deploy/firebase/rules.py).
import { http, httpStream, native } from './native.js';
import { Keys, b64, random, hex, sha, below, randomCode, newPair, publicOf, boxSeal, boxOpen, rolling, recoveryParts, recoverySeal, recoveryOpen } from './seal.js';

const NOW = { '.sv': 'timestamp' }, PAGE = 25, LETTER = 3600, STEP = 30, INVITE = 120, LOGIN = 180, MAX = 3, CODES = 8, SLOTS = ['1', '2', '3'], LISTEN = 90;
const KINDS = ['pc', 'laptop', 'phone', 'web'], SYNC = ['chat', 'notes', 'note', 'capsule', 'setting', 'task', 'fact', 'scenario'], MAX_ITEM = 4e6, PICTURE = 1.5e6;
class Refusal extends Error { constructor(status, code, message, extra = {}) { super(message); Object.assign(this, { status, code, extra }); } }
class Denied extends Error {}
const offline = () => new Refusal(502, 'offline', 'Немає зв’язку з хмарою. Перевір інтернет');
const OUT = 'Цей пристрій не в акаунті. Увійди ще раз';
const SAID = {
  EMAIL_EXISTS: [409, 'exists', 'Акаунт із цією поштою вже є. Увійди в нього або натисни «Забув пароль»'],
  INVALID_LOGIN_CREDENTIALS: [401, 'wrong', 'Пошта або пароль не підійшли'], INVALID_PASSWORD: [401, 'wrong', 'Пошта або пароль не підійшли'], EMAIL_NOT_FOUND: [401, 'wrong', 'Пошта або пароль не підійшли'],
  USER_DISABLED: [403, 'frozen', 'Цей акаунт заблоковано'], TOO_MANY_ATTEMPTS_TRY_LATER: [429, 'slow_down', 'Забагато спроб. Спробуй за кілька хвилин'],
  RESET_PASSWORD_EXCEED_LIMIT: [429, 'slow_down', 'Забагато листів. Спробуй за годину'], QUOTA_EXCEEDED: [429, 'slow_down', 'Сьогодні листи вже не надсилаються. Спробуй завтра'],
  INVALID_EMAIL: [400, 'email', 'Перевір адресу пошти'], WEAK_PASSWORD: [400, 'password', 'Такий пароль легко вгадати. Візьми довшу фразу'],
  OPERATION_NOT_ALLOWED: [503, 'setup', 'Цей спосіб входу поки не працює'], ADMIN_ONLY_OPERATION: [503, 'setup', 'Вхід тимчасово не працює. Спробуй пізніше'],
};
const table = (v) => (Array.isArray(v) ? Object.fromEntries(v.map((x, i) => [i, x]).filter(([, x]) => x)) : v && typeof v === 'object' ? v : {});
const short = async (uid) => (await sha(uid)).slice(0, 16);
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const pretty = (codes) => codes.map((c) => `${c.slice(0, 5)}-${c.slice(5)}`);
const TARIFFS = ['Про', 'Макс', 'Ультра'];
const CONFIRM_TTL = 120, CONFIRM = { remove: 'прибрати пристрій', unlock: 'відкрити особисті дані', recovery: 'створити нові запасні коди' };
/** The paid tariff that is on; '' for none. The date is typed as seconds or milliseconds. */
const tariff = (info, at) => { let until = +info?.until || 0; if (until > 1e11) until /= 1000; return info?.plan && until > at ? String(info.plan).slice(0, 30) : ''; };
const invited_ = async (code) => (await sha(`skynet/invite/${code}`)).slice(0, 40);
const cleanCode = (c) => String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

function cleanEmail(e) {
  e = String(e || '').trim().toLowerCase();
  if (e.length > 254 || !/^[^@\s]+@[^@\s]+\.[^@\s.]{2,}$/.test(e)) throw new Refusal(400, 'email', 'Перевір адресу пошти');
  return e;
}
function cleanPassword(p) {
  p = String(p || '');
  if (p.length < 8) throw new Refusal(400, 'password', 'Пароль має бути від 8 символів');
  if (p.length > 200) throw new Refusal(400, 'password', 'Пароль задовгий');
  if (new Set(p).size < 5 || /^(password|qwerty|skynet|пароль|йцукен)?\d*$/i.test(p)) throw new Refusal(400, 'password', 'Такий пароль легко вгадати. Візьми кілька слів або довшу фразу');
  return p;
}
const cleanDevice = (d) => [String(d?.name || '').replace(/[\x00-\x1f\u202a-\u202e\u2066-\u2069]/g, '').trim().slice(0, 40) || 'Новий пристрій', KINDS.includes(d?.kind) ? d.kind : 'pc'];
function cleanProfile(old, patch) {
  const out = { ...old };
  if ('name' in patch) out.name = String(patch.name || '').trim().slice(0, 40);
  if ('avatar' in patch) {
    const a = String(patch.avatar || '');
    if (a && (a.length > PICTURE || !/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(a))) throw new Refusal(400, 'picture', 'Не вдалося зберегти фото: візьми менше зображення');
    out.avatar = a;
  }
  if ('banner' in patch) { // only a picture of their own; a ready background is a setting
    const v = patch.banner?.value;
    if (!patch.banner) delete out.banner;
    else if (patch.banner.kind !== 'image' || typeof v !== 'string' || v.length > PICTURE || !/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(v)) throw new Refusal(400, 'picture', 'Не вдалося зберегти банер: візьми інше зображення');
    else out.banner = { kind: 'image', value: v };
  }
  return out;
}

/** `box` is the part of the phone's protected memory that belongs to the account; `save` writes it down. */
export function connect(url, cfg, box, save) {
  const st = (box.fire ||= {}); // uid, refresh: this device; acc, key, slot: the account; keys: accounts it may return to
  st.keys ||= {};
  const test = globalThis.skynetTest && cfg.emulator;
  const AUTH = test ? `${test}/identitytoolkit.googleapis.com/v1` : 'https://identitytoolkit.googleapis.com/v1';
  const TOKEN = test ? `${test}/securetoken.googleapis.com/v1/token` : 'https://securetoken.googleapis.com/v1/token';
  const base = new URL(cfg.databaseURL), tokens = new Map(), waiting = new Map(), choices = new Map();
  let offset = 0, live = null, liveAt = 0, askedAt = 0, seenAt = 0, streaming = false, line = null, invite = null, knocks = [], pushing = Promise.resolve(), judging = null, sealed = null;
  const mailed = new Set(); // accounts a letter for a lost device was sent to
  const now = () => Date.now() / 1000 + offset;

  /* ---------- talking to Google ---------- */
  async function send(to, init) {
    let r; try { r = await http(to, init); } catch { throw offline(); }
    if (r.date) { const d = (Date.parse(r.date) + 500 - Date.now()) / 1000; offset = Math.abs(d) > 2 ? d : 0; }
    return r;
  }
  async function auth(action, body) {
    const r = await send(`${AUTH}/accounts:${action}?key=${cfg.apiKey}`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Firebase-Locale': 'uk' }, body: JSON.stringify(body) });
    let d; try { d = r.json(); } catch { throw offline(); }
    if (r.status === 200) return d;
    const code = String(d.error?.message || '').split(' ')[0];
    throw new Refusal(...(SAID[code] || [502, 'firebase', 'Не вдалося увійти. Спробуй ще раз']));
  }
  async function token(who, fresh = false) {
    const known = tokens.get(who.refresh);
    if (known && known[1] > Date.now() + 60000 && !fresh) return known[0];
    const r = await send(`${TOKEN}?key=${cfg.apiKey}`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: String(new URLSearchParams({ grant_type: 'refresh_token', refresh_token: who.refresh })) });
    if (r.status >= 500 || r.status === 429) throw offline();
    if (r.status !== 200) throw new Refusal(401, 'signed_out', OUT);
    const d = r.json();
    tokens.delete(who.refresh);
    who.refresh = d.refresh_token;
    tokens.set(who.refresh, [d.id_token, Date.now() + d.expires_in * 1000]);
    return d.id_token;
  }
  function person(a) {
    tokens.set(a.refreshToken, [a.idToken, Date.now() + (+a.expiresIn || 3600) * 1000]);
    return { uid: a.localId, refresh: a.refreshToken, email: a.email || '' };
  }
  async function device() {
    if (st.refresh) { try { await token(st); return st; } catch (e) { if (e.code !== 'signed_out') throw e; } }
    const me = person(await auth('signUp', { returnSecureToken: true }));
    Object.assign(st, { uid: me.uid, refresh: me.refresh }); await save();
    return st;
  }
  async function db(method, path, who, body, query = {}) {
    const u = new URL(`/${path}.json`, base);
    base.searchParams.forEach((v, k) => u.searchParams.set(k, v));
    Object.entries({ ...query, auth: await token(who), ...(method === 'GET' ? {} : { print: 'silent' }) }).forEach(([k, v]) => u.searchParams.set(k, v));
    const r = await send(u.href, { method, headers: { 'Content-Type': 'application/json' }, body: method === 'GET' || method === 'DELETE' ? null : JSON.stringify(body) });
    if (r.status === 401 || r.status === 403) throw new Denied(path);
    if (r.status === 402 || (r.status === 503 && /quota/i.test(r.text))) throw new Refusal(503, 'quota', 'Хмара зараз перевантажена. Спробуй пізніше');
    if (r.status >= 400) throw offline();
    return method === 'GET' ? r.json() : null;
  }
  async function mine(method, path, body, query) {
    try { return await db(method, `a/${st.acc}${path && `/${path}`}`, st, body, query); }
    catch (e) { if (e instanceof Denied) await why(); throw e; }
  }
  async function why() {
    let info;
    try { info = await db('GET', `a/${st.acc}/info`, st); } catch (e) { if (e instanceof Denied) throw new Refusal(401, 'signed_out', 'Цей пристрій прибрали з акаунта'); throw e; }
    if (info?.frozen) throw new Refusal(403, 'frozen', 'Цей акаунт заблоковано');
  }
  const keys = () => { if (sealed?.acc !== st.acc || sealed.was !== st.key) { sealed = new Keys(st.acc, st.key); sealed.was = st.key; } return sealed; };

  /* ---------- a new account ---------- */
  function hold(what) {
    for (const [k, v] of waiting) if (v.until <= now()) waiting.delete(k);
    const id = hex(random(8)), secret = hex(random(24));
    waiting.set(id, { ...what, secret });
    return { pending: true, id, secret };
  }
  const isConfirmed = async (p) => !!(await auth('lookup', { idToken: await token(p) })).users?.[0]?.emailVerified;
  // the base still has the rules from before 2026-12-24: there the account appears after the link in the letter is opened
  async function confirm(p, name, dev, profile) {
    await auth('sendOobCode', { requestType: 'VERIFY_EMAIL', idToken: await token(p) });
    return { ...hold({ why: 'letter', person: p, name, device: dev, profile, until: now() + LETTER }), letter: true, email: p.email };
  }
  async function register(b) {
    const email = cleanEmail(b.email), password = cleanPassword(b.password);
    cleanProfile({}, b.profile || {});
    return create(person(await auth('signUp', { email, password, returnSecureToken: true })), b.name || '', b.device, b.profile, password);
  }
  /** The only device of the account is lost: a letter shows that the address is theirs, and then the password lets in. */
  async function byLetter(b) {
    const p = await byPassword(cleanEmail(b.email), b.password);
    if (await isConfirmed(p)) { // only a letter opened just now says anything: an address confirmed long ago would make this the password alone
      if (!mailed.has(p.uid)) throw new Refusal(409, 'confirmed', 'Пошту вже підтверджено раніше, тож лист нічого не доведе. Увійди запасним кодом');
      const out = await login(b, true);
      if (out.me) await mine('PUT', 'live/ask', null).catch(() => {}); // its own request from a minute ago: nobody has to answer it now
      return out;
    }
    if (b.send) { await auth('sendOobCode', { requestType: 'VERIFY_EMAIL', idToken: await token(p) }); mailed.add(p.uid); }
    return { letter_sent: true };
  }
  /** Nobody is left in the account and nothing opens its data: the person starts it from an empty page. */
  async function restart(b) {
    const p = await byPassword(cleanEmail(b.email), b.password);
    try { await db('DELETE', `a/${p.uid}`, p); }
    catch (e) { if (e instanceof Denied) throw new Refusal(409, 'busy', 'В акаунті ще є пристрій. Увійди через нього або запасним кодом'); throw e; }
    return create(p, b.name || '', b.device, null, String(b.password));
  }
  const rowOf = async (k, uid, name, kind, more = {}) => ({ uid, name: await k.seal(name, `device/${uid}`), kind, at: NOW, ...more });
  async function create(p, name, dev, profile = null, password = '') {
    const me = await device(), acc = p.uid, key = b64(random(32)), k = new Keys(acc, key), [priv, pub] = await newPair(), [title, kind] = cleanDevice(dev);
    const data = cleanProfile({ name: '', avatar: '' }, { ...(profile || {}), name: name || profile?.name || '' });
    await token(p, true); // an old one does not know that the address was confirmed
    const first = randomCode(10), [entry, shut] = await recoverySeal(acc, first, key);
    try {
      await db('PATCH', `a/${acc}`, p, { created: NOW, pub, card: await k.seal({ email: p.email, google: false }, 'card'), [`recovery/${entry}`]: shut,
        profile: await k.seal(data, 'profile', true), log: await k.seal([[now(), 'created', ''], [now(), 'device_added', title]], 'log'),
        'devices/1': await rowOf(k, me.uid, title, kind), 'live/secret': await k.seal({ code: hex(random(20)), box: priv }, 'secret') });
    } catch (e) { if (!(e instanceof Denied)) throw e; if (!await isConfirmed(p)) return confirm(p, name, dev, profile); throw new Refusal(409, 'exists', 'Акаунт із цією поштою вже є. Увійди в нього'); }
    const out = await entered(acc, key, '1');
    out.me.recovery_left = CODES; // one is there, the rest are on the way
    return { ...out, recovery: spares(CODES - 1).then((more) => { keep(password); return [...pretty([first]), ...more]; }) }; // a promise: a phone needs several seconds for them, and the person is in already
  }
  /** The account key once more: closed with the password, for the time when no device is left, and with this phone's own number,
      so that the same phone comes back with the password after the app was installed again. In the background: it is slow. */
  async function keep(password) {
    const { acc, key, uid } = st, own = cfg.device && `device/${cfg.device}`;
    try { if (password) { const [, shut] = await recoverySeal(acc, `password/${password.slice(0, 200)}`, key); if (st.acc === acc) await mine('PUT', 'pass', shut); } } catch { /* older rules have no such place */ }
    try {
      if (!own || st.acc !== acc) return;
      const [h, shut] = await recoverySeal(acc, own, key), old = await keys().open(await mine('GET', 'live/secret'), 'secret');
      if (st.acc === acc) await mine('PATCH', '', { [`recovery/${h}`]: shut, 'live/secret': await keys().seal({ ...old, back: { ...Object.fromEntries(Object.entries(old.back || {}).filter(([, x]) => x !== h)), [uid]: h } }, 'secret') });
    } catch { /* next time */ }
  }
  const opened = async (acc, p, path, words) => { // the account key from one of its closed copies, or nothing
    const [h, lock] = await recoveryParts(acc, words), shut = await db('GET', `a/${acc}/${path || `recovery/${h}`}`, p).catch((e) => { if (e instanceof Denied) return null; throw e; });
    return [shut ? await recoveryOpen(acc, lock, shut).catch(() => '') : '', h];
  };
  async function entered(acc, key, slot) {
    quiet();
    Object.assign(st, { acc, key, slot }); st.keys[acc] = key; await save();
    return { token: 'firebase', known: '', me: await me() };
  }
  async function forget(acc) { quiet(); delete st.keys[acc]; delete st.acc; delete st.key; delete st.slot; await save(); }

  /* ---------- signing in ---------- */
  const byPassword = async (email, password) => person(await auth('signInWithPassword', { email, password: String(password || '').slice(0, 200), returnSecureToken: true }));
  async function login(b, proved = false) {
    const p = await byPassword(cleanEmail(b.email), b.password), acc = p.uid, [name, kind] = cleanDevice(b.device), self = await device(), replace = String(b.replace || '');
    const [pub, info, raw] = await Promise.all(['pub', 'info', 'devices'].map((x) => db('GET', `a/${acc}/${x}`, p))), rows = table(raw);
    if (info?.frozen) throw new Refusal(403, 'frozen', 'Цей акаунт заблоковано');
    if (!pub) return create(p, '', b.device, null, String(b.password)); // registered with Firebase, but the app was closed at that moment
    let slot = SLOTS.find((s) => rows[s]?.uid === self.uid) || '';
    if (!slot && replace) for (const s of SLOTS) if (rows[s] && (await short(rows[s].uid)) === replace) slot = s;
    if (Object.keys(rows).length < seats(info)) slot ||= SLOTS.find((s) => !rows[s]) || '';
    await who(p, cleanEmail(b.email));
    let key = st.keys[acc];
    const many = Object.keys(rows).length, sure = many === 1 && await isConfirmed(p);
    // while another device is in the account, it is asked (Skynet Defense), even if this one has the key or the password opens it.
    // Without the question: nobody else is in, or the only one is lost and a letter was opened just now
    const others = Object.values(rows).some((d) => d.uid !== self.uid), free = proved || !others;
    if (!key && free) [key] = await opened(acc, p, 'pass', `password/${String(b.password).slice(0, 200)}`);
    if (key && free) {
      if (!slot) throw await full(new Keys(acc, key), rows);
      try {
        await db('PUT', `a/${acc}/devices/${slot}`, p, await rowOf(new Keys(acc, key), self.uid, name, kind));
        const out = await entered(acc, key, slot); await note('device_added', name); keep(String(b.password)); return out;
      } catch (e) { if (!(e instanceof Denied)) throw e; delete st.keys[acc]; await save(); }
    }
    if (b.recovery) {
      const [entry, lock] = await recoveryParts(acc, cleanCode(b.recovery).slice(0, 20)), shut = await db('GET', `a/${acc}/recovery/${entry}`, p);
      if (!shut) throw new Refusal(401, 'bad_code', 'Код не підійшов');
      key = await recoveryOpen(acc, lock, shut);
      if (!slot) throw await full(new Keys(acc, key), rows);
      await db('PATCH', `a/${acc}`, p, { [`devices/${slot}`]: await rowOf(new Keys(acc, key), self.uid, name, kind, { via: entry }), [`recovery/${entry}`]: null });
      const out = await entered(acc, key, slot); await note('recovery_used', name); keep(String(b.password)); return out;
    }
    async function askFirst() {
      if (!many) return { need_recovery: true };
      const code = cleanCode(b.code).slice(0, 20), held = await knock(p, pub, name, kind, code, replace);
      waiting.get(held.id).password = String(b.password);
      if (!code) return { ...held, alone: many === 1, sure };
      for (let i = 0; i < 25; i++) { // a trusted device checks the code: only they know the secret it is made from
        await pause(1000);
        const out = await wait(held.id, held.secret);
        if (out.status === 'approved') return out;
        if (out.status !== 'pending') throw new Refusal(401, 'bad_code', 'Код не підійшов');
      }
      throw new Refusal(504, 'nobody', 'Код перевіряє твій інший пристрій. Відкрий на ньому Скайнета й спробуй ще раз');
    }
    if (cfg.device && !b.code) { // the same phone after the app was installed again: it takes its former place
      const [mineKey, via] = await opened(acc, p, '', `device/${cfg.device}`);
      if (mineKey) {
        const was = (await devicesOf(new Keys(acc, mineKey), rows)).filter((d) => d.kind === kind && d.name === name).map((d) => d.id);
        for (const s of SLOTS) if (rows[s] && was.includes(await short(rows[s].uid))) slot = s;
        if (!slot) throw await full(new Keys(acc, mineKey), rows);
        if (others && !was.length) return askFirst();
        await db('PATCH', `a/${acc}`, p, { [`devices/${slot}`]: await rowOf(new Keys(acc, mineKey), self.uid, name, kind, { via }), [`recovery/${via}`]: null });
        const out = await entered(acc, mineKey, slot); await note('device_added', name); keep(String(b.password)); return out;
      }
    }
    return askFirst();
  }
  async function knock(p, pub, name, kind, code, replace) {
    const acc = p.uid, self = await device(), [priv, point] = await newPair(), number = 10 + below(90);
    const held = hold({ why: 'login', person: p, private: priv, until: now() + LOGIN, path: `a/${acc}/answer` });
    const shut = await boxSeal(pub, { name, kind, number, ...(code ? { code, replace } : {}) });
    for (let tries = 0; ; tries++) {
      const gate = await db('GET', `a/${acc}/gate`, p), t = now() * 1000, fresh = !gate || gate.since < t - 9e5;
      if (!fresh && gate.n >= 12) throw new Refusal(429, 'slow_down', `Забагато спроб. Спробуй за ${Math.max(1, Math.round((gate.since + 9e5 - t) / 60000))} хв`);
      try {
        await db('PATCH', `a/${acc}`, p, { gate: { since: fresh ? NOW : gate.since, n: fresh ? 1 : gate.n + 1, at: NOW }, 'live/ask': { id: held.id, uid: self.uid, pub: point, box: shut, at: NOW } });
        break;
      } catch (e) {
        if (!(e instanceof Denied)) throw e;
        if (tries === 2) throw new Refusal(429, 'slow_down', 'Забагато спроб поспіль. Спробуй за хвилину');
        await pause(2000);
      }
    }
    return { ...held, number, ttl: LOGIN };
  }
  const seats = (info) => (tariff(info, now()) === 'Про' ? 1 : MAX);
  const full = async (k, rows) => new Refusal(409, 'device_limit', Object.keys(rows).length < MAX ? 'У тарифі «Про» лише один пристрій. Щоб перейти на інший, вийди з акаунта на тому' : `На акаунті вже ${MAX} пристрої. Прибери один, щоб додати новий`, { devices: await devicesOf(k, rows) });
  /** The address of the account, for the admin's list. A base with older rules has no such place. */
  const who = async (p, email) => { try { await db('PUT', `who/${p === st ? st.acc : p.uid}`, p, { email, at: NOW }); } catch { /* not worth a refusal */ } };
  const boss = () => db('GET', `admins/${st.acc}`, st).then((x) => x === true, () => false);
  async function setTariff(title) {
    if (title && !TARIFFS.includes(title)) throw new Refusal(422, 'plan', 'Немає такого тарифу');
    try { await mine('PATCH', 'info', { plan: title || null, until: title ? Math.round((now() + 30 * 86400) * 1000) : null }); }
    catch (e) { if (e instanceof Denied) throw new Refusal(403, 'denied', 'Це може лише адміністратор'); throw e; }
    return me();
  }
  const devicesOf = (k, rows, seen) => Promise.all(Object.entries(rows).sort((a, b) => a[1].at - b[1].at).map(async ([slot, d]) => ({
    id: await short(d.uid), name: await k.open(d.name, `device/${d.uid}`).catch(() => 'Невідомий пристрій'), kind: KINDS.includes(d.kind) ? d.kind : 'pc',
    created: d.at / 1000, seen: Math.max(d.at, table(seen)[slot] || 0) / 1000, current: d.uid === st.uid })));
  async function wait(id, secret) {
    const held = waiting.get(String(id));
    if (!held || held.secret !== secret) throw new Refusal(404, 'login', 'Цей запит уже не діє');
    if (held.until < now()) return { status: 'expired' };
    if (held.why === 'letter') {
      if (!await isConfirmed(held.person)) return { status: 'pending' };
      waiting.delete(id);
      return { status: 'approved', ...await create(held.person, held.name, held.device, held.profile) };
    }
    const a = await db('GET', held.path, held.person || await device());
    if (!a || (held.why === 'login' && a.id !== id)) return { status: 'pending', left: Math.max(0, Math.round(held.until - now())) };
    waiting.delete(id);
    const got = a.box ? await boxOpen(held.private, a.box) : {};
    if (a.no === 'full') throw new Refusal(409, 'device_limit', `На акаунті вже ${MAX} пристрої. Прибери один, щоб додати новий`, { devices: got.devices });
    if (a.no) return { status: 'denied' };
    const out = await entered(got.acc, got.key, got.slot);
    await db('DELETE', held.why === 'invite' ? held.path.replace(/\/answer$/, '') : held.path, st).catch(() => {}); // closed for this device alone, and useless by now
    keep(held.password);
    return { status: 'approved', ...out };
  }
  async function claim(b) {
    const name = await invited_(cleanCode(b.code)), self = await device(), [title, kind] = cleanDevice(b.device), number = 10 + below(90), [priv, point] = await newPair();
    try {
      const found = await db('GET', `invites/${name}`, self);
      if (!found || found.claim) throw new Denied();
      await db('PUT', `invites/${name}/claim`, self, { uid: self.uid, pub: point, at: NOW, box: await boxSeal(found.pub, { name: title, kind, number }) });
    } catch (e) { if (e instanceof Denied) throw new Refusal(400, 'invite', 'Код не підійшов або вже згорів. Попроси новий'); throw e; }
    return { ...hold({ why: 'invite', private: priv, until: now() + LOGIN, path: `invites/${name}/answer` }), number, ttl: LOGIN };
  }

  /* ---------- inside the account ---------- */
  async function me() {
    const [rows, seen, card, profile, info, spare, created, inner] = await Promise.all([mine('GET', 'devices'), mine('GET', 'seen'), mine('GET', 'card'), mine('GET', 'profile'), mine('GET', 'info'), mine('GET', 'recovery', undefined, { shallow: 'true' }), mine('GET', 'created'), mine('GET', 'live/secret')]);
    const c = await keys().open(card, 'card'), ways = Object.values((await keys().open(inner, 'secret')).back || {}); let until = +info?.until || 0; if (until > 1e11) until /= 1000;
    const active = !!info?.plan && until > now();
    await who(st, c.email);
    return { admin: await boss(), id: st.acc, email: c.email, email_ok: true, google: !!c.google, profile: await keys().open(profile, 'profile', true), created: created / 1000,
      plan: { title: active ? String(info.plan).slice(0, 30) : 'Безкоштовний', until: active ? until : null, active },
      devices: await devicesOf(keys(), table(rows), seen), max_devices: seats(info), recovery_left: Object.keys(spare || {}).filter((h) => !ways.includes(h)).length };
  }
  async function setProfile(patch) {
    const next = cleanProfile(await keys().open(await mine('GET', 'profile'), 'profile', true), patch);
    await mine('PUT', 'profile', await keys().seal(next, 'profile', true)); return next;
  }
  async function logged(kind, text = '') {
    let rows = []; const was = await mine('GET', 'log');
    try { rows = await keys().open(was, 'log'); } catch { /* starts anew */ }
    return keys().seal([...rows.slice(-49), [Math.round(now()), kind, text]], 'log');
  }
  const note = async (kind, text) => mine('PUT', 'log', await logged(kind, text));
  async function again(password) {
    const email = (await keys().open(await mine('GET', 'card'), 'card')).email;
    try { return await byPassword(email, password); } catch (e) { if (e.code === 'wrong') throw new Refusal(403, 'wrong', 'Пароль не підійшов'); throw e; }
  }
  /* a yes without the password, see the same part of fire.py: the finger on this phone, or another device of the account */
  const sealedNow = async () => keys().open(await mine('GET', 'live/secret'), 'secret');
  async function putSealed(value) { const shut = await keys().seal(value, 'secret'); await mine('PUT', 'live/secret', shut); if (live) live.secret = shut; }
  const isFresh = (req, id) => !!req && req.id === id && now() - req.at > -30 && now() - req.at < CONFIRM_TTL;
  async function askConfirm(what, device) {
    if (!CONFIRM[what]) throw new Refusal(422, 'confirm', 'Це підтверджується лише паролем');
    const rows = Object.values(table(await mine('GET', 'devices'))); let other = false;
    for (const d of rows) if (d.uid !== st.uid && (await short(d.uid)) !== device) other = true;
    if (!other) throw new Refusal(409, 'alone', 'Немає іншого пристрою, який міг би підтвердити. Впиши пароль');
    const req = { id: hex(random(8)), uid: st.uid, what, device, number: 10 + below(90), at: Math.floor(now()) };
    await putSealed({ ...await sealedNow(), ok: req });
    return { id: req.id, number: req.number, ttl: CONFIRM_TTL };
  }
  async function confirmState(id) {
    const req = (await sealedNow()).ok;
    return { status: !isFresh(req, id) ? 'expired' : req.said === true ? 'approved' : req.said === false ? 'denied' : 'pending' };
  }
  async function allow(what, b, device = '') {
    if (b.bio) {
      try { await native('bio', { title: CONFIRM[what] }); } catch (e) { throw new Refusal(403, 'confirm', e.message || 'Не підтверджено'); }
      return;
    }
    if (!b.approval) { await again(b.password); return; }
    const { ok: req, ...rest } = await sealedNow();
    if (!(isFresh(req, String(b.approval)) && req.said === true && req.uid === st.uid && req.what === what && req.device === device)) throw new Refusal(403, 'confirm', 'Підтвердження вже не діє. Спробуй ще раз');
    await putSealed(rest);
  }
  async function confirmAsk() {
    const req = (await secretOf()).ok;
    if (!req || typeof req.said === 'boolean' || req.uid === st.uid || (await short(st.uid)) === req.device || !isFresh(req, req.id)) return [];
    const named = await devicesOf(keys(), table(await mine('GET', 'devices'))), from = await short(req.uid);
    const who = named.find((d) => d.id === from), target = named.find((d) => d.id === req.device)?.name;
    if (!who) return [];
    return [{ id: `ok-${req.id}`, why: 'confirm', text: CONFIRM[req.what] + (target ? ` «${target}»` : ''), device: who.name, kind: who.kind, choices: pick({ id: `ok-${req.id}`, number: req.number }), left: Math.round(req.at + CONFIRM_TTL - now()) }];
  }
  async function say(id, ok, number) {
    const sealed_ = await sealedNow(), req = sealed_.ok;
    if (!isFresh(req, id) || typeof req.said === 'boolean' || req.uid === st.uid || (await short(st.uid)) === req.device) throw new Refusal(404, 'login', 'Цей запит уже не діє');
    req.said = !!ok && number === req.number;
    await putSealed(sealed_);
    return req.said ? { status: 'approved' } : { status: 'denied', wrong_number: !!ok };
  }
  async function newPassword(password) { await again(password); await keep(String(password)); return { ok: true }; }
  async function forgot() {
    const { email } = await keys().open(await mine('GET', 'card'), 'card');
    await auth('sendOobCode', { requestType: 'PASSWORD_RESET', email });
    return { ok: true };
  }
  /** After devices are taken out, the codes they could still show must stop working, and so must their own way back. */
  async function newSecret(...gone) {
    const old = await keys().open(await mine('GET', 'live/secret'), 'secret'), back = old.back || {}, put = {};
    for (const u of gone) if (back[u]) { put[`recovery/${back[u]}`] = null; delete back[u]; }
    return { ...put, 'live/secret': await keys().seal({ ...old, back, code: hex(random(20)) }, 'secret') };
  }
  async function removeDevice(id, b) {
    await allow('remove', b, id);
    const rows = table(await mine('GET', 'devices')); let slot = '';
    for (const s of Object.keys(rows)) if ((await short(rows[s].uid)) === id) slot = s;
    if (!slot) throw new Refusal(404, 'device', 'Такого пристрою вже немає');
    const { uid } = rows[slot], [{ name }] = await devicesOf(keys(), { [slot]: rows[slot] });
    await mine('PATCH', '', { [`devices/${slot}`]: null, [`seen/${slot}`]: null, [`known/${uid}`]: null, [`far/${uid}`]: null, ...await newSecret(uid), log: await logged('device_removed', name) });
    if (uid === st.uid) { await forget(st.acc); return { ok: true, signed_out: true }; }
    return me();
  }
  async function logout() {
    const { acc, key } = st, rows = table(await mine('GET', 'devices')), put = { [`known/${st.uid}`]: true, [`far/${st.uid}`]: null, log: await logged('logout') };
    for (const [s, d] of Object.entries(rows)) if (d.uid === st.uid) { put[`devices/${s}`] = null; put[`seen/${s}`] = null; }
    await mine('PATCH', '', put);
    await forget(acc); st.keys[acc] = key; await save();
    return { ok: true, signed_out: true };
  }
  async function changePassword(was, next) {
    next = cleanPassword(next); const p = await again(was);
    await auth('update', { idToken: await token(p), password: next, returnSecureToken: true });
    const rows = table(await mine('GET', 'devices')), known = (await mine('GET', 'known')) || {}, put = { 'live/ask': null, ...await newSecret(...[...Object.values(rows).map((d) => d.uid), ...Object.keys(known)].filter((u) => u !== st.uid)), log: await logged('password_changed') };
    for (const [s, d] of Object.entries(rows)) if (d.uid !== st.uid) { put[`devices/${s}`] = null; put[`seen/${s}`] = null; put[`far/${d.uid}`] = null; }
    for (const u of Object.keys(known)) put[`known/${u}`] = null;
    await mine('PATCH', '', put); keep(next); return me();
  }
  async function spares(count, put = {}) {
    const { acc, key } = st, codes = Array.from({ length: count }, () => randomCode(10));
    for (const c of codes) { const [h, v] = await recoverySeal(acc, c, key); put[`recovery/${h}`] = v; }
    if (st.acc !== acc) throw offline();
    await mine('PATCH', '', put); return pretty(codes);
  }
  async function newRecovery(b) {
    await allow('recovery', b);
    const put = { log: await logged('recovery_new') };
    const ways = Object.values((await keys().open(await mine('GET', 'live/secret'), 'secret')).back || {});
    for (const h of Object.keys((await mine('GET', 'recovery', undefined, { shallow: 'true' })) || {})) if (!ways.includes(h)) put[`recovery/${h}`] = null;
    return { recovery: await spares(CODES, put) };
  }
  async function erase(password) {
    const p = await again(password);
    await mine('DELETE', ''); await auth('delete', { idToken: await token(p) }); await forget(st.acc);
    return { ok: true, signed_out: true };
  }

  /* ---------- tariffs: the pay desk (deploy/pay) knows prices, the bank and the hardware ---------- */
  const hardware = async (path) => { try { return await native('hardware', { text: `skynet|${path}|${st.acc}|`, at: Math.round(now() * 1000) }); } catch { return null; } };
  async function desk(path, body, proof = true) {
    if (!cfg.pay) throw new Refusal(503, 'closed', 'Оплата ще не працює');
    if (body) body = { ...body, acc: st.acc, token: await token(st), ...(proof ? { hw: await hardware(path) } : {}) };
    const r = await send(`${cfg.pay}/${path}`, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {});
    let d; try { d = r.json(); } catch { throw new Refusal(502, 'offline', 'Каса не відповідає. Спробуй пізніше'); }
    if (r.status >= 400) throw new Refusal(r.status === 401 ? 403 : r.status, d.error || 'pay', d.text || 'Каса не прийняла запит');
    return d;
  }
  /** Skynet Free (deploy/free): a ticket for the model every account has. The same as skynet_core/free.py. */
  async function free() {
    if (!st.acc) throw new Refusal(400, 'signin', 'Безкоштовна модель працює з акаунтом Скайнета. Увійди в акаунт');
    const r = await send(`${cfg.free}/ticket`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ acc: st.acc, token: await token(st), hw: await hardware('free') }) });
    let d; try { d = r.json(); } catch { /* not our answer */ }
    if (r.status === 200 && d?.ticket) return { ...d, acc: st.acc };
    throw new Refusal(400, d?.error?.code || 'offline', d?.error?.message || 'Безкоштовна модель не відповідає. Спробуй пізніше');
  }
  async function plans() {
    const hw = await hardware('id'), id = { id: hw?.id || '', kind: hw?.kind || '' };
    if (!cfg.pay) return { open: false, plans: {}, sub: null, device: id };
    const [all, own] = await Promise.all([desk('plans'), desk('device', {}).catch((e) => ({ sub: null, problem: e.message }))]);
    return { ...all, ...own, device: id };
  }

  /* ---------- the line to the base: changes come by themselves over one open connection ---------- */
  function quiet() { line?.abort(); line = null; live = null; liveAt = 0; streaming = false; invite = null; knocks = []; seenAt = 0; choices.clear(); }
  async function listen() {
    const mineLine = (line = new AbortController()); let rest = 2000;
    while (!mineLine.signal.aborted && Date.now() - askedAt < LISTEN * 1000) {
      try {
        const u = new URL(`/a/${st.acc}/live.json`, base); base.searchParams.forEach((v, k) => u.searchParams.set(k, v)); u.searchParams.set('auth', await token(st));
        let buf = '';
        const one = new AbortController(), stop = () => one.abort();
        mineLine.signal.addEventListener('abort', stop);
        await httpStream(u.href, { headers: { Accept: 'text/event-stream' }, signal: one.signal }, (text) => {
          buf += text;
          for (let at; (at = buf.indexOf('\n\n')) >= 0;) {
            const block = buf.slice(0, at); buf = buf.slice(at + 2);
            const kind = block.match(/^event: ?(.*)$/m)?.[1], d = block.match(/^data: ?(.*)$/m)?.[1];
            if (kind === 'cancel' || kind === 'auth_revoked') { stop(); return; }
            if (mineLine.signal.aborted || (kind !== 'put' && kind !== 'patch')) { if (Date.now() - askedAt > LISTEN * 1000) stop(); continue; }
            took(kind, JSON.parse(d)); streaming = true; rest = 2000; judge().catch(() => {});
          }
        });
        mineLine.signal.removeEventListener('abort', stop);
      } catch { /* tried again below */ }
      if (line !== mineLine) return;
      streaming = false;
      await pause(rest); rest = Math.min(rest * 2, 60000);
    }
    if (line === mineLine) line = null;
  }
  function took(kind, { path, data }) {
    for (const [p, v] of kind === 'put' ? [[path, data]] : Object.entries(data || {}).map(([k, x]) => [`${path}/${k}`, x])) {
      const way = p.split('/').filter(Boolean);
      if (!way.length) { live = v || {}; continue; }
      const last = way.pop(); let node = (live ||= {});
      for (const w of way) node = (node[w] ||= {});
      if (v === null) delete node[last]; else node[last] = v;
    }
    liveAt = Date.now();
    clearTimeout(telling); telling = setTimeout(() => globalThis.dispatchEvent?.(new Event('account-live')), 120); // the screen hears of it at once (core/session.js)
  }
  let telling = 0;
  async function look() {
    askedAt = Date.now();
    if (!line) listen();
    if (!live || !(streaming || Date.now() - liveAt < 8000)) { live = (await mine('GET', 'live')) || {}; liveAt = Date.now(); }
    return live;
  }

  /* ---------- Skynet Defense ---------- */
  const secretOf = () => keys().open(live.secret, 'secret');
  async function defense() {
    await look();
    if (Date.now() - seenAt > 9e5) { seenAt = Date.now(); await mine('PUT', `seen/${st.slot}`, NOW); }
    await judge();
    const t = now(), requests = (await asks()).filter((a) => !a.code && t < a.until).map((a) => ({ id: a.id, why: a.why, device: a.name, kind: a.kind, choices: pick(a), left: Math.round(a.until - t) })), step = Math.floor(t / STEP);
    requests.push(...await confirmAsk());
    return { code: await rolling((await secretOf()).code, step), left: Math.round(((step + 1) * STEP - t) * 10) / 10, step: STEP, rev: live?.rev || 0, requests };
  }
  function pick(a) {
    if (!choices.has(a.id)) {
      const all = [a.number]; while (all.length < 3) { const n = 10 + below(90); if (!all.includes(n)) all.push(n); }
      for (let i = 2; i > 0; i--) { const j = below(i + 1); [all[i], all[j]] = [all[j], all[i]]; }
      choices.set(a.id, all);
    }
    return choices.get(a.id);
  }
  async function asks() {
    const found = [], out = [];
    if (live?.ask) found.push(['login', live.ask, live.ask.id]);
    if (invite && !invite.answered) {
      if (!invite.claim && now() < invite.until) { const mineInvite = invite, c = await db('GET', `invites/${invite.name}/claim`, st); mineInvite.claim ||= c; }
    }
    knocks = knocks.filter((k) => !k.answered && k.claim.at / 1000 + LOGIN > now());
    for (const one of [...knocks, invite]) if (one?.claim && !one.answered) found.push(['invite', one.claim, one.name.slice(0, 16)]);
    for (const [why_, a, id] of found) {
      try {
        const got = await boxOpen((await secretOf()).box, a.box), [name, kind] = cleanDevice(got);
        out.push({ id, why: why_, uid: String(a.uid), pub: a.pub, until: a.at / 1000 + LOGIN, name, kind, number: Math.trunc(+got.number), code: String(got.code || ''), replace: String(got.replace || '') });
      } catch { /* whoever knows the password can write anything here */ }
    }
    return out;
  }
  /** A sign-in with a Defense code needs no question: the code itself is the yes. */
  function judge() {
    if (!live?.ask) return Promise.resolve();
    return (judging ||= (async () => {
      for (const a of await asks()) {
        if (!a.code || a.until < now()) continue;
        const s = (await secretOf()).code, at = Math.floor(now() / STEP), step = (await rolling(s, at)) === a.code ? at : (await rolling(s, at - 1)) === a.code ? at - 1 : 0;
        try {
          if (!step || await mine('GET', `burned/${step}`)) await answer(a, 'bad_code', 'bad_code');
          else await admit(a, { [`burned/${step}`]: NOW }).catch(async (e) => { if (e.code !== 'device_limit') throw e; await answer(a, 'full', '', { devices: e.extra.devices }); });
        } catch (e) { if (!(e instanceof Denied)) throw e; } // another trusted device was faster
        if (live?.ask?.id === a.id) delete live.ask;
      }
    })().finally(() => { judging = null; }));
  }
  async function admit(a, more = {}) {
    const rows = table(await mine('GET', 'devices')), old = (await mine('GET', 'burned', undefined, { shallow: 'true' })) || {};
    let slot = '';
    for (const s of Object.keys(rows)) if (rows[s].uid === a.uid || (a.replace && (await short(rows[s].uid)) === a.replace)) { slot = s; break; }
    if (Object.keys(rows).length < seats(await mine('GET', 'info'))) slot ||= SLOTS.find((s) => !rows[s]) || '';
    if (!slot) throw await full(keys(), rows);
    const put = { [`devices/${slot}`]: await rowOf(keys(), a.uid, a.name, a.kind), [`seen/${slot}`]: null, log: await logged(a.code ? 'device_added' : 'approved', a.name), ...more };
    for (const s of Object.keys(old)) if (+s < now() / STEP - 20) put[`burned/${s}`] = null;
    await answer(a, '', '', { acc: st.acc, key: st.key, slot }, put);
  }
  async function answer(a, no, event, value = null, more = {}) {
    const put = { ...more }; if (event) put.log = await logged(event, a.name);
    const said = { ...(no ? { no } : {}), ...(value ? { box: await boxSeal(a.pub, value) } : {}) };
    if (a.why === 'login') return mine('PATCH', '', { ...put, 'live/ask': null, answer: { id: a.id, ...said } });
    if (Object.keys(put).length) await mine('PATCH', '', put);
    const one = [...knocks, invite].find((i) => i?.name.slice(0, 16) === a.id);
    await db('PUT', `invites/${one.name}/answer`, st, said); one.answered = true;
  }
  async function decide(id, ok, number) {
    await look();
    if (String(id).startsWith('ok-')) return say(String(id).slice(3), ok, number);
    const a = (await asks()).find((x) => x.id === id && !x.code && x.until > now()), gone = () => new Refusal(404, 'login', 'Цей запит уже не діє');
    if (!a) throw gone();
    const good = ok && number === a.number;
    try { await (good ? admit(a) : answer(a, 'denied', 'denied')); } catch (e) { if (e instanceof Denied) throw gone(); throw e; }
    if (a.why === 'login' && live) delete live.ask;
    return good ? { status: 'approved' } : { status: 'denied', wrong_number: ok };
  }

  /* ---------- the code for a new device ---------- */
  async function newInvite() {
    const rows = table(await mine('GET', 'devices'));
    if (Object.keys(rows).length >= seats(await mine('GET', 'info'))) throw await full(keys(), rows);
    await burn();
    const code = randomCode(8); await look();
    const pub = await publicOf((await secretOf()).box), name = await invited_(code), until = now() + INVITE;
    await db('PUT', `invites/${name}`, st, { p: st.acc, pub, until: Math.round(until * 1000) });
    invite = { name, until, claim: null, answered: false };
    const nice = `${code.slice(0, 4)}-${code.slice(4)}`;
    return { id: name.slice(0, 16), code: nice, ttl: INVITE, url: `${url}/d#${nice}` };
  }
  /** The code works no more. A device that has shown it already keeps waiting: closing the QR must not take the question away. */
  async function burn() {
    const one = invite; invite = null;
    if (!one || one.answered) return;
    one.claim ||= await db('GET', `invites/${one.name}/claim`, st);
    if (one.claim) { knocks.push(one); return; }
    await db('DELETE', `invites/${one.name}`, st).catch((e) => { if (!(e instanceof Denied)) throw e; });
  }

  /* ---------- synced data ---------- */
  async function pull(since) {
    const rows = Object.entries((await mine('GET', 'items', undefined, { orderBy: '"rev"', startAt: String(since + 1), limitToFirst: String(PAGE) })) || {}), items = [];
    for (const [name, row] of rows.sort((a, b) => a[1].rev - b[1].rev)) {
      try { const it = await keys().open(row.d, `item/${name}`, true); items.push({ kind: it.k, id: it.i, updated: it.u, rev: row.rev, data: it.v }); } catch { /* one damaged item must not stop the others */ }
    }
    return { items, rev: rows.reduce((m, [, r]) => Math.max(m, r.rev), since), more: rows.length === PAGE };
  }
  const counters = async () => (await Promise.all([mine('GET', 'live/rev'), mine('GET', 'used')])).map((x) => x || 0);
  /** One write for each item: the rules count every byte and every revision. */
  async function push(items) {
    const [info, [startRev, startUsed]] = await Promise.all([mine('GET', 'info'), counters()]);
    if (tariff(info, now()) === 'Про') throw new Refusal(403, 'plan', 'У тарифі «Про» синхронізації немає: усе лишається на цьому пристрої');
    const saved = [], revs = {}, stale = []; let rev = startRev, used = startUsed;
    for (const { kind, id: raw, data = null, base: was, updated: at } of items.slice(0, 200)) {
      const id = String(raw || '').slice(0, 80), key = `${kind}/${id}`;
      if (!SYNC.includes(kind) || !id) throw new Refusal(400, 'item', 'Невідомий запис');
      if (data !== null && new Blob([JSON.stringify(data)]).size > MAX_ITEM) throw new Refusal(413, 'too_big', 'Розмова завелика для збереження в акаунті');
      const name = await keys().name(kind, id), updated = Math.min(+at || 0, now() + 60), text = await keys().seal({ k: kind, i: id, u: updated, v: data }, `item/${name}`, true);
      let tries = 0;
      for (; tries < 40; tries++) {
        const [oldRev, oldSize] = was === 0 && !tries ? [0, 0] : await Promise.all(['rev', 'size'].map((x) => mine('GET', `items/${name}/${x}`)));
        if (Number.isInteger(was)) { if ((oldRev || 0) > was) { stale.push(key); break; } }
        else if (oldRev && (await keys().open(await mine('GET', `items/${name}/d`), `item/${name}`, true)).u >= updated) break;
        const total = used + text.length - (oldSize || 0);
        try { await db('PATCH', `a/${st.acc}`, st, { [`items/${name}`]: { rev: rev + 1, size: text.length, d: text }, last: name, used: total, 'live/rev': rev + 1 }); }
        catch (e) { // another device wrote in between, or there is no room
          if (!(e instanceof Denied)) throw e;
          await why();
          const before = [rev, used]; [rev, used] = await counters();
          if (tries && before[0] === rev && before[1] === used) throw new Refusal(413, 'full', 'Сховище акаунта заповнене');
          await pause(Math.random() * Math.min(tries, 5) * 100);
          continue;
        }
        rev += 1; used = total; saved.push(id); revs[key] = rev; break;
      }
      if (tries === 40) stale.push(key);
    }
    if (live) live.rev = Math.max(rev, live.rev || 0);
    return { rev, saved, revs, stale };
  }

  /* ---------- the computer from afar: skynet_core/accounts/far.py tells what lies where ---------- */
  const ALIVE = 150; // seconds without a pulse after which the computer is off
  async function computers() {
    const [rows, open] = await Promise.all([mine('GET', 'devices'), mine('GET', 'far', undefined, { shallow: 'true' })]);
    const list = (await devicesOf(keys(), table(rows))), pcs = Object.values(table(rows)).filter((d) => d.uid !== st.uid && (d.kind === 'pc' || d.kind === 'laptop'));
    return Promise.all(pcs.map(async (d) => {
      const { name, kind } = list[list.findIndex((x) => x.created === d.at / 1000)] || {}, on_ = open?.[d.uid] ? await mine('GET', `far/${d.uid}/on`) : null;
      return { id: d.uid, name, kind, allowed: !!on_, online: !!on_ && now() - on_ / 1000 < ALIVE, seen: on_ ? on_ / 1000 : 0 };
    }));
  }
  const pcId = (id) => { if (!/^[A-Za-z0-9]{6,128}$/.test(id || '')) throw new Refusal(400, 'pc', 'Немає такого комп’ютера'); return id; };
  /** What is new since `tip`: usually one answer that goes on. */
  async function hearPc({ pc, tip = 0, pulse = false }) {
    const at = `far/${pcId(pc)}`, [now_, on_] = await Promise.all([mine('GET', `${at}/tip`), pulse ? mine('GET', `${at}/on`) : undefined]), out = { tip: now_ || 0, says: [] };
    if (pulse) Object.assign(out, { allowed: !!on_, online: !!on_ && now() - on_ / 1000 < ALIVE });
    if (!now_ || now_ === tip) return out;
    const slot = now_ % 100, found = tip && Math.floor(now_ / 100) === Math.floor(tip / 100) + 1 ? { [slot]: await mine('GET', `${at}/say/${slot}`) } : table(await mine('GET', `${at}/say`));
    for (const text of Object.values(found)) { try { if (text) out.says.push(await keys().open(text, `${at}/say`, true)); } catch { /* not from this account */ } }
    out.says.sort((a, b) => a.at - b.at); return out;
  }
  async function screenOf({ pc }) {
    const at = `far/${pcId(pc)}/pic`, text = await mine('GET', at);
    return text ? keys().open(text, at, true) : null;
  }
  /** Every new picture the moment the computer puts it there; ends with `signal` or when the line breaks. */
  async function watchPc(pc, signal, fn) {
    const at = `far/${pcId(pc)}/pic`, u = new URL(`/a/${st.acc}/${at}.json`, base); let buf = '', kind = '', next = null, opening = false;
    base.searchParams.forEach((v, k) => u.searchParams.set(k, v)); u.searchParams.set('auth', await token(st));
    const show = async () => { // a slow phone shows the newest picture and skips those in between
      if (opening) return; opening = true;
      while (next) { const text = next; next = null; try { const p = await keys().open(text, at, true); if (!signal.aborted) fn(p); } catch { /* not from this account */ } }
      opening = false;
    };
    return httpStream(u.href, { headers: { Accept: 'text/event-stream' }, signal }, (piece) => {
      buf += piece;
      for (let i; (i = buf.indexOf('\n')) >= 0;) {
        const row = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
        if (row.startsWith('event:')) kind = row.slice(6).trim();
        else if (row.startsWith('data:') && kind === 'put') { const m = JSON.parse(row.slice(5)); if (typeof m.data === 'string') { next = m.data; show(); } }
      }
    });
  }
  async function tellPc({ pc, ...what }) {
    const at = `far/${pcId(pc)}/ask`, id = what.id || hex(random(8)), text = await keys().seal({ ...what, id, at: now() }, at, true);
    for (let n = 0; n < 10; n++) {
      try { await db('PUT', `a/${st.acc}/${at}/${n}`, st, text); return { id }; } catch (e) { if (!(e instanceof Denied)) throw e; } // this place is taken
    }
    await why();
    throw new Refusal(409, 'far', 'Комп’ютер не відповідає. Перевір, чи він увімкнений');
  }

  /* ---------- the same calls as the server ---------- */
  const OPEN = {
    'GET info': async () => ({ skynet: 'accounts', firebase: true, mail: true, letter: true, google: '', public_url: url }),
    'POST mail-code': async (b) => { try { await auth('sendOobCode', { requestType: 'PASSWORD_RESET', email: cleanEmail(b.email) }); } catch (e) { if (e.code !== 'wrong') throw e; } return { ok: true }; },
    'POST register': register, 'POST login': login, 'POST restart': restart, 'POST by-letter': byLetter, 'POST claim': claim, 'POST wait': (b) => wait(b.id, b.secret),
  };
  const INSIDE = {
    'GET me': me, 'PATCH me': setProfile, 'POST delete': (b) => erase(b.password), 'POST logout': logout, 'POST password': (b) => changePassword(b.old, b.new),
    'POST unlock': async (b) => { await allow('unlock', b); return { ok: true }; }, 'POST recovery': newRecovery, 'POST confirm': (b) => askConfirm(String(b.what || ''), String(b.device || '')), 'POST forgot': forgot, 'POST password/new': (b) => newPassword(b.password), 'GET defense': defense, 'POST invite': newInvite, 'DELETE invite': async () => { await burn(); return { ok: true }; },
    'GET events': async () => (await keys().open(await mine('GET', 'log'), 'log')).slice(-20).reverse().map(([at, kind, text]) => ({ at, kind, note: text })),
    'GET plans': plans, 'POST tariff': (b) => setTariff(String(b.plan || '')), 'POST buy': (b) => desk('subscribe', { plan: b.plan }), 'POST unsubscribe': () => desk('cancel', {}, false),
    'GET far': computers, 'POST far/hear': hearPc, 'POST far/screen': screenOf, 'POST far/tell': tellPc,
    'POST sync': (b) => { const run = pushing.catch(() => {}).then(() => push(b.items)); pushing = run; return run; },
  };
  async function route(method, path, body) {
    const [way, query = ''] = path.split('?'), name = `${method} ${way}`, b = body || {};
    if (OPEN[name]) return OPEN[name](b);
    if (!st.acc) throw new Refusal(401, 'signed_out', OUT);
    if (name === 'GET sync') return pull(+new URLSearchParams(query).get('since') || 0);
    if (INSIDE[name]) return INSIDE[name](b);
    const p = way.split('/');
    if (method === 'POST' && p[0] === 'defense' && p.length === 2) return decide(p[1], !!b.ok, b.number);
    if (method === 'POST' && p[0] === 'devices' && p[2] === 'remove') return removeDevice(p[1], b);
    if (method === 'GET' && p[0] === 'confirm' && p.length === 2) return confirmState(p[1]);
    throw new Refusal(404, 'route', 'Немає такої дії');
  }
  async function handle(method, path, body) {
    try { return [200, await route(method, path, body)]; }
    catch (e) {
      if (e instanceof Denied) return [403, { error: { code: 'denied', message: 'Не вдалося. Спробуй ще раз' } }];
      if (!(e instanceof Refusal)) throw e;
      if (e.code === 'signed_out' && st.acc) await forget(st.acc);
      return [e.status, { error: { code: e.code, message: e.message, ...e.extra } }];
    }
  }
  return { url, handle, quiet, watchPc, free };
}
