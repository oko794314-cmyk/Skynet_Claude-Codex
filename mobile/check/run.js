// node mobile/check/run.js [folder for pictures]: the phone app against a real accounts server and a stand-in model.
const { serve, openPhone, chromium, ROOT, PY } = require('./phone.js');
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), http = require('http'), path = require('path');

const shots = process.argv[2], wait = (ms) => new Promise((r) => setTimeout(r, ms));
let bad = 0;
const ok = (what, yes, more = '') => { if (!yes) bad++; console.log(`${yes ? '  ok ' : 'FAIL '} ${what}${yes ? '' : ` ${JSON.stringify(more)}`}`); };
const until = async (fn, ms = 12000) => { for (const t = Date.now(); Date.now() - t < ms; await wait(150)) { const x = await fn(); if (x) return x; } return null; };

/** A model that adds a task when asked to remind, and otherwise repeats. */
function model() {
  const s = http.createServer(async (q, r) => {
    if (q.url.endsWith('/models')) { r.end(JSON.stringify({ data: [{ id: 'toy' }, { id: 'toy-embed' }] })); return; }
    let t = ''; for await (const c of q) t += c;
    const { messages } = JSON.parse(t), last = messages.at(-1), send = (d) => r.write(`data: ${JSON.stringify(d)}\n\n`);
    r.writeHead(200, { 'Content-Type': 'text/event-stream' });
    if (last.role === 'user' && /нагадай/i.test(last.content)) {
      const a = JSON.stringify({ title: 'подзвонити мамі', time: '23:59' });
      send({ choices: [{ delta: { tool_calls: [{ index: 0, id: 'c1', function: { name: 'plan_add', arguments: a.slice(0, 9) } }] } }] });
      send({ choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: a.slice(9) } }] } }] });
    } else for (const w of ['Готово, ', '**зробив**.']) { send({ choices: [{ delta: { content: w } }] }); await wait(60); }
    send({ choices: [], usage: { prompt_tokens: 100, completion_tokens: 20 } });
    r.end('data: [DONE]\n\n');
  });
  return new Promise((yes) => s.listen(0, '127.0.0.1', () => yes(s)));
}

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sk-phone-')), port = 8791, base = `http://127.0.0.1:${port}`;
  const server = spawn(PY, ['-m', 'skynet_core.accounts'], { cwd: ROOT, env: { ...process.env, SKYNET_ACCOUNTS_DIR: dir, SKYNET_ACCOUNTS_PORT: port }, stdio: 'ignore' });
  const site = await serve(), toy = await model(), browser = await chromium.launch(), address = `http://127.0.0.1:${site.address().port}/`;
  const pc = async (p, body, token, method) => { const r = await fetch(`${base}/v1/${p}`, { method: method || (body ? 'POST' : 'GET'), headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body && JSON.stringify(body) }); return r.json(); };
  try {
    ok('accounts server is up', await until(() => fetch(`${base}/v1/info`).then((r) => r.ok, () => false), 20000));
    const me = await pc('register', { email: 'svit@example.com', password: 'довга-фраза-для-входу', name: 'Світ', device: { name: 'Мій ПК', kind: 'pc' } });
    const phone = { scan: () => phone.qr }, { page, ctx } = await openPhone(browser, address, phone);
    const tab = (id) => page.evaluate(async (t) => (await import('/core/shell.js')).openTab(t), id);
    const shot = async (n) => { if (shots) { await page.evaluate(() => document.querySelectorAll('.toast').forEach((t) => t.remove())); await page.screenshot({ path: path.join(shots, `${n}.png`) }); } };
    const text = (q) => page.textContent(q).catch(() => '');
    await page.fill('.welcome [name=n]', 'Світ'); await page.click('.welcome .btn.main');

    console.log('joining by QR');
    await tab('defense'); await wait(700); await shot('1-defense-start');
    phone.qr = 'https://evil.example/login'; await page.click('[data-df=scan]');
    ok('a foreign QR is refused', await until(async () => /не код Скайнета/.test(await text('.df .err'))), await text('.df'));
    const inv = await pc('invite', {}, me.token);
    phone.qr = `${base}/d#${inv.code}`; await page.click('[data-df=scan]');
    const number = +await until(() => text('.df-wait .df-big')); await wait(500); await shot('2-defense-number');
    const req = await until(async () => (await pc('defense', null, me.token)).requests[0]);
    ok('the PC sees the phone', req?.device === 'Pixel 7' && req.kind === 'phone' && req.why === 'invite' && req.choices.includes(number), req);
    await pc(`defense/${req.id}`, { ok: true, number }, me.token);
    ok('the phone is in', await until(async () => /^[A-Z2-9]{5}$/.test(await text('.df-ring .code'))), await text('.df'));
    ok('the code is the same as on the PC', (await text('.df-ring .code')) === (await pc('defense', null, me.token)).code);
    ok('the key lies in the protected store only', /token/.test(phone.secret) && !await page.evaluate(() => JSON.stringify(localStorage).includes('token')));
    await wait(700); await shot('3-defense-code');

    console.log('somebody signs in');
    await tab('home');
    const login = (p = 'довга-фраза-для-входу') => pc('login', { email: 'svit@example.com', password: p, device: { name: 'Ноутбук Олега', kind: 'laptop' } });
    let k = await login();
    await page.waitForSelector('dialog.df-ask', { timeout: 15000 }); await wait(500);
    const pull = async () => { const s = await page.locator('.df-slide button').boundingBox(), w = await page.locator('.df-slide').boundingBox(); await page.mouse.move(s.x + 27, s.y + 27); await page.mouse.down(); await page.mouse.move(w.x + w.width * .5, s.y + 27, { steps: 6 }); await page.mouse.move(w.x + w.width + 5, s.y + 27, { steps: 6 }); await page.mouse.up(); };
    await pull();
    ok('the slider sleeps until a number is chosen', (await pc('wait', { id: k.id, secret: k.secret })).status === 'pending');
    await page.click(`.df-nums [data-n="${k.number}"]`); await wait(300); await shot('4-defense-request'); await pull();
    ok('the right number lets in', await until(async () => (await pc('wait', { id: k.id, secret: k.secret })).status === 'approved'));
    const all = await pc('me', null, me.token), oleh = all.devices.find((d) => /Олега/.test(d.name));
    ok('three devices now', all.devices.length === 3, all.devices);
    await pc(`devices/${oleh.id}/remove`, { password: 'довга-фраза-для-входу' }, me.token);
    k = await login(); await page.waitForSelector('dialog.df-ask', { timeout: 15000 }); await page.click('.df-no');
    ok('«Це не я» refuses', await until(async () => (await pc('wait', { id: k.id, secret: k.secret })).status === 'denied'));
    await until(async () => !await page.$('dialog.df-ask'));
    k = await login(); await page.waitForSelector('dialog.df-ask', { timeout: 15000 }); await wait(400);
    await page.click(`.df-nums button:not([data-n="${k.number}"])`); await pull();
    ok('a wrong number refuses', await until(async () => (await pc('wait', { id: k.id, secret: k.secret })).status === 'denied'));

    console.log('the lock');
    await tab('defense'); await page.click('label.sw:has([data-lock])');
    ok('asks for a finger to switch on', await until(() => phone.bio === 1));
    await tab('home'); await tab('defense'); await wait(300); phone.noBio = true;
    ok('the code is hidden', await page.$('.df-ring.shut') && !await page.$('.df-ring .code')); await shot('5-defense-locked');
    await page.click('.df-ring'); await wait(300); ok('a refused finger shows nothing', !!await page.$('.df-ring.shut'));
    phone.noBio = false; await page.click('.df-ring'); ok('the finger opens it', await until(() => page.$('.df-ring .code')));
    ok('the tab tells who was refused', /Когось не впущено/.test(await text('.df-state')) && await until(async () => /Відхилено вхід/.test(await text('.df'))), await text('.df')); await shot('5-defense-open');
    await page.click('label.sw:has([data-whole])'); ok('the whole app gets a lock', await until(() => JSON.parse(phone.secret).whole)); await wait(300);

    console.log('the plan, the chat and the account');
    await page.evaluate(async (u) => { await globalThis.skynetPhone.api('/providers/custom', 'PUT', { api_key: u }); }, `http://127.0.0.1:${toy.address().port}/v1 k`).catch(() => {});
    ok('a model over plain http is refused', !(await page.evaluate(() => globalThis.skynetPhone.api('/models'))).length);
    const secret = JSON.parse(phone.secret); secret.keys.custom = { key: 'k', base: `http://127.0.0.1:${toy.address().port}/v1` }; phone.secret = JSON.stringify(secret);
    await wait(2500); await page.reload(); await page.waitForFunction(() => document.querySelector('#main')?.children.length && document.querySelector('#boot').hidden);
    ok('the app opens by itself after the finger', !await page.$('.df-shut'));
    phone.noBio = true; await page.reload(); await page.waitForSelector('.df-shut'); await wait(600); await shot('5-shut'); await phone.event('back'); ok('nothing goes past the lock', !!await page.$('.df-shut[open]')); phone.left = 0;
    phone.noBio = false; await page.click('.df-shut .btn'); ok('the finger lets in', await until(async () => !await page.$('.df-shut')));
    ok('still signed in after a restart', await until(() => page.evaluate(async () => (await import('/core/session.js')).session.signed)));
    await page.evaluate(async () => (await import('/tabs/chat.js')).sendToChat('Нагадай о 23:59 подзвонити мамі'));
    ok('the agent added the task', await until(() => page.evaluate(async () => (await import('/core/tasks.js')).tasks.all().some((t) => t.title === 'подзвонити мамі' && t.time === '23:59'))));
    ok('and answered', await until(async () => /зробив/.test(await text('.ai .said')))); await wait(600); await shot('6-chat');
    ok('Android will ring', phone.alarms.some((a) => a.title === 'подзвонити мамі'), phone.alarms);
    const synced = await until(async () => { const s = await pc('sync?since=0', null, me.token); return s.items.some((i) => i.kind === 'task' && i.data?.title === 'подзвонити мамі') && s.items.some((i) => i.kind === 'chat') && s; }, 20000);
    ok('the task and the chat are in the account', !!synced);
    ok('the phone keeps its Home to itself', !synced?.items.some((i) => i.kind === 'setting' && ['home', 'prefs'].includes(i.id)));
    await pc('sync', { items: [{ kind: 'note', id: 'n1', data: { id: 'n1', tab: 'З ПК', title: 'З ПК', text: 'Привіт, телефоне', items: [] }, base: 0, updated: Date.now() / 1000 }, { kind: 'fact', id: 'f1', data: { text: 'Любить чай' }, base: 0, updated: Date.now() / 1000 }] }, me.token);
    ok('a note and a fact came from the PC', await until(() => page.evaluate(async () => (await import('/tabs/notes.js')).notes.all().some((n) => n.id === 'n1') && (await globalThis.skynetPhone.api('/agent/memory')).some((f) => f.text === 'Любить чай')), 20000));
    for (const [n, id] of [['7-home', 'home'], ['8-morning', 'morning'], ['9-notes', 'notes'], ['10-account', 'account']]) { await tab(id); await wait(1300); await shot(n); }

    console.log('every tab and setting opens clean');
    for (const id of await page.evaluate(async () => { const s = await import('/core/shell.js'); return s.tabIds().filter((i) => s.hasTab(i)); })) { await tab(id); await wait(150); const wide = await page.evaluate(() => document.querySelector('#main').scrollWidth > innerWidth + 1); ok(`tab ${id}`, !wide, 'wider than the screen'); }
    await tab('settings');
    for (const p of await page.$$eval('.stile', (l) => l.map((x) => x.dataset.page))) { await page.evaluate((k) => document.querySelector(`.stile[data-page="${k}"]`)?.click(), p); await wait(500); const t = await text('.view'); ok(`settings ${p}`, !/ноутбу|цього немає|undefined|Помилка/.test(t), t.slice(0, 600)); if (shots) await shot(`s-${p}`); await tab('home'); await tab('settings'); }

    console.log('taken out');
    await tab('defense'); await phone.event('back'); ok('back leads home', await until(() => page.evaluate(() => document.querySelector('#main').classList.contains('t-home'))));
    await phone.event('back'); ok('and then out', await until(() => phone.left === 1));
    const mine = (await pc('me', null, me.token)).devices.find((d) => d.kind === 'phone');
    await pc(`devices/${mine.id}/remove`, { password: 'довга-фраза-для-входу' }, me.token);
    await tab('defense'); ok('the phone notices and asks to join again', await until(() => page.$('[data-df=scan]'), 20000));
    ok('its key is gone', !JSON.parse(phone.secret).account.token);
    ok('no errors in the page', !phone.errors.length, phone.errors);
    await ctx.close();
  } catch (e) { bad++; console.error(e); } finally {
    await browser.close(); site.close(); toy.close(); server.kill(); fs.rmSync(dir, { recursive: true, force: true });
  }
  console.log(bad ? `${bad} failed` : 'all good'); process.exit(bad ? 1 : 0);
})();
