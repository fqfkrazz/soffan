/*
 * What Seerr knows about a title besides its description: where it can be seen, who made it, what others
 * think of it, and titles like it. Nothing here is needed for the page to work, so what is missing is left out.
 */
'use strict';

S.extras = (function () {
  var el = S.el;
  var MOST_SERVICES = 6; // of each kind
  var MOST_NAMES = 6;
  var REAL_MONEY = 10000; // in dollars. Smaller sums are mistakes in the data.

  function names(list, most) {
    return (list || []).slice(0, most).map(function (x) { return x.name; }).filter(Boolean).join(', ');
  }
  /* "2027-01-12" as it is written in the user's language. */
  function day(text) {
    var part = /^(\d{4})-(\d\d)-(\d\d)/.exec(text || '');
    return part ? S.i18n.date(new Date(Number(part[1]), part[2] - 1, Number(part[3]))) : '';
  }
  function money(dollars) { return dollars >= REAL_MONEY ? S.i18n.dollars(dollars) : ''; }
  /* The part of a list by country that is about this one. */
  function inCountry(list, country) { return (list || []).filter(function (x) { return x.iso_3166_1 === country; })[0] || {}; }

  /* A box beside the texts that tells where the title can be streamed or bought. */
  function whereBox(media, country) {
    if (!Array.isArray(media.watchProviders) || !country) return null;
    var here = inCountry(media.watchProviders, country);
    var stream = here.flatrate || [];
    var buy = here.buy || [];
    var box = el('div', { class: 'where' }, [el('h2', { text: S.t('where.title', { country: S.i18n.countryName(country) }) })]);
    function add(label, services) {
      if (!services.length) return;
      box.appendChild(el('div', { class: 'where-label', text: label + (services.length > MOST_SERVICES ? ' (' + services.length + ')' : '') }));
      services.slice(0, MOST_SERVICES).forEach(function (service) {
        var logo = S.seerr.image(service.logoPath, 'w92');
        box.appendChild(el('div', { class: 'service' }, [logo && el('img', { src: logo, alt: '' }), el('span', { text: service.name })]));
      });
    }
    add(S.t('where.stream'), stream);
    add(S.t('where.buy'), buy);
    if (!stream.length && !buy.length) box.appendChild(el('p', { text: S.t('where.nowhere') }));
    box.appendChild(el('div', { class: 'where-source', text: S.t('where.source', { source: 'JustWatch' }) })); // TMDB asks for this
    return box;
  }

  function facts(media, mediaType, country) {
    var tv = mediaType === 'tv';
    var credits = media.credits || {};
    var releases = inCountry(media.releases && media.releases.results, country).release_dates || [];
    var inCinema = releases.filter(function (r) { return r.type === 3; })[0];
    var rated = releases.filter(function (r) { return r.certification; })[0];
    var next = media.nextEpisodeToAir;
    var title = media.title || media.name;
    var original = media.originalTitle || media.originalName;
    var list = [
      tv ? [S.t('facts.creator'), names(media.createdBy, 3)]
        : [S.t('facts.director'), names((credits.crew || []).filter(function (x) { return x.job === 'Director'; }), 3)],
      [S.t('facts.cast'), names(credits.cast, MOST_NAMES)],
      tv ? [S.t('facts.nextEpisode'), next && day(next.airDate) && S.t('common.episodeCode', { season: next.seasonNumber, episode: next.episodeNumber }) + ' · ' + day(next.airDate)]
        : [S.t('facts.premiere'), day(inCinema ? inCinema.release_date : media.releaseDate)],
      tv ? [S.t('facts.network'), names(media.networks, 3)] : [S.t('facts.studio'), names(media.productionCompanies, 3)],
      [S.t('facts.country'), (media.productionCountries || []).map(function (x) { return S.i18n.countryName(x.iso_3166_1); }).join(', ')],
      [S.t('facts.originalTitle'), original !== title && original],
      [S.t('facts.ageLimit'), tv ? inCountry(media.contentRatings && media.contentRatings.results, country).rating : rated && rated.certification],
      [S.t('facts.partOf'), media.collection && media.collection.name],
      [S.t('facts.budget'), money(media.budget)],
      [S.t('facts.revenue'), money(media.revenue)]
    ].filter(function (fact) { return fact[1]; });
    return el('div', { class: 'more' }, list.map(function (fact) {
      return el('div', { class: 'info-row' }, [el('span', { class: 'info-label', text: fact[0] }), el('span', { class: 'info-text', text: fact[1] })]);
    }));
  }

  return {
    /* What goes in the line below the name: years, kind, length, genres, rating. */
    meta: function (media, mediaType) {
      var tv = mediaType === 'tv';
      var years = (media.releaseDate || media.firstAirDate || '').slice(0, 4);
      var last = (media.lastAirDate || '').slice(0, 4);
      if (tv && years && media.inProduction === false && last && last !== years) years += '–' + last;
      return [years, S.t(tv ? 'common.series' : 'common.movie'), media.runtime ? S.formatLength(media.runtime) : '', names(media.genres, 3),
        media.voteAverage ? '★ ' + media.voteAverage.toFixed(1) : ''].filter(Boolean);
    },

    /* Adds the rest to a page that has its title, description and buttons. parts is from detailLayout in screens.js. */
    add: function (screen, media, mediaType, country, parts) {
      var box = whereBox(media, country);
      screen.body.classList.add('titled');
      if (box) screen.body.insertBefore(box, screen.body.firstChild);
      screen.body.insertBefore(facts(media, mediaType, country), parts.below);

      // These are questions of their own. Seerr asks others for the ratings, and a bridge on a server may be too old for them.
      S.seerr.ratings(mediaType, media.id).then(function (ratings) {
        ratings.forEach(function (rating) { parts.meta.appendChild(el('span', { text: '  ·  ' + rating })); });
      }).catch(function () { /* fine without */ });
      S.ui.row(screen, S.t('facts.similar'), S.seerr.similar(mediaType, media.id).catch(function () { return []; }), S.ui.seerrCard);
    }
  };
})();
