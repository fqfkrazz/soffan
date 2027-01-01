/*
 * A page where the user's phone sends one picture to the TV, for the background of the app. Opened by
 * service.js when the user asks for it in the app (js/upload.js).
 *
 * It is the only thing in Soffan that other devices can reach on the TV, so:
 *  - only devices on the home network get an answer, and only at an address in numbers
 *  - nothing is taken without the six digits that the TV shows, and five wrong ones close the page
 *  - it takes one JPEG, keeps it in memory only, and gives it to nobody but the app, which has a key
 *  - it closes when the app has the picture, when the app stops asking for it, and after ten minutes
 *
 * Older TVs run Node 4, so no newer syntax here.
 */
'use strict';
var http = require('http');
var crypto = require('crypto');

var MAX_PICTURE = 2.5 * 1024 * 1024;
var MAX_WRONG = 5;
var OPEN_MS = 10 * 60 * 1000;
var UNASKED_MS = 15000; // the app asks every second

/* The device's address when it is in the home network, otherwise ''. */
function atHome(address) {
  var ip = String(address || '').replace(/^::ffff:/, '');
  return /^(10\.|127\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.)[\d.]+$/.test(ip) ? ip : '';
}
function hash(text) { return crypto.createHash('sha256').update(String(text)).digest('hex'); }
function forAttribute(text) {
  return text.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

// Runs on the phone. It makes the picture smaller there, which also leaves out where and when it was taken.
function phonePage() {
  var LONGEST = 2560;
  var LARGEST = 1.5 * 1024 * 1024;
  var texts = JSON.parse(document.body.getAttribute('data-texts'));
  function byId(id) { return document.getElementById(id); }
  function say(name) { byId('status').textContent = texts[name]; }
  ['title', 'intro', 'choose'].forEach(function (name) { byId(name).textContent = texts[name]; });
  document.title = 'Soffan';

  var fromLink = window.location.hash.slice(1);
  var code = byId('code');
  code.setAttribute('placeholder', texts.code);
  if (/^\d{6}$/.test(fromLink)) {
    code.value = fromLink;
    code.style.display = 'none';
  }

  function send(picture) {
    say('sending');
    var xhr = new XMLHttpRequest();
    xhr.open('POST', '/picture');
    xhr.setRequestHeader('Content-Type', 'image/jpeg');
    xhr.setRequestHeader('X-Soffan-Code', code.value.replace(/\D/g, ''));
    xhr.onload = function () {
      if (xhr.status === 403) code.style.display = '';
      say(xhr.status === 200 ? 'done' : xhr.status === 403 ? 'wrong' : 'failed');
      if (xhr.status === 200) byId('choose').style.display = 'none';
    };
    xhr.onerror = function () { say('failed'); };
    xhr.send(picture);
  }
  function shrink(image) {
    var scale = Math.min(1, LONGEST / Math.max(image.naturalWidth, image.naturalHeight));
    var canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    var context = canvas.getContext('2d');
    context.fillStyle = '#10121a'; // behind a picture that is partly see-through
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    (function attempt(quality) {
      canvas.toBlob(function (picture) {
        if (!picture) return say('notPicture');
        if (picture.size > LARGEST && quality > 0.4) return attempt(quality - 0.15);
        send(picture);
      }, 'image/jpeg', quality);
    })(0.85);
  }
  byId('file').addEventListener('change', function () {
    var file = this.files[0];
    if (!file) return;
    var image = new Image();
    image.onload = function () { shrink(image); };
    image.onerror = function () { say('notPicture'); };
    image.src = URL.createObjectURL(file);
    this.value = ''; // so that the same one can be chosen again
  });
}

function page(options) {
  var nonce = crypto.randomBytes(16).toString('base64');
  return {
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'X-Frame-Options': 'DENY',
      'Content-Security-Policy': "default-src 'none'; script-src 'nonce-" + nonce + "'; style-src 'nonce-" + nonce + "'; " +
        "img-src blob:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"
    },
    body: [
      '<!DOCTYPE html>',
      '<html lang="' + forAttribute(options.language) + '"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Soffan</title>',
      '<style nonce="' + nonce + '">',
      'body{margin:0;padding:40px 24px;background:#10121a;color:#eef0f6;font:18px/1.5 sans-serif;text-align:center}',
      'h1{font-size:28px}#code{display:block;width:220px;margin:0 auto 24px;padding:14px;font-size:22px;text-align:center;border:0;border-radius:12px;background:#252a3a;color:#fff}',
      'label{display:inline-block;padding:18px 36px;border-radius:40px;background:#3d5afe;font-size:20px}input[type=file]{display:none}#status{min-height:60px;margin-top:28px;font-size:20px}',
      '</style></head><body data-texts="' + forAttribute(JSON.stringify(options.texts)) + '">',
      '<h1 id="title"></h1><p id="intro"></p><input id="code" inputmode="numeric" autocomplete="off" maxlength="6">',
      '<label><span id="choose"></span><input id="file" type="file" accept="image/*"></label><p id="status"></p>',
      '<script nonce="' + nonce + '">(' + phonePage + ')();</script>',
      '</body></html>'
    ].join('\n')
  };
}

