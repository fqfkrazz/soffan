// What the bridge offers Apps2Samsung: a source with the app, its icon and its version.
const fs = require('fs');
const os = require('os');
const http = require('http');
const path = require('path');
const assert = require('assert');
const crypto = require('crypto');
const { spawn } = require('child_process');
const soffan = path.join(__dirname, '..');
const share = require(path.join(soffan, 'bridge', 'share.js'));
const step = (s) => console.log('ok  ' + s);

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'soffan-share-'));
const wgt = path.join(dir, 'Soffan.wgt');
const app = path.join(soffan, 'app');
const out = path.join(dir, 'share');
const bridge = spawn('node', [path.join(soffan, 'app', 'service', 'bridge.js')],
  { env: Object.assign({}, process.env, { PORT: '5056', SHARE_DIR: out }), stdio: 'ignore' });
process.on('exit', () => { bridge.kill(); fs.rmSync(dir, { recursive: true, force: true }); });

const root = 'http://localhost:5056/soffan';
const sha = (data) => 'sha256:' + crypto.createHash('sha256').update(data).digest('hex');
/* fetch tidies up paths and the Host header, so the odd requests are sent as they are. */
const raw = (requestPath, headers) => new Promise((resolve, reject) => {
  http.get({ host: 'localhost', port: 5056, path: requestPath, headers: headers || {} }, (r) => { r.resume(); resolve(r.statusCode); }).on('error', reject);
});

(async () => {
  for (let i = 0; i < 50; i++) {
    try { await fetch(root); break; } catch (e) { await new Promise((r) => setTimeout(r, 100)); }
  }
  assert.strictEqual(await raw('/soffan/apps.json'), 404);
  assert.deepStrictEqual(await (await fetch(root)).json(), { soffan: true });
  step('the bridge works without anything to share');

  fs.writeFileSync(wgt, crypto.randomBytes(5000));
  const version = share(wgt, app, out);
  assert(fs.readFileSync(path.join(app, 'config.xml'), 'utf8').includes('version="' + version + '"'));

  // The same way as Apps2Samsung: the source, its releases, then the icon and the file.
  const provider = (await (await fetch(root + '/apps.json')).json()).providers[0];
  assert.strictEqual(provider.url, root + '/releases.json');
  const release = (await (await fetch(provider.url)).json())[0];
  const asset = release.assets[0];
  assert.deepStrictEqual([asset.app_id, asset.package_id, asset.package_version, release.tag_name],
    ['SoffanTV01.Soffan', 'SoffanTV01', version, 'v' + version]);
  const icon = await fetch(asset.icon);
  assert.strictEqual(icon.headers.get('content-type'), 'image/png');
  assert.strictEqual(sha(Buffer.from(await icon.arrayBuffer())), asset.icon_digest);
  const pack = Buffer.from(await (await fetch(asset.browser_download_url)).arrayBuffer());
  assert(sha(pack) === asset.digest && pack.length === asset.size && pack.equals(fs.readFileSync(wgt)));
  step('Apps2Samsung finds the app, its version, its icon and the package');

  fs.writeFileSync(path.join(out, 'secret.txt'), 'x');
  for (const p of ['/soffan/secret.txt', '/soffan/../bridge.js', '/soffan/%2e%2e/bridge.js', '/soffan/', '/soffan/toString', '/share/icon.png']) {
    assert.strictEqual(await raw(p), 404, p);
  }
  assert.strictEqual((await fetch(root + '/Soffan.wgt', { method: 'POST' })).status, 404);
  for (const Host of ['a"b', 'evil.example', 'evil.example:5056']) assert.strictEqual(await raw('/soffan/apps.json', { Host }), 403, Host);
  const web = await fetch(root + '/apps.json', { headers: { Origin: 'http://evil.example' } });
  assert.strictEqual(web.status, 403);
  step('nothing else is given out');

  fs.utimesSync(wgt, 1, 1);
  assert.throws(() => share(wgt, app, out), /Package the app/);
  step('an old package is not shared as a new version');
  console.log('ALL PASSED');
  process.exit(0);
})().catch((e) => { console.error('FAIL', e.message); process.exit(1); });
