// Browsing Seerr's lists, requesting from them, and trailers through the bridge with a fake YouTube.
const { chromium } = require('playwright');
const path = require('path');
const assert = require('assert');
const mock = require('./mock');
const bridge = require('child_process').spawn('node', [path.join(__dirname, '..', 'app', 'service', 'bridge.js')], { env: Object.assign({}, process.env, { SEERR_URL: 'http://localhost:5055', PORT: '5056' }), stdio: 'ignore' });
process.on('exit', () => bridge.kill());
const step = (s) => console.log('ok  ' + s);

// Stands in for https://www.youtube.com/iframe_api. The id "blocked0001" may not be embedded.
const FAKE_YOUTUBE = `(function () {
  var calls = window.ytCalls = [];
  window.YT = { Player: function (id, o) {
    var state = -1, time = 30, self = this;
    window.ytOptions = o;
    function to(s) { state = s; o.events.onStateChange({ data: s }); }
    self.playVideo = function () { calls.push('play'); to(1); };
    self.pauseVideo = function () { calls.push('pause'); to(2); };
    self.seekTo = function (t) { time = t; calls.push('seek ' + t); };
    self.getPlayerState = function () { return state; };
    self.getCurrentTime = function () { return time; };
    window.ytEnd = function () { to(0); };
    setTimeout(function () { o.videoId === 'blocked0001' ? o.events.onError({ data: 150 }) : o.events.onReady(); }, 50);
  } };
  window.onYouTubeIframeAPIReady();
})();`;

