// The season's episodes below the player's controls, and the bars that show how much has been watched.
const { chromium } = require('playwright');
const path = require('path');
const assert = require('assert');
const mock = require('./mock');
const bridge = require('child_process').spawn('node', [path.join(__dirname, '..', 'app', 'service', 'bridge.js')], { env: Object.assign({}, process.env, { SEERR_URL: 'http://localhost:5055', PORT: '5056' }), stdio: 'ignore' });
process.on('exit', () => bridge.kill());
const step = (s) => console.log('ok  ' + s);

(async () => {
  mock.options.episodes = 16;
  mock.seen.e4 = { PlaybackPositionTicks: 450000000, PlayedPercentage: 50 };
  mock.start('e4');
  const browser = await chromium.launch({ args: ['--disable-web-security', '--autoplay-policy=no-user-gesture-required'] });
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, locale: 'sv-SE', userAgent: mock.TV });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route('https://image.tmdb.org/**', (r) => r.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="450"><rect width="300" height="450" fill="#2b5d6e"/></svg>' }));
  await page.addInitScript(() => {
    localStorage.setItem('soffan.jellyfin', JSON.stringify({ url: 'http://localhost:8096', token: 'tok', userId: 'u1', userName: 't' }));
    localStorage.setItem('soffan.seerr', JSON.stringify({ url: 'http://localhost:5056', userId: 7, name: 't', token: 'abc' }));
  });
  const wait = (ms) => page.waitForTimeout(ms || 400);
  const key = async (n, times) => { for (let i = 0; i < (times || 1); i++) { await page.keyboard.press(n); await wait(120); } };
  const shot = (name) => page.screenshot({ path: path.join(__dirname, 'shots', name + '.png') });
  const focused = () => page.evaluate(() => S.nav.current() && S.nav.current().textContent);
  const time = () => page.evaluate(() => document.querySelector('video').currentTime);
  const browsing = () => page.evaluate(() => !!document.querySelector('.player.browsing'));
  // Every card on screen that contains the text: its bar in percent (null without one) and its badge.
  const bars = (text) => page.evaluate((t) => [...document.querySelectorAll('.card')].filter((c) => c.offsetWidth > 0 && c.textContent.includes(t)).map((c) => {
    const bar = c.querySelector('.progress i');
    const badge = c.querySelector('.badge');
    return [bar ? Math.round(parseFloat(bar.style.width)) : null, badge ? badge.textContent : ''];
  }), text);
  const box = (text) => page.evaluate((t) => {
    const r = [...document.querySelectorAll('.season-row .card')].find((c) => c.querySelector('.card-title').textContent === t).getBoundingClientRect();
    return { left: Math.round(r.left), top: Math.round(r.top), bottom: Math.round(r.bottom) };
  }, text);
  // How high up the controls were at most while something was done.
  const highest = async (act, ms) => {
    await page.evaluate(() => {
      window.tops = [];
      (function look() { if (window.tops) { window.tops.push(document.querySelector('.osd-buttons').getBoundingClientRect().top); requestAnimationFrame(look); } })();
    });
    await act(); await wait(ms || 600);
    return page.evaluate(() => { const tops = window.tops; window.tops = null; return Math.min(...tops); });
  };
  const focusOn = (text) => page.evaluate((t) => S.nav.focus([...document.querySelectorAll('.focusable')].find((n) => n.offsetWidth > 0 && n.textContent.includes(t))), text);

  await page.goto(require('url').pathToFileURL(path.join(__dirname, '..', 'app', 'index.html')).href);
  await wait(1200);
  // A film from Seerr that is in the library (30 % in the fake data's list, from Jellyfin's own numbers).
  const northern = await bars('Nordljuset');
  assert(northern.length > 3 && northern.every((b) => b[0] === 30), 'every card for a started film should have a bar: ' + JSON.stringify(northern));
  assert((await bars('Kometen')).every((b) => b[0] === null));
  const station = await bars('Stationen');
  assert(station.length > 2 && station.every((b) => b[0] >= 3 || b[0] === null), JSON.stringify(station));
  assert.deepStrictEqual(await page.evaluate(() => [...document.querySelectorAll('.row')].filter((r) => /Senast tillagt i Serier|Populära serier/.test(r.textContent)).map((r) => r.querySelector('.progress i').style.width)), ['3%', '3%'], 'a series with one half-watched episode is started too');
  await shot('21-home-bars');
  step('started titles have a bar everywhere, also in the lists from Seerr');

  await page.evaluate(() => S.screens.item('s1')); await wait(800);
  assert.strictEqual(await page.evaluate(() => [...document.querySelectorAll('.episode')].find((e) => e.textContent.includes('4. Avsnitt 4')).querySelector('.progress i').style.width), '50%');
  await key('Escape');
  await page.evaluate(() => S.screens.item('e4')); await wait(700);
  assert.strictEqual(await page.textContent('.screen:not(.hidden) .watched'), '1 min kvar');
  await shot('22-detail-bar');
  await key('Escape');
  step('the episode list and the details have a bar too');

  mock.seen.e3 = { Played: true, PlaybackPositionTicks: 0 };
  // The row comes late once, when the controls are up already.
  await page.evaluate(() => S.screens.item('e5')); await wait(700);
  await page.route('**/Shows/*/Episodes**', async (r) => { await new Promise((go) => setTimeout(go, 1200)); await r.continue(); });
  await key('Enter'); await wait(300); await key('ArrowUp'); await wait(300);
  assert(!(await page.$('.season-row')) && await page.isVisible('.osd:not(.hidden)'));
  const arriving = await highest(async () => {}, 1800);
  assert(await page.$('.season-row'));
  const there = await page.evaluate(() => document.querySelector('.osd-buttons').getBoundingClientRect().top);
  assert(arriving >= there - 1, 'the row should not be seen on its way down: ' + [arriving, there]);
  await page.unroute('**/Shows/*/Episodes**');
  await key('Escape', 2); await wait(700);
  await key('Enter'); await wait(1200);
  assert(!(await page.isVisible('.season-row')), 'nothing should cover the picture before a key is pressed');
  await key('ArrowUp'); await wait(400);
  const peek = await box('S1:A5');
  assert(peek.top > 1000 && peek.top < 1050 && peek.bottom > 1080, 'only the top edge should show: ' + JSON.stringify(peek));
  const before = await box('S1:A4');
  assert(before.left >= 60 && before.left < peek.left, 'the episode before should show to the left: ' + JSON.stringify(before));
  assert.strictEqual(await page.textContent('.now'), '▶ Spelar nu');
  await shot('23-season-peek');
  step('the top edge of the episodes shows below the controls');

  const buttonTop = () => page.evaluate(() => document.querySelector('.osd-buttons').getBoundingClientRect().top);
  const low = await buttonTop();
  await key('ArrowDown'); assert.strictEqual(await focused(), 'Pausa'); assert(!(await browsing()));
  await key('ArrowDown'); await wait(400);
  assert(await browsing() && (await focused()).includes('S1:A5'));
  assert((await box('S1:A5')).bottom <= 1080 && low - await buttonTop() > 200, 'everything should move up');
  assert.deepStrictEqual(await bars('S1:A4'), [[50, '']]);
  assert.deepStrictEqual(await bars('S1:A3'), [[100, '✓']]);
  assert.deepStrictEqual(await bars('S1:A6'), [[null, '']]);
  assert((await bars('S1:A5'))[0][0] >= 3, 'the playing episode follows the playback');
  assert.deepStrictEqual(await page.evaluate(() => [...document.querySelectorAll('.season-row .card')].map((c) => !!c.querySelector('img'))).then((x) => [x[4], x[15]]), [true, false], 'images far away should wait');
  await shot('24-season-open');
  step('Down moves the controls up and shows the episodes with their bars');

  await key('ArrowRight', 5); await wait(200);
  assert((await focused()).includes('S1:A10') && await page.evaluate(() => S.nav.current().getBoundingClientRect().right <= 1920 && !!S.nav.current().querySelector('img')));
  await wait(5600); assert(await browsing(), 'should not disappear while the user is choosing');
  await key('Escape'); await wait(300);
  assert(!(await browsing()) && await page.isVisible('.osd:not(.hidden)') && (await focused()) === 'Pausa');
  await key('Escape'); assert(!(await page.isVisible('.osd:not(.hidden)')) && await page.$('.player'));
  step('Back closes the row first, then the controls');

  const shownBy = await highest(() => key('ArrowDown'));
  assert(shownBy >= low - 1 && !(await browsing()), 'Down should only show the controls: ' + [shownBy, low]);
  await key('ArrowDown', 2); await wait(300);
  assert((await focused()).includes('S1:A5') && (await box('S1:A4')).left >= 60, 'should start at the playing episode again');
  await key('Enter'); await wait(300);
  assert(!(await browsing()) && await page.evaluate(() => S.nav.current().classList.contains('osd-bar')) && await time() > 5, 'choosing the playing episode just closes the row');
  // Left alone long enough the row goes away, and is not up when the controls come back.
  await key('ArrowDown', 2); await wait(300); assert(await browsing());
  await page.evaluate(() => { const real = Date.now; Date.now = () => real() + 16000; }); await wait(1300);
  assert(!(await page.isVisible('.osd:not(.hidden)')) && !(await browsing()));
  const back = await highest(() => key('ArrowUp'));
  assert(back >= low - 1 && await page.evaluate(() => S.nav.current().classList.contains('osd-bar')), 'the controls should come back as they are: ' + [back, low]);
  await key('ArrowDown', 2); await key('ArrowLeft'); await key('Enter'); await wait(1400);
  assert((await page.textContent('.osd-title')).includes('S1:A4') && await time() > 44, 'should resume episode 4: ' + await time());
  const stop = mock.log.filter((r) => r.path === '/Sessions/Playing/Stopped').pop().data;
  assert(stop.ItemId === 'e5' && stop.PositionTicks < 300000000, 'the one left must not count as watched: ' + JSON.stringify(stop));
  await key('ArrowUp'); await wait(300);
  const left = (await bars('S1:A5'))[0][0];
  assert(left > 5 && left < 40, 'the bar of the episode just left should be right: ' + left);
  step('another episode is chosen, and continues where it was left');

  await key('Escape', 2); await wait(900);
  assert((await page.textContent('.screen:not(.hidden) h1')).includes('Avsnitt 4'));
  await key('Escape'); await wait(700);
  step('Back leads to the episode watched last');

  // A film has no row. The bar appears on its card in the library on the way back.
  await page.evaluate(() => { document.querySelectorAll('.nav-item').forEach((n) => { if (n.textContent === 'Filmer') S.nav.focus(n); }); });
  await key('Enter'); await wait(700);
  assert.deepStrictEqual(await bars('Vinterhamn'), [[null, '']]);
  await focusOn('Vinterhamn'); await key('Enter'); await wait(700); await key('Enter'); await wait(1200);
  await key('ArrowDown', 3); assert(!(await page.$('.season-row')));
  await key('Escape', 2); await wait(700); await key('Escape'); await wait(900);
  assert.deepStrictEqual(await bars('Vinterhamn'), [[3, '']]);
  step('a film just started gets its bar in the library');

  assert.deepStrictEqual(errors, []);
  console.log('ALL PASSED');
  bridge.kill(); await browser.close(); mock.close();
})().catch((e) => { console.error('FAIL', e.stack.split('\n').slice(0, 14).join('\n')); process.exit(1); });
