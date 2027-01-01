/* Shared helpers. Written for old TV browsers (Chromium 56): no ?. or ??. */
'use strict';

var S = window.S || {};
window.S = S;

S.VERSION = '0.12.0';

/*
 * Builds elements. Server data only ever goes in as text, never as HTML. Children that are empty are left out,
 * also 0, which is what "how many && element" gives when there are none.
 */
S.el = function (tag, props, children) {
  var node = document.createElement(tag);
  Object.keys(props || {}).forEach(function (key) {
    var value = props[key];
    if (value === null || value === undefined || value === false) return;
    if (key === 'class') node.className = value;
    else if (key === 'text') node.textContent = value;
    else if (key === 'onSelect') node.onSelect = value;
    else node.setAttribute(key, value);
  });
  [].concat(children || []).forEach(function (child) {
    if (!child) return;
    node.appendChild(typeof child === 'string' ? document.createTextNode(child) : child);
  });
  return node;
};

S.clear = function (node) {
  while (node.firstChild) node.removeChild(node.firstChild);
  return node;
};

S.storage = {
  get: function (key) {
    try { return JSON.parse(localStorage.getItem('soffan.' + key)); } catch (e) { return null; }
  },
  set: function (key, value) { localStorage.setItem('soffan.' + key, JSON.stringify(value)); },
  remove: function (key) { localStorage.removeItem('soffan.' + key); }
};

/* A whole number from 0 up to, but not including, limit. It cannot be guessed. */
S.random = function (limit) { return window.crypto.getRandomValues(new Uint32Array(1))[0] % limit; };
S.randomKey = function () {
  return [].map.call(window.crypto.getRandomValues(new Uint8Array(16)), function (b) { return (b < 16 ? '0' : '') + b.toString(16); }).join('');
};

/* Addresses on the home network (or a Tailscale address). */
S.isLocalHost = function (host) {
  host = host.toLowerCase();
  if (host.charAt(0) === '[') return /^\[(::1\]|f[cd][0-9a-f]{2}:|fe80:)/.test(host);
  var ip = host.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  if (ip) {
    var a = +ip[1], b = +ip[2];
    return a === 10 || a === 127 || (a === 192 && b === 168) ||
      (a === 172 && b >= 16 && b <= 31) || (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254);
  }
  return host.indexOf('.') === -1 || /\.(local|lan|home|home\.arpa)$/.test(host);
};

/* Plain http is allowed on the home network only, so passwords never cross the internet unencrypted. */
S.normalizeServerUrl = function (input) {
  var text = String(input || '').trim();
  if (!text) throw new Error(S.t('error.addressMissing'));
  var hasScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(text);
  var url;
  try {
    url = new URL(hasScheme ? text : 'http://' + text);
    if (!hasScheme && !S.isLocalHost(url.hostname)) url = new URL('https://' + text);
  } catch (e) {
    throw new Error(S.t('error.addressInvalid'));
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error(S.t('error.addressScheme'));
  if (url.username || url.password) throw new Error(S.t('error.addressWithPassword'));
  if (url.protocol === 'http:' && !S.isLocalHost(url.hostname)) {
    throw new Error(S.t('error.needsHttps'));
  }
  return (url.protocol + '//' + url.host + url.pathname).replace(/\/+$/, '');
};

S.query = function (params) {
  var parts = [];
  Object.keys(params || {}).forEach(function (key) {
    var value = params[key];
    if (value === null || value === undefined || value === '') return;
    // Seerr rejects the characters that encodeURIComponent leaves unencoded.
    var encoded = encodeURIComponent(value).replace(/[!'()*]/g, function (c) {
      return '%' + c.charCodeAt(0).toString(16).toUpperCase();
    });
    parts.push(encodeURIComponent(key) + '=' + encoded);
  });
  return parts.length ? '?' + parts.join('&') : '';
};

/* What an answer from a server gives: its data, or an error that says what the server said. */
S.readAnswer = function (status, text, raw) {
  var data = text;
  if (!raw) {
    try { data = text ? JSON.parse(text) : null; } catch (e) { /* not JSON */ }
  }
  if (status >= 200 && status < 300) return data;
  var detail = data && typeof data === 'object' && (data.message || data.error);
  var error = new Error(detail || S.t('error.status', { status: status }));
  error.status = status;
  error.reason = data && data.reason;
  throw error;
};

S.request = function (options) {
  return new Promise(function (resolve, reject) {
    var xhr = new XMLHttpRequest();
    xhr.open(options.method || 'GET', options.url, true);
    xhr.timeout = options.timeout || 20000;
    xhr.withCredentials = !!options.withCredentials;
    Object.keys(options.headers || {}).forEach(function (name) {
      xhr.setRequestHeader(name, options.headers[name]);
    });
    if (options.body !== undefined) xhr.setRequestHeader('Content-Type', 'application/json');

    function fail(message) {
      var error = new Error(message);
      error.status = 0;
      reject(error);
    }
    xhr.onload = function () {
      if (options.onHeaders) options.onHeaders(function (name) { return xhr.getResponseHeader(name); });
      try { resolve(S.readAnswer(xhr.status, xhr.responseText, options.raw)); } catch (error) { reject(error); }
    };
    xhr.onerror = function () { fail(S.t('error.unreachable')); };
    xhr.ontimeout = function () { fail(S.t('error.timeout')); };
    xhr.send(options.body === undefined ? null : JSON.stringify(options.body));
  });
};

S.pad = function (n) { return n < 10 ? '0' + n : String(n); };

S.formatClock = function (date) { return S.pad(date.getHours()) + ':' + S.pad(date.getMinutes()); };

/* 95 minutes becomes "1 h 35 min". */
S.formatLength = function (minutes) {
  var h = Math.floor(minutes / 60);
  var m = minutes % 60;
  return S.t(!h ? 'length.minutes' : m ? 'length.hoursMinutes' : 'length.hours', { hours: h, minutes: m });
};

S.formatTime = function (ms) {
  var total = Math.max(0, Math.floor(ms / 1000));
  var h = Math.floor(total / 3600);
  var m = Math.floor(total % 3600 / 60);
  return (h ? h + ':' + S.pad(m) : m) + ':' + S.pad(total % 60);
};
