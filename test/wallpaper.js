// The backgrounds that the user makes: colors, and a picture sent from a phone. The background service is the
// real one, and the phone is another browser that reaches it over the network.
const { chromium } = require('playwright');
const { fork } = require('child_process');
const http = require('http');
const os = require('os');
const path = require('path');
const assert = require('assert');
const mock = require('./mock');
const step = (s) => console.log('ok  ' + s);

const outside = [].concat(...Object.values(os.networkInterfaces())).find((n) => n.family === 'IPv4' && !n.internal && /^(10|192\.168|172\.(1[6-9]|2\d|3[01]))\./.test(n.address));
const IP = outside ? outside.address : '127.0.0.1';
const tv = {
  service: null, wanted: [], broken: false,
  launch(data) {
    data.filter((d) => d.key === 'soffan.upload').forEach((d) => tv.wanted.push(JSON.parse(d.value[0])));
    if (tv.broken) return;
    if (!tv.service) {
      const mine = tv.service = fork(path.join(__dirname, 'tv-service.js'), { stdio: 'inherit' });
      mine.on('error', () => {});
      mine.on('message', () => {});
      mine.on('exit', () => { if (tv.service === mine) tv.service = null; });
    }
    tv.service.send(data);
  }
};
process.on('exit', () => { if (tv.service) tv.service.kill(); });

function fakeTizen(ip) {
  if (!sessionStorage.getItem('signedOut')) localStorage.setItem('soffan.jellyfin', JSON.stringify({ url: 'http://localhost:8096', token: 'tok', userId: 'u1', userName: 'Testare' }));
  window.webapis = { avplay: {}, network: { getIp: () => ip } };
  window.tizen = {
    ApplicationControl: function (operation, uri, mime, category, data) { this.data = data; },
    ApplicationControlData: function (key, value) { this.key = key; this.value = value; },
    systeminfo: { getCapability: () => '' },
    tvinputdevice: { registerKey: () => {} },
    messageport: { requestLocalMessagePort: () => ({ addMessagePortListener: () => {} }) },
    application: {
      getCurrentApplication: () => ({ appInfo: { packageId: 'SoffanTV01' }, getRequestedAppControl: () => null, exit: () => {} }),
      launchAppControl: (control, id, ok) => { window.launchService(JSON.parse(JSON.stringify(control.data))); ok(); }
    }
  };
}

/* A call to the page, with any headers. Gives the status, or the kind of failure. */
function call(host, options, body) {
  const at = tv.wanted[tv.wanted.length - 1];
  return new Promise((resolve) => {
    const req = http.request(Object.assign({ host, port: at.port, path: '/', agent: false }, options), (res) => { res.resume(); res.on('end', () => resolve(res.statusCode)); });
    req.on('error', (e) => resolve(e.code));
    req.setTimeout(3000, () => { req.destroy(); resolve('timeout'); });
    req.end(body);
  });
}

