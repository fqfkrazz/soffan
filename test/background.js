// The picture behind the screens: where it comes from, when it changes, and that it can be turned off.
const { chromium } = require('playwright');
const path = require('path');
const assert = require('assert');
const mock = require('./mock');
const step = (s) => console.log('ok  ' + s);

(async () => {
  const browser = await chromium.launch({ args: ['--disable-web-security', '--autoplay-policy=no-user-gesture-required'] });
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, locale: 'sv-SE', userAgent: mock.TV });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  // Pictures in one color each, and the worst one there is for reading: white. Or an answer that fails.
  let broken = false;
  const asked = [];
  const given = [];
  await page.route('**/Images/Backdrop/**', (r) => {
    asked.push(r.request().url());
    if (!broken) given.push(r.request().url());
    return broken ? r.fulfill({ status: 500 }) : r.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720"><rect width="1280" height="720" fill="#fff"/></svg>' });
  });
  await page.addInitScript(() => {
    if (sessionStorage.getItem('signedOut')) return;
    localStorage.setItem('soffan.jellyfin', JSON.stringify({ url: 'http://localhost:8096', token: 'tok', userId: 'u1', userName: 'Testare' }));
  });
  await page.clock.install();
  const wait = (ms) => page.waitForTimeout(ms || 400);
  const key = async (n, times) => { for (let i = 0; i < (times || 1); i++) { await page.keyboard.press(n); await wait(80); } };
  const press = async (text) => { await page.evaluate((t) => S.nav.focus([...document.querySelectorAll('.focusable')].find((n) => n.offsetWidth > 0 && n.textContent.includes(t))), text); await key('Enter'); await wait(500); };
  // Without what is on its way out.
  const pictures = () => page.$$eval('#background img', (n) => n.filter((x) => x.style.opacity !== '0').map((x) => [x.src, getComputedStyle(x).opacity]));
  const title = () => page.evaluate(() => [[...document.querySelectorAll('#scene img')].map((x) => (x.src.match(/Items\/([^/]+)/) || [])[1] + ' ' + getComputedStyle(x).opacity).join(), getComputedStyle(document.getElementById('background')).opacity]);
  const later = async () => { await page.clock.fastForward('03:01'); await wait(1900); };
  const questions = () => mock.log.filter((r) => r.path === '/Items' && r.query.includes('imageTypes=Backdrop'));
  const open = async () => { await page.goto(require('url').pathToFileURL(path.join(__dirname, '..', 'app', 'index.html')).href); await wait(3300); };
  const shot = (name) => page.screenshot({ path: path.join(__dirname, 'shots', name + '.png') });

  await open();
  let now = await pictures();
  assert(now.length === 1 && now[0][1] === '0.24', JSON.stringify(now));
  assert(now[0][0].startsWith('http://localhost:8096/Items/m0/Images/Backdrop/0?maxWidth=1280'), now[0][0]);
  assert(!/tok|ApiKey/.test(now[0][0].replace('tag=', '')), 'the address of a picture must not carry the token');
  const q = new URLSearchParams(questions()[0].query);
  assert.deepStrictEqual(['userId', 'sortBy', 'includeItemTypes'].map((n) => q.get(n)), ['u1', 'Random', 'Movie,Series']);
  step('a picture from the library, among what the user may see');

  // The contrast of the small texts on white, as the eye gets it. 4.5 is the limit for ordinary text.
  const contrast = await page.evaluate(() => {
    const light = (c) => c.map((v) => v / 255).map((v) => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4))).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
    const rgb = (s) => s.match(/\d+/g).slice(0, 3).map(Number);
    const under = rgb(getComputedStyle(document.body).backgroundColor).map((v) => v + (255 - v) * 0.24);
    return ['.card-sub', '.clock', '.card-title'].map((s) => (light(rgb(getComputedStyle(document.querySelector(s)).color)) + 0.05) / (light(under) + 0.05));
  });
  assert(contrast.every((c) => c >= 4.5), contrast.join());
  await shot('60-background-white');
  step('the texts can be read on a white picture too');

  await later();
  now = await pictures();
  assert(now.length === 1 && now[0][1] === '0.24' && now[0][0].includes('/m1/'), JSON.stringify(now));
  assert.strictEqual(questions().length, 1, 'the next picture needs no new question');
  step('the picture changes, and the old one is taken away');

  // Titles the background has shown already, as a picture the browser has will show even when the server fails.
  assert.deepStrictEqual(await title(), ['', '1']);
  await page.evaluate(() => S.screens.item('m0')); await wait(1200);
  assert.deepStrictEqual(await title(), ['m0 0.22', '0']);
  // One title goes over into the next, with no moment when nothing is there.
  await page.evaluate(() => {
    window.seen = [];
    const look = () => { window.seen.push([...document.querySelectorAll('#scene img')].reduce((s, x) => s + Number(getComputedStyle(x).opacity), 0)); if (window.seen) requestAnimationFrame(look); };
    look();
  });
  await page.evaluate(() => S.screens.item('m1')); await wait(1300);
  const least = await page.evaluate(() => { const s = window.seen; window.seen = null; return [Math.min(...s), Math.max(...s), s.length]; });
  assert(least[0] > 0.15 && least[1] < 0.29 && least[2] > 10, 'from one title to another: ' + least);
  assert.deepStrictEqual(await title(), ['m1 0.22', '0']);
  await key('Escape'); await wait(1200);
  assert.deepStrictEqual(await title(), ['m0 0.22', '0'], 'the first title has its picture back');
  // A menu on top keeps it, and a picture that does not come lets go of the one before.
  await page.evaluate(() => S.ui.choose('x', [{ id: 1, label: 'a' }], 1, () => {})); await wait(700);
  assert.deepStrictEqual(await title(), ['m0 0.22', '0']);
  await key('Escape');
  broken = true;
  await page.evaluate(() => S.screens.item('m4')); await wait(1300);
  assert.deepStrictEqual(await title(), ['', '1'], 'the ordinary background when the title has no picture');
  broken = false;
  await key('Escape'); await wait(1200);
  assert.deepStrictEqual(await title(), ['m0 0.22', '0']);
  await key('Enter'); await wait(900);
  assert(await page.evaluate(() => document.body.classList.contains('playing')));
  assert(!(await page.isVisible('#background')) && !(await page.isVisible('#scene')), 'nothing may be in front of the video');
  const before = asked.length;
  await later();
  assert.strictEqual(asked.length, before, 'no pictures are fetched while something plays');
  while (await page.evaluate(() => document.body.classList.contains('playing'))) await key('Escape');
  await wait(200);
  assert(!(await page.evaluate(() => document.body.classList.contains('playing'))));
  assert.deepStrictEqual(await title(), ['m0 0.22', '0'], 'and it is there after the film');
  await key('Escape'); await wait(1000);
  assert.deepStrictEqual(await title(), ['', '1']);
  step('a title shows its own picture, goes softly over into the next, and the video has none in front of it');

  broken = true;
  await later();
  assert((await pictures())[0][0].includes('/m1/'), 'the old picture stays when the new ones cannot be fetched');
  assert(!(await page.isVisible('#toast:not(.hidden)')));
  broken = false;
  await later();
  assert.strictEqual(questions().length, 2);
  assert.strictEqual((await pictures()).length, 1);
  step('pictures that cannot be fetched are passed over in silence');

  // The picture is fetched while the user is still at the card, and is there at once when the title is opened.
  const from = asked.length;
  // Cards with pictures not seen so far, in case the browser keeps some of them.
  const passed = await page.evaluate((known) => {
    const cards = [...document.querySelectorAll('.screen:not(.hidden) .card')].filter((c) => c.offsetWidth > 0 && /^m\d/.test(c.libraryId) && !known.includes('/' + c.libraryId + '/'));
    const ids = [...new Set(cards.map((c) => c.libraryId))].slice(0, 5);
    ids.forEach((id) => S.nav.focus(cards.find((c) => c.libraryId === id)));
    return ids;
  }, given.join());
  assert(passed.length > 2, passed.join());
  await wait(600);
  const early = asked.slice(from);
  assert(early.length === 1 && early[0].includes('/' + passed.pop() + '/Images/Backdrop/0?maxWidth=1280'), 'one picture, not one for each card passed: ' + early.join());
  await page.evaluate(() => { const real = S.jf.item; S.jf.item = function (id) { return new Promise((go) => setTimeout(go, 1500)).then(() => real.call(S.jf, id)); }; window.slow = real; });
  await key('Enter'); await wait(150);
  assert((await title())[0].includes(' 0.'), 'the picture should not wait for the page: ' + await title());
  await wait(900);
  assert(/ 0\.22$/.test((await title())[0]) && !(await page.$('.screen:not(.hidden) h1')), 'before the page has its texts: ' + await title());
  await wait(900);
  assert.strictEqual(asked.length, from + 1, 'and it is not fetched again');
  await page.evaluate(() => { S.jf.item = window.slow; });
  await key('Escape'); await wait(1000);
  assert.deepStrictEqual(await title(), ['', '1']);
  step('the picture of a title is here before the title is opened');

  await press('Inställningar');
  await press('Bakgrund: Bilder från biblioteket');
  await press('Enfärgad');
  assert.deepStrictEqual(await pictures(), []);
  await key('Escape');
  assert.strictEqual(await page.evaluate(() => S.nav.current().textContent), 'Bakgrund: Enfärgad');
  await later();
  assert.deepStrictEqual(await pictures(), []);
  await open();
  assert.deepStrictEqual(await pictures(), []);
  assert.strictEqual(questions().length, 2, 'nothing is asked for when it is off');
  await press('Inställningar'); await press('Bakgrund: Enfärgad'); await press('Bilder från biblioteket'); await wait(1900);
  assert.strictEqual((await pictures()).length, 1);
  await shot('61-background-settings');
  await key('Escape');
  step('it can be turned off and on, and the app remembers it');

  await page.evaluate(() => sessionStorage.setItem('signedOut', '1'));
  await press('Logga ut'); await wait(500);
  assert.deepStrictEqual(await pictures(), []);
  await later();
  assert.deepStrictEqual(await pictures(), []);
  step('nothing is left of it after signing out');

  assert.deepStrictEqual(errors, []);
  console.log('ALL PASSED');
  await browser.close(); mock.close();
})().catch((e) => { console.error('FAIL', e.stack.split('\n').slice(0, 12).join('\n')); process.exit(1); });
