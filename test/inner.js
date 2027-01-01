// The bridge inside the app: Seerr without anything installed on the server. Tizen is faked, but the
// background service is the real one, in a process that comes and goes as on a TV.
const { chromium } = require('playwright');
const { fork, spawn } = require('child_process');
const os = require('os');
const path = require('path');
const assert = require('assert');
const mock = require('./mock');
const step = (s) => console.log('ok  ' + s);

const bridge = spawn('node', [path.join(__dirname, '..', 'app', 'service', 'bridge.js')], { env: Object.assign({}, process.env, { SEERR_URL: 'http://localhost:5055', PORT: '5056' }), stdio: 'ignore' });
process.on('exit', () => { bridge.kill(); tv.end(); });

/* The TV: starts the service when it is asked to, and can end it at any time. */
const tv = {
  service: null, launches: [], said: [], ignore: 0,
  launch(data) {
    tv.launches.push(data);
    if (tv.ignore > 0) { tv.ignore -= 1; return; }
    if (!tv.service) {
      const mine = tv.service = fork(path.join(__dirname, 'tv-service.js'), { stdio: 'inherit' });
      mine.on('message', (m) => {
        tv.said.push(m);
        if (m.port && tv.page) tv.page.evaluate((x) => { if (window.ports[x.port]) window.ports[x.port]([{ key: 'answer', value: x.text }]); }, m).catch(() => {});
      });
      mine.on('error', () => {}); // it ended just as it was asked for something
      mine.on('exit', () => { if (tv.service === mine) tv.service = null; });
    }
    tv.service.send(data);
  },
  end() { if (tv.service) tv.service.kill(); tv.service = null; },
  settings: () => tv.launches.map((d) => d.find((x) => x.key === 'soffan.bridge')).filter(Boolean).map((x) => JSON.parse(x.value[0]))
};

function fakeTizen(works) {
  if (window.top !== window) return;
  if (!localStorage.getItem('soffan.jellyfin')) localStorage.setItem('soffan.jellyfin', JSON.stringify({ url: 'http://localhost:8096', token: 'tok', userId: 'u1', userName: 't' }));
  window.webapis = { avplay: {} };
  window.ports = {};
  window.tizen = {
    ApplicationControl: function (operation, uri, mime, category, data) { this.data = data; },
    ApplicationControlData: function (key, value) { this.key = key; this.value = value; },
    systeminfo: { getCapability: (name) => (name.endsWith('model_name') ? 'S95B' : '6.5') },
    tvinputdevice: { registerKey: () => {} },
    messageport: { requestLocalMessagePort: (name) => ({ addMessagePortListener: (listener) => { window.ports[name] = listener; } }) },
    application: {
      getCurrentApplication: () => ({ appInfo: { packageId: 'SoffanTV01' }, getRequestedAppControl: () => null, exit: () => {} }),
      launchAppControl: (control, id, ok, fail) => {
        if (!works) return fail({ name: 'NotFoundError' });
        window.launchService(JSON.parse(JSON.stringify(control.data)));
        ok();
      }
    }
  };
}

