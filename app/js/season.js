/*
 * The other episodes of the season, in a row below the player's controls. Only the top edge shows
 * until the user moves down to them.
 */
'use strict';

S.season = (function () {
  var IMAGES_BEFORE = 4; // images are fetched only near the focus, a season can be long
  var IMAGES_AFTER = 7;
  var EDGE = 80; // the row's padding

  /*
   * Gives a promise of the row for an episode, or null when there is nothing to choose from.
   * onPick(episode) is called with the chosen one, or null for the one that is playing.
   */
  function row(item, onPick) {
    if (!item.SeriesId || !item.SeasonId) return Promise.resolve(null);
    return S.jf.episodes(item.SeriesId, item.SeasonId).then(function (list) {
      var episodes = list.filter(function (e) { return e.LocationType !== 'Virtual'; }); // listed but not there
      var at = episodes.map(function (e) { return e.Id; }).indexOf(item.Id);
      if (at === -1 || episodes.length < 2) return null;

      var track = S.el('div', { class: 'season-row scroll-x' });
      var cards = episodes.map(function (episode, i) {
        var card = S.ui.card({
          title: S.ui.episodeCode(episode),
          subtitle: episode.Name,
          badge: S.ui.isWatched(episode) ? '✓' : '',
          progress: S.ui.watched(episode),
          item: i === at ? null : episode,
          open: function () { onPick(i === at ? null : episode); }
        });
        if (i === at) card.art.appendChild(S.el('div', { class: 'now', text: '▶ ' + S.t('player.nowPlaying') }));
        card.onFocused = function () { fetchImages(i); };
        track.appendChild(card);
        return card;
      });

      function fetchImages(around) {
        for (var i = Math.max(0, around - IMAGES_BEFORE); i <= around + IMAGES_AFTER && i < cards.length; i++) {
          if (!cards[i].fetched) S.ui.setImage(cards[i], S.jf.primaryUrl(episodes[i], 320));
          cards[i].fetched = true;
        }
      }

      return {
        el: track,
        /* Puts the playing episode second, so that the one before it shows too. Needs to be visible. */
        place: function () {
          fetchImages(at);
          track.scrollLeft = at ? cards[at - 1].offsetLeft - EDGE : 0;
        },
        focus: function () { S.nav.focus(cards[at]); },
        hasFocus: function () { return track.contains(S.nav.current()); },
        progress: function (percent) { S.ui.setProgress(cards[at].art, percent); }
      };
    });
  }

  return { row: row };
})();
