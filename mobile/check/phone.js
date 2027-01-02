// A phone made of a browser: serves the app the way Android does and answers the bridge (mobile/app/.../Bridge.kt) from Node.
const http = require('http'), fs = require('fs'), path = require('path');
const { execFileSync } = require('child_process'), { createHash, createSign, generateKeyPairSync } = require('crypto');
const { chromium, devices } = require('playwright');

const ROOT = path.resolve(__dirname, '../..'), UI = path.join(ROOT, 'desktop/ui/v2'), WEB = path.join(ROOT, 'mobile/web');
const PY = fs.existsSync(path.join(ROOT, '.venv/bin/python')) ? path.join(ROOT, '.venv/bin/python') : 'python3';
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.woff2': 'font/woff2' };

/** `home`: what phone/home.json says, the cloud of the accounts. Without it the phone has no address of its own. */
function serve(home) {
  const s = http.createServer((q, r) => {
    const name = decodeURIComponent(new URL(q.url, 'http://x').pathname).replace(/^\/$/, '/index.html');
    if (name === '/phone/home.json' && home) { r.writeHead(200, { 'Content-Type': 'application/json' }); return r.end(JSON.stringify(home)); }
    const file = (['/ring.js', '/skynet-snow.js', '/skynet-snow-draw.js', '/skynet-ornaments.js'].includes(name) ? [path.dirname(UI)] : [WEB, UI]).map((d) => path.join(d, name)).find((f) => f.startsWith(ROOT) && fs.existsSync(f));
    if (!file) { r.writeHead(404); return r.end(); }
    r.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' }); fs.createReadStream(file).pipe(r);
  });
  return new Promise((yes) => s.listen(0, '127.0.0.1', () => yes(s)));
}

