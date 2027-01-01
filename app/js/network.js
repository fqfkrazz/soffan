/*
 * Finds Jellyfin and Seerr on the home network by asking the addresses next to the TV's own.
 * Only fixed, open addresses are read, and nothing about the user is sent.
 */
'use strict';

S.network = (function () {
  /*
   * An address where nothing answers holds two of the browser's 256 connections for about three
   * seconds. More addresses at the same time, or a shorter wait, make the search miss servers.
   */
  var AT_ONCE = 100;
  var TIMEOUT = 4000;
  var QUICK = 2500; // a device that refuses the call does it faster than this
  // Characters that take no place, turn the text around or look like an ordinary space.
  var HIDDEN = /[\u0000-\u001f\u007f-\u00a0\u00ad\u034f\u061c\u115f\u1160\u17b4\u17b5\u180e\u2000-\u200f\u2028-\u202f\u205f-\u206f\u2800\u3000\u3164\ufe00-\ufe0f\ufeff\uffa0]/g;
  var current = null;

  /* A server chooses its own name, so it must not be able to hide the address shown next to it. */
  function clean(name) { return name.replace(HIDDEN, ' ').replace(/\s+/g, ' ').trim().slice(0, 30); }

  /*
   * On a computer the program around the app does the asking. Windows waits so long for an address where nobody
   * answers that the browser would run out of connections, and everything else would have to wait too.
   */
  function ask(address, path) {
    if (!S.host.probe) return S.request({ url: 'http://' + address + path, timeout: TIMEOUT });
    return S.host.probe(address, path, TIMEOUT).then(function (answer) {
      var data = null;
      try { data = JSON.parse(answer.body); } catch (e) { /* something else than what is looked for */ }
      if (answer.status >= 200 && answer.status < 300) return data;
      throw Object.assign(new Error(data && data.message || ''), { status: answer.status });
    });
  }

  /* Each gives a promise of the server's name, or null when it is something else that answers. */
  function jellyfin(address) {
    return ask(address, '/System/Info/Public').then(function (info) {
      return info && info.ProductName === 'Jellyfin Server' ? clean(String(info.ServerName || '')) || 'Jellyfin' : null;
    });
  }
  function isBridge(answer) {
    return answer.then(function (info) { return !!info && info.soffan === true; }, function (error) {
      if (error.message === 'Not forwarded') return true; // the bridge before version 0.5
      throw error;
    });
  }
  function bridge(address) {
    return isBridge(ask(address, '/soffan')).then(function (yes) { return yes ? S.t('network.viaBridge') : null; });
  }
  function seerr(address) {
    return ask(address, '/api/v1/status').then(function (info) {
      return info && info.version && info.commitTag ? 'Seerr' : null;
    });
  }

  /* The address of this TV or computer at home, or '' when there is none. */
  function ownAddress() {
    var own = '';
    try { own = String(S.host.address()); } catch (e) { /* not on a TV, or not connected */ }
    // Addresses that start with 100 can belong to the internet provider.
    return /^\d+\.\d+\.\d+\.\d+$/.test(own) && S.isLocalHost(own) && !/^100\./.test(own) ? own : '';
  }

  /* The other addresses in the TV's part of the network, never any outside the home. */
  function neighbours() {
    var own = ownAddress();
    if (!own) throw new Error(S.t('network.failed'));
    var start = own.slice(0, own.lastIndexOf('.') + 1);
    var list = [];
    for (var i = 1; i < 255; i++) if (start + i !== own) list.push(start + i);
    return list;
  }

  function begin() {
    var search = { found: [], listeners: [], stopped: false };

    function report(server) {
      if (search.stopped) return;
      search.found.push(server);
      search.listeners.forEach(function (listener) { listener(server); });
    }
    /* Gives a promise of whether there is a device at the address at all. */
    function probe(test, kind, address, keep) {
      var asked = Date.now();
      return test(address).then(function (name) {
        if (name) keep({ kind: kind, name: name, address: address });
        return true;
      }, function (error) { return error.status > 0 || Date.now() - asked < QUICK; });
    }
    function worker(hosts) {
      var host = search.stopped ? null : hosts.shift();
      if (!host) return Promise.resolve();
      return probe(jellyfin, 'jellyfin', host + ':8096', report).then(function (there) {
        if (!there) return null;
        /*
         * A bridge goes before the Seerr on the same machine. One on another machine must not hide
         * the real Seerr: then both are shown, and the user picks.
         */
        var best = null;
        return Promise.all([
          probe(bridge, 'seerr', host + ':5056', function (server) { best = server; }),
          probe(seerr, 'seerr', host + ':5055', function (server) { best = best || server; })
        ]).then(function () { if (best) report(best); });
      }).then(function () { return worker(hosts); });
    }

    search.done = new Promise(function (resolve) {
      var hosts = neighbours();
      var workers = [];
      for (var i = 0; i < AT_ONCE; i++) workers.push(worker(hosts));
      resolve(Promise.all(workers));
    });
    return search;
  }

  function stop() {
    if (current) current.stopped = true;
    current = null;
  }

  return {
    /*
     * Calls onFound({ kind, name, address }) for each server, kind being 'jellyfin' or 'seerr'.
     * The promise is settled when every address has been asked. A search already started is
     * shared, unless again is true.
     */
    find: function (onFound, again) {
      if (again) stop();
      current = current || begin();
      current.found.forEach(onFound);
      current.listeners.push(onFound);
      return current.done;
    },
    stop: stop,
    ownAddress: ownAddress,
    /* Gives a promise of whether there is a bridge at a server's address. */
    isBridge: function (url) {
      return isBridge(S.request({ url: url + '/soffan', timeout: TIMEOUT })).catch(function () { return false; });
    }
  };
})();
