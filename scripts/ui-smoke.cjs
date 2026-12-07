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
    const stats = await page.evaluate(() => ({
      fbMarks: document.querySelectorAll('.fb-mark').length,
      tabNotes: document.querySelectorAll('.tab-note').length,
      cards: document.querySelectorAll('.card').length,
      badge: document.querySelector('.badge')?.textContent || '',
    }));
    console.log(`SECTION ${s} ${JSON.stringify(stats)}`);
    if (process.env.PRINT_SHOTS) {
      await page.addStyleTag({ content: '#app{height:auto!important} .content{overflow:visible!important} .transport{position:static!important}' });
      const jpg = await page.screenshot({ type: 'jpeg', quality: 45, fullPage: true });
      const b64 = jpg.toString('base64');
      console.log(`SHOT-BEGIN ${s}`);
      for (let i = 0; i < b64.length; i += 3000) console.log(`SHOT ${b64.slice(i, i + 3000)}`);
      console.log(`SHOT-END ${s}`);
    }
  }
  console.log(errors.length ? `ERRORS:\n${errors.join('\n')}` : 'No console errors');
  await browser.close();
  process.exit(errors.length ? 1 : 0);
})();
