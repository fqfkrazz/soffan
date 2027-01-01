// Titles that Seerr knows little about, such as those that are not out yet. Every piece of information is taken
// away, one at a time, and the page still has to open with its name, something to press, and no error.
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const path = require('path');
const assert = require('assert');
const mock = require('./mock');
const step = (s) => console.log('ok  ' + s);
const bridge = spawn('node', [path.join(__dirname, '..', 'app', 'service', 'bridge.js')], { env: Object.assign({}, process.env, { SEERR_URL: 'http://localhost:5055', PORT: '5056' }), stdio: 'ignore' });
process.on('exit', () => bridge.kill());

(async () => {
  const browser = await chromium.launch({ args: ['--disable-web-security'] });
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, locale: 'sv-SE', userAgent: mock.TV });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && m.text().startsWith('Soffan:')) errors.push(m.text()); });
  await page.route('https://image.tmdb.org/**', (r) => r.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg"/>' }));
  await page.addInitScript(() => {
    localStorage.setItem('soffan.jellyfin', JSON.stringify({ url: 'http://localhost:8096', token: 'tok', userId: 'u1', userName: 'Testare' }));
    localStorage.setItem('soffan.seerr', JSON.stringify({ url: 'http://localhost:5056', userId: 7, name: 't', token: 'abc' }));
    localStorage.setItem('soffan.music', 'false');
  });
  const shown = (s) => page.evaluate((q) => [...document.querySelectorAll('.screen:not(.hidden) ' + q)].filter((n) => n.offsetWidth > 0).map((n) => n.textContent), s);
  await page.goto(require('url').pathToFileURL(path.join(__dirname, '..', 'app', 'index.html')).href); await page.waitForTimeout(1500);

  // A film as Seerr describes it long before it is out.
  await page.evaluate(() => S.screens.media('movie', 950)); await page.waitForTimeout(900);
  assert.strictEqual(await page.evaluate(() => document.getElementById('toast').textContent), '', 'there is an error on the screen');
  assert.deepStrictEqual(await shown('h1'), ['Inte klar']);
  assert.deepStrictEqual(await shown('.actions .button'), ['+ Önska']);
  assert.deepStrictEqual(await shown('.rating'), []);
  assert.deepStrictEqual(await shown('.more .info-row'), ['Premiär17 december 2027']);
  assert.deepStrictEqual(errors, []);
  await page.screenshot({ path: path.join(__dirname, 'shots', '18-not-out-yet.png') });
  await page.keyboard.press('Escape'); await page.waitForTimeout(300);
  step('a film that is not out yet');

  // A series without seasons, and one where every season is asked for. OK must not open what is behind the page.
  const depth = () => page.evaluate(() => S.app.depth());
  const before = await depth();
  await page.evaluate(() => S.screens.media('tv', 951)); await page.waitForTimeout(900);
  assert.deepStrictEqual(await shown('.actions .button'), ['Inga säsonger än']);
  await page.screenshot({ path: path.join(__dirname, 'shots', '19-no-seasons.png') });
  await page.keyboard.press('Enter'); await page.waitForTimeout(300);
  assert.strictEqual(await depth(), before, 'OK goes back');
  assert.deepStrictEqual(errors, []);
  step('a series without seasons');

  for (const [type, id] of [['movie', 900], ['tv', 500], ['movie', 950], ['tv', 951]]) {
    const result = await page.evaluate(async ([kind, number]) => {
      const full = await S.seerr.details(kind, number);
      const real = { details: S.seerr.details, ratings: S.seerr.ratings, similar: S.seerr.similar, toast: S.app.toast };
      const problems = [];
      const cases = [];
      // Every place in the answer, and the ways it can be empty. Of a list only the first entry is looked into.
      (function walk(value, trail) {
        Object.keys(value).forEach((key) => {
          if (Array.isArray(value) && key !== '0') return;
          const here = trail.concat(key);
          const now = value[key];
          const empty = Array.isArray(now) ? [[]] : now && typeof now === 'object' ? [{}] : typeof now === 'number' ? [0] : typeof now === 'string' ? [''] : [];
          empty.concat(null, undefined).forEach((instead) => { if (!Array.isArray(value) || instead) cases.push([here, instead]); });
          if (now && typeof now === 'object') walk(now, here);
        });
      })(full, []);
      let name = '';
      S.app.toast = (text) => problems.push(name + ': ' + text);
      S.seerr.ratings = () => Promise.resolve({ imdb: 0, critics: 0, audience: 0 });
      S.seerr.similar = () => Promise.resolve([]);
      for (const [trail, instead] of cases) {
        const copy = JSON.parse(JSON.stringify(full));
        let at = copy;
        trail.slice(0, -1).forEach((key) => { at = at[key]; });
        if (instead === undefined) delete at[trail[trail.length - 1]]; else at[trail[trail.length - 1]] = instead;
        name = trail.join('.') + ' = ' + JSON.stringify(instead);
        S.seerr.details = () => Promise.resolve(copy);
        S.screens.media(kind, number);
        const screen = S.app.top();
        await new Promise((done) => setTimeout(done, 12));
        if (!screen.body.querySelector('h1')) problems.push(name + ': the page is empty');
        if (!S.nav.current() || !screen.el.contains(S.nav.current())) problems.push(name + ': nothing to press');
        S.app.pop();
      }
      Object.assign(S.seerr, { details: real.details, ratings: real.ratings, similar: real.similar });
      S.app.toast = real.toast;
      return { count: cases.length, problems };
    }, [type, id]);
    assert.deepStrictEqual(result.problems.concat(errors), []);
    assert(result.count > 20, 'only ' + result.count);
    step(`${type} ${id}: ${result.count} ways to know less`);
  }

  console.log('ALL PASSED');
  bridge.kill(); await browser.close(); mock.close();
})().catch((e) => { console.error('FAIL', e.message); process.exit(1); });
