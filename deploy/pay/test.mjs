// node --test deploy/pay/test.mjs   A made-up bank and a made-up base; no network, no money.
import assert from 'node:assert/strict';
import { createSign, generateKeyPairSync } from 'node:crypto';
import { beforeEach, mock, test } from 'node:test';
import worker, { nextMonth, paidUntil } from './worker.js';

const DAY = 864e5, START = Date.UTC(2027, 0, 10, 12);
const bank = generateKeyPairSync('ec', { namedCurve: 'P-256' }), google = generateKeyPairSync('rsa', { modulusLength: 2048 });
const env = {
  SELLING: 'yes', BASE: 'https://base.test', MONO_TOKEN: 'bank-secret',
  PLANS: '{"pro":{"title":"Про","amount":22500},"ultra":{"title":"Ультра","amount":90000}}',
  FIREBASE_KEY: JSON.stringify({ client_email: 'pay@test', private_key: google.privateKey.export({ type: 'pkcs8', format: 'pem' }) }),
};
let base, subs, down;

const walk = (path) => path.split('/').filter(Boolean);
const read = (path) => walk(path).reduce((o, k) => o?.[k], base) ?? null;
function write(path, value) {
  const keys = walk(path), last = keys.pop(), at = keys.reduce((o, k) => (o[k] ??= {}), base);
  if (value === null) delete at[last]; else at[last] = structuredClone(value);
}

globalThis.fetch = async (url, { method = 'GET', headers = {}, body } = {}) => {
  const u = new URL(url), json = (x, status = 200) => Response.json(x, { status });
  if (u.host === 'oauth2.googleapis.com') return json({ access_token: 'admin', expires_in: 3600 });
  if (u.host === 'base.test') {
    const path = decodeURIComponent(u.pathname).replace(/\.json$/, '');
    if (u.searchParams.has('auth')) return JSON.parse(atob(u.searchParams.get('auth').split('.')[1])).acc === walk(path)[1] ? json(1) : json({}, 401);
    assert.equal(headers.authorization, 'Bearer admin');
    if (method === 'PATCH') {
      for (const [k, v] of Object.entries(JSON.parse(body))) write(`${path}/${k}`, v);
      return json({});
    }
    const got = read(path);
    if (!u.searchParams.has('orderBy')) return json(got);
    const end = JSON.parse(u.searchParams.get('endAt'));
    return json(Object.fromEntries(Object.entries(got || {}).sort().filter(([k]) => k <= end).slice(0, +u.searchParams.get('limitToFirst'))));
  }
  assert.equal(u.host, 'api.monobank.ua');
  assert.equal(headers['X-Token'], 'bank-secret');
  const what = u.pathname.replace('/api/merchant/', ''), data = body ? JSON.parse(body) : {};
  if (what === 'pubkey') return json({ key: btoa(bank.publicKey.export({ type: 'spki', format: 'pem' })) });
  if (down) return json({}, 500);
  if (what === 'subscription/create') {
    const id = `sub${Object.keys(subs).length + 1}`;
    subs[id] = { status: 'active', payments: [], ...data };
    return json({ subscriptionId: id, pageUrl: `https://pay.test/${id}` });
  }
  const sub = subs[data.subscriptionId || u.searchParams.get('subscriptionId')];
  if (what === 'subscription/status') return json({ status: sub.status });
  if (what === 'subscription/payments') return json({ payments: sub.payments });
  assert.deepEqual([what, data.action], ['subscription/edit', 'cancel']);
  if (sub.status !== 'active') return json({}, 400);
  sub.status = 'cancelled';
  return new Response('');
};

const post = async (path, body, headers = {}) => {
  const res = await worker.fetch(new Request(`https://pay.test${path}`, { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body), headers }), env);
  return { status: res.status, ...await res.json() };
};
const token = (acc, uid = 'Device1') => `x.${btoa(JSON.stringify({ acc, sub: uid }))}.x`;
const chip = () => generateKeyPairSync('ec', { namedCurve: 'P-256' }), chip1 = chip();
const proof = (path, acc, by = chip1, at = Date.now()) => ({ pub: by.publicKey.export({ type: 'spki', format: 'der' }).toString('base64'), at, kind: 'tpm', sig: createSign('SHA256').update(`skynet|${path}|${acc}|${at}`).sign(by.privateKey, 'base64') });
const buy = (plan, acc = 'Account1') => post('/subscribe', { acc, plan, token: token(acc), hw: proof('subscribe', acc) });
const device = (by, uid, acc = 'Account1') => post('/device', { acc, token: token(acc, uid), hw: proof('device', acc, by) });
const sign = (body) => createSign('SHA256').update(body).sign(bank.privateKey, 'base64');
const notice = (id, body = '{"any":"thing"}', x = sign(body)) => post(new URL(subs[id].webHookUrls.chargeUrl).pathname, body, { 'x-sign': x });
const charge = (id, more = {}) => subs[id].payments.push({ status: 'success', amount: subs[id].amount, ccy: 980, chargedAt: new Date().toISOString(), ...more });
const info = (acc = 'Account1') => read(`a/${acc}/info`);
const later = (ms) => mock.timers.setTime(Date.now() + ms);

beforeEach(() => {
  mock.timers.reset();
  mock.timers.enable({ apis: ['Date'], now: START });
  Object.assign(env, { SELLING: 'yes' });
  [base, subs, down] = [{}, {}, false];
});

test('a month is a calendar month', () => {
  assert.equal(new Date(nextMonth(Date.UTC(2027, 0, 31))).toISOString().slice(0, 10), '2027-02-28');
  assert.equal(new Date(nextMonth(Date.UTC(2027, 11, 15))).toISOString().slice(0, 10), '2028-01-15');
  assert.equal(paidUntil([{ status: 'success', amount: 5, chargedAt: 'nonsense' }], 5, START), 0);
});

test('payment turns the tariff on, the same notice twice adds nothing', async () => {
  assert.equal((await buy('pro')).url, 'https://pay.test/sub1');
  assert.equal(subs.sub1.amount, 22500);
  assert.equal(info(), null);
  charge('sub1');
  for (let i = 0; i < 3; i++) assert.equal((await notice('sub1')).status, 200);
  assert.deepEqual(info(), { plan: 'Про', until: Date.UTC(2027, 1, 10, 12) + 3 * DAY });
  assert.equal(Object.keys(base.pay.due).length, 1);
  assert.equal((await buy('pro')).error, 'have');
});

test('a forged, unsigned or empty promise gives nothing', async () => {
  await buy('ultra');
  const body = '{"status":"success","amount":90000}';
  assert.equal((await notice('sub1', body, '')).status, 403);
  assert.equal((await notice('sub1', body, sign('other'))).status, 403);
  assert.equal((await notice('sub1', body)).status, 200); // signed, but the bank shows no payment
  charge('sub1', { amount: 100 });
  charge('sub1', { ccy: 360 });
  charge('sub1', { status: 'failure' });
  await notice('sub1');
  assert.equal(info(), null);
});

test('only a device of the account may buy or cancel', async () => {
  for (const path of ['/subscribe', '/cancel']) {
    assert.equal((await post(path, { acc: 'Account1', plan: 'pro', token: token('Account2'), hw: proof('subscribe', 'Account1') })).status, 401);
    assert.equal((await post(path, { acc: '../pay', plan: 'pro', token: token('x') })).status, 401);
  }
  assert.equal((await buy('constructor')).error, 'plan');
  assert.deepEqual(subs, {});
});

test('closed sale and a second press', async () => {
  env.SELLING = 'no';
  assert.equal((await buy('pro')).status, 503);
  env.SELLING = 'yes';
  await buy('pro');
  await buy('pro');
  assert.equal(Object.keys(subs).length, 1);
});

test('renewal without a notice is found by the hourly look, no payment ends the tariff', async () => {
  await buy('pro');
  charge('sub1');
  await notice('sub1');
  later(31 * DAY);
  charge('sub1');
  later(DAY / 2);
  await worker.scheduled({}, env);
  const until = info().until;
  assert.ok(until > Date.now() + 27 * DAY);
  later(40 * DAY);
  await worker.scheduled({}, env);
  assert.equal(info().until, until); // passed by itself
  assert.ok(until < Date.now());
});

test('cancelled: works to the end of the paid month, without the spare days', async () => {
  await buy('pro');
  charge('sub1');
  await notice('sub1');
  const got = await post('/cancel', { acc: 'Account1', token: token('Account1') });
  assert.equal(got.until, Date.UTC(2027, 1, 10, 12));
  assert.equal(subs.sub1.status, 'cancelled');
  assert.equal(info().until, got.until);
  assert.deepEqual(base.pay.due, {});
});

