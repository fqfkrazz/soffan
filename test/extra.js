// Quick Connect, address rules, return-to-episode, and screenshots of the home screen.
const { chromium } = require('playwright');
const path = require('path');
const assert = require('assert');
const mock = require('./mock');

(async () => {
  const browser = await chromium.launch({ args: ['--disable-web-security', '--autoplay-policy=no-user-gesture-required'] });
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, locale: 'sv-SE', userAgent: mock.TV });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route('https://image.tmdb.org/**', (r) => r.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="450"><rect width="300" height="450" fill="#2b5d6e"/><circle cx="150" cy="190" r="80" fill="#e0a458"/></svg>' }));
  const wait = (ms) => page.waitForTimeout(ms || 400);
  const key = async (n) => { await page.keyboard.press(n); await wait(150); };
  await page.goto(require('url').pathToFileURL(path.join(__dirname, '..', 'app', 'index.html')).href);
  await wait();

  const urls = await page.evaluate(() => ['192.168.1.5:8096', 'nas:8096', 'media.example.com', 'https://media.example.com/jf/', 'http://media.example.com', 'ftp://nas', 'http://a:b@nas'].map((u) => { try { return S.normalizeServerUrl(u); } catch (e) { return 'refused'; } }));
  assert.deepStrictEqual(urls, ['http://192.168.1.5:8096', 'http://nas:8096', 'https://media.example.com', 'https://media.example.com/jf', 'refused', 'refused', 'refused']);
  console.log('ok  plain http only on the home network');

  await key('Enter'); await page.keyboard.type('localhost:8096'); await key('Enter');
  await key('ArrowDown'); await key('Enter'); await wait(4000);
  assert((await page.textContent('h1')).includes('Koppla Seerr'));
  console.log('ok  Quick Connect sign-in');

  await page.evaluate(() => S.screens.item('s1')); await wait(800);
  await key('ArrowDown'); await key('ArrowDown'); await key('ArrowDown');
  const title = () => page.evaluate(() => S.nav.current().querySelector('.card-title').textContent);
  const before = await title();
  assert(before.includes('2. Avsnitt 2') || before.includes('3. Avsnitt 3'), before);
  await key('Enter'); await wait(1200); await key('Escape'); await wait(1000);
  assert.strictEqual(await title(), before);
  console.log('ok  returns to the episode that was played');

  await page.evaluate(() => {
    localStorage.setItem('soffan.seerr', JSON.stringify({ url: 'http://localhost:5056', userId: 7, name: 'testare', token: 'abc' }));
  });
  const bridge = require('child_process').spawn('node', [path.join(__dirname, '..', 'app', 'service', 'bridge.js')], { env: Object.assign({}, process.env, { SEERR_URL: 'http://localhost:5055', PORT: '5056' }), stdio: 'ignore' });
  process.on('exit', () => bridge.kill());
  await wait(800); await page.reload(); await wait(1500);
  for (let i = 0; i < 4; i++) await key('ArrowDown');
  await wait(600);
  await page.screenshot({ path: path.join(__dirname, 'shots', '10-home-mixed.png') });
  assert.deepStrictEqual(errors, []);
  console.log('ALL PASSED');
  bridge.kill(); await browser.close(); mock.close();
})().catch((e) => { console.error('FAIL', e.message); process.exit(1); });
