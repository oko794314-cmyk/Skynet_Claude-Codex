// node mobile/check/free.js [folder for pictures]: Skynet Free on the phone, with the real deploy/free/worker.js and a made-up model.
const { serve, openPhone, chromium, ROOT } = require('./phone.js');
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
    const other = await open('bad'), no = await other.page.evaluate(() => globalThis.skynetPhone.api('/providers'));
    ok('without the account it says what is missing', !no[0].connected && /акаунт/.test(no[0].note), no[0]);
  } catch (e) { bad++; console.error(e); } finally { await browser.close(); site.close(); desk.kill(); }
  console.log(bad ? `${bad} failed` : 'all good'); process.exit(bad ? 1 : 0);
})();
