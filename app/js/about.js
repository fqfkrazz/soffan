/* About the app: what has been watched, what has been done here, and how it is connected. */
'use strict';

S.about = (function () {
  var el = S.el;
  var NEWS = ['newsArrange', 'newsBackground', 'newsHomeScreen', 'newsLanguages', 'newsHidden'];
  // TMDB wants these words, so they are not translated. See https://developer.themoviedb.org/docs/faq
  var TMDB = 'This product uses the TMDB API but is not endorsed or certified by TMDB.';
  var PER_CALL = 500;
  var MAX_CALLS = 40;

  function number(n) { return S.i18n.number(n); }

  function longTime(ms) {
    var hours = Math.floor(ms / 3600000);
    if (hours < 48) return S.formatLength(Math.round(ms / 60000));
    return S.t('length.days', { count: Math.floor(hours / 24) }) + (hours % 24 ? ' ' + S.t('length.hours', { hours: hours % 24 }) : '');
  }

  function facts(list) {
    return el('div', { class: 'facts' }, list.map(function (fact) {
      fact.value = el('div', { class: 'fact-value', text: fact.text || '…' });
      return el('div', { class: 'fact' }, [fact.value, el('div', { class: 'fact-label', text: fact.label })]);
    }));
  }

  function line(label, text) {
    var value = el('span', { class: 'info-text', text: text });
    return { value: value, el: el('div', { class: 'info-row' }, [el('span', { class: 'info-label', text: label }), value]) };
  }

  /* Everything watched, read part by part: how many films and episodes, how long, and the films' genres. */
  function readWatched() {
    var sum = { films: 0, episodes: 0, ticks: 0, genres: {} };
    function part(n) {
      return S.jf.played(n * PER_CALL, PER_CALL).then(function (items) {
        items.forEach(function (item) {
          var film = item.Type === 'Movie';
          sum[film ? 'films' : 'episodes'] += 1;
          sum.ticks += item.RunTimeTicks || 0;
          if (film) (item.Genres || []).forEach(function (genre) { sum.genres[genre] = (sum.genres[genre] || 0) + 1; });
        });
        return items.length === PER_CALL && n + 1 < MAX_CALLS ? part(n + 1) : sum;
      });
    }
    return part(0);
  }

  function tv() {
    function ask(name) {
      try { return window.tizen.systeminfo.getCapability('http://tizen.org/' + name) || ''; } catch (e) { return ''; }
    }
    var version = ask('feature/platform.version');
    return [ask('system/model_name'), version && 'Tizen ' + version].filter(Boolean).join(' · ') || S.t('common.unknown');
  }

  /* The national anthem, for as long as the page is open. It is remembered if the user does not want it. */
  function musicButton() {
    function label() { return '♪ ' + S.t(S.sound.isPlaying() ? 'about.musicOff' : 'about.musicOn'); }
    function update() { button.textContent = label(); }
    function play() {
      S.sound.anthem(update);
      update();
    }
    var button = S.ui.button(label(), function () {
      if (S.sound.isPlaying()) {
        S.sound.stop();
        S.storage.set('music', false);
        update();
      } else {
        S.storage.remove('music');
        play();
      }
    });
    button.start = function () { if (S.storage.get('music') !== false) play(); };
    button.onReturn = button.update = update;
    return button;
  }

  function screen() {
    var page = S.ui.screen('about');
    var jf = S.jf.session();
    var seerr = S.seerr.session();
    var stats = S.stats.get();
    var films = { label: S.t('about.movies') };
    var episodes = { label: S.t('about.episodes') };
    var time = { label: S.t('about.time') };
    var genre = { label: S.t('about.genre') };

    var here = [
      { text: longTime(stats.watchedMs || 0), label: S.t('about.watchedHere') },
      { text: number(stats.skips), label: stats.skippedMs >= 60000 ? S.t('about.skipsSaved', { time: longTime(stats.skippedMs) }) : S.t('about.skips') },
      { text: number(stats.requests), label: S.t('about.requests') },
      { text: number(stats.trailers), label: S.t('about.trailers') }
    ];
    var since = new Date(stats.since);

    var jellyfinLine = line('Jellyfin', jf.url);
    var seerrLine = line('Seerr', seerr ? seerr.url : S.t('seerr.notConnected'));
    var connection = el('div', { class: 'about-half' }, [
      el('h2', { text: S.t('about.connection') }), jellyfinLine.el, seerrLine.el,
      seerr && line(S.t('about.bridge'), S.t(seerr.inner ? 'about.bridgeInApp' : seerr.token ? 'about.bridgeOnServer' : 'about.bridgeNone')).el,
      window.tizen && line('TV', tv()).el,
      window.tizen && line(S.t('about.homeScreen'), S.preview.status()).el
    ]);
    var news = el('div', { class: 'about-half' }, [el('h2', { text: S.t('about.news') })].concat(NEWS.map(function (name) {
      return el('div', { class: 'news', text: S.t('about.' + name) });
    })));

    var music = musicButton();
    var back = S.ui.button(S.t('common.back'), function () { S.app.pop(); });
    var shown = false;
    page.onShow = function () {
      if (shown) return music.update(); // the game or a film has turned it off
      shown = true;
      S.nav.focus(back); // and not the sofa, which has something to hide
      music.start();
    };
    page.onDestroy = S.sound.stop;

    [el('div', { class: 'about-top' }, [
      el('div', { class: 'about-logo focusable', onSelect: S.game.open }, [el('img', { src: 'css/soffa.svg', alt: '' })]), // see game.js
      el('div', { class: 'about-name' }, [el('h1', { text: 'Soffan' }), el('p', { text: S.t('about.version', { version: S.VERSION }) + ' · ' + S.t('about.tagline') })]),
      music, back
    ]),
    el('h2', { text: S.t('about.hasWatched', { user: jf.userName }) }), facts([films, episodes, time, genre]),
    el('h2', { text: S.t('about.since', { date: S.i18n.date(since) }) }), facts(here),
    el('div', { class: 'about-halves' }, [connection, news]),
    el('p', { class: 'note', text: S.t('about.independent') + ' ' + TMDB })
    ].forEach(function (n) { page.body.appendChild(n); });

    Promise.all([readWatched(), S.jf.counts()]).then(function (r) {
      var genres = Object.keys(r[0].genres).sort(function (a, b) { return r[0].genres[b] - r[0].genres[a]; });
      films.value.textContent = S.t('common.of', { some: number(r[0].films), all: number(r[1].MovieCount) });
      episodes.value.textContent = S.t('common.of', { some: number(r[0].episodes), all: number(r[1].EpisodeCount) });
      time.value.textContent = longTime(r[0].ticks / 10000);
      genre.value.textContent = genres[0] || '–';
    }).catch(function () {
      [films, episodes, time, genre].forEach(function (fact) { fact.value.textContent = '–'; });
    });
    S.jf.serverInfo().then(function (info) {
      jellyfinLine.value.textContent = info.ServerName + ' · ' + info.Version + ' · ' + jf.url.replace(/^https?:\/\//, '');
    }).catch(function () { /* the address is enough */ });
    if (seerr) {
      S.seerr.version().then(function (version) {
        if (version) seerrLine.value.textContent = version + ' · ' + seerr.url.replace(/^https?:\/\//, '');
      }).catch(function () { /* a bridge before 0.6 does not tell */ });
    }
    return page;
  }

  return { screen: screen };
})();
