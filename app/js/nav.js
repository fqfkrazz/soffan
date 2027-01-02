/* Remote control navigation: arrows move the focus to the nearest .focusable element. */
'use strict';

S.KEY = {
  LEFT: 37, UP: 38, RIGHT: 39, DOWN: 40, ENTER: 13,
  BACK: 10009, ESC: 27, BACKSPACE: 8, // Esc and Backspace stand in for Back in a desktop browser
  PLAY_PAUSE: 10252, PLAY: 415, PAUSE: 19, STOP: 413, FF: 417, REW: 412,
  IME_DONE: 65376, IME_CANCEL: 65385,
  LOUDER: 'louder', QUIETER: 'quieter' // on computers only
};

S.nav = (function () {
  var current = null;
  var READ_ON = 300;

  function focusables(root) {
    return [].filter.call(root.querySelectorAll('.focusable'), function (el) {
      return el.offsetWidth > 0 && el.offsetHeight > 0 && !el.closest('.hidden'); // what is hidden may still be fading
    });
  }

  /*
   * True when nothing above el on the page can get the focus, so that what is there can only be seen by going
   * all the way up. Not if el itself would then be too far down to be seen.
   */
  function isTopmost(el, page) {
    var box = el.getBoundingClientRect();
    var view = page.getBoundingClientRect();
    if (box.bottom + page.scrollTop > view.bottom - 60) return false;
    return !focusables(page).some(function (other) { return other !== el && other.getBoundingClientRect().bottom <= box.top; });
  }

  /* Scrolls every scrolling ancestor so that the focused element is in view. */
  function reveal(el) {
    var node = el.parentElement;
    while (node && node !== document.body) {
      var box = el.getBoundingClientRect();
      var view = node.getBoundingClientRect();
      if (node.classList.contains('scroll-x')) {
        if (box.left < view.left + 80) node.scrollLeft -= view.left + 80 - box.left;
        else if (box.right > view.right - 80) node.scrollLeft += box.right - view.right + 80;
      }
      if (node.classList.contains('scroll-y')) {
        if (node.scrollTop && isTopmost(el, node)) node.scrollTop = 0;
        else if (box.top < view.top + 180) node.scrollTop -= view.top + 180 - box.top;
        else if (box.bottom > view.bottom - 60) node.scrollTop += box.bottom - view.bottom + 60;
      }
      node = node.parentElement;
    }
  }

  /* still is for the mouse, which the page must not move away from. A finger moves the page itself. */
  function focus(el, still) {
    if (!el) return;
    if (current && current !== el) current.classList.remove('focused');
    if (document.activeElement && document.activeElement.tagName === 'INPUT') document.activeElement.blur();
    current = el;
    el.classList.add('focused');
    if (still !== true && !document.body.classList.contains('touching')) reveal(el);
    if (el.onFocused) el.onFocused();
  }

  function center(rect) { return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }; }

  function move(root, keyCode) {
    var all = focusables(root);
    if (!current || all.indexOf(current) === -1) return focus(all[0]);

    var from = current.getBoundingClientRect();
    var fc = center(from);
    var horizontal = keyCode === S.KEY.LEFT || keyCode === S.KEY.RIGHT;
    var sign = keyCode === S.KEY.RIGHT || keyCode === S.KEY.DOWN ? 1 : -1;
    var best = null;
    var bestScore = Infinity;

    all.forEach(function (el) {
      if (el === current) return;
      var rect = el.getBoundingClientRect();
      var c = center(rect);
      var score;
      if (horizontal) {
        // stay on the same row
        if (rect.bottom <= from.top || rect.top >= from.bottom) return;
        var dx = (c.x - fc.x) * sign;
        if (dx <= 1) return;
        score = dx;
      } else {
        var gap = sign > 0 ? rect.top - from.bottom : from.top - rect.bottom;
        if (gap < -2) return;
        // nearest row first, then the closest column
        score = Math.max(0, gap) * 10 + Math.abs(c.x - fc.x);
      }
      if (score < bestScore) { bestScore = score; best = el; }
    });
    if (best) focus(best);
    else if (!horizontal) readOn(sign);
  }

  /* There may be more to read where there is nothing to press. The page goes on, as long as what has the focus is in view. */
  function readOn(sign) {
    var page = current.closest('.scroll-y');
    if (!page) return;
    if (sign < 0) reveal(current);
    else page.scrollTop += Math.max(0, Math.min(READ_ON, current.getBoundingClientRect().top - page.getBoundingClientRect().top - 20));
  }

  return {
    focus: focus,
    reveal: reveal,
    move: move,
    current: function () { return current; },
    first: function (root) { focus(focusables(root)[0]); },
    select: function () {
      if (current && current.onSelect) current.onSelect();
    }
  };
})();
