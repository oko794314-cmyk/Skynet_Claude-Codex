// The pay desk of SkyNet: a Cloudflare Worker between plata by mono and the Firebase base.
// It alone writes the tariff (a/<account>/info). A notice of the bank is only a reason to ask the bank itself what was paid.
import { createHash, createPublicKey, createSign, createVerify, randomBytes } from 'node:crypto';

const DAY = 864e5, HOUR = 36e5, UAH = 980;
const GRACE = 3 * DAY;       // the bank may charge a little later; a paying person does not lose the tariff for that
const LINK_LIFE = 23 * HOUR; // the payment page of mono lives 24 hours
const MOVES = 3;             // how many times in 30 days the devices of one account may turn up on other hardware
const PER_RUN = 6;           // the free plan of Cloudflare allows 50 outgoing requests per run

class Fail extends Error {
  constructor(status, code, text) { super(text); Object.assign(this, { status, code }); }
}

const reply = (data, status = 200) => Response.json(data, { status, headers: { 'cache-control': 'no-store' } });
const safe = (id) => typeof id === 'string' && /^[A-Za-z0-9]{6,128}$/.test(id);

export function nextMonth(at) {
  const d = new Date(at), day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + 1);
  d.setUTCDate(Math.min(day, new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate()));
  return d.getTime();
}

// Counted from the whole history every time, so the same notice twice adds nothing.
export function paidUntil(payments, amount, now) {
  return payments
    .filter((p) => p.status === 'success' && p.amount === amount && (p.ccy ?? UAH) === UAH)
    .map((p) => Date.parse(p.chargedAt)).filter((t) => t <= now + HOUR).sort((a, b) => a - b)
    .reduce((until, t) => nextMonth(Math.max(until, t)), 0);
}

// --- the bank ----------------------------------------------------------
async function mono(env, path, body) {
  const res = await fetch(`https://api.monobank.ua/api/merchant/${path}`, {
    method: body ? 'POST' : 'GET', headers: { 'X-Token': env.MONO_TOKEN, 'content-type': 'application/json' }, body: body && JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) throw new Fail(502, 'bank', `mono ${path.split('?')[0]}: ${res.status}`);
  return text ? JSON.parse(text) : {};
}

let bankKey = null, bankKeyAt = 0;
async function fromBank(env, raw, sign) {
  const good = () => {
    try { return createVerify('SHA256').update(raw).verify(bankKey, sign, 'base64'); } catch { return false; }
  };
  if (!sign) return false;
  if (bankKey && good()) return true;
  if (Date.now() - bankKeyAt < 6e4) return false; // the key may have changed, but strangers must not make us ask for it endlessly
  bankKeyAt = Date.now();
  bankKey = atob((await mono(env, 'pubkey')).key);
  return good();
}

// --- the base ----------------------------------------------------------
let pass = null;
async function adminPass(env) {
  if (pass?.until > Date.now()) return pass.token;
  const key = JSON.parse(env.FIREBASE_KEY), now = Math.floor(Date.now() / 1000), part = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const head = `${part({ alg: 'RS256', typ: 'JWT' })}.${part({
    iss: key.client_email, aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600,
    scope: 'https://www.googleapis.com/auth/firebase.database https://www.googleapis.com/auth/userinfo.email',
  })}`;
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${head}.${createSign('RSA-SHA256').update(head).sign(key.private_key, 'base64url')}` }),
  });
  if (!res.ok) throw new Fail(502, 'base', `Google sign-in: ${res.status}`);
  const got = await res.json();
  pass = { token: got.access_token, until: Date.now() + (got.expires_in - 120) * 1000 };
  return pass.token;
}

async function base(env, path, patch, query = '') {
  const res = await fetch(`${env.BASE}/${path}.json?${query}`, {
    method: patch ? 'PATCH' : 'GET', headers: { authorization: `Bearer ${await adminPass(env)}` }, body: patch && JSON.stringify(patch),
  });
  if (!res.ok) throw new Fail(502, 'base', `base: ${res.status}`);
  return res.json();
}

// Who asks. The base decides by its own rules: only a device in one of the three slots of a not frozen account may read this.
async function member(env, body) {
  if (!safe(body?.acc) || typeof body.token !== 'string') throw new Fail(401, 'signin', 'Увійди в акаунт');
  const res = await fetch(`${env.BASE}/a/${body.acc}/live/rev.json?auth=${encodeURIComponent(body.token)}`);
  if (!res.ok) throw new Fail(401, 'signin', 'Увійди в акаунт');
  return body.acc;
}

// Which hardware asks. The private half of `hw.pub` lies in the TPM or the phone's keystore and cannot be copied out,
// so a copied session on another computer signs with another key. The app itself says what kind of store it is: that part is a hint.
async function hardware(env, body, path) {
  const acc = await member(env, body), hw = body.hw || {}, no = new Fail(401, 'hardware', 'Не вдалося впізнати цей пристрій. Онови Скайнета');
  if (typeof hw.pub !== 'string' || typeof hw.sig !== 'string' || !(Math.abs(Date.now() - hw.at) < 3e5)) throw no;
  const der = Buffer.from(hw.pub, 'base64');
  try {
    const key = createPublicKey({ key: der, format: 'der', type: 'spki' });
    if (key.asymmetricKeyDetails?.namedCurve !== 'prime256v1' || !createVerify('SHA256').update(`skynet|${path}|${acc}|${hw.at}`).verify(key, hw.sig, 'base64')) throw no;
  } catch { throw no; }
  const id = createHash('sha256').update(der).digest('hex').slice(0, 32);
  const uid = JSON.parse(Buffer.from(body.token.split('.')[1] || '', 'base64url')).sub; // the base has just accepted this token
  if (!safe(uid)) throw no;
  const [ban, was] = await Promise.all([base(env, `pay/ban/${id}`), base(env, `pay/d/${acc}/${uid}`)]);
  if (ban) throw new Fail(403, 'banned', 'Цей пристрій заблоковано');
  if (was?.hw === id) return acc;
  const put = { [`d/${acc}/${uid}`]: { hw: id, kind: ['tpm', 'phone'].includes(hw.kind) ? hw.kind : 'soft', at: Date.now() } };
  if (was) { // the same sign-in, other hardware: a cleared TPM once, or one session copied to many computers
    const m = await base(env, `pay/moves/${acc}`), fresh = !m || m.since < Date.now() - 30 * DAY;
    if (!fresh && m.n >= MOVES) throw new Fail(403, 'moved', 'Цей вхід уже переносили на інші пристрої. Вийди з акаунта й увійди наново через місяць');
    put[`moves/${acc}`] = fresh ? { since: Date.now(), n: 1 } : { since: m.since, n: m.n + 1 };
  }
  await base(env, 'pay', put);
  return acc;
}

const shown = (env) => ({ open: env.SELLING === 'yes', plans: JSON.parse(env.PLANS) });

/** What the page of tariffs shows about this account. */
async function mySub(env, body) {
  const s = (await mine(env, await hardware(env, body, 'device'))).find((x) => x.state === 'on');
  return { sub: s ? { plan: s.plan, amount: s.amount, next: s.until } : null };
}

// --- subscriptions -----------------------------------------------------
// pay/s/<id> one subscription, pay/a/<account>/<id> whose it is, pay/w/<account> the last date written here,
// pay/d/<account>/<device> its hardware id, pay/moves/<account> how often that changed, pay/ban/<hardware id>: true shuts a device out by hand,
// pay/due/<time>-<id> when to ask the bank again. Nobody but this worker can read or write `pay`.
async function mine(env, acc) {
  const ids = Object.keys(await base(env, `pay/a/${acc}`) || {});
  return Promise.all(ids.map(async (id) => ({ id, ...await base(env, `pay/s/${id}`) })));
}

const due = (at, id) => `${String(Math.round(at)).padStart(14, '0')}-${id}`;

async function subscribe(env, body, origin) {
  if (env.SELLING !== 'yes') throw new Fail(503, 'closed', 'Оплата ще не працює');
  const plans = JSON.parse(env.PLANS), plan = Object.hasOwn(plans, body?.plan) && plans[body.plan];
  if (!plan) throw new Fail(400, 'plan', 'Такого тарифу немає');
  const acc = await hardware(env, body, 'subscribe'), now = Date.now(), subs = await mine(env, acc);
  if (subs.some((s) => s.state === 'on' && s.plan === body.plan)) throw new Fail(409, 'have', 'Цей тариф уже оформлено');
  const open = subs.find((s) => s.state === 'wait' && s.url && s.plan === body.plan && s.amount === plan.amount && s.at > now - LINK_LIFE);
  if (open) return { url: open.url };
  if (subs.filter((s) => s.state === 'wait' && s.at > now - DAY).length >= 3) throw new Fail(429, 'often', 'Забагато спроб. Спробуй завтра');
  const id = randomBytes(16).toString('hex'), at = due(now + HOUR, id);
  // written down before the bank knows: money must never come for a subscription nobody remembers
  await base(env, 'pay', { [`s/${id}`]: { acc, plan: body.plan, title: plan.title, amount: plan.amount, at: now, state: 'wait', due: at }, [`a/${acc}/${id}`]: true, [`due/${at}`]: id });
  const hook = `${origin}/hook/${id}`;
  const made = await mono(env, 'subscription/create', { amount: plan.amount, ccy: UAH, interval: '1m', redirectUrl: `${origin}/thanks`, webHookUrls: { chargeUrl: hook, statusUrl: hook } });
  await base(env, `pay/s/${id}`, { sub: made.subscriptionId, url: made.pageUrl });
  return { url: made.pageUrl };
}

async function cancel(env, body) {
  const acc = await member(env, body), on = (await mine(env, acc)).filter((s) => s.state === 'on');
  if (!on.length) throw new Fail(409, 'none', 'Активної підписки немає');
  for (const s of on) {
    await stop(env, s);
    await check(env, s.id);
  }
  return { until: Math.max(...(await mine(env, acc)).map((s) => s.until || 0)) };
}

async function stop(env, s) {
  try {
    await mono(env, 'subscription/edit', { subscriptionId: s.sub, action: 'cancel' });
  } catch (e) { // already stopped is fine, still charging is not
    if ((await mono(env, `subscription/status?subscriptionId=${encodeURIComponent(s.sub)}`)).status === 'active') throw e;
  }
}

// Asks the bank about one subscription and puts the base in order. Safe to repeat.
async function check(env, id) {
  const s = await base(env, `pay/s/${id}`), now = Date.now();
  if (!s) return;
  const put = { [`s/${id}/due`]: null };
  if (s.due) put[`due/${s.due}`] = null;
  if (!s.sub || s.state === 'replaced') return base(env, 'pay', { ...put, ...(!s.sub && { [`s/${id}/state`]: 'off' }) });

  const q = `subscriptionId=${encodeURIComponent(s.sub)}`;
  const [state, history] = await Promise.all([
    mono(env, `subscription/status?${q}`),
    mono(env, `subscription/payments?${q}&limit=100&dateFrom=${encodeURIComponent(new Date(s.at - DAY).toISOString())}`),
  ]);
  const active = state.status === 'active', paid = paidUntil(history.payments || [], s.amount, now);
  const others = (await mine(env, s.acc)).filter((o) => o.id !== id);
  let bonus = s.bonus || 0;

  if (paid && active && s.state !== 'on') { // a new tariff is paid: the other one stops, its unused days are counted in by price
    for (const o of others.filter((x) => x.state === 'on')) {
      await stop(env, o);
      bonus += Math.round(Math.max(0, o.until - now) * o.amount / s.amount);
      Object.assign(put, { [`s/${o.id}/state`]: 'replaced', [`s/${o.id}/due`]: null }, o.due && { [`due/${o.due}`]: null });
      o.state = 'replaced';
    }
  }
  const until = paid && paid + bonus, on = active && !!paid;
  const waiting = !paid && now < s.at + 26 * HOUR; // the page may be open still
  Object.assign(put, { [`s/${id}/state`]: on ? 'on' : waiting ? 'wait' : 'off', [`s/${id}/until`]: until, [`s/${id}/bonus`]: bonus });
  if (on || waiting) {
    const at = due(waiting ? now + HOUR : paid + 6 * HOUR > now ? paid + 6 * HOUR : now + (now < paid + GRACE ? 6 * HOUR : DAY), id);
    Object.assign(put, { [`s/${id}/due`]: at, [`due/${at}`]: id });
  }

  const best = [{ ...s, until, on }, ...others.filter((o) => o.state !== 'replaced').map((o) => ({ ...o, on: o.state === 'on' }))]
    .map((x) => ({ title: x.title, amount: x.amount, until: x.until ? x.until + (x.on ? GRACE : 0) : 0 }))
    .filter((x) => x.until > now).sort((a, b) => b.amount - a.amount)[0];
  const [info, wrote] = await Promise.all([base(env, `a/${s.acc}/info`), base(env, `pay/w/${s.acc}`)]);
  const byHand = info?.until && info.until !== wrote; // a present from the owner, set in the console
  const handUntil = byHand ? (info.until > 1e11 ? info.until : info.until * 1000) : 0;
  if (best && best.until > handUntil) {
    await base(env, '', { [`a/${s.acc}/info/plan`]: best.title, [`a/${s.acc}/info/until`]: best.until, [`pay/w/${s.acc}`]: best.until });
  } else if (!best && wrote && !byHand && info?.until > now) { // the money went back
    await base(env, '', { [`a/${s.acc}/info/until`]: now, [`pay/w/${s.acc}`]: now });
  }
  await base(env, 'pay', put);
}

const THANKS = `<!doctype html><html lang="uk"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>SkyNet</title>
<body style="margin:0;min-height:100vh;display:grid;place-content:center;text-align:center;background:#16120f;color:#f3e9d6;font:18px system-ui"><h1>Дякуємо!</h1><p>Повертайся в SkyNet. Тариф увімкнеться за хвилину після оплати.</p>`;

export default {
  async fetch(req, env) {
    const { pathname, origin } = new URL(req.url);
    try {
      if (req.method === 'GET' && pathname === '/thanks') return new Response(THANKS, { headers: { 'content-type': 'text/html; charset=utf-8' } });
      if (req.method === 'GET' && pathname === '/plans') return reply(shown(env));
      if (req.method !== 'POST') return reply({ error: 'none' }, 404);
      const raw = await req.text(), id = pathname.match(/^\/hook\/([0-9a-f]{32})$/)?.[1];
      if (raw.length > 20_000) return reply({ error: 'big' }, 413);
      if (id) {
        if (!await fromBank(env, raw, req.headers.get('x-sign'))) return reply({ error: 'sign' }, 403);
        await check(env, id);
        return reply({ ok: true });
      }
      let body = null;
      try { body = JSON.parse(raw); } catch { throw new Fail(400, 'json', 'Не розумію запит'); }
      if (pathname === '/subscribe') return reply(await subscribe(env, body, origin));
      if (pathname === '/device') return reply(await mySub(env, body));
      if (pathname === '/cancel') return reply(await cancel(env, body));
      return reply({ error: 'none' }, 404);
    } catch (e) {
      if (!(e instanceof Fail) || e.status > 499) console.error(e.message); // no tokens, no accounts
      return e instanceof Fail ? reply({ error: e.code, text: e.status === 502 ? 'Щось не так на нашому боці. Спробуй ще раз' : e.message }, e.status) : reply({ error: 'oops', text: 'Щось пішло не так. Спробуй ще раз' }, 500);
    }
  },

  // every hour: what the bank forgot to tell
  async scheduled(_event, env) {
    const late = await base(env, 'pay/due', null, `orderBy="$key"&endAt="${due(Date.now(), '~')}"&limitToFirst=${PER_RUN}`) || {};
    for (const id of Object.values(late)) {
      try { await check(env, id); } catch (e) { console.error(e.message); }
    }
  },
};
