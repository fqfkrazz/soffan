/*
 * Something hidden: a small game where the sofa catches popcorn. The ways in are the arrows in a certain
 * order, the sofa on the page about the app, and a word in the search.
 */
'use strict';

S.game = (function () {
  var K = S.KEY;
  var SECRET = [K.UP, K.UP, K.DOWN, K.DOWN, K.LEFT, K.RIGHT, K.LEFT, K.RIGHT].join();
  var WORD = 'popcorn';
  var WIDTH = 1920;
  var HEIGHT = 1080;
  var SOFA = { width: 260, height: 218, top: 850 };
  var REACH = 150; // how far from the middle of the sofa something can land
  var STEP = 150; // for each press of an arrow
  var LIVES = 3;
  // How they look, and what they give. Burnt ones should be let through.
  var KINDS = {
    white: { colors: ['#fff6d8', '#ffe9a8', '#f3cf73'], points: 1, missed: -1 },
    gold: { colors: ['#ffe14d', '#ffc400', '#d99a00'], points: 5, missed: 0 },
    burnt: { colors: ['#6b3d28', '#4f2a1a', '#8a2b1a'], points: 0, missed: 0 }
  };
  var recent = [];
  var pictures = null;

  /* A piece of popcorn on a small canvas of its own, which is quick to copy. */
  function draw(kind) {
    var canvas = S.el('canvas', { width: 90, height: 90 });
    var context = canvas.getContext('2d');
    // Each lump has a darker one just below it, and the shell of the corn looks out at the bottom.
    [[44, 70, 11, 2], [24, 48, 18, 1], [64, 54, 20, 1], [44, 60, 17, 1], [40, 28, 21, 1], [66, 32, 15, 1],
      [23, 44, 17, 0], [64, 49, 18, 0], [44, 54, 15, 0], [39, 24, 19, 0], [66, 28, 14, 0], [45, 41, 15, 0], [32, 37, 4, 1], [55, 38, 4, 1], [50, 55, 4, 1]].forEach(function (part) {
      context.fillStyle = KINDS[kind].colors[part[3]];
      context.beginPath();
      context.arc(part[0], part[1], part[2], 0, 2 * Math.PI);
      context.fill();
    });
    return canvas;
  }

  function open() {
    var canvas = S.el('canvas', { width: WIDTH, height: HEIGHT });
    var context = canvas.getContext('2d');
    var score = S.el('div');
    var lives = S.el('div');
    var best = S.el('div');
    var text = S.el('div', { class: 'game-text' });
    var body = S.el('div', {}, [canvas, S.el('div', { class: 'game-line' }, [score, lives, best]), text]);
    var page = { el: S.el('div', { class: 'screen game' }, [body]), body: body, covers: true };
    var sofa = S.el('img', { src: 'css/soffa.svg' });
    var state = page.state = { x: WIDTH / 2, target: WIDTH / 2, things: [], score: 0, lives: 0 };
    var until = 0; // time to the next piece, in ms
    var lastX = WIDTH / 2;
    var before = 0;
    if (!pictures) pictures = { white: draw('white'), gold: draw('gold'), burnt: draw('burnt') };
    S.sound.stop();

    function record() { return Number(S.storage.get('popcorn')) || 0; }
    function write() {
      score.textContent = S.t('game.score', { points: state.score });
      lives.textContent = new Array(state.lives + 1).join('♥ ');
      best.textContent = S.t('game.best', { points: Math.max(record(), state.score) });
    }
    function say(title, lines) {
      S.clear(text).appendChild(S.el('h1', { text: title }));
      lines.forEach(function (line) { text.appendChild(S.el('div', { text: line })); });
    }

    function begin() {
      state.things = [];
      state.score = 0;
      state.lives = LIVES;
      state.target = WIDTH / 2;
      until = 300;
      S.clear(text);
      write();
    }
    function end() {
      var isBest = state.score > record();
      if (isBest) S.storage.set('popcorn', state.score);
      say(S.t(isBest ? 'game.newBest' : 'game.over'), [S.t('game.score', { points: state.score }), S.t(S.host.touch ? 'game.againTouch' : 'game.again')]);
      S.sound.blip(160, 0.6);
    }
    function hurt() {
      state.lives -= 1;
      S.sound.blip(220, 0.25);
      if (!state.lives) end();
    }

    /* It gets faster, but the next piece can always be reached. */
    function add() {
      var chance = Math.random();
      var x = lastX + (Math.random() * 2 - 1) * 650;
      lastX = Math.max(120, Math.min(WIDTH - 120, x));
      state.things.push({
        kind: chance < 0.1 ? 'gold' : chance < 0.28 && state.score >= 8 ? 'burnt' : 'white',
        x: lastX, y: -60, speed: 330 + Math.min(420, state.score * 7), turn: Math.random() * 6, spin: Math.random() * 4 - 2
      });
      until = Math.max(480, 1150 - state.score * 11);
    }

    function move(ms) {
      state.x += (state.target - state.x) * Math.min(1, ms * 0.014);
      if (!state.lives) return;
      until -= ms;
      if (until <= 0) add();
      state.things = state.things.filter(function (thing) {
        if (!state.lives) return false;
        var was = thing.y;
        thing.y += thing.speed * ms / 1000;
        thing.turn += thing.spin * ms / 1000;
        var line = SOFA.top + 70; // the seat
        if (was < line && thing.y >= line && Math.abs(thing.x - state.x) < REACH) {
          state.score += KINDS[thing.kind].points;
          if (thing.kind === 'burnt') hurt();
          else S.sound.blip(thing.kind === 'gold' ? 1320 : 620 + Math.random() * 180);
          write();
          return false;
        }
        if (thing.y < HEIGHT + 50) return true;
        if (KINDS[thing.kind].missed) hurt();
        write();
        return false;
      });
    }

    function paint() {
      context.clearRect(0, 0, WIDTH, HEIGHT);
      state.things.forEach(function (thing) {
        context.save();
        context.translate(thing.x, thing.y);
        context.rotate(thing.turn);
        context.drawImage(pictures[thing.kind], -45, -45);
        context.restore();
      });
      if (sofa.complete && sofa.naturalWidth) context.drawImage(sofa, state.x - SOFA.width / 2, SOFA.top, SOFA.width, SOFA.height);
    }

    function frame(now) {
      if (page.alive === false) return;
      // After a pause, such as when the TV showed something else, it goes on from where it was.
      move(Math.min(50, before ? now - before : 0));
      before = now;
      paint();
      window.requestAnimationFrame(frame);
    }

    function steer(x) { state.target = Math.max(SOFA.width / 2, Math.min(WIDTH - SOFA.width / 2, x)); }
    page.onPointer = steer;
    page.onFinger = function (x) {
      var box = canvas.getBoundingClientRect();
      steer((x - box.left) / box.width * WIDTH);
    };
    page.onClick = function () {
      if (!state.lives) begin();
      return true;
    };
    page.onKey = function (code) {
      if (code === K.LEFT || code === K.RIGHT) {
        steer(state.target + (code === K.LEFT ? -STEP : STEP));
      } else if (code === K.ENTER) {
        if (!state.lives) begin();
      } else if (code === K.BACK || code === K.ESC || code === K.BACKSPACE) S.app.pop();
    };

    S.app.push(page);
    write();
    say(S.t('game.title'), [S.t(S.host.touch ? 'game.howTouch' : 'game.how'), S.t('game.burnt'), S.t(S.host.touch ? 'game.startTouch' : 'game.start')]);
    window.requestAnimationFrame(frame);
  }

  return {
    open: open,
    isWord: function (term) { return term.toLowerCase() === WORD; },
    /* Follows the keys, and gives true when the last one opened the game. */
    key: function (code) {
      recent = recent.concat(code).slice(-8);
      if (recent.join() !== SECRET) return false;
      recent = [];
      open();
      return true;
    }
  };
})();
