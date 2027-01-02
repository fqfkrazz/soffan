/*
 * The mouse, for computers. The app is made for a remote control, and the mouse does the same things: what it
 * points at gets the focus, a click is OK and the right button is Back. What a remote control has no need of is
 * drawn on top of the page while the mouse is used: Back, full screen, and arrows for rows that go on to the side.
 *
 * A page can have onPointer(x, y) for when the mouse moves, onClick(node, x), which gives true when it has dealt with
 * the click, and onWheel(up). Something in focus can have onPoint(share) for where along it the click was.
 */
'use strict';

S.pointer = (function () {
  var K = S.KEY;
  var STILL = 3000; // the mouse goes out of sight after this long, when something is played
  var LINE = 40; // for a wheel that counts in lines
  var SPEED = 1.5;
  var STEP = 80; // what one click of a wheel is at least
  var steps = 0; // what the wheel has turned where there is nothing to scroll
  var at = { x: 0, y: 0, screenX: null, screenY: null };
  var track = null; // the row with arrows
  var glide = null; // { box, at, to } while the wheel scrolls. Its own count, as a zoomed page rounds where it is
  var timer = null;
  var buttons = {};

  function closest(node, selector) { return node && node.closest ? node.closest(selector) : null; }
  function editing() { return !!document.activeElement && document.activeElement.tagName === 'INPUT'; }
  function playing() { return document.body.classList.contains('playing') || !!document.querySelector('.trailer'); }

  function button(name, icon, label, act) {
    var made = S.el('div', { class: 'pointer-button pointer-' + name, title: label }, [S.icon(icon)]);
    made.addEventListener('click', function (event) {
      event.stopPropagation();
      act();
      update();
    });
    buttons[name] = document.getElementById('pointer').appendChild(made);
  }
  function toggle(name, on) { if (buttons[name]) buttons[name].classList.toggle('hidden', !on); }

  function update() {
    toggle('back', S.app.depth() > 1);
    var box = track && document.body.contains(track) && track.getBoundingClientRect();
    var there = !!box && box.height > 0;
    toggle('earlier', there && track.scrollLeft > 1);
    toggle('later', there && track.scrollLeft + track.clientWidth < track.scrollWidth - 1);
    if (!there) return;
    ['earlier', 'later'].forEach(function (name) { buttons[name].style.top = box.top + box.height / 2 - 38 + 'px'; });
    buttons.earlier.style.left = Math.max(box.left, 0) + 10 + 'px';
    buttons.later.style.left = box.right - 86 + 'px';
  }

  function wake() {
    document.body.classList.add('pointing');
    clearTimeout(timer);
    timer = setTimeout(function () { if (playing() && !glide) sleep(); }, STILL);
  }
  function sleep() {
    clearTimeout(timer);
    glide = null; // the keys move the page themselves
    document.body.classList.remove('pointing');
  }

  /* Gives the focus to what is under the mouse. The page stands still, or things would slip away from it. */
  function follow(node) {
    var screen = S.app.top();
    var found = closest(node, '.focusable');
    if (!found || editing() || !screen.el.contains(found) || found === S.nav.current()) return;
    screen.touched = true;
    S.nav.focus(found, true);
  }

  function moved(event) {
    // The browser also says that the mouse has moved when it is the page that has.
    if (event.screenX === at.screenX && event.screenY === at.screenY) return;
    var first = at.screenX === null;
    at = { x: event.clientX, y: event.clientY, screenX: event.screenX, screenY: event.screenY };
    if (first) return; // where it happened to be when the app started
    wake();
    var screen = S.app.top();
    if (!closest(event.target, '#pointer')) {
      track = closest(event.target, '.scroll-x');
      follow(event.target);
      if (screen.onPointer) {
        var page = document.body.getBoundingClientRect();
        screen.onPointer(event.clientX - page.left, event.clientY - page.top);
      }
    }
    update();
  }

  /* What a click or a tap on something does. */
  function press(node, x) {
    var screen = S.app.top();
    screen.touched = true;
    // A text field that is written in already keeps its place in the text. Another one gets the focus from the browser first.
    if (editing() && document.activeElement === node && S.nav.current() === closest(node, '.focusable')) return;
    var menu = screen.el.querySelector('.menu:not(.hidden)');
    if (menu && !menu.contains(node)) return S.app.press(K.BACK);
    if (screen.onClick && screen.onClick(node, x)) return;
    var found = closest(node, '.focusable');
    if (!found || !screen.el.contains(found)) return;
    S.nav.focus(found, true);
    if (found.onPoint) {
      var box = found.getBoundingClientRect();
      found.onPoint(Math.max(0, Math.min(1, (x - box.left) / box.width)));
    } else S.app.press(K.ENTER);
  }
  function clicked(event) {
    wake();
    press(event.target, event.clientX);
    update();
  }

  function slide() {
    if (!glide) return;
    var left = glide.to - glide.at;
    var there = Math.abs(left) < 2;
    glide.at = there ? glide.to : glide.at + left * 0.25;
    glide.box.scrollTop = glide.at;
    if (!there) return window.requestAnimationFrame(slide);
    glide = null;
    follow(document.elementFromPoint(at.x, at.y)); // which also lets a long list fetch more
    update();
  }

  function rolled(event) {
    var screen = S.app.top();
    var unit = event.deltaMode === 1 ? LINE : 1;
    var x = (event.shiftKey ? event.deltaY || event.deltaX : event.deltaX) * unit * SPEED;
    var y = (event.shiftKey ? 0 : event.deltaY) * unit * SPEED;
    var row = closest(event.target, '.scroll-x');
    // Above the page, in the menu at the top, it is still the page that is meant.
    var box = closest(event.target, '.scroll-y') || (screen.body.classList.contains('scroll-y') ? screen.body : null);
    event.preventDefault();
    wake();
    if (row && Math.abs(x) > Math.abs(y)) {
      row.scrollLeft += x;
      return update();
    }
    if (!box || !screen.el.contains(box)) {
      // A touch pad sends many small steps.
      steps = steps * y < 0 ? y : steps + y;
      if (Math.abs(steps) < STEP || !screen.onWheel) return;
      screen.onWheel(steps < 0);
      steps = 0;
      return;
    }
    screen.touched = true;
    var running = !!glide;
    if (!running || glide.box !== box) glide = { box: box, at: box.scrollTop, to: box.scrollTop };
    glide.to = Math.max(0, Math.min(box.scrollHeight - box.clientHeight, glide.to + y));
    if (!running) window.requestAnimationFrame(slide);
  }

  function turn(direction) {
    var row = track;
    if (!row) return;
    row.scrollBy({ left: direction * row.clientWidth * 0.8, behavior: 'smooth' });
    setTimeout(update, 600);
  }

  function back() {
    var screen = S.app.top();
    if (screen.el.querySelector('.held')) S.app.press(K.STOP); // puts it down first
    S.app.pop();
  }

  return {
    press: press,
    back: back,
    /* Called once at start-up, and only where there can be a mouse. */
    start: function () {
      document.body.appendChild(S.el('div', { id: 'pointer' }));
      button('back', 'back', S.t('common.back'), back);
      if (S.host.fullScreen) button('full', 'full', S.t(S.host.device === 'Mac' ? 'desktop.fullScreen' : 'pointer.fullScreen'), S.host.fullScreen);
      button('earlier', 'back', '', function () { turn(-1); });
      button('later', 'forward', '', function () { turn(1); });
      update();

      document.addEventListener('mousemove', moved);
      document.addEventListener('click', clicked);
      document.addEventListener('wheel', rolled, { passive: false });
      document.addEventListener('contextmenu', function (event) {
        event.preventDefault();
        S.app.press(K.BACK);
        update();
      });
      document.addEventListener('mouseup', function (event) { if (event.button === 3) S.app.press(K.BACK); });
      document.addEventListener('dblclick', function (event) {
        if (S.host.fullScreen && playing() && !closest(event.target, '.focusable, .menu, #pointer')) S.host.fullScreen();
      });
      document.addEventListener('dragstart', function (event) { event.preventDefault(); });
      document.addEventListener('keydown', sleep, true);
    }
  };
})();
