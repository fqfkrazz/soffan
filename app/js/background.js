/*
 * A picture from a film or series behind the screens, picked by chance from the user's own library.
 * Nothing waits for it, and nothing is said when there is none: the app is fine with a plain background.
 */
'use strict';

S.background = (function () {
  var EVERY = 3 * 60000;
  var FADE = 1500; // as in the style sheet
  var PER_CALL = 12;
  var waiting = []; // addresses of pictures not shown yet
  var timer = null;
  var round = 0; // what was asked for before stop() must not show up after it

  function host() { return document.getElementById('background'); }
  function chosen() { return S.storage.get('background') === 'plain' ? 'plain' : 'library'; }

  function show(mine) {
    var image = S.el('img', { alt: '' });
    image.onload = function () {
      if (mine !== round) return;
      var old = [].slice.call(host().children);
      host().appendChild(image);
      image.getBoundingClientRect(); // places it before it starts to fade in
      image.className = 'shown';
      old.forEach(function (node) { node.className = ''; });
      setTimeout(function () {
        old.forEach(function (node) { if (node.parentElement) node.parentElement.removeChild(node); });
      }, FADE);
    };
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
    if (timer || chosen() === 'plain') return;
    timer = setInterval(function () {
      if (!document.hidden && !document.body.classList.contains('playing')) next();
    }, EVERY);
    next();
  }

  function stop() {
    round += 1;
    clearInterval(timer);
    timer = null;
    waiting = [];
    S.clear(host());
  }

  return {
    start: start,
    stop: stop,
    chosen: chosen,
    options: function () {
      return [{ id: 'library', label: S.t('settings.backgroundLibrary') }, { id: 'plain', label: S.t('settings.backgroundPlain') }];
    },
    choose: function (id) {
      S.storage.set('background', id);
      stop();
      start();
    }
  };
})();
