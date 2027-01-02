/*
 * What is behind the screens: pictures picked by chance from the user's own library, colors that blend
 * into each other, a picture of the user's own, or nothing. The page where it is chosen is wallpaper.js.
 * Nothing waits for a picture, and nothing is said when there is none: the app is fine with a plain background.
 * On the page of a title, its own picture takes over (title below).
 */
'use strict';

S.background = (function () {
  var EVERY = 3 * 60000;
  var FADE = 1500; // as in the style sheet
  var QUICK = 600; // and for the pictures of titles, which follow the user
  var PATIENCE = 1000; // how long the picture of one title may be behind another
  var REST = 200; // how long a title has the focus before its picture is fetched, in case it is opened
  var KEEP = 4; // how many such pictures are kept
  var PER_CALL = 12;
  var DIM = 0.24; // how much of a picture shows, so that the texts can be read whatever is on it
  var TITLE = 0.22; // the same for the picture of a title
  var CLEAR = 0.6; // and at most, for a dark picture of the user's own
  var PLAIN = [16, 18, 26]; // the color below everything, as in the style sheet
  var LIGHTEST = 0.0705; // what the small grey texts can have behind them with a contrast of 4.5
  var KINDS = ['library', 'colors', 'own', 'plain'];
  // Each is dark enough for the texts, so every blend of them is too.
  var COLORS = {
    red: '#8c1d3a', rust: '#7d2a10', amber: '#63400a', green: '#0f5130', teal: '#0b4f55', petrol: '#0c4a78',
    blue: '#1d3ca3', violet: '#43279b', purple: '#6a2390', pink: '#7e1d68', grey: '#3c4354', night: '#10121a'
  };
  var FITS = ['cover', 'contain', 'fill', 'none']; // as in CSS
  var waiting = []; // addresses of pictures not shown yet
  var timer = null;
  var running = false;
  var round = 0; // what was asked for before stop() must not show up after it
  var wanted = ''; // the picture of the title on the screen
  var ready = []; // pictures of titles that may be opened
  var resting = null;

  function host() { return document.getElementById('background'); }
  function scene() { return document.getElementById('scene'); }
  function one(list, value, otherwise) { return list.indexOf(value) === -1 ? otherwise : value; }
  function chosen() { return one(KINDS, S.storage.get('background'), 'library'); }
  function fit() { return one(FITS, S.storage.get('pictureFit'), 'cover'); }
  function picture() {
    var data = S.storage.get('picture');
    return /^data:image\/jpeg;base64,/.test(data) ? data : '';
  }
  function picked() {
    var saved = S.storage.get('colors');
    return Array.isArray(saved) ? saved.filter(function (name) { return COLORS.hasOwnProperty(name); }) : ['blue', 'purple', 'red'];
  }

  function fadeOut(nodes, time) {
    nodes.forEach(function (node) { node.style.opacity = 0; });
    setTimeout(function () {
      nodes.forEach(function (node) { if (node.parentElement) node.parentElement.removeChild(node); });
    }, time);
  }

  /* Fades in a picture or a surface, and fades out what was there. */
  function put(place, node, strength, time) {
    var old = [].slice.call(place.children);
    place.appendChild(node);
    node.getBoundingClientRect(); // places it before it starts to fade in
    node.style.opacity = strength;
    fadeOut(old, time);
  }

  function uncover() {
    fadeOut([].slice.call(scene().children), QUICK);
    host().classList.remove('covered');
  }

  /* The picture at an address, one of those kept if it is there. */
  function pictureAt(url) {
    var kept = ready.filter(function (image) { return image.address === url; })[0];
    ready = ready.filter(function (image) { return image !== kept; });
    if (kept && (kept.naturalWidth || !kept.complete)) return kept; // not one that failed
    var image = S.el('img', { alt: '' });
    image.address = url;
    image.src = url;
    return image;
  }

  /* Fetches the picture of a title the user has stopped at, so that it is here if the title is opened. */
  function prepare(url) {
    clearTimeout(resting);
    resting = setTimeout(function () {
      if (url && url !== wanted) ready = ready.concat(pictureAt(url)).slice(-KEEP);
    }, REST);
  }

  function whenLoaded(image, done, failed) {
    // Made ready to be drawn first, where the TV can, so that the fading does not start with a halt.
    function loaded() {
      if (image.decode) image.decode().then(done, done);
      else done();
    }
    if (image.complete && image.naturalWidth) return loaded();
    image.onload = loaded;
    image.onerror = failed;
  }

  /*
   * Puts the picture of a title in front of the background, or with '' lets the background come back. What is
   * there stays until the new picture has loaded, so that one goes over into the other.
   */
  function title(url) {
    if (url === wanted) return;
    wanted = url;
    if (!url) return uncover();
    var image = pictureAt(url);
    whenLoaded(image, function () {
      if (wanted !== url) return;
      put(scene(), image, TITLE, QUICK);
      host().classList.add('covered');
    }, function () { if (wanted === url) title(''); });
    setTimeout(function () { if (wanted === url && !image.parentElement) uncover(); }, PATIENCE);
  }

  function light(color) {
    return color.map(function (v) {
      v /= 255;
      return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
    }).reduce(function (sum, v, i) { return sum + v * [0.2126, 0.7152, 0.0722][i]; }, 0);
  }

  /* How much of a picture can show with its lightest part still dark enough for the texts. */
  function strengthOf(image) {
    var canvas = S.el('canvas', { width: 48, height: 27 });
    var context = canvas.getContext('2d');
    context.drawImage(image, 0, 0, 48, 27);
    var dots = context.getImageData(0, 0, 48, 27).data;
    var lightest = PLAIN;
    for (var i = 0; i < dots.length; i += 4) {
      var dot = [dots[i], dots[i + 1], dots[i + 2]];
      if (light(dot) > light(lightest)) lightest = dot;
    }
    function mixed(share) { return PLAIN.map(function (v, n) { return v + (lightest[n] - v) * share; }); }
    for (var share = CLEAR; share > DIM; share -= 0.02) if (light(mixed(share)) <= LIGHTEST) return share;
    return DIM;
  }

  function showOwn() {
    var mine = round;
    var image = S.el('img', { alt: '' });
    image.style.objectFit = fit();
    image.onload = function () { if (mine === round) put(host(), image, strengthOf(image), FADE); };
    image.src = picture();
  }

  function showColors() {
    var colors = picked().map(function (name) { return COLORS[name]; });
    var surface = S.el('div');
    if (colors.length === 1) colors.push(COLORS.night);
    if (colors.length) surface.style.background = 'linear-gradient(120deg, ' + colors.join(', ') + ')';
    put(host(), surface, 1, FADE);
  }

  function show(mine) {
    var image = S.el('img', { alt: '' });
    image.onload = function () { if (mine === round) put(host(), image, DIM, FADE); };
    image.onerror = function () { if (mine === round && waiting.length) show(mine); };
    image.src = waiting.shift();
  }

  function next() {
    var mine = round;
    if (waiting.length) return show(mine);
    S.jf.backdrops(PER_CALL).then(function (found) {
      if (mine !== round || !found.length) return;
      waiting = found;
      show(mine);
    }).catch(function () { /* plain until the next try */ });
  }

  function start() {
    var kind = chosen();
    if (running) return;
    running = true;
    if (kind === 'colors') showColors();
    else if (kind === 'own' && picture()) showOwn();
    else if (kind === 'library') {
      timer = setInterval(function () {
        if (!document.hidden && !document.body.classList.contains('playing')) next();
      }, EVERY);
      next();
    }
  }

  function halt() {
    round += 1;
    running = false;
    clearInterval(timer);
    waiting = [];
  }

  /* When the user signs out. Nothing is left, not even for as long as it takes to fade. */
  function stop() {
    halt();
    wanted = '';
    ready = [];
    clearTimeout(resting);
    S.clear(scene());
    S.clear(host()).classList.remove('covered');
  }

  function choose(kind) {
    S.storage.set('background', kind);
    halt();
    fadeOut([].slice.call(host().children), FADE);
    start();
  }

  return {
    start: start,
    stop: stop,
    title: title,
    prepare: prepare,
    chosen: chosen,
    choose: choose,
    options: function () {
      // On Google TV there is no way to get a picture yet.
      return [
        { id: 'library', label: S.t('settings.backgroundLibrary') },
        { id: 'colors', label: S.t('settings.backgroundColors') },
        { id: 'own', label: S.t('settings.backgroundOwn') },
        { id: 'plain', label: S.t('settings.backgroundPlain') }
      ].filter(function (o) { return o.id !== 'own' || S.host.kind !== 'android' || S.host.files; });
    },

    colors: COLORS,
    picked: picked,
    /* Adds a color last, or takes it away. */
    toggle: function (name) {
      var list = picked();
      S.storage.set('colors', list.indexOf(name) === -1 ? list.concat(name) : list.filter(function (other) { return other !== name; }));
      showColors();
    },

    hasPicture: function () { return !!picture(); },
    /* Takes a JPEG as a data address. Gives false when the TV has no room for it. */
    setPicture: function (data) {
      try { S.storage.set('picture', data); } catch (e) { return false; }
      choose('own');
      return true;
    },
    fits: function () {
      return [
        { id: 'cover', label: S.t('background.cover') },
        { id: 'contain', label: S.t('background.contain') },
        { id: 'fill', label: S.t('background.fill') },
        { id: 'none', label: S.t('background.none') }
      ];
    },
    fit: fit,
    setFit: function (id) {
      S.storage.set('pictureFit', id);
      [].forEach.call(host().children, function (node) { node.style.objectFit = id; });
    },
    /* The picture can be a private one, so it goes when the user signs out. */
    forget: function () {
      S.storage.remove('picture');
      if (chosen() === 'own') S.storage.remove('background');
    }
  };
})();
