// UI smoke test: open every section in Chromium, generate licks, capture screenshots and console errors.
// Usage: serve the repo root (e.g. `python3 -m http.server 8765`), then `node scripts/ui-smoke.cjs <playwright-module-path> <outDir>`.
const pwPath = process.argv[2] || 'playwright';
const outDir = process.argv[3] || 'out/screens';
const { chromium } = require(pwPath);
const fs = require('node:fs');

(async () => {
  fs.mkdirSync(outDir, { recursive: true });
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1480, height: 1000 } });
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  await page.goto('http://localhost:8765/app/renderer/index.html');
  await page.waitForSelector('.nav-item');
  for (const s of ['home', 'scales', 'licks', 'multi', 'explorer', 'speed', 'technique', 'coach', 'export', 'library', 'settings']) {
    await page.click(`.nav-item[data-id=${s}]`);
    await page.waitForTimeout(500);
    if (s === 'licks' || s === 'multi') { await page.click('text=⚡ Generate lick'); await page.waitForTimeout(800); }
    if (s === 'technique') { await page.click('text=Generate etude'); await page.waitForTimeout(800); }
    await page.screenshot({ path: `${outDir}/${s}.png` });
  }
  console.log(errors.length ? `ERRORS:\n${errors.join('\n')}` : 'No console errors');
  await browser.close();
  process.exit(errors.length ? 1 : 0);
})();
