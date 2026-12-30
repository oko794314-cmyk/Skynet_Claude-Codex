// For checks only: the real worker.js on 127.0.0.1 with a made-up base (any account whose token is «good») and a made-up model.
//   node deploy/free/desk.mjs [port]      see test.mjs and tests/test_free.py
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import worker, { Meter } from './worker.js';

export function world(vars = {}) {
  const text = readFileSync(new URL('wrangler.toml', import.meta.url), 'utf8');
  const env = { ...Object.fromEntries([...text.split('[vars]')[1].matchAll(/^(\w+) = "(.*)"$/gm)].map((m) => [m[1], m[2]])), BASE: 'https://base.test', ...vars };
  const kept = new Map(), asked = [], jobs = [];
  const storage = {
    get: async (k) => (Array.isArray(k) ? new Map(k.filter((x) => kept.has(x)).map((x) => [x, kept.get(x)])) : kept.get(k)),
    put: async (k, v) => { if (typeof k === 'object') Object.entries(k).forEach(([a, b]) => kept.set(a, b)); else kept.set(k, v); },
    deleteAll: async () => kept.clear(),
  };
  const meter = new Meter({ storage }, env);
  let line = Promise.resolve(); // a Durable Object lets nobody in while it waits for its storage
  env.METER = { idFromName: (n) => n, get: () => ({ fetch: (url, init) => (line = line.then(() => meter.fetch(new Request(url, init)))) }) };
  env.AI = {
    run: async (model, body) => {
      asked.push({ model, ...body });
      if (env.AI.fail) throw new Error(env.AI.fail);
      const said = body.messages.findLast((m) => m.role === 'user').content, put = (x) => `data: ${JSON.stringify(x)}\n\n`;
      const parts = [put({ choices: [{ delta: { content: 'Чую: ' } }] }), put({ choices: [{ delta: { content: String(said).slice(0, 40) } }] }), put({ choices: [], usage: { prompt_tokens: 1000, completion_tokens: 100 } }), 'data: [DONE]\n\n'];
      return new Blob(parts).stream();
    },
  };
  const go = async (req) => { const res = await worker.fetch(req, env, { waitUntil: (p) => jobs.push(p) }); return res; };
  return { env, kept, asked, go, rest: () => Promise.all(jobs) };
}

const real = globalThis.fetch;
globalThis.fetch = async (url, init) => {
  const u = new URL(url);
  return u.host === 'base.test' ? Response.json(1, { status: u.searchParams.get('auth') === 'good' ? 200 : 401 }) : real(url, init);
};

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const { go } = world();
  const server = createServer(async (q, r) => {
    let body = '';
    for await (const c of q) body += c;
    const res = await go(new Request(`http://127.0.0.1${q.url}`, { method: q.method, headers: { authorization: q.headers.authorization || '' }, ...(q.method === 'GET' ? {} : { body }) }));
    r.writeHead(res.status, Object.fromEntries(res.headers));
    r.end(Buffer.from(await res.arrayBuffer()));
  });
  server.listen(+process.argv[2] || 0, '127.0.0.1', () => console.log(`http://127.0.0.1:${server.address().port}`));
}