(async () => {
  const browser = await chromium.launch({ args: ['--disable-web-security'] });
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, locale: 'sv-SE', userAgent: mock.TV });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.exposeFunction('launchService', tv.launch);
  await page.addInitScript(fakeTizen, IP);
  const wait = (ms) => page.waitForTimeout(ms || 400);
  const key = async (n, times) => { for (let i = 0; i < (times || 1); i++) { await page.keyboard.press(n); await wait(80); } };
  const press = async (text) => { await page.evaluate((t) => S.nav.focus([...document.querySelectorAll('.focusable')].find((n) => n.offsetWidth > 0 && n.textContent.includes(t))), text); await key('Enter'); await wait(300); };
  const open = async () => { await page.goto(require('url').pathToFileURL(path.join(__dirname, '..', 'app', 'index.html')).href); await wait(1500); };
  const shot = (name) => page.screenshot({ path: path.join(__dirname, 'shots', name + '.png') });
  const behind = () => page.$$eval('#background > *', (n) => n.filter((x) => x.style.opacity !== '0').map((x) => ({ tag: x.tagName, fit: getComputedStyle(x).objectFit, show: Number(x.style.opacity), look: x.style.background, src: (x.src || '').slice(0, 30) })));
  const screen = () => page.textContent('.screen:not(.hidden)');
  const service = async (there) => { for (let i = 0; !!tv.service !== there && i < 60; i++) await wait(100); return !!tv.service; };
  // The contrast of the small grey texts with what is behind them. 4.5 is the limit for ordinary text.
  const contrast = (colors) => page.evaluate((list) => {
    const light = (c) => c.map((v) => v / 255).map((v) => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4))).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
    const text = light(getComputedStyle(document.querySelector('.card-sub')).color.match(/\d+/g).slice(0, 3).map(Number));
    return Math.min(...list.map((c) => (text + 0.05) / (light(c) + 0.05)));
  }, colors);

  await open();
  await press('Inställningar'); await press('Bakgrund: Bilder från biblioteket');
  await press('Tonade färger');
  let now = await behind();
  const rgb = (s) => s.match(/rgb\([^)]+\)/g) || [];
  assert(now.length === 1 && now[0].tag === 'DIV' && rgb(now[0].look).length === 3, JSON.stringify(now));
  const palette = await page.evaluate(() => Object.values(S.background.colors).map((c) => [1, 3, 5].map((i) => parseInt(c.substr(i, 2), 16))));
  const lowest = await contrast(palette);
  assert(palette.length === 12 && lowest >= 4.5, 'a color is too light for the texts: ' + lowest);
  await wait(1600); await shot('70-colors');
  step('colors that blend, each dark enough for the texts');

  const swatch = async (n) => { await page.evaluate((i) => S.nav.focus(document.querySelectorAll('.swatch')[i]), n); await key('Enter'); await wait(200); };
  const numbers = () => page.$$eval('.swatch', (n) => n.map((x) => x.textContent).join(','));
  assert.strictEqual(await numbers(), '3,,,,,,1,,2,,,');
  await swatch(6); await swatch(8); await swatch(3);
  assert.strictEqual(await numbers(), '1,,,2,,,,,,,,');
  await wait(1700);
  now = await behind();
  assert(now.length === 1 && rgb(now[0].look).join() === 'rgb(140, 29, 58),rgb(15, 81, 48)', JSON.stringify(now));
  await swatch(3);
  assert.strictEqual(rgb((await behind()).pop().look).length, 2, 'one color fades into the dark');
  await swatch(0); await wait(1700);
  assert.deepStrictEqual((await behind()).map((b) => b.look), [''], 'no colors is plain');
  await swatch(4); await swatch(9);
  await key('ArrowUp'); await key('Escape');
  assert.strictEqual(await page.evaluate(() => S.nav.current().textContent), 'Bakgrund: Tonade färger');
  await open();
  assert.strictEqual(rgb((await behind())[0].look).length, 2);
  step('colors are added and taken away in order, and remembered');

  // The phone.
  await press('Inställningar'); await press('Bakgrund: Tonade färger'); await press('Egen bild');
  assert.deepStrictEqual(await behind(), []);
  assert.strictEqual(tv.wanted.length, 0, 'nothing opens before the user asks for it');
  await press('Hämta en bild från mobilen');
  await page.waitForSelector('.qr canvas', { timeout: 8000 });
  const at = tv.wanted[0];
  assert((await screen()).includes(`Eller gå till ${IP}:${at.port} och skriv ${at.code}`), await screen());
  await shot('71-phone-code');
  const code = { 'X-Soffan-Code': at.code, 'Content-Type': 'image/jpeg' };
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0]);
  const send = (headers, body) => call(IP, { method: 'POST', path: '/picture', headers }, body || jpeg);
  assert.strictEqual(await call(IP, { headers: { Host: 'tv.evil.example:' + at.port } }), 403);
  assert.strictEqual(await send(Object.assign({ Origin: 'http://evil.example' }, code)), 403);
  assert.strictEqual(await call(IP, { path: '/../config.xml' }), 404);
  assert.strictEqual(await call(IP, { method: 'OPTIONS', path: '/picture' }), 404, 'other web pages get no permission');
  if (outside) assert.strictEqual(await call(IP, { path: '/' + at.key + '/picture' }), 404, 'the picture is for the app only, even with the key');
  assert.strictEqual(await call('127.0.0.1', { path: '/' + '0'.repeat(32) + '/picture' }), 404);
  assert.strictEqual(await send(code, Buffer.from('<svg onload="alert(1)"></svg>')), 415);
  assert([ 'ECONNRESET', 'EPIPE', 'ECONNABORTED' ].includes(await send(code, Buffer.alloc(4 * 1024 * 1024, 1))), 'a large file is cut off');
  assert.strictEqual(await send({ 'X-Soffan-Code': '000000' }), 403);
  step('the page for the phone refuses strangers, other web pages and what is not a picture');

  // A bright picture, larger than what is sent on. The link with the code comes from the QR code.
  const phone = await (await browser.newContext({ viewport: { width: 390, height: 800 }, locale: 'sv-SE' })).newPage();
  phone.on('pageerror', (e) => errors.push('phone: ' + e.message));
  phone.on('console', (m) => { if (m.type() === 'error' && !/403|favicon/.test(m.text() + m.location().url)) errors.push('phone: ' + m.text()); });
  const drawn = async (w, h, color) => Buffer.from((await page.evaluate(([w, h, color]) => {
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const x = c.getContext('2d'); x.fillStyle = color; x.fillRect(0, 0, w, h); x.fillStyle = '#d33'; x.fillRect(w / 4, h / 4, w / 2, h / 2);
    return c.toDataURL('image/png').split(',')[1];
  }, [w, h, color])), 'base64');
  // Like a photo with much in it, so that the phone has more to send than fits in one go.
  const photo = Buffer.from((await page.evaluate(() => {
    const c = document.createElement('canvas'); c.width = 2400; c.height = 1800;
    const x = c.getContext('2d'); const d = x.createImageData(2400, 1800);
    for (let i = 0; i < d.data.length; i++) d.data[i] = i % 4 === 3 ? 255 : Math.random() * 255;
    x.putImageData(d, 0, 0);
    return c.toDataURL('image/jpeg', 0.8).split(',')[1];
  })), 'base64');
  const link = `http://${IP}:${at.port}/`;
  await phone.goto(link); await wait(300);
  assert((await phone.textContent('body')).includes('En bild till TV:n') && await phone.isVisible('#code'));
  await phone.fill('#code', '111111');
  await phone.setInputFiles('#file', { name: 'a.jpg', mimeType: 'image/jpeg', buffer: photo });
  await phone.waitForFunction(() => document.getElementById('status').textContent === 'Det är inte koden som står på TV:n.', null, { timeout: 12000 });
  await phone.setInputFiles('#file', { name: 'a.txt', mimeType: 'text/plain', buffer: Buffer.from('hej') });
  await phone.waitForFunction(() => document.getElementById('status').textContent.startsWith('Mobilen kan inte'));
  await phone.goto('about:blank'); await phone.goto(link + '#' + at.code); await wait(300);
  assert(!(await phone.isVisible('#code')), 'the code comes with the link');
  await phone.screenshot({ path: path.join(__dirname, 'shots', '72-phone.png') });
  await phone.setInputFiles('#file', { name: 'a.png', mimeType: 'image/png', buffer: await drawn(4000, 3000, '#fff') });
  await phone.waitForFunction(() => document.getElementById('status').textContent === 'Klart! Bilden är på TV:n.');
  await page.waitForFunction(() => document.querySelector('#background img')); await wait(1700);
  now = await behind();
  assert(now.length === 1 && now[0].src.startsWith('data:image/jpeg;base64,') && now[0].fit === 'cover', JSON.stringify(now));
  assert(now[0].show >= 0.24 && now[0].show < 0.26, 'a white picture has to be dim: ' + now[0].show);
  assert.deepStrictEqual(await page.evaluate(() => { const i = document.querySelector('#background img'); return [i.naturalWidth, i.naturalHeight]; }), [2560, 1920]);
  assert(!(await page.isVisible('#toast:not(.hidden)')));
  await shot('73-own-picture');
  assert.strictEqual(await service(false), false, 'the service leaves when the picture is here');
  assert.strictEqual(await call(IP, {}), 'ECONNREFUSED');
  step('a picture chosen on the phone becomes the background, and then the page is gone');

  for (const [name, fit] of [['Sträck ut', 'fill'], ['Originalstorlek', 'none'], ['Visa hela bilden', 'contain']]) {
    await press(name);
    assert.strictEqual((await behind())[0].fit, fit);
    assert((await screen()).includes('● ' + name));
  }
  await open();
  now = await behind();
  assert(now[0].fit === 'contain' && now[0].src.startsWith('data:image/jpeg'), JSON.stringify(now));
  const strength = (color) => page.evaluate((color) => new Promise((resolve) => {
    const c = document.createElement('canvas'); c.width = 640; c.height = 360;
    const x = c.getContext('2d'); x.fillStyle = color; x.fillRect(0, 0, 640, 360);
    S.background.setPicture(c.toDataURL('image/jpeg', 0.9));
    setTimeout(() => resolve(Number([...document.querySelectorAll('#background img')].pop().style.opacity)), 400);
  }), color);
  const mixed = (c, share) => [16, 18, 26].map((v, i) => v + (c[i] - v) * share);
  for (const [color, parts, least, most] of [['rgb(20,30,40)', [20, 30, 40], 0.59, 0.61], ['rgb(120,130,140)', [120, 130, 140], 0.3, 0.6], ['rgb(255,255,255)', [255, 255, 255], 0.24, 0.24]]) {
    const show = await strength(color);
    assert(show >= least && show <= most, color + ' ' + show);
    assert(await contrast([mixed(parts, show)]) >= 4.45, color + ' at ' + show);
  }
  step('the picture can be stretched, whole or in its own size, and shows as much as the texts allow');

  // Leaving the page closes it, without anybody having to say so. Meanwhile, five wrong codes close another.
  await press('Inställningar'); await press('Bakgrund: Egen bild');
  await press('Hämta en annan bild'); await page.waitForSelector('.qr canvas', { timeout: 8000 });
  const again = tv.wanted[tv.wanted.length - 1];
  assert(again.code !== at.code && again.key !== at.key, 'a new code every time');
  const wrong = [];
  for (let i = 0; i < 5; i++) wrong.push(await send({ 'X-Soffan-Code': String(100000 + i) }));
  assert.deepStrictEqual(wrong, [403, 403, 403, 403, 403]);
  assert([ 'ECONNREFUSED', 'ECONNRESET' ].includes(await send({ 'X-Soffan-Code': again.code })), 'it takes no more after five wrong codes');
  await page.waitForFunction(() => document.getElementById('toast').textContent === 'Sidan för mobilen har stängts. Försök igen.', null, { timeout: 9000 });
  assert.strictEqual((await behind()).length, 1, 'the old picture stays');
  step('five wrong codes close the page, and the app says so');

  await wait(1800); // the service does not start again while it is on its way out
  await press('Hämta en annan bild'); await page.waitForSelector('.qr canvas', { timeout: 12000 });
  await key('Escape');
  assert.strictEqual(await page.evaluate(() => S.nav.current().textContent), 'Bakgrund: Egen bild');
  const left = Date.now();
  while (tv.service && Date.now() - left < 20000) await wait(200);
  assert(!tv.service && Date.now() - left > 8000, 'the page should close by itself when the user has left');
  step('the page closes by itself when the user leaves');

  tv.broken = true; tv.wanted.length = 0;
  await press('Bakgrund: Egen bild'); await press('Hämta en annan bild');
  await page.waitForFunction(() => document.getElementById('toast').textContent.startsWith('Sidan för mobilen kunde inte öppnas'), null, { timeout: 20000 });
  assert.strictEqual(new Set(tv.wanted.map((w) => w.port)).size, 3, 'another port for each attempt');
  step('tells when the page cannot be opened');

  await press('Ta bort bilden');
  assert.deepStrictEqual([await behind(), await page.evaluate(() => S.storage.get('picture'))], [[], null]);
  await strength('rgb(9,9,9)');
  await key('Escape'); await page.evaluate(() => sessionStorage.setItem('signedOut', '1'));
  await press('Logga ut'); await wait(600);
  assert.deepStrictEqual(await page.evaluate(() => [S.storage.get('picture'), S.background.chosen(), document.querySelectorAll('#background > *').length]), [null, 'library', 0]);
  step('the picture is gone after signing out');

  assert.deepStrictEqual(errors, []);
  console.log('ALL PASSED');
  await browser.close(); mock.close(); process.exit(0);
})().catch((e) => { console.error('FAIL', e.stack.split('\n').slice(0, 12).join('\n')); process.exit(1); });
