// Walks through the page of the installer in Chromium with the stand-in for the program: node installer/check/ui.cjs [folder for pictures]
const { chromium } = require('playwright'), http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert');
const UI = path.join(__dirname, '../window/ui'), FONT = path.join(__dirname, '../../desktop/ui/v2/core'), out = process.argv[2];
const KIND = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', webp: 'image/webp', png: 'image/png', woff2: 'font/woff2' };
(async () => {
  const server = http.createServer((q, r) => {
    const n = q.url.split('?')[0].slice(1) || 'index.html', f = n.endsWith('.woff2') ? path.join(FONT, `onest-${n.replace('.woff2', '')}-wght-normal.woff2`) : path.join(UI, n);
    if (!fs.existsSync(f)) return r.writeHead(404).end();
    r.writeHead(200, { 'Content-Type': KIND[n.split('.').pop()] }).end(fs.readFileSync(f));
  }).listen(0);
  const base = `http://localhost:${server.address().port}/`, browser = await chromium.launch();
  const walk = async (name, query, steps, size = { width: 1080, height: 660 }) => {
    const p = await browser.newPage({ viewport: size }), bad = [];
    p.on('pageerror', e => bad.push(e.message));
    p.on('console', m => m.type() === 'error' && !/api\.github|ERR_/.test(m.text()) && bad.push(m.text()));
    await p.route('https://api.github.com/**', r => r.abort());
    await p.goto(base + query);
    const shot = async n => {
      await p.waitForTimeout(380);
      const over = await p.evaluate(() => [...document.querySelectorAll('.dock *, h1, p')].filter(e => e.scrollWidth > e.clientWidth + 1 && e.clientWidth && e.id !== 'dir' && getComputedStyle(e).display !== 'inline').map(e => e.textContent));
      assert.deepEqual(over, [], `${name}/${n}: does not fit`);
      if (out) await p.screenshot({ path: `${out}/${name}-${n}.png`, omitBackground: true });
    };
    const press = s => p.click(s, { timeout: 4000 });
    const said = async want => assert.deepEqual((await p.evaluate(() => window.asked)).pop(), want, name);
    await steps({ p, shot, press, said, wait: t => p.waitForSelector(`text=${t}`, { timeout: 9000 }) });
    assert.deepEqual(bad, [], name);
    await p.close();
  };
  await Promise.all([
    walk('install', '', async ({ p, shot, press, wait, said }) => {
      await shot('1-hello');
      await press('text=Встановити'); await press('[data-pal=nich]'); await shot('2-look');
      await press('text=Далі'); await p.waitForTimeout(1500); await shot('3-run');
      await wait('Відкрити'); await shot('4-done');
      await press('text=Разом з Windows'); await press('text=Відкрити');
      await said({ do: 'apply', autostart: false, shortcut: true, pet: true, sky: 'nich', open: true });
    }),
    walk('phone', '?phone', async ({ shot, press, wait, said }) => {
      await press('text=Змінити'); await shot('0-long');
      await press('text=Встановити'); await press('text=Далі'); await wait('Ходімо'); await shot('1');
      await press('text=Далі'); await wait('Відкрити'); await press('[data-do=close]');
      await said({ do: 'apply', autostart: true, shortcut: true, pet: true, sky: 'hory', open: false });
    }),
    walk('update', '?update', async ({ p, shot, press, wait, said }) => {
      await shot('1-hello'); assert.equal(await p.locator('text=Змінити').count(), 0);
      await press('text=Оновити'); await wait('Відкрити'); await shot('2-done');
      await press('text=Відкрити');
      await said({ do: 'apply', autostart: true, shortcut: true, pet: null, sky: null, open: true });
    }),
    walk('space', '?space', async ({ shot, press, wait }) => {
      await press('text=Встановити'); await press('text=Далі'); await wait('Тут затісно'); await shot('1');
      await press('text=Поставити на D'); await wait('Відкрити');
    }),
    walk('tight', '?space=one', async ({ shot, press, wait }) => { await press('text=Встановити'); await press('text=Далі'); await wait('Тут затісно'); await shot('1'); }),
    walk('error', '?error', async ({ shot, press, wait }) => { await press('text=Встановити'); await press('text=Далі'); await wait('Спробувати ще'); await shot('1'); }),
    walk('bye', '?bye', async ({ shot, press, wait, said }) => {
      await shot('1'); await press('text=Зберегти пам’ять'); await press('text=Видалити');
      await said({ do: 'remove', memory: false, keys: true }); await wait('кошику'); await shot('2-gone');
    }),
    walk('small', '', async ({ shot }) => shot('1'), { width: 864, height: 528 }),
  ]);
  await browser.close(); server.close();
  console.log('ok');
})().catch(e => { console.error(e); process.exit(1); });
