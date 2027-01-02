// Drives the app with remote-control key presses only.
const { chromium } = require('playwright');
const path = require('path');
const assert = require('assert');
const mock = require('./mock');
const bridge = require('child_process').spawn('node', [path.join(__dirname, '..', 'app', 'service', 'bridge.js')], { env: Object.assign({}, process.env, { SEERR_URL: 'http://localhost:5055', PORT: '5056' }), stdio: 'inherit' });
process.on('exit', () => bridge.kill());

const APP = require('url').pathToFileURL(path.join(__dirname, '..', 'app', 'index.html')).href;
const SHOTS = path.join(__dirname, 'shots');

(async () => {
  const browser = await chromium.launch({ args: ['--disable-web-security', '--autoplay-policy=no-user-gesture-required'] });
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, locale: 'sv-SE', userAgent: mock.TV });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  await page.route('https://image.tmdb.org/**', (route) => route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="450"><rect width="300" height="450" fill="#2b5d6e"/><circle cx="150" cy="190" r="80" fill="#e0a458"/></svg>' }));

  const wait = (ms) => page.waitForTimeout(ms || 350);
  const key = async (name, times) => { for (let i = 0; i < (times || 1); i++) { await page.keyboard.press(name); await wait(120); } };
  const focused = () => page.evaluate(() => S.nav.current() && S.nav.current().textContent);
  const go = async (text) => { // move focus with arrows until the label matches
    for (const dir of ['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowRight', 'ArrowLeft', 'ArrowUp', 'ArrowRight', 'ArrowLeft']) {
      for (let i = 0; i < 14; i++) {
        if (((await focused()) || '').includes(text)) return;
        await page.evaluate(() => { window.before = S.nav.current(); });
        await key(dir);
        if (await page.evaluate(() => window.before === S.nav.current())) break; // at the edge
      }
    }
    throw new Error('Could not reach "' + text + '", focus is on: ' + (await focused()));
  };
  const type = async (text) => { await key('Enter'); await page.keyboard.type(text); await key('Enter'); };
  const shot = (name) => page.screenshot({ path: path.join(SHOTS, name + '.png') });
  const step = (s) => console.log('ok  ' + s);

  await page.goto(APP);
  await wait();
  await type('localhost:8096');
  await go('Användarnamn'); await type('testare');
  await go('Lösenord'); await type('fel');
  await go('Logga in med lösenord'); await key('Enter'); await wait();
  assert((await page.textContent('#toast')).length > 0);
  step('wrong password shows an error');
  await go('Lösenord'); await key('Enter'); await page.keyboard.press('Control+A'); await page.keyboard.type('hemligt'); await key('Enter');
  await go('Logga in med lösenord'); await key('Enter'); await wait(600);
  assert((await page.textContent('h1')).includes('Koppla Seerr'));
  step('Jellyfin sign-in');

  // Direct to Seerr: a desktop Chromium drops the cookie for a file:// app, and the app must say so.
  await go('Seerrs adress'); await type('localhost:5055');
  await go('Lösenord i Jellyfin'); await type('hemligt');
  await go('Koppla med lösenord'); await key('Enter'); await wait(1200);
  assert((await page.textContent('#toast')).includes('bryggan'));
  step('direct Seerr login without cookies points to the bridge');
  await go('Seerrs adress'); await key('Enter'); await page.keyboard.press('Control+A'); await page.keyboard.type('localhost:5056'); await key('Enter');
  await go('Koppla med lösenord'); await key('Enter'); await wait(1500);
  const stored = await page.evaluate(() => JSON.stringify(localStorage));
  assert(!stored.includes('hemligt'), 'password must not be stored');
  assert(stored.includes('soffan.seerr'), 'Seerr not connected: ' + (await page.textContent('#toast')));
  step('Seerr sign-in through the bridge; no password stored');

  await page.evaluate(() => document.getElementById('toast').classList.add('hidden'));
  await shot('1-home');
  const rows = await page.$$eval('.row:not(.hidden) h2', (h) => h.map((x) => x.textContent));
  assert(rows.includes('Fortsätt titta') && rows.includes('Trendar just nu') && rows.some((r) => r.startsWith('Senast tillagt')), rows.join());
  step('home mixes library and discovery rows: ' + rows.join(', '));

  // resume a movie
  await go('Nordljuset'); await key('Enter'); await wait(600);
  await shot('2-detail');
  assert((await focused()).includes('Fortsätt från'));
  await key('Enter'); await wait(1500);
  await shot('3-player');
  assert((await page.textContent('.subtitle')).includes('svensk undertext'));
  let t = await page.evaluate(() => document.querySelector('video').currentTime);
  assert(t > 3, 'resume position not used: ' + t);
  assert(!(await page.isVisible('.osd:not(.hidden)')), 'the controls must wait for a key press');
  step('playback resumes and shows subtitles, without controls in the way');
  await key('Enter'); await wait();
  assert(await page.evaluate(() => document.querySelector('video').paused));
  await key('Enter');
  await key('ArrowRight'); await wait();
  step('pause, play and seek');
  assert(await page.isVisible('.osd:not(.hidden)') && (await page.textContent('.osd-time')) !== '');
  await key('ArrowDown'); await key('ArrowRight', 2);
  assert.strictEqual(await focused(), 'Undertexter');
  await key('Enter'); await wait();
  await shot('4-menu');
  await go('Engelska - PGS'); await key('Enter'); await wait(1200);
  assert.strictEqual(await focused(), 'Undertexter');
  let info = mock.log.filter((r) => r.path.endsWith('PlaybackInfo')).pop();
  assert(info.data.EnableDirectPlay === false && info.data.SubtitleStreamIndex === 4);
  assert(info.data.AllowAudioStreamCopy === true, 'only a file the TV has refused is re-encoded in full');
  step('image subtitles are requested burned in');
  await key('ArrowRight'); await key('Enter'); await wait(700);
  const lines = await page.$$eval('.info-row', (r) => r.map((x) => [...x.children].map((c) => c.textContent)));
  const line = (label) => (lines.find((l) => l[0] === label) || [])[1];
  assert.strictEqual(line('Uppspelning'), 'Jellyfin konverterar filen');
  assert.strictEqual(line('Orsak'), 'ljudformatet, undertexten');
  assert.strictEqual(line('Konverteras till'), 'H.264 · 1920 × 800 · AAC · 8,2 Mbit/s');
  assert.strictEqual(line('Bild'), 'HEVC Main 10 · 3840 × 1600 · 23,976 bilder/s · 10 bitar · HDR10 · 23,5 Mbit/s');
  assert.strictEqual(line('Undertext'), 'Engelska - PGS');
  await shot('14-info');
  step('information about the playback');
  // Whatever is pressed closes it, and does nothing else.
  const infoShows = () => page.isVisible('.info:not(.hidden)');
  assert((await page.textContent('.info')).includes('valfri knapp'));
  const going = () => page.evaluate(() => [document.querySelector('video').paused, S.nav.current().textContent].join());
  const before = await going();
  for (const pressed of ['ArrowLeft', 'ArrowDown', 'Enter', ' ', 'Escape']) {
    if (!(await infoShows())) { await key('Enter'); await wait(); }
    assert(await infoShows(), 'opens again after ' + pressed);
    await key(pressed);
    assert(!(await infoShows()), pressed + ' closes the information');
    assert.strictEqual(await going(), before, pressed + ' does nothing else');
  }
  assert(await page.isVisible('.osd:not(.hidden)'));
  await key('Escape'); assert(!(await page.isVisible('.osd:not(.hidden)')) && await page.isVisible('.player'));
  await key('Escape'); await wait(600);
  assert(mock.log.some((r) => r.path === '/Sessions/Playing/Stopped'));
  assert(await page.evaluate(() => !document.querySelector('video') && !document.body.classList.contains('playing')));
  step('back stops playback and reports the position');
  await key('Escape'); await wait();

  // series and season request
  await go('Stationen'); await key('Enter'); await wait(700);
  await go('Visa hela serien'); await key('Enter'); await wait(700);
  if (!(await page.$('.episode'))) throw new Error('no episodes');
  await shot('5-series');
  await go('Önska fler säsonger'); await key('Enter'); await wait(700);
  assert((await page.textContent('.screen:not(.hidden) .seasons')).includes('Säsong 1 (3 avsnitt) — tillgänglig'));
  await go('Säsong 3'); await key('Enter');
  await shot('6-seasons');
  await go('Öppna i biblioteket'); await key('ArrowRight');
  assert((await focused()).includes('Önska 1 vald säsong'), await focused());
  await key('Enter'); await wait(900);
  let req = mock.log.filter((r) => r.path === '/request' && r.method === 'POST').pop();
  assert.deepStrictEqual(req.data, { mediaType: 'tv', mediaId: 500, seasons: [3] });
  assert((await page.textContent('.screen:not(.hidden) .seasons')).includes('Säsong 3 (8 avsnitt) — redan önskad'));
  step('requests only the chosen season');
  await key('Escape', 3); await wait();

  // search and movie request
  await go('Sök'); await key('Enter'); await wait();
  await type("o'm"); await wait(600);
  assert(mock.log.some((r) => r.path === '/search' && r.query.includes('query=o%27m')));
  await key('Escape'); await wait();
  await go('Sök'); await key('Enter'); await wait();
  await type('nord'); await wait(900);
  const titles = await page.$$eval('.screen:not(.hidden) .row', (r) => r.map((x) => [x.querySelector('h2').textContent, [...x.querySelectorAll('.card-title')].map((c) => c.textContent)]));
  assert.deepStrictEqual(titles[0], ['I biblioteket', ['Nordljuset']]);
  assert(!titles[1][1].includes('Nordljuset'), 'owned title listed twice');
  await shot('7-search');
  step('search covers both and removes duplicates');
  await go('Kometen'); await key('Enter'); await wait(700);
  await go('+ Önska'); await key('Enter'); await wait(900);
  req = mock.log.filter((r) => r.path === '/request' && r.method === 'POST').pop();
  assert.deepStrictEqual(req.data, { mediaType: 'movie', mediaId: 900 });
  step('movie request');
  await key('Escape', 2); await wait();
  await go('Mina önskemål'); await key('Enter'); await wait(900);
  assert.strictEqual(await page.$$eval('.screen:not(.hidden) .card', (c) => c.length), 2);
  await shot('8-requests');
  step('my requests');
  await key('Escape'); await wait();

  // library, settings, restart
  await go('Filmer'); await key('Enter'); await wait(700);
  await key('ArrowRight', 3); await key('ArrowDown');
  assert(await page.evaluate(() => S.nav.current().classList.contains('card')));
  await shot('9-library');
  await key('Escape'); await wait();
  await page.reload(); await wait(900);
  assert(await page.$('.topbar'));
  step('stays signed in after restart');

  const unexpected = errors.filter((e) => !/status of (401|403|404)|WEBAPIS|ERR_FILE_NOT_FOUND/.test(e));
  assert.deepStrictEqual(unexpected, []);
  console.log('ALL PASSED');
  bridge.kill();
  await browser.close(); mock.close();
})().catch((e) => { console.error('FAIL', e.message); process.exit(1); });
