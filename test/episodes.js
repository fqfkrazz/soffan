// Skipping the recap and the intro, going to the next episode, and the home screen's rows after playback.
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
  await page.addInitScript(() => {
    localStorage.setItem('soffan.jellyfin', JSON.stringify({ url: 'http://localhost:8096', token: 'tok', userId: 'u1', userName: 't' }));
  });
  const wait = (ms) => page.waitForTimeout(ms || 400);
  const key = async (n, times) => { for (let i = 0; i < (times || 1); i++) { await page.keyboard.press(n); await wait(120); } };
  const shot = (name) => page.screenshot({ path: path.join(__dirname, 'shots', name + '.png') });
  const focused = () => page.evaluate(() => S.nav.current() && S.nav.current().textContent);
  const time = () => page.evaluate(() => document.querySelector('video').currentTime);
  const jump = async (seconds) => { await page.evaluate((s) => { document.querySelector('video').currentTime = s; }, seconds); await wait(700); };
  const offer = async () => (await page.isVisible('.offer:not(.hidden)') ? page.textContent('.offer') : null);
  const row = (title) => page.evaluate((t) => {
    const found = [...document.querySelectorAll('.row:not(.hidden)')].find((r) => r.querySelector('h2').textContent === t);
    return found ? [...found.querySelectorAll('.card')].map((c) => c.querySelector('.card-title').textContent + ' | ' + c.querySelector('.card-sub').textContent) : null;
  }, title);
  const focusCard = (title, name) => page.evaluate(([t, n]) => {
    const found = [...document.querySelectorAll('.row')].find((r) => r.querySelector('h2').textContent === t);
    S.nav.focus([...found.querySelectorAll('.card')].find((c) => c.textContent.includes(n)));
  }, [title, name]);
  const lastStop = () => mock.log.filter((r) => r.path === '/Sessions/Playing/Stopped').pop().data;

  await page.goto(require('url').pathToFileURL(path.join(__dirname, '..', 'app', 'index.html')).href);
  await wait(900);
  assert.deepStrictEqual(await row('Fortsätt titta'), ['Nordljuset | 2010']);
  assert.deepStrictEqual(await row('Nästa avsnitt'), ['Stationen | S1:A2 · Avsnitt 2']);

  // Episode 1: parts marked by a plugin on the server.
  await page.evaluate(() => S.screens.item('e1')); await wait(700); await key('Enter'); await wait(900);
  assert.strictEqual(await offer(), 'Hoppa över återblicken');
  assert(!(await page.isVisible('.osd:not(.hidden)')) && (await focused()) === 'Hoppa över återblicken');
  await shot('17-recap');
  await key('Enter'); await wait(300);
  assert(await time() >= 9.9 && await time() < 12, 'should land after the recap: ' + await time());
  assert(!(await page.isVisible('.osd:not(.hidden)')), 'the timeline must stay away');
  step('OK skips the recap');

  await jump(13);
  assert.strictEqual(await offer(), 'Hoppa över introt');
  await key('Escape');
  assert(await offer() === null && await page.$('.player'), 'Back should turn the offer down, not leave');
  await key('Enter');
  assert(await page.evaluate(() => document.querySelector('video').paused) && await time() < 20, 'OK should pause again');
  await key('Enter'); await key('Escape');
  step('Back turns the offer down, and OK pauses again');

  await jump(5); await jump(13);
  assert.strictEqual(await offer(), 'Hoppa över introt', 'should be offered again after going back');
  await key('ArrowUp');
  assert(await page.isVisible('.osd:not(.hidden)') && await page.evaluate(() => S.nav.current().classList.contains('osd-bar')));
  await key('ArrowUp'); assert.strictEqual(await focused(), 'Hoppa över introt');
  await shot('18-intro-controls');
  await key('ArrowDown'); assert(await page.evaluate(() => S.nav.current().classList.contains('osd-bar')));
  await key('ArrowUp'); await key('Enter'); await wait(300);
  assert(await time() >= 29.9 && await time() < 33, 'should land after the intro: ' + await time());
  assert(await offer() === null && await page.evaluate(() => S.nav.current().classList.contains('osd-bar')));
  await key('Escape');
  step('the offer can be reached with the controls open');

  await jump(45); assert.strictEqual(await offer(), null);
  await jump(68); assert.strictEqual(await offer(), null);
  await jump(71); assert.strictEqual(await offer(), 'Nästa avsnitt: 2. Avsnitt 2');
  await shot('19-next');
  await key('Enter'); await wait(900);
  assert((await page.textContent('.osd-title')).includes('S1:A2'));
  assert(lastStop().ItemId === 'e1' && lastStop().PositionTicks > 880000000, 'should count as watched: ' + JSON.stringify(lastStop()));
  step('the next episode is offered when the credits start, and this one counts as watched');

  // Episode 2: chapters only, and credits that are not marked.
  await jump(21); assert.strictEqual(await offer(), 'Hoppa över introt');
  await jump(80); assert.strictEqual(await offer(), null);
  await jump(86); assert.strictEqual(await offer(), 'Nästa avsnitt: 3. Avsnitt 3');
  await key('Escape'); assert(await offer() === null && await page.$('.player'));
  await page.waitForSelector('.up-next:not(.hidden)', { timeout: 8000 });
  assert((await page.textContent('.up-next')).includes('Avsnitt 3'));
  await key('Escape'); await wait(700);
  assert(!(await page.$('.player')) && (await page.$$eval('.screen:not(.hidden) h1', (h) => h[0].textContent)).includes('Avsnitt 2'), 'Back should lead to the episode watched last');
  step('chapters are used when nothing is marked, and the next episode still follows by itself');

  // The home screen's rows are read again without a restart.
  await key('Escape'); await wait(900);
  assert.deepStrictEqual(await row('Nästa avsnitt'), ['Stationen | S1:A3 · Avsnitt 3']);
  assert.deepStrictEqual(await row('Fortsätt titta'), ['Nordljuset | 2010']);
  await focusCard('Nästa avsnitt', 'Stationen'); await key('Enter'); await wait(700); await key('Enter'); await wait(800);
  assert.deepStrictEqual(await page.evaluate(() => S.segments.find('e3')), [], 'an introduction or early credits must not be skipped');
  await jump(88); assert.strictEqual(await offer(), null, 'there is no episode after the last one');
  await jump(40); await key('Escape'); await wait(700); await key('Escape'); await wait(900);
  assert.deepStrictEqual(await row('Fortsätt titta'), ['Stationen | S1:A3 · Avsnitt 3', 'Nordljuset | 2010']);
  await shot('20-home-after');
  step('a started episode shows up in Fortsätt titta at once');

  await focusCard('Fortsätt titta', 'Nordljuset'); await key('Enter'); await wait(700); await key('Enter'); await wait(900);
  await key('Escape'); await wait(600); await key('Escape'); await wait(900);
  assert.deepStrictEqual(await row('Fortsätt titta'), ['Nordljuset | 2010', 'Stationen | S1:A3 · Avsnitt 3']);
  assert((await focused()).includes('Nordljuset'), 'the focus should follow the title');
  await focusCard('Fortsätt titta', 'Stationen'); await key('Enter'); await wait(700); await key('Enter'); await wait(900);
  await jump(89.3); await wait(1500);
  assert(!(await page.$('.player')), 'the last episode should close by itself');
  await key('Escape'); await wait(900);
  assert.deepStrictEqual(await row('Fortsätt titta'), ['Nordljuset | 2010']);
  assert.strictEqual(await row('Nästa avsnitt'), null);
  assert((await focused()).includes('Nordljuset'));
  step('a finished title leaves the row, and the focus stays in it');

  const reads = () => mock.log.filter((r) => r.path === '/UserItems/Resume').length;
  const before = reads();
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await wait(500);
  assert(reads() > before);
  step('the rows are read again when the TV returns to the app');

  assert.deepStrictEqual(errors, []);
  console.log('ALL PASSED');
  await browser.close(); mock.close();
})().catch((e) => { console.error('FAIL', e.stack.split('\n').slice(0, 4).join('\n')); process.exit(1); });