test('money back takes the tariff off', async () => {
  await buy('pro');
  charge('sub1');
  await notice('sub1');
  Object.assign(subs.sub1, { status: 'cancelled' }).payments[0].status = 'reversed';
  await notice('sub1');
  assert.equal(info().until, Date.now());
});

test('a higher tariff stops the older one and keeps its unused days by price', async () => {
  await buy('pro');
  charge('sub1');
  await notice('sub1');
  later(11 * DAY); // 20 days of 225 are left, that is 5 days of 900
  await buy('ultra');
  assert.equal(info().plan, 'Про');
  charge('sub2');
  await notice('sub2');
  await notice('sub2');
  assert.equal(subs.sub1.status, 'cancelled');
  assert.deepEqual(info(), { plan: 'Ультра', until: Date.UTC(2027, 1, 21, 12) + 8 * DAY });
  await notice('sub1');
  assert.equal(info().plan, 'Ультра');
});

test('two pages open, both paid: only one goes on charging', async () => {
  await buy('pro');
  await buy('ultra');
  charge('sub2');
  await notice('sub2');
  charge('sub1');
  await notice('sub1');
  assert.deepEqual([subs.sub1.status, subs.sub2.status], ['active', 'cancelled']);
});

test('a present from the owner is not shortened', async () => {
  base = { a: { Account1: { info: { plan: 'Ультра', until: START / 1000 + 86400 * 365, limit: 5 } } } };
  await buy('pro');
  charge('sub1');
  await notice('sub1');
  assert.deepEqual(info(), { plan: 'Ультра', until: START / 1000 + 86400 * 365, limit: 5 });
});

test('the bank is down: it is told to repeat, nothing is lost', async () => {
  await buy('pro');
  charge('sub1');
  down = true;
  const error = mock.method(console, 'error', () => {});
  assert.equal((await notice('sub1')).status, 502);
  error.mock.restore();
  down = false;
  await notice('sub1');
  assert.equal(info().plan, 'Про');
});

test('the page of tariffs: prices and the own subscription', async () => {
  const res = await worker.fetch(new Request('https://pay.test/plans'), { ...env, SELLING: 'no' });
  assert.deepEqual([(await res.json()).open, (await device(chip1)).sub], [false, null]);
  await buy('pro');
  charge('sub1');
  await notice('sub1');
  assert.deepEqual((await device(chip1)).sub, { plan: 'pro', amount: 22500, next: Date.UTC(2027, 1, 10, 12) });
});

test('a proof is made by the hardware, now, for this very call', async () => {
  const ask = (hw) => post('/subscribe', { acc: 'Account1', plan: 'pro', token: token('Account1'), hw });
  const good = proof('subscribe', 'Account1');
  for (const bad of [undefined, { ...good, sig: proof('subscribe', 'Account2').sig }, { ...good, pub: proof('', '', chip()).pub }, { ...good, pub: 'AAAA' },
    proof('device', 'Account1'), proof('subscribe', 'Account1', chip1, Date.now() - 6e5)]) assert.equal((await ask(bad)).error, 'hardware');
  assert.deepEqual(subs, {});
  assert.equal((await ask(good)).status, 200);
});

test('one sign-in copied to many computers stops working', async () => {
  for (const uid of ['Device1', 'Device2', 'Device3']) assert.equal((await device(chip(), uid)).status, 200); // three honest devices
  const copies = [chip(), chip(), chip(), chip()];
  assert.deepEqual([(await device(copies[0])).status, (await device(copies[0])).status, (await device(copies[1])).status, (await device(copies[2])).status], [200, 200, 200, 200]);
  assert.equal((await device(copies[3])).error, 'moved');
  assert.equal((await device(copies[2])).status, 200); // the last one stays
  later(31 * DAY);
  assert.equal((await device(copies[3])).status, 200);
});

test('a banned computer is out with any account', async () => {
  await device(chip1);
  base.pay.ban = { [base.pay.d.Account1.Device1.hw]: true };
  assert.equal((await device(chip1, 'Other1', 'Account2')).error, 'banned');
});
