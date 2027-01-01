/* What has been done in the app, for the page about it. Counted on this TV only, and never sent anywhere. */
'use strict';

S.stats = (function () {
  function get() { return S.storage.get('stats') || { since: new Date().toISOString() }; }
  return {
    get: get,
    add: function (name, amount) {
      var all = get();
      all[name] = (all[name] || 0) + (amount === undefined ? 1 : amount);
      S.storage.set('stats', all);
    },
    clear: function () { S.storage.remove('stats'); }
  };
})();
