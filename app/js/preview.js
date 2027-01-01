/*
 * Started films and series on the TV's home screen (Samsung's Smart Hub Preview). The tiles are
 * handed to service/service.js, which gives them to the TV. A chosen tile comes back as an
 * "appcontrol" with the item to play. No sign-in details leave the app.
 */
'use strict';

S.preview = (function () {
  var MAX_TILES = 10;
  var TEN_MINUTES = 10 * 60 * 1000; // the TV may ignore updates that come closer than this
  var ANSWER_PORT = 'soffan.preview.answer'; // the service tells here what the TV said, see service/service.js
  var listening = false;
  var count = 0; // titles in what was sent last
  var last = null; // { json, at }
  var retry = null;
  var status = ['notYet']; // the text under "homeScreen" and its values

  /* The TV this was made on shows the title only, never the subtitle. So the title has all there is to say. */
  function tile(item, index) {
    var episode = item.Type === 'Episode';
    var data = item.UserData || {};
    var more = [episode ? S.ui.episodeCode(item) : '', S.ui.timeLeft(item)].filter(Boolean);
    var subtitle = more.join(' · ');
    return {
      title: [episode ? item.SeriesName : item.Name].concat(more).join(' · '),
      subtitle: subtitle || undefined, // left out when empty
      image_ratio: '16by9',
      image_url: S.jf.tileUrl(item, Math.round(100 * (data.PlaybackPositionTicks || 0) / (item.RunTimeTicks || Infinity))),
      action_data: JSON.stringify({ id: item.Id }),
      is_playable: true,
      position: index + 1
    };
  }

  function section(title, items, position) {
    var tiles = items.map(tile).filter(function (t) { return t.image_url; }).slice(0, MAX_TILES);
    return { title: title, position: position, tiles: tiles };
  }

  function clock() { return S.formatClock(new Date()); }

  /* Without the answer everything looks fine even when the TV turns the tiles down. */
  function listenForAnswer() {
    if (listening) return;
    try {
      window.tizen.messageport.requestLocalMessagePort(ANSWER_PORT).addMessagePortListener(function (data) {
        var answer = data && data[0] ? String(data[0].value) : '';
        status = answer === 'ok' ? ['accepted', { count: count, time: clock() }]
          : ['refused', { time: clock(), reason: answer.slice(0, 120) || S.t('common.unknown') }];
      });
      listening = true;
    } catch (e) { /* the status then stays at "sent" */ }
  }

  function send(json) {
    clearTimeout(retry);
    if (!S.jf.session()) return; // signed out while waiting
    var early = last && Date.now() - last.at < TEN_MINUTES;
    if (early && last.json === json) return;
    if (early) retry = setTimeout(function () { send(json); }, last.at + TEN_MINUTES - Date.now() + 1000);
    status = ['sent', { time: clock() }];
    launch(json, function () { if (!early) last = { json: json, at: Date.now() }; });
  }

  function launch(json, done) {
    var app = window.tizen.application;
    var service = app.getCurrentApplication().appInfo.packageId + '.service';
    var control = new window.tizen.ApplicationControl('http://tizen.org/appcontrol/operation/pick', null, 'image/jpeg', null,
      [new window.tizen.ApplicationControlData('soffan.preview', [json])]);
    listenForAnswer();
    app.launchAppControl(control, service, done, function (error) { status = ['noService', { reason: error.name }]; });
  }

  function refresh() {
    if (!window.tizen || !S.jf.session()) return Promise.resolve();
    return Promise.all([S.jf.resume(), S.jf.nextUp()]).then(function (lists) {
      var started = {};
      lists[0].forEach(function (item) { started[item.Id] = true; });
      var next = lists[1].filter(function (item) { return !started[item.Id]; });
      var sections = [section(S.t('home.resume'), lists[0], 1), section(S.t('home.nextUp'), next, 2)]
        .filter(function (s) { return s.tiles.length; });
      if (!sections.length) { status = ['nothing']; return; }
      // The TV is not asked whether it can run a service: a no there does not mean that it cannot.
      count = sections.reduce(function (sum, s) { return sum + s.tiles.length; }, 0);
      send(JSON.stringify({ sections: sections }));
    }).catch(function (error) { status = ['failed', { reason: error.name || error.message }]; });
  }

  /* Takes the titles away when the user signs out, if the TV agrees to that. */
  function clear() {
    clearTimeout(retry);
    if (!window.tizen) return;
    // Counts as an update, so that titles sent soon after signing in again are also sent once more later.
    last = { json: '', at: Date.now() };
    count = 0;
    launch(JSON.stringify({ sections: [] }), function () {});
  }

  /* The item id from a chosen tile, or null. The data comes from outside the app, so it is checked. */
  function requestedItem() {
    try {
      var request = window.tizen.application.getCurrentApplication().getRequestedAppControl();
      var data = request && request.appControl.data || [];
      for (var i = 0; i < data.length; i++) {
        if (data[i].key !== 'PAYLOAD') continue;
        var values = JSON.parse(data[i].value[0]).values;
        var id = (typeof values === 'string' ? JSON.parse(values) : values).id;
        if (/^[\w-]{1,64}$/.test(id)) return id;
      }
    } catch (e) { /* started in the ordinary way */ }
    return null;
  }

  function openRequested() {
    var id = window.tizen && S.jf.session() && requestedItem();
    if (id) S.screens.resume(id);
  }

  return {
    refresh: refresh,
    clear: clear,
    status: function () { return S.t('homeScreen.' + status[0], status[1]); },
    /* Called once at start-up. The event is for a tile chosen while the app is already running. */
    listen: function () {
      window.addEventListener('appcontrol', openRequested);
      openRequested();
    }
  };
})();
