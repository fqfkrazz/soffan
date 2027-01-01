// Sorting, filters, search and the genre order in Discover, and trailers for titles in Jellyfin.
const { chromium } = require('playwright');
const path = require('path');
const assert = require('assert');
const mock = require('./mock');
const bridge = require('child_process').spawn('node', [path.join(__dirname, '..', 'app', 'service', 'bridge.js')], { env: Object.assign({}, process.env, { SEERR_URL: 'http://localhost:5055', PORT: '5056' }), stdio: 'ignore' });
process.on('exit', () => bridge.kill());
const step = (s) => console.log('ok  ' + s);

(async () => {
  const browser = await chromium.launch({ args: ['--disable-web-security'] });
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, locale: 'sv-SE', userAgent: mock.TV });
  const errors = [];
  const watched = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('request', (r) => { const m = r.url().match(/\/trailer\/(.+)$/); if (m) watched.push(m[1]); });
  await page.route('https://image.tmdb.org/**', (r) => r.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="450"><rect width="300" height="450" fill="#2b5d6e"/></svg>' }));
  await page.route('https://www.youtube.com/iframe_api', (r) => r.fulfill({ contentType: 'text/javascript', body: '' }));
  await page.addInitScript(() => {
    if (window.top !== window) return;
    localStorage.setItem('soffan.jellyfin', JSON.stringify({ url: 'http://localhost:8096', token: 'tok', userId: 'u1', userName: 't' }));
    localStorage.setItem('soffan.seerr', JSON.stringify({ url: 'http://localhost:5056', userId: 7, name: 't', token: 'abc' }));
  });
  const wait = (ms) => page.waitForTimeout(ms || 400);
  const key = async (n, times) => { for (let i = 0; i < (times || 1); i++) { await page.keyboard.press(n); await wait(60); } };
  const focused = () => page.evaluate(() => S.nav.current() && S.nav.current().textContent);
  const visible = (selector) => page.$$eval(selector, (n) => n.filter((x) => x.offsetWidth > 0).map((x) => x.textContent));
  const shot = (name) => page.screenshot({ path: path.join(__dirname, 'shots', name + '.png') });
  const focusOn = (text) => page.evaluate((t) => {
    S.nav.focus([...document.querySelectorAll('.focusable')].find((n) => n.offsetWidth > 0 && n.textContent.includes(t)));
  }, text);
  const discover = async () => { await focusOn('Upptäck'); await key('Enter'); await wait(800); };
  const last = (p) => { const r = mock.log.filter((x) => x.path === p).pop(); return new URLSearchParams(r.query); };
  const choose = async (menu, option) => { await focusOn(menu + ':'); await key('Enter'); await wait(150); await focusOn(option); await key('Enter'); await wait(500); };
  const today = await page.evaluate(() => { const d = new Date(); return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-'); });

  await page.goto(require('url').pathToFileURL(path.join(__dirname, '..', 'app', 'index.html')).href);
  await wait(1000);
  assert(mock.log.filter((r) => /^\/discover\/(movies|tv)$/.test(r.path)).every((r) => !r.query.includes('language=')));
  step('lists are not limited to films made in Swedish');

  await discover();
  await focusOn('Drama'); await key('Enter'); await wait(700);
  assert((await visible('.card-title')).includes('Kometen') && !(await visible('.card-title')).includes('Det sjunde inseglet'));
  assert((await focused()).includes('Kometen'), 'start on the first title, not in the toolbar');
  assert.deepStrictEqual(await visible('.tab'), ['Sortering: Populärast', 'År: Alla', 'Betyg: Alla', 'Originalspråk: Alla', 'Längd: Alla', 'Visa: Allt']);
  let q = last('/discover/movies');
  assert.deepStrictEqual([q.get('genre'), q.get('sortBy'), q.get('page')], ['18', 'popularity.desc', '1']);

  await key('ArrowUp'); await focusOn('Sortering:'); await key('Enter'); await wait();
  await shot('15-sort');
  assert.deepStrictEqual(await visible('.menu .option'), ['● Populärast', '○ Högst betyg', '○ Nyast', '○ Äldst', '○ Flest röster', '○ Originaltitel A–Ö']);
  await key('ArrowDown', 2); await key('Enter'); await wait(500);
  q = last('/discover/movies');
  assert.deepStrictEqual([q.get('sortBy'), q.get('primaryReleaseDateLte'), q.get('voteCountGte')], ['primary_release_date.desc', today, '10']);
  assert.strictEqual(await focused(), 'Sortering: Nyast');
  await choose('Originalspråk', 'Svenska');
  assert.deepStrictEqual(await visible('.card-title'), ['Det sjunde inseglet']);
  await choose('År', '1980-talet'); await choose('Betyg', 'Minst 7'); await choose('Längd', 'Över 120');
  q = last('/discover/movies');
  assert.deepStrictEqual(['language', 'primaryReleaseDateGte', 'primaryReleaseDateLte', 'voteAverageGte', 'voteCountGte', 'withRuntimeGte', 'withRuntimeLte'].map((n) => q.get(n)),
    ['sv', '1980-01-01', '1989-12-31', '7', '50', '121', null]);
  await shot('16-filters');
  step('sorting and filters reach Seerr');

  // Remembered per genre, also after a restart.
  await page.reload(); await wait(900); await discover();
  await focusOn('Action'); await key('Enter'); await wait(700);
  assert((await visible('.tab')).includes('Sortering: Populärast') && !(await visible('.tab')).includes('Återställ'));
  await choose('Visa', 'Bara det vi saknar'); await wait(400);
  await focusOn('Action 0'); await key('ArrowDown', 12); await wait(500); await key('ArrowDown', 4); await wait(300);
  const titles = await visible('.card-title');
  assert(titles.length === 43 && !titles.includes('Action 5'), 'available titles should be hidden: ' + titles.length);
  await key('Escape'); await wait();
  await focusOn('Drama'); await key('Enter'); await wait(700);
  assert.deepStrictEqual(await visible('.tab'), ['Sortering: Nyast', 'År: 1980-talet', 'Betyg: Minst 7', 'Originalspråk: Svenska', 'Längd: Över 120 min', 'Visa: Allt', 'Återställ']);
  await focusOn('Återställ'); await key('Enter'); await wait(500);
  assert.strictEqual(await focused(), 'Sortering: Populärast');
  assert.strictEqual(last('/discover/movies').get('language'), null);
  step('each genre remembers its own choices, and they can be reset');
  await key('Escape'); await wait();

  // Drama was opened twice and Action once.
  await key('Escape'); await wait(); await discover();
  assert.deepStrictEqual((await visible('.tab')).slice(0, 3), ['Drama', 'Action', 'Komedi']);
  assert.strictEqual(await focused(), 'Drama');
  step('the genres used most come first');

  await key('ArrowUp'); assert((await focused()).includes('Sök bland alla'));
  await key('Enter'); await page.keyboard.type('komet'); await key('Enter'); await wait(700);
  assert.deepStrictEqual(await visible('h1'), ['Sökning: komet']);
  assert.strictEqual(last('/search').get('query'), 'komet');
  assert((await visible('.card-title')).includes('Kometen') && !(await visible('.card-title')).includes('Någon'));
  await key('Escape'); await wait();
  assert.deepStrictEqual(await visible('h1'), ['Upptäck']);
  step('search in Discover');

  await page.evaluate(() => { [...document.querySelectorAll('.row')].find((r) => r.textContent.includes('Kommande filmer')).querySelector('.show-all').onSelect(); });
  await wait(600);
  assert.deepStrictEqual(await visible('.tab'), ['Sortering: Populärast', 'Originalspråk: Alla', 'Längd: Alla', 'Visa: Allt']);
  await choose('Sortering', 'Närmast premiär');
  q = last('/discover/movies');
  assert.deepStrictEqual([q.get('sortBy'), q.get('primaryReleaseDateGte'), q.get('voteCountGte')], ['primary_release_date.asc', today, null]);
  step('upcoming films can be sorted by premiere');
  await key('Escape', 2); await wait();

  // Trailers for what is already in Jellyfin.
  await page.evaluate(() => S.screens.item('s1')); await wait(900);
  assert((await visible('.actions .button')).includes('▶ Trailer'), 'no trailer for the series');
  await focusOn('▶ Trailer'); await key('Enter'); await wait(500);
  assert.deepStrictEqual(watched, ['stationen01']);
  await key('Escape'); await wait();
  assert.strictEqual(await focused(), '▶ Trailer');
  await key('Escape'); await wait();
  await page.evaluate(() => S.screens.item('m1')); await wait(900);
  assert.deepStrictEqual(await visible('.actions .button'), ['▶ Spela', '+ Min lista', 'Markera som sedd', '▶ Trailer']);
  await focusOn('▶ Trailer'); await key('Enter'); await wait(500);
  assert.deepStrictEqual(watched, ['stationen01', 'jellyfin001']);
  await key('Escape', 2); await wait();
  await page.evaluate(() => S.screens.item('m2')); await wait(900);
  assert.deepStrictEqual(await visible('.actions .button'), ['▶ Spela', '+ Min lista', 'Markera som sedd']);
  step('trailers for films and series in Jellyfin, from Seerr or Jellyfin');

  assert.deepStrictEqual(errors, []);
  console.log('ALL PASSED');
  bridge.kill(); await browser.close(); mock.close();
})().catch((e) => { console.error('FAIL', e.message); process.exit(1); });
