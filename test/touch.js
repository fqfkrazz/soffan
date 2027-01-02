// Phones and tablets: that everything fits, and can be done with a finger. node test/touch.js also takes pictures.
const { chromium } = require('playwright');
const path = require('path');
const assert = require('assert');
const mock = require('./mock');
const bridge = require('child_process').spawn('node', [path.join(__dirname, '..', 'app', 'service', 'bridge.js')], { env: Object.assign({}, process.env, { SEERR_URL: 'http://localhost:5055', PORT: '5056' }), stdio: 'ignore' });
process.on('exit', () => bridge.kill());
const step = (s) => console.log('ok  ' + s);
const APP = 'file:///' + path.join(__dirname, '..', 'app', 'index.html').replace(/\\/g, '/');
const PHONE = { width: 412, height: 800 };
const SIDEWAYS = { width: 880, height: 412 };
const SMALL = { width: 360, height: 600 };
const SMALL_SIDEWAYS = { width: 800, height: 360 };
const TABLET = { width: 1280, height: 752 };
let last = null; // for a picture when something goes wrong

(async () => {
  const browser = await chromium.launch({ args: ['--disable-web-security', '--autoplay-policy=no-user-gesture-required'] });
  const errors = [];
  mock.options.episodes = 12;

  /* A device of its own, signed in unless told otherwise. */
  async function open(size, signedOut) {
    const context = await browser.newContext({ viewport: size, isMobile: true, hasTouch: true, deviceScaleFactor: 2, locale: 'sv-SE', userAgent: mock.TV });
    const page = last = await context.newPage();
    page.setDefaultTimeout(8000);
    page.on('pageerror', (e) => errors.push(e.message));
    await page.addInitScript((out) => {
      window.covers = [];
      window.SoffanHost = { kind: 'android', touch: true, device: 'Android', address: () => '', leave: () => { window.left = true; }, cover: (on) => window.covers.push(on) };
      if (out) return;
      localStorage.setItem('soffan.jellyfin', JSON.stringify({ url: 'http://localhost:8096', token: 'tok', userId: 'u1', userName: 'Testare' }));
      localStorage.setItem('soffan.seerr', JSON.stringify({ url: 'http://localhost:5056', userId: 7, name: 't', token: 'abc' }));
    }, signedOut);
    await page.route('https://image.tmdb.org/**', (r) => r.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="450"><rect width="300" height="450" fill="#2b5d6e"/></svg>' }));
    await page.goto(APP);
    await page.waitForFunction(() => !document.getElementById('splash'));
    const cdp = await context.newCDPSession(page);
    const wait = (ms) => page.waitForTimeout(ms || 300);
    const box = (locator) => locator.first().evaluate((n) => { const b = n.getBoundingClientRect(); return { x: b.x, y: b.y, width: b.width, height: b.height }; });
    const tapAt = (x, y) => page.touchscreen.tap(x, y);
    const tap = async (locator) => {
      await locator.first().waitFor({ state: 'visible' });
      await locator.first().evaluate((n) => n.scrollIntoView({ block: 'center', inline: 'center' }));
      await wait(60);
      const b = await box(locator);
      await tapAt(b.x + b.width / 2, b.y + b.height / 2);
      await wait(120);
    };
    /* A finger that goes through the points, and stays at the last one until up(). */
    const finger = async (points) => {
      const at = (p) => [{ x: p[0], y: p[1] }];
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(points[0]) });
      for (let i = 1; i < points.length; i++) {
        for (let k = 1; k <= 5; k++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at([0, 1].map((n) => points[i - 1][n] + (points[i][n] - points[i - 1][n]) * k / 5)) });
      }
      return { up: () => cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }) };
    };
    const swipe = async (from, to) => {
      const end = await finger([from, to]);
      await wait(90); // or the page would go on by itself
      await end.up();
      await wait(350);
    };
    const until = (test, arg) => page.waitForFunction(test, arg, { timeout: 8000 });
    const shot = (name) => page.screenshot({ path: path.join(__dirname, 'shots', 'touch-' + name + '.png') });
    const is = async (width, height) => {
      const now = await page.evaluate(() => [innerWidth, innerHeight]);
      assert(Math.abs(now[0] - width) < 3 && Math.abs(now[1] - height) < 3, 'the size of the page: ' + now);
    };
    const button = (text) => page.locator('.screen:not(.hidden) .focusable', { hasText: text });
    /* Nothing may go out over the edge, except in rows that can be pulled. And nothing to touch may be too small. */
    const fits = async (where) => {
      const bad = await page.evaluate(() => {
        const wrong = [];
        const clipped = (n) => { for (let p = n.parentElement; p && !p.matches('.body, .screen'); p = p.parentElement) if (getComputedStyle(p).overflowX !== 'visible') return true; return false; };
        const look = (root) => [].forEach.call(root.querySelectorAll('*'), (n) => {
          const b = n.getBoundingClientRect();
          if (!b.width || !b.height || getComputedStyle(n).visibility === 'hidden' || n.closest('.hidden')) return;
          const name = n.tagName + '.' + n.className + ' ' + (n.textContent || '').slice(0, 30);
          if (!clipped(n) && !n.closest('svg') && (b.left < -33 || b.right > innerWidth + 33)) wrong.push('outside ' + name + Math.round(b.left) + '-' + Math.round(b.right));
          if (n.classList.contains('focusable') && !n.onPoint && Math.min(b.width, b.height) < 52) wrong.push('small ' + name + Math.round(b.width) + 'x' + Math.round(b.height));
        });
        look(document.querySelector('.screen:not(.hidden):last-child'));
        const body = document.querySelector('.screen:not(.hidden):last-child .body');
        if (body && body.scrollWidth > body.clientWidth + 1) wrong.push('the page is ' + body.scrollWidth + ' wide in ' + body.clientWidth);
        return wrong;
      });
      assert.deepStrictEqual(bad, [], where);
    };
    return { page, context, wait, tap, tapAt, box, finger, swipe, until, shot, is, button, fits, key: async (code) => { await page.evaluate((c) => S.app.press(c), code); await wait(200); } };
  }
  const BACK = 10009;
  const home = (d) => d.until(() => document.querySelectorAll('.row:not(.hidden) .card').length > 12);

  // ---------- signing in, on a small phone ----------
  let d = await open(SMALL, true);
  await d.page.waitForSelector('.field');
  await d.is(562, 937);
  await d.fits('sign in');
  await d.shot('1-sign-in');
  const field = (text) => d.page.locator('.screen:not(.hidden) .field', { hasText: text });
  for (const [label, text] of [['adress', 'localhost:8096'], ['Användarnamn', 'testare'], ['Lösenord', 'hemligt']]) {
    await d.tap(field(label).locator('input'));
    assert.strictEqual(await d.page.evaluate(() => document.activeElement.tagName), 'INPUT', 'one tap and it can be written in: ' + label);
    await d.page.keyboard.type(text);
  }
  await d.tap(d.button('Logga in med lösenord'));
  await d.until(() => document.querySelector('h1').textContent.includes('Koppla Seerr'));
  await d.fits('Seerr');
  await d.tap(d.button('Hoppa över'));
  await d.until(() => document.querySelectorAll('.card').length > 3);
  await d.context.close();
  step('signs in with the keyboard on the screen');

  // ---------- a phone held upright ----------
  d = await open(PHONE);
  await home(d);
  await d.wait(900);
  await d.is(643, 1250);
  await d.fits('home');
  await d.shot('2-home');
  const top = () => d.page.evaluate(() => S.app.top().body.scrollTop);
  await d.swipe([300, 1000], [300, 400]);
  assert(await top() > 300, 'a finger scrolls the page: ' + await top());
  assert.strictEqual(await d.page.evaluate(() => S.app.depth()), 1, 'and opens nothing');
  const row = d.page.locator('.row:not(.hidden) .track', { has: d.page.locator('.card:nth-child(6)') }).first();
  await row.evaluate((n) => n.scrollIntoView({ block: 'center' }));
  const r = await d.box(row);
  await d.swipe([500, r.y + 100], [120, r.y + 100]);
  assert(await row.evaluate((n) => n.scrollLeft) > 200, 'and a row to the side');
  const mark = await d.page.evaluate(() => { const c = S.nav.current(); return c && c.classList.contains('card') ? getComputedStyle(c.querySelector('.art')).borderColor : 'rgba(0, 0, 0, 0)'; });
  assert.strictEqual(mark, 'rgba(0, 0, 0, 0)', 'nothing is marked while fingers are used');
  // A long press does nothing of its own.
  await d.page.evaluate(() => document.querySelector('.card').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })));
  assert.strictEqual(await d.page.evaluate(() => S.app.depth() + String(window.left)), '1undefined');
  step('the page and its rows follow the finger');

  // Opens a title, and comes back to the same place.
  const before = await top();
  const card = d.page.locator('.row:not(.hidden) .card', { hasText: 'Vinterhamn' }).first();
  await card.evaluate((n) => { n.parentElement.scrollLeft = n.offsetLeft - 50; });
  const inView = await d.box(card);
  if (inView.y < 150 || inView.y > 1000) await card.evaluate((n) => n.scrollIntoView({ block: 'center' }));
  const stood = await top();
  const c = await d.box(card);
  await d.tapAt(c.x + 60, c.y + 100);
  await d.page.waitForSelector('.actions .button');
  await d.wait(700);
  await d.fits('film');
  await d.shot('3-film');
  // Every page but the first has an arrow back, in the same place.
  const arrow = d.page.locator('.screen:not(.hidden):last-child .round-back');
  const place = await d.box(arrow);
  assert(place.width >= 70 && Math.abs(place.x - 32) < 2 && Math.abs(place.y - 24) < 2, JSON.stringify(place));
  assert((await d.box(d.page.locator('.screen:not(.hidden) h1'))).y >= place.y + place.height, 'the arrow covers the title');
  await d.tapAt(place.x + 38, place.y + 38);
  await d.wait(200);
  assert.strictEqual(await d.page.evaluate(() => S.app.depth()), 1);
  assert.strictEqual(await arrow.count(), 0, 'there is nothing to go back to from the first page');
  assert.strictEqual(await top(), stood, 'the page is where it was ' + before);
  step('a tap opens a title, and Back leads to the same place');

  // Discover: the box with where to stream comes after the title, not before.
  await d.tap(d.button('Upptäck'));
  await d.until(() => document.querySelectorAll('.screen:not(.hidden) .row:not(.hidden) .card').length > 5);
  await d.wait(700);
  await d.fits('discover');
  await d.shot('4-discover');
  await d.tap(d.page.locator('.screen:not(.hidden) .card', { hasText: 'Kometen' }));
  await d.page.waitForSelector('.where');
  await d.wait(900);
  await d.fits('a title in Seerr');
  await d.shot('5-media');
  const order = await d.page.evaluate(() => ['h1', '.actions', '.where', '.more', '.row'].map((s) => document.querySelector('.screen:not(.hidden) .body > ' + s).getBoundingClientRect().top));
  assert.deepStrictEqual(order, order.slice().sort((a, b) => a - b), 'from the top: ' + order);
  await d.key(BACK);

  // A long list fetches more when it is scrolled.
  await d.tap(d.page.locator('.screen:not(.hidden) .tab', { hasText: 'Action' }));
  await d.until(() => document.querySelectorAll('.screen:not(.hidden) .grid .card').length > 10);
  await d.wait(500);
  await d.fits('a list');
  await d.shot('6-list');
  const columns = await d.page.evaluate(() => { const all = [...document.querySelectorAll('.screen:not(.hidden) .grid .card')]; return all.filter((n) => n.offsetTop === all[0].offsetTop).length; });
  assert.strictEqual(columns, 3);
  for (let i = 0; i < 12; i++) await d.swipe([300, 1100], [300, 200]);
  assert.strictEqual(await d.page.evaluate(() => document.querySelectorAll('.screen:not(.hidden) .grid .card').length), 44, 'all three parts');
  await d.key(BACK);
  await d.key(BACK);
  step('discover and long lists');

  // A menu at the side: a tap beside it closes it.
  await d.tap(d.button('Inställningar'));
  await d.fits('settings');
  await d.shot('7-settings');
  await d.tap(d.button('Språk'));
  await d.wait(300);
  assert(await d.page.isVisible('.menu'));
  await d.shot('8-menu');
  const arrows = () => d.page.evaluate(() => [...document.querySelectorAll('.round-back')].filter((n) => n.getClientRects().length && getComputedStyle(n).visibility === 'visible').length);
  assert.strictEqual(await arrows(), 1, 'only the arrow of the menu shows');
  await d.tapAt(20, 900);
  await d.wait(200);
  assert.strictEqual(await d.page.evaluate(() => S.app.depth()), 2);
  await d.tap(d.button('Språk'));
  await d.wait(300);
  const inMenu = await d.box(d.page.locator('.menu .round-back'));
  await d.tapAt(inMenu.x + 38, inMenu.y + 38); // and so does the arrow in it
  await d.wait(200);
  assert.strictEqual(await d.page.evaluate(() => S.app.depth()), 2);
  for (const [name, file] of [['Om Soffan', '9-about'], ['Bakgrund', '10-background']]) {
    await d.tap(d.button(name));
    await d.wait(500);
    await d.fits(name);
    await d.shot(file);
    assert(await d.page.isVisible('.screen:not(.hidden) .round-back'), name + ' has no arrow back');
    await d.key(BACK);
  }
  // The order is changed with two taps.
  await d.tap(d.button('startsidan'));
  await d.page.waitForSelector('.screen:not(.hidden) .button:has-text("↕")');
  await d.fits('the order');
  const lines = () => d.page.evaluate(() => [...document.querySelectorAll('.screen:not(.hidden) .button')].map((n) => n.textContent).filter((t) => t.includes('↕')));
  const was = await lines();
  await d.tap(d.button(was[2].slice(3)));
  await d.tap(d.button(was[0].slice(3)));
  assert.deepStrictEqual((await lines()).slice(0, 3), [was[2], was[0], was[1]]);
  await d.key(BACK);
  step('settings, menus, the order and the background');

  // A picture of one's own comes from the phone itself.
  await d.tap(d.button('Bakgrund'));
  await d.tap(d.button('Egen bild'));
  const chooser = d.page.waitForEvent('filechooser');
  await d.tap(d.button('Välj en bild'));
  await (await chooser).setFiles(path.join(__dirname, '..', 'app', 'icon.png'));
  await d.until(() => S.background.hasPicture());
  await d.page.evaluate(() => { S.background.forget(); S.background.choose('library'); });
  await d.key(BACK);
  await d.key(BACK);
  step('a picture from the phone as the background');

  // ---------- a film ----------
  await d.page.evaluate(() => { window.covers = []; });
  await d.page.evaluate(() => S.screens.item('e5'));
  await d.page.waitForSelector('.actions .button');
  await d.tap(d.button('Spela'));
  await d.until(() => document.querySelector('video') && document.querySelector('video').currentTime > 0.3);
  await d.page.setViewportSize(SIDEWAYS); // as the app does then
  await d.wait(400);
  assert.deepStrictEqual(await d.page.evaluate(() => window.covers), [true], 'the film has the whole screen');
  await d.is(1375, 643);
  const shown = () => d.page.evaluate(() => !document.querySelector('.osd').classList.contains('hidden'));
  const paused = () => d.page.evaluate(() => document.querySelector('video').paused);
  await d.page.waitForFunction(() => document.querySelector('.osd').classList.contains('hidden'), null, { timeout: 9000 });
  await d.tapAt(687, 120); await d.wait(300);
  assert(await shown() && !(await paused()), 'a tap shows the controls, and the film goes on');
  await d.fits('the film');
  await d.shot('11-player');
  await d.tapAt(687, 120); await d.wait(400);
  assert(!(await shown()), 'another one takes them away');
  await d.tapAt(687, 120); await d.wait(200);
  await d.tap(d.page.locator('.round-play'));
  assert(await paused());
  await d.shot('12-paused');
  // Two lines of subtitles keep clear of the buttons, on a small phone too.
  for (const size of [SMALL_SIDEWAYS, SIDEWAYS]) {
    await d.page.setViewportSize(size);
    await d.wait(500);
    const gap = await d.page.evaluate(() => {
      const text = document.querySelector('.subtitle');
      const before = text.textContent;
      text.textContent = 'One line\nand another';
      const play = document.querySelector('.round-play').getBoundingClientRect();
      const result = [play.top, text.getBoundingClientRect().top - play.bottom];
      text.textContent = before;
      return result;
    });
    assert(gap[0] > 10 && gap[1] >= 0, 'the buttons and the subtitles: ' + gap);
    if (size === SMALL_SIDEWAYS) await d.shot('12-paused-small');
  }
  await d.tap(d.page.locator('.round-play'));
  assert(!(await paused()));
  step('a tap shows the controls, with a large button for pause');

  const at = () => d.page.evaluate(() => { const r = document.querySelector('.osd-time').textContent.split(':'); return r[0] * 60 + Number(r[1]); });
  const bar = await d.box(d.page.locator('.osd-bar'));
  const pull = await d.finger([[bar.x + 20, bar.y + 4], [bar.x + bar.width * 0.3, bar.y - 30], [bar.x + bar.width * 0.5, bar.y + 4]]);
  await d.wait(300);
  const held = await at();
  assert(held > 40 && held < 50, 'the timeline follows the finger: ' + held); // 90 seconds long
  assert(!(await paused()));
  await pull.up();
  await d.wait(500);
  await d.tapAt(687, 120); await d.wait(600);
  await d.tapAt(1250, 300); await d.wait(80); await d.tapAt(1250, 300); await d.wait(200);
  const later = await at();
  assert(later >= held + 29 && later < held + 40, 'two taps at the right: ' + held + ' ' + later);
  await d.wait(700);
  await d.tap(d.page.locator('.round-earlier'));
  const earlier = await at();
  assert(earlier < later - 5 && earlier > later - 14, 'ten seconds back: ' + later + ' ' + earlier);
  step('pulls the timeline, and two taps go forward');

  // The episodes come up with a swipe, a tap on their top edge or the button.
  const browsing = () => d.page.evaluate(() => document.querySelector('.player').classList.contains('browsing'));
  await d.page.waitForSelector('.season-row .card', { state: 'attached' });
  await d.swipe([687, 560], [687, 300]);
  assert(await browsing(), 'a swipe up');
  await d.wait(300);
  await d.fits('the episodes');
  await d.shot('13-episodes');
  const strip = await d.box(d.page.locator('.season-row'));
  assert(strip.y + 240 < 644 && strip.y > 250, 'all of them show: ' + JSON.stringify(strip));
  await d.swipe([900, strip.y + 100], [300, strip.y + 100]);
  assert(await browsing(), 'they can be pulled to the side');
  await d.swipe([687, 90], [687, 460]);
  assert(!(await browsing()), 'a swipe down');
  await d.tap(d.button('Avsnitt').first());
  assert(await browsing());
  await d.tapAt(687, 120); await d.wait(300);
  assert(!(await browsing()), 'a tap on the picture takes everything away');
  await d.tapAt(687, 120); await d.wait(300);
  await d.tap(d.button('Avsnitt').first());
  await d.wait(400);
  await d.tap(d.page.locator('.season-row .card', { hasText: 'S1:A7' }));
  await d.until(() => /Avsnitt 7/.test(document.querySelector('.osd-title').textContent));
  await d.wait(300);
  assert.deepStrictEqual(await d.page.evaluate(() => window.covers), [true], 'still the whole screen, from one episode to the next');
  step('another episode with a swipe and a tap');

  await d.until(() => document.querySelector('video').currentTime > 0.3);
  if (!(await shown())) await d.tapAt(687, 120);
  await d.wait(300);
  // The information goes away wherever the finger comes down, also on something that can be pressed.
  const info = () => d.page.isVisible('.info:not(.hidden)');
  const filmGoesOn = async (why) => assert(!(await paused()) && await d.page.isVisible('.player'), why);
  const arrowBack = await d.box(d.page.locator('.player .round-back'));
  for (const [where, x, y] of [['on the picture', 1200, 500], ['in the box', 300, 200], ['on the arrow', arrowBack.x + 38, arrowBack.y + 38]]) {
    if (!(await shown())) { await d.tapAt(687, 120); await d.wait(300); }
    await d.tap(d.button('Information'));
    await d.wait(300);
    assert(await info(), 'it opens');
    assert((await d.page.textContent('.info')).includes('Tryck var som helst'));
    if (where === 'on the picture') { await d.fits('information'); await d.shot('13-info'); }
    await d.tapAt(x, y);
    await d.wait(200);
    assert(!(await info()), 'a tap ' + where + ' closes the information');
    await filmGoesOn(where);
  }
  if (!(await shown())) { await d.tapAt(687, 120); await d.wait(300); }
  await d.tap(d.button('Undertexter'));
  await d.wait(300);
  await d.fits('subtitles');
  await d.tapAt(200, 200); await d.wait(300);
  assert(!(await d.page.isVisible('.menu')) && !(await paused()));
  await d.page.setViewportSize(PHONE);
  await d.wait(400);
  await d.fits('the film upright');
  await d.shot('14-player-upright');
  await d.tap(d.page.locator('.player .round-back'));
  await d.wait(300);
  assert(!(await d.page.$('video')), 'the button for Back leaves the film');
  assert.deepStrictEqual(await d.page.evaluate(() => window.covers), [true, false]);
  step('menus in the film, and the way out');

  // A series: the episodes first, and the rest in a tab of its own.
  await d.page.evaluate(() => S.screens.item('s1'));
  await d.page.waitForSelector('.episode');
  await d.wait(600);
  await d.fits('a series');
  await d.shot('16-series');
  await d.tap(d.button('Om serien'));
  await d.page.waitForSelector('.about-series .card');
  await d.wait(500);
  await d.fits('about a series');
  await d.shot('17-about-series');
  await d.tap(d.page.locator('.screen:not(.hidden):last-child .round-back'));
  step('a series, and what there is to read about it');

  // The game
  await d.page.evaluate(() => S.game.open());
  await d.page.setViewportSize(SIDEWAYS);
  await d.wait(300);
  await d.tapAt(700, 300); await d.wait(200);
  await (await d.finger([[700, 400], [1000, 400]])).up();
  const canvas = await d.box(d.page.locator('canvas'));
  const sofa = await d.page.evaluate(() => S.app.top().state.target);
  assert(Math.abs(sofa - (1000 - canvas.x) / canvas.width * 1920) < 5, 'the sofa is where the finger is: ' + sofa);
  await d.wait(900);
  await d.shot('15-game');
  await d.key(BACK);
  step('the game');

  // A keyboard of its own brings the marking back.
  await d.page.keyboard.press('ArrowDown');
  assert.strictEqual(await d.page.evaluate(() => document.body.classList.contains('touching')), false);
  while (await d.page.evaluate(() => S.app.depth()) > 1) await d.key(BACK);
  await d.key(BACK);
  assert.strictEqual(await d.page.evaluate(() => window.left), true, 'Back on the first page leaves the app');
  await d.context.close();
  step('keys work as well');

  // ---------- a tablet ----------
  d = await open(TABLET);
  await home(d);
  await d.wait(900);
  await d.is(2000, 1175);
  await d.fits('home on a tablet');
  await d.shot('20-tablet-home');
  await d.tap(d.button('Upptäck'));
  await d.until(() => document.querySelectorAll('.screen:not(.hidden) .row:not(.hidden) .card').length > 5);
  await d.tap(d.page.locator('.screen:not(.hidden) .card', { hasText: 'Kometen' }));
  await d.page.waitForSelector('.where');
  await d.wait(900);
  await d.fits('a title on a tablet');
  await d.shot('21-tablet-media');
  await d.page.setViewportSize({ width: 800, height: 1232 });
  await d.wait(400);
  await d.fits('a title on a tablet held upright');
  await d.shot('22-tablet-upright');
  await d.key(BACK); await d.key(BACK);
  await d.page.setViewportSize(TABLET);
  await d.page.evaluate(() => S.screens.item('s1'));
  await d.page.waitForSelector('.episode');
  await d.wait(500);
  await d.fits('a series on a tablet');
  await d.shot('23-tablet-series');
  await d.context.close();
  step('a tablet has room for more');

  assert.deepStrictEqual(errors, []);
  console.log('ALL PASSED');
  await browser.close();
  process.exit(0);
})().catch(async (error) => {
  console.error(error);
  if (last) await last.screenshot({ path: path.join(__dirname, 'shots', 'touch-failed.png') }).catch(() => {});
  process.exit(1);
});