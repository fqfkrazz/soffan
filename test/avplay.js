// Runs the TV code path against a fake AVPlay, and checks the bridge's limits.
const { chromium } = require('playwright');
const path = require('path');
const assert = require('assert');
const mock = require('./mock');
const bridge = require('child_process').spawn('node', [path.join(__dirname, '..', 'app', 'service', 'bridge.js')], { env: Object.assign({}, process.env, { SEERR_URL: 'http://localhost:5055', PORT: '5056' }), stdio: 'ignore' });
process.on('exit', () => bridge.kill());
const step = (s) => console.log('ok  ' + s);

function fakeTv() {
  localStorage.setItem('soffan.jellyfin', JSON.stringify({ url: 'http://localhost:8096', token: 'tok', userId: 'u1', userName: 't' }));
  const calls = (window.calls = []);
  let state = 'NONE', time = 0, listener, url;
  const log = (...a) => calls.push(a.join(' '));
  window.webapis = {
    appcommon: { AppCommonScreenSaverState: { SCREEN_SAVER_ON: 1, SCREEN_SAVER_OFF: 0 }, setScreenSaver: (v) => log('screensaver', v) },
    avplay: {
      open: (u) => { state = 'IDLE'; url = u; time = 0; log('open', u); }, setDisplayRect: () => log('rect'), setDisplayMethod: () => log('method'),
      setStreamingProperty: () => log('4k'), setListener: (l) => { listener = l; },
      prepareAsync: (ok, fail) => {
        const mine = listener;
        setTimeout(() => {
          if (window.refuse === 'all' || (window.refuse === 'direct' && url.includes('static=true'))) {
            log('refused');
            fail({ name: 'InvalidAccessError' });
            setTimeout(() => mine.onerror('PLAYER_ERROR_LATE'), 20); // a late event from the stream just given up
            return;
          }
          state = 'READY'; log('prepared'); ok();
        }, 50);
      },
      getDuration: () => 90000, getCurrentTime: () => time, getState: () => state,
      seekTo: (ms, ok) => { log('seekTo', ms); setTimeout(() => { time = ms; ok(); }, 30); },
      getCurrentStreamInfo: () => [{ index: 0, type: 'VIDEO', extra_info: '{"fourCC":"HEVC","Width":"3840","Height":"1600","Bit_rate":"23500000"}' }, { index: 1, type: 'AUDIO', extra_info: '{"fourCC":"AAC","channels":"6","bit_rate":"384000"}' }],
      play: () => { state = 'PLAYING'; log('play'); }, pause: () => { state = 'PAUSED'; log('pause'); },
      stop: () => { state = 'IDLE'; log('stop'); }, close: () => { state = 'NONE'; log('close'); },
      suspend: () => log('suspend'), restore: () => log('restore'),
      getTotalTrackInfo: () => [{ type: 'VIDEO', index: 0 }, { type: 'AUDIO', index: 1 }, { type: 'AUDIO', index: 2 }],
      setSelectTrack: (type, index) => log('track', type, index)
    }
  };
  window.finishStream = () => listener.onstreamcompleted();
}

