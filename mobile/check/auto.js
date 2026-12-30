// node mobile/check/auto.js [folder for pictures]: «Авто» on the phone, free services made up here.
const { serve, openPhone, chromium } = require('./phone.js');
const http = require('http'), path = require('path');

const shots = process.argv[2], refuse = {}, asked = [];
let bad = 0;
const ok = (what, yes, more = '') => { if (!yes) bad++; console.log(`${yes ? '  ok ' : 'FAIL '} ${what}${yes ? '' : ` ${JSON.stringify(more)}`}`); };

(async () => {
  const toy = http.createServer(async (q, r) => {
    let t = ''; for await (const x of q) t += x;
    const b = JSON.parse(t); asked.push(b);
    if (refuse[b.model]) { r.writeHead(refuse[b.model]); return r.end('{"error":{"message":"limit"}}'); }
    r.end(`data: ${JSON.stringify({ choices: [{ delta: { content: b.model } }], usage: { prompt_tokens: 5, completion_tokens: 1 } })}\n\ndata: [DONE]\n\n`);
  });
  await new Promise((yes) => toy.listen(0, '127.0.0.1', yes));
  const base = `http://127.0.0.1:${toy.address().port}`, k = (key) => ({ key, base });
  const site = await serve(), browser = await chromium.launch(), address = `http://127.0.0.1:${site.address().port}/`;
  try {
    const { page, phone } = await openPhone(browser, address, { secret: JSON.stringify({ keys: { gemini: k('g'), groq: k('q'), openrouter: k('o') } }) });
    const say = (content = 'привіт') => page.evaluate(async (c) => {
      const { id } = await globalThis.skynetPhone.api('/runs', 'POST', { model: 'auto/free', messages: [{ role: 'user', content: c }] }), out = [];
      await globalThis.skynetPhone.stream(`/runs/${id}/events`, null, (e, d) => out.push([e, d])); return out;
    }, content);
    const text = (l) => l.find(([e]) => e === 'message.completed')?.[1].text || l.find(([e]) => e === 'error')?.[1].message;
    const rows = await page.evaluate(() => globalThis.skynetPhone.api('/providers'));
    ok('three services belong to it, each with a link to the key', rows.filter((p) => p.auto && /^https/.test(p.base_url)).length === 3, rows);
    ok('a light talk goes to the light Gemini', text(await say()) === 'gemini-3.5-flash-lite');
    refuse['gemini-3.5-flash-lite'] = 429;
    ok('on a limit the next one answers', text(await say()) === 'qwen/qwen3.8-27b');
    const before = asked.length; await say();
    ok('the resting one is not asked again', asked.length === before + 1, asked.length - before);
    ok('a long talk skips the small Groq limit', text(await say('д'.repeat(30000))) === 'gemini-3.1-flash-lite');
    for (const m of ['gemini-3.8-flash', 'gemini-4-hydrogen', 'gemini-3.1-flash-lite', 'qwen/qwen3.8-27b', 'openai/gpt-oss-120b', 'openrouter/free']) refuse[m] = 401;
    refuse['gemini-3.5-flash-lite'] = 401;
    const end = await say(); // the first one still rests for a minute, so this waits for it once
    ok('when nothing is left it says so', /вичерпані/.test(text(end)), end);
    ok('no errors on the page', !phone.errors.length, phone.errors);
    if (shots) {
      await page.evaluate(() => globalThis.skynetPhone.api('/providers/openrouter', 'DELETE'));
      await page.fill('.welcome [name=n]', 'Світ'); await page.click('.welcome .btn.main'); await page.waitForTimeout(5000);
      await page.evaluate(() => { sessionStorage.setItem('sk-settings', 'models'); }); await page.evaluate(async () => (await import('/core/shell.js')).openTab('settings'));
      await page.waitForTimeout(2500); await page.evaluate(() => document.querySelectorAll('.toast').forEach((t) => t.remove())); await page.screenshot({ path: path.join(shots, 'auto.png') });
      await page.click('[data-getkey]'); await page.waitForTimeout(300); ok('the button opens the page with the key', /openrouter\.ai\/keys/.test(phone.opened.at(-1)), phone.opened);
    }
  } catch (e) { bad++; console.error(e); } finally { await browser.close(); site.close(); toy.close(); }
  console.log(bad ? `${bad} failed` : 'all good'); process.exit(bad ? 1 : 0);
})();
