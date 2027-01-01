/*
 * Sounds that the app makes itself, tone by tone, so there are no recordings in it. "Du gamla, Du fria" is
 * an old folk tune from the Swedish province Vastmanland, and Sweden's national anthem. It belongs to nobody.
 */
'use strict';

S.sound = (function () {
  var VOLUME = 0.07; // low, next to what films are played at
  var SIXTEENTH = 60 / 76 / 4; // seconds, at 76 beats a minute
  // Half tones above A4 (440 Hz).
  var TONES = { f: -4, g: -2, a: 0, b: 1, c: 3, d: 5, e: 6 };
  // A tone and its length in sixteenths. A dash is a rest, and a bar holds 16.
  var MELODY = 'd2 | d4 b2 b2 b4 c2 d2 | d4 c2 b2 a4 -2 c2 | c4 a2 b2 c2 a2 d3 b1 | g8 f4 -2 f2 | ' +
    'b4 b2 c2 a4 a2 b2 | g3 f1 g2 a2 f4 -2 f2 | ' +
    'b3 a1 b2 c2 d2 b2 e2 d2 | c8 b4 -2 f2 | b3 a1 b2 c2 d2 b2 e2 d2 | c8 b8';
  var CHORDS = 'B16 | C8 F8 | F12 B4 | C8 F8 | B8 D8 | G4 C4 F8 | B8 G4 E4 | F8 B8 | B8 G4 E4 | F8 B8';
  // The bass and two or three tones above it, in half tones from A4.
  var HARMONY = { B: [-23, -16, -11, -7], C: [-21, -14, -11, -5], F: [-28, -16, -12, -9], D: [-19, -12, -7], G: [-26, -14, -11, -7], E: [-18, -11, -6] };
  var context = null;
  var playing = null; // what the anthem goes through, so that it can be turned down

  function ready() {
    var Context = window.AudioContext || window.webkitAudioContext;
    if (!Context) return null;
    context = context || new Context();
    if (context.state === 'suspended') context.resume();
    return context;
  }

  /* One tone that swells and dies away. at and length are in seconds. */
  function tone(out, type, frequency, at, length, strength) {
    var source = context.createOscillator();
    var level = context.createGain();
    source.type = type;
    source.frequency.value = frequency;
    level.gain.setValueAtTime(0, at);
    level.gain.linearRampToValueAtTime(strength, at + Math.min(0.03, length / 3));
    level.gain.linearRampToValueAtTime(strength * 0.6, at + length * 0.7);
    level.gain.linearRampToValueAtTime(0, at + length);
    source.connect(level);
    level.connect(out);
    source.start(at);
    source.stop(at + length);
    return source;
  }
  function pitch(halfTones) { return 440 * Math.pow(2, halfTones / 12); }

  /* Reads such as "d4 b2" and calls play(name, start, length) in sixteenths. Gives the length of it all. */
  function read(music, start, play) {
    var at = start;
    music.replace(/\|/g, ' ').trim().split(/\s+/).forEach(function (word) {
      var length = Number(word.slice(1));
      if (word.charAt(0) !== '-') play(word.charAt(0), at, length);
      at += length;
    });
    return at;
  }

  function stop() {
    var old = playing;
    playing = null;
    if (!old) return;
    var now = context.currentTime;
    old.gain.setValueAtTime(old.gain.value, now);
    old.gain.linearRampToValueAtTime(0, now + 0.4);
    setTimeout(function () { old.disconnect(); }, 600);
  }

  /* Plays the anthem once. done() is called when it has ended by itself. */
  function anthem(done) {
    stop();
    if (!ready()) return;
    var mine = playing = context.createGain();
    var begin = context.currentTime + 0.3;
    var last = null;
    mine.gain.value = VOLUME;
    mine.connect(context.destination);
    read(MELODY, 0, function (name, at, length) {
      last = tone(mine, 'triangle', pitch(TONES[name]), begin + at * SIXTEENTH, length * SIXTEENTH * 0.96, 1);
    });
    read(CHORDS, 2, function (name, at, length) {
      HARMONY[name].forEach(function (half, i) {
        tone(mine, i ? 'sine' : 'triangle', pitch(half), begin + at * SIXTEENTH, length * SIXTEENTH * 0.98, i ? 0.3 : 0.5);
      });
    });
    last.onended = function () {
      if (playing !== mine) return;
      playing = null;
      if (done) done();
    };
  }

  document.addEventListener('visibilitychange', function () { if (document.hidden) stop(); });

  return {
    anthem: anthem,
    stop: stop,
    isPlaying: function () { return !!playing; },
    /* A short sound for the game. */
    blip: function (frequency, length) {
      if (!ready()) return;
      tone(context.destination, 'triangle', frequency, context.currentTime, length || 0.12, VOLUME);
    }
  };
})();
