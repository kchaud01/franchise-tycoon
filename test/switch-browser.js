// Demo to Sleeper: the demo bar's button switches league, keeps the city and cash, and drops the demo's games. Run: node test/switch-browser.js
const { chromium } = require('playwright'); const fs = require('fs'); const assert = require('assert');
const src = fs.readFileSync(require('path').join(__dirname, 'sleeper-mock.js'), 'utf8');
const routes = new Function(src.slice(src.indexOf('const N ='), src.indexOf('global.fetch')) + '; return routes;')();
(async () => {
  const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1360, height: 900 } });
  const errs = []; p.on('pageerror', (e) => errs.push(String(e)));
  await p.route('https://api.sleeper.app/**', (r) => { const k = r.request().url().replace('https://api.sleeper.app/v1', ''); r.fulfill(k in routes ? { json: routes[k] } : { status: 404, body: 'null' }); });
  await p.goto('file://' + require('path').join(__dirname, '..', 'dist', 'franchise-tycoon.html'));
  await p.click('[data-act="demo"]'); await p.click('#tab-game');
  for (let i = 0; i < 4; i++) { await p.click('[data-act="play"]'); await p.waitForTimeout(50); const c = p.locator('#modal [data-act="close"]'); if (await c.count()) await c.first().click(); }
  const before = await p.evaluate(() => ({ n: window.FTApp.state.history.length, grid: Object.keys(window.FTApp.state.grid).length, cash: window.FTApp.state.cash }));
  assert(await p.locator('.demo-bar').count(), 'demo bar shown');
  await p.click('.demo-bar [data-act="switchleague"]');
  await p.fill('#username', 'liz'); await p.click('#connect button[type=submit]');
  await p.waitForSelector('.pick button'); await p.click('.pick button');
  await p.waitForTimeout(800); await p.click('#setup button:has-text("Break ground")'); await p.waitForTimeout(800);
  const after = await p.evaluate(() => ({ src: window.FTApp.league.source, n: window.FTApp.state.history.length, w: window.FTApp.state.wins + window.FTApp.state.losses, cash: window.FTApp.state.cash, name: window.FTApp.state.name }));
  assert.strictEqual(after.src, 'sleeper'); assert.strictEqual(after.name, 'Liz FC'); assert.strictEqual(after.cash, before.cash, 'cash comes along');
  assert.strictEqual(after.n, 0, 'demo games are not carried into the real league'); assert.strictEqual(after.w, 0, 'record starts at 0-0');
  assert(!(await p.locator('.demo-bar').count()), 'no demo bar on a real league'); assert(await p.locator('[data-act="play"]').count(), 'real week 1 is playable');
  assert.deepStrictEqual(errs, []); console.log('switch ok');
  await b.close();
})();
