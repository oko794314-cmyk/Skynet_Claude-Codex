// Знімки екранів для сайту. З кореня репозиторію: python -m http.server 8099, потім node site/shots.js [вкладка…]
const { chromium } = require('playwright');
const { execFileSync } = require('child_process');
const fs = require('fs'), path = require('path');
const URL = process.env.APP_URL || 'http://127.0.0.1:8099/desktop/ui/v2/index.html', OUT = path.join(__dirname, 'img');
const SCENES = ['hory', 'lis', 'more', 'siayvo', 'misto', 'nich', 'dyuny', 'snih'];
const CROP = { x: 276, y: 0, width: 1084, height: 850 }; // вкладка без бокової панелі
const TABS = {
  flows: {}, plugins: {}, week: {}, tidy: {}, capsule: {}, morning: { scene: 'dyuny' }, modes: { scene: 'siayvo' },
  memory: { scene: 'nich' }, music: { scene: 'misto' }, notes: { scene: 'lis' },
  candle: { scene: 'hory', act: (p) => p.getByRole('button', { name: 'Запалити' }).click() },
};
const forecast = { current: { temperature_2m: -4, weather_code: 73, wind_speed_10m: 7, relative_humidity_2m: 84 }, daily: { time: [1, 2, 3, 4, 5], weather_code: [73, 73, 3, 2, 0], temperature_2m_max: [-4, -3, -1, 0, 2] } };

(async () => {
  const only = process.argv.slice(2), browser = await chromium.launch();
  const save = async (page, name, clip) => {
    const png = path.join(OUT, `${name}.png`);
    await page.screenshot({ path: png, clip });
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', png, '-c:v', 'libwebp', '-quality', '84', png.replace('.png', '.webp')]);
    fs.unlinkSync(png);
  };
  const open = async (scene, tab, scale) => {
    const ctx = await browser.newContext({ viewport: { width: 1360, height: 850 }, deviceScaleFactor: scale, timezoneId: 'Europe/Kyiv', locale: 'uk-UA' });
    const page = await ctx.newPage();
    await page.clock.install({ time: new Date('2026-12-23T09:41:00+02:00') });
    await page.route('**/api.open-meteo.com/**', (r) => r.fulfill({ json: forecast, headers: { 'access-control-allow-origin': '*' } }));
    await page.addInitScript(([s, t]) => { localStorage.setItem('sk2.scene', JSON.stringify({ name: s, photo: '', motion: false })); localStorage.setItem('sk2.tab', JSON.stringify(t)); localStorage.setItem('sk2.profile', JSON.stringify({ name: 'Марко' })); }, [scene, tab]);
    await page.goto(URL);
    await page.waitForTimeout(2200);
    return page;
  };
  const jobs = [];
  for (const s of SCENES) if (!only.length || only.includes('home')) jobs.push(async () => { const p = await open(s, 'home', 1.5); await save(p, `home-${s}`); await p.context().close(); });
  for (const [t, o] of Object.entries(TABS)) if (!only.length || only.includes(t)) jobs.push(async () => { const p = await open(o.scene || 'hory', t, 1.5); if (o.act) { await o.act(p); await p.waitForTimeout(2500); } await save(p, t, CROP); await p.context().close(); });
  await Promise.all([0, 1, 2].map(async () => { while (jobs.length) await jobs.shift()(); }));
  await browser.close();
})();
