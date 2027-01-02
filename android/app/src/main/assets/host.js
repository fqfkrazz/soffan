/*
 * The page's end of what the app for Android does, see MainActivity.java. app/js/host.js tells what each part is for.
 * It gets in where a Samsung TV has its own script, so it runs before everything else.
 */
'use strict';

(function () {
  const port = window.SoffanPort; // only the page of the app itself has it
  const start = window.SoffanStart;
  const waiting = {}; // questions by number
  let asked = 0;
  let address = start.address || '';
  let film = null; // who listens to the player

  function send(message) { port.postMessage(JSON.stringify(message)); }
  function ask(message) {
    return new Promise((resolve) => {
      message.id = ++asked;
      waiting[message.id] = resolve;
      send(message);
    });
  }

  port.onmessage = (event) => {
    const message = JSON.parse(event.data);
    if (message.id) {
      const answer = waiting[message.id];
      delete waiting[message.id];
      if (answer) answer(message);
    } else if (message.event === 'player') {
      if (film) film(message);
    } else if (message.event === 'key') {
      if (window.S && window.S.app && window.S.app.press) window.S.app.press(message.code);
    } else if (message.event === 'written') {
      if (document.activeElement && document.activeElement.tagName === 'INPUT') document.activeElement.blur();
    } else if (message.event === 'address') address = message.address;
  };

  /* On a TV the keyboard covers the lower half, so the page moves up to keep what is written in sight. */
  document.addEventListener('focusin', (event) => {
    if (event.target.tagName !== 'INPUT') return;
    const box = event.target.getBoundingClientRect();
    if (!start.touch) document.body.style.top = Math.min(0, 400 - box.bottom) + 'px';
    send({ do: 'keyboard' });
  });
  document.addEventListener('focusout', () => { document.body.style.top = '0px'; });

  window.SoffanHost = {
    kind: 'android',
    touch: start.touch === true,
    device: start.touch ? 'Android' : 'Google TV',
    address: () => address,
    seerr: (seerr, method, path, token, body) => ask({ do: 'seerr', seerr, method, path, token, body }),
    probe: (at, path, ms) => ask({ do: 'probe', address: at, path, ms }),
    trailerUrl: (id) => 'http://trailer.soffan.localhost/trailer/' + id,
    leave: () => send({ do: 'leave' }),
    video: {
      can: start.can || { video: ['h264'], big: [], audio: ['aac', 'mp3'], tenBits: false },
      listen: (listener) => { film = listener; },
      load: (load, url, at) => send({ do: 'load', load, url, at: Math.round(at || 0) }),
      play: () => send({ do: 'play' }),
      pause: () => send({ do: 'pause' }),
      seek: (to) => send({ do: 'seek', to: Math.round(to) }),
      audio: (number) => send({ do: 'audio', number }),
      stop: () => send({ do: 'stop' })
    }
  };
  if (start.touch) window.SoffanHost.cover = (on) => send({ do: 'cover', on });
  send({ do: 'hello' }); // so that the other end knows where to send the keys
})();
