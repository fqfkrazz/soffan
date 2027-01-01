/*
 * The bridge to Seerr inside the app (service/bridge.js), for those without one on a server. It runs in
 * the TV's background service, which comes and goes, so every call makes sure that it is there. On a computer
 * it runs in the program around the app (desktop/services.js). The app for Google TV makes the calls itself.
 * Only this app can use it: it is open to this device only, and every call needs a key made for this run.
 */
'use strict';

S.bridge = (function () {
  var ANSWER_PORT = 'soffan.bridge.answer';
  var SESSION = 'X-Soffan-Session'; // the header with Seerr's cookie, see seerr.js
  var WAITS = [3000, 4000, 6000]; // how long each attempt to start it gets
  var PING_EVERY = 200;
  var TIMEOUT = 25000; // longer than the bridge itself waits for Seerr

  var settings = null; // { port, key, seerr }
  var starting = null;
  var listening = false;
  var problem = ''; // what the service said when it could not start

  function origin() { return 'http://127.0.0.1:' + settings.port; }

  function makeSettings(seerr) {
    // Above those that Linux, and so the TV, lends out to others by itself.
    return { port: 61000 + S.random(4500), key: S.randomKey(), seerr: seerr };
  }

  function listen() {
    if (listening) return;
    try {
      window.tizen.messageport.requestLocalMessagePort(ANSWER_PORT).addMessagePortListener(function (data) {
        var answer = data && data[0] ? String(data[0].value) : '';
        // The port is free for any app now, so nothing more may be sent there.
        if (settings && answer === 'gone ' + settings.port) settings = null;
        else if (!/^gone /.test(answer)) problem = answer.slice(0, 120);
      });
      listening = true;
    } catch (e) { /* then there is just no reason to show */ }
  }

  /* Starts the background service, or reaches the one that runs. name says what it should do, see service/service.js. */
  function launch(name, value) {
    if (S.host.launch) {
      S.host.launch(name, value).then(function (answer) { if (answer) problem = String(answer).slice(0, 120); },
        function (error) { problem = error.name; });
      return;
    }
    var app = window.tizen.application;
    var control = new window.tizen.ApplicationControl('http://tizen.org/appcontrol/operation/default', null, null, null,
      [new window.tizen.ApplicationControlData(name, [value])]);
    listen();
    app.launchAppControl(control, app.getCurrentApplication().appInfo.packageId + '.service', function () {},
      function (error) { problem = error.name; });
  }

  function ping() {
    if (!settings) return Promise.resolve(false);
    return S.request({ url: origin() + '/' + settings.key + '/soffan', timeout: 1500 })
      .then(function (answer) { return !!answer && answer.soffan === true; }, function () { return false; });
  }
  function pingUntil(end) {
    return ping().then(function (there) {
      if (there || Date.now() > end) return there;
      return new Promise(function (resolve) { setTimeout(resolve, PING_EVERY); }).then(function () { return pingUntil(end); });
    });
  }

  /* A new port for every new attempt, in case something else on the TV uses the first one. */
  function start(seerr, attempt) {
    if (attempt === WAITS.length) {
      throw new Error(S.t('error.bridgeStart', { reason: problem || S.t('common.unknown') }));
    }
    if (!settings || attempt || settings.seerr !== seerr) settings = makeSettings(seerr);
    launch('soffan.bridge', JSON.stringify(settings));
    return pingUntil(Date.now() + WAITS[attempt]).then(function (there) { return there || start(seerr, attempt + 1); });
  }

  /* Without a bridge: the same call, by what is around the app. */
  function direct(seerr, options) {
    var token = (options.headers || {})[SESSION];
    var body = options.body === undefined ? undefined : JSON.stringify(options.body);
    return S.host.seerr(seerr, options.method, options.path, token, body).then(function (answer) {
      if (options.onHeaders) options.onHeaders(function (name) { return name === SESSION && answer.token || null; });
      return S.readAnswer(answer.status, answer.body);
    });
  }

  /* Gives a promise that is done when the bridge to this Seerr answers. */
  function ready(seerr) {
    if (S.host.seerr) return Promise.resolve(true);
    if (starting && starting.seerr === seerr) return starting.promise;
    var known = settings && settings.seerr === seerr;
    var mine = {
      seerr: seerr,
      promise: (known ? ping() : Promise.resolve(false)).then(function (there) { return there || start(seerr, 0); })
    };
    var done = function () { if (starting === mine) starting = null; };
    starting = mine;
    mine.promise.then(done, done);
    return mine.promise;
  }

  return {
    available: function () { return !!(window.crypto && (S.host.launch || S.host.seerr || window.tizen && window.tizen.ApplicationControl)); },
    ready: ready,
    /* For the other things that the service can do. */
    launchService: launch,
    problem: function () { return problem; },
    /* Like S.request, with options.path instead of a url. */
    request: function (seerr, options) {
      if (S.host.seerr) return direct(seerr, options);
      // Whether the call never got to Seerr. Only then is it safe to send something that changes things again.
      function unsent(error) { return error.status === 0 && error.unsent || error.status === 503 && error.reason === 'closing'; }
      function send() {
        if (!settings) return Promise.reject(Object.assign(new Error(S.t('error.unreachable')), { status: 0, unsent: true }));
        return S.request(Object.assign({ timeout: TIMEOUT }, options, { url: origin() + '/' + settings.key + options.path }));
      }
      function sendWhenReady(tries) {
        return ready(seerr).then(send).catch(function (error) {
          if (tries > 1 && (unsent(error) || (reads && error.status === 0))) return sendWhenReady(tries - 1);
          throw error;
        });
      }
      var reads = options.method === 'GET';
      if (!reads || starting || !settings || settings.seerr !== seerr) return sendWhenReady(2);
      return send().catch(function (error) {
        if (error.status === 0 || unsent(error)) return sendWhenReady(2);
        throw error;
      });
    },
    trailerUrl: function (id) {
      if (S.host.trailerUrl) return S.host.trailerUrl(id);
      return settings ? origin() + '/trailer/' + id : null;
    }
  };
})();
