// The sofa that hops while something loads: that it comes when an answer takes time, not when it is quick, and always leaves.
const { chromium } = require('playwright');
const path = require('path');
const assert = require('assert');
const mock = require('./mock');
const bridge = require('child_process').spawn('node', [path.join(__dirname, '..', 'app', 'service', 'bridge.js')], { env: Object.assign({}, process.env, { SEERR_URL: 'http://localhost:5055', PORT: '5056' }), stdio: 'ignore' });
process.on('exit', () => bridge.kill());
const step = (s) => console.log('ok  ' + s);

(async () => {
  const browser = await chromium.launch({ args: ['--disable-web-security', '--autoplay-policy=no-user-gesture-required'] });
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, locale: 'sv-SE', userAgent: mock.TV });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(() => {
    localStorage.setItem('soffan.jellyfin', JSON.stringify({ url: 'http://localhost:8096', token: 'tok', userId: 'u1', userName: 'Testare' }));
    localStorage.setItem('soffan.seerr', JSON.stringify({ url: 'http://localhost:5056', userId: 7, name: 't', token: 'abc' }));
  });
  // Answers that match are held until they are let go, or fail.
  let hold = null;
  let held = [];
  await page.route(/localhost:(8096|5056)/, (r) => {
    const url = r.request().url();
    if (hold && hold.test(url) && !url.includes('/Images/')) held.push(r);
    else r.continue();
  });
  await page.route('https://image.tmdb.org/**', (r) => r.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="450"><rect width="300" height="450" fill="#2b5d6e"/></svg>' }));
  const wait = (ms) => page.waitForTimeout(ms);
  const key = async (n) => { await page.keyboard.press(n); await wait(80); };
  const release = async (which, how) => {
    const now = held.filter((r) => which.test(r.request().url()));
    held = held.filter((r) => !now.includes(r));
    assert(now.length, 'nothing was held for ' + which);
    await Promise.all(now.map((r) => (how === 'fail' ? r.fulfill({ status: 500, contentType: 'application/json', body: '{}' }) : how ? r.fulfill({ contentType: 'application/json', body: how }) : r.continue())));
    await wait(700);
  };
  // What can be seen of the sofas: [in the middle, in the rows].
  const sofas = () => page.evaluate(() => {
    const seen = (n) => n.getClientRects().length && getComputedStyle(n).visibility === 'visible' && Number(getComputedStyle(n).opacity) > 0.5;
    return [[...document.querySelectorAll('.sofa:not(.small)')].filter(seen).length, [...document.querySelectorAll('.sofa.small')].filter(seen).length];
  });
  // The last answers may lead to new questions, so it can take a moment before every sofa has left.
  const gone = async (why) => {
    let now;
    for (let i = 0; i < 30; i++) {
      now = (await sofas()).concat(await page.$$eval('.screen:not(.hidden) .sofa:not(.spinner)', (n) => n.length));
      if (!now.some(Boolean)) return;
      await wait(100);
    }
    assert.fail((why || 'a sofa is left') + ': ' + now);
  };
  const headings = () => page.$$eval('.screen:not(.hidden) h2', (n) => n.filter((x) => x.getClientRects().length && getComputedStyle(x).visibility === 'visible').map((x) => x.textContent));
  const watch = () => page.evaluate(() => {
    window.most = 0;
    const look = () => { document.querySelectorAll('.sofa').forEach((n) => { if (n.getClientRects().length) window.most = Math.max(window.most, Number(getComputedStyle(n).opacity)); }); if (window.most !== null) requestAnimationFrame(look); };
    look();
  });
  const most = () => page.evaluate(() => { const m = window.most; window.most = null; return m; });
  const open = (code) => page.evaluate(code);
  const back = async () => { await key('Escape'); await wait(300); };
  const press = async (text) => { await page.evaluate((t) => S.nav.focus([...document.querySelectorAll('.focusable')].find((n) => n.offsetWidth > 0 && n.textContent.includes(t))), text); await key('Enter'); };

  // The home page, with a server that takes its time.
  hold = /./;
  await page.goto(require('url').pathToFileURL(path.join(__dirname, '..', 'app', 'index.html')).href);
  await wait(1900);
  assert(!(await page.$('#splash')));
  assert.deepStrictEqual(await sofas(), [1, 0]);
  assert.deepStrictEqual(await headings(), [], 'no titles of rows before there is something in them');
  const places = await page.evaluate(async () => {
    const list = [];
    for (let i = 0; i < 12; i++) { list.push(getComputedStyle(document.querySelector('.sofa img')).transform); await new Promise((go) => setTimeout(go, 60)); }
    return new Set(list).size;
  });
  assert(places > 6, 'it should move: ' + places);
  await release(/UserViews/);
  assert.deepStrictEqual(await sofas(), [1, 0], 'the menu alone is not what the user waits for');
  assert(await page.isVisible('.topbar'));
  await release(/NextUp/, '{"Items":[]}');
  assert.deepStrictEqual(await sofas(), [1, 0], 'nor is a row with nothing in it');
  await page.screenshot({ path: path.join(__dirname, 'shots', '90-waiting.png') });
  await release(/Resume/);
  let now = await sofas();
  assert(now[0] === 0 && now[1] > 2, 'the rest wait in their own rows: ' + now);
  assert((await headings()).includes('Fortsätt titta') && (await headings()).includes('Trendar just nu'));
  hold = null;
  await release(/./);
  await gone();
  step('the sofa waits for the first titles, and then in the rows that are not here yet');

  // Discover can be searched while the lists are on their way.
  hold = /discover|genres/;
  await press('Upptäck'); await wait(1100);
  assert.deepStrictEqual(await sofas(), [1, 0]);
  assert(await page.evaluate(() => !!S.nav.current().input && S.nav.current().getClientRects().length > 0), 'the search field is there from the start');
  await release(/genres/);
  assert.strictEqual((await sofas())[0], 0);
  await release(/discover/, 'fail');
  await gone('a row that failed says so instead');
  assert((await page.$$('.screen:not(.hidden) .note.error')).length > 2);
  hold = null;
  await back();
  step('so it does in Discover, and it leaves when the lists fail');

  // A page with nothing at all until the answer is here.
  for (const [name, code, answer, heading] of [
    ['a title in Jellyfin', "S.screens.item('m2')", /Items\/m2(\?|$)/, 'Vinterhamn'],
    ['a title in Seerr', "S.screens.media('movie', 901)", /movie\/901(\?|$)/, 'Saltvind']
  ]) {
    hold = answer;
    await open(code); await wait(1100);
    assert.deepStrictEqual(await sofas(), [1, 0], name);
    await release(answer);
    await gone(name);
    assert.strictEqual(await page.textContent('.screen:not(.hidden) h1'), heading);
    await back();
    await open(code); await wait(1100);
    await release(answer, 'fail');
    await gone(name + ' that cannot be read');
    assert(await page.isVisible('#toast:not(.hidden)'));
    hold = null;
    await back();
  }
  step('on the page of a title, also when it cannot be read');

  hold = /\/Items\?/;
  await press('Filmer'); await wait(1100);
  assert.deepStrictEqual(await sofas(), [1, 0]);
  await release(/./);
  hold = null;
  await gone();
  const films = await page.$$eval('.screen:not(.hidden) .grid .card', (n) => n.length);
  assert(films > 5 && films === await page.$$eval('.screen:not(.hidden) .grid > *', (n) => n.length));
  hold = /\/Items\?/;
  const sort = async (option) => { await press('Sortering:'); await press(option); await wait(300); };
  await sort('Längst'); await sort('Nyast'); await wait(900);
  assert.deepStrictEqual(await sofas(), [1, 0], 'again when the order is changed, and only one');
  hold = null;
  await release(/./);
  await gone();
  assert.strictEqual(await page.$$eval('.screen:not(.hidden) .grid .card', (n) => n.length), films);
  await back();
  step('in the library, and when its order is changed');

  hold = /\/search|searchTerm/;
  await press('Sök'); await wait(300);
  const search = (term) => page.evaluate((t) => { const f = document.querySelector('.screen:not(.hidden) input'); f.value = t; S.app.top().submit(); }, term);
  await search('Nord'); await wait(900);
  await search('Glas'); await wait(1100);
  assert.deepStrictEqual(await sofas(), [1, 0], 'one, also when something else is searched for before the first answer');
  hold = null;
  await release(/./);
  await gone();
  assert((await page.textContent('.screen:not(.hidden) .body')).includes('Glasberget'));
  await back();
  step('in the search');

  hold = /Seasons|Episodes/;
  await open("S.screens.item('s1')"); await wait(1300);
  assert.deepStrictEqual(await sofas(), [0, 1]);
  await release(/Seasons/);
  assert.deepStrictEqual(await sofas(), [0, 1]);
  await release(/Episodes/, 'fail');
  await gone();
  await press('Säsong 1'); await wait(900);
  assert.deepStrictEqual(await sofas(), [0, 1], 'a season that failed can be tried again');
  hold = null;
  await release(/Episodes/);
  assert.strictEqual(await page.$$eval('.episode', (n) => n.length), 3);
  step('where the episodes will be');

  hold = /PlaybackInfo/;
  await press('Avsnitt 1'); await wait(1000);
  assert.deepStrictEqual(await sofas(), [1, 0]);
  hold = null;
  await release(/./); await wait(600);
  assert(await page.evaluate(() => document.body.classList.contains('playing')));
  await gone();
  while (await page.evaluate(() => document.body.classList.contains('playing'))) await back();
  await back(); await wait(500);
  step('and before a film starts');

  // When the answers are quick nobody should have to see it.
  await watch();
  await press('Upptäck'); await wait(700);
  await open("S.screens.item('m3')"); await wait(700);
  await back(); await back();
  const top = await most();
  assert(top < 0.1, 'it flashed by: ' + top);
  step('it does not flash by when the answers are quick');

  assert.deepStrictEqual(errors, []);
  console.log('ALL PASSED');
  await browser.close(); mock.close(); process.exit(0);
})().catch((e) => { console.error('FAIL', e.stack.split('\n').slice(0, 12).join('\n')); process.exit(1); });