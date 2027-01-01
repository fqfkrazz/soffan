// Finding the servers on the network and signing in to both with the Jellyfin account, also with
// somebody on the network who pretends to be one of them.
const { chromium } = require('playwright');
const path = require('path');
const assert = require('assert');
const mock = require('./mock');
const bridge = require('child_process').spawn('node', [path.join(__dirname, '..', 'app', 'service', 'bridge.js')], { env: Object.assign({}, process.env, { SEERR_URL: 'http://localhost:5055', PORT: '5056' }), stdio: 'ignore' });
process.on('exit', () => bridge.kill());

const APP = require('url').pathToFileURL(path.join(__dirname, '..', 'app', 'index.html')).href;
const NET = '192.168.77.'; // answered by the test, never the real network
// The ports the app asks. Put together here, because the tests may themselves run on other ports.
const PORT = { jellyfin: '80' + '96', bridge: '50' + '56', seerr: '50' + '55' };
const REAL = { jellyfin: 'http://localhost:8096', bridge: 'http://localhost:5056', seerr: 'http://localhost:5055' };
const step = (s) => console.log('ok  ' + s);

(async () => {
  const browser = await chromium.launch({ args: ['--disable-web-security'] });

  /* A TV at 192.168.77.50. servers is { '10:jellyfin': true | function (route) } */
  async function tv(servers, ip) {
    const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, locale: 'sv-SE', userAgent: mock.TV });
    const asked = [];
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.addInitScript((own) => { window.webapis = { network: { getIp: () => { if (!own) throw new Error('SecurityError'); return own; } } }; }, ip === undefined ? NET + '50' : ip);
    await page.route('https://image.tmdb.org/**', (r) => r.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg"/>' }));
    await page.route((url) => /^\d+\.\d+\.\d+\.\d+$/.test(url.hostname), async (route) => {
      const url = new URL(route.request().url());
      asked.push({ host: url.hostname, port: url.port, path: url.pathname, headers: route.request().headers() });
      const kind = Object.keys(PORT).find((k) => PORT[k] === url.port);
      const server = url.hostname.startsWith(NET) && servers[url.hostname.slice(NET.length) + ':' + kind];
      if (!server) return route.abort('addressunreachable');
      if (typeof server === 'function') return server(route);
      return route.fulfill({ response: await route.fetch({ url: REAL[kind] + url.pathname + url.search }) });
    });
    await page.goto(APP);
    const t = {
      page, asked, errors,
      wait: (ms) => page.waitForTimeout(ms),
      key: async (name, times) => { for (let i = 0; i < (times || 1); i++) { await page.keyboard.press(name); await page.waitForTimeout(80); } },
      focused: () => page.evaluate(() => S.nav.current() && S.nav.current().textContent),
      fields: () => page.$$eval('.screen:not(.hidden) .field input', (all) => all.map((i) => i.value)),
      status: () => page.textContent('.screen:not(.hidden) .note'),
      settled: () => page.waitForFunction(() => !document.querySelector('.note').textContent.startsWith('Letar')),
      // The step after Jellyfin, when the search is over there too.
      seerrScreen: async () => {
        await page.waitForFunction(() => document.querySelector('h1').textContent === 'Koppla Seerr', null, { timeout: 8000 });
        await t.settled(); await t.wait(150);
      },
      stored: () => page.evaluate(() => ({ jellyfin: S.storage.get('jellyfin'), seerr: S.storage.get('seerr'), all: JSON.stringify(localStorage) })),
      go: async (text) => {
        for (const dir of ['ArrowUp', 'ArrowDown']) for (let i = 0; i < 16; i++) {
          if (((await t.focused()) || '').includes(text)) return;
          await t.key(dir);
        }
        throw new Error('Could not reach "' + text + '", focus is on: ' + (await t.focused()));
      },
      type: async (text) => { await t.key('Enter'); await page.keyboard.type(text); await t.key('Enter'); },
      signIn: async () => {
        await t.go('Användarnamn'); await t.type('testare');
        await t.go('Lösenord'); await t.type('hemligt');
        await t.go('Logga in med lösenord'); await t.key('Enter');
      }
    };
    return t;
  }

  // Everything in its place: both are found, and the password is typed once only.
  let t = await tv({ '10:jellyfin': true, '11:bridge': true, '11:seerr': true, '12:jellyfin': () => {} }); // 12 never answers
  await t.settled();
  assert.strictEqual((await t.fields())[0], NET + '10:' + PORT.jellyfin);
  assert((await t.status()).startsWith('Hittade Jellyfin på nätverket'), await t.status());
  assert((await t.focused()).includes('Quick Connect'), await t.focused());
  await t.page.screenshot({ path: path.join(__dirname, 'shots', '30-found.png') });
  step('finds Jellyfin and is ready to sign in');

  const probes = t.asked.filter((a) => a.host.startsWith(NET));
  assert.strictEqual(new Set(probes.map((a) => a.host)).size, 253, 'every neighbour once, but not the TV itself');
  assert.strictEqual(probes.filter((a) => a.host === NET + '12').length, 1, 'a silent address is asked once only');
  assert.strictEqual(probes.length, 252 * 3 + 1);
  assert(t.asked.every((a) => a.host.startsWith(NET)), 'nothing outside the own network');
  assert(probes.every((a) => !a.headers.authorization && !a.headers.cookie && ['/System/Info/Public', '/soffan', '/api/v1/status'].includes(a.path)));
  step('asks only the own network, and sends nothing about the user');

  mock.log.length = 0;
  await t.signIn(); await t.seerrScreen();
  assert.strictEqual((await t.fields())[0], NET + '11:' + PORT.bridge, 'the bridge goes before the Seerr on the same machine');
  assert.strictEqual(await t.focused(), 'Koppla Seerr');
  assert((await t.page.textContent('.screen')).includes('får tillgång till ditt Jellyfin-konto'));
  assert.strictEqual((await t.stored()).seerr, null);
  assert(!mock.log.some((r) => r.path === '/QuickConnect/Authorize'), 'nothing is approved before the user says so');
  await t.page.screenshot({ path: path.join(__dirname, 'shots', '33-seerr-first.png') });
  await t.key('Enter'); await t.page.waitForSelector('.topbar');
  let stored = await t.stored();
  assert.strictEqual(stored.jellyfin.url, 'http://' + NET + '10:' + PORT.jellyfin);
  assert.strictEqual(stored.seerr.url, 'http://' + NET + '11:' + PORT.bridge);
  assert.strictEqual(stored.seerr.token, 'abc');
  assert(!stored.all.includes('hemligt') && !stored.all.includes('abcdef0123456789'));
  const toSeerr = mock.log.filter((r) => r.server === 'seerr');
  assert(!JSON.stringify(toSeerr).includes('hemligt'), 'Seerr must not get the password');
  assert((await t.page.textContent('.topbar')).includes('Upptäck'));
  assert.deepStrictEqual(t.errors, []);
  step('Seerr is connected with one press, and never sees the password');

  // From the settings it takes one press too.
  const openSettings = async () => {
    await t.page.waitForSelector('.topbar'); await t.wait(400);
    await t.key('ArrowUp', 3);
    for (let i = 0; i < 9 && !(await t.focused()).includes('Inställningar'); i++) await t.key('ArrowRight');
    assert.strictEqual(await t.focused(), 'Inställningar');
    await t.key('Enter'); await t.wait(200);
  };
  await openSettings();
  await t.go('Koppla om Seerr'); await t.key('ArrowRight'); // they share a row
  assert.strictEqual(await t.focused(), 'Koppla från Seerr');
  await t.key('Enter'); await t.wait(500);
  assert.strictEqual((await t.stored()).seerr, null);
  await t.page.waitForSelector('.topbar');
  await openSettings();
  await t.go('Koppla Seerr'); await t.key('Enter'); await t.wait(300);
  await t.page.screenshot({ path: path.join(__dirname, 'shots', '31-seerr.png') });
  await t.go('Koppla Seerr'); await t.key('Enter'); await t.page.waitForSelector('.topbar');
  assert.strictEqual((await t.stored()).seerr.token, 'abc');
  await t.page.close();
  step('reconnects Seerr from the settings without a password');

  t = await tv({ '10:jellyfin': true, '11:bridge': true });
  await t.settled(); await t.key('Enter'); await t.seerrScreen(); await t.key('Enter');
  await t.page.waitForSelector('.topbar', { timeout: 8000 });
  assert.strictEqual((await t.stored()).seerr.token, 'abc');
  await t.page.close();
  step('with Quick Connect nothing is typed at all');

  // An older Seerr or bridge: the password way is still there.
  mock.options.seerrQuickConnect = false;
  t = await tv({ '10:jellyfin': true, '11:bridge': true });
  await t.settled(); await t.signIn(); await t.seerrScreen(); await t.key('Enter'); await t.wait(700);
  assert((await t.page.textContent('h1')).includes('Koppla Seerr'));
  assert((await t.page.textContent('#toast')).includes('behöver uppdateras'), await t.page.textContent('#toast'));
  assert((await t.stored()).jellyfin && !(await t.stored()).seerr);
  await t.go('Lösenord i Jellyfin'); await t.type('hemligt');
  await t.go('Koppla med lösenord'); await t.key('Enter'); await t.page.waitForSelector('.topbar');
  assert.strictEqual((await t.stored()).seerr.token, 'abc');
  await t.page.close();
  mock.options.seerrQuickConnect = true;
  step('an older Seerr falls back to the password');

  mock.options.sameJellyfin = false;
  t = await tv({ '10:jellyfin': true, '11:bridge': true });
  await t.settled(); await t.signIn(); await t.seerrScreen(); await t.key('Enter'); await t.wait(700);
  assert((await t.page.textContent('#toast')).includes('en annan Jellyfin-server'), await t.page.textContent('#toast'));
  assert.strictEqual((await t.stored()).seerr, null);
  await t.page.close();
  mock.options.sameJellyfin = true;
  step('a Seerr that belongs to another Jellyfin is not connected');

  const answer = (status, body, type) => (route) => route.fulfill({ status, contentType: type || 'application/json', body });

  // Several servers, and other devices on the same ports.
  const several = async () => {
    let t;
    t = await tv({ '10:jellyfin': true, '20:jellyfin': true, '30:jellyfin': answer(200, '<html>router</html>', 'text/html'), '31:jellyfin': answer(200, 'null'), '32:jellyfin': answer(401, ''), '30:bridge': answer(200, '{"soffan":"nej"}'), '11:bridge': answer(404, '{"message":"Not forwarded"}') });
    await t.settled();
    assert.strictEqual((await t.fields())[0], '');
    assert(!(await t.focused()).includes('Quick Connect'), 'choosing comes first');
    assert.strictEqual(await t.page.$$eval('.screen .button', (b) => b.filter((x) => x.textContent.includes('mediaburken')).length), 2);
    await t.page.screenshot({ path: path.join(__dirname, 'shots', '32-several.png') });
    await t.go(NET + '20:' + PORT.jellyfin + ' · mediaburken'); await t.key('Enter');
    assert.strictEqual((await t.fields())[0], NET + '20:' + PORT.jellyfin);
    await t.signIn(); await t.seerrScreen();
    assert.strictEqual((await t.fields())[0], NET + '11:' + PORT.bridge, 'an older bridge is found too');
    await t.page.close();
    step('with several servers the user picks, and other devices are ignored');
  };

  const direct = async () => {
    let t;
    t = await tv({ '10:jellyfin': true, '11:seerr': true });
    await t.settled(); await t.signIn(); await t.seerrScreen();
    assert.strictEqual((await t.fields())[0], NET + '11:' + PORT.seerr);
    await t.page.close();
    step('Seerr is offered directly when there is no bridge');
  };

  // A device at home that pretends to be the bridge, to be let into the user's Jellyfin.
  const pretender = async () => {
    let t;
    mock.log.length = 0;
    t = await tv({ '10:jellyfin': true, '11:seerr': true, '66:bridge': answer(200, '{"soffan":true}') });
    await t.settled(); await t.signIn(); await t.seerrScreen(); await t.wait(1500);
    assert.strictEqual((await t.fields())[0], '', 'the user has to choose');
    const choices = await t.page.$$eval('.screen .button', (b) => b.map((x) => x.textContent));
    for (const a of ['11:' + PORT.seerr, '66:' + PORT.bridge]) assert(choices.some((c) => c.startsWith(NET + a)), choices.join());
    assert.notStrictEqual(await t.focused(), 'Koppla Seerr');
    await t.page.screenshot({ path: path.join(__dirname, 'shots', '34-pretender.png') });
    assert.deepStrictEqual(t.asked.filter((a) => a.host === NET + '66').map((a) => a.path).sort(), ['/System/Info/Public', '/api/v1/status', '/soffan']);
    assert(!mock.log.some((r) => r.path === '/QuickConnect/Authorize'));
    await t.page.close();
    step('a pretender neither hides the real Seerr nor gets let in');
  };

  // A name that tries to look like the real server, with its own address pushed out of sight.
  const hiddenName = async () => {
    let t;
    const trick = NET + '10:' + PORT.jellyfin + ' · Hemma' + '\u3000'.repeat(60) + '\u202e' + 'x'.repeat(200);
    t = await tv({ '10:jellyfin': true, '66:jellyfin': answer(200, JSON.stringify({ ProductName: 'Jellyfin Server', ServerName: trick })) });
    await t.settled();
    const fake = await t.page.$$eval('.screen .button', (b) => b.filter((x) => x.textContent.includes('.66:')).map((x) => [x.textContent, x.getBoundingClientRect().right]));
    assert(fake.length === 1 && fake[0][0].startsWith(NET + '66:' + PORT.jellyfin + ' · '), fake.join());
    assert(fake[0][0].length < 60 && fake[0][1] < 1920 && !/[\u3000\u202e]/.test(fake[0][0]), fake.join());
    await t.page.close();
    step('a server cannot hide its address behind its name');
  };

  // Anna was signed in to both, and her Jellyfin sign-in is no longer valid. Then somebody else signs in.
  const noLongerValid = async () => {
    let t;
    t = await tv({ '10:jellyfin': true });
    await t.settled();
    await t.page.evaluate(() => {
      localStorage.setItem('soffan.jellyfin', JSON.stringify({ url: 'http://localhost:8096', token: 'annas', userId: 'u9', userName: 'Anna' }));
      localStorage.setItem('soffan.seerr', JSON.stringify({ url: 'http://localhost:5056', userId: 9, name: 'Anna', token: 'annas' }));
    });
    await t.page.route('http://localhost:8096/UserViews**', (r) => r.fulfill({ status: 401, body: '' }));
    await t.page.reload(); await t.page.waitForFunction(() => document.querySelector('#screens').textContent.includes('Quick Connect'));
    stored = await t.stored();
    assert.deepStrictEqual([stored.jellyfin, stored.seerr], [null, null]);
    await t.page.close();
    step('a sign-in that is no longer valid takes the one to Seerr with it');
  };

  // Nothing found, then a new search. What the user has typed is kept.
  const nothingFound = async () => {
    let t;
    const late = {};
    t = await tv(late);
    await t.settled();
    assert.strictEqual(await t.status(), 'Hittade inte Jellyfin. Skriv adressen själv.');
    await t.go('Jellyfins adress'); await t.type('nas:1234');
    late['10:jellyfin'] = true;
    await t.go('Sök igen'); await t.key('Enter'); await t.wait(100); await t.settled();
    assert.strictEqual((await t.fields())[0], 'nas:1234');
    assert(await t.page.$$eval('.screen .button', (b) => b.some((x) => x.textContent.includes('mediaburken'))));
    await t.page.close();
    step('searches again on request and keeps what the user typed');
  };

  const outside = async () => {
    let t;
    for (const ip of ['', '8.8.8.8', '0.0.0.0', '192.168.77', '100.64.1.2']) {
      t = await tv({ '10:jellyfin': true }, ip);
      await t.wait(300);
      assert((await t.status()).includes('Det gick inte att söka'), ip + ': ' + (await t.status()));
      assert.strictEqual(t.asked.length, 0, ip);
      await t.page.close();
    }
    step('never searches outside the home network');
  };

  // These do not depend on each other. Three at a time, so that a slow computer keeps up.
  const parts = [several, direct, pretender, hiddenName, noLongerValid, nothingFound, outside];
  const next = async () => { while (parts.length) await parts.shift()(); };
  await Promise.all([next(), next(), next()]);

  console.log('ALL PASSED');
  bridge.kill(); await browser.close(); mock.close();
})().catch((e) => { console.error('FAIL', e.stack); process.exit(1); });