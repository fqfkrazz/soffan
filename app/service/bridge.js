/*
 * Soffan's bridge: lets the TV sign in to Seerr without cookies. It turns the X-Soffan-Session header
 * into Seerr's session cookie and back. It stores nothing, holds no API key and only forwards the calls
 * the app makes. It also serves the page that shows YouTube trailers, because YouTube needs a web address.
 *
 * It runs in one of two places:
 *  - in the app itself, started by service.js. Then it is open to this TV only, and needs a key.
 *  - on a server, for everyone at home. Then it can also offer the app to Apps2Samsung, from a folder
 *    "share" next to it (made by ../../bridge/share.js):
 *
 *      SEERR_URL=http://192.168.1.10:5055 node bridge.js
 *
 *    Behind a proxy with a name of its own, give that name too: PUBLIC_HOST=bridge.example.com
 *
 * Older TVs run Node 4, so no newer syntax here (no destructuring, spread, async or global URL).
 */
'use strict';
var http = require('http');
var https = require('https');
var crypto = require('crypto');
var fs = require('fs');
var join = require('path').join;
var url = require('url');

var MAX_BODY = 10 * 1024;
var TIMEOUT = 20000;

// The only files that are given out. They hold nothing secret.
var SHARED = {
  'apps.json': 'application/json',
  'releases.json': 'application/json',
  'icon.png': 'image/png',
  'Soffan.wgt': 'application/octet-stream'
};

var ALLOWED = [
  ['POST', /^\/api\/v1\/auth\/(jellyfin|logout)$/],
  ['POST', /^\/api\/v1\/auth\/jellyfin\/quickconnect\/(initiate|authenticate)$/],
  ['GET', /^\/api\/v1\/auth\/me$/],
  ['GET', /^\/api\/v1\/status$/],
  ['GET', /^\/api\/v1\/discover\/(trending|tv|movies)$/],
  ['GET', /^\/api\/v1\/discover\/(tv|movies)\/upcoming$/],
  ['GET', /^\/api\/v1\/genres\/(movie|tv)$/],
  ['GET', /^\/api\/v1\/search$/],
  ['GET', /^\/api\/v1\/(movie|tv)\/\d+$/],
  ['GET', /^\/api\/v1\/(movie|tv)\/\d+\/(recommendations|ratings|ratingscombined)$/],
  ['GET', /^\/api\/v1\/request$/],
  ['POST', /^\/api\/v1\/request$/]
];

/* A server's address in parts. */
function parse(text) {
  var parts = typeof URL === 'function' ? new URL(text) : url.parse(text); // the first one is missing in Node 4
  return { protocol: parts.protocol, host: parts.host, hostname: parts.hostname.replace(/^\[|\]$/g, ''), port: parts.port, pathname: parts.pathname };
}

// Addresses and names that exist at home only. With any other name a web page could have pointed it here.
var HOME_HOST = /^(\d+\.\d+\.\d+\.\d+|\[[0-9a-f:]+\]|[\w-]+|[\w.-]+\.(local|lan|home|home\.arpa))(:\d{1,5})?$/i;

/* A packaged TV app sends no origin, "null" or "file://". The program for computers has an address of its own. */
function fromApp(origin, options) { return origin === 'null' || origin === 'file://' || (!!options.origin && origin === options.origin); }

/*
 * Whether a call can come from the app. Web pages have an origin of their own, except in a sandboxed frame
 * where it is "null" too. Those are told from the app by the browser's name, which a page cannot change.
 * With a key none of that is needed.
 */
function trusted(req, options) {
  var host = req.headers.host || '';
  var origin = req.headers.origin;
  if (!HOME_HOST.test(host) && host.toLowerCase() !== options.host) return false;
  if (origin === undefined) return true;
  return fromApp(origin, options) && (!!options.key || /\bTizen\b/.test(req.headers['user-agent'] || ''));
}

function cors(req) {
  var origin = req.headers.origin;
  if (!req.fromApp) return {};
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Credentials': 'true',
    'Access-Control-Allow-Headers': 'Content-Type, X-Soffan-Session',
    'Access-Control-Allow-Methods': 'GET, POST',
    'Access-Control-Expose-Headers': 'X-Soffan-Session'
  };
}

function send(req, res, status, data) {
  res.writeHead(status, Object.assign({ 'Content-Type': 'application/json' }, cors(req)));
  res.end(JSON.stringify(data));
}
function refuse(req, res, status, message, reason) { send(req, res, status, { message: message, reason: reason }); }

// Runs in the trailer page. Written for old TV browsers. The app sends commands, the page reports back.
function trailerPlayer() {
  var player = null;
  var ready = false;
  function tell(name, value) { window.parent.postMessage({ soffan: name, value: value }, '*'); }
  window.onYouTubeIframeAPIReady = function () {
    player = new window.YT.Player('player', {
      host: 'https://www.youtube-nocookie.com',
      videoId: document.body.getAttribute('data-key'),
      width: '100%',
      height: '100%',
      playerVars: {
        autoplay: 1, controls: 0, disablekb: 1, fs: 0, iv_load_policy: 3,
        origin: window.location.origin, playsinline: 1, rel: 0
      },
      events: {
        onReady: function () { ready = true; tell('ready'); player.playVideo(); },
        onStateChange: function (event) { tell('state', event.data); },
        onError: function (event) { tell('error', event.data); }
      }
    });
  };
  window.addEventListener('message', function (event) {
    if (event.source !== window.parent || !ready || !event.data) return;
    var command = event.data.soffan;
    var playing = player.getPlayerState() === 1;
    if (command === 'pause' || (command === 'toggle' && playing)) player.pauseVideo();
    else if (command === 'play' || command === 'toggle') player.playVideo();
    else if (command === 'seek') player.seekTo(Math.max(0, player.getCurrentTime() + Number(event.data.value)), true);
  });
}

/* Gives { html, policy }. The app for Google TV has the same page, see android/prepare.js. */
function trailer(id, nonce) {
  var policy = "default-src 'none'; script-src 'nonce-" + nonce + "' https://www.youtube.com; " +
    "style-src 'nonce-" + nonce + "'; frame-src https://www.youtube-nocookie.com; base-uri 'none'; form-action 'none'";
  var html = [
    '<!DOCTYPE html>',
    '<html lang="en"><head><meta charset="utf-8"><title>Trailer</title>',
    '<style nonce="' + nonce + '">html,body,iframe{display:block;margin:0;width:100%;height:100%;border:0;overflow:hidden;background:#000}</style>',
    '</head><body data-key="' + id + '"><div id="player"></div>',
    '<script nonce="' + nonce + '">(' + trailerPlayer + ')();</script>',
    '<script nonce="' + nonce + '" src="https://www.youtube.com/iframe_api"></script>',
    '</body></html>'
  ].join('\n');
  return { html: html, policy: policy };
}

function trailerPage(res, id) {
  var page = trailer(id, crypto.randomBytes(16).toString('base64'));
  res.writeHead(200, {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin', // YouTube refuses to play without a referrer
    'Content-Security-Policy': page.policy
  });
  res.end(page.html);
}

function sharedFile(req, res, folder, name) {
  var host = req.headers.host; // checked in trusted()
  fs.readFile(join(folder, name), function (error, data) {
    if (error) return refuse(req, res, 404, 'Not shared');
    var type = SHARED[name];
    if (type === 'application/json') data = data.toString().replace(/\{base\}/g, 'http://' + host + '/soffan');
    res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff' });
    res.end(data);
  });
}

function forward(seerr, req, res, path) {
  var chunks = [];
  var size = 0;
  req.on('data', function (chunk) {
    size += chunk.length;
    if (size > MAX_BODY) return req.destroy();
    chunks.push(chunk);
  });
  req.on('end', function () {
    var body = Buffer.concat(chunks);
    var headers = { Accept: 'application/json' };
    if (body.length) {
      headers['Content-Type'] = 'application/json';
      headers['Content-Length'] = body.length;
    }
    var session = req.headers['x-soffan-session'];
    if (session && /^[\w%.+/=-]{1,500}$/.test(session)) headers.Cookie = 'connect.sid=' + session;

    var upstream = (seerr.protocol === 'https:' ? https : http).request({
      protocol: seerr.protocol,
      hostname: seerr.hostname,
      port: seerr.port,
      method: req.method,
      path: seerr.pathname.replace(/\/$/, '') + path,
      headers: headers
    }, function (answer) {
      if (answer.statusCode < 200) { // nothing a server should say, and writeHead would throw
        answer.resume();
        return refuse(req, res, 502, 'The bridge cannot reach Seerr.', 'bad answer');
      }
      var out = Object.assign({ 'Content-Type': answer.headers['content-type'] || 'application/json' }, cors(req));
      var cookie = [].concat(answer.headers['set-cookie'] || []).join('\n').match(/(?:^|\n)connect\.sid=([^;\n]+)/);
      if (cookie) out['X-Soffan-Session'] = cookie[1];
      res.writeHead(answer.statusCode, out);
      answer.pipe(res);
    });
    upstream.setTimeout(TIMEOUT, function () { upstream.abort(); });
    upstream.on('error', function (error) {
      if (res.headersSent) res.end();
      else refuse(req, res, 502, 'The bridge cannot reach Seerr.', error.code || 'no answer');
    });
    upstream.end(body);
  });
}

/*
 * Gives a server that is not listening yet.
 *   seerr  Seerr's address
 *   key    if given, every path but the trailer page has to start with /key
 *   share  folder with the files for Apps2Samsung, if any
 *   host   a name the bridge is reached by, other than those at home
 *   origin where the page of the app comes from, when it is not a file
 *   closed set to true later on, when nothing more may be passed on
 */
function create(options) {
  var seerr = parse(options.seerr);
  if (!/^https?:$/.test(seerr.protocol) || !seerr.hostname) throw new Error('Bad address');

  return http.createServer(function (req, res) {
    req.fromApp = fromApp(req.headers.origin, options);
    if (/[^\x21-\x7e]/.test(req.url)) return refuse(req, res, 400, 'Bad address');
    if (!trusted(req, options)) return refuse(req, res, 403, 'Not for web pages');
    if (req.method === 'OPTIONS') {
      res.writeHead(204, cors(req));
      return res.end();
    }
    if (options.closed) return refuse(req, res, 503, 'The bridge is closing.', 'closing');
    var path = req.url.split('?')[0];
    var query = req.url.slice(path.length);
    var get = req.method === 'GET';

    // The trailer page runs YouTube's script, so it must not know the key.
    var wanted = get && path.match(/^\/trailer\/([\w-]{6,20})$/);
    if (wanted) return trailerPage(res, wanted[1]);

    if (options.key) {
      if (path.indexOf('/' + options.key + '/') !== 0) return refuse(req, res, 404, 'Not forwarded');
      path = path.slice(options.key.length + 1);
    }
    if (get && path === '/soffan') return send(req, res, 200, { soffan: true }); // how the app recognises the bridge
    var file = get && options.share && path.match(/^\/soffan\/([\w.]+)$/);
    if (file && Object.prototype.hasOwnProperty.call(SHARED, file[1])) return sharedFile(req, res, options.share, file[1]);

    var allowed = ALLOWED.some(function (rule) { return rule[0] === req.method && rule[1].test(path); });
    if (!allowed) return refuse(req, res, 404, 'Not forwarded');
    forward(seerr, req, res, path + query);
  });
}

module.exports = create;
module.exports.trailer = trailer;

if (require.main === module) {
  var target = process.env.SEERR_URL || 'http://localhost:5055';
  var port = Number(process.env.PORT || 5056);
  create({ seerr: target, share: process.env.SHARE_DIR || join(__dirname, 'share'), host: (process.env.PUBLIC_HOST || '').toLowerCase() })
    .listen(port, function () { console.log('Soffan bridge on port ' + port + ' -> ' + parse(target).host); });
}
