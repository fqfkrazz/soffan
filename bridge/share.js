// Makes the folder "share", which lets the bridge offer the package to Apps2Samsung with its icon.
// Run it after packaging, and copy the folder to the server, next to bridge.js (../app/service/bridge.js).
//
//   node share.js
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

function share(wgt, app, out) {
  const configFile = path.join(app, 'config.xml');
  const config = fs.readFileSync(configFile, 'utf8');
  const find = (pattern) => {
    const m = config.match(pattern);
    if (!m) throw new Error('config.xml lacks ' + pattern);
    return m[1];
  };
  if (fs.statSync(wgt).mtimeMs < fs.statSync(configFile).mtimeMs) {
    throw new Error('Package the app again first, config.xml is newer than the package.');
  }

  const version = find(/<widget[^>]*\sversion="([\d.]+)"/);
  const digest = (data) => 'sha256:' + crypto.createHash('sha256').update(data).digest('hex');
  const pack = fs.readFileSync(wgt);
  const icon = fs.readFileSync(path.join(app, 'icon.png'));
  // The bridge puts its own address in place of {base}. The fields are those of GitHub's releases,
  // plus the ones Apps2Samsung matches an installed app and its icon on.
  const files = {
    'Soffan.wgt': pack,
    'icon.png': icon,
    'apps.json': JSON.stringify({
      schemaVersion: 1,
      providers: [{
        id: 'soffan', url: '{base}/releases.json', displayName: 'Soffan', category: 'media', take: 1,
        buildInfo: { name: 'Soffan', description: 'Jellyfin and Seerr in one place.' }
      }]
    }, null, 2),
    'releases.json': JSON.stringify([{
      name: 'Soffan', tag_name: 'v' + version, published_at: fs.statSync(wgt).mtime.toISOString(), draft: false,
      assets: [{
        name: 'Soffan.wgt', browser_download_url: '{base}/Soffan.wgt', size: pack.length, digest: digest(pack),
        package_version: version,
        package_id: find(/<tizen:application[^>]*\spackage="(\w+)"/),
        app_id: find(/<tizen:application[^>]*\sid="([\w.]+)"/),
        required_version: find(/\srequired_version="([\d.]+)"/),
        icon: '{base}/icon.png', icon_digest: digest(icon)
      }]
    }], null, 2)
  };
  fs.mkdirSync(out, { recursive: true });
  Object.keys(files).forEach((name) => fs.writeFileSync(path.join(out, name), files[name]));
  return version;
}

module.exports = share;
if (require.main === module) {
  const root = path.dirname(__dirname);
  console.log('Done: version ' + share(path.join(root, 'Soffan.wgt'), path.join(root, 'app'), path.join(__dirname, 'share')));
}
