/*
 * Fingers, for phones and tablets. A tap does what a click does (pointer.js), and the page itself is scrolled by the
 * browser (.on-touch in the style sheet). What is here is the rest: buttons on top of a film, pulling the timeline,
 * swipes, and when the keyboard takes half of the screen.
 *
 * A page can have onSwipe(up), and onFinger(x) for wherever a finger is. Something in focus can have onPoint(share, moving), which is also called while it is pulled.
 */
'use strict';

S.touch = (function () {
  var SWIPE = 60; // shorter than this is a tap
  var from = null; // where the finger came down
  var pulled = null; // the timeline, while a finger holds it

  function share(node, x) {
    var box = node.getBoundingClientRect();
    return Math.max(0, Math.min(1, (x - box.left) / box.width));
  }

  function down(event) {
    var touch = event.changedTouches[0];
    document.body.classList.add('touching'); // what has the focus is not marked then, see the style sheet
    from = event.touches.length === 1 ? { x: touch.clientX, y: touch.clientY } : null;
    var node = event.target.closest('.focusable');
    pulled = from && node && node.onPoint ? node : null;
    if (S.app.top().onFinger) S.app.top().onFinger(touch.clientX);
  }
  function moved(event) {
    var x = event.changedTouches[0].clientX;
    if (S.app.top().onFinger) S.app.top().onFinger(x);
    if (!pulled) return;
    event.preventDefault();
    pulled.onPoint(share(pulled, x), true);
  }
  function up(event) {
    var touch = event.changedTouches[0];
    if (pulled) {
      event.preventDefault(); // or a click would come too
      pulled.onPoint(share(pulled, touch.clientX));
      S.app.top().touched = true;
    } else if (from && S.app.top().onSwipe) {
      var y = touch.clientY - from.y;
      if (Math.abs(y) > SWIPE && Math.abs(y) > 2 * Math.abs(touch.clientX - from.x)) S.app.top().onSwipe(y < 0);
    }
    from = pulled = null;
  }

  function round(name, content, act) {
    var made = S.el('div', { class: 'round round-' + name }, [content]);
    made.addEventListener('click', function (event) {
      event.stopPropagation();
      act();
    });
    return made;
  }

  function backButton(act) {
    var made = round('back', S.icon('back'), act);
    made.setAttribute('role', 'button');
    made.setAttribute('aria-label', S.t('common.back'));
    return made;
  }

  return {
    /* The arrow in the corner of every page but the first, in the same place as on top of a film. */
    back: function () { return backButton(S.pointer.back); },
    /* The arrow in a side menu, which does what the one of the phone does. */
    backInMenu: function () { return backButton(function () { S.app.press(S.KEY.BACK); }); },

    /* Called once at start-up, and only where there is a touch screen. */
    start: function () {
      document.body.classList.add('touching');
      document.addEventListener('touchstart', down, { passive: true });
      document.addEventListener('touchmove', moved, { passive: false });
      document.addEventListener('touchend', up, { passive: false });
      document.addEventListener('touchcancel', function () { from = pulled = null; });
      document.addEventListener('click', function (event) { S.pointer.press(event.target, event.clientX); });
      document.addEventListener('contextmenu', function (event) { event.preventDefault(); }); // a finger that stays
      // Some have a keyboard too.
      document.addEventListener('keydown', function (event) {
        if (event.keyCode !== 229 && document.activeElement.tagName !== 'INPUT') document.body.classList.remove('touching');
      }, true);
      // The keyboard on the screen has come up, and the page is half as high.
      window.addEventListener('resize', function () {
        var field = document.activeElement;
        if (field && field.tagName === 'INPUT') field.scrollIntoView({ block: 'center' });
      });
    },

    /*
     * The buttons on top of something that fills the screen: one out of it, and with toggle three in the middle. They show when the
     * page has the class 'controls'. act.back is for when there is something to close first.
     */
    buttons: function (act) {
      var play = act.toggle && round('play', S.icon('pause'), act.toggle);
      var shown = false;
      return {
        el: S.el('div', { class: 'rounds' }, [
          backButton(act.back || function () { S.app.pop(); }),
          act.toggle && S.el('div', { class: 'rounds-middle' }, [
            round('earlier', S.el('span', { text: '−10' }), function () { act.seek(-10000); }), play,
            round('later', S.el('span', { text: '+30' }), function () { act.seek(30000); })
          ])
        ]),
        setPaused: function (paused) {
          if (!play || paused === shown) return;
          shown = paused;
          S.clear(play).appendChild(S.icon(paused ? 'triangle' : 'pause'));
        }
      };
    }
  };
})();