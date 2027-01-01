// The user's own order on the home page and in the menu, and what hides in the app: the game and the anthem.
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const path = require('path');
const assert = require('assert');
const mock = require('./mock');
const step = (s) => console.log('ok  ' + s);
const bridge = spawn('node', [path.join(__dirname, '..', 'app', 'service', 'bridge.js')], { env: Object.assign({}, process.env, { SEERR_URL: 'http://localhost:5055', PORT: '5056' }), stdio: 'ignore' });
process.on('exit', () => bridge.kill());

(async () => {
  const browser = await chromium.launch({ args: ['--disable-web-security', '--autoplay-policy=no-user-gesture-required'] });
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, locale: 'sv-SE', userAgent: mock.TV });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route('https://image.tmdb.org/**', (r) => r.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg"/>' }));
  await page.addInitScript(() => {
    localStorage.setItem('soffan.jellyfin', JSON.stringify({ url: 'http://localhost:8096', token: 'tok', userId: 'u1', userName: 'Testare' }));
    if (!sessionStorage.getItem('noSeerr')) localStorage.setItem('soffan.seerr', JSON.stringify({ url: 'http://localhost:5056', userId: 7, name: 't', token: 'abc' }));
    else localStorage.removeItem('soffan.seerr');
    // The tones of the game, and everything that plays a file.
    window.tones = [];
    const stop = OscillatorNode.prototype.stop;
    OscillatorNode.prototype.stop = function (at) { window.tones.push(this.frequency.value); return stop.call(this, at); };
    window.music = [];
    const Real = window.Audio;
    window.Audio = function (file) { const audio = new Real(window.noMusic ? 'sound/missing.mp3' : file); window.music.push(audio); return audio; };
  });
  const wait = (ms) => page.waitForTimeout(ms || 400);
  const key = async (n, times) => { for (let i = 0; i < (times || 1); i++) { await page.keyboard.press(n); await wait(80); } };
  const press = async (text) => { await page.evaluate((t) => S.nav.focus([...document.querySelectorAll('.focusable')].find((n) => n.offsetWidth > 0 && n.textContent.includes(t))), text); await key('Enter'); await wait(500); };
  const open = async () => { await page.goto(require('url').pathToFileURL(path.join(__dirname, '..', 'app', 'index.html')).href); await wait(1800); };
  const shot = (name) => page.screenshot({ path: path.join(__dirname, 'shots', name + '.png') });
  const rows = () => page.$$eval('.with-bar .row h2', (n) => n.map((x) => x.textContent));
  const menu = () => page.$$eval('.nav-item', (n) => n.map((x) => x.textContent));
  const entries = () => page.$$eval('.screen:not(.hidden) .button', (n) => n.map((x) => x.textContent.replace('↕  ', '')));
  const focused = () => page.evaluate(() => S.nav.current().textContent);
  const depth = () => page.evaluate(() => S.app.depth());

  await open();
  const first = ['Fortsätt titta', 'Nästa avsnitt', 'Önskat och klart att se', 'Min lista', 'Senast tillagt i Filmer', 'Senast tillagt i Serier', 'Trendar just nu', 'Populära filmer', 'Populära serier', 'Kommande filmer'];
  assert.deepStrictEqual(await rows(), first);
  assert.deepStrictEqual(await menu(), ['Sök', 'Upptäck', 'Filmer', 'Serier', 'Mina önskemål', 'Inställningar']);
  step('everything is where it used to be from the start');

  await press('Inställningar'); await shot('80-settings');
  await press('Ordna startsidan');
  assert.deepStrictEqual(await entries(), first.concat('Återställ'));
  await page.evaluate(() => S.nav.focus([...document.querySelectorAll('.button')].find((b) => b.textContent.includes('Min lista'))));
  await key('Enter'); await key('ArrowUp', 5); await shot('81-arrange');
  assert(await page.evaluate(() => S.nav.current().classList.contains('held')));
  await key('Enter');
  assert(!(await page.evaluate(() => S.nav.current().classList.contains('held'))));
  await key('ArrowDown'); // moves the focus again, not the row
  assert.strictEqual(await focused(), '↕  Fortsätt titta');
  await page.evaluate(() => S.nav.focus([...document.querySelectorAll('.button')].find((b) => b.textContent.includes('Trendar'))));
  await key('Enter'); await key('ArrowDown', 9); await key('Escape'); // Back puts it down and stays
  assert.strictEqual(await depth(), 3);
  const mine = ['Min lista'].concat(first.filter((r) => r !== 'Min lista' && r !== 'Trendar just nu'), 'Trendar just nu');
  assert.deepStrictEqual((await entries()).slice(0, -1), mine);
  await key('Escape');
  assert.strictEqual(await focused(), 'Ordna startsidan');
  await press('Ordna menyn');
  await key('Enter'); await key('ArrowDown', 5); await key('Enter'); await key('Escape', 2); await wait(1500);
  assert.strictEqual(await depth(), 1);
  assert.deepStrictEqual(await rows(), mine);
  assert.deepStrictEqual(await menu(), ['Upptäck', 'Filmer', 'Serier', 'Mina önskemål', 'Inställningar', 'Sök']);
  await open();
  assert.deepStrictEqual(await rows(), mine);
  assert.strictEqual(await page.evaluate(() => S.nav.current().closest('.row').querySelector('h2').textContent), 'Fortsätt titta', 'the focus starts in the first row that has something');
  step('rows and buttons stay where the user puts them');

  // What is new later on comes after its neighbour. What is gone leaves no hole.
  await page.evaluate(() => { const o = S.storage.get('order.home'); S.storage.set('order.home', o.filter((id) => id !== 'latest.ls' && id !== 'resume').concat('gone')); sessionStorage.setItem('noSeerr', '1'); });
  await open();
  assert.deepStrictEqual(await rows(), ['Fortsätt titta', 'Min lista', 'Nästa avsnitt', 'Senast tillagt i Filmer', 'Senast tillagt i Serier']);
  assert.deepStrictEqual(await menu(), ['Filmer', 'Serier', 'Inställningar', 'Sök']);
  await page.evaluate(() => sessionStorage.removeItem('noSeerr'));
  await open();
  await press('Inställningar'); await press('Ordna startsidan'); await press('Återställ');
  assert.deepStrictEqual((await entries()).slice(0, -1), first);
  await key('Escape'); await press('Ordna menyn'); await press('Återställ'); await key('Escape', 2); await wait(1500);
  assert.deepStrictEqual([await rows(), (await menu())[0]], [first, 'Sök']);
  step('new libraries find their place, and everything can be put back');

  // The game, and the three ways to it.
  const inGame = () => page.evaluate(() => !!S.app.top().state);
  for (const k of ['ArrowUp', 'ArrowUp', 'ArrowDown', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ArrowLeft']) await key(k);
  assert(!(await inGame()));
  await key('ArrowRight');
  assert(await inGame(), 'the arrows in the right order should open it');
  await wait(300); await shot('82-game-start');
  await page.evaluate(() => { window.real = Math.random; Math.random = () => 0.5; }); // white ones, straight above the sofa
  await key('Enter');
  await page.waitForFunction(() => S.app.top().state.score >= 2, null, { timeout: 12000 });
  await shot('83-game');
  assert((await page.textContent('.game-line')).includes('♥ ♥ ♥'));
  assert(await page.evaluate(() => window.tones.length) >= 2, 'a sound for each one caught');
  await key('ArrowLeft', 7); await wait(300);
  assert(await page.evaluate(() => S.app.top().state.x < 300), 'the sofa follows the arrows');
  await page.waitForFunction(() => S.app.top().state.lives === 0, null, { timeout: 15000 });
  const points = await page.evaluate(() => S.app.top().state.score);
  assert.strictEqual(await page.evaluate(() => S.storage.get('popcorn')), points);
  assert((await page.textContent('.game-text')).includes('Nytt rekord!'));
  await shot('84-game-over');
  // Gold is worth five, and a burnt one costs a life when it is caught and nothing when it is not.
  const drop = (kind, x) => page.evaluate(([kind, x]) => { const s = S.app.top().state; s.things = [{ kind, x: s.x + x, y: 900, speed: 900, turn: 0, spin: 0 }]; return new Promise((r) => { setTimeout(() => r([s.score, s.lives]), 400); }); }, [kind, x]);
  await key('Enter');
  assert.deepStrictEqual(await drop('gold', 0), [5, 3]);
  assert.deepStrictEqual(await drop('burnt', 400), [5, 3]);
  assert.deepStrictEqual(await drop('burnt', 0), [5, 2]);
  assert.deepStrictEqual(await drop('gold', 500), [5, 2]);
  assert.deepStrictEqual(await drop('white', 500), [5, 1]);
  await page.evaluate(() => { Math.random = window.real; });
  await key('Escape');
  assert.strictEqual(await depth(), 1);
  await press('Sök'); await key('Enter'); await page.keyboard.type('Popcorn'); await key('Enter'); await wait(500);
  assert(await inGame(), 'the word should open it');
  await key('Escape');
  assert((await page.textContent('.screen:not(.hidden)')).includes('I biblioteket') || await depth() === 2, 'the search is still there');
  await key('Escape'); await wait();
  step('the game can be found in the remote and in the search, and can be played');

  // The last one that was made. at is where it is, in seconds.
  const heard = () => page.evaluate(() => { const a = window.music[window.music.length - 1]; return { file: (a.getAttribute('src') || ''), paused: a.paused, loop: a.loop, volume: a.volume, at: a.currentTime, length: a.duration, count: window.music.length }; });
  await press('Inställningar'); await press('Om Soffan');
  const begun = (await heard()).volume;
  await wait(1700);
  let now = await heard();
  assert(now.file === 'sound/anthem.mp3' && !now.paused && now.loop && now.at > 0.5, JSON.stringify(now));
  assert(begun < now.volume && Math.abs(now.volume - 0.2) < 0.001, 'it comes in softly, and stays low: ' + begun + ' ' + now.volume);
  assert(now.length > 190 && now.length < 196, 'seconds: ' + now.length);
  await page.evaluate(() => { const a = window.music[0]; a.currentTime = a.duration - 0.5; }); await wait(1800);
  now = await heard();
  assert(!now.paused && now.at < 5 && now.count === 1, 'it begins again when it has ended: ' + JSON.stringify(now));
  const hide = (hidden) => page.evaluate((h) => { Object.defineProperty(document, 'hidden', { value: h, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); }, hidden);
  await hide(true); assert((await heard()).paused, 'quiet while the TV shows something else');
  await hide(false); await wait(200); assert(!(await heard()).paused && (await heard()).count === 1);
  assert.strictEqual(await focused(), 'Tillbaka', 'the sofa must not give itself away');
  assert((await page.textContent('.about-top')).includes('♪ Stäng av musiken'));
  await shot('85-about');
  assert(await page.evaluate(() => S.sound.isPlaying()));
  await press('Stäng av musiken');
  assert(!(await page.evaluate(() => S.sound.isPlaying())) && (await focused()) === '♪ Spela nationalsången');
  await wait(300); now = await heard();
  assert(now.paused && now.file === '', 'the file is let go of');
  await key('Escape'); await press('Om Soffan');
  assert(!(await page.evaluate(() => S.sound.isPlaying())), 'it stays quiet when the user wants it to');
  await press('Spela nationalsången');
  assert(await page.evaluate(() => S.sound.isPlaying()));
  await page.evaluate(() => S.nav.focus(document.querySelector('.about-logo'))); await key('Enter'); await wait();
  assert(await inGame() && !(await page.evaluate(() => S.sound.isPlaying())), 'the sofa on the page opens the game, and the music stops');
  await key('Escape');
  assert((await page.textContent('.about-top')).includes('♪ Spela nationalsången'));
  await press('Spela nationalsången');
  await page.evaluate(() => S.jf.item('e1').then((e) => S.player.open(e, 0))); await wait(200);
  assert((await heard()).paused, 'a film is never played on top of it');
  await wait(700); await key('Escape', 2); await wait(300);
  assert((await page.textContent('.about-top')).includes('♪ Spela nationalsången'));
  await page.evaluate(() => { window.noMusic = true; });
  await press('Spela nationalsången');
  assert(!(await page.evaluate(() => S.sound.isPlaying())) && (await focused()) === '♪ Spela nationalsången', 'a TV that cannot play it says so');
  await page.evaluate(() => { window.noMusic = false; });
  await press('Spela nationalsången'); await key('Escape'); await wait(600);
  assert(!(await page.evaluate(() => S.sound.isPlaying())) && (await heard()).paused, 'it stops when the page is left');
  step('the anthem plays on the page about the app, and can be turned off');

  assert.deepStrictEqual(errors, []);
  console.log('ALL PASSED');
  bridge.kill(); await browser.close(); mock.close();
})().catch((e) => { console.error('FAIL', e.stack.split('\n').slice(0, 12).join('\n')); process.exit(1); });
