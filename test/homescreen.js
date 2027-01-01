// Started titles on the TV's home screen: what the app hands to the service, what the service
// hands to the TV, and what happens when a tile is chosen. Tizen is faked.
const { chromium } = require('playwright');
const path = require('path');
const assert = require('assert');
const mock = require('./mock');
const step = (s) => console.log('ok  ' + s);

function fakeTizen() {
  localStorage.setItem('soffan.jellyfin', JSON.stringify({ url: 'http://localhost:8096', token: 'tok', userId: 'u1', userName: 't' }));
  window.launches = [];
  const chosen = sessionStorage.getItem('chosen');
  window.payload = (id) => ({ appControl: { data: [{ key: 'PAYLOAD', value: [JSON.stringify({ values: JSON.stringify({ id }) })] }] } });
  window.request = chosen ? window.payload(chosen) : { appControl: { data: [] } };
  window.tizen = {
    ApplicationControl: function (operation, uri, mime, category, data) { this.operation = operation; this.data = data; },
    ApplicationControlData: function (key, value) { this.key = key; this.value = value; },
    systeminfo: { getCapability: () => false }, // must not keep the app from trying
    tvinputdevice: { registerKey: () => {} },
    messageport: { requestLocalMessagePort: (name) => ({ addMessagePortListener: (listener) => { window.answerPort = { name, listener }; } }) },
    application: {
      getCurrentApplication: () => ({ appInfo: { packageId: 'SoffanTV01' }, getRequestedAppControl: () => window.request, exit: () => {} }),
      launchAppControl: (control, id, ok) => { window.launches.push({ id, data: control.data }); ok(); }
    }
  };
}

/* Runs service/service.js as the TV does and gives what it hands over. say is what the TV answers. */
async function runService(data, say) {
  const result = { previews: [], exits: 0, answers: [] };
  global.tizen = {
    application: { getCurrentApplication: () => ({ appInfo: { packageId: 'SoffanTV01' }, getRequestedAppControl: () => ({ appControl: { data } }), exit: () => { result.exits += 1; } }) },
    messageport: { requestRemoteMessagePort: (app, port) => ({ sendMessage: (m) => result.answers.push([app, port, m[0].value, result.exits]) }) }
  };
  global.webapis = say === 'missing' ? undefined : { preview: { setPreviewData: (json, ok, fail) => { result.previews.push(JSON.parse(json)); if (say) fail(say); else ok(); } } };
  const service = require(path.join(__dirname, '..', 'app', 'service', 'service.js'));
  service.onStart(); service.onRequest(); service.onExit();
  await new Promise((resolve) => setTimeout(resolve, 700));
  return result;
}

