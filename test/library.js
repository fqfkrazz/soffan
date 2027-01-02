// What is told about a title in the library: from Jellyfin at once, and from Seerr when it has answered.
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
  const errors = [];

  async function open(withSeerr) {
    const context = await browser.newContext({ viewport: { width: 1920, height: 1080 }, locale: 'sv-SE', userAgent: mock.TV });
    const page = await context.newPage();
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error' && m.text().startsWith('Soffan:')) errors.push(m.text()); });
    await page.route('https://image.tmdb.org/**', (r) => r.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg"/>' }));
    await page.addInitScript((seerr) => {
      localStorage.setItem('soffan.jellyfin', JSON.stringify({ url: 'http://localhost:8096', token: 'tok', userId: 'u1', userName: 'Testare' }));
      if (seerr) localStorage.setItem('soffan.seerr', JSON.stringify({ url: 'http://localhost:5056', userId: 7, name: 't', token: 'abc' }));
      localStorage.setItem('soffan.music', 'false');
    }, withSeerr);
    await page.goto(require('url').pathToFileURL(path.join(__dirname, '..', 'app', 'index.html')).href);
    await page.waitForTimeout(1300);
    const wait = (ms) => page.waitForTimeout(ms || 300);
    const shown = (s) => page.evaluate((q) => [...document.querySelectorAll('.screen:not(.hidden) ' + q)].filter((n) => n.offsetWidth > 0).map((n) => n.textContent.replace(/\s+/g, ' ')), s);
    return {
      page, wait, shown,
      item: async (id) => { await page.evaluate((i) => S.screens.item(i), id); await wait(800); },
      key: async (name, times) => { for (let i = 0; i < (times || 1); i++) await page.keyboard.press(name); await wait(); },
      focused: () => page.evaluate(() => S.nav.current().textContent),
      focusOn: (text) => page.evaluate((x) => S.nav.focus([...document.querySelectorAll('.screen:not(.hidden) .button')].find((n) => n.textContent.includes(x))), text),
      shot: (name) => page.screenshot({ path: path.join(__dirname, 'shots', 'library-' + name + '.png') })
    };
  }
  const asked = (p) => mock.log.filter((r) => r.server === 'seerr' && r.path === p).length;

  // ---------- with Seerr ----------
  let d = await open(true);
  await d.item('m0');
  assert(/^2010 · 1 h 40 min · Drama, Äventyr · Slutar/.test((await d.shown('.meta'))[0]), (await d.shown('.meta'))[0]);
  assert.deepStrictEqual(await d.shown('.tagline'), ['När mörkret ljusnar.']);
  assert.deepStrictEqual(await d.shown('.rating'), ['6.8TMDB', 'IMDb7.9', '93 %Rotten Tomatoes'], 'Jellyfin fills in what Seerr does not know');
  assert.deepStrictEqual(await d.shown('.more .info-row'), ['RegiRut Regissör', 'MedverkandeAda Påhittad, Bo Påhittad', 'Premiär1 mars 2025', 'BolagBolaget', 'LandSweden', 'OriginaltitelAurora', 'Åldersgräns11']);
  assert.deepStrictEqual(await d.shown('.row h2'), ['Mer i samma stil']);
  assert.deepStrictEqual(await d.shown('.row .card-title'), ['Kometen', 'Saltvind']);
  assert((await d.focused()).startsWith('▶ Fortsätt'), await d.focused());
  await d.shot('1-film');
  await d.key('ArrowDown');
  assert((await d.focused()).includes('Kometen'), await d.focused());
  await d.key('ArrowUp');
  // A button that makes the page again does not ask for everything again.
  const before = asked('/movie/100');
  await d.focusOn('Markera som sedd'); await d.key('Enter'); await d.wait(600);
  assert.strictEqual(await d.focused(), 'Markera som osedd');
  assert.deepStrictEqual([await d.shown('.rating'), (await d.shown('.more .info-row')).length, (await d.shown('.row')).length], [['6.8TMDB', 'IMDb7.9', '93 %Rotten Tomatoes'], 7, 1]);
  assert.strictEqual(asked('/movie/100'), before, 'Seerr is asked once');
  await d.focusOn('Markera som osedd'); await d.key('Enter'); await d.wait(600);
  await d.key('Escape');
  step('a film, with ratings, facts and titles like it');

  await d.item('s1');
  assert.strictEqual((await d.shown('.meta'))[0], '2021–2023');
  assert.deepStrictEqual(await d.shown('.rating'), ['8.1', '81 %Rotten Tomatoes']);
  assert.deepStrictEqual(await d.shown('.tab'), ['Om serien', 'Säsong 1']);
  const chosen = () => d.shown('.tab.set');
  assert.deepStrictEqual(await chosen(), ['Säsong 1'], 'the episodes come first');
  assert.strictEqual((await d.shown('.episode')).length, 3);
  assert.deepStrictEqual(await d.shown('.more, .row'), []);
  await d.shot('2-series');
  const actions = await d.focused();
  await d.key('ArrowDown');
  assert.strictEqual(await d.focused(), 'Om serien');
  await d.key('Enter'); await d.wait(600);
  assert.deepStrictEqual(await chosen(), ['Om serien']);
  assert.deepStrictEqual(await d.shown('.episode'), []);
  assert.deepStrictEqual(await d.shown('.tagline'), ['Sista tåget har gått.']);
  assert.deepStrictEqual(await d.shown('.more .info-row'), ['Skapad avUlla Upphov', 'MedverkandeCia Påhittad', 'Nästa avsnittS4:A1 · 3 februari 2027', 'KanalKanal Ett', 'Åldersgräns15']);
  assert.deepStrictEqual(await d.shown('.row .card-title'), ['Röda cykeln', 'Ön', 'Kartritaren', 'Midsommarnatt'], 'from Jellyfin, as Seerr has none');
  await d.shot('3-about');
  // To another title and back, and the tab is still open.
  await d.key('ArrowDown');
  assert((await d.focused()).includes('Röda cykeln'), await d.focused());
  await d.key('Enter'); await d.wait(700);
  assert.deepStrictEqual(await d.shown('h1'), ['Röda cykeln']);
  await d.key('Escape');
  assert.deepStrictEqual(await chosen(), ['Om serien']);
  await d.focusOn('+ Min lista'); await d.key('Enter'); await d.wait(600);
  assert.deepStrictEqual([await d.focused(), await chosen(), (await d.shown('.more .info-row')).length], ['✓ I min lista', ['Om serien'], 5]);
  await d.focusOn('Säsong 1'); await d.key('Enter'); await d.wait(500);
  assert.strictEqual((await d.shown('.episode')).length, 3);
  assert.deepStrictEqual(await d.shown('.more, .row'), []);
  await d.key('ArrowDown');
  assert((await d.focused()).includes('Avsnitt 1'), await d.focused());
  await d.key('Escape');
  assert(actions);
  step('a series, with the episodes first and the rest in a tab');

  await d.item('e1');
  assert((await d.shown('.meta'))[0].includes('★ 7.7'), (await d.shown('.meta'))[0]);
  assert.deepStrictEqual(await d.shown('.more .info-row'), ['RegiUlla Upphov', 'MedverkandeDan Påhittad', 'Premiär8 januari 2021']);
  await d.key('Escape');
  step('an episode');
  await d.page.context().close();

  // ---------- without Seerr ----------
  d = await open(false);
  const calls = mock.log.filter((r) => r.server === 'seerr').length;
  await d.item('m0');
  assert.deepStrictEqual(await d.shown('.rating'), ['7.2', '93 %Rotten Tomatoes']);
  assert.deepStrictEqual(await d.shown('.more .info-row'), ['RegiRut Regissör', 'MedverkandeAda Påhittad, Bo Påhittad', 'Premiär12 februari 2010', 'BolagBolaget', 'LandSweden', 'OriginaltitelAurora', 'Åldersgräns11']);
  assert.deepStrictEqual(await d.shown('.row .card-title'), ['Röda cykeln', 'Ön', 'Kartritaren', 'Midsommarnatt']);
  await d.key('Escape');
  await d.item('s1');
  await d.focusOn('Om serien'); await d.key('Enter'); await d.wait(500);
  assert.deepStrictEqual(await d.shown('.more .info-row'), ['MedverkandeCia Påhittad', 'KanalKanal Ett', 'Åldersgräns15']);
  assert.strictEqual(mock.log.filter((r) => r.server === 'seerr').length, calls);

  // With nothing to press below a long text, Down goes on to the end of it and Up comes back.
  await d.page.evaluate(() => {
    document.querySelector('.screen:not(.hidden) .row').remove();
    for (let i = 0; i < 20; i++) document.querySelector('.screen:not(.hidden) .more').appendChild(S.el('div', { class: 'info-row', text: 'Rad ' + i }));
  });
  const at = () => d.page.evaluate(() => { const b = S.app.top().body; const f = S.nav.current().getBoundingClientRect(); return { top: b.scrollTop, left: b.scrollHeight - b.clientHeight - b.scrollTop, seen: f.top >= 0 && f.bottom <= 1080 }; });
  await d.key('ArrowDown', 12);
  let now = await at();
  assert(now.top > 250 && now.seen, JSON.stringify(now));
  await d.shot('4-read-on');
  await d.key('ArrowUp', 3);
  now = await at();
  assert.strictEqual(now.top, 0);
  await d.key('Escape');
  step('without Seerr, and reading on below the last button');

  // Jellyfin does not always know everything either. Each piece is taken away, one at a time.
  for (const id of ['m0', 's1', 'e1']) {
    const result = await d.page.evaluate(async (number) => {
      const full = await S.jf.item(number);
      const real = S.jf.item;
      const toast = S.app.toast;
      const problems = [];
      let name = '';
      let count = 0;
      S.app.toast = (text) => problems.push(name + ': ' + text);
      for (const key of ['ProductionYear', 'CommunityRating', 'CriticRating', 'Genres', 'Taglines', 'People', 'Studios', 'OfficialRating', 'PremiereDate', 'EndDate', 'Status', 'ProductionLocations', 'OriginalTitle', 'ProviderIds', 'Overview', 'UserData', 'ImageTags', 'BackdropImageTags', 'RunTimeTicks', 'RemoteTrailers']) {
        for (const instead of [undefined, null].concat(Array.isArray(full[key]) ? [[], [{}]] : [0, ''])) {
          if (key === 'ProductionLocations' && Array.isArray(instead) && instead.length) continue; // they are words
          const copy = Object.assign({}, full);
          if (instead === undefined) delete copy[key]; else copy[key] = instead;
          name = number + ' ' + key + ' = ' + JSON.stringify(instead);
          S.jf.item = () => Promise.resolve(copy);
          S.screens.item(number);
          const screen = S.app.top();
          await new Promise((done) => setTimeout(done, 25));
          if (!screen.body.querySelector('h1')) problems.push(name + ': the page is empty');
          if (!S.nav.current() || !screen.el.contains(S.nav.current())) problems.push(name + ': nothing to press');
          if (/undefined|null|NaN/.test(screen.body.textContent)) problems.push(name + ': ' + /.{0,20}(undefined|null|NaN)/.exec(screen.body.textContent)[0]);
          S.app.pop();
          count += 1;
        }
      }
      S.jf.item = real;
      S.app.toast = toast;
      return { count, problems };
    }, id);
    assert.deepStrictEqual(result.problems, []);
    step(id + ': ' + result.count + ' ways to know less');
  }

  assert.deepStrictEqual(errors, []);
  console.log('ALL PASSED');
  bridge.kill(); await browser.close(); mock.close();
})().catch((e) => { console.error('FAIL', e.message); process.exit(1); });
