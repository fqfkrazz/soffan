/*
 * Seerr / Jellyseerr API. Signs in as the Jellyfin user, so no admin API key and no password
 * is ever stored on the TV. Being signed in to Jellyfin is enough: Seerr asks Jellyfin for a
 * Quick Connect code and the app approves it. The session is Seerr's cookie. A TV does not keep it, so
 * there a bridge (service/bridge.js) turns the X-Soffan-Session header into that cookie. It is either at
 * the address the user gave, or in the app itself ("inner").
 */
'use strict';

S.seerr = (function () {
  var session = S.storage.get('seerr'); // { url, inner, userId, name, token }
  var HEADER = 'X-Soffan-Session';

  var MEDIA = { PENDING: 2, PROCESSING: 3, PARTIAL: 4, AVAILABLE: 5 };
  var REQUEST_DECLINED = 3;

  /* server is { url, inner }, such as the session. */
  function call(server, token, method, path, query, body, onHeaders) {
    var headers = {};
    if (token) headers[HEADER] = token;
    var options = {
      method: method,
      path: '/api/v1' + path + S.query(query),
      headers: headers,
      body: body,
      onHeaders: onHeaders,
      withCredentials: true
    };
    if (server.inner) return S.bridge.request(server.url, options).catch(translate);
    options.url = server.url + options.path;
    return S.request(options).catch(translate);
  }
  /* The bridge tells why it cannot reach Seerr as a code, without words. */
  function translate(error) {
    if (error.status === 502 && error.reason) error.message = S.t('error.bridgeNoSeerr', { reason: error.reason });
    throw error;
  }

  /* How to get to the Seerr, or the bridge, that the user gave the address of. */
  function reach(url) {
    if (!S.bridge.available()) return Promise.resolve({ url: url });
    return S.network.isBridge(url).then(function (yes) { return { url: url, inner: !yes }; });
  }

  function api(method, path, query, body) {
    if (!session) return Promise.reject(new Error(S.t('error.seerrNotConnected')));
    return call(session, session.token, method, path, query, body).catch(function (error) {
      if (error.status === 401) error.message = S.t('error.seerrExpired');
      throw error;
    });
  }

  /*
   * Lists to browse, read page by page. Those with a type can be sorted and filtered, see filters.js.
   * text and values give the title, see titleOf.
   */
  var LISTS = {
    trending: { key: 'trending', text: 'trending', path: '/discover/trending' },
    popularMovies: { key: 'popularMovies', text: 'popularMovies', type: 'movie' },
    popularTv: { key: 'popularTv', text: 'popularSeries', type: 'tv' },
    upcomingMovies: { key: 'upcomingMovies', text: 'upcomingMovies', type: 'movie', upcoming: true },
    upcomingTv: { key: 'upcomingTv', text: 'upcomingSeries', type: 'tv', upcoming: true },
    topMovies: { key: 'topMovies', text: 'topMovies', type: 'movie', sort: 'rating', votes: 1000 },
    topTv: { key: 'topTv', text: 'topSeries', type: 'tv', sort: 'rating', votes: 500 }
  };
  var LAST_PAGE = 500; // TMDB refuses pages after this one

  var country = null; // a promise of where the user is, see findCountry
  var requested = {}; // what has been requested since the app started, to mark cards already on screen

  /* Films and series only, no people. Most lists leave out the type. */
  function titles(results, type) {
    return (results || []).filter(function (x) {
      x.mediaType = x.mediaType || type;
      return x.mediaType === 'movie' || x.mediaType === 'tv';
    });
  }

  /* True for a title that is neither in the library nor on its way. */
  function isMissing(media) {
    var status = media.mediaInfo && media.mediaInfo.status;
    return !(status >= MEDIA.PENDING && status <= MEDIA.AVAILABLE) && !requested[media.mediaType + media.id];
  }

  function details(mediaType, tmdbId, language) {
    return api('GET', '/' + (mediaType === 'tv' ? 'tv' : 'movie') + '/' + Number(tmdbId), { language: language });
  }

  /* The country the user has chosen in Seerr, otherwise that of the TV. */
  function findCountry() {
    country = country || api('GET', '/auth/me').then(function (me) {
      var chosen = me.settings && me.settings.streamingRegion;
      return /^[A-Z]{2}$/.test(chosen) ? chosen : S.i18n.country();
    }).catch(function () {
      country = null; // ask again next time
      return S.i18n.country();
    });
    return country;
  }

  /* YouTube ids, trailers before teasers. */
  function youtubeTrailers(videos) {
    function pick(type) {
      return (videos || []).filter(function (v) {
        return v.site === 'YouTube' && v.type === type && /^[\w-]{6,20}$/.test(v.key);
      }).map(function (v) { return v.key; });
    }
    return pick('Trailer').concat(pick('Teaser'));
  }

  function openSession(server, path, body) {
    var token = null; // only a bridge sends one
    var keep = function (header) { token = header(HEADER); };
    return call(server, null, 'POST', path, null, body, keep)
      .then(function () {
        return call(server, token, 'GET', '/auth/me').catch(function (error) {
          if (error.status === 401 || error.status === 403) {
            throw new Error(S.t('error.seerrNoCookie'));
          }
          throw error;
        });
      })
      .then(function (me) {
        country = null;
        session = { url: server.url, inner: server.inner, userId: me.id, name: me.displayName || S.jf.session().userName, token: token };
        S.storage.set('seerr', session);
        return session;
      });
  }

  /* Gives an error a text that says what to do, by its status. */
  function explain(texts) {
    return function (error) {
      if (texts[error.status]) error.message = texts[error.status];
      throw error;
    };
  }

  return {
    MEDIA: MEDIA,
    session: function () { return session; },

    signIn: function (url, username, password) {
      return reach(url).then(function (server) {
        return openSession(server, '/auth/jellyfin', { username: username, password: password });
      });
    },
    /*
     * Signs in with the Jellyfin account the app already uses. No password is involved. It gives
     * the server at url access to the account, so url must be an address the user has seen.
     */
    signInWithJellyfin: function (url) {
      var tooOld = S.t('error.seerrTooOld');
      return reach(url).then(function (server) {
        return call(server, null, 'POST', '/auth/jellyfin/quickconnect/initiate').catch(explain({
          404: tooOld,
          405: tooOld,
          500: S.t('error.seerrNoCode')
        })).then(function (start) {
          return S.jf.approveCode(start.code).catch(explain({
            404: S.t('error.seerrOtherJellyfin')
          })).then(function () {
            return openSession(server, '/auth/jellyfin/quickconnect/authenticate', { secret: start.secret });
          });
        });
      });
    },
    signOut: function () {
      var done = function () {
        session = null;
        S.storage.remove('seerr');
      };
      return api('POST', '/auth/logout').then(done, done);
    },

    LISTS: LISTS,
    titleOf: function (list) { return S.t('list.' + list.text, list.values); },
    /*
     * One page of a list: { items, last }. For the sortable lists Seerr reads "language" as the
     * original language of the film, so it is only sent when chosen as a filter. The texts follow
     * the display language set in Seerr.
     */
    page: function (list, number) {
      var query = list.type ? S.filters.query(list) : { language: S.i18n.tmdb(), query: list.term };
      query.page = number;
      var path = list.path || (list.type === 'tv' ? '/discover/tv' : '/discover/movies');
      var onlyMissing = list.type && S.filters.chosen(list).missing;
      return api('GET', path, query).then(function (r) {
        var items = titles(r.results, list.type);
        return { items: onlyMissing ? items.filter(isMissing) : items, last: number >= Math.min(r.totalPages || 1, LAST_PAGE) };
      });
    },
    genres: function (mediaType) { return api('GET', '/genres/' + mediaType, { language: S.i18n.tmdb() }); },
    genreList: function (mediaType, genre) {
      return {
        key: mediaType + '-' + genre.id,
        text: mediaType === 'tv' ? 'genreSeries' : 'genreMovies',
        values: { genre: genre.name },
        type: mediaType,
        genre: genre.id
      };
    },
    searchList: function (term) { return { text: 'searchFor', values: { term: term }, path: '/search', term: term }; },
    search: function (term) {
      return api('GET', '/search', { query: term, language: S.i18n.tmdb() }).then(function (r) { return titles(r.results); });
    },
    details: function (mediaType, tmdbId) { return details(mediaType, tmdbId, S.i18n.tmdb()); },
    request: function (mediaType, tmdbId, seasons) {
      var body = { mediaType: mediaType, mediaId: Number(tmdbId) };
      if (mediaType === 'tv') body.seasons = seasons;
      return api('POST', '/request', null, body).then(function (answer) {
        requested[mediaType + Number(tmdbId)] = true;
        S.stats.add('requests');
        return answer;
      });
    },
    country: findCountry,
    /* What others think: IMDb out of ten, critics and audience (both from Rotten Tomatoes) in per cent. 0 when not known. */
    ratings: function (mediaType, tmdbId) {
      var tv = mediaType === 'tv';
      return api('GET', tv ? '/tv/' + Number(tmdbId) + '/ratings' : '/movie/' + Number(tmdbId) + '/ratingscombined').then(function (r) {
        var tomatoes = (tv ? r : r.rt) || {};
        return { imdb: Number(r.imdb && r.imdb.criticsScore) || 0, critics: Number(tomatoes.criticsScore) || 0, audience: Number(tomatoes.audienceScore) || 0 };
      });
    },
    similar: function (mediaType, tmdbId) {
      return api('GET', '/' + (mediaType === 'tv' ? 'tv' : 'movie') + '/' + Number(tmdbId) + '/recommendations', { page: 1, language: S.i18n.tmdb() })
        .then(function (r) { return titles(r.results, mediaType); });
    },
    wasRequested: function (mediaType, tmdbId) { return !!requested[mediaType + Number(tmdbId)]; },

    /*
     * YouTube ids for a title. Without a trailer in the app's language the English ones are looked up.
     * media is the title's details, when they are already loaded.
     */
    trailers: function (mediaType, tmdbId, media) {
      return Promise.resolve(media || details(mediaType, tmdbId, S.i18n.tmdb())).then(function (own) {
        var found = youtubeTrailers(own.relatedVideos);
        if (found.length || S.i18n.code() === 'en') return found;
        return details(mediaType, tmdbId, 'en').then(function (english) { return youtubeTrailers(english.relatedVideos); });
      });
    },
    /* The bridge serves the YouTube player: YouTube refuses pages that have no web address. */
    hasTrailers: function () { return !!(session && session.token); },
    trailerUrl: function (key) {
      if (!session.inner) return Promise.resolve(session.url + '/trailer/' + encodeURIComponent(key));
      return S.bridge.ready(session.url).then(function () { return S.bridge.trailerUrl(encodeURIComponent(key)); });
    },
    version: function () { return api('GET', '/status').then(function (r) { return String(r.version || ''); }); },
    /* The ids in Jellyfin of what the user has asked for and that has arrived, the latest request first. */
    arrived: function () {
      return this.myRequests().then(function (list) {
        return list.filter(function (r) {
          return r.media && r.media.jellyfinMediaId && (r.media.status === MEDIA.AVAILABLE || r.media.status === MEDIA.PARTIAL);
        }).map(function (r) { return r.media.jellyfinMediaId; }).filter(function (id, i, all) { return all.indexOf(id) === i; });
      });
    },
    myRequests: function () {
      return api('GET', '/request', { take: 30, skip: 0, sort: 'added', requestedBy: session.userId })
        .then(function (r) { return r.results; });
    },

    image: function (path, size) { return path ? 'https://image.tmdb.org/t/p/' + size + path : null; },
    backdropUrl: function (media) { return this.image(media.backdropPath, 'w1280'); },

    statusLabel: function (mediaInfo) {
      var status = mediaInfo && mediaInfo.status;
      if (status === MEDIA.AVAILABLE) return S.t('media.available');
      if (status === MEDIA.PARTIAL) return S.t('media.partial');
      if (status === MEDIA.PROCESSING) return S.t('media.processing');
      if (status === MEDIA.PENDING) return S.t('media.pending');
      return '';
    },

    /* 'available', 'requested' or 'open' for one season of a series. */
    seasonState: function (mediaInfo, number) {
      if (!mediaInfo) return 'open';
      var known = (mediaInfo.seasons || []).filter(function (s) { return s.seasonNumber === number; })[0];
      if (known && known.status === MEDIA.AVAILABLE) return 'available';
      if (known && (known.status === MEDIA.PENDING || known.status === MEDIA.PROCESSING)) return 'requested';
      var requested = (mediaInfo.requests || []).some(function (request) {
        return request.status !== REQUEST_DECLINED && !request.is4k &&
          (request.seasons || []).some(function (s) { return s.seasonNumber === number; });
      });
      return requested ? 'requested' : 'open';
    }
  };
})();
