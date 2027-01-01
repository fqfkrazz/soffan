// Runs the app for Google TV against the simulated servers, in an emulator that is started and has the app installed.
// The keys are pressed as on a remote control.  node android/test.js
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { _android } = require('../node_modules/playwright');
const mock = require('../test/mock');

const APP = 'io.github.fqfkrazz.soffan';
const SHOTS = path.join(__dirname, 'shots');
const COMPUTER = '10.0.2.2'; // what the emulator calls the computer it runs on
const KEY = { UP: 19, DOWN: 20, LEFT: 21, RIGHT: 22, OK: 23, BACK: 4, PLAY_PAUSE: 85, FORWARD: 90 };

let last = null;

(async () => {
  fs.mkdirSync(SHOTS, { recursive: true });
  const step = (s) => console.log('ok  ' + s);
  const errors = [];
  const [device] = await _android.devices();
  assert(device, 'no emulator');
  device.setDefaultTimeout(30000);
  const shell = async (command) => (await device.shell(command)).toString().trim();
  await shell('settings put secure show_ime_with_hard_keyboard 1');

  let page = null;
  const start = async () => {
    await shell(`am start -W -n ${APP}/.MainActivity`);
    page = await (await device.webView({ pkg: APP })).page();
    page.setDefaultTimeout(20000);
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|blocked by CORS/.test(m.text())) errors.push('console: ' + m.text()); });
    await page.waitForFunction(() => window.S && S.app && S.app.press && !document.getElementById('splash'));
  };
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = (test, arg) => page.waitForFunction(test, arg, { timeout: 20000 });
  const press = async (...keys) => { for (const key of keys) { await shell('input keyevent ' + key); await wait(150); } };
  const shot = (name) => device.screenshot({ path: path.join(SHOTS, name + '.png') });
  const focused = () => page.evaluate(() => S.nav.current() && S.nav.current().textContent);
  const keyboardIsUp = async () => /mInputShown=true/.test(await shell('dumpsys input_method'));
  const becomes = async (test, wanted) => { for (let i = 0; i < 40 && (await test()) !== wanted; i++) await wait(250); return (await test()) === wanted; };
  /* Goes to what has the text, with the arrows alone. */
  const go = async (text, key, most = 15) => {
    for (let i = 0; i < most; i++) {
      if ((await focused() || '').includes(text)) return;
      await press(key);
    }
    throw new Error(`did not get to "${text}", but to "${await focused()}"`);
  };
  last = async () => {
    await shot('0-failed');
    return { errors, focus: await focused(), toast: await page.textContent('#toast'), log: mock.log.slice(-6).map((l) => [l.server, l.method, l.path].join(' ')) };
  };

  await start();
  console.log('WebView: ' + await page.evaluate(() => navigator.userAgent));

  // The page is shut in.
  assert.deepStrictEqual(await page.evaluate(() => [S.host.kind, location.href, Object.keys(window.SoffanHost).sort().join()]),
    ['android', 'http://soffan.localhost/index.html', 'address,device,kind,leave,probe,seerr,trailerUrl,video']);
  for (const bad of ['/service/bridge.js', '/config.xml', '/host.js', '/app/index.html', '/%2e%2e/host.js', '/js/..%2f..%2fhost.js', '/trailer.html']) {
    assert.strictEqual(await page.evaluate((u) => fetch(u).then((r) => r.status), bad), 404, bad);
  }
  const seerr = (method, where) => page.evaluate((x) => window.SoffanHost.seerr(x[0], x[1], x[2]), [`http://${COMPUTER}:5055`, method, where]);
  for (const [method, where] of [['GET', '/api/v1/settings/main'], ['GET', '/api/v1/user'], ['DELETE', '/api/v1/request'], ['GET', '/api/v1/status/../user'], ['POST', '/api/v1/auth/me']]) {
    assert.strictEqual((await seerr(method, where)).status, 404, method + where);
  }
  assert.strictEqual((await seerr('GET', '/api/v1/status')).status, 200);
  const probe = (a, p) => page.evaluate((x) => window.SoffanHost.probe(x[0], x[1], 3000).then((r) => r.status), [a, p]);
  for (const [a, p] of [['example.com:8096', '/System/Info/Public'], [COMPUTER + ':8096', '/Users'], [COMPUTER + ':80', '/soffan'], [COMPUTER + ':8096@example.com:8096', '/System/Info/Public']]) {
    assert.strictEqual(await probe(a, p), 0, a + p);
  }
  await page.evaluate(() => { const f = document.body.appendChild(document.createElement('iframe')); f.id = 'try'; f.src = S.host.trailerUrl('abcdefghijk'); });
  const frame = await (await page.waitForSelector('#try')).contentFrame();
  await frame.waitForSelector('body[data-key="abcdefghijk"]', { state: 'attached' });
  assert.deepStrictEqual(await frame.evaluate(() => [location.origin, typeof window.SoffanPort, typeof window.SoffanHost]), ['http://trailer.soffan.localhost', 'undefined', 'undefined']);
  await page.evaluate(() => document.getElementById('try').remove());
  errors.length = 0; // those were asked for
  step('the page reaches the files of the app and nothing else, and the page for trailers even less');

  const size = await page.evaluate(() => { const b = document.body.getBoundingClientRect(); return [innerWidth, innerHeight, b.left, b.top, b.width, b.height].map(Math.round); });
  assert.deepStrictEqual(size, [1920, 1080, 0, 0, 1920, 1080]);
  step('fills the screen');

  // It finds the servers by itself.
  const found = await page.evaluate(() => { const all = []; return S.network.find((s) => all.push(s)).then(() => all.map((s) => s.kind + ' ' + s.address).sort()); });
  assert.deepStrictEqual(found, [`jellyfin ${COMPUTER}:8096`, `seerr ${COMPUTER}:5055`]);
  step('finds the servers on the network');

  // Signs in with the remote control and the keyboard on the screen.
  const fields = await page.evaluate(() => [].map.call(document.querySelectorAll('.screen:not(.hidden) .field label'), (l) => l.textContent));
  const write = async (label, text) => {
    await press(KEY.OK);
    assert(await becomes(keyboardIsUp, true), 'the keyboard comes up for ' + label);
    await until((l) => document.activeElement.tagName === 'INPUT' && document.activeElement.parentElement.textContent === l, label);
    await page.evaluate(() => { document.activeElement.value = ''; });
    await shell(`input text '${text}'`);
    await until((x) => document.activeElement.value === x, text);
  };
  await shot('1-sign-in');
  await go(fields[0], KEY.UP);
  await write(fields[0], COMPUTER + ':8096');
  await shot('2-keyboard');
  const box = await page.evaluate(() => document.activeElement.getBoundingClientRect().bottom);
  assert(box > 0 && box < 540, 'the field is above the keyboard: ' + box);
  await press(KEY.BACK);
  assert(await becomes(keyboardIsUp, false), 'Back closes the keyboard');
  await until(() => document.activeElement.tagName !== 'INPUT');
  assert.strictEqual(await page.evaluate(() => document.body.getBoundingClientRect().top), 0, 'the page is back in its place');
  assert.strictEqual(await page.evaluate(() => S.app.depth()), 1, 'and nothing else happened');
  await go(fields[1], KEY.DOWN);
  await write(fields[1], 'testare');
  await press(KEY.BACK);
  await becomes(keyboardIsUp, false);
  await go(fields[2], KEY.DOWN);
  await write(fields[2], 'hemligt');
  await press(66); // Enter, as the button on the keyboard
  await wait(1500);
  if (!await page.evaluate(() => !!S.jf.session())) {
    await becomes(keyboardIsUp, false);
    await press(KEY.DOWN, KEY.OK);
  }
  await until(() => !!S.jf.session() && !!document.querySelector('.screen:not(.hidden) h1'));
  step('signs in to Jellyfin with the remote control');

  // Seerr, with the account in Jellyfin.
  await page.evaluate((url) => S.seerr.signInWithJellyfin(url), `http://${COMPUTER}:5055`);
  assert.strictEqual(await page.evaluate(() => S.seerr.session().inner && !!S.seerr.session().token), true);
  const stored = await page.evaluate(() => JSON.stringify(localStorage));
  assert(!stored.includes('hemligt'), stored);
  await wait(6000); // a WebView saves what it has been given within five seconds
  await shell('am force-stop ' + APP);
  await wait(2000); // until it is seen that the old page is gone
  await start();
  await until(() => document.querySelectorAll('.row:not(.hidden) .card').length > 12);
  assert.strictEqual(await page.evaluate(() => S.seerr.session().inner), true);
  await wait(1500);
  await shot('3-home');
  step('still signed in to both after a restart');

  // A film
  await go('Nordljuset', KEY.DOWN);
  await press(KEY.OK);
  await until(() => !!document.querySelector('.actions .button'));
  await wait(800);
  await shot('4-film');
  const before = mock.log.length;
  await press(KEY.OK);
  const osd = () => page.evaluate(() => document.querySelector('.osd').textContent);
  await until(() => document.body.classList.contains('playing') && !!document.querySelector('.player .spinner.hidden'));
  await wait(2500);
  const info = mock.log.slice(before).filter((l) => l.path && l.path.endsWith('/PlaybackInfo'))[0];
  const profile = info.data.DeviceProfile;
  console.log('    video ' + profile.DirectPlayProfiles[0].VideoCodec + ', sound ' + profile.DirectPlayProfiles[0].AudioCodec);
  console.log('    limits ' + JSON.stringify(profile.CodecProfiles.map((c) => c.Codec + ' ' + c.Conditions.map((x) => x.Property + ' ' + x.Value).join())));
  assert(/h264/.test(profile.DirectPlayProfiles[0].VideoCodec) && /aac/.test(profile.DirectPlayProfiles[0].AudioCodec));
  await shot('5-playing');
  /* How many different strong colours there are on the screen itself, where the film is behind the page. */
  const colours = async () => {
    const png = (await device.screenshot()).toString('base64');
    return page.evaluate((data) => new Promise((resolve) => {
      const image = new Image();
      image.onload = () => {
        const canvas = document.createElement('canvas');
        canvas.width = 64; canvas.height = 36;
        const context = canvas.getContext('2d');
        context.drawImage(image, 0, 0, 64, 36);
        const dots = context.getImageData(0, 0, 64, 12).data;
        const kinds = new Set();
        for (let i = 0; i < dots.length; i += 4) {
          const c = [dots[i], dots[i + 1], dots[i + 2]];
          if (Math.max(...c) - Math.min(...c) > 150) kinds.add(c.map((v) => (v > 127 ? 1 : 0)).join(''));
        }
        resolve(kinds.size);
      };
      image.src = 'data:image/png;base64,' + data;
    }), png);
  };
  assert(await colours() >= 4, 'the picture shows: ' + await colours());
  const position = async () => {
    await press(KEY.UP); // shows the controls
    return page.evaluate(() => { const r = document.querySelector('.osd').textContent.match(/(\d+):(\d\d)/); return r ? r[1] * 60 + Number(r[2]) : -1; });
  };
  const first = await position();
  await wait(3000);
  assert(await position() > first, `the time goes on: ${first} ${await position()}`);
  step('plays behind the page');

  await press(KEY.PLAY_PAUSE);
  await wait(700);
  const held = await position();
  await shot('6-paused');
  await wait(2000);
  assert.strictEqual(await position(), held, 'pause');
  await press(KEY.PLAY_PAUSE);
  await wait(500);
  const from = await position();
  await press(KEY.FORWARD);
  await wait(3000);
  assert(await position() >= from + 10, `forward: ${from} ${await position()} ${await osd()}`);
  step('pause and forward with the remote control');

  await press(KEY.BACK);
  for (let i = 0; i < 3 && await page.evaluate(() => document.body.classList.contains('playing')); i++) await press(KEY.BACK);
  await until(() => !document.body.classList.contains('playing'));
  const stop = mock.log.filter((l) => /Playing\/Stopped/.test(l.path || '')).pop();
  assert(stop && stop.data.PositionTicks > 0, 'Jellyfin gets to know where it stopped');
  step('Back leaves the film');

  /* Plays something directly with the player. Gives what it told, or the problem. */
  const play = (url, at, ms) => page.evaluate((x) => new Promise((resolve) => {
    const news = [];
    const player = S.video.open({ buffering: (on) => news.push(on), ended: () => news.push('ended'), error: (e) => resolve(e.message) }, document.body);
    player.load(x[0], x[1]).then(() => setTimeout(() => {
      const result = { at: Math.round(player.position() / 1000), long: Math.round(player.duration() / 1000), now: player.now() };
      player.seek(40000, () => { result.seeked = Math.round(player.position() / 1000); player.stop(); resolve(result); });
    }, x[2]), (e) => resolve(e.message));
  }), [url, at, ms]);
  const refused = await play(`http://${COMPUTER}:8096/nothing/here`, 0, 100);
  assert(typeof refused === 'string' && /ERROR_CODE/.test(refused), JSON.stringify(refused));
  step('says so when it cannot play: ' + refused);
  if (process.env.HLS_TEST_URL) {
    const played = await play(process.env.HLS_TEST_URL, 20000, 3000);
    assert(played.at >= 20 && played.now.length === 2 && Math.abs(played.seeked - 40) < 8, JSON.stringify(played));
    step('plays HLS from where it should: ' + JSON.stringify(played));
  }

  // Back on the first page closes the app.
  while (await page.evaluate(() => S.app.depth()) > 1) await press(KEY.BACK);
  await shell('input keyevent ' + KEY.BACK);
  const inFront = async () => (await shell('dumpsys activity activities')).split('\n').some((l) => /topResumedActivity|mResumedActivity/.test(l) && l.includes(APP));
  assert(await becomes(inFront, false), 'Back closes the app');
  step('Back on the first page closes the app');

  assert.deepStrictEqual(errors, []);
  console.log('Everything passed.');
  process.exit(0);
})().catch(async (error) => {
  console.error(error);
  const more = last && await Promise.race([last().catch((e) => String(e)), new Promise((r) => setTimeout(r, 15000))]);
  console.error(more || '');
  process.exit(1);
});
