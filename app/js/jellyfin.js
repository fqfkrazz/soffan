/* Jellyfin API (server 10.9 or newer). Only the access token is stored, never the password. */
'use strict';

S.jf = (function () {
  var session = S.storage.get('jellyfin'); // { url, token, userId, userName }

  function deviceId() {
    var id = S.storage.get('deviceId');
    if (!id) {
      id = 'soffan-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
      S.storage.set('deviceId', id);
    }
    return id;
  }

  function authHeader(token) {
    var value = 'MediaBrowser Client="Soffan", Device="' + S.host.device + '", DeviceId="' + deviceId() +
      '", Version="' + S.VERSION + '"';
    return token ? value + ', Token="' + token + '"' : value;
  }

  function call(url, token, method, path, query, body, raw) {
    return S.request({
      method: method,
      url: url + path + S.query(query),
      headers: { Authorization: authHeader(token) },
      body: body,
      raw: raw
    });
  }

  function api(method, path, query, body, raw) {
    if (!session) return Promise.reject(new Error(S.t('error.notSignedIn')));
    return call(session.url, session.token, method, path, query, body, raw);
  }

  function withUser(query) {
    query = query || {};
    query.userId = session.userId;
    return query;
  }

  function saveSession(url, result) {
    session = { url: url, token: result.AccessToken, userId: result.User.Id, userName: result.User.Name };
    S.storage.set('jellyfin', session);
    return session;
  }

  // RecursiveItemCount makes Jellyfin tell how much of a series has been watched.
  var FIELDS = 'Overview,ProviderIds,ProductionYear,PrimaryImageAspectRatio,RecursiveItemCount';

  return {
    session: function () { return session; },

    signIn: function (url, username, password) {
      return call(url, null, 'POST', '/Users/AuthenticateByName', null, { Username: username, Pw: password })
        .then(function (result) { return saveSession(url, result); });
    },
    quickConnectStart: function (url) {
      return call(url, null, 'POST', '/QuickConnect/Initiate');
    },
    quickConnectCheck: function (url, secret) {
      return call(url, null, 'GET', '/QuickConnect/Connect', { secret: secret });
    },
    quickConnectFinish: function (url, secret) {
      return call(url, null, 'POST', '/Users/AuthenticateWithQuickConnect', null, { Secret: secret })
        .then(function (result) { return saveSession(url, result); });
    },
    /* Lets the server that asked for a Quick Connect code sign in as this user. */
    approveCode: function (code) { return api('POST', '/QuickConnect/Authorize', { code: code }); },
    signOut: function () {
      var done = function () {
        session = null;
        S.storage.remove('jellyfin');
      };
      return api('POST', '/Sessions/Logout').then(done, done);
    },

    views: function () {
      return api('GET', '/UserViews', withUser()).then(function (r) {
        return r.Items.filter(function (v) {
          return !v.CollectionType || v.CollectionType === 'movies' || v.CollectionType === 'tvshows';
        });
      });
    },
    resume: function () {
      return api('GET', '/UserItems/Resume', withUser({ limit: 20, mediaTypes: 'Video', fields: FIELDS }))
        .then(function (r) { return r.Items; });
    },
    nextUp: function () {
      return api('GET', '/Shows/NextUp', withUser({ limit: 20, fields: FIELDS }))
        .then(function (r) { return r.Items; });
    },
    latest: function (parentId) {
      return api('GET', '/Items/Latest', withUser({ parentId: parentId, limit: 20, fields: FIELDS }));
    },
    /* query has the sorting and filters, see shelf.js. */
    library: function (parentId, query, startIndex, limit) {
      return api('GET', '/Items', withUser(Object.assign({
        parentId: parentId, recursive: true, includeItemTypes: 'Movie,Series',
        startIndex: startIndex, limit: limit, fields: FIELDS
      }, query)));
    },
    genres: function (parentId) {
      return api('GET', '/Genres', withUser({ parentId: parentId, sortBy: 'SortName', enableImages: false }))
        .then(function (r) { return r.Items; });
    },
    /* One title picked by chance, or null. Never one already watched. */
    surprise: function (parentId, query) {
      return this.library(parentId, Object.assign({}, query, { sortBy: 'Random', isPlayed: false }), 0, 1)
        .then(function (r) { return r.Items[0] || null; });
    },
    favorites: function () {
      return api('GET', '/Items', withUser({
        isFavorite: true, recursive: true, includeItemTypes: 'Movie,Series', sortBy: 'SortName', limit: 50, fields: FIELDS
      })).then(function (r) { return r.Items; });
    },
    /* Addresses of large pictures from titles picked by chance, among those the user may see. */
    backdrops: function (limit) {
      return api('GET', '/Items', withUser({
        recursive: true, includeItemTypes: 'Movie,Series', imageTypes: 'Backdrop', sortBy: 'Random', limit: limit,
        enableImageTypes: 'Backdrop', imageTypeLimit: 1, enableUserData: false, enableTotalRecordCount: false
      })).then(function (r) {
        return r.Items.map(function (item) { return S.jf.backdropUrl(item); }).filter(Boolean);
      });
    },
    /* In the order of the ids. Those that are gone are left out. */
    byIds: function (ids) {
      if (!ids.length) return Promise.resolve([]);
      var plain = function (id) { return String(id).replace(/-/g, '').toLowerCase(); };
      return api('GET', '/Items', withUser({ ids: ids.join(','), fields: FIELDS })).then(function (r) {
        var place = ids.map(plain);
        return r.Items.sort(function (a, b) { return place.indexOf(plain(a.Id)) - place.indexOf(plain(b.Id)); });
      });
    },
    setPlayed: function (id, on) { return api(on ? 'POST' : 'DELETE', '/UserPlayedItems/' + encodeURIComponent(id), withUser()); },
    setFavorite: function (id, on) { return api(on ? 'POST' : 'DELETE', '/UserFavoriteItems/' + encodeURIComponent(id), withUser()); },
    counts: function () { return api('GET', '/Items/Counts', withUser()); },
    /* A part of everything watched, for the sums on the page about the app. */
    played: function (startIndex, limit) {
      return api('GET', '/Items', withUser({
        isPlayed: true, recursive: true, includeItemTypes: 'Movie,Episode', fields: 'Genres', sortBy: 'DateCreated',
        enableImages: false, enableUserData: false, enableTotalRecordCount: false, startIndex: startIndex, limit: limit
      })).then(function (r) { return r.Items; });
    },
    serverInfo: function () { return api('GET', '/System/Info/Public'); },
    search: function (term) {
      return api('GET', '/Items', withUser({
        searchTerm: term, recursive: true, includeItemTypes: 'Movie,Series', limit: 30, fields: FIELDS
      })).then(function (r) { return r.Items; });
    },
    /* Just what is needed to see how much of each title has been watched. */
    states: function (ids) {
      return api('GET', '/Items', withUser({ ids: ids.join(','), fields: 'RecursiveItemCount', enableImages: false }))
        .then(function (r) { return r.Items; });
    },
    item: function (id) { return api('GET', '/Items/' + encodeURIComponent(id), withUser()); },
    similar: function (id) {
      return api('GET', '/Items/' + encodeURIComponent(id) + '/Similar', withUser({ limit: 16, fields: FIELDS }))
        .then(function (r) { return r.Items; });
    },
    seasons: function (seriesId) {
      return api('GET', '/Shows/' + encodeURIComponent(seriesId) + '/Seasons', withUser())
        .then(function (r) { return r.Items; });
    },
    episodes: function (seriesId, seasonId) {
      return api('GET', '/Shows/' + encodeURIComponent(seriesId) + '/Episodes',
        withUser({ seasonId: seasonId, fields: 'Overview' })).then(function (r) { return r.Items; });
    },
    episodeAfter: function (episode) {
      return api('GET', '/Shows/' + encodeURIComponent(episode.SeriesId) + '/Episodes',
        withUser({ startItemId: episode.Id, limit: 2 })).then(function (r) { return r.Items[1] || null; });
    },

    /* Intro, recap and credits, when a plugin on the server has marked them. */
    segments: function (itemId) {
      return api('GET', '/MediaSegments/' + encodeURIComponent(itemId)).then(function (r) { return r.Items; });
    },

    /* Poster for cards. Episodes show their series poster. */
    posterUrl: function (item) {
      if (item.Type === 'Episode' && item.SeriesId && item.SeriesPrimaryImageTag) {
        return session.url + '/Items/' + item.SeriesId + '/Images/Primary' +
          S.query({ maxWidth: 320, tag: item.SeriesPrimaryImageTag });
      }
      return this.primaryUrl(item, 320);
    },
    primaryUrl: function (item, width) {
      var tag = item.ImageTags && item.ImageTags.Primary;
      return tag ? session.url + '/Items/' + item.Id + '/Images/Primary' + S.query({ maxWidth: width, tag: tag }) : null;
    },
    /* Behind the screens, where it is dim. A larger one would only take longer. */
    backdropUrl: function (item) {
      var id = item.Id;
      var tags = item.BackdropImageTags;
      if (!tags || !tags.length) {
        id = item.ParentBackdropItemId;
        tags = item.ParentBackdropImageTags;
      }
      return id && tags && tags.length
        ? session.url + '/Items/' + id + '/Images/Backdrop/0' + S.query({ maxWidth: 1280, tag: tags[0] })
        : null;
    },

    /* Landscape JPEG for a tile on the TV's home screen, with a bar for what has been watched. Needs no token. */
    tileUrl: function (item, percent) {
      var tags = item.ImageTags || {};
      var backdrops = item.BackdropImageTags || [];
      var id = item.Id;
      var kind = 'Primary';
      var tag = tags.Primary;
      if (item.Type !== 'Episode' && backdrops.length) { kind = 'Backdrop/0'; tag = backdrops[0]; }
      else if (item.Type !== 'Episode' && tags.Thumb) { kind = 'Thumb'; tag = tags.Thumb; }
      else if (!tag && item.ParentBackdropItemId && (item.ParentBackdropImageTags || []).length) {
        id = item.ParentBackdropItemId;
        kind = 'Backdrop/0';
        tag = item.ParentBackdropImageTags[0];
      }
      return tag ? session.url + '/Items/' + id + '/Images/' + kind +
        S.query({ fillWidth: 640, fillHeight: 360, quality: 80, format: 'Jpg', percentPlayed: percent || null, tag: tag }) : null;
    },
    /* YouTube ids of the trailers Jellyfin knows about. */
    trailers: function (item) {
      return (item.RemoteTrailers || []).map(function (trailer) {
        var m = String(trailer.Url).match(/^https?:\/\/(?:www\.)?(?:youtube\.com\/watch\?(?:.*&)?v=|youtu\.be\/)([\w-]{6,20})/);
        return m && m[1];
      }).filter(Boolean);
    },

    playbackInfo: function (itemId, options, profile) {
      return api('POST', '/Items/' + encodeURIComponent(itemId) + '/PlaybackInfo', withUser(), {
        UserId: session.userId,
        DeviceProfile: profile,
        MediaSourceId: options.mediaSourceId,
        AudioStreamIndex: options.audioIndex,
        SubtitleStreamIndex: options.subtitleIndex,
        StartTimeTicks: Math.round((options.positionMs || 0) * 10000),
        MaxStreamingBitrate: profile.MaxStreamingBitrate,
        EnableDirectPlay: !options.forceTranscode,
        EnableDirectStream: !options.forceTranscode,
        EnableTranscoding: true,
        AllowVideoStreamCopy: !options.reencode,
        AllowAudioStreamCopy: !options.reencode,
        AutoOpenLiveStream: true
      });
    },
    /* The TV's media player cannot send headers, so the token has to be part of the stream address. */
    directUrl: function (itemId, source) {
      return session.url + '/Videos/' + itemId + '/stream' +
        S.query({ static: true, mediaSourceId: source.Id, ApiKey: session.token });
    },
    transcodeUrl: function (path) { return session.url + path; },
    subtitleText: function (itemId, sourceId, index) {
      return api('GET', '/Videos/' + itemId + '/' + sourceId + '/Subtitles/' + index + '/Stream.vtt',
        null, undefined, true);
    },

    report: function (stage, data) {
      var path = '/Sessions/Playing' + (stage === 'progress' ? '/Progress' : stage === 'stop' ? '/Stopped' : '');
      return api('POST', path, null, data).catch(function () { /* never interrupt playback */ });
    },
    /* What the server is converting this TV's stream to, or null. */
    transcoding: function () {
      return api('GET', '/Sessions', { deviceId: deviceId() }).then(function (sessions) {
        return sessions && sessions[0] && sessions[0].TranscodingInfo || null;
      });
    },
    stopEncoding: function (playSessionId) {
      return api('DELETE', '/Videos/ActiveEncodings', { deviceId: deviceId(), playSessionId: playSessionId })
        .catch(function () {});
    }
  };
})();