(async () => {
  const browser = await chromium.launch({ args: ['--disable-web-security'] });
  const errors = [];
  async function open(works) {
    const page = await (await browser.newContext({ viewport: { width: 1920, height: 1080 }, locale: 'sv-SE', userAgent: mock.TV })).newPage();
    page.on('pageerror', (e) => errors.push(e.message));
    await page.exposeFunction('launchService', tv.launch);
    await page.route('https://image.tmdb.org/**', (r) => r.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg"/>' }));
    await page.route('https://www.youtube.com/iframe_api', (r) => r.fulfill({ contentType: 'text/javascript', body: '' }));
    await page.addInitScript(fakeTizen, works);
    await page.goto(require('url').pathToFileURL(path.join(__dirname, '..', 'app', 'index.html')).href);
    return page;
  }
  const connect = (page, url) => page.evaluate((u) => S.seerr.signInWithJellyfin(u).then(() => 'ok', (e) => e.message), url);

  // A TV where the service cannot start. It takes a while to give up, so the rest goes on meanwhile.
  const hopeless = open(false).then((page) => connect(page, 'http://localhost:5055'));

  const page = tv.page = await open(true);
  const wait = (ms) => page.waitForTimeout(ms);
  const rowReady = (title) => page.waitForFunction((t) => [...document.querySelectorAll('.screen:not(.hidden) .row')].some((r) => r.querySelector('h2').textContent === t && r.querySelectorAll('.card').length > 1), title, { timeout: 15000 });
  await wait(500);

  assert.strictEqual(await connect(page, 'http://localhost:5055'), 'ok');
  let stored = await page.evaluate(() => S.storage.get('seerr'));
  assert.deepStrictEqual([stored.url, stored.inner, stored.token], ['http://localhost:5055', true, 'abc']);
  step('signs in to Seerr without a bridge on the server');

  const { port, key } = tv.settings().pop();
  const own = 'http://127.0.0.1:' + port;
  assert(!JSON.stringify(await page.evaluate(() => Object.assign({}, localStorage))).includes(key), 'the key is for this run only');
  assert.strictEqual((await fetch(own + '/' + key + '/api/v1/status')).status, 200);
  for (const p of ['/api/v1/status', '/soffan', '/' + key.replace(/./g, '0') + '/soffan', '/' + key, '/' + key + '/api/v1/settings/main', '/' + key + '/soffan/Soffan.wgt']) {
    assert.strictEqual((await fetch(own + p)).status, 404, p);
  }
  const web = await fetch(own + '/' + key + '/soffan', { headers: { Origin: 'http://evil.example' } });
  assert.strictEqual(web.status, 403);
  const outside = [].concat(...Object.values(os.networkInterfaces())).find((n) => n.family === 'IPv4' && !n.internal);
  if (outside) await assert.rejects(fetch('http://' + outside.address + ':' + port + '/' + key + '/soffan', { signal: AbortSignal.timeout(3000) }), 'must not be open to the network');
  step('only the app gets in: not the network, not other apps, not web pages');

  // New tiles make the service end, but not between the parts of a call.
  await page.evaluate(() => S.bridge.ready('http://localhost:5055')); // the first tiles may have ended it already
  const now = tv.settings().pop();
  tv.launch([{ key: 'soffan.preview', value: [JSON.stringify({ sections: [] })] }]);
  for (let i = 0; i < 10; i++) {
    assert.strictEqual((await fetch('http://127.0.0.1:' + now.port + '/' + now.key + '/soffan').catch((e) => e)).status, 200, 'gone while in use, call ' + i);
    await wait(150);
  }
  for (let i = 0; tv.service && i < 40; i++) await wait(100);
  assert(!tv.service, 'the tiles show only after the service has ended');
  step('the service waits for the one who uses the bridge, and ends after that');

  tv.end(); await wait(200);
  tv.launches.length = tv.said.length = 0;
  await page.reload();
  await rowReady('Trendar just nu');
  await rowReady('Populära filmer');
  await wait(1500);
  assert(tv.said.some((m) => m.tiles), 'the home screen still gets its tiles');
  assert(await page.evaluate(() => S.seerr.version()) === '3.5.2');
  step('works after a restart, also when the tiles for the home screen end the service');

  // When the service leaves, any app on the TV can take its port. Nothing may be sent there again.
  const gone = tv.said.filter((m) => m.port === 'soffan.bridge.answer').map((m) => m.text);
  assert(gone.length && gone.every((text) => /^gone \d+$/.test(text)), JSON.stringify(tv.said));
  const used = tv.settings().map((s) => s.port);
  assert.strictEqual(used.filter((p) => 'gone ' + p === gone[0]).length, 1, 'a port that was left must not be used again: ' + used + ' ' + gone);
  step('a port the service has left is not used again');

  // The TV may end the service at any time.
  tv.end(); await wait(200);
  await page.evaluate(() => { [...document.querySelectorAll('.nav-item')].find((n) => n.textContent === 'Upptäck').onSelect(); });
  await rowReady('Serier med högst betyg');
  assert(!(await page.isVisible('#toast:not(.hidden)')), await page.textContent('#toast'));
  tv.end(); await wait(200);
  await page.evaluate(() => S.seerr.request('movie', 900));
  assert.strictEqual(mock.log.filter((r) => r.path === '/request' && r.method === 'POST').length, 1, 'a wish is sent once');
  step('starts again by itself when the TV has ended it');

  tv.end(); await wait(200);
  await page.evaluate(() => S.screens.media('movie', 900));
  await page.waitForFunction(() => [...document.querySelectorAll('.screen:not(.hidden) .button')].some((b) => b.textContent === '▶ Trailer'));
  tv.end(); await wait(200);
  await page.evaluate(() => { [...document.querySelectorAll('.screen:not(.hidden) .button')].find((b) => b.textContent === '▶ Trailer').onSelect(); });
  await page.waitForSelector('.trailer-frame', { timeout: 10000 }); await wait(500);
  const frame = page.frames().find((f) => f.url().includes('/trailer/'));
  assert(/^http:\/\/127\.0\.0\.1:\d+\/trailer\/blocked0001$/.test(frame.url()), 'the page with YouTube must not see the key: ' + frame.url());
  assert(await frame.$('#player'));
  await page.keyboard.press('Escape');
  step('trailers work too, and YouTube never sees the key');

  // Something else may be using the port, or the launch may get lost.
  tv.end(); await wait(200);
  tv.launches.length = 0; tv.ignore = 1;
  assert.strictEqual(await page.evaluate(() => S.seerr.version()), '3.5.2');
  const ports = tv.settings().map((s) => s.port);
  assert(ports.length === 2 && ports[0] !== ports[1], ports.join());
  step('tries another port when nothing answers');

  tv.launches.length = 0;
  assert.strictEqual(await connect(page, 'http://localhost:5056'), 'ok');
  stored = await page.evaluate(() => S.storage.get('seerr'));
  assert.deepStrictEqual([stored.url, stored.inner], ['http://localhost:5056', false]);
  assert.strictEqual(tv.settings().length, 0);
  step('a bridge on the server is used when there is one');

  const said = await hopeless;
  assert(said.includes('startade inte (NotFoundError)'), said);
  step('tells why when the service cannot start');

  assert.deepStrictEqual(errors, []);
  console.log('ALL PASSED');
  tv.end(); bridge.kill(); await browser.close(); mock.close();
  process.exit(0);
})().catch((e) => { console.error('FAIL', e.stack.split('\n').slice(0, 6).join('\n')); process.exit(1); });
