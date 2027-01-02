/*
 * What there is to know about a title besides its description: where it can be seen, who made it, what others
 * think of it, and titles like it. Most of it comes from Seerr. For a title in the library Jellyfin knows a part, which
 * is shown at once. Nothing here is needed for the page to work, so what is missing is left out.
 */
'use strict';

S.extras = (function () {
  var el = S.el;
  var MOST_SERVICES = 6; // of each kind
  var MOST_NAMES = 6;
  var FRESH = 60; // per cent of the critics, as Rotten Tomatoes counts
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
    function add(icon, label, services) {
      if (!services.length) return;
      box.appendChild(el('div', { class: 'where-label' }, [S.icon(icon), label + (services.length > MOST_SERVICES ? ' (' + services.length + ')' : '')]));
      services.slice(0, MOST_SERVICES).forEach(function (service) {
        var logo = S.seerr.image(service.logoPath, 'w92');
        box.appendChild(el('div', { class: 'service' }, [logo && el('img', { src: logo, alt: '' }), el('span', { text: service.name })]));
      });
    }
    add('play', S.t('where.stream'), stream);
    add('bag', S.t('where.buy'), buy);
    if (!stream.length && !buy.length) box.appendChild(el('p', { text: S.t('where.nowhere') }));
    box.appendChild(el('div', { class: 'where-source', text: S.t('where.source', { source: 'JustWatch' }) })); // TMDB asks for this
    return box;
  }

  /* The same facts from Jellyfin, by the name of their icon. */
  function fromJellyfin(item) {
    function named(list) { return names((list || []).map(function (x) { return { name: x.Name }; }), MOST_NAMES); }
    function people(types) { return named((item.People || []).filter(function (x) { return types.indexOf(x.Type) !== -1; })); }
    var series = item.Type === 'Series';
    return {
      director: people([series ? 'Creator' : 'Director']),
      cast: people(['Actor', 'GuestStar']),
      calendar: series ? '' : day(item.PremiereDate), // for a series it is the next episode, which Jellyfin does not know
      channel: named(item.Studios),
      studio: named(item.Studios),
      globe: (item.ProductionLocations || []).join(', '),
      original: item.OriginalTitle !== item.Name && item.OriginalTitle,
      shield: item.OfficialRating
    };
  }

  /* own is what fills in for what is not known, by the name of the icon. */
  function facts(media, mediaType, country, own) {
    var tv = mediaType === 'tv';
    var credits = media.credits || {};
    var releases = inCountry(media.releases && media.releases.results, country).release_dates || [];
    var inCinema = releases.filter(function (r) { return r.type === 3; })[0];
    var rated = releases.filter(function (r) { return r.certification; })[0];
    var next = media.nextEpisodeToAir;
    var title = media.title || media.name;
    var original = media.originalTitle || media.originalName;
    var list = [
      tv ? ['director', S.t('facts.creator'), names(media.createdBy, 3)]
        : ['director', S.t('facts.director'), names((credits.crew || []).filter(function (x) { return x.job === 'Director'; }), 3)],
      ['cast', S.t('facts.cast'), names(credits.cast, MOST_NAMES)],
      tv ? ['calendar', S.t('facts.nextEpisode'), next && day(next.airDate) && S.t('common.episodeCode', { season: next.seasonNumber, episode: next.episodeNumber }) + ' · ' + day(next.airDate)]
        : ['calendar', S.t('facts.premiere'), day(inCinema ? inCinema.release_date : media.releaseDate)],
      tv ? ['channel', S.t('facts.network'), names(media.networks, 3)] : ['studio', S.t('facts.studio'), names(media.productionCompanies, 3)],
      ['globe', S.t('facts.country'), (media.productionCountries || []).map(function (x) { return S.i18n.countryName(x.iso_3166_1); }).join(', ')],
      ['original', S.t('facts.originalTitle'), original !== title && original],
      ['shield', S.t('facts.ageLimit'), tv ? inCountry(media.contentRatings && media.contentRatings.results, country).rating : rated && rated.certification],
      ['stack', S.t('facts.partOf'), media.collection && media.collection.name],
      ['coin', S.t('facts.budget'), money(media.budget)],
      ['ticket', S.t('facts.revenue'), money(media.revenue)]
    ];
    return list.map(function (fact) { return [fact[0], fact[1], fact[2] || own && own[fact[0]]]; }).filter(function (fact) { return fact[2]; }).map(function (fact) {
      return el('div', { class: 'info-row' }, [S.icon(fact[0]), el('span', { class: 'info-label', text: fact[1] }), el('span', { class: 'info-text', text: fact[2] })]);
    });
  }

  /* One rating: whose it is as a picture and in words, and what they say. */
  function rating(picture, value, source) {
    return el('span', { class: 'rating' }, [picture, el('span', { class: 'rating-value', text: value }), source && el('span', { class: 'rating-source', text: source })]);
  }
  function showRatings(line, found) {
    if (found.star > 0) line.appendChild(rating(S.icon('star'), found.star.toFixed(1), found.starFrom));
    if (found.imdb) line.appendChild(rating(el('span', { class: 'imdb', text: 'IMDb' }), found.imdb.toFixed(1)));
    if (found.critics) line.appendChild(rating(S.icon(found.critics < FRESH ? 'splat' : 'tomato'), found.critics + ' %', 'Rotten Tomatoes'));
    if (found.audience) line.appendChild(rating(S.icon('popcorn'), found.audience + ' %', S.t('facts.audience')));
  }

  return {
    /* What goes in the line below the name: years, kind, length, genres. */
    meta: function (media, mediaType) {
      var tv = mediaType === 'tv';
      var years = (media.releaseDate || media.firstAirDate || '').slice(0, 4);
      var last = (media.lastAirDate || '').slice(0, 4);
      if (tv && years && media.inProduction === false && last && last !== years) years += '–' + last;
      return [years, S.t(tv ? 'common.series' : 'common.movie'), media.runtime ? S.formatLength(media.runtime) : '', names(media.genres, 3)].filter(Boolean);
    },

    /* Adds the rest to a page that has its title, description and buttons. parts is from detailLayout in screens.js. */
    add: function (screen, media, mediaType, country, parts) {
      var box = whereBox(media, country);
      var line = el('div', { class: 'ratings' });
      showRatings(line, { star: media.voteAverage, starFrom: 'TMDB' });
      screen.body.classList.add('titled');
      screen.body.insertBefore(line, parts.meta.nextSibling);
      if (box) screen.body.insertBefore(box, screen.body.firstChild);
      screen.body.insertBefore(el('div', { class: 'more' }, facts(media, mediaType, country)), parts.below);

      // These are questions of their own. Seerr asks others for the ratings, and a bridge on a server may be too old for them.
      S.seerr.ratings(mediaType, media.id).then(function (found) { showRatings(line, found); }).catch(function () { /* fine without */ });
      S.ui.row(screen, S.t('facts.similar'), S.seerr.similar(mediaType, media.id).catch(function () { return []; }), S.ui.seerrCard);
    },

    /*
     * For a title in the library. Gives functions that ask for more about it, each of them once however many times the page is
     * made again: details gives { media, country } from Seerr or null, ratings as from Seerr, and similar a list of titles.
     */
    about: function (item) {
      var type = item.Type === 'Series' ? 'tv' : item.Type === 'Movie' ? 'movie' : '';
      var tmdb = type && S.seerr.session() && item.ProviderIds && item.ProviderIds.Tmdb;
      function once(ask, nothing) {
        var answer = null;
        return function () {
          answer = answer || (tmdb ? ask() : Promise.resolve(nothing)).catch(function () { return nothing; });
          return answer;
        };
      }
      var fromSeerr = once(function () { return S.seerr.similar(type, tmdb); }, []);
      var similar = null;
      return {
        details: once(function () {
          return Promise.all([S.seerr.details(type, tmdb), S.seerr.country()]).then(function (found) { return { media: found[0], country: found[1] }; });
        }, null),
        ratings: once(function () { return S.seerr.ratings(type, tmdb); }, {}),
        similar: function () {
          similar = similar || fromSeerr().then(function (list) { return list.length ? list : S.jf.similar(item.Id); }).catch(function () { return []; });
          return similar;
        }
      };
    },
    /* These two have what Jellyfin knows from the start, and the rest when it comes. */
    ratings: function (item, about) {
      var line = el('div', { class: 'ratings' });
      var known = { star: item.CommunityRating, critics: Math.round(item.CriticRating || 0) };
      showRatings(line, known);
      about.details().then(function (found) {
        if (!found || !(found.media.voteAverage > 0)) return;
        known.star = found.media.voteAverage;
        known.starFrom = 'TMDB';
        showRatings(S.clear(line), known);
      });
      about.ratings().then(function (found) {
        ['imdb', 'critics', 'audience'].forEach(function (whose) { known[whose] = found[whose] || known[whose]; });
        showRatings(S.clear(line), known);
      });
      return line;
    },
    facts: function (item, about) {
      var own = fromJellyfin(item);
      var type = item.Type === 'Series' ? 'tv' : 'movie';
      var box = el('div', { class: 'more' }, facts({}, type, null, own));
      about.details().then(function (found) {
        if (!found) return;
        var all = facts(found.media, type, found.country, own);
        S.clear(box);
        all.forEach(function (fact) { box.appendChild(fact); });
      }).catch(function (e) { console.error('Soffan: ' + e.message); }); // what Jellyfin knows is still there
      return box;
    },
    /* A row of them. They are from Jellyfin when Seerr has none. */
    similar: function (screen, about, within) {
      return S.ui.row(screen, S.t('facts.similar'), about.similar(), function (title) { return title.Id ? S.ui.jellyfinCard(title) : S.ui.seerrCard(title); }, null, within);
    }
  };
})();
