// Runs every test, one after the other because they share the ports 8096, 5055 and 5056.
const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const HELPERS = ['all.js', 'mock.js', 'tv-service.js'];
fs.mkdirSync(path.join(__dirname, 'shots'), { recursive: true });
const failed = fs.readdirSync(__dirname).filter((f) => f.endsWith('.js') && !HELPERS.includes(f)).filter((file) => {
  console.log('\n' + file);
  return spawnSync(process.execPath, [path.join(__dirname, file)], { stdio: 'inherit' }).status !== 0;
});
console.log(failed.length ? '\nFAILED: ' + failed.join(', ') : '\nEverything passed.');
process.exit(failed.length ? 1 : 0);
