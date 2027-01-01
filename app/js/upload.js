/*
 * Gets a picture from the user's phone. A TV has no files to choose from, so the background service opens
 * a page on the home network for a short while (service/upload.js). Nobody can send anything without the
 * code that the TV shows, and the page is gone as soon as the picture is here or the user leaves.
 */
'use strict';

S.upload = (function () {
  var NAME = 'soffan.upload';
  var START = 5000; // how long each attempt to open the page gets
  var ATTEMPTS = 3;
  var ASK_EVERY = 1000;
  var MISSES = 4; // questions in a row without an answer before the page counts as gone
  var TEXTS = {
    title: 'background.phoneTitle', intro: 'background.phoneIntro', choose: 'background.phoneChoose', code: 'background.phoneCode',
    sending: 'background.phoneSending', done: 'background.phoneDone', wrong: 'background.phoneWrong',
    notPicture: 'background.phoneNotPicture', failed: 'background.phoneFailed'
  };

  /* Gives a promise of the picture as a data address, or '' while there is none. */
  function ask(settings) {
    return new Promise(function (resolve, reject) {
      var xhr = new XMLHttpRequest();
      xhr.open('GET', 'http://127.0.0.1:' + settings.port + '/' + settings.key + '/picture', true);
      xhr.responseType = 'blob';
      xhr.timeout = 10000;
      xhr.onerror = xhr.ontimeout = reject;
      xhr.onload = function () {
        if (xhr.status === 204) return resolve('');
        if (xhr.status !== 200) return reject();
        var reader = new FileReader();
        reader.onload = function () { resolve(String(reader.result)); };
        reader.onerror = reject;
        reader.readAsDataURL(xhr.response);
      };
      xhr.send();
    });
  }

  /*
   * Calls listener.ready({ url, address, code }) when the phone can begin, and then either
   * listener.picture(data) or listener.failed(message). Gives an object with stop().
   */
  function open(listener) {
    var own = S.network.ownAddress();
    var texts = {};
    var settings = null;
    var attempt = 0;
    var since = 0;
    var ready = false;
    var misses = 0;
    var stopped = false;
    Object.keys(TEXTS).forEach(function (name) { texts[name] = S.t(TEXTS[name]); });

    function fail(message) {
      stopped = true;
      listener.failed(message);
    }
    function later(ms) { setTimeout(check, ms); }
    function begin() {
      attempt += 1;
      since = Date.now();
      // A new port every time, in case something else on the TV uses the first one. Short, as it may have to be typed.
      settings = { port: 8100 + S.random(900), key: S.randomKey(), code: String(100000 + S.random(900000)), language: S.i18n.code(), texts: texts };
      S.bridge.launchService(NAME, JSON.stringify(settings));
      later(200);
    }
    function check() {
      if (stopped) return;
      ask(settings).then(function (picture) {
        if (stopped) return;
        misses = 0;
        if (picture) {
          stopped = true;
          return listener.picture(picture);
        }
        if (!ready) {
          ready = true;
          listener.ready({ url: 'http://' + own + ':' + settings.port + '/#' + settings.code, address: own + ':' + settings.port, code: settings.code });
        }
        later(ASK_EVERY);
      }, function () {
        if (stopped) return;
        if (ready) {
          misses += 1;
          if (misses < MISSES) later(ASK_EVERY);
          else fail(S.t('background.closed'));
        } else if (Date.now() - since < START) later(300);
        else if (attempt < ATTEMPTS) begin();
        else fail(S.t('background.noPage', { reason: S.bridge.problem() || S.t('common.unknown') }));
      });
    }

    if (!S.bridge.available() || !own) setTimeout(function () { if (!stopped) fail(S.t('background.noPage', { reason: S.t('common.unknown') })); }, 0);
    else begin();
    // The service closes the page by itself when nobody asks for the picture any more.
    return { stop: function () { stopped = true; } };
  }

  return { open: open };
})();
