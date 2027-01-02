/* Start-up and key handling. */
'use strict';

(function () {
  var K = S.KEY;

  if (window.tizen && window.tizen.tvinputdevice) {
    ['MediaPlayPause', 'MediaPlay', 'MediaPause', 'MediaStop', 'MediaFastForward', 'MediaRewind'].forEach(function (key) {
      try { window.tizen.tvinputdevice.registerKey(key); } catch (e) { /* not on this remote */ }
    });
  }

  // Keys on a keyboard that do the same as one on the remote control.
  var SAME = { 32: K.PLAY_PAUSE, 179: K.PLAY_PAUSE, 178: K.STOP, 107: K.LOUDER, 187: K.LOUDER, 109: K.QUIETER, 189: K.QUIETER };

  /* What a key does. Gives false when it is left to the text field. */
  function press(code) {
    var screen = S.app.top();
    var editing = document.activeElement && document.activeElement.tagName === 'INPUT';
    screen.touched = true;

    if (editing) {
      // Leave the arrows and Backspace to the text field and the TV keyboard.
      var finish = code === K.ENTER || code === K.IME_DONE || code === K.IME_CANCEL ||
        code === K.BACK || code === K.ESC;
      if (finish) {
        var field = document.activeElement.parentElement;
        document.activeElement.blur();
        if (field.onSubmit && (code === K.ENTER || code === K.IME_DONE)) field.onSubmit();
      } else if (code === K.UP || code === K.DOWN) {
        document.activeElement.blur();
        S.nav.move(screen.el, code);
      } else return false;
      return true;
    }

    if (screen.onKey) {
      screen.onKey(code);
      return true;
    }
    if (S.game.key(code)) return true;
    if (code === K.LEFT || code === K.UP || code === K.RIGHT || code === K.DOWN) S.nav.move(screen.el, code);
    else if (code === K.ENTER) S.nav.select();
    else if (code === K.BACK || code === K.ESC || code === K.BACKSPACE) {
      if (S.app.depth() > 1) S.app.pop();
      else S.host.leave();
    }
    return true;
  }
  S.app.press = press;

  /* On a computer a text field can be written in at once, without OK first. */
  function startsWriting(event) {
    var field = S.nav.current();
    return S.host.kind === 'desktop' && !S.app.top().onKey && field && field.input &&
      event.key.length === 1 && event.key !== ' ' && !event.ctrlKey && !event.altKey && !event.metaKey;
  }

  document.addEventListener('keydown', function (event) {
    var code = event.keyCode;
    var writing = document.activeElement && document.activeElement.tagName === 'INPUT';
    if (!writing && startsWriting(event)) {
      S.app.top().touched = true;
      S.nav.current().input.focus(); // which then gets the letter
      return;
    }
    if (S.host.kind !== 'samsung' && !writing && SAME[code]) code = SAME[code];
    if (press(code)) event.preventDefault();
  });
  if (S.host.pointer) S.pointer.start();
  if (S.host.touch) S.touch.start();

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