(async () => {
  const browser = await chromium.launch({ args: ['--disable-web-security'] });
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, locale: 'sv-SE', userAgent: mock.TV });
  const errors = [];
  const watched = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('request', (r) => { const m = r.url().match(/\/trailer\/(.+)$/); if (m) watched.push(m[1]); });
  await page.route('https://image.tmdb.org/**', (r) => r.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="450"><rect width="300" height="450" fill="#2b5d6e"/></svg>' }));
  await page.route('https://www.youtube.com/iframe_api', (r) => r.fulfill({ contentType: 'text/javascript', body: FAKE_YOUTUBE }));
  await page.addInitScript(() => {
    if (window.top !== window) return;
    localStorage.setItem('soffan.jellyfin', JSON.stringify({ url: 'http://localhost:8096', token: 'tok', userId: 'u1', userName: 't' }));
    localStorage.setItem('soffan.seerr', JSON.stringify({ url: 'http://localhost:5056', userId: 7, name: 't', token: 'abc' }));
  });
  const wait = (ms) => page.waitForTimeout(ms || 400);
  const key = async (n, times) => { for (let i = 0; i < (times || 1); i++) { await page.keyboard.press(n); await wait(60); } };
  const focused = () => page.evaluate(() => S.nav.current() && S.nav.current().textContent);
  const shown = (selector) => page.$$eval('.screen:not(.hidden) ' + selector, (n) => n.map((x) => x.textContent));
  const shot = (name) => page.screenshot({ path: path.join(__dirname, 'shots', name + '.png') });
  const focusOn = (selector, text) => page.evaluate(([s, t]) => {
    S.nav.focus([...document.querySelectorAll('.screen:not(.hidden) ' + s)].find((n) => n.textContent.includes(t)));
  }, [selector, text]);

  await page.goto(require('url').pathToFileURL(path.join(__dirname, '..', 'app', 'index.html')).href);
  await wait(1200);
  await key('ArrowUp', 6);
  for (let i = 0; i < 6 && (await focused()) !== 'Upptäck'; i++) await key(i ? 'ArrowRight' : 'ArrowLeft', i ? 1 : 6);
  assert.strictEqual(await focused(), 'Upptäck');
  await key('Enter'); await wait(1000);
  assert.deepStrictEqual(await shown('.row:not(.hidden) h2'), ['Filmgenrer', 'Seriegenrer', 'Trendar just nu', 'Populära filmer', 'Populära serier', 'Kommande filmer', 'Kommande serier', 'Filmer med högst betyg', 'Serier med högst betyg']);
  const top = mock.log.filter((r) => r.path === '/discover/movies' && r.query.includes('sortBy=vote_average')).pop();
  assert(top.query.includes('sortBy=vote_average.desc') && top.query.includes('voteCountGte=1000'), top.query);
  await shot('11-discover');
  step('Discover shows genres and lists');

  assert.strictEqual(await focused(), 'Action');
  await key('Enter'); await wait(700);
  assert.deepStrictEqual(await shown('h1'), ['Filmer: Action']);
  await key('ArrowDown', 12); await wait(600); await key('ArrowDown', 6); await wait(300);
  const cards = await shown('.card-title');
  assert.strictEqual(cards.length, 44, 'three pages without the repeated title, got ' + cards.length);
  assert.strictEqual(new Set(cards).size, 44);
  const pages = mock.log.filter((r) => r.path === '/discover/movies' && r.query.includes('genre=28')).map((r) => r.query.match(/page=(\d)/)[1]);
  assert.deepStrictEqual(pages, ['1', '2', '3']);
  await shot('12-genre');
  step('a genre keeps loading while scrolling, without repeats');

  const title = (await focused()).match(/Action \d+/)[0];
  await key('Enter'); await wait(600);
  assert.strictEqual(await focused(), '+ Önska');
  await key('Enter'); await wait(700);
  const asked = mock.log.filter((r) => r.path === '/request' && r.method === 'POST').pop();
  assert.strictEqual(asked.data.mediaId, 2000 + Number(title.split(' ')[1]));
  await key('Escape'); await wait();
  assert.strictEqual(await page.evaluate(() => S.nav.current().querySelector('.badge').textContent), 'Önskad');
  step('requested from the list, and the card is marked on the way back');
  await key('Escape'); await wait();
  await focusOn('.show-all', 'Visa alla'); await key('Enter'); await wait(700);
  assert.deepStrictEqual(await shown('h1'), ['Trendar just nu']);
  step('a row opens as a full list');
  await key('Escape'); await wait();

  // Trailers: the first may not be embedded, so the teaser is shown instead.
  await page.evaluate(() => S.screens.media('movie', 900)); await wait(800);
  assert.deepStrictEqual(await shown('.actions .button'), ['+ Önska', '▶ Trailer']);
  await shot('13-trailer-button');
  await key('ArrowRight'); await key('Enter'); await wait(1200);
  assert.deepStrictEqual(watched, ['blocked0001', 'teaser00001']);
  const frame = page.frames().find((f) => f.url().includes('/trailer/'));
  const calls = () => frame.evaluate(() => window.ytCalls.splice(0));
  assert.deepStrictEqual(await calls(), ['play']);
  assert.strictEqual(await frame.evaluate(() => window.ytOptions.host), 'https://www.youtube-nocookie.com');
  await key('Enter'); await key('ArrowRight'); await key('ArrowLeft'); await key('Enter'); await wait();
  assert.deepStrictEqual(await calls(), ['pause', 'seek 40', 'seek 30', 'play']);
  step('trailer plays in the app and obeys the remote, a blocked one is skipped');
  await frame.evaluate(() => { document.body.tabIndex = 0; document.body.focus(); window.focus(); }); await wait();
  await key('Escape'); await wait();
  assert(!(await page.$('.trailer')), 'Back must work even if the player takes the focus');
  assert.strictEqual(await focused(), '▶ Trailer');
  step('Back closes the trailer');
  await key('Enter'); await wait(1200);
  await page.frames().find((f) => f.url().includes('/trailer/')).evaluate(() => window.ytEnd()); await wait();
  assert(!(await page.$('.trailer')));
  step('closes by itself at the end');
  await key('Escape'); await wait();

  await page.evaluate(() => S.screens.media('movie', 901)); await wait(900);
  assert((await shown('.actions .button')).includes('▶ Trailer'), 'English trailer not found');
  await key('Escape'); await wait();
  await page.evaluate(() => S.screens.media('movie', 902)); await wait(900);
  assert(!(await shown('.actions .button')).includes('▶ Trailer'));
  step('falls back to an English trailer; no button when there is none');

  // Where to stream or buy, in the country of the TV or the one chosen in Seerr.
  const box = async (type, id) => { await page.evaluate(([t, i]) => S.screens.media(t, i), [type, id]); await wait(900); return shown('.where'); };
  const services = () => shown('.service');
  assert.deepStrictEqual(await shown('.where'), [], 'nothing is said when Seerr does not know');
  await key('Escape');
  const text = (await box('movie', 900))[0];
  assert(text.startsWith('Streama eller köp · SverigeStreama') && text.includes('Köp (7)') && text.endsWith('Uppgifter från JustWatch'), text);
  assert.deepStrictEqual(await services(), ['Strömmen', 'Kanalen med ett riktigt långt namn', 'Butik A', 'Butik B', 'Butik C', 'Butik D', 'Butik E', 'Butik F']);
  await shot('14-where');
  const meta = async () => (await shown('.meta'))[0].replace(/\s+/g, ' ');
  const facts = () => shown('.more .info-row');
  assert.strictEqual(await meta(), '2025 · Film · 2 h 3 min · Drama, Rymd');
  const ratings = () => page.evaluate(() => [...document.querySelectorAll('.screen:not(.hidden) .rating')].map((n) => ((n.querySelector('.icon') || { getAttribute: () => '' }).getAttribute('class').replace('icon icon-', '') + ' ' + n.textContent).trim()));
  assert.deepStrictEqual(await ratings(), ['star 6.8TMDB', 'IMDb7.4', 'tomato 93 %Rotten Tomatoes', 'popcorn 88 %Publiken']);
  assert.strictEqual(await page.evaluate(() => new Set([...document.querySelectorAll('.screen:not(.hidden) .rating')].map((n) => n.getBoundingClientRect().top)).size), 1, 'the ratings are on one line');
  assert.strictEqual(await page.evaluate(() => document.querySelectorAll('.screen:not(.hidden) .more .info-row > .icon').length), 9, 'every fact has an icon');
  assert.deepStrictEqual(await shown('.tagline'), ['Den kommer närmare.']);
  assert.deepStrictEqual((await facts()).map((f) => f.replace(/\s/g, ' ')), ['RegiRut Regissör', 'MedverkandeAda Påhittad, Bo Påhittad, Cia Påhittad, Dan Påhittad, Eva Påhittad, Finn Påhittad', 'Premiär5 april 2025',
    'BolagBolaget', 'LandSverige, Danmark', 'OriginaltitelThe Comet', 'Åldersgräns11', 'Ingår iHimlen-samlingen', 'Budget12 000 000 US$']);
  assert.deepStrictEqual(await shown('.row h2'), ['Mer i samma stil']);
  assert(await page.evaluate(() => { const on = (s) => document.querySelector('.screen:not(.hidden) ' + s).getBoundingClientRect(); return on('.row').top >= on('.where').bottom; }), 'the row is below the box');
  const clash = () => page.evaluate(() => {
    const own = document.querySelector('.screen:not(.hidden) .where').getBoundingClientRect();
    return [...document.querySelectorAll('.screen:not(.hidden) .body > :not(.where):not(.row), .screen:not(.hidden) .actions .button, .screen:not(.hidden) .info-text')].filter((n) => n.getBoundingClientRect().right > own.left).map((n) => n.className);
  });
  assert.deepStrictEqual(await clash(), [], 'nothing is hidden by the box');
  // Another title from the row, and back to where the user was.
  await key('ArrowDown'); await wait();
  assert((await focused()).includes('Saltvind'), await focused()); await shot('16-similar');
  await key('Enter'); await wait(900);
  assert.deepStrictEqual(await shown('h1'), ['Saltvind']);
  assert.deepStrictEqual(await shown('.row:not(.hidden)'), [], 'no row when Seerr has nothing');
  assert.deepStrictEqual(await facts(), ['Premiär1 mars 2025']);
  await key('Escape'); await wait();
  assert((await focused()).includes('Saltvind'));
  await focusOn('.button', '+ Önska'); await key('Enter'); await wait(900);
  assert.strictEqual((await shown('.where')).length, 1, 'there is one box also after a request');
  await key('Escape');
  assert((await box('movie', 901))[0].includes('Inget ställe som vi känner till'), 'another country is not shown instead');
  assert((await ratings()).includes('splat 35 %Rotten Tomatoes'), (await ratings()).join()); await shot('17-rotten');
  await key('Escape');
  await box('tv', 500); assert.deepStrictEqual(await services(), ['Strömmen']); assert.deepStrictEqual(await clash(), []);
  await shot('15-where-series');
  assert((await meta()).startsWith('2021–2023 · Serie'), await meta()); assert((await ratings()).includes('tomato 81 %Rotten Tomatoes'));
  assert.deepStrictEqual(await facts(), ['Skapad avUlla Upphov', 'Nästa avsnittS4:A1 · 3 februari 2027', 'KanalKanal Ett', 'Åldersgräns15']);
  assert.strictEqual(mock.log.filter((r) => r.path === '/auth/me').length, 1, 'the country is asked for once');
  mock.options.region = 'US';
  await page.reload(); await wait(1200);
  assert((await box('movie', 900))[0].includes('USA')); assert.deepStrictEqual(await services(), ['Stars']);
  assert((await facts()).includes('ÅldersgränsPG-13'));
  step('tells where a title can be streamed or bought, in the right country');

  assert.deepStrictEqual(errors, []);
  console.log('ALL PASSED');
  bridge.kill(); await browser.close(); mock.close();
})().catch((e) => { console.error('FAIL', e.message); process.exit(1); });
