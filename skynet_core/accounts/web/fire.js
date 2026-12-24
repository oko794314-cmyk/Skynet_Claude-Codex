// Skynet Defense on a phone without a server of our own: this page talks to Firebase by itself.
// The same calls and the same encryption as skynet_core/accounts/fire.py and e2e.py; the account key never leaves the devices.
const NOW = { '.sv': 'timestamp' }, STEP = 30, ASK = 180, MAX = 3, SLOTS = ['1', '2', '3'];
const ALPHABET = '23456789BCDFGHJKMNPQRTVWXY', STORE = 'skynet-defense';
const enc = new TextEncoder(), dec = new TextDecoder(), S = crypto.subtle;
const fail = (code, message, status = 400) => Object.assign(new Error(message), { code, status });
const OUT = () => fail('signed_out', 'Цей телефон прибрали з акаунта', 401);

/* ---------- encryption, see e2e.py ---------- */
const b64 = (raw) => { let s = ''; for (const c of new Uint8Array(raw)) s += String.fromCharCode(c); return btoa(s); };
const unb64 = (t) => Uint8Array.from(atob(t), (c) => c.charCodeAt(0));
const join = (...parts) => { const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let at = 0; for (const p of parts) { out.set(p, at); at += p.length; } return out; };
const hex = (raw) => [...new Uint8Array(raw)].map((x) => x.toString(16).padStart(2, '0')).join('');
const random = (n) => crypto.getRandomValues(new Uint8Array(n));
async function lock(secret, info, salt = new Uint8Array()) {
  const base = await S.importKey('raw', secret, 'HKDF', false, ['deriveKey']);
  return S.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt, info: enc.encode(info) }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
