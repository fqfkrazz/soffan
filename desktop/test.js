// Runs the real program for computers against the simulated servers, with the mouse and the keyboard.
//   npm test                     runs it from the folder
//   npm test -- dist/linux-unpacked/soffan   runs a finished program, on a Mac Soffan.app/Contents/MacOS/Soffan
'use strict';
const assert = require('assert');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { _electron, chromium } = require('../node_modules/playwright');
const mock = require('../test/mock');

const SHOTS = path.join(__dirname, 'shots');
const program = process.argv[2] && path.resolve(process.argv[2]);
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'soffan-desktop-'));
const env = { ...process.env, LANG: 'sv_SE.UTF-8', LANGUAGE: 'sv' }; // where Linux keeps the language

/* A finished program lets nobody in the way Playwright does it, so it is reached as a web page instead. */
async function start() {
  const args = [`--user-data-dir=${home}`, '--lang=sv-SE'];
  if (process.platform === 'darwin') args.push('-AppleLanguages', '(sv-SE)');
  if (!program) {
    const app = await _electron.launch({ args: [__dirname, ...args], executablePath: require('electron'), env });
    return { page: await app.firstWindow(), close: () => app.close(), app };
  }
  const port = 9300 + Math.floor(Math.random() * 500);
  const child = spawn(program, [...args, `--remote-debugging-port=${port}`], { stdio: 'inherit', env });
  for (let i = 0; i < 100; i++) {
    await new Promise((r) => setTimeout(r, 200));
    const browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`).catch(() => null);
    const page = browser && browser.contexts()[0].pages()[0];
    if (page) return { page, close: async () => { await page.close().catch(() => {}); await new Promise((r) => (child.exitCode === null ? child.on('exit', r) : r())); } };
  }
  throw new Error('the program did not start');
}

let last = null; // tells what was on the screen when something went wrong

(async () => {
  fs.mkdirSync(SHOTS, { recursive: true });
  const step = (s) => console.log('ok  ' + s);
  const errors = [];
  let { page, close, app } = await start();
  const watch = () => {
    page.setDefaultTimeout(8000);
    page.on('pageerror', (e) => errors.push(e.message));
    // Looking for servers meets many that do not answer, or not to this.
    page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|blocked by CORS/.test(m.text())) errors.push('console: ' + m.text()); });
  };
  watch();
  const wait = (ms) => page.waitForTimeout(ms || 350);
  const until = (test, arg) => page.waitForFunction(test, arg, { timeout: 8000 });
  const shot = async (name) => {
    if (!app) return;
    const data = await app.evaluate(async ({ BrowserWindow }) => (await BrowserWindow.getAllWindows()[0].webContents.capturePage()).toPNG().toString('base64'));
    fs.writeFileSync(path.join(SHOTS, name + '.png'), Buffer.from(data, 'base64'));
  };
  last = async () => { await shot('0-failed'); return { toast: await toast(), errors, focus: await focused(), log: mock.log.slice(-4).map((l) => [l.server, l.method, l.path].join(' ')) }; };
  const toast = () => page.textContent('#toast');
  const focused = () => page.evaluate(() => S.nav.current() && S.nav.current().textContent);
  const box = (locator) => locator.first().evaluate((node) => { const b = node.getBoundingClientRect(); return { x: b.x, y: b.y, width: b.width, height: b.height }; });
  const mouse = page.mouse; // works in the units of the page, also when it is zoomed
  const middle = (b) => [b.x + b.width / 2, b.y + b.height / 2];
  const click = async (locator) => {
    const [x, y] = middle(await box(locator));
    await mouse.move(x - 3, y - 3);
    await mouse.move(x, y);
    await mouse.click(x, y);
    await wait(150);
  };
  const button = (text) => page.locator('.screen:not(.hidden) .focusable', { hasText: text });
  const field = (text) => page.locator('.screen:not(.hidden) .field', { hasText: text });

  await page.waitForSelector('.field');
  await until(() => !document.getElementById('splash'));

  // The page is shut in.
  assert.deepStrictEqual(await page.evaluate(() => [typeof window.require, typeof window.process, Object.keys(window.SoffanHost).sort().join(), location.href]),
    ['undefined', 'undefined', 'address,device,fullScreen,kind,launch,leave,probe', 'app://soffan/index.html']);
  const from = (url) => page.evaluate((u) => fetch(u).then((r) => r.status, () => 'refused'), url);
  for (const bad of ['app://soffan/service/bridge.js', 'app://soffan/config.xml', 'app://soffan/%2e%2e/main.js', 'app://soffan/..%5c..%5cmain.js', 'app://soffan/..%2f..%2fpackage.json', 'app://other/index.html']) {
    assert([404, 'refused'].includes(await from(bad)), bad + ' ' + await from(bad));
  }
  assert.strictEqual(await from('file:///etc/passwd'), 'refused');
  assert.notStrictEqual(await page.evaluate(() => window.SoffanHost.launch('soffan.upload', '{}')), '', 'only the bridge can be started');
  const probe = (a, p) => page.evaluate((x) => window.SoffanHost.probe(x[0], x[1], 3000), [a, p]);
  for (const [a, p] of [['example.com:8096', '/System/Info/Public'], ['192.0.2.1:8096', '/System/Info/Public'], ['127.0.0.1:8096', '/Users'], ['127.0.0.1:80', '/soffan'], ['127.0.0.1:8096@example.com:8096', '/System/Info/Public']]) {
    assert.deepStrictEqual(await probe(a, p), { status: 0, body: '' }, a + p);
  }
  assert(JSON.parse((await probe('127.0.0.1:8096', '/System/Info/Public')).body).ProductName === 'Jellyfin Server');
  errors.length = 0; // those were asked for
  step('the page reaches the files of the app and nothing else');

  // It fits the window.
  const size = () => page.evaluate(() => {
    const b = document.body.getBoundingClientRect();
    return { left: b.left, top: b.top, right: innerWidth - b.right, bottom: innerHeight - b.bottom, width: b.width, zoom: devicePixelRatio };
  });
  const fits = (s) => Math.abs(s.width - 1920) < 1 && s.left > -2 && s.top > -2 && s.right > -2 && s.bottom > -2 && Math.abs(s.left - s.right) < 3 && Math.abs(s.top - s.bottom) < 3;
  assert(fits(await size()), JSON.stringify(await size()));
  if (app) {
    for (const [w, h] of [[1600, 1000], [1000, 500], [1920, 800]]) {
      await app.evaluate(({ BrowserWindow }, s) => BrowserWindow.getAllWindows()[0].setContentSize(s[0], s[1]), [w, h]);
      await wait(500);
      const s = await size();
      assert(fits(s) && Math.min(s.left + s.right, s.top + s.bottom) < 6, `${w}x${h} ${JSON.stringify(s)}`);
    }
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1280, 720));
    await wait(500);
  }
  step('the whole page shows, whatever the shape of the window');

  // The computer finds servers by itself, from its own address.
  const address = await page.evaluate(() => S.network.ownAddress());
  assert(/^(\d+\.){3}\d+$/.test(address) || address === '', 'own address: ' + address);
  const device = await page.evaluate(() => window.SoffanHost.device);
  assert.strictEqual(device, { win32: 'Windows', darwin: 'Mac', linux: 'Linux' }[process.platform]);
  step('knows its own address and name');

  // Signs in with the mouse. A field can be written in as soon as it is pointed at.
  const server = address || 'localhost'; // over the network, as at home
  await click(field('adress'));
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.type(server + ':8096');
  const [nameX, nameY] = middle(await box(field('Användarnamn')));
  await page.keyboard.press('Enter');
  await mouse.move(nameX - 4, nameY); await mouse.move(nameX, nameY); await wait(150);
  await page.keyboard.type('testare');
  await click(field('Lösenord'));
  await page.keyboard.type('hemligt');
  await mouse.move(5, 300); // must not take the focus from the field
  assert.strictEqual(await page.evaluate(() => document.activeElement.tagName), 'INPUT');
  await shot('1-sign-in');
  await click(button('Logga in med lösenord'));
  await until(() => document.querySelector('h1') && document.querySelector('h1').textContent.includes('Koppla Seerr'));
  step('signs in to Jellyfin with the mouse, at ' + (address ? 'an address on the network' : 'localhost'));

  await click(field('Seerrs adress'));
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.type('localhost:5055');
  await click(field('Lösenord i Jellyfin'));
  await page.keyboard.type('hemligt');
  await click(button('Koppla med lösenord'));
  await until(() => [].some.call(document.querySelectorAll('.row:not(.hidden) h2'), (h) => h.textContent === 'Trendar just nu'));
  const stored = await page.evaluate(() => JSON.stringify(localStorage));
  assert(!stored.includes('hemligt') && JSON.parse(JSON.parse(stored)['soffan.seerr']).inner === true, stored);
  const settings = await page.evaluate(() => S.bridge.trailerUrl('abcdefghijk'));
  assert(/^http:\/\/127\.0\.0\.1:6\d{4}\/trailer\/abcdefghijk$/.test(settings), settings);
  step('reaches Seerr through the bridge in the program');

  // Nobody else gets anything from it.
  const ask = (path, headers) => new Promise((resolve) => http.get({ host: '127.0.0.1', port: new URL(settings).port, path, headers }, (r) => { r.resume(); resolve([r.statusCode, r.headers['access-control-allow-origin']]); }));
  assert.deepStrictEqual(await ask('/api/v1/status', {}), [404, undefined]);
  assert.deepStrictEqual(await ask('/soffan', { origin: 'https://example.com' }), [403, undefined]);
  assert.deepStrictEqual(await ask('/soffan', { origin: 'app://other' }), [403, undefined]);
  assert.deepStrictEqual(await ask('/soffan', { origin: 'app://soffan' }), [404, 'app://soffan']);
  assert.deepStrictEqual(await ask('/soffan', { host: 'evil.example.com' }), [403, undefined]);
  step('the bridge answers the app only');

  // The mouse: what it points at gets the focus, and the page stands still.
  await wait(600);
  await shot('2-home');
  await page.keyboard.press('ArrowDown');
  assert(!(await page.isVisible('.pointer-full')), 'nothing of the mouse while the keyboard is used');
  const cards = page.locator('.row:not(.hidden) .card');
  const first = await box(cards);
  const top = await page.evaluate(() => document.querySelector('.scroll-y').scrollTop);
  await mouse.move(first.x + 40, first.y + 60); await mouse.move(first.x + 50, first.y + 60); await wait(200);
  assert.strictEqual(await focused(), await cards.first().textContent());
  assert.strictEqual(await page.evaluate(() => document.querySelector('.scroll-y').scrollTop), top);
  assert(await page.isVisible('.pointer-full') && !(await page.isVisible('.pointer-back')), 'Back has nowhere to go on the first page');
  await mouse.wheel(0, 400); await wait(700);
  assert(await page.evaluate(() => document.querySelector('.scroll-y').scrollTop) > top + 200, 'the wheel scrolls');
  await mouse.wheel(0, -4000); await wait(900);
  assert.strictEqual(await page.evaluate(() => document.querySelector('.scroll-y').scrollTop), 0);
  step('the mouse gives the focus, and the wheel scrolls the page');

  const track = page.locator('.row:not(.hidden) .track', { has: page.locator('.card:nth-child(9)') });
  await track.first().evaluate((node) => node.scrollIntoView({ block: 'center' })); await wait(200);
  const row = await box(track);
  await mouse.move(row.x + 300, row.y + 120); await mouse.move(row.x + 310, row.y + 120); await wait(200);
  assert(await page.isVisible('.pointer-later') && !(await page.isVisible('.pointer-earlier')));
  await shot('3-row');
  await click(page.locator('.pointer-later')); await wait(900);
  assert(await track.first().evaluate((t) => t.scrollLeft) > 300, 'the row moves');
  assert(await page.isVisible('.pointer-earlier'));
  step('rows have arrows to the side');

  // A film
  await mouse.move(600, 20); await mouse.wheel(0, -4000); await wait(500);
  await click(page.locator('.row:not(.hidden) .card', { hasText: 'Nordljuset' }));
  await page.waitForSelector('.actions .button:has-text("Fortsätt från")');
  assert(await page.isVisible('.pointer-back'));
  await shot('4-film');
  const before = mock.log.length;
  await click(button('Fortsätt från'));
  await until(() => document.querySelector('video') && !document.querySelector('video').paused && document.querySelector('video').currentTime > 3);
  const info = mock.log.slice(before).filter((l) => l.path && l.path.endsWith('/PlaybackInfo'))[0];
  const profile = info.data.DeviceProfile;
  assert(!/ac3|dts/.test(profile.DirectPlayProfiles[0].AudioCodec) && /h264/.test(profile.DirectPlayProfiles[0].VideoCodec), JSON.stringify(profile.DirectPlayProfiles));
  assert.strictEqual(profile.TranscodingProfiles[0].Container, 'mp4');
  step('plays, and tells Jellyfin what a computer can play: ' + profile.DirectPlayProfiles[0].VideoCodec + ' + ' + profile.DirectPlayProfiles[0].AudioCodec);

  const paused = () => page.evaluate(() => document.querySelector('video').paused);
  await mouse.move(640, 300); await mouse.move(645, 300); await wait(400);
  assert(await page.isVisible('.osd:not(.hidden)'), 'the controls come with the mouse');
  await mouse.click(645, 300); await wait(300);
  assert(await paused(), 'a click on the picture pauses');
  await shot('5-player');
  await mouse.click(645, 300); await wait(300);
  assert(!(await paused()));
  await page.keyboard.press('Space'); await wait(200); assert(await paused(), 'so does the space bar');
  await page.keyboard.press('Space'); await wait(200);
  const bar = await box(page.locator('.osd-bar'));
  await mouse.move(bar.x + bar.width / 2, bar.y - 6);
  await mouse.click(bar.x + bar.width / 2, bar.y - 6); await wait(700);
  const at = await page.evaluate(() => { const v = document.querySelector('video'); return v.currentTime / v.duration; });
  assert(at > 0.45 && at < 0.75, 'a click on the timeline goes there: ' + at);
  await mouse.move(640, 250); await mouse.wheel(0, 100); await wait(200);
  assert.strictEqual(await page.evaluate(() => document.querySelector('video').volume), 0.95);
  assert.strictEqual(await toast(), 'Volym 95 %');
  await page.keyboard.press('+'); await wait(100);
  assert.strictEqual(await page.evaluate(() => document.querySelector('video').volume), 1);
  await click(button('Undertexter'));
  assert(await page.isVisible('.menu'));
  await mouse.click(300, 200); await wait(300);
  assert(!(await page.isVisible('.menu')) && !(await paused()), 'a click beside a menu closes it, and does nothing else');
  await page.waitForFunction(() => !document.body.classList.contains('pointing'), null, { timeout: 6000 });
  assert.strictEqual(await page.evaluate(() => getComputedStyle(document.body).cursor), 'none', 'the mouse goes out of sight');
  step('pause, timeline, volume and menus with the mouse');

  if (app) {
    const full = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isFullScreen());
    const becomes = async (wanted) => { for (let i = 0; i < 30 && (await full()) !== wanted; i++) await wait(100); return (await full()) === wanted; };
    await mouse.move(640, 300); await mouse.dblclick(650, 300);
    assert(await becomes(true), 'a double click gives full screen');
    await wait(500);
    assert(fits(await size()), JSON.stringify(await size()));
    await shot('5-full-screen');
    await page.evaluate(() => window.SoffanHost.fullScreen());
    assert(await becomes(false));
    step('full screen');
  }
  await mouse.move(600, 300); await mouse.move(610, 310); await wait(200);
  await click(page.locator('.pointer-back')); await wait(300);
  assert(!(await page.$('video')) && await page.isVisible('.actions'), 'Back leaves the film');
  await mouse.click(700, 600, { button: 'right' }); await wait(300);
  assert.strictEqual(await page.evaluate(() => S.app.depth()), 1, 'the right button is Back');
  step('Back with the mouse');

  // A picture of one's own comes from a file.
  const picture = path.join(home, 'picture.png');
  fs.writeFileSync(picture, fs.readFileSync(path.join(__dirname, '..', 'app', 'icon.png')));
  await page.evaluate(() => S.app.push(S.wallpaper.screen())); await wait(300);
  await click(button('Egen bild')); await wait(200);
  const chooser = page.waitForEvent('filechooser');
  await click(button('Välj en bild'));
  await (await chooser).setFiles(picture);
  await until(() => S.background.hasPicture());
  assert((await page.evaluate(() => JSON.parse(localStorage.getItem('soffan.picture')))).startsWith('data:image/jpeg;base64,'));
  await wait(500); await shot('6-picture');
  await page.evaluate(() => S.app.pop());
  step('a picture from a file as the background');

  // What Jellyfin converts comes as HLS, in pieces.
  const clip = process.env.HLS_TEST_URL;
  if (clip) {
    const played = await page.evaluate((url) => new Promise((resolve) => {
      const place = document.body.appendChild(document.createElement('div'));
      const player = S.video.open({ buffering: () => {}, ended: () => resolve('ended'), error: (e) => resolve(e.message) }, place);
      player.load(url, 20000).then(() => setTimeout(() => {
        const result = { at: Math.round(player.position() / 1000), long: Math.round(player.duration() / 1000), size: player.now()[0].width };
        player.stop();
        resolve(result);
      }, 3000), (e) => resolve(e.message));
    }), clip);
    assert(played.at >= 20 && played.size > 0, JSON.stringify(played));
    step('plays HLS from where it should: ' + JSON.stringify(played));
  }

  // It remembers who is signed in, and starts with the keyboard as on the TV.
  await close();
  ({ page, close, app } = await start());
  watch();
  await until(() => [].some.call(document.querySelectorAll('.row:not(.hidden) h2'), (h) => h.textContent === 'Trendar just nu'));
  assert.strictEqual(await page.evaluate(() => S.bridge.available() && S.seerr.session().inner), true);
  step('still signed in after a restart');

  assert.deepStrictEqual(errors, []);
  await close();
  console.log('Everything passed.');
  process.exit(0);
})().catch(async (error) => {
  console.error(error);
  if (last) console.error(await last().catch(() => ''));
  process.exit(1);
}).finally(() => { try { fs.rmSync(home, { recursive: true, force: true }); } catch { /* still in use */ } });
