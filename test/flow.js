// Click-through test of the real page: build on a lot, upgrade, play a home game, reload and keep the save.
const { chromium } = require('playwright');
const path = require('path');
const assert = require('assert');
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1360, height: 820 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  const url = 'file://' + path.join(__dirname, '..', 'dist', 'franchise-tycoon.html');
  await page.goto(url);
  await page.click('[data-act="demo"]');
  assert((await page.textContent('#panel')).includes('Your city'), 'a new franchise starts on the look panel');
  assert(await page.locator('#ticker:not([hidden]) .tk').count() >= 5, 'the score ticker lists the week\'s matchups');
  assert(await page.locator('#ticker .tk.me').count(), 'your own game is highlighted on the ticker');
  // League follows the league's own calendar: last week's finals show before this franchise has played a game
  await page.click('#tab-league');
  assert(await page.locator('.st-game.done').count() >= 5, 'League shows the latest final week from day one');
  await page.click('.teaser'); // the Herald covers finished weeks before this franchise plays one, and says when it is the demo
  assert(await page.locator('#herald .paper-main').count() && await page.locator('#herald .demo-note').count(), 'the Herald opens with a demo notice');
  await page.click('[data-act="heraldclose"]');
  await page.click('[data-sa="tab"][data-v="race"]');
  assert(await page.locator('.st-t tbody tr').count() >= 10, 'The Race has odds from day one');
  assert(!(await page.locator('table >> text=/^0-0$/').count()), 'franchise records are the league\'s real ones');
  await page.click('[data-sa="tab"][data-v="week"]');
  await page.click('#btn-menu'); await page.click('#menu [data-act="customize"]');
  await page.click('[data-act="setsetting"][data-v="beach"]'); await page.click('[data-act="setcolor2"][data-v="#22282f"]');
  assert.deepStrictEqual(await page.evaluate(() => [window.FTApp.state.setting, window.FTApp.state.color2]), ['beach', '#22282f']);
  const lot = async (r, c) => {
    const p = await page.evaluate(([r, c]) => { const R = window.FTApp.renderer, b = document.querySelector('#city').getBoundingClientRect(); return [b.left + R.ox + (c - r) * 60 * R.scale, b.top + R.oy + (c + r + 1) * 30 * R.scale]; }, [r, c]);
    await page.mouse.click(p[0], p[1]);
  };
  await lot(0, 1);
  assert(await page.locator('.options').count(), 'empty lot shows build options');
  await page.click('[data-act="build"][data-v="concessions"]');
  assert.strictEqual(await page.evaluate(() => window.FTApp.state.grid['0-1'].type), 'concessions');
  assert((await page.textContent('#panel')).includes('+20% bonus active'), 'stadium adjacency shown');
  await lot(4, 2); await page.click('[data-act="build"][data-v="retail"]');
  await lot(2, 2);
  assert((await page.textContent('#panel')).includes('Community Field'), 'stadium selectable');
  await page.click('#tab-game');
  assert((await page.textContent('#panel')).includes('Home game'), 'week 1 is a home game');
  await page.click('[data-act="price"][data-v="0"]');
  await page.click('[data-act="play"]');
  const report = await page.textContent('#modal-body');
  assert(report.includes('Tickets') && report.includes('Concessions') && report.includes('Merchandise'), 'report lines');
  await page.click('[data-act="close"]');
  const cash = await page.evaluate(() => window.FTApp.state.cash);
  await page.reload();
  assert.strictEqual(await page.evaluate(() => window.FTApp.state.cash), cash, 'save survives reload');
  for (let i = 0; i < 8; i++) { await page.click('[data-act="play"]'); await page.click('[data-act="close"]'); }
  assert((await page.textContent('#panel')).includes('Waiting on the final whistle'));
  await page.click('[data-act="skip"]');
  assert(await page.locator('[data-act="play"]').count(), 'skipping a demo week opens the next game day');
  await page.click('#tab-game'); await page.click('[data-act="gamesub"][data-v="ledger"]');
  assert.strictEqual(await page.locator('.histrow').count(), 9, 'the Season Ledger lists every game day');
  await page.click('[data-act="gamesub"][data-v="week"]');
  // solo play: visit a rival's city from the League tab
  await page.click('#tab-league');
  assert(await page.locator('.st-games').count(), 'League opens on This Week with the matchup odds');
  assert(!(await page.textContent('#panel')).includes('Rail links'), 'rail links are not on the League tab');
  await page.click('[data-sa="tab"][data-v="race"]'); await page.waitForSelector('.st-t');
  await page.click('.linkbtn >> nth=0');
  assert(await page.locator('#visit:not([hidden])').count(), 'visiting banner shows');
  assert((await page.textContent('#panel')).includes('Play their mini-games'));
  if (await page.locator('[data-act="guestmini"]').count()) {
    const before = JSON.stringify(await page.evaluate(() => window.FTApp.state.mini || {}));
    await page.click('[data-act="guestmini"] >> nth=0'); await page.click('#mini-start'); await page.keyboard.press('Escape');
    assert.strictEqual(JSON.stringify(await page.evaluate(() => window.FTApp.state.mini || {})), before, 'visitor play records nothing');
  }
  await page.click('[data-act="gohome"]');
  await page.waitForFunction(() => !window.FTApp.renderer.trip, null, { timeout: 5000 });
  assert(await page.evaluate(() => window.FTApp.renderer.state === window.FTApp.state), 'the journey home ends in your own city');
  // Season Ledger under Game Day; Hot Mic: weekly episodes, a written and published episode, and the Broadcast Center as its door
  await page.click('#tab-game'); await page.click('[data-act="gamesub"][data-v="ledger"]');
  assert(await page.locator('.st-spark').count(), 'your weekly net chart is on the Season Ledger');
  await page.click('#tab-hotmic');
  assert.strictEqual(await page.locator('[data-sa="tab"]').count(), 2, 'Hot Mic has two sub-tabs');
  await page.click('[data-sa="tab"][data-v="episodes"]');
  assert.strictEqual(await page.locator('.st-eprow').count(), 9, 'one weekly episode per game day');
  await page.click('[data-sa="tab"][data-v="create"]'); await page.click('[data-sa="write"]');
  assert((await page.inputValue('#st-script')).startsWith('REX:'), 'a script is written');
  await page.fill('#st-script', 'REX: Short and sweet.\nPENNY: Agreed.'); await page.click('[data-sa="apply"]');
  await page.click('[data-sa="publish"]');
  await page.waitForSelector('.st-eprow');
  assert.strictEqual(await page.locator('.st-eprow').count(), 10, 'the published episode joins the list');
  await page.click('.st-eprow >> nth=0'); // tapping an episode plays it
  await page.waitForFunction(() => /Agreed/.test(document.querySelector('.st-cap').textContent), null, { timeout: 8000 });
  await page.click('#tab-league'); await page.click('[data-sa="tab"][data-v="legacy"]'); await page.waitForSelector('.st-year');
  await page.click('#tab-hotmic');
  assert(await page.locator('[data-sa="tab"][data-v="episodes"].on').count(), 'Hot Mic remembers its sub-tab');
  await page.click('#tab-game');
  assert.strictEqual(await page.locator('.histrow').count(), 9, 'Game Day remembers the Season Ledger');
  await page.click('[data-act="gamesub"][data-v="week"]');
  await page.evaluate(() => { window.FTApp.state.cash += 1e6; });
  await page.click('#tab-build'); await lot(1, 0); await page.click('[data-act="build"][data-v="media"]');
  await lot(0, 3); await page.click('[data-act="build"][data-v="transit"]');
  assert((await page.textContent('#panel')).includes('Rail links'), 'the Transit Hub panel offers rail links');
  // the Transit Hub's panel leads with its rail links; each linked city is a ride there by train
  await page.evaluate(() => { const S = window.FTApp.state; S.grid['0-3'].level = 2; S.links = [S.rid === 3 ? 4 : 3]; });
  await lot(1, 0); await lot(0, 3);
  assert.strictEqual(await page.locator('#panel .card >> nth=0').locator('h3').textContent(), 'Rail links', 'rail links come first in the hub panel');
  await page.click('#panel .hub-links button >> nth=0');
  assert(await page.evaluate(() => window.FTApp.renderer.trip && window.FTApp.renderer.trip.rail), 'the ride goes by train');
  await page.waitForFunction(() => !window.FTApp.renderer.trip, null, { timeout: 8000 });
  await page.click('[data-act="gohome"]'); await page.waitForFunction(() => !window.FTApp.renderer.trip, null, { timeout: 8000 });
  await page.click('#tab-game'); await lot(1, 0);
  await page.waitForSelector('[data-sa="tab"][data-v="episodes"].on', { timeout: 3000 });
  assert(await page.locator('#tab-hotmic.on').count(), 'the Broadcast Center opens Hot Mic');
  assert(await page.locator('[data-sa="tab"][data-v="episodes"].on').count(), 'on the Hot Mic sub-tab');
  // Sleeper path: an unknown username gives a readable error (needs network)
  await page.click('#btn-menu'); await page.click('#btn-switch');
  await page.fill('#username', 'zz_no_such_user_zz_9182'); await page.click('#connect button');
  await page.waitForSelector('.error', { timeout: 15000 });
  console.log('sleeper lookup message:', await page.textContent('.error'));
  console.log('page errors:', errors.length ? errors : 'none');
  await browser.close();
  console.log('flow ok');
})().catch((e) => { console.error(e); process.exit(1); });
