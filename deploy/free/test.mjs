// node --test deploy/free/test.mjs   A made-up base and a made-up model; no network, no money.
import assert from 'node:assert/strict';
import { createSign, generateKeyPairSync } from 'node:crypto';
import { mock, test } from 'node:test';
import { world } from './desk.mjs';
import { weigh } from './worker.js';

mock.method(console, 'error', () => {});
const chip = () => generateKeyPairSync('ec', { namedCurve: 'P-256' });
const prove = (key, acc, at = Date.now()) => ({ pub: key.publicKey.export({ type: 'spki', format: 'der' }).toString('base64'), sig: createSign('SHA256').update(`skynet|free|${acc}|${at}`).sign(key.privateKey, 'base64'), at });
const post = async (w, path, body, key = '') => w.go(new Request(`https://free.test${path}`, { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body), headers: { authorization: `Bearer ${key}` } }));
const enter = async (w, acc = 'account1', key = chip()) => (await post(w, '/ticket', { acc, token: 'good', hw: prove(key, acc) })).json();
const say = (w, key, text = 'привіт', more = {}) => post(w, '/v1/chat/completions', { messages: [{ role: 'user', content: text }], ...more }, key);
const code = async (res) => (await res.json()).error.code;

test('an account gets an answer and pays the real price', async () => {
  const w = world(), { ticket, left } = await enter(w);
  assert.equal(left, 100);
  const res = await say(w, ticket, 'привіт', { model: '@cf/expensive', max_tokens: 1e6, tools: [{ type: 'function', function: { name: 'x' } }] });
  assert.match(await res.text(), /привіт/);
  await w.rest();
  assert.equal(w.kept.get('t'), Math.ceil((1000 * 9091 + 100 * 27273) / 1e6));
  assert.equal(w.asked[0].model, '@cf/google/gemma-4-26b-a4b-it'); // the caller does not choose
  assert.equal(w.asked[0].max_completion_tokens, 2048);
  assert.equal(w.asked[0].max_tokens, undefined);
  assert.equal(w.asked[0].tools.length, 1);
});

test('strangers, forged and old tickets are refused', async () => {
  const w = world(), key = chip();
  assert.equal(await code(await post(w, '/ticket', { acc: 'account1', token: 'bad', hw: prove(key, 'account1') })), 'signin');
  assert.equal(await code(await post(w, '/ticket', { acc: 'account1', token: 'good' })), 'hardware');
  assert.equal(await code(await post(w, '/ticket', { acc: 'account1', token: 'good', hw: prove(key, 'account2') })), 'hardware');
  assert.equal(await code(await post(w, '/ticket', { acc: 'account1', token: 'good', hw: prove(key, 'account1', Date.now() - 6e5) })), 'hardware');
  const { ticket } = await enter(w), [text, mark] = ticket.split('.');
  const other = Buffer.from(JSON.stringify({ acc: 'account2', hw: 'x', until: Date.now() + 1e9 })).toString('base64url');
  for (const t of ['', 'a', '.', `${other}.${mark}`, `${text}.AAAA`]) assert.equal((await say(w, t)).status, 401);
  mock.timers.enable({ apis: ['Date'], now: Date.now() + 13 * 36e5 });
  assert.equal(await code(await say(w, ticket)), 'ticket');
  mock.timers.reset();
  assert.equal(w.asked.length, 0);
});

test('a person has a share, a computer has one whatever account it takes', async () => {
  const w = world({ PERSON: '10' }), key = chip(), a = await enter(w, 'account1', key);
  await (await say(w, a.ticket)).text(); await w.rest();
  assert.equal(await code(await say(w, a.ticket)), 'person');
  const b = await enter(w, 'account2', key);
  assert.equal(b.left, 0);
  assert.equal(await code(await say(w, b.ticket)), 'person');
  const c = await enter(w, 'account3');
  assert.equal((await say(w, c.ticket)).status, 200);
});

test('everybody together never goes over the ceiling, also at once', async () => {
  const w = world({ TOTAL: '200' }), all = await Promise.all(Array.from({ length: 12 }, (_, i) => enter(w, `account${i}`)));
  const got = await Promise.all(all.map((x) => say(w, x.ticket)));
  const refused = got.filter((r) => r.status === 429);
  assert.equal(got.length - refused.length, 3); // each books 56 at first
  assert.equal(await code(refused[0]), 'total');
  assert.ok(w.kept.get('t') <= 200);
});

test('a new day starts anew, and yesterday’s request does not give anything back to it', async () => {
  const w = world({ PERSON: '10' }), key = chip(), noon = Date.UTC(2027, 0, 5, 23, 59);
  mock.timers.enable({ apis: ['Date'], now: noon });
  const { ticket } = await enter(w, 'account1', key), late = await say(w, ticket);
  mock.timers.setTime(noon + 12e4);
  assert.equal((await enter(w, 'account1', key)).left, 100);
  await late.text(); await w.rest();
  assert.equal(w.kept.get('t') || 0, 0);
  assert.equal((await say(w, ticket)).status, 200); // the ticket still holds: its secret outlives the day
  mock.timers.reset();
});

test('a broken model costs nothing and is told apart from an empty share', async () => {
  const w = world(), { ticket } = await enter(w);
  w.env.AI.fail = '3040: Capacity temporarily exceeded';
  assert.equal(await code(await say(w, ticket)), 'busy');
  w.env.AI.fail = '4006: you have used up your daily free allocation of 10,000 neurons';
  assert.equal(await code(await say(w, ticket)), 'total');
  assert.equal(w.kept.get('t'), 0);
});

test('a stopped answer keeps the booked price', async () => {
  const w = world(), { ticket } = await enter(w), res = await say(w, ticket);
  await res.body.cancel(); await w.rest();
  assert.equal(w.kept.get('t'), 56);
});

test('too often, too big, not a request', async () => {
  const w = world(), { ticket } = await enter(w);
  assert.equal(await code(await say(w, ticket, 'я'.repeat(90_000))), 'context');
  assert.equal((await say(w, ticket, 'я'.repeat(1_600_000))).status, 413);
  assert.equal((await post(w, '/v1/chat/completions', '{', ticket)).status, 400);
  assert.equal(await code(await post(w, '/v1/chat/completions', { messages: [{ role: 'user', content: [{ type: 'image_url', image_url: { url: 'https://inner.example/' } }] }] }, ticket)), 'image');
  let last;
  for (let i = 0; i < 21; i++) { last = await say(w, ticket); if (last.ok) { await last.text(); await w.rest(); } }
  assert.equal(await code(last), 'often');
});

test('a picture weighs as a picture, not as its letters', () => {
  const url = `data:image/jpeg;base64,${'A'.repeat(300_000)}`;
  assert.ok(weigh({ messages: [{ role: 'user', content: [{ type: 'image_url', image_url: { url } }] }] }) < 1300);
});