(async () => {
  const browser = await chromium.launch({ args: ['--disable-web-security'] });
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, locale: 'sv-SE', userAgent: mock.TV });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(fakeTv);
  await page.goto(require('url').pathToFileURL(path.join(__dirname, '..', 'app', 'index.html')).href);
  const wait = (ms) => page.waitForTimeout(ms || 400);
  const key = async (n) => { await page.keyboard.press(n); await wait(200); };
  const calls = () => page.evaluate(() => window.calls.splice(0));
  await wait(800);

  await page.evaluate(() => S.screens.item('m0')); await wait(); await key('Enter'); await wait();
  let c = await calls();
  assert(c[0].startsWith('open http://localhost:8096/Videos/m0/stream?static=true'), c[0]);
  assert.deepStrictEqual(c.slice(1), ['rect', 'method', '4k', 'prepared', 'seekTo 3000', 'play', 'screensaver 0']);
  step('open, prepare, resume position, play');
  await key('Enter'); assert((await calls()).includes('pause'));
  await key('ArrowRight'); await wait(500); assert((await calls()).includes('seekTo 33000'));
  await key('ArrowRight'); await key('ArrowRight'); await key('ArrowLeft');
  assert.deepStrictEqual(await page.$$eval('.osd-time', (n) => n.map((x) => x.textContent)), ['1:18', '−0:12']);
  await wait(600);
  assert.deepStrictEqual((await calls()).filter((x) => x.startsWith('seekTo')), ['seekTo 78000']);
  step('pause and seek, several presses become one seek');
  await key('ArrowDown'); await key('ArrowRight'); await key('Enter'); await wait();
  assert.strictEqual(await page.textContent('.menu h3'), 'Ljud');
  await key('ArrowDown'); await key('Enter'); await wait();
  c = await calls();
  assert(c.includes('track AUDIO 2'), c.join());
  step('second audio track selected on the TV player');
  await key('ArrowRight'); await key('ArrowRight'); await key('Enter'); await wait();
  const info = await page.textContent('.info');
  assert(info.includes('HEVC · 3840 × 1600 · 23,5 Mbit/s') && info.includes('AAC · 6 kanaler · 384 kbit/s') && !info.includes('tok'), info);
  step('the information box shows what the TV is decoding');
  await key('Escape'); await key('Escape');
  assert(await page.$('.player') && !(await page.isVisible('.osd:not(.hidden)')));
  await key('Escape'); await wait();
  c = await calls();
  assert(c.includes('stop') && c.includes('close'));
  step('back stops and closes the player');

  await page.evaluate(() => S.screens.item('e1')); await wait(); await key('Enter'); await wait();
  await calls();
  assert.strictEqual(await page.textContent('.offer'), 'Hoppa över återblicken');
  await key('Enter'); await wait();
  assert.deepStrictEqual((await calls()).filter((x) => /^(seekTo|pause)/.test(x)), ['seekTo 10000']);
  step('the recap is skipped on the TV player');
  await page.evaluate(() => window.finishStream()); await wait(600);
  assert((await page.textContent('.up-next')).includes('Avsnitt 2'));
  await key('Enter'); await wait();
  c = await calls();
  assert(c.some((x) => x.startsWith('open ') && x.includes('/Videos/e2/')), c.join());
  step('next episode starts');
  await key('Escape'); await wait();

  // A file the TV refuses is converted by Jellyfin, once.
  await calls();
  await page.evaluate(() => { window.refuse = 'direct'; S.screens.item('m1'); }); await wait(); await key('Enter'); await wait(800);
  c = await calls();
  const opened = c.filter((x) => x.startsWith('open '));
  assert.strictEqual(opened.length, 2, c.join());
  assert(opened[0].includes('static=true') && opened[1].includes('transcode=1'), opened.join());
  assert(c.indexOf('close') < c.indexOf(opened[1]) && c.lastIndexOf('play') > c.indexOf(opened[1]), c.join());
  assert(await page.$('.player'), 'the late error must not stop the converted stream');
  const asked = mock.log.filter((r) => r.path === '/Items/m1/PlaybackInfo').map((r) => [r.data.EnableDirectPlay, r.data.AllowVideoStreamCopy, r.data.AllowAudioStreamCopy]);
  assert.deepStrictEqual(asked, [[true, true, true], [false, false, false]], 'the refused picture must be re-encoded, not copied');
  step('a file the TV refuses is played converted');
  await key('Escape'); await wait();
  await calls();
  await page.evaluate(() => { window.refuse = 'all'; }); await key('Enter'); await wait(1000);
  c = await calls();
  assert.strictEqual(c.filter((x) => x.startsWith('open ')).length, 2, c.join());
  assert(!(await page.$('.player')) && (await page.textContent('#toast')).includes('InvalidAccessError'));
  step('gives up with a message when the converted stream fails too');
  assert.deepStrictEqual(errors, []);
  await browser.close();

  const base = 'http://localhost:5056/api/v1';
  assert.strictEqual((await fetch(base + '/settings/main')).status, 404);
  assert.strictEqual((await fetch(base + '/user')).status, 404);
  assert.strictEqual((await fetch(base + '/request/1', { method: 'DELETE' })).status, 404);
  assert.strictEqual((await fetch(base + '/auth/me')).status, 403);
  const web = await fetch(base + '/auth/me', { headers: { Origin: 'http://evil.example' } });
  assert.strictEqual(web.status, 403);
  const login = await fetch(base + '/auth/jellyfin', { method: 'POST', body: JSON.stringify({ username: 't', password: 'hemligt' }) });
  assert.strictEqual(login.headers.get('x-soffan-session'), 'abc');
  assert.strictEqual(login.headers.get('set-cookie'), null);
  const hello = await fetch(base.replace('/api/v1', '/soffan'), { headers: { Origin: 'http://evil.example' } });
  assert.strictEqual(hello.status, 403);
  // A sandboxed frame on a web page has the same origin as the app, but not the TV's name.
  const sandboxed = await fetch(base + '/auth/jellyfin', { method: 'POST', headers: { Origin: 'null' }, body: JSON.stringify({ username: 't', password: 'hemligt' }) });
  assert.deepStrictEqual([sandboxed.status, sandboxed.headers.get('x-soffan-session')], [403, null]);
  const app = await fetch(base + '/status', { headers: { Origin: 'null', 'User-Agent': mock.TV } });
  assert.deepStrictEqual([app.status, app.headers.get('access-control-allow-origin')], [200, 'null']);
  assert.strictEqual((await fetch(base + '/auth/jellyfin/quickconnect/initiate', { method: 'POST' })).status, 200);
  assert.strictEqual((await fetch(base + '/auth/jellyfin/quickconnect/check?secret=abcdef0123456789')).status, 404);
  step('bridge forwards only the app\'s calls and gives web pages no access');

  // A Seerr that answers with nonsense must not take the bridge down.
  const odd = require('net').createServer((s) => s.on('error', () => {}).once('data', () => s.end('HTTP/1.1 099 No\r\nContent-Length: 0\r\n\r\n'))).listen(0, '127.0.0.1');
  await new Promise((r) => odd.once('listening', r));
  const second = require('../app/service/bridge.js')({ seerr: 'http://127.0.0.1:' + odd.address().port, host: 'bridge.example.com' }).listen(0, '127.0.0.1');
  await new Promise((r) => second.once('listening', r));
  const ask = (path, host) => new Promise((resolve, reject) => require('http').get({ port: second.address().port, host: '127.0.0.1', path, headers: { Host: host } }, (r) => { r.resume(); resolve(r.statusCode); }).on('error', reject));
  assert.strictEqual(await ask('/api/v1/status', '127.0.0.1'), 502);
  assert.deepStrictEqual([await ask('/soffan', 'bridge.example.com'), await ask('/soffan', 'nas.local:5056'), await ask('/soffan', 'evil.example')], [200, 200, 403]);
  second.close(); odd.close();
  step('bridge survives strange answers, and is not reached by a name from outside');

  const root = 'http://localhost:5056/trailer/';
  const trailer = await fetch(root + 'abc-DEF_123');
  assert.strictEqual(trailer.status, 200);
  assert(/default-src 'none'.*frame-src https:\/\/www\.youtube-nocookie\.com;/.test(trailer.headers.get('content-security-policy')));
  assert((await trailer.text()).includes('data-key="abc-DEF_123"'));
  assert.strictEqual((await fetch(root + '%22%3E%3Cscript%3E')).status, 404);
  assert.strictEqual((await fetch(root + 'abc-DEF_123', { method: 'POST' })).status, 404);
  step('bridge serves trailer pages for plain YouTube ids only');
  console.log('ALL PASSED');
  bridge.kill(); mock.close();
})().catch((e) => { console.error('FAIL', e.message); process.exit(1); });
