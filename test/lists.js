// Time left on the cards, the user's own list, arrived wishes, the library's filters, and the page about the app.
const { chromium } = require('playwright');
const path = require('path');
const assert = require('assert');
const mock = require('./mock');
const bridge = require('child_process').spawn('node', [path.join(__dirname, '..', 'app', 'service', 'bridge.js')], { env: Object.assign({}, process.env, { SEERR_URL: 'http://localhost:5055', PORT: '5056' }), stdio: 'ignore' });
process.on('exit', () => bridge.kill());
const step = (s) => console.log('ok  ' + s);

const wish = (tmdbId, status, id) => ({ id: 50 + tmdbId, status: 2, media: { mediaType: 'movie', tmdbId, status, jellyfinMediaId: id } });

(async () => {
  // m3 has arrived. m0 has too, but is already started. 902 is still on its way.
  mock.options.arrived = [wish(902, 3, null), wish(103, 5, 'm3'), wish(100, 5, 'm0'), wish(103, 5, 'm3')];
  const browser = await chromium.launch({ args: ['--disable-web-security', '--autoplay-policy=no-user-gesture-required'] });
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, locale: 'sv-SE', userAgent: mock.TV });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route('https://image.tmdb.org/**', (r) => r.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="450"><rect width="300" height="450" fill="#2b5d6e"/></svg>' }));
  await page.addInitScript(() => {
    if (sessionStorage.getItem('signedOut')) return;
    localStorage.setItem('soffan.jellyfin', JSON.stringify({ url: 'http://localhost:8096', token: 'tok', userId: 'u1', userName: 'Testare' }));
    localStorage.setItem('soffan.seerr', JSON.stringify({ url: 'http://localhost:5056', userId: 7, name: 't', token: 'abc' }));
  });
  const wait = (ms) => page.waitForTimeout(ms || 400);
  const key = async (n, times) => { for (let i = 0; i < (times || 1); i++) { await page.keyboard.press(n); await wait(80); } };
  const shot = (name) => page.screenshot({ path: path.join(__dirname, 'shots', name + '.png') });
  const focused = () => page.evaluate(() => S.nav.current() && S.nav.current().textContent);
  const visible = (selector) => page.$$eval(selector, (n) => n.filter((x) => x.offsetWidth > 0).map((x) => x.textContent));
  const focusOn = (text) => page.evaluate((t) => S.nav.focus([...document.querySelectorAll('.focusable')].find((n) => n.offsetWidth > 0 && n.textContent.includes(t))), text);
  const press = async (text) => { await focusOn(text); await key('Enter'); await wait(500); };
  const choose = async (menu, option) => { await press(menu + ':'); await press(option); };
  // Titles of a row on the home screen, or null when it is hidden.
  const row = (title) => page.evaluate((t) => {
    const found = [...document.querySelectorAll('.screen:not(.hidden) .row:not(.hidden)')].find((r) => r.querySelector('h2').textContent === t);
    return found ? [...found.querySelectorAll('.card-title')].map((c) => c.textContent) : null;
  }, title);
  // What a card says about the time, and whether it shows.
  const left = (rowTitle, title) => page.evaluate(([r, t]) => {
    const card = [...[...document.querySelectorAll('.screen:not(.hidden) .row')].find((x) => x.querySelector('h2').textContent === r).querySelectorAll('.card')].find((c) => c.querySelector('.card-title').textContent === t);
    const label = card.querySelector('.left');
    return label && [label.textContent, getComputedStyle(label).visibility === 'visible'];
  }, [rowTitle, title]);
  const toast = () => page.textContent('#toast');
  const clock = (minutes) => page.evaluate((m) => S.formatClock(new Date(Date.now() + m * 60000)), minutes);

  await page.goto(require('url').pathToFileURL(path.join(__dirname, '..', 'app', 'index.html')).href);
  assert(await page.isVisible('#splash'));
  await wait(700); await shot('40-splash');
  await wait(1100);
  assert(!(await page.$('#splash')));
  step('the sofa shows while the app starts, and goes away by itself');

  assert.deepStrictEqual(await left('Fortsätt titta', 'Nordljuset'), ['1 h 40 min kvar', true]);
  assert.deepStrictEqual(await left('Trendar just nu', 'Nordljuset'), ['1 h 40 min kvar', true]);
  assert.deepStrictEqual(await left('Senast tillagt i Filmer', 'Sista färjan'), ['1 h 45 min', false]);
  await focusOn('Sista färjan');
  assert.deepStrictEqual(await left('Senast tillagt i Filmer', 'Sista färjan'), ['1 h 45 min', true]);
  assert.deepStrictEqual(await left('Senast tillagt i Serier', 'Stationen'), ['3 avsnitt', false]);
  assert.strictEqual(await left('Trendar just nu', 'Kometen'), null, 'nothing is known about a title that is not in the library');
  // The minute may have changed since the clock was last updated.
  const shown = await page.textContent('.clock');
  assert([await clock(0), await clock(-1)].includes(shown), shown);
  step('cards tell what is left, and the full length of the focused one');

  assert.deepStrictEqual(await row('Önskat och klart att se'), ['Glasberget']);
  assert.strictEqual(await row('Min lista'), null);
  await shot('41-home');
  await focusOn('Glasberget'); await key('Enter'); await wait(600);
  const meta = await page.textContent('.screen:not(.hidden) .meta');
  assert(meta.includes('1 h 55 min') && (meta.includes('Slutar ' + await clock(115)) || meta.includes('Slutar ' + await clock(114))), meta);
  await press('+ Min lista');
  assert.strictEqual(await focused(), '✓ I min lista');
  await press('Markera som sedd');
  assert.strictEqual(await focused(), 'Markera som osedd');
  assert.strictEqual(await page.textContent('.screen:not(.hidden) .watched'), 'Sedd');
  await shot('42-detail');
  assert.deepStrictEqual(mock.log.filter((r) => /^\/User(Favorite|Played)Items/.test(r.path)).map((r) => r.method + ' ' + r.path), ['POST /UserFavoriteItems/m3', 'POST /UserPlayedItems/m3']);
  await key('Escape'); await wait(900);
  assert.deepStrictEqual([await row('Min lista'), await row('Önskat och klart att se')], [['Glasberget'], null]);
  step('a title goes on the list and is marked as watched, and the home screen follows');

  await page.evaluate(() => S.screens.item('m0')); await wait(600);
  await press('Markera som sedd'); await key('Escape'); await wait(900);
  assert.strictEqual(await row('Fortsätt titta'), null);
  step('marking something as watched takes it away from Fortsätt titta');

  await page.evaluate(() => S.screens.item('s1')); await wait(700);
  assert(!(await visible('.button')).some((b) => b.startsWith('Markera')), 'a whole series must not be marked by one press');
  assert.deepStrictEqual(await visible('.episode .left'), ['2 min', '2 min', '2 min']);
  await key('Escape'); await wait();

  // The library.
  const lastQuery = () => new URLSearchParams(mock.log.filter((r) => r.path === '/Items' && r.query.includes('parentId=lm')).pop().query);
  await press('Filmer'); await wait(400);
  assert.deepStrictEqual(await visible('.tab'), ['Överraska mig', 'Sortering: Namn', 'Visa: Allt', 'Genre: Alla']);
  assert((await focused()).includes('Nordljuset'), 'start on the first title');
  await shot('43-library');
  await choose('Visa', 'Osett');
  let titles = await visible('.card-title');
  assert(titles.length === 8 && !titles.includes('Nordljuset') && !titles.includes('Glasberget'), titles.join());
  await choose('Genre', 'Äventyr'); await choose('Sortering', 'Längst');
  assert.deepStrictEqual(await visible('.card-title'), ['Midsommarnatt', 'Ön', 'Tysta skogen', 'Vinterhamn']);
  assert.deepStrictEqual(['isPlayed', 'genreIds', 'sortBy', 'sortOrder'].map((n) => lastQuery().get(n)), ['false', 'g2', 'Runtime', 'Descending']);
  await key('Escape'); await wait(); await press('Filmer'); await wait(300);
  assert.deepStrictEqual(await visible('.tab'), ['Överraska mig', 'Sortering: Längst först', 'Visa: Osett', 'Genre: Äventyr', 'Återställ']);
  step('the library can be sorted and filtered, and remembers it');

  await press('Överraska mig'); await wait(300);
  assert.deepStrictEqual(['isPlayed', 'genreIds', 'sortBy', 'limit'].map((n) => lastQuery().get(n)), ['false', 'g2', 'Random', '1']);
  assert((await visible('.button')).includes('▶ Spela'));
  await key('Escape'); await wait();
  assert.strictEqual(await focused(), 'Överraska mig');
  await press('Återställ'); await choose('Visa', 'Påbörjat');
  assert.deepStrictEqual(await visible('.note'), ['Inget passar filtren.']);
  await press('Återställ');
  await key('Escape'); await wait();
  await press('Serier'); await wait(300);
  await press('Sortering:');
  assert.deepStrictEqual(await visible('.menu .option'), ['● Namn', '○ Senast tillagt', '○ Högst betyg', '○ Nyast']);
  await key('Escape', 2); await wait();
  step('a surprise is something unseen that fits the filters');

  // Falling asleep in the sofa.
  const end = () => page.evaluate(() => { document.querySelector('video').currentTime = 89.5; });
  await page.evaluate(() => S.jf.item('e1').then((e) => S.player.open(e, 0, 2))); await wait(900);
  await end(); await page.waitForSelector('.up-next:not(.hidden)', { timeout: 8000 });
  assert((await page.textContent('.up-next')).startsWith('Är du kvar i soffan?'), await page.textContent('.up-next'));
  assert.strictEqual(await page.textContent('.subtitle'), '', 'the last subtitle must not stay');
  await shot('44-still-there');
  await key('Enter'); await wait(900);
  assert((await page.textContent('.osd-title')).includes('S1:A2'));
  await end(); await page.waitForSelector('.up-next:not(.hidden)', { timeout: 8000 });
  assert((await page.textContent('.up-next')).startsWith('Nästa avsnitt om'), 'somebody was there just now');
  await key('Escape'); await wait(700);
  step('asks if anyone is there after three episodes without a key press');

  await page.evaluate(() => S.stats.add('skips', 12) || S.stats.add('skippedMs', 540000));
  await press('Inställningar'); await press('Om Soffan'); await wait(500);
  const facts = await visible('.fact');
  assert.deepStrictEqual(facts.slice(0, 2), ['2 av 10filmer sedda', '2 av 3avsnitt sedda']);
  // m0 and m3 are 100 and 115 minutes, e1 and e2 a minute and a half each.
  assert.deepStrictEqual(facts.slice(2, 4), ['3 h 38 minframför filmer och serier', 'Dramavanligaste filmgenren']);
  assert(facts[5].startsWith('12intron överhoppade, 9 min sparat'), facts[5]);
  const about = await page.textContent('.about');
  assert(about.includes('Version ' + await page.evaluate(() => S.VERSION)) && about.includes('mediaburken · 12.4.0') && about.includes('3.5.2 · localhost'), about);
  assert(await page.evaluate(() => { const b = document.querySelector('.about .body'); return b.scrollHeight <= b.clientHeight; }), 'everything should fit');
  await shot('45-about');
  const counted = await page.evaluate(() => S.stats.get());
  assert(counted.plays === 2 && counted.starts === 1 && counted.watchedMs > 1000 && counted.watchedMs < 20000, JSON.stringify(counted));
  await key('Enter'); await wait();
  assert((await visible('h1')).includes('Inställningar'));
  step('the page about the app has the right numbers');

  await page.evaluate(() => sessionStorage.setItem('signedOut', '1'));
  await press('Logga ut'); await wait(500);
  assert.strictEqual(await page.evaluate(() => localStorage.getItem('soffan.stats')), null);
  step('signing out clears the statistics');

  assert.deepStrictEqual(errors, []);
  console.log('ALL PASSED');
  bridge.kill(); await browser.close(); mock.close();
})().catch((e) => { console.error('FAIL', e.stack.split('\n').slice(0, 12).join('\n')); process.exit(1); });
