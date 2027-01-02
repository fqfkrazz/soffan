// Runs the app for Android as on a phone, and then as on a tablet, against the simulated servers. The fingers are real ones to
// the system: they go through the screen, and not straight to the page.  node android/touch.js
'use strict';
const assert = require('assert');
const mock = require('../test/mock');

const BACK = 4;
let last = null;

(async () => {
  const step = (s) => console.log('ok  ' + s);
  /* One that goes wrong does not keep the others from being tried. */
  const failed = [];
  const part = async (name, work) => {
    try {
      await work();
      step(name);
    } catch (error) {
      failed.push(name);
      console.error(error);
      console.error(await Promise.race([last(failed.length), new Promise((r) => setTimeout(r, 15000))]).catch((e) => String(e)));
    }
  };
  const emulator = await require('./emulator')();
  const { COMPUTER, shell, errors, wait, until, press, shot, keyboardIsUp, becomes, colours } = emulator;
  mock.options.episodes = 12;
  let page = null;
  let place = null; // where the page is on the screen

  const start = async () => { await emulator.start(); page = emulator.page; await settle(); };
  /* Two touches that only tell where they land. */
  async function measure() {
    const size = (await shell('wm size')).split(/\s+/).pop().split('x').map(Number);
    const [width, height] = await page.evaluate(() => innerWidth > innerHeight) ? size.reverse() : size;
    const points = [[0.3, 0.3], [0.7, 0.6]].map((p) => [Math.round(p[0] * width), Math.round(p[1] * height)]);
    const felt = [];
    for (const [x, y] of points) {
      await page.evaluate(() => {
        window.felt = null;
        window.addEventListener('touchstart', (e) => {
          e.preventDefault(); e.stopImmediatePropagation();
          window.felt = [e.touches[0].clientX, e.touches[0].clientY];
        }, { capture: true, once: true, passive: false });
      });
      await shell(`input tap ${x} ${y}`);
      await until(() => window.felt);
      felt.push(await page.evaluate(() => window.felt));
    }
    const scale = (points[1][0] - points[0][0]) / (felt[1][0] - felt[0][0]);
    const inner = await page.evaluate(() => [innerWidth, innerHeight]);
    const left = points[0][0] - felt[0][0] * scale;
    const top = points[0][1] - felt[0][1] * scale;
    place = { scale, left, top, right: width - left - inner[0] * scale, bottom: height - top - inner[1] * scale, inner };
    return place;
  }
  /* After the screen has been turned, or got or lost its bars. */
  async function settle() {
    let before = '';
    for (let i = 0; i < 20; i++) {
      const now = await page.evaluate(() => innerWidth + 'x' + innerHeight);
      if (now === before) break;
      before = now;
      await wait(700);
    }
    return measure();
  }
  const near = (value, wanted, text) => assert(Math.abs(value - wanted) < 4, `${text}: ${value}, not ${wanted}. ${JSON.stringify(place)}`);
  const spot = (x, y) => [Math.round(place.left + x * place.scale), Math.round(place.top + y * place.scale)].join(' ');
  const tapAt = async (x, y) => { await shell('input tap ' + spot(x, y)); await wait(250); };
  const swipe = async (from, to) => { await shell(`input swipe ${spot(...from)} ${spot(...to)} 400`); await wait(700); };
  const find = ([selector, text]) => {
    const node = [...document.querySelectorAll('.screen:not(.hidden) ' + selector)].filter((n) => n.getClientRects().length && (!text || n.textContent.includes(text)))[0];
    if (!node) return null;
    node.scrollIntoView({ block: 'center', inline: 'center' });
    const box = node.getBoundingClientRect();
    return [box.x + box.width / 2, box.y + box.height / 2];
  };
  const tap = async (selector, text) => {
    await until(find, [selector, text]);
    await wait(200);
    await tapAt(...await page.evaluate(find, [selector, text]));
  };
  last = async (n) => {
    await shot('19-failed-' + (n || 0));
    return { errors, place, toast: await page.textContent('#toast'), log: mock.log.slice(-6).map((l) => [l.server, l.method, l.path].join(' ')) };
  };

  await shell('settings put secure immersive_mode_confirmations confirmed'); // or the system explains itself on top of the film
  await shell('settings put system accelerometer_rotation 0');
  await shell('settings put system user_rotation 0');
  await start();
  console.log('WebView: ' + await page.evaluate(() => navigator.userAgent));
  assert.deepStrictEqual(await page.evaluate(() => [S.host.touch, Object.keys(window.SoffanHost).sort().join()]), [true, 'address,cover,device,kind,leave,probe,seerr,touch,trailerUrl,video']);
  const density = Number((await shell('wm density')).split(/\s+/).pop()) / 160;
  near(place.scale, density * 0.64, 'the size of everything');
  near(place.left, 0, 'from edge'); near(place.right, 0, 'to edge');
  assert(place.top > 20 * density && place.top < 80 * density && place.bottom > 0 && place.bottom < 60 * density, 'between the bars of the system: ' + JSON.stringify(place));
  step('an upright page between the bars of the system');

  // Signs in with the keyboard on the screen.
  await shot('10-phone-sign-in');
  const labels = await page.evaluate(() => [].map.call(document.querySelectorAll('.screen:not(.hidden) .field label'), (l) => l.textContent));
  for (const [label, text] of [[labels[0], COMPUTER + ':8096'], [labels[1], 'testare'], [labels[2], 'hemligt']]) {
    await tap('.field', label);
    assert(await becomes(keyboardIsUp, true), 'the keyboard comes up for ' + label);
    await until((l) => document.activeElement.tagName === 'INPUT' && document.activeElement.parentElement.textContent === l, label);
    await wait(700);
    await page.evaluate(() => { document.activeElement.value = ''; });
    await shell(`input text '${text}'`);
    await until((x) => document.activeElement.value === x, text);
    const seen = await page.evaluate(() => { const b = document.activeElement.getBoundingClientRect(); return [b.top, b.bottom, innerHeight]; });
    assert(seen[0] >= 0 && seen[1] <= seen[2] && seen[2] < place.inner[1] - 150, 'the field is above the keyboard: ' + seen);
    if (text === 'testare') await shot('11-phone-keyboard');
    await press(BACK);
    assert(await becomes(keyboardIsUp, false), 'Back closes the keyboard');
    await until((h) => innerHeight > h - 3 && document.activeElement.tagName !== 'INPUT', place.inner[1]);
    assert.strictEqual(await page.evaluate(() => S.app.depth()), 1, 'and nothing else happened');
  }
  await tap('.button', await page.evaluate(() => S.t('signIn.withPassword')));
  await until(() => !!S.jf.session());
  await page.evaluate((url) => S.seerr.signInWithJellyfin(url), `http://${COMPUTER}:5055`);
  step('signs in with fingers');
  await emulator.stop();
  await start();

  const cards = () => until(() => document.querySelectorAll('.row:not(.hidden) .card').length > 12);
  await cards();
  await wait(1500);
  await shot('12-phone-home');
  const [width, height] = place.inner;
  await swipe([width / 2, height * 0.8], [width / 2, height * 0.3]);
  assert(await page.evaluate(() => S.app.top().body.scrollTop) > 150, 'the page follows the finger');
  assert.strictEqual(await page.evaluate(() => S.app.depth()), 1, 'and nothing opens');
  step('the home page can be pulled');

  // Turned by the user.
  await shell('settings put system user_rotation 1');
  await until(() => innerWidth > innerHeight);
  await settle();
  await shot('13-phone-sideways');
  await shell('settings put system user_rotation 0');
  await until(() => innerWidth < innerHeight);
  await settle();
  step('turns with the phone');

  // A film is always sideways, and has the whole screen. The buttons go away by themselves, so they are brought back before each tap.
  const playing = () => until(() => document.body.classList.contains('playing') && !!document.querySelector('.player .spinner.hidden'));
  const controls = () => page.evaluate(() => !document.querySelector('.osd').classList.contains('hidden'));
  const time = () => page.evaluate(() => { const r = document.querySelector('.osd-time').textContent.split(':'); return r[0] * 60 + Number(r[1]); });
  const show = async () => { if (!await controls()) await tapAt(place.inner[0] / 2, place.inner[1] * 0.2); assert(await controls(), 'a tap shows the controls'); };
  await part('a film sideways on the whole screen, with pause, forward and out of it', async () => {
    await tap('.card', 'Nordljuset');
    await until(() => !!document.querySelector('.actions .button'));
    await wait(800);
    await shot('14-phone-film');
    await tap('.actions .button');
    await until(() => innerWidth > innerHeight);
    await playing();
    await settle();
    for (const side of ['left', 'top', 'right', 'bottom']) near(place[side], 0, 'the whole screen: ' + side);
    await wait(2000);
    await show();
    await shot('15-phone-playing');
    assert(await colours() >= 4, 'the picture shows: ' + await colours());
    await show();
    await tap('.round-play');
    await wait(600);
    const held = await time();
    await wait(1800);
    assert.strictEqual(await time(), held, 'pause');
    await show();
    await tap('.round-later');
    await until((t) => { const r = document.querySelector('.osd-time').textContent.split(':'); return r[0] * 60 + Number(r[1]) >= t; }, held + 25);
    const after = await time();
    await show();
    await tap('.round-play');
    await wait(2500);
    assert(await time() > after, 'goes on: ' + after + ' ' + await time());
    await show();
    await tap('.rounds .round-back');
    await until(() => !document.body.classList.contains('playing') && innerWidth < innerHeight);
    await settle();
    assert(place.top > 20 * density, 'the bars are back: ' + JSON.stringify(place));
    const stopped = () => mock.log.filter((l) => /Playing\/Stopped/.test(l.path || '')).pop();
    await becomes(async () => !!stopped(), true);
    assert(stopped() && stopped().data.PositionTicks > 0, 'Jellyfin gets to know where it stopped');
    await tap('.round-back'); // the one on the page of the film
    await until(() => S.app.depth() === 1);
  });

  // A picture of one's own, from the system's list.
  await part('a picture from the phone as the background', async () => {
    while (await page.evaluate(() => S.app.depth()) > 1) await press(BACK);
    await page.evaluate(() => { S.app.push(S.wallpaper.screen()); });
    await tap('.button', await page.evaluate(() => S.t('settings.backgroundOwn')));
    await tap('.button', await page.evaluate(() => S.t('background.chooseFile')));
    assert(await becomes(emulator.inFront, false), 'the system shows the pictures');
    await wait(2500);
    await shot('16-phone-pictures');
    await press(BACK);
    assert(await becomes(emulator.inFront, true), 'and Back leads to the app');
    await wait(500);
    assert.strictEqual(await page.evaluate(() => S.background.hasPicture()), false);
    await tap('.button', await page.evaluate(() => S.t('background.chooseFile')));
    assert(await becomes(emulator.inFront, false), 'once more');
    let target = null;
    for (let i = 0; i < 10 && !target; i++) {
      const seen = await shell('uiautomator dump /sdcard/page.xml > /dev/null 2>&1; cat /sdcard/page.xml');
      const node = (seen.match(/<node [^>]*>/g) || []).filter((n) => /(text|content-desc)="[^"]*(soffan-test|Photo taken|Media taken)/i.test(n))[0];
      const box = node && /bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/.exec(node);
      if (box) target = [(Number(box[1]) + Number(box[3])) / 2, (Number(box[2]) + Number(box[4])) / 2].map(Math.round);
      else { console.log('    ' + (seen.match(/(text|content-desc)="[^"]+"/g) || []).slice(0, 25).join(' ')); await wait(1000); }
    }
    assert(target, 'the picture is in the list');
    await shell('input tap ' + target.join(' '));
    await wait(1500);
    if (!await emulator.inFront()) await shot('17-phone-chosen');
    assert(await becomes(emulator.inFront, true), 'the app is back');
    await until(() => S.background.hasPicture());
    await wait(1200);
    await shot('18-phone-background');
  });

  // Back on the first page closes the app. Android 16 has a new way to tell about Back, so it has to be tried.
  await part('Back on the first page closes the app', async () => {
    while (await page.evaluate(() => S.app.depth()) > 1) await press(BACK);
    await press(BACK);
    assert(await becomes(emulator.inFront, false), 'Back closes the app');
  });

  // A tablet, which is the same emulator with another screen.
  await part('a tablet, with a film that turns with it', async () => {
    await emulator.stop();
    await shell('wm size 1600x2560');
    await shell('wm density 320');
    await wait(3000);
    await start();
    await cards();
    near(place.scale, 2 * 0.64, 'the size on a tablet');
    await wait(1500);
    await shot('20-tablet-home');
    await tap('.card', 'Nordljuset');
    await until(() => !!document.querySelector('.actions .button'));
    await tap('.actions .button');
    await playing();
    await settle();
    assert(place.inner[0] < place.inner[1], 'a tablet is not turned');
    for (const side of ['left', 'top', 'right', 'bottom']) near(place[side], 0, 'the whole screen of a tablet: ' + side);
    await wait(1500);
    assert(await colours() >= 4, 'the picture shows on a tablet: ' + await colours());
    await shot('21-tablet-upright');
    await shell('settings put system user_rotation 1');
    await until(() => innerWidth > innerHeight);
    await settle();
    await wait(700);
    assert(await colours() >= 4, 'and when it has been turned: ' + await colours());
    await show();
    await shot('22-tablet-sideways');
    await shell('settings put system user_rotation 0');
  });

  assert.deepStrictEqual(errors, []);
  assert.deepStrictEqual(failed, []);
  console.log('Everything passed.');
  process.exit(0);
})().catch(async (error) => {
  console.error(error);
  const more = last && await Promise.race([last().catch((e) => String(e)), new Promise((r) => setTimeout(r, 15000))]);
  console.error(more || '');
  process.exit(1);
});
