/*
 * The bridge to Seerr (app/service/bridge.js) on a computer. On the TV it lives in a background service that comes
 * and goes. Here it is there for as long as the program is open. Only this computer can reach it, and only the app
 * has the key.
 */
'use strict';

/* file is the bridge itself, and origin where the page of the app comes from. */
exports.create = function (file, origin) {
  const makeBridge = require(file);
  let server = null;
  let options = null;
  let wanted = null;

  function stop() {
    if (!server) return;
    options.closed = true; // connections that are open already can still ask
    server.close();
    server = options = wanted = null;
  }

  return {
    stop,
    /* value is JSON from the app: { port, key, seerr }. Gives a promise of '' when it is there, otherwise of why not. */
    start(value) {
      if (server && value === wanted) return Promise.resolve('');
      stop();
      return new Promise((resolve) => {
        try {
          const { port, key, seerr } = JSON.parse(value);
          if (!(Number.isInteger(port) && port > 1023 && port < 65536) || !/^[0-9a-f]{32}$/.test(key)) throw new Error('bad settings');
          const mine = { seerr, key, origin };
          const made = makeBridge(mine);
          made.on('error', (error) => {
            if (server === made) server = options = wanted = null;
            resolve(`${error.name}: ${error.message}`);
          });
          made.listen(port, '127.0.0.1', () => resolve(''));
          server = made;
          options = mine;
          wanted = value;
        } catch (error) {
          resolve(`${error.name}: ${error.message}`);
        }
      });
    }
  };
};
