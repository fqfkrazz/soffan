/*
 * What plays the film: Samsung's AVPlay on a Samsung TV, <video> on a computer and ExoPlayer on Google TV. player.js
 * has the controls and knows nothing about which one it is.
 *
 * A player has canSelectAudio, profile, load(url, startMs), play, pause, isPaused, seek(ms, done), now, position,
 * duration, selectAudio(ordinal), suspend, restore and stop. One with volume(step) has a volume of its own.
 */
'use strict';

S.video = (function () {
  var TEXT_SUBTITLES = ['vtt', 'srt', 'subrip', 'ass', 'ssa'];
  var PICTURE_SUBTITLES = ['pgssub', 'dvdsub', 'dvbsub']; // burned in by Jellyfin
  var SUBTITLES = TEXT_SUBTITLES.map(function (f) { return { Format: f, Method: 'External' }; })
    .concat(PICTURE_SUBTITLES.map(function (f) { return { Format: f, Method: 'Encode' }; }));
  var EIGHT_BITS = { Condition: 'LessThanEqual', Property: 'VideoBitDepth', Value: '8', IsRequired: false };
  // Dolby Vision without anything else to fall back on gets the wrong colours on what does not know it.
  var NOT_ONLY_DOLBY = {
    Condition: 'EqualsAny', Property: 'VideoRangeType', IsRequired: false,
    Value: 'SDR|HDR10|HDR10Plus|HLG|DOVIWithHDR10|DOVIWithHDR10Plus|DOVIWithHLG|DOVIWithSDR'
  };

  /* What a Samsung TV can play as it is. Everything else is converted by Jellyfin. No DTS or TrueHD. */
  var SAMSUNG = {
    MaxStreamingBitrate: 120000000,
    DirectPlayProfiles: [{
      Type: 'Video',
      Container: 'mp4,m4v,mkv,mov,ts,m2ts,mpegts,webm,avi,mpg,mpeg,wmv,asf',
      VideoCodec: 'h264,hevc,mpeg2video,mpeg4,vc1,vp8,vp9',
      AudioCodec: 'aac,mp3,mp2,ac3,eac3,flac,opus,vorbis,pcm_s16le,pcm_s24le'
    }],
    TranscodingProfiles: [{
      Type: 'Video', Container: 'ts', Protocol: 'hls', Context: 'Streaming',
      VideoCodec: 'h264', AudioCodec: 'aac,ac3', MaxAudioChannels: '6', BreakOnNonKeyFrames: true
    }],
    CodecProfiles: [{ Type: 'Video', Codec: 'h264', Conditions: [EIGHT_BITS] }],
    SubtitleProfiles: SUBTITLES
  };

  /*
   * What a computer can play. It depends on the graphics card, so the browser is asked. When it is only the sound
   * that cannot be played, Jellyfin sends the picture unchanged.
   */
  function computerProfile() {
    var video = document.createElement('video');
    function can(type) { return video.canPlayType(type) === 'probably'; }
    var pictures = ['h264', 'vp8', 'vp9'];
    var sent = ['h264']; // the first is what Jellyfin converts to, and the others may pass unchanged
    var sounds = ['aac', 'mp3', 'opus', 'vorbis', 'flac', 'pcm_s16le', 'pcm_s24le'];
    if (can('video/mp4; codecs="hvc1.2.4.L153.B0"')) { pictures.push('hevc'); sent.push('hevc'); }
    if (can('video/mp4; codecs="av01.0.08M.08"')) pictures.push('av1');
    if (can('audio/mp4; codecs="ac-3"')) sounds.push('ac3');
    if (can('audio/mp4; codecs="ec-3"')) sounds.push('eac3');
    return {
      MaxStreamingBitrate: 120000000,
      DirectPlayProfiles: [{ Type: 'Video', Container: 'mp4,m4v,mov,mkv,webm', VideoCodec: pictures.join(), AudioCodec: sounds.join() }],
      TranscodingProfiles: [{
        Type: 'Video', Container: 'mp4', Protocol: 'hls', Context: 'Streaming',
        VideoCodec: sent.join(), AudioCodec: 'aac', MaxAudioChannels: '6', MinSegments: 1
      }],
      CodecProfiles: [
        { Type: 'Video', Codec: 'h264', Conditions: [EIGHT_BITS, { Condition: 'NotEquals', Property: 'IsInterlaced', Value: 'true', IsRequired: false }] },
        { Type: 'Video', Codec: 'hevc', Conditions: [NOT_ONLY_DOLBY] },
        // <video> plays the first track only.
        { Type: 'VideoAudio', Conditions: [{ Condition: 'Equals', Property: 'IsSecondaryAudio', Value: 'false', IsRequired: false }] }
      ],
      SubtitleProfiles: SUBTITLES
    };
  }

  /* What this Google TV can play. Android knows, and it also depends on what the sound goes to. */
  function androidProfile(can) {
    function has(list, name) { return list.indexOf(name) !== -1; }
    var pictures = can.video.filter(function (name) { return name !== 'dovi'; });
    var limits = pictures.filter(function (name) { return !has(can.big, name); }).map(function (name) {
      return { Type: 'Video', Codec: name, Conditions: [{ Condition: 'LessThanEqual', Property: 'Width', Value: '1920', IsRequired: false }] };
    });
    limits.push({ Type: 'Video', Codec: 'h264', Conditions: [EIGHT_BITS] });
    if (!can.tenBits) limits.push({ Type: 'Video', Codec: 'hevc', Conditions: [EIGHT_BITS] });
    if (!has(can.video, 'dovi')) limits.push({ Type: 'Video', Codec: 'hevc', Conditions: [NOT_ONLY_DOLBY] });
    return {
      MaxStreamingBitrate: 120000000,
      DirectPlayProfiles: [{
        Type: 'Video', Container: 'mp4,m4v,mov,mkv,webm,ts,mpegts,avi,mpg,mpeg',
        VideoCodec: pictures.join(), AudioCodec: can.audio.join()
      }],
      TranscodingProfiles: [{
        Type: 'Video', Container: 'ts', Protocol: 'hls', Context: 'Streaming', MaxAudioChannels: '6',
        // The first is what Jellyfin converts to, and the others may pass unchanged.
        VideoCodec: has(pictures, 'hevc') ? 'h264,hevc' : 'h264', AudioCodec: has(can.audio, 'ac3') ? 'aac,ac3' : 'aac'
      }],
      CodecProfiles: limits,
      SubtitleProfiles: SUBTITLES
    };
  }

  function avplay(events) {
    var av = window.webapis.avplay;
    var duration = 0;
    var loadId = 0; // late events from a stream that was given up must not reach the next one
    function screensaver(on) {
      try {
        var common = window.webapis.appcommon;
        common.setScreenSaver(common.AppCommonScreenSaverState[on ? 'SCREEN_SAVER_ON' : 'SCREEN_SAVER_OFF']);
      } catch (e) { /* not available */ }
    }
    return {
      canSelectAudio: true,
      profile: SAMSUNG,
      load: function (url, startMs) {
        var mine = ++loadId;
        function live(handler) { return function (value) { if (mine === loadId) handler(value); }; }
        return new Promise(function (resolve, reject) {
          av.open(url);
          av.setDisplayRect(0, 0, 1920, 1080);
          av.setDisplayMethod('PLAYER_DISPLAY_MODE_LETTER_BOX');
          try { av.setStreamingProperty('SET_MODE_4K', 'TRUE'); } catch (e) { /* older or HD model */ }
          av.setListener({
            onbufferingstart: live(function () { events.buffering(true); }),
            onbufferingcomplete: live(function () { events.buffering(false); }),
            onstreamcompleted: live(function () { events.ended(); }),
            onerror: live(function (code) { events.error(new Error(S.t('player.playbackError', { code: code }))); })
          });
          av.prepareAsync(live(function () {
            duration = av.getDuration();
            var start = live(function () { av.play(); screensaver(false); resolve(); });
            if (startMs > 0) av.seekTo(startMs, start, start);
            else start();
          }), function (e) { reject(new Error(S.t('player.cannotOpen', { reason: e.name || e }))); });
        });
      },
      play: function () { av.play(); screensaver(false); },
      pause: function () { av.pause(); screensaver(true); },
      isPaused: function () { return av.getState() === 'PAUSED'; },
      /* The TV allows no other call until a seek is finished, so done tells when that is. */
      seek: function (ms, done) {
        try { av.seekTo(Math.round(ms), done, done); } catch (e) { done(); }
      },
      /* What the TV is decoding right now: [{ type, codec, width, height, channels, rate }]. */
      now: function () {
        try {
          return av.getCurrentStreamInfo().filter(function (s) {
            return s.type === 'VIDEO' || s.type === 'AUDIO';
          }).map(function (s) {
            var x = JSON.parse(s.extra_info) || {};
            return { type: s.type, codec: x.fourCC, width: +x.Width, height: +x.Height, channels: +x.channels, rate: x.Bit_rate || x.bit_rate };
          });
        } catch (e) { return []; }
      },
      position: function () {
        var state = av.getState();
        return state === 'PLAYING' || state === 'PAUSED' ? av.getCurrentTime() : 0;
      },
      duration: function () { return duration; },
      selectAudio: function (ordinal) {
        try {
          var tracks = av.getTotalTrackInfo().filter(function (t) { return t.type === 'AUDIO'; });
          if (tracks[ordinal]) av.setSelectTrack('AUDIO', tracks[ordinal].index);
        } catch (e) { S.app.toast(S.t('player.noAudioSwitch')); }
      },
      suspend: function () { try { av.suspend(); } catch (e) {} },
      restore: function () { try { av.restore(); } catch (e) {} },
      stop: function () {
        loadId += 1;
        screensaver(true);
        try { av.stop(); } catch (e) {}
        try { av.close(); } catch (e) {}
      }
    };
  }

  var films = 0; // every film gets a number, so that news about an old one is not taken for the next

  /* The player behind the page (android/.../FilmPlayer.java). It tells how it goes a few times a second. */
  function behind(events) {
    var own = S.host.video;
    var mine = 0;
    var starting = null; // { resolve, reject } until the film plays
    var seeked = null;
    var state = null;
    own.listen(function (news) {
      if (!mine || news.load !== mine) return;
      var waiting = starting;
      if (news.name === 'state') {
        state = news;
        state.at = Date.now();
      } else if (news.name === 'ready') {
        starting = null;
        if (waiting) waiting.resolve();
      } else if (news.name === 'buffering') events.buffering(true);
      else if (news.name === 'playing') events.buffering(false);
      else if (news.name === 'seeked') {
        var done = seeked;
        seeked = null;
        if (done) done();
      } else if (news.name === 'ended') events.ended();
      else if (news.name === 'error') {
        var error = new Error(S.t('player.playbackError', { code: news.code }));
        starting = null;
        if (waiting) waiting.reject(error);
        else events.error(error);
      }
    });
    return {
      canSelectAudio: true,
      profile: androidProfile(own.can),
      load: function (url, startMs) {
        mine = ++films;
        state = { position: startMs || 0, duration: 0, paused: false, moving: false, now: [], at: Date.now() };
        return new Promise(function (resolve, reject) {
          starting = { resolve: resolve, reject: reject };
          own.load(mine, url, startMs);
        });
      },
      play: function () { state.paused = false; own.play(); },
      pause: function () { state.paused = true; own.pause(); },
      isPaused: function () { return !!state && state.paused; },
      seek: function (ms, done) { seeked = done; own.seek(ms); },
      now: function () { return state ? state.now : []; },
      /* Also between the news, or the subtitles would be late. */
      position: function () {
        if (!state) return 0;
        return state.position + (state.moving && !state.paused ? Math.min(1000, Date.now() - state.at) : 0);
      },
      duration: function () { return state ? state.duration : 0; },
      selectAudio: function (ordinal) { own.audio(ordinal); },
      suspend: function () { this.pause(); },
      restore: function () {},
      stop: function () {
        if (mine && mine === films) own.stop(); // or it is the next film that plays
        mine = 0;
        state = null;
        starting = null;
      }
    };
  }

  var hlsScript = null; // a promise of hls.js, which only the program for computers has

  function getHls() {
    hlsScript = hlsScript || new Promise(function (resolve, reject) {
      var script = document.createElement('script');
      script.src = 'js/hls.js';
      script.onload = function () { resolve(window.Hls); };
      script.onerror = function () {
        hlsScript = null;
        reject(new Error(S.t('player.browserCannot')));
      };
      document.head.appendChild(script);
    });
    return hlsScript;
  }

  function html(events, container) {
    var video = S.el('video', { class: 'video' });
    var computer = S.host.kind === 'desktop';
    var hls = null;
    var loadId = 0; // as for AVPlay
    container.insertBefore(video, container.firstChild);
    video.onended = function () { events.ended(); };
    video.onwaiting = function () { events.buffering(true); };
    video.onplaying = function () { events.buffering(false); };
    if (computer) video.volume = volumeNow();

    function volumeNow() {
      var saved = S.storage.get('volume');
      return typeof saved === 'number' && saved >= 0 && saved <= 1 ? saved : 1;
    }
    function closeHls() {
      if (hls) hls.destroy();
      hls = null;
    }
    /* What Jellyfin converts comes in pieces, which <video> needs help to put together. */
    function openHls(Hls, url, startMs, failed) {
      var rescued = false;
      // The first piece can take a while, when Jellyfin has to start converting.
      var patient = { default: { maxTimeToFirstByteMs: 30000, maxLoadTimeMs: 120000, timeoutRetry: { maxNumRetry: 2, retryDelayMs: 0, maxRetryDelayMs: 0 }, errorRetry: { maxNumRetry: 5, retryDelayMs: 1000, maxRetryDelayMs: 8000 } } };
      hls = new Hls({ enableWorker: false, startPosition: startMs / 1000, backBufferLength: 30, fragLoadPolicy: patient, manifestLoadPolicy: patient, playlistLoadPolicy: patient });
      hls.on(Hls.Events.ERROR, function (event, data) {
        if (!data.fatal) return;
        if (data.type === Hls.ErrorTypes.MEDIA_ERROR && !rescued) {
          rescued = true;
          hls.recoverMediaError();
        } else failed(new Error(S.t('player.playbackError', { code: data.details })));
      });
      hls.loadSource(url);
      hls.attachMedia(video);
    }

    return {
      canSelectAudio: false,
      profile: computer ? computerProfile() : SAMSUNG,
      load: function (url, startMs) {
        var mine = ++loadId;
        var playing = false;
        closeHls();
        return new Promise(function (resolve, reject) {
          function failed(error) {
            if (mine !== loadId) return;
            if (playing) events.error(error);
            else reject(error);
          }
          video.onloadedmetadata = function () {
            // A picture that it cannot show is left out without a word, and only the sound is played.
            if (!video.videoWidth) return failed(new Error(S.t('player.browserCannot')));
            if (startMs > 0 && !hls) video.currentTime = startMs / 1000;
            video.play().then(function () {
              playing = true;
              resolve();
            }, failed);
          };
          video.onerror = function () { failed(new Error(S.t('player.browserCannot'))); };
          if (!computer || !/\.m3u8(\?|$)/.test(url)) {
            video.src = url;
            return;
          }
          getHls().then(function (Hls) { if (mine === loadId) openHls(Hls, url, startMs, failed); }).catch(failed);
        });
      },
      play: function () { video.play(); },
      pause: function () { video.pause(); },
      isPaused: function () { return video.paused; },
      seek: function (ms, done) {
        video.onseeked = done;
        video.currentTime = ms / 1000;
      },
      now: function () { return [{ type: 'VIDEO', width: video.videoWidth, height: video.videoHeight }]; },
      position: function () { return video.currentTime * 1000; },
      duration: function () { return isFinite(video.duration) ? video.duration * 1000 : 0; },
      selectAudio: function () {},
      /* A TV has a remote control for this. Gives the new volume in percent. */
      volume: computer ? function (step) {
        video.volume = Math.max(0, Math.min(1, Math.round((video.volume + step) * 20) / 20));
        S.storage.set('volume', video.volume);
        return Math.round(video.volume * 100);
      } : null,
      suspend: function () { if (!computer) video.pause(); }, // a window may be out of sight while the film goes on
      restore: function () {},
      stop: function () {
        loadId += 1;
        closeHls();
        video.pause();
        video.removeAttribute('src');
        video.load();
      }
    };
  }

  return {
    /* events has buffering(on), ended() and error(error). container is what the picture is put in. */
    open: function (events, container) {
      if (S.host.video) return behind(events);
      return window.webapis && window.webapis.avplay ? avplay(events) : html(events, container);
    }
  };
})();
