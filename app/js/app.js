/* Start-up and key handling. */
'use strict';

(function () {
  var K = S.KEY;

  if (window.tizen && window.tizen.tvinputdevice) {
    ['MediaPlayPause', 'MediaPlay', 'MediaPause', 'MediaStop', 'MediaFastForward', 'MediaRewind'].forEach(function (key) {
      try { window.tizen.tvinputdevice.registerKey(key); } catch (e) { /* not on this remote */ }
    });
  }

  function exit() {
    if (window.tizen) window.tizen.application.getCurrentApplication().exit();
  }

  document.addEventListener('keydown', function (event) {
    var code = event.keyCode;
    var screen = S.app.top();
    var editing = document.activeElement && document.activeElement.tagName === 'INPUT';
    screen.touched = true;

    if (editing) {
      // Leave the arrows and Backspace to the text field and the TV keyboard.
      var finish = code === K.ENTER || code === K.IME_DONE || code === K.IME_CANCEL ||
        code === K.BACK || code === K.ESC;
      if (finish) {
        var field = document.activeElement.parentElement;
        event.preventDefault();
        document.activeElement.blur();
        if (field.onSubmit && (code === K.ENTER || code === K.IME_DONE)) field.onSubmit();
      } else if (code === K.UP || code === K.DOWN) {
        event.preventDefault();
        document.activeElement.blur();
        S.nav.move(screen.el, code);
      }
      return;
    }

    event.preventDefault();
    if (screen.onKey) return screen.onKey(code);

    if (S.game.key(code)) return;
    if (code === K.LEFT || code === K.UP || code === K.RIGHT || code === K.DOWN) S.nav.move(screen.el, code);
    else if (code === K.ENTER) S.nav.select();
    else if (code === K.BACK || code === K.ESC || code === K.BACKSPACE) {
      if (S.app.depth() > 1) S.app.pop();
      else exit();
    }
  });

  /* The sofa in the middle of the screen while the first titles load. It never waits for anything. */
  function hideSplash() {
    var splash = document.getElementById('splash');
    splash.classList.add('leaving');
    setTimeout(function () { splash.parentElement.removeChild(splash); }, 300);
  }
  setTimeout(hideSplash, 1100);

  S.stats.add('starts');
  S.screens.start();
  S.preview.listen();

  if (window.tizen && !(window.webapis && window.webapis.avplay)) {
    S.app.toast(S.t('player.noPlayer'));
  }
})();
