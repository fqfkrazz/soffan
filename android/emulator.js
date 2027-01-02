// What the tests of the app for Android have in common: an emulator that is started and has the app installed.
'use strict';
const fs = require('fs');
const path = require('path');
const { _android } = require('../node_modules/playwright');

const APP = 'io.github.fqfkrazz.soffan';
const SHOTS = path.join(__dirname, 'shots');

module.exports = async function () {
  fs.mkdirSync(SHOTS, { recursive: true });
  const [device] = await _android.devices();
  if (!device) throw new Error('no emulator');
  device.setDefaultTimeout(30000);
  const shell = async (command) => (await device.shell(command)).toString().trim();
  await shell('settings put secure show_ime_with_hard_keyboard 1');

  const it = {
    APP, shell, errors: [], page: null,
    COMPUTER: '10.0.2.2', // what the emulator calls the computer it runs on

    /* Starts the app. With tv it behaves as on a TV, because the emulator is none. */
    async start(tv) {
      await shell(`am start -W -n ${APP}/.MainActivity${tv ? ' --ez tv true' : ''}`);
      it.page = await (await device.webView({ pkg: APP })).page();
      it.page.setDefaultTimeout(20000);
      it.page.on('pageerror', (e) => it.errors.push(e.message));
      it.page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|blocked by CORS/.test(m.text())) it.errors.push('console: ' + m.text()); });
      await it.page.waitForFunction(() => window.S && S.app && S.app.press && !document.getElementById('splash'));
    },
    async stop() {
      await it.wait(6000); // a WebView saves what it has been given within five seconds
      await shell('am force-stop ' + APP);
      await it.wait(2000); // until it is seen that the old page is gone
    },

    wait: (ms) => new Promise((r) => setTimeout(r, ms)),
    until: (test, arg) => it.page.waitForFunction(test, arg, { timeout: 20000 }),
    press: async (...keys) => { for (const key of keys) { await shell('input keyevent ' + key); await it.wait(150); } },
    shot: (name) => device.screenshot({ path: path.join(SHOTS, name + '.png') }),
    keyboardIsUp: async () => /mInputShown=true/.test(await shell('dumpsys input_method')),
    becomes: async (test, wanted) => { for (let i = 0; i < 40 && (await test()) !== wanted; i++) await it.wait(250); return (await test()) === wanted; },
    inFront: async () => (await shell('dumpsys activity activities')).split('\n').some((l) => /topResumedActivity|mResumedActivity/.test(l) && l.includes(APP)),

    /* How many different strong colours there are on the screen itself, where the film is behind the page. */
    async colours() {
      const png = (await device.screenshot()).toString('base64');
      return it.page.evaluate((data) => new Promise((resolve) => {
        const image = new Image();
        image.onload = () => {
          const canvas = document.createElement('canvas');
          canvas.width = 64; canvas.height = 36;
          const context = canvas.getContext('2d');
          context.drawImage(image, 0, 0, 64, 36);
          const dots = context.getImageData(0, 0, 64, 36).data;
          const kinds = new Set();
          for (let i = 0; i < dots.length; i += 4) {
            const c = [dots[i], dots[i + 1], dots[i + 2]];
            if (Math.max(...c) - Math.min(...c) > 150) kinds.add(c.map((v) => (v > 127 ? 1 : 0)).join(''));
          }
          resolve(kinds.size);
        };
        image.src = 'data:image/png;base64,' + data;
      }), png);
    }
  };
  return it;
};
