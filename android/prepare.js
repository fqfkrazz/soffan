// Puts the app in the assets of the one for Google TV. Run it before Gradle:  node android/prepare.js
'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const root = path.dirname(__dirname);
const assets = path.join(__dirname, 'app', 'src', 'main', 'assets');
const target = path.join(assets, 'app');

execFileSync(process.execPath, [path.join(root, 'tools', 'build.js'), '--texts'], { stdio: 'inherit' });
fs.rmSync(target, { recursive: true, force: true });
for (const part of ['css', 'js', 'sound']) fs.cpSync(path.join(root, 'app', part), path.join(target, part), { recursive: true });
// Where a Samsung TV draws its video. Here it would count as a plugin.
const page = fs.readFileSync(path.join(root, 'app', 'index.html'), 'utf8');
fs.writeFileSync(path.join(target, 'index.html'), page.replace(/<object id="av-surface".*?<\/object>/, ''));

// The page with YouTube's player is the one that the bridge has.
const trailer = require(path.join(root, 'app', 'service', 'bridge.js')).trailer('{id}', '{nonce}');
fs.writeFileSync(path.join(assets, 'trailer.html'), trailer.html);
fs.writeFileSync(path.join(assets, 'trailer-policy.txt'), trailer.policy);

const version = /S\.VERSION = '([\d.]+)'/.exec(fs.readFileSync(path.join(root, 'app', 'js', 'util.js'), 'utf8'))[1];
fs.writeFileSync(path.join(__dirname, 'version.txt'), version);
console.log('Soffan ' + version + ' is ready for Gradle');
