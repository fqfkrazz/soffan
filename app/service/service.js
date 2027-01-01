/*
 * Background service, with three jobs. All are started by the app.
 *
 * Tiles for the home screen (js/preview.js). Samsung accepts them from a service only. It gets finished
 * tiles from the app, hands them to the TV, tells the app what the TV said and exits. The TV shows new
 * tiles only after the service has exited.
 *
 * The bridge to Seerr (js/bridge.js), for those without one on a server. It is open to this TV only. It
 * goes away when the tiles make the service exit, and when nobody has used it for a while. The app
 * starts it again when it is needed.
 *
 * The page where the phone sends a picture for the background (js/upload.js). It is there for as long as
 * the user has it open in the app, and ten minutes at most.
 *
 * The TV also starts the service now and then on its own. Then there is nothing to do, and the TV ends it:
 * leaving at once without tiles might be taken as having none. (Litefin, where this works, does the same.)
 */
'use strict';

var TILES_ANSWER = 'soffan.preview.answer';
var BRIDGE_ANSWER = 'soffan.bridge.answer';
var EXIT_DELAY = 500; // time for the answer to get out
var EXIT_TRIES = 8; // how many such delays the calls through the bridge get to finish
var IDLE_MS = 4 * 60 * 1000;
var LEAVING_MS = 2000; // shorter than the app waits before it asks again

var bridge = null; // { server, options, port, wanted, busy, usedAt, timer }
var leftAt = 0;
var upload = null; // the page for the phone

function exit() {
  if (bridge) tell(BRIDGE_ANSWER, 'gone ' + bridge.port);
  stopBridge();
  stopUpload();
  leftAt = Date.now();
  tizen.application.getCurrentApplication().exit();
}

/* A call comes in parts: a question whether the bridge is there, one from the browser, and then the call itself. */
function inUse() { return !!bridge && (bridge.busy > 0 || Date.now() - bridge.usedAt < EXIT_DELAY); }

function exitSoon(tries) {
  setTimeout(function () {
    if (upload) exitSoon(tries); // the titles can wait for the picture
    else if (inUse() && tries > 1) exitSoon(tries - 1);
    else exit();
  }, EXIT_DELAY);
}

function tell(port, text) {
  try {
    var app = tizen.application.getCurrentApplication().appInfo.packageId + '.Soffan';
    tizen.messageport.requestRemoteMessagePort(app, port).sendMessage([{ key: 'answer', value: text }]);
  } catch (e) { /* the app has been closed */ }
}
function describe(error) { return error && (error.name + ': ' + error.message) || ''; }

function showTiles(json) {
  function answer(text) {
    tell(TILES_ANSWER, text);
    exitSoon(EXIT_TRIES);
  }
  try {
    webapis.preview.setPreviewData(json, function () { answer('ok'); }, function (error) { answer(describe(error)); });
  } catch (e) {
    answer(describe(e));
  }
}

function stopBridge() {
  if (!bridge) return;
  clearInterval(bridge.timer);
  bridge.options.closed = true; // connections that are open already can still ask
  try { bridge.server.close(); } catch (e) { /* it never got started */ }
  bridge = null;
}

/* wanted is JSON from the app: { port, key, seerr }. */
function startBridge(wanted) {
  if (bridge && bridge.wanted === wanted) return;
  // One started now would be gone before it is of use. A time, in case the TV keeps the service after all.
  if (Date.now() - leftAt < LEAVING_MS) return;
  stopBridge();
  try {
    var options = JSON.parse(wanted);
    var own = { seerr: options.seerr, key: options.key };
    if (!(options.port > 1023 && options.port < 65536) || !/^[0-9a-f]{32}$/.test(options.key)) throw new Error('bad settings');
    var mine = { server: require('./bridge.js')(own), options: own, port: options.port, wanted: wanted, busy: 0, usedAt: Date.now() };
    mine.server.on('request', function (req, res) {
      var open = true;
      function done() {
        if (open) mine.busy -= 1;
        open = false;
        mine.usedAt = Date.now();
      }
      mine.busy += 1;
      res.on('finish', done);
      res.on('close', done);
    });
    mine.server.on('error', function (error) {
      tell(BRIDGE_ANSWER, describe(error));
      if (bridge === mine) stopBridge();
    });
    mine.timer = setInterval(function () { if (!upload && !mine.busy && Date.now() - mine.usedAt > IDLE_MS) exit(); }, 30000);
    bridge = mine;
    mine.server.listen(options.port, '127.0.0.1');
  } catch (e) {
    stopBridge();
    tell(BRIDGE_ANSWER, describe(e));
  }
}

function stopUpload() {
  if (upload) upload.leave(true);
  upload = null;
}

/* wanted is JSON from the app, see upload.js. */
function startUpload(wanted) {
  if (Date.now() - leftAt < LEAVING_MS) return; // as for the bridge
  stopUpload();
  try {
    var options = JSON.parse(wanted);
    if (!(options.port > 1023 && options.port < 65536) || !/^[0-9a-f]{32}$/.test(options.key) || !/^\d{6}$/.test(options.code)) throw new Error('bad settings');
    var mine = require('./upload.js')(options, function () {
      if (upload !== mine) return;
      upload = null;
      setTimeout(function () { if (!bridge && !upload) exit(); }, EXIT_DELAY);
    });
    mine.on('error', function (error) {
      tell(BRIDGE_ANSWER, describe(error));
      if (upload === mine) stopUpload();
    });
    upload = mine;
    mine.listen(options.port, '0.0.0.0');
  } catch (e) {
    stopUpload();
    tell(BRIDGE_ANSWER, describe(e));
  }
}

module.exports.onStart = function () {};

module.exports.onRequest = function () {
  var data = [];
  try {
    var request = tizen.application.getCurrentApplication().getRequestedAppControl();
    data = request && request.appControl.data || [];
  } catch (e) { /* started by the TV */ }
  data.forEach(function (d) {
    if (d.key === 'soffan.bridge') startBridge(d.value[0]);
    else if (d.key === 'soffan.preview') showTiles(d.value[0]);
    else if (d.key === 'soffan.upload') startUpload(d.value[0]);
  });
};

module.exports.onExit = function () {
  stopBridge();
  stopUpload();
};