class Keys {
  constructor(acc, key) { this.acc = acc; this.aes = lock(unb64(key), 'skynet/data'); }
  async seal(value, where) {
    const iv = random(12);
    return b64(join(iv, new Uint8Array(await S.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(`${this.acc}/${where}`) }, await this.aes, enc.encode(JSON.stringify(value))))));
  }
  async open(text, where) {
    const raw = unb64(text);
    return JSON.parse(dec.decode(await S.decrypt({ name: 'AES-GCM', iv: raw.subarray(0, 12), additionalData: enc.encode(`${this.acc}/${where}`) }, await this.aes, raw.subarray(12))));
  }
}
const CURVE = { name: 'ECDH', namedCurve: 'P-256' };
const newPair = () => S.generateKey(CURVE, true, ['deriveBits']);
const pointOf = async (key) => new Uint8Array(await S.exportKey('raw', key));
async function boxSeal(publicText, value) {
  const theirs = unb64(publicText), mine = await newPair(), point = await pointOf(mine.publicKey), iv = random(12);
  const shared = await S.deriveBits({ name: 'ECDH', public: await S.importKey('raw', theirs, CURVE, false, []) }, mine.privateKey, 256);
  return b64(join(point, iv, new Uint8Array(await S.encrypt({ name: 'AES-GCM', iv }, await lock(shared, 'skynet/box', join(point, theirs)), enc.encode(JSON.stringify(value))))));
}
/** `mine` is our own public point: it takes part in the key. */
async function boxOpen(privateKey, mine, text) {
  const raw = unb64(text), point = raw.subarray(0, 65);
  const shared = await S.deriveBits({ name: 'ECDH', public: await S.importKey('raw', point, CURVE, false, []) }, privateKey, 256);
  return JSON.parse(dec.decode(await S.decrypt({ name: 'AES-GCM', iv: raw.subarray(65, 77) }, await lock(shared, 'skynet/box', join(point, mine)), raw.subarray(77))));
}
async function rolling(secret, step) {
  const at = new Uint8Array(8); new DataView(at.buffer).setBigUint64(0, BigInt(step));
  const mac = new Uint8Array(await S.sign('HMAC', await S.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']), at));
  let n = BigInt('0x' + hex(mac.subarray(0, 16))), out = '';
  for (let i = 0; i < 5; i++) { out += ALPHABET[Number(n % 26n)]; n /= 26n; }
  return out;
}
const sha = async (text) => hex(await S.digest('SHA-256', enc.encode(text)));
const table = (v) => (Array.isArray(v) ? Object.fromEntries(v.map((x, i) => [i, x]).filter(([, x]) => x)) : v || {});

export function connect(cfg) {
  const test = ['127.0.0.1', 'localhost'].includes(location.hostname) && cfg.emulator;
  const AUTH = test ? `${test}/identitytoolkit.googleapis.com/v1` : 'https://identitytoolkit.googleapis.com/v1';
  const TOKEN = test ? `${test}/securetoken.googleapis.com/v1/token` : 'https://securetoken.googleapis.com/v1/token';
  const base = new URL(cfg.databaseURL);
  let me = JSON.parse(localStorage.getItem(STORE) || '{}'), token = '', until = 0, keys = me.acc ? new Keys(me.acc, me.key) : null;
  let offset = 0, live = null, line = null, seen = 0, held = null, judging = false;
  const picks = new Map();
  const keep = () => localStorage.setItem(STORE, JSON.stringify(me));
  const now = () => Date.now() / 1000 + offset;
  const net = async (url, init) => { try { return await fetch(url, init); } catch { throw new Error('Немає зв’язку з інтернетом'); } };

  async function auth() {
    if (token && until > Date.now() + 60000) return token;
    if (me.refresh) {
      const r = await net(`${TOKEN}?key=${cfg.apiKey}`, { method: 'POST', body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: me.refresh }) });
      if (r.ok) { const d = await r.json(); me.refresh = d.refresh_token; keep(); until = Date.now() + d.expires_in * 1000; return (token = d.id_token); }
      if (r.status >= 500 || r.status === 429) throw new Error('Firebase зараз не відповідає');
      const was = me.acc; forget();
      if (was) throw OUT();
    }
    const r = await net(`${AUTH}/accounts:signUp?key=${cfg.apiKey}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"returnSecureToken":true}' });
    if (!r.ok) throw new Error('Firebase не прийняв цей телефон. Спробуй пізніше');
    const d = await r.json();
    me = { uid: d.localId, refresh: d.refreshToken }; keep();
    until = Date.now() + d.expiresIn * 1000;
    return (token = d.idToken);
  }
  const address = async (path, query = {}) => { const u = new URL(`/${path}.json`, base); base.searchParams.forEach((v, k) => u.searchParams.set(k, v)); Object.entries({ ...query, auth: await auth() }).forEach(([k, v]) => u.searchParams.set(k, v)); return u; };
  async function db(method, path, body) {
    const r = await net(await address(path), { method, body: body === undefined ? undefined : JSON.stringify(body) });
    if (r.status === 401 || r.status === 403) throw fail('denied', 'Firebase не дозволив цю дію', 403);
    if (!r.ok) throw new Error('Firebase зараз не відповідає');
    return r.json();
  }
  async function mine(method, path, body) {
    try { return await db(method, `a/${me.acc}${path && '/' + path}`, body); }
    catch (e) {
      if (e.code !== 'denied') throw e;
      let info; try { info = await db('GET', `a/${me.acc}/info`); } catch (x) { if (x.code !== 'denied') throw x; forget(); throw OUT(); }
      if (info?.frozen) throw fail('frozen', 'Цей акаунт заблоковано', 403);
      throw e;
    }
  }
  function hush() { line?.close(); line = null; }
  function forget() { hush(); live = null; keys = null; me = {}; token = ''; localStorage.removeItem(STORE); }

  /** One open line for everything that changes; the page may ask as often as it likes. */
  async function listen() {
    if (line || document.hidden) return;
    const es = line = new EventSource(await address(`a/${me.acc}/live`));
    const stop = () => { es.close(); if (line === es) line = null; };
    const heard = (e) => {
      const { path, data } = JSON.parse(e.data);
      for (const [p, v] of e.type === 'put' ? [[path, data]] : Object.entries(data || {}).map(([k, x]) => [`${path}/${k}`, x])) {
        const way = p.split('/').filter(Boolean);
        if (!way.length) { live = v || {}; continue; }
        const last = way.pop(); let node = (live ||= {});
        for (const w of way) node = (node[w] ||= {});
        if (v === null) delete node[last]; else node[last] = v;
      }
      judge().catch(() => {});
    };
    es.addEventListener('put', heard); es.addEventListener('patch', heard);
    es.addEventListener('cancel', stop); es.addEventListener('auth_revoked', stop); es.onerror = stop;
  }
  document.addEventListener('visibilitychange', () => { if (document.hidden) hush(); });
  const look = async () => { await listen(); if (!live || !line || line.readyState !== 1) live = (await mine('GET', 'live')) || {}; };
  const secret = () => keys.open(live.secret, 'secret');

  async function ask() {
    const a = live?.ask; if (!a) return null;
    try {
      const s = await secret(), raw = unb64(s.box);
      const key = await S.importKey('pkcs8', raw, CURVE, true, ['deriveBits']), { x, y } = await S.exportKey('jwk', key);
      const part = (t) => unb64(t.replace(/-/g, '+').replace(/_/g, '/'));
      const got = await boxOpen(key, join(new Uint8Array([4]), part(x), part(y)), a.box);
      return { ...got, id: a.id, uid: a.uid, pub: a.pub, until: a.at / 1000 + ASK, name: String(got.name).slice(0, 40), kind: ['pc', 'laptop', 'phone', 'web'].includes(got.kind) ? got.kind : 'pc' };
    } catch { return null; } // whoever knows the password can write anything here
  }
  const rowsOf = async (rows) => Promise.all(Object.values(rows).sort((a, b) => a.at - b.at).map(async (d) => ({ id: (await sha(d.uid)).slice(0, 16), name: await keys.open(d.name, `device/${d.uid}`).catch(() => 'Невідомий пристрій'), kind: d.kind, at: d.at, uid: d.uid })));
  async function log(kind, text) {
    let rows = []; try { rows = await keys.open(await mine('GET', 'log'), 'log'); } catch { /* starts anew */ }
    return keys.seal([...rows.slice(-49), [Math.round(now()), kind, text]], 'log');
  }
  const answer = async (a, more, { no, box } = {}) => mine('PATCH', '', { ...more, 'live/ask': null, answer: { id: a.id, ...(no ? { no } : {}), ...(box ? { box: await boxSeal(a.pub, box) } : {}) } });
  async function admit(a, more = {}) {
    const rows = table(await mine('GET', 'devices'));
    let slot = '';
    for (const s of Object.keys(rows)) if (rows[s].uid === a.uid || (a.code && a.replace && (await sha(rows[s].uid)).slice(0, 16) === a.replace)) slot = s;
    slot ||= SLOTS.find((s) => !rows[s]) || '';
    if (!slot) throw Object.assign(fail('device_limit', `На акаунті вже ${MAX} пристрої. Прибери один на комп’ютері`, 409), { rows });
    await answer(a, { ...more, [`devices/${slot}`]: { uid: a.uid, name: await keys.seal(a.name, `device/${a.uid}`), kind: a.kind, at: NOW }, [`seen/${slot}`]: null, log: await log(a.code ? 'device_added' : 'approved', a.name) },
      { box: { acc: me.acc, key: me.key, slot } });
  }
  /** A sign-in with the code from this screen is let in without a question. */
  async function judge() {
    if (judging || !live?.ask) return;
    judging = true;
    try {
      const a = await ask();
      if (!a?.code || a.until < now()) return;
      const s = (await secret()).code, at = Math.floor(now() / STEP);
      const step = (await rolling(s, at)) === a.code ? at : (await rolling(s, at - 1)) === a.code ? at - 1 : 0;
      try {
        if (!step || await mine('GET', `burned/${step}`)) await answer(a, { log: await log('bad_code', a.name) }, { no: 'bad_code' });
        else await admit(a, { [`burned/${step}`]: NOW }).catch(async (e) => {
          if (e.code !== 'device_limit') throw e;
          await answer(a, {}, { no: 'full', box: { devices: (await rowsOf(e.rows)).map(({ id, name, kind }) => ({ id, name, kind })) } });
        });
      } catch (e) { if (e.code !== 'denied') throw e; } // another trusted device was faster
      if (live?.ask?.id === a.id) delete live.ask;
    } finally { judging = false; }
  }

  async function claim({ code, device }) {
    const name = (await sha(`skynet/invite/${code.toUpperCase().replace(/[^A-Z0-9]/g, '')}`)).slice(0, 40), bad = () => fail('invite', 'Код не підійшов або вже згорів. Попроси новий');
    await auth();
    const found = await db('GET', `invites/${name}`);
    if (!found || found.claim) throw bad();
    const pair = await newPair(), point = await pointOf(pair.publicKey), number = 10 + Math.floor(random(1)[0] / 256 * 90);
    try { await db('PUT', `invites/${name}/claim`, { uid: me.uid, pub: b64(point), at: NOW, box: await boxSeal(found.pub, { name: device.name, kind: device.kind, number }) }); }
    catch (e) { throw e.code === 'denied' ? bad() : e; }
    held = { name, pair, point, until: Date.now() + ASK * 1000 };
    return { number };
  }
  async function wait() {
    if (Date.now() > held.until) return { status: 'expired' };
    const a = await db('GET', `invites/${held.name}/answer`);
    if (!a) return { status: 'pending' };
    if (a.no || !a.box) return { status: 'denied' };
    Object.assign(me, await boxOpen(held.pair.privateKey, held.point, a.box)); keep();
    keys = new Keys(me.acc, me.key); live = null;
    db('DELETE', `invites/${held.name}`).catch(() => {});
    navigator.storage?.persist?.().catch(() => {});
    return { status: 'approved' };
  }
  async function defense() {
    await look();
    if (Date.now() - seen > 9e5) { // the answer also tells Google's time: the codes must agree on every device
      seen = Date.now();
      const sent = Date.now(), at = await mine('PUT', `seen/${me.slot}`, NOW), diff = at - (sent + Date.now()) / 2;
      offset = Math.abs(diff) > 2000 ? diff / 1000 : 0;
    }
    await judge();
    const a = await ask(), t = now(), step = Math.floor(t / STEP), requests = [];
    if (a && !a.code && a.until > t) {
      if (!picks.has(a.id)) {
        const all = [a.number]; while (all.length < 3) { const n = 10 + random(1)[0] % 90; if (!all.includes(n)) all.push(n); }
        picks.set(a.id, all.map((n) => [random(1)[0], n]).sort((x, y) => x[0] - y[0]).map((x) => x[1]));
      }
      requests.push({ id: a.id, why: 'login', device: a.name, kind: a.kind, choices: picks.get(a.id) });
    }
    return { code: await rolling((await secret()).code, step), left: (step + 1) * STEP - t, step: STEP, requests };
  }
  async function decide(id, { ok, number }) {
    const a = await ask();
    if (!a || a.id !== id || a.until < now()) throw fail('login', 'Цей запит уже не діє', 404);
    const good = ok && number === a.number;
    try { await (good ? admit(a) : answer(a, { log: await log('denied', a.name) }, { no: 'denied' })); }
    catch (e) { throw e.code === 'denied' ? fail('login', 'Цей запит уже не діє', 404) : e; }
    if (live?.ask?.id === id) delete live.ask;
    return { status: good ? 'approved' : 'denied' };
  }
  async function account() {
    if (!me.acc) throw fail('signed_out', '', 401);
    const [rows, last] = await Promise.all([mine('GET', 'devices'), mine('GET', 'seen')]), slots = table(rows), when = table(last);
    const at = Object.fromEntries(Object.entries(slots).map(([s, d]) => [d.uid, Math.max(d.at, when[s] || 0)]));
    return { devices: (await rowsOf(slots)).map((d) => ({ ...d, seen: at[d.uid] / 1000, current: d.uid === me.uid })) };
  }

  return async (path, body) => {
    if (path === 'claim') return claim(body);
    if (path === 'wait') return wait();
    if (!me.acc) throw OUT();
    if (path === 'me') return account();
    if (path === 'defense') return defense();
    if (path.startsWith('defense/')) return decide(path.slice(8), body);
    throw new Error('Немає такої дії');
  };
}
