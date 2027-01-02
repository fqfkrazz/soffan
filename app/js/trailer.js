/*
 * Trailers from YouTube. The bridge serves a small page with YouTube's player, shown here in a
 * sandboxed frame. The remote control stays with the app, which sends the player its commands.
 */
'use strict';

S.trailer = (function () {
  var LOAD_TIMEOUT = 15000;
  var ENDED = 0; // YouTube's player state

  function open(keys, title) {
    var queue = keys.slice();
    var round = 0; // only the latest trailer may be shown
    var frame = null;
    var loadTimer = null;
    var osdTimer = null;
    var spinner = S.ui.sofa('spinner', S.t('trailer.loading'));
    var osd = S.el('div', { class: 'osd' }, [
      S.el('div', { class: 'osd-title', text: S.t('trailer.title', { title: title }) }),
      S.el('div', { class: 'osd-hint', text: S.t(S.host.touch ? 'trailer.touch' : 'trailer.keys') })
    ]);
    var el = S.el('div', { class: 'screen trailer' }, [spinner, osd, S.host.touch && S.touch.buttons({}).el]);
    var screen = { el: el, body: el, picture: null, covers: true };

    function close(message) {
      if (!screen.alive) return;
      S.app.pop();
      if (message) S.app.toast(message);
    }

    function removeFrame() {
      clearTimeout(loadTimer);
      if (frame) el.removeChild(frame);
      frame = null;
    }

    /* Some videos may not be shown outside YouTube. Then the next one is tried. */
    function next(message) {
      removeFrame();
      if (!queue.length) return close(message);
      var mine = ++round;
      spinner.classList.remove('hidden');
      S.seerr.trailerUrl(queue.shift()).then(function (url) {
        if (!screen.alive || mine !== round) return;
        frame = S.el('iframe', {
          class: 'trailer-frame', src: url, tabindex: '-1',
          allow: 'autoplay; encrypted-media', sandbox: 'allow-scripts allow-same-origin'
        });
        el.insertBefore(frame, el.firstChild);
        loadTimer = setTimeout(function () {
          next(S.t('trailer.failed'));
        }, LOAD_TIMEOUT);
      }).catch(function (error) { close(error.message); });
    }

    function send(command, value) {
      if (frame) frame.contentWindow.postMessage({ soffan: command, value: value }, '*');
    }

    function showOsd() {
      osd.classList.remove('hidden');
      el.classList.add('controls');
      clearTimeout(osdTimer);
      osdTimer = setTimeout(function () {
        osd.classList.add('hidden');
        el.classList.remove('controls');
      }, 5000);
    }

    function receive(event) {
      if (!frame || event.source !== frame.contentWindow || !event.data) return;
      var name = event.data.soffan;
      if (name === 'ready') {
        clearTimeout(loadTimer);
        spinner.classList.add('hidden');
        showOsd();
      } else if (name === 'error') next(S.t('trailer.blocked'));
      else if (name === 'state' && event.data.value === ENDED) close();
    }

    /* If the player takes the keyboard focus, the Back button would stop working. */
    function keepFocus() {
      setTimeout(function () {
        if (!screen.alive || !frame || document.activeElement !== frame) return;
        frame.blur();
        window.focus();
      }, 0);
    }
    function visibility() { if (document.hidden) send('pause'); }

    screen.onKey = function (code) {
      var K = S.KEY;
      if (code === K.BACK || code === K.ESC || code === K.BACKSPACE || code === K.STOP) return close();
      if (code === K.ENTER || code === K.PLAY_PAUSE) send('toggle');
      else if (code === K.PLAY) send('play');
      else if (code === K.PAUSE) send('pause');
      else if (code === K.LEFT || code === K.REW) send('seek', -10);
      else if (code === K.RIGHT || code === K.FF) send('seek', 10);
      showOsd();
    };
    screen.onClick = function () {
      screen.onKey(S.KEY.ENTER);
      return true;
    };
    screen.onPointer = showOsd;
    screen.onDestroy = function () {
      removeFrame();
      clearTimeout(osdTimer);
      window.removeEventListener('message', receive);
      window.removeEventListener('blur', keepFocus);
      document.removeEventListener('visibilitychange', visibility);
    };

    window.addEventListener('message', receive);
    window.addEventListener('blur', keepFocus);
    document.addEventListener('visibilitychange', visibility);
    S.app.push(screen);
    S.stats.add('trailers');
    next();
  }

  return { open: open };
})();
