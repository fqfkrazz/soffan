/*
 * What the app runs on. Most of it is the same everywhere, and what is not goes through here. The program for
 * computers (desktop/preload.js) and the app for Google TV (android/) put an object of their own in
 * window.SoffanHost before anything else runs:
 *
 *   kind          'desktop' or 'android'
 *   device        what Jellyfin calls this device in its list
 *   address()     the address on the home network, or ''
 *   launch(n, v)  starts what the background service does on a Samsung TV. Gives a promise of '' or a problem
 *                 (computers only)
 *   seerr(url, method, path, token, body)  makes a call to Seerr itself, without a bridge. Gives a promise of
 *                 { status, body, token } (Google TV only)
 *   trailerUrl(id)  the page with YouTube's player, when there is no bridge that has it (Google TV only)
 *   probe(a, p, ms)  asks for p at the address a, when looking for servers. Gives a promise of { status, body }
 *   leave()       Back was pressed on the first page
 *   fullScreen()  in or out of full screen (computers only)
 *   video         a player of its own, see video.js (Google TV only)
 *
 * Without it this is a Samsung TV, or a browser that has the app open from its folder.
 */
'use strict';

S.host = (function () {
  var own = window.SoffanHost || null;
  var kind = own ? own.kind : window.tizen ? 'samsung' : 'browser';
  document.documentElement.classList.add('on-' + kind);

  return {
    kind: kind,
    device: own ? own.device : 'Samsung TV',
    /* Whether there can be a mouse, see pointer.js. */
    pointer: kind === 'desktop' || kind === 'browser',
    launch: own && own.launch ? function (name, value) { return Promise.resolve(own.launch(name, value)); } : null,
    probe: own && own.probe ? function (address, path, ms) { return own.probe(address, path, ms); } : null,
    seerr: own && own.seerr || null,
    trailerUrl: own && own.trailerUrl || null,
    fullScreen: own && own.fullScreen ? function () { own.fullScreen(); } : null,
    video: own && own.video || null,
    address: function () { return own ? own.address() : window.webapis.network.getIp(); },
    /* Back on the first page. A TV app closes then, but a window has a button for that. */
    leave: function () {
      if (own) own.leave();
      else if (window.tizen) window.tizen.application.getCurrentApplication().exit();
    }
  };
})();