/*
 * Gives a server that is not listening yet. options are { port, key, code, language, texts }.
 * onClosed() is called once, when it has closed by itself.
 */
module.exports = function (options, onClosed) {
  var picture = null;
  var receiving = false;
  var wrong = 0;
  var opened = Date.now();
  var asked = opened;
  var closed = false;

  function answer(res, status, body, headers) {
    res.writeHead(status, Object.assign({ 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', Connection: 'close' }, headers));
    res.end(body);
  }

  function receive(req, res) {
    if (closed || picture || receiving) return answer(res, 409);
    if (hash(req.headers['x-soffan-code']) !== hash(options.code)) {
      wrong += 1;
      if (wrong >= MAX_WRONG) server.leave();
      // The phone hears nothing until it has sent everything, so the picture is read, and thrown away.
      req.on('end', function () { answer(res, 403); });
      req.resume();
      return;
    }
    var chunks = [];
    var size = 0;
    receiving = true;
    req.on('data', function (chunk) {
      size += chunk.length;
      if (size > MAX_PICTURE) return req.destroy();
      chunks.push(chunk);
    });
    req.on('close', function () { receiving = false; });
    req.on('end', function () {
      var data = Buffer.concat(chunks);
      receiving = false;
      if (data.length < 4 || data[0] !== 0xff || data[1] !== 0xd8 || data[2] !== 0xff) return answer(res, 415);
      picture = data;
      answer(res, 200);
    });
  }

  var server = http.createServer(function (req, res) {
    var from = atHome(req.socket.remoteAddress);
    var host = req.headers.host || '';
    var origin = req.headers.origin;
    var path = req.url.split('?')[0];
    if (!from) return req.socket.destroy();

    if (path === '/' + options.key + '/picture' && from === '127.0.0.1' && req.method === 'GET') {
      asked = Date.now();
      var mine = origin === 'null' || origin === 'file://' ? { 'Access-Control-Allow-Origin': origin } : {};
      if (!picture) return answer(res, 204, undefined, mine);
      res.on('finish', function () { server.leave(); });
      mine['Content-Type'] = 'image/jpeg';
      return answer(res, 200, picture, mine);
    }

    // With a name instead of an address, a web page could have pointed it here.
    if (!/^\d+\.\d+\.\d+\.\d+:\d+$/.test(host) || (origin && origin !== 'http://' + host)) return answer(res, 403);
    if (req.method === 'GET' && path === '/') {
      var made = page(options);
      return answer(res, 200, made.body, made.headers);
    }
    if (req.method === 'POST' && path === '/picture') return receive(req, res);
    answer(res, 404);
  });
  server.maxConnections = 10;
  server.setTimeout(30000);

  var timer = setInterval(function () {
    if (Date.now() - asked > UNASKED_MS || Date.now() - opened > OPEN_MS) server.leave();
  }, 1000);

  /* Closes it. quietly is for when somebody else has decided it. */
  server.leave = function (quietly) {
    if (closed) return;
    closed = true;
    clearInterval(timer);
    try { server.close(); } catch (e) { /* it never got started */ }
    if (!quietly) onClosed();
  };
  return server;
};
