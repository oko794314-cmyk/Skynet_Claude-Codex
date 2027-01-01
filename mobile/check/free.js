// node mobile/check/free.js [folder for pictures]: Skynet Free on the phone, with the real deploy/free/worker.js and a made-up model.
const { later, serve, openPhone, chromium, ROOT } = require('./phone.js');
const { spawn } = require('child_process'), path = require('path');

const HOME = 'https://home.test', shots = process.argv[2];
let bad = 0;
const ok = (what, yes, more = '') => { if (!yes) bad++; console.log(`${yes ? '  ok ' : 'FAIL '} ${what}${yes ? '' : ` ${JSON.stringify(more)}`}`); };

(async () => {
  const desk = spawn('node', [path.join(ROOT, 'deploy/free/desk.mjs')]), free = await new Promise((yes) => desk.stdout.once('data', (d) => yes(String(d).trim())));
  const site = await serve({ url: HOME, apiKey: 'k', databaseURL: 'https://base.home.test', free }), browser = await chromium.launch(), address = `http://127.0.0.1:${site.address().port}/`;
  const open = (word) => openPhone(browser, address, { net: (u) => (/securetoken/.test(u) ? JSON.stringify({ id_token: word, refresh_token: 'r', expires_in: '3600' }) : /base\.home\.test/.test(u) ? 'null' : ''),
    secret: JSON.stringify({ account: { server: HOME, token: 'firebase', known: {}, fire: { uid: 'phoneuser1', refresh: 'r', acc: 'account1', key: 'AAAA', slot: '1', keys: {} } }, keys: {} }) });
  try {
    const { page } = await open('good'), api = (p) => page.evaluate((x) => globalThis.skynetPhone.api(x), p);
    const row = (await api('/providers'))[0];
    ok('the row says how much is left', row.id === 'skynet' && row.connected && /100%/.test(row.note), row);
    ok('it is the only model of a new person', JSON.stringify((await api('/models')).map((m) => m.id)) === '["skynet/free"]');
    const events = await page.evaluate(async () => {
      const { id } = await globalThis.skynetPhone.api('/runs', 'POST', { model: 'skynet/free', messages: [{ role: 'user', content: 'привіт' }] }), out = [];
      await globalThis.skynetPhone.stream(`/runs/${id}/events`, null, (k, d) => out.push([k, d])); return out;
    });
    ok('it answers without a key', events.some(([k, d]) => k === 'message.completed' && /Чую: привіт/.test(d.text)), events);
    if (shots) {
      await page.fill('.welcome [name=n]', 'Світ'); await page.click('.welcome .btn.main'); await page.waitForTimeout(5000);
      await page.evaluate(() => { sessionStorage.setItem('sk-settings', 'models'); }); await page.evaluate(async () => (await import('/core/shell.js')).openTab('settings'));
      await page.waitForTimeout(2500); await page.evaluate(() => document.querySelectorAll('.toast').forEach((t) => t.remove())); await page.screenshot({ path: path.join(shots, 'free.png') });
    }
    { // the round button of an empty chat starts a talk aloud; two silences end it
      const talk = await open('good'), p = talk.page; let hold; const heard = ['привіт']; let asked = 0;
      await p.fill('.welcome [name=n]', 'Світ'); await p.click('.welcome .btn.main'); await p.evaluate(async () => (await import('/core/shell.js')).openTab('chat'));
      Object.defineProperty(talk.phone, 'words', { get: () => { asked++; return heard.shift() || new Promise((yes) => { hold = yes; }); } });
      await p.click('.pi-go[data-act=talk]');
      const until = async (f) => { for (let i = 0; i < 60 && !f(); i++) await p.waitForTimeout(100); return !!f(); };
      ok('a talk: the answer is said aloud', await until(() => talk.phone.said.some((t) => /Чую: привіт/.test(t))), talk.phone.said);
      ok('a talk: it listens again', await until(() => asked === 2) && !!await p.waitForSelector('.pi-go[data-act=end]', { timeout: 5000 }).catch(() => null), asked);
      if (shots) { await p.waitForTimeout(500); await p.screenshot({ path: path.join(shots, 'talk.png') }); }
      const pill = () => p.evaluate(() => /Слухаю/.test(document.querySelector('.isle, #isle, [class*=island]')?.innerText || '')), go = (id) => p.evaluate(async (x) => (await import('/core/shell.js')).openTab(x), id);
      ok('a talk: no pill over the chat itself', !await pill()); await go('notes'); await p.waitForTimeout(900); ok('a talk: the pill is seen from another tab', await pill()); await go('chat'); await p.waitForTimeout(900); ok('a talk: and leaves again', !await pill());
      hold(''); ok('a talk: silence ends it', await until(() => asked === 3)); hold(''); ok('a talk: the button is back', !!await p.waitForSelector('.pi-go[data-act=talk]', { timeout: 5000 }).catch(() => null));
      const sound = await p.evaluate(async () => { const m = await import('/core/click.js'); m.click('tap', 'glass'); const r = await fetch('/sounds/glass-tap.mp3'); return (await new OfflineAudioContext(1, 1, 44100).decodeAudioData(await r.arrayBuffer())).duration > 0; });
      ok('the new click sounds play', sound); ok('no errors in the talk', !talk.phone.errors.length, talk.phone.errors); await talk.ctx.close();
    }
    { // «Скайнет, прокидайся»: the switch, and the talk that begins with what was said after the phrase
      const w = await open('good'), p = w.page; let hold; const until = async (f) => { for (let i = 0; i < 60 && !await f(); i++) await p.waitForTimeout(100); return !!await f(); }, text = () => p.textContent('[data-wakes]');
      w.phone.slow = 900; Object.defineProperty(w.phone, 'words', { get: () => new Promise((yes) => { hold = yes; }) });
      await p.fill('.welcome [name=n]', 'Світ'); await p.click('.welcome .btn.main');
      await p.evaluate(() => { sessionStorage.setItem('sk-settings', 'voice'); }); await p.evaluate(async () => (await import('/core/shell.js')).openTab('settings'));
      ok('waking: off at first', await until(async () => /Скажеш фразу/.test(await text())), await text().catch(() => ''));
      const answers = []; w.phone.take = () => new Promise((yes) => answers.push(yes)); const said = async (what) => { await until(() => answers.length); answers.shift()(what); }, note = () => p.textContent('.meet small');
      await p.click('[data-wakes] .sw'); ok('waking: at once it asks to say the phrase', await until(async () => /Слухаю/.test(await note())), await note().catch(() => ''));
      await said('short'); ok('waking: an unclear one is asked again', await until(async () => /Не розчув/.test(await note())));
      await said('got'); ok('waking: one time is enough', await until(async () => /Запам’ятав/.test(await note())));
      if (shots) { await p.waitForTimeout(400); await p.screenshot({ path: path.join(shots, 'wake-take.png') }); }
      await p.keyboard.press('Escape'); ok('waking: it waits for the phrase', await until(async () => /Чекаю на фразу/.test(await text())) && w.phone.wake.on && w.phone.wake.own && !w.phone.wake.here && w.phone.enough, await text());
      ok('waking: says whose phrase it is', /Записана твоїм голосом/.test(await text()));
      await p.selectOption('[data-wake=phrase]', 'Привіт, Скайнет'); ok('waking: another phrase', await until(async () => /Завантажую розпізнавач, 30%/.test(await text())) && await until(() => w.phone.wake.phrase === 'Привіт, Скайнет' && !w.phone.wake.own));
      if (shots) { await p.evaluate(() => { document.querySelectorAll('.toast').forEach((t) => t.remove()); document.querySelector('[data-wakes]').scrollIntoView({ block: 'center' }); }); await p.waitForTimeout(500); await p.screenshot({ path: path.join(shots, 'wake.png') }); }
      await p.click('[data-wake-over]'); await w.phone.event('woke', 'яка завтра погода');
      ok('waking: what was said after the phrase is the first request', await until(() => w.phone.said.some((t) => /Чую: яка завтра погода/.test(t))), w.phone.said);
      ok('waking: no errors', !w.phone.errors.length, w.phone.errors); await w.ctx.close();
    }
    const other = await open('bad'), no = await other.page.evaluate(() => globalThis.skynetPhone.api('/providers'));
    ok('without the account it says what is missing', !no[0].connected && /акаунт/.test(no[0].note), no[0]);
    // a QR of an old account that lives inside a computer: the address is dead, the cloud is not to blame
    for (const [net, want] of [[true, /живе лише на комп’ютері/], [false, /без інтернету/]]) {
      const lost = await openPhone(browser, address, { scan: () => 'http://127.0.0.1:1/d#ABCD-EFGH', net: (u) => { if (!net && !u.includes('127.0.0.1')) throw new Error('Unable to resolve host'); return /googleapis/.test(u) ? '{}' : ''; } });
      await lost.page.fill('.welcome [name=n]', 'Світ'); await lost.page.click('.welcome .btn.main'); await later(lost.page);
      await lost.page.evaluate(async () => (await import('/core/shell.js')).openTab('defense')); await lost.page.click('[data-df=scan]');
      const said = await lost.page.waitForFunction(() => document.querySelector('.df .err')?.textContent, null, { timeout: 12000 }).then((h) => h.jsonValue(), () => '');
      ok(net ? 'a dead QR address: names the computer, not the internet' : 'no internet: says so', want.test(said), said);
      if (shots) await lost.page.screenshot({ path: path.join(shots, `lost-${net}.png`) });
      await lost.ctx.close();
    }
  } catch (e) { bad++; console.error(e); } finally { await browser.close(); site.close(); desk.kill(); }
  console.log(bad ? `${bad} failed` : 'all good'); process.exit(bad ? 1 : 0);
})();
