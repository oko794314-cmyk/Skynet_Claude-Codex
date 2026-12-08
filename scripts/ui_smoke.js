// Перевірка вікна: відкриває кожен розділ і кожну вкладку налаштувань, збирає помилки сторінки.
// Ядро має працювати на 127.0.0.1:8770 з SKYNET_API_TOKEN=tok. Запуск: node scripts/ui_smoke.js
const { chromium } = require("playwright");
const URL = process.env.SKYNET_UI || "http://127.0.0.1:8770/ui/index.html#skapi=http://127.0.0.1:8770&sktoken=tok";
(async () => {
  const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1400, height: 860 } });
  const errs = [];
  p.on("pageerror", (e) => errs.push("PAGE " + e.message));
  p.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) errs.push("CONSOLE " + m.text().slice(0, 200)); });
  await p.goto(URL); await p.waitForTimeout(2500);
  const ids = await p.evaluate(() => [...document.querySelectorAll("button.ico[data-id]")].map((x) => x.dataset.id));
  for (const id of ids) {
    await p.goto(URL); await p.reload(); await p.waitForTimeout(2000);
    await p.click(`button.ico[data-id=${id}]`, { timeout: 5000 }).catch(() => errs.push("DOCK " + id));
    await p.waitForTimeout(1200);
    if (id === "set") for (const t of ["iface", "agent", "voice", "access", "pet", "binds"]) {
      const ok = await p.evaluate((t) => { const x = [...document.querySelectorAll(`button[data-st=${t}]`)].pop(); if (x) x.click(); return !!x; }, t);
      if (!ok) errs.push("NO TAB " + t); await p.waitForTimeout(700);
    }
  }
  console.log("розділи:", ids.join(", ")); console.log(errs.length ? [...new Set(errs)].join("\n") : "помилок немає");
  await b.close(); process.exit(errs.length ? 1 : 0);
})();
