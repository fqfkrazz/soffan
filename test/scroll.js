// Down to the end of every long page and up again. What is above the first button has to come back into view.
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const path = require('path');
const assert = require('assert');
const mock = require('./mock');
const step = (s) => console.log('ok  ' + s);
const bridge = spawn('node', [path.join(__dirname, '..', 'app', 'service', 'bridge.js')], { env: Object.assign({}, process.env, { SEERR_URL: 'http://localhost:5055', PORT: '5056' }), stdio: 'ignore' });
process.on('exit', () => bridge.kill());

(async () => {
  mock.options.episodes = 12;
  const browser = await chromium.launch({ args: ['--disable-web-security'] });
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, locale: 'sv-SE', userAgent: mock.TV });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route('https://image.tmdb.org/**', (r) => r.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg"/>' }));
  await page.addInitScript(() => {
    localStorage.setItem('soffan.jellyfin', JSON.stringify({ url: 'http://localhost:8096', token: 'tok', userId: 'u1', userName: 'Testare' }));
    localStorage.setItem('soffan.seerr', JSON.stringify({ url: 'http://localhost:5056', userId: 7, name: 't', token: 'abc' }));
    localStorage.setItem('soffan.music', 'false');
  });
  const wait = (ms) => page.waitForTimeout(ms || 400);
  const press = async (text) => { await page.evaluate((t) => S.nav.focus([...document.querySelectorAll('.screen:not(.hidden) .focusable')].find((n) => n.offsetWidth > 0 && n.textContent.includes(t))), text); await page.keyboard.press('Enter'); await wait(800); };
  const back = async () => { await page.keyboard.press('Escape'); await wait(); };
  const at = () => page.evaluate(() => {
    const focus = S.nav.current().getBoundingClientRect();
    return { scrolled: S.app.top().body.scrollTop, seen: focus.top >= 0 && focus.bottom <= 1080, focus: S.nav.current().textContent.slice(0, 40) };
  });

  /* Gives how far down the page went. */
  async function downAndUp(name) {
    let deepest = 0;
    for (const [direction, times] of [['ArrowDown', 22], ['ArrowUp', 30]]) {
      for (let i = 0; i < times; i++) {
        await page.keyboard.press(direction); await wait(25);
        const now = await at();
        assert(now.seen, `${name}: the focus is out of view after ${direction}: ${JSON.stringify(now)}`);
        deepest = Math.max(deepest, now.scrolled);
      }
    }
    const end = await at();
    assert.strictEqual(end.scrolled, 0, `${name}: ${end.scrolled} pixels are still hidden above "${end.focus}"`);
    return deepest;
  }

  await page.goto(require('url').pathToFileURL(path.join(__dirname, '..', 'app', 'index.html')).href); await wait(1800);
  assert(await downAndUp('home') > 0);
  step('the home page');

  await page.evaluate(() => S.screens.media('movie', 900)); await wait(1000);
  assert(await downAndUp('a film in Discover') > 0);
  await back();
  await page.evaluate(() => S.screens.media('tv', 500)); await wait(1000);
  await downAndUp('a series in Discover');
  await back();
  step('titles in Discover');

  await page.evaluate(() => S.screens.item('s1')); await wait(1000);
  assert(await downAndUp('a series in the library') > 0);
  await back();
  step('a series in the library');

  await press('Upptäck');
  assert(await downAndUp('Discover') > 0);
  await press('Action');
  assert(await downAndUp('a genre') > 0);
  await back(); await back();
  step('Discover and its lists');

  await press('Inställningar');
  await downAndUp('settings');
  await press('Ordna startsidan');
  assert(await downAndUp('the order of the home page') > 0);
  await back(); await back();
  step('the settings');

  assert.deepStrictEqual(errors, []);
  console.log('ALL PASSED');
  bridge.kill(); await browser.close(); mock.close();
})().catch((e) => { console.error('FAIL', e.message); process.exit(1); });