/** Opens the app on a Pixel-sized screen. `phone` holds what Android would: secrets, alarms, and what the test wants to answer. */
async function openPhone(browser, address, phone = {}) {
  const ctx = await browser.newContext({ ...devices['Pixel 7'], locale: 'uk-UA', timezoneId: 'Europe/Kyiv', ...(phone.context || {}) });
  const page = await ctx.newPage(), streams = new Map();
  let walk = null;
  Object.assign(phone, { secret: phone.secret || '', alarms: [], opened: [], said: [], errors: [], left: 0 });
  page.on('pageerror', (e) => phone.errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/open-meteo|ERR_TUNNEL|ERR_|Failed to load resource/.test(m.text())) phone.errors.push(m.text()); });
  const chip = generateKeyPairSync('ec', { namedCurve: 'P-256' }), pub = chip.publicKey.export({ type: 'spki', format: 'der' });
  const wakes = () => (phone.wake ||= { able: true, on: false, plug: false, phrase: 'Скайнет, прокидайся', own: false, recorded: false, here: false, state: '', over: false, size: 102261698 });
  const ops = {
    hardware: ({ text, at }) => ({ id: createHash('sha256').update(pub).digest('hex').slice(0, 32), kind: 'phone', at, pub: pub.toString('base64'), sig: createSign('SHA256').update(text + at).sign(chip.privateKey, 'base64') }),
    'net.ip': () => Object.values(require('os').networkInterfaces()).flat().filter((x) => x.family === 'IPv4' && !x.internal).map((x) => x.address),
    device: () => ({ name: phone.name || 'Pixel 7', version: phone.version || '1.0' }),
    'secret.get': () => phone.secret, 'secret.set': ({ value }) => { phone.secret = value; },
    async http({ url, method, headers, body }) { const mine = phone.net?.(url); if (mine) return { status: 200, date: '', body: mine }; const r = await fetch(url, { method, headers, body, redirect: 'manual' }); return { status: r.status, date: r.headers.get('date'), body: await r.text() }; },
    async 'http.stream'({ url, method, headers, body, n }, part) {
      const c = new AbortController(); streams.set(n, c);
      try {
        const r = await fetch(url, { method, headers, body, signal: c.signal });
        if (!r.ok) return { status: r.status, body: await r.text() };
        const d = new TextDecoder(); for await (const x of r.body) await part(d.decode(x, { stream: true }));
        return { status: r.status };
      } catch (e) { if (c.signal.aborted) return { status: 0 }; throw e; } finally { streams.delete(n); }
    },
    'http.stop': ({ id }) => { streams.get(id)?.abort(); },
    scan: () => phone.scan?.() || null,
    qr: ({ text }) => execFileSync(PY, ['-c', 'import sys;from skynet_core.accounts.server import qr_svg;print(qr_svg(sys.argv[1]))', text], { cwd: ROOT }).toString(),
    bio: () => { phone.bio = (phone.bio || 0) + 1; if (phone.noBio) throw Object.assign(new Error('Скасовано'), { code: 'cancel' }); },
    'alarm.list': () => clocks(), 'alarm.set': ({ list }) => { phone.clocks = list; return clocks(); }, 'alarm.enough': () => clocks(), 'alarm.full'() { phone.full = true; },
    remind: ({ list }) => { phone.alarms = list; }, open: ({ url }) => { phone.opened.push(url); },
    apps: () => [{ id: 'org.telegram.messenger', name: 'Telegram' }, { id: 'com.google.android.youtube', name: 'YouTube' }, { id: 'com.spotify.music', name: 'Spotify' }], 'app.icon': () => '', launch: ({ id }) => { phone.opened.push(id); },
    volume: ({ level }) => { if (level !== undefined) phone.volume = level; return phone.volume ?? .5; },
    speak: ({ text }) => { phone.said.push(text); }, hush() {}, listen: () => phone.words || '', 'listen.stop'() {}, 'listen.cancel'() {},
    // what WakeEar.kt answers
    async wake(m, part) { const w = wakes(); if (m.own) w.own = true; if (m.phrase) w.own = false; if ((m.on || (w.on && m.phrase)) && !w.own && !w.here) { await part(.3); await new Promise((r) => setTimeout(r, phone.slow || 0)); await part(1); w.here = true; } for (const k of ['on', 'plug', 'phrase']) if (k in m) w[k] = m[k]; w.state = w.on ? 'waits' : ''; return { ...w }; },
    async 'wake.take'(m, part) { await part(.05); const what = await phone.take(); if (what === 'got' || what === 'done') { const w = wakes(); w.own = w.recorded = true; } return what; }, 'wake.enough'() { phone.enough = true; },
    'wake.over'() { phone.wake.over = true; },
    'update.look': () => (phone.early && phone.beta) || (phone.release ?? null), 'notify.allow': ({ ask }) => { if (ask) phone.may = true; return phone.may ?? true; }, 'update.early': ({ on }) => (phone.early = on ?? !!phone.early), 'update.get': async (m, part) => { phone.got = m; await part(.5); await phone.slow?.(part); return phone.allowed !== false; }, 'update.install': (m) => { phone.updated = m; }, copy: ({ text }) => { phone.copied = text; }, save: ({ name }) => { phone.saved = name; }, buzz() {},
    // the agent's browser: a page apart, as Walker.kt keeps it
    async 'web.go'({ url }) { walk ||= await (phone.sites || ctx).newPage(); try { await walk.goto(url); } catch (e) { return { error: e.message.split('\n')[0] }; } return ops['web.settle'](); },
    async 'web.settle'() { await walk.waitForTimeout(120); await walk.waitForLoadState(); return { url: walk.url(), title: await walk.title() }; },
    'web.run': ({ js }) => walk.evaluate(js), async 'web.show'({ title }) { phone.shown = title; await phone.byHand?.(walk); }, async 'web.shot'() { return (await walk.screenshot({ type: 'jpeg', quality: 60 })).toString('base64'); }, async 'web.close'() { await walk?.close(); walk = null; },
    contacts: () => { if (!phone.contacts) throw new Error('Дозволь контакти'); return phone.contacts; }, call: ({ number }) => { (phone.calls ||= []).push(number); return 'call'; }, message: (m) => { (phone.letters ||= []).push(m); },
    notify: (m) => { (phone.notes ||= []).push(m); }, busy: ({ text }) => { (phone.busy ||= []).push(text); },
    leave() { phone.left += 1; },
  };
  /* what Alarms.kt answers */
  const clocks = () => ({ quiet: !!phone.quiet, full: phone.full !== false, later: 0, list: (phone.clocks || []).map((a) => { const [h, m] = a.time.split(':'), d = new Date(); d.setHours(h, m, 0, 0); while (d <= Date.now() || (a.days.length && !a.days.includes((d.getDay() + 6) % 7))) d.setDate(d.getDate() + 1); return { ...a, next: a.on ? +d : 0 }; }) });
  const tell = (m) => page.evaluate((t) => globalThis.skynetNative.onmessage({ data: t }), JSON.stringify(m)).catch(() => {});
  phone.event = (event, value) => tell({ event, value });
  await page.exposeBinding('toPhone', async (_, text) => {
    const m = JSON.parse(text), op = ops[m.do];
    if (!op) return tell({ n: m.n, error: `немає дії ${m.do}` });
    try { await tell({ n: m.n, ok: true, value: (await op(m, (part) => tell({ n: m.n, part }))) ?? null }); } catch (e) { await tell({ n: m.n, error: e.message, code: e.code }); }
  });
  await page.addInitScript(() => {
    globalThis.skynetTest = true;
    globalThis.skynetNative = { postMessage: (t) => globalThis.toPhone(t), onmessage: null };
    document.addEventListener('DOMContentLoaded', () => { document.documentElement.style.setProperty('--safe-top', '28px'); document.documentElement.style.setProperty('--safe-low', '16px'); });
  });
  await page.goto(address);
  await page.waitForFunction(() => document.querySelector('#main')?.children.length && document.querySelector('#boot').hidden, null, { timeout: 15000 });
  return { page, ctx, phone };
}
/** The shield pulled by a finger onto a number; `n` null: dropped halfway. */
async function pullTo(page, n) {
  const mid = async (q) => { const r = await page.locator(q).boundingBox(); return [r.x + r.width / 2, r.y + r.height / 2]; };
  await page.waitForSelector('[data-yes],.pull-puck'); if (await page.$('[data-yes]')) await page.click('[data-yes]');
  await page.waitForSelector('.pull-puck'); await page.waitForTimeout(700);
  const [x, y] = await mid('.pull-puck'), [a, b] = n === null ? [x, y - 30] : await mid(`.pull-to [data-n="${n}"]`);
  await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move((x + a) / 2, (y + b) / 2, { steps: 5 }); await page.mouse.move(a, b, { steps: 6 }); await page.mouse.up();
}
/** Every start asks to sign in or create an account; a test that is not about it says «Пізніше». */
async function later(page) { await page.waitForSelector('dialog[open] [data-make]', { timeout: 9000 }); await page.waitForTimeout(400); await page.keyboard.press('Escape'); await page.waitForSelector('dialog[open] [data-make]', { state: 'detached' }); }
module.exports = { later, pullTo, serve, openPhone, chromium, ROOT, PY };
