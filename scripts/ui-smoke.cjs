// UI smoke test: open every section in Chromium, generate licks, capture screenshots and console errors.
// Usage: serve the repo root (e.g. `python3 -m http.server 8765`), then `node scripts/ui-smoke.cjs <playwright-module-path> <outDir>`.
const pwPath = process.argv[2] || 'playwright';
const outDir = process.argv[3] || 'out/screens';
const { chromium } = require(pwPath);
const fs = require('node:fs');

(async () => {
  fs.mkdirSync(outDir, { recursive: true });
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 1480, height: 1000 }, acceptDownloads: true });
  const page = await context.newPage();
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
  // ---- Interaction checks
  const checks = [];
  const check = (name, ok, detail = '') => { checks.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'} ${name} ${detail}`); };
  await page.click('.nav-item[data-id=licks]');
  await page.waitForTimeout(300);
  await page.click('text=⚡ Generate lick');
  await page.waitForTimeout(500);
  // Notes-per-string + position picker: choose 3 NPS, move to the next position twice, generate.
  await page.selectOption('.pos-panel select >> nth=0', '3');
  await page.click('.pos-panel button[title^="Next position"]');
  await page.click('.pos-panel button[title^="Next position"]');
  const chosen = await page.$eval('.pos-panel select >> nth=1', (s) => s.options[s.selectedIndex].textContent);
  await page.click('text=⚡ Generate lick');
  await page.waitForTimeout(500);
  const gen = await page.evaluate(() => { const l = window.__app.work.licks.lick; const fr = l.notes.filter((n) => !n.tap && n.fret > 0).map((n) => n.fret); return { pos: l.position, nps: l.notesPerString, lock: l.lockPosition, lo: Math.min(...fr), hi: Math.max(...fr), ok: l.validation.ok }; });
  check('position picker + 3nps drive the generator', /^Position 3 /.test(chosen) && gen.nps === 3 && gen.lock && gen.ok && gen.lo >= gen.pos - 2, `${chosen} -> ${JSON.stringify(gen)}`);
  await page.screenshot({ path: `${outDir}/positions.png` });
  if (process.env.PRINT_SHOTS) {
    const jpg = await page.screenshot({ type: 'jpeg', quality: 45, fullPage: true });
    const b64 = jpg.toString('base64');
    console.log('SHOT-BEGIN positions');
    for (let i = 0; i < b64.length; i += 3000) console.log(`SHOT ${b64.slice(i, i + 3000)}`);
    console.log('SHOT-END positions');
  }
  // Playback moves the tab cursor
  await page.click('.transport .btn.primary');
  await page.waitForTimeout(1200);
  const cx = await page.evaluate(() => Number(document.querySelector('.tab-cursor')?.getAttribute('x1')));
  check('playback cursor moves', cx > 0, `x=${cx}`);
  await page.click('.transport .btn.primary');
  // Step through notes
  await page.click('text=Note ▶');
  const info = await page.textContent('.note-info');
  check('note inspector', /Note \d+\/\d+: [A-G]/.test(info), info.slice(0, 60));
  // Save -> library
  await page.click('.lick-header >> text=💾 Save');
  await page.fill('.modal input[type=text]', 'Smoke test lick');
  await page.click('.modal button[type=submit]');
  await page.waitForTimeout(300);
  await page.click('.nav-item[data-id=library]');
  await page.waitForTimeout(400);
  check('saved lick appears in library', (await page.textContent('.item-list')).includes('Smoke test lick'));
  // Export GP5 via browser download
  await page.click('.nav-item[data-id=export]');
  await page.waitForTimeout(300);
  await page.click('.export-list .check input');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('text=⇪ Export…')]);
  const file = await dl.path();
  const head = fs.readFileSync(file).subarray(1, 25).toString('latin1');
  check('GP5 download', head === 'FICHIER GUITAR PRO v5.00', `${dl.suggestedFilename()} ${fs.statSync(file).size} bytes`);
  // Coach answers from the theory engine
  await page.click('.nav-item[data-id=coach]');
  await page.waitForTimeout(300);
  await page.fill('.chat + .row input', 'What notes are in E Phrygian Dominant?');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(200);
  check('coach answers', (await page.textContent('.chat')).includes('E F G# A B C D'));
  // Speed trainer start/stop
  await page.click('.nav-item[data-id=speed]');
  await page.waitForTimeout(300);
  await page.click('text=▶ Start training');
  await page.waitForTimeout(1500);
  const status = await page.textContent('.page .muted >> nth=-1').catch(() => '');
  const running = await page.evaluate(() => [...document.querySelectorAll('button')].some((b) => b.textContent.includes('■ Stop')));
  check('speed trainer runs', running, status.slice(0, 40));
  await page.click('text=■ Stop');
  // Persistence across reload
  await page.reload();
  await page.waitForSelector('.nav-item');
  await page.click('.nav-item[data-id=library]');
  await page.waitForTimeout(400);
  check('library persists across restart', (await page.textContent('.item-list')).includes('Smoke test lick'));

  if (checks.some((c) => !c)) errors.push('interaction checks failed');
  console.log(errors.length ? `ERRORS:\n${errors.join('\n')}` : 'No console errors');
  await browser.close();
  process.exit(errors.length ? 1 : 0);
})();
