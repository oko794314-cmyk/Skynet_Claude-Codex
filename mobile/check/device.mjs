// The phone's own Firebase client (web/phone/fire.js) run by Node, one JSON line in and one out, so that
// tests/test_phone_fire.py can put it through the same tests as the computer's client.
import { createInterface } from 'node:readline';

const send = (m) => globalThis.skynetNative.onmessage({ data: JSON.stringify(m) }), streams = new Map();
globalThis.skynetTest = true;
globalThis.skynetNative = {
  async postMessage(text) {
    const { n, do: what, url, method, headers, body, id } = JSON.parse(text);
    if (what === 'http.stop') { streams.get(id)?.abort(); return send({ n, ok: true, value: null }); }
    const c = new AbortController();
    try {
      const r = await fetch(url, { method, headers, body, redirect: 'manual', signal: c.signal });
      if (what === 'http') return send({ n, ok: true, value: { status: r.status, date: r.headers.get('date'), body: await r.text() } });
      streams.set(n, c);
      const d = new TextDecoder();
      for await (const x of r.body) send({ n, part: d.decode(x, { stream: true }) });
      send({ n, ok: true, value: { status: r.status } });
    } catch (e) { send({ n, error: e.message }); } finally { streams.delete(n); }
  },
};
const { connect } = await import('../web/phone/fire.js');
const [site, config] = process.argv.slice(2), box = {}, fire = connect(site, JSON.parse(config), box, async () => {});
createInterface({ input: process.stdin }).on('line', async (line) => {
  const { i, method, path, body } = JSON.parse(line);
  const [status, data] = await fire.handle(method, path, body).catch((e) => [500, { error: { code: 'crash', message: e.stack } }]);
  if (data?.recovery) data.recovery = await data.recovery;
  process.stdout.write(`${JSON.stringify({ i, status, data: data ?? null, state: box })}\n`);
}).on('close', () => process.exit(0));