(async () => {
  const browser = await chromium.launch({ args: ['--disable-web-security', '--autoplay-policy=no-user-gesture-required'] });
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, locale: 'sv-SE', userAgent: mock.TV });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(fakeTizen);
  const wait = (ms) => page.waitForTimeout(ms || 400);
  const launches = () => page.evaluate(() => window.launches.splice(0));
  const depth = () => page.evaluate(() => S.app.depth());
  await page.goto(require('url').pathToFileURL(path.join(__dirname, '..', 'app', 'index.html')).href);
  await wait(900);

  let sent = await launches();
  assert.strictEqual(sent.length, 1);
  assert.strictEqual(sent[0].id, 'SoffanTV01.service');
  assert(!JSON.stringify(sent).includes('tok'), 'the sign-in token must not leave the app');
  const result = await runService(sent[0].data);
  assert.strictEqual(result.exits, 1);
  const sections = result.previews[0].sections;
  assert.deepStrictEqual(sections.map((s) => [s.title, s.tiles.map((t) => t.title + ' | ' + t.subtitle)]), [
    ['Fortsätt titta', ['Nordljuset · 1 h 40 min kvar | 1 h 40 min kvar']], ['Nästa avsnitt', ['Stationen · S1:A2 | S1:A2']]]);
  assert.deepStrictEqual(sections.map((s) => [s.position, s.tiles.map((t) => t.position)]), [[1, [1]], [2, [1]]]);
  const tile = sections[0].tiles[0];
  assert.deepStrictEqual([tile.image_ratio, tile.is_playable, JSON.parse(tile.action_data).id], ['16by9', true, 'm0']);
  assert(/^http:\/\/localhost:8096\/Items\/m0\/Images\/Backdrop\/0\?fillWidth=640&fillHeight=360&/.test(tile.image_url), tile.image_url);
  const half = await page.evaluate(() => S.jf.tileUrl({ Id: 'm0', Type: 'Movie', BackdropImageTags: ['b'] }, 50));
  assert(half.includes('percentPlayed=50') && !tile.image_url.includes('percentPlayed'), 'Jellyfin draws the bar on the tile');
  step('started titles go to the home screen through the service, without the token');
  const idle = await runService([]);
  assert.deepStrictEqual([idle.previews.length, idle.exits, idle.answers.length], [0, 0, 0]);
  step('the service does nothing when the TV starts it on its own');

  // What the TV answers reaches the settings.
  assert.deepStrictEqual(result.answers, [['SoffanTV01.Soffan', 'soffan.preview.answer', 'ok', 0]], 'the answer leaves before the service exits');
  const status = () => page.evaluate(() => S.preview.status());
  assert((await status()).startsWith('skickad '), await status());
  assert.strictEqual(await page.evaluate(() => window.answerPort.name), 'soffan.preview.answer');
  await page.evaluate(() => window.answerPort.listener([{ key: 'answer', value: 'ok' }]));
  assert((await status()).startsWith('TV:n tog emot 2 titlar '), await status());
  for (const [say, text] of [[{ name: 'InvalidValuesError', message: 'bad' }, 'InvalidValuesError: bad'], ['missing', 'TypeError']]) {
    const no = await runService(sent[0].data, say);
    assert(no.exits === 1 && no.answers[0][2].startsWith(text), JSON.stringify(no.answers));
    await page.evaluate((value) => window.answerPort.listener([{ key: 'answer', value }]), no.answers[0][2]);
    assert(/^TV:n sa nej \d\d:\d\d \(/.test(await status()) && (await status()).includes(text), await status());
  }
  step('the settings tell what the TV answered, also when it is a no');

  // A tile chosen while the app is running.
  await page.evaluate(() => { window.request = window.payload('m0'); window.dispatchEvent(new Event('appcontrol')); });
  await wait(1500);
  assert(await page.evaluate(() => document.querySelector('video').currentTime) > 3, 'should resume where it was left');
  assert.strictEqual(await depth(), 3);
  await page.keyboard.press('Escape'); await wait(700);
  assert((await page.evaluate(() => S.nav.current().textContent)).includes('Fortsätt från'));
  assert.strictEqual((await launches()).length, 0, 'nothing has changed, so nothing new is sent');
  await page.keyboard.press('Escape'); await wait();
  assert.strictEqual(await depth(), 1);
  step('a chosen tile resumes the film, and Back leads to its details and then home');

  // The same when the tile starts the app.
  await page.evaluate(() => sessionStorage.setItem('chosen', 'e2'));
  await page.reload(); await wait(1700);
  assert((await page.textContent('.osd-title')).includes('Stationen · S1:A2'));
  step('a chosen tile starts the app and plays');

  // Nonsense is ignored.
  await page.evaluate(() => sessionStorage.setItem('chosen', '../../Users?x='));
  await page.reload(); await wait(900);
  assert(await depth() === 1 && !(await page.$('.player')));
  step('a strange request is ignored');

  // Signing out takes the titles away, and nothing that was waiting is sent afterwards.
  await page.evaluate(() => sessionStorage.removeItem('chosen'));
  await page.reload(); await wait(900); await launches();
  await page.evaluate(() => {
    const wait = window.setTimeout;
    window.waiting = [];
    window.setTimeout = (f, ms) => { if (ms > 60000) return window.waiting.push(f); return wait(f, ms); };
    S.jf.resume = () => Promise.resolve([]); // something has changed
    return S.preview.refresh();
  });
  assert.strictEqual(await page.evaluate(() => window.waiting.length), 1);
  await launches();
  await page.evaluate(() => { [...document.querySelectorAll('.nav-item')].find((n) => n.textContent === 'Inställningar').onSelect(); });
  await wait();
  await page.evaluate(() => { [...document.querySelectorAll('.button')].find((n) => n.textContent === 'Logga ut').onSelect(); });
  await wait(700);
  assert((await page.textContent('#screens')).includes('Logga in med Quick Connect'));
  await page.evaluate(() => window.waiting.forEach((f) => f()));
  sent = await launches();
  assert.deepStrictEqual(sent.map((l) => l.data[0].value[0]), ['{"sections":[]}']);
  step('signing out clears the home screen');

  assert.deepStrictEqual(errors, []);
  console.log('ALL PASSED');
  await browser.close(); mock.close();
})().catch((e) => { console.error('FAIL', e.message); process.exit(1); });
