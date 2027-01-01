/*
 * The sounds of the app: the music on the page about it, and the short ones in the game. The music is the
 * Swedish national anthem, "Du gamla, Du fria", in a recording made for Soffan.
 */
'use strict';

S.sound = (function () {
  var FILE = 'sound/anthem.mp3'; // silent at both ends, so that it can go round
  var QUIET = 0.2; // about 30 dB below the loudest there is: in the background, also next to what films are played at
  var FADE_IN = 1500;
  var FADE_OUT = 400;
  var BLIP = 0.07;
  var context = null; // for the sounds of the game
  var music = null; // { audio, timer }

  function fade(mine, to, ms, done) {
    var from = mine.audio.volume;
    var begin = Date.now();
    clearInterval(mine.timer);
    mine.timer = setInterval(function () {
      var share = Math.min(1, (Date.now() - begin) / ms);
      mine.audio.volume = from + (to - from) * share;
      if (share < 1) return;
      clearInterval(mine.timer);
      if (done) done();
    }, 50);
  }

  /* Lets go of the file, and of what the TV plays it with. */
  function release(mine) {
    clearInterval(mine.timer);
    mine.audio.pause();
    mine.audio.removeAttribute('src');
    mine.audio.load();
  }

  /* atOnce is for when the TV is about to play something else. */
  function stop(atOnce) {
    var old = music;
    music = null;
    if (!old) return;
    if (atOnce === true) release(old);
    else fade(old, 0, FADE_OUT, function () { release(old); });
  }

  function play(mine, failed) {
    var started = mine.audio.play();
    // Being paused before it has begun is not a failure.
    if (started && started.catch) started.catch(function (error) { if (error.name !== 'AbortError') failed(); });
  }

  /* Plays the anthem over and over. onFailed() is called if the TV cannot. */
  function anthem(onFailed) {
    stop(true);
    var mine = music = { audio: new Audio(FILE), timer: null };
    mine.failed = function () {
      if (music !== mine) return;
      stop(true);
      onFailed();
    };
    mine.audio.onerror = mine.failed;
    mine.audio.loop = true;
    mine.audio.volume = 0;
    play(mine, mine.failed);
    fade(mine, QUIET, FADE_IN);
  }

  // Not while the TV shows something else.
  document.addEventListener('visibilitychange', function () {
    if (!music) return;
    if (document.hidden) music.audio.pause();
    else play(music, music.failed);
  });

  return {
    anthem: anthem,
    stop: stop,
    isPlaying: function () { return !!music; },
    /* A short sound for the game, made on the spot. length is in seconds. */
    blip: function (frequency, length) {
      var Context = window.AudioContext || window.webkitAudioContext;
      if (!Context) return;
      context = context || new Context();
      if (context.state === 'suspended') context.resume();
      var at = context.currentTime;
      var end = at + (length || 0.12);
      var source = context.createOscillator();
      var level = context.createGain();
      source.type = 'triangle';
      source.frequency.value = frequency;
      level.gain.setValueAtTime(0, at);
      level.gain.linearRampToValueAtTime(BLIP, at + 0.03);
      level.gain.linearRampToValueAtTime(0, end);
      source.connect(level);
      level.connect(context.destination);
      source.start(at);
      source.stop(end);
    }
  };
})();
