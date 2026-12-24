// For checks only: the real worker.js on 127.0.0.1 with a made-up bank, writing to the Firebase emulator (see tests/test_pay.py).
//   node deploy/pay/desk.mjs [port]      then open the payment page it gives and press «Оплатити»
import { createServer } from 'node:http';
import { createSign, generateKeyPairSync } from 'node:crypto';
import { readFileSync } from 'node:fs';
import worker from './worker.js';

const EMULATOR = 'http://127.0.0.1:9000', NS = 'demo-skynet-default-rtdb', real = fetch, subs = {};
const bank = generateKeyPairSync('ec', { namedCurve: 'P-256' }), google = generateKeyPairSync('rsa', { modulusLength: 2048 });
const env = {
  SELLING: 'yes', BASE: EMULATOR, MONO_TOKEN: 'none', PLANS: readFileSync(new URL('wrangler.toml', import.meta.url), 'utf8').match(/^PLANS = '(.*)'$/m)[1],
  FIREBASE_KEY: JSON.stringify({ client_email: 'desk', private_key: google.privateKey.export({ type: 'pkcs8', format: 'pem' }) }),
};
const json = (x, status = 200) => Response.json(x, { status });
let home = '';

globalThis.fetch = async (url, init = {}) => {
  const u = new URL(url);
  if (u.host === 'oauth2.googleapis.com') return json({ access_token: 'owner', expires_in: 3600 });
  if (u.origin === EMULATOR) { u.searchParams.set('ns', NS); return real(u, init); }
  const what = u.pathname.replace('/api/merchant/', ''), body = init.body ? JSON.parse(init.body) : {};
  if (what === 'pubkey') return json({ key: btoa(bank.publicKey.export({ type: 'spki', format: 'pem' })) });
  if (what === 'subscription/create') {
    const id = `s${Object.keys(subs).length + 1}`;
    subs[id] = { ...body, status: 'active', payments: [] };
    return json({ subscriptionId: id, pageUrl: `${home}/bank/${id}` });
  }
  const s = subs[body.subscriptionId || u.searchParams.get('subscriptionId')];
  if (what === 'subscription/edit') { s.status = 'cancelled'; return new Response(''); }
  return json(what === 'subscription/status' ? { status: s.status } : { payments: s.payments });
};

const server = createServer(async (q, r) => {
  let body = '';
  for await (const c of q) body += c;
  const s = subs[q.url.match(/^\/bank\/(\w+)$/)?.[1]];
  let res;
  if (s && q.method === 'POST') {
    s.payments.push({ status: 'success', amount: s.amount, ccy: s.ccy, chargedAt: new Date().toISOString() });
    res = await worker.fetch(new Request(s.webHookUrls.chargeUrl, { method: 'POST', body: '{}', headers: { 'x-sign': createSign('SHA256').update('{}').sign(bank.privateKey, 'base64') } }), env);
  } else if (s) res = new Response(`<meta charset="utf-8"><h1>Вигаданий банк</h1><form method="post"><button>Оплатити ${s.amount / 100} грн</button></form>`, { headers: { 'content-type': 'text/html' } });
  else res = await worker.fetch(new Request(home + q.url, { method: q.method, ...(q.method === 'GET' ? {} : { body }) }), env);
  r.writeHead(res.status, Object.fromEntries(res.headers));
  r.end(await res.text());
});
server.listen(+process.argv[2] || 0, '127.0.0.1', () => { home = `http://127.0.0.1:${server.address().port}`; console.log(home); });
