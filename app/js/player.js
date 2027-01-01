/* Playback. Uses Samsung's AVPlay on the TV and <video> in a desktop browser. */
'use strict';

S.player = (function () {
  /* What the TV can play as it is. Everything else is converted by Jellyfin. No DTS or TrueHD. */
  var PROFILE = {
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
    CodecProfiles: [{
      Type: 'Video', Codec: 'h264',
      Conditions: [{ Condition: 'LessThanEqual', Property: 'VideoBitDepth', Value: '8', IsRequired: false }]
    }],
    SubtitleProfiles: ['vtt', 'srt', 'subrip', 'ass', 'ssa'].map(function (f) {
      return { Format: f, Method: 'External' };
    }).concat(['pgssub', 'dvdsub', 'dvbsub'].map(function (f) {
      return { Format: f, Method: 'Encode' };
    }))
  };

  function avplayBackend(events) {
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

  function videoBackend(events, container) {
    var video = S.el('video', { class: 'video' });
    container.insertBefore(video, container.firstChild);
    video.onended = function () { events.ended(); };
    video.onwaiting = function () { events.buffering(true); };
    video.onplaying = function () { events.buffering(false); };
    return {
      canSelectAudio: false,
      load: function (url, startMs) {
        return new Promise(function (resolve, reject) {
          video.onloadedmetadata = function () {
            if (startMs > 0) video.currentTime = startMs / 1000;
            video.play().then(resolve, reject);
          };
          video.onerror = function () { reject(new Error(S.t('player.browserCannot'))); };
          video.src = url;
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
      suspend: function () { video.pause(); },
      restore: function () {},
      stop: function () { video.pause(); video.removeAttribute('src'); video.load(); }
    };
  }

  function parseVtt(text) {
    function ms(stamp) {
      var parts = stamp.replace(',', '.').split(':');
      return 1000 * parts.reduce(function (sum, p) { return sum * 60 + parseFloat(p); }, 0);
    }
    var cues = [];
    String(text).replace(/\r/g, '').split('\n\n').forEach(function (block) {
      var lines = block.split('\n');
      for (var i = 0; i < lines.length; i++) {
        var m = lines[i].match(/^\s*([\d:.,]+)\s+-->\s+([\d:.,]+)/);
        if (!m) continue;
        var body = lines.slice(i + 1).join('\n')
          .replace(/<[^<>]*>/g, '').replace(/\{\\[^{}]*\}/g, '')
          .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').trim();
        if (body) cues.push({ from: ms(m[1]), to: ms(m[2]), text: body });
        break;
      }
    });
    return cues;
  }

  var plays = 0; // how many times something has been played or marked, so that screens know when to reload
  var last = null; // { item, from }: what was played last, and the screen it was started from
  var saved = Promise.resolve(); // done when Jellyfin knows where the last playback stopped

  var CONTROLS_MS = 5000; // how long the controls stay after a key press
  var BROWSE_MS = 15000; // the same while the user looks through the episodes
  var SEEK_DELAY_MS = 400; // several presses in a row become one seek
  var NEXT_MS = 45000; // the next episode is offered this long before the end when the credits are not marked
  var NEXT_SHARE = 0.05; // but never earlier than this share of a short episode
  var SKIP_MARGIN_MS = 3000; // too late to be worth skipping
  var ALONE_MAX = 3; // after this many episodes in a row without a key press the app asks if anyone is there

  /* alone is how many episodes in a row that have ended without a key press. */
  function open(item, startMs, alone) {
    S.sound.stop(true);
    plays += 1;
    last = { item: item, from: S.app.top() };
    var spinner = S.el('div', { class: 'spinner', text: S.t('common.loading') });
    var subtitle = S.el('div', { class: 'subtitle' });

    // The controls: a timeline with buttons below. Shown only after a key press.
    var title = S.el('div', { class: 'osd-title' });
    var fill = S.el('i');
    var knob = S.el('b');
    var bar = S.el('div', { class: 'osd-bar focusable' }, [fill, knob]);
    var elapsed = S.el('div', { class: 'osd-time' });
    var left = S.el('div', { class: 'osd-time' });
    var ends = S.el('div', { class: 'osd-ends' });
    var playButton = S.ui.button(S.t('player.pause'), function () { setPaused(!backend.isPaused()); });
    var audioButton = S.ui.button(S.t('player.audio'), function () { openAudio(); });
    var textButton = S.ui.button(S.t('player.subtitles'), function () { openSubtitles(); });
    var infoButton = S.ui.button(S.t('player.info'), function () { toggleInfo(); });
    var buttons = S.el('div', { class: 'osd-buttons' }, [playButton, audioButton, textButton, infoButton, ends]);
    var osd = S.el('div', { class: 'osd hidden' }, [title, S.el('div', { class: 'osd-line' }, [elapsed, bar, left]), buttons]);

    // Comes up by itself: skip the recap or the intro, or go to the next episode.
    var offer = S.ui.button('', null, 'offer hidden');

    var menu = S.el('div', { class: 'menu scroll-y hidden' });
    var info = S.el('div', { class: 'info hidden' });
    var upNext = S.el('div', { class: 'up-next hidden' });
    var el = S.el('div', { class: 'screen player' }, [spinner, subtitle, info, osd, offer, menu, upNext]);
    var screen = { el: el, body: el };

    var events = {
      buffering: function (on) { spinner.classList.toggle('hidden', !on); },
      ended: function () { finished(); },
      error: function (error) { failed(error, generation); }
    };
    var backend = window.webapis && window.webapis.avplay ? avplayBackend(events) : videoBackend(events, el);

    var source = null;
    var playSessionId = null;
    var method = null;
    var convert = false; // set when the TV has refused the file as it is
    var audioIndex = null;
    var subtitleIndex = null;
    var cues = [];
    var ticker = null;
    var reportedAt = 0;
    var position = startMs || 0;
    var target = null; // where a seek is going, until the stream is there
    var seeking = null; // the seek the player is working on
    var seekTimer = null;
    var started = false;
    var controlsUntil = 0;
    var menuOpener = null;
    var server = null; // what Jellyfin converts to, for the information box
    var infoAt = 0;
    var generation = 0;
    var countdown = null;
    var next = null;
    var following = null; // the next episode, once known
    var outro = null; // where the credits are, if known
    var offers = []; // { label, isNow(position), act, refused }
    var offered = null; // the one on screen
    var season = null; // the row of episodes below the controls, once it is there
    var touched = false; // a key has been pressed
    var counted = false; // in the statistics
    var watchedMs = 0; // not yet in the statistics
    var tickedAt = Date.now();

    function streams(type) {
      return (source.MediaStreams || []).filter(function (s) { return s.Type === type; });
    }
    function stream(index) {
      return (source.MediaStreams || []).filter(function (s) { return s.Index === index; })[0];
    }

    function reportData() {
      return {
        ItemId: item.Id, MediaSourceId: source.Id, PlaySessionId: playSessionId, PlayMethod: method,
        PositionTicks: Math.round(position * 10000), IsPaused: backend.isPaused(), CanSeek: true,
        AudioStreamIndex: audioIndex, SubtitleStreamIndex: subtitleIndex
      };
    }

    function countTime() {
      if (watchedMs) S.stats.add('watchedMs', watchedMs);
      watchedMs = 0;
    }

    function stopStream() {
      if (!started) return;
      countTime();
      if (target !== null) position = target;
      endSeek();
      started = false;
      var data = reportData();
      backend.stop();
      saved = S.jf.report('stop', data);
      if (method === 'Transcode') S.jf.stopEncoding(playSessionId);
    }

    function loadSubtitles() {
      cues = [];
      subtitle.textContent = '';
      var chosen = subtitleIndex === null || subtitleIndex < 0 ? null : stream(subtitleIndex);
      if (!chosen || !chosen.IsTextSubtitleStream) return; // image subtitles are burned in by the server
      var wanted = subtitleIndex;
      var mine = generation;
      S.jf.subtitleText(item.Id, source.Id, wanted).then(function (text) {
        if (mine === generation && wanted === subtitleIndex) cues = parseVtt(text);
      }).catch(function () { S.app.toast(S.t('player.noSubtitles')); });
    }

    function start(options) {
      var mine = ++generation;
      endSeek();
      events.buffering(true);
      var request = {
        positionMs: position,
        audioIndex: audioIndex === null ? undefined : audioIndex,
        subtitleIndex: subtitleIndex === null ? undefined : subtitleIndex,
        mediaSourceId: source ? source.Id : undefined,
        forceTranscode: convert || !!(options && options.forceTranscode),
        // Left to itself Jellyfin may only repackage the file, with the same picture the TV just refused.
        reencode: convert
      };
      return S.jf.playbackInfo(item.Id, request, PROFILE).then(function (info) {
        if (mine !== generation || !screen.alive) return null;
        var chosen = info.MediaSources && info.MediaSources[0];
        if (!chosen) throw new Error(S.t('player.noFile'));
        source = chosen;
        playSessionId = info.PlaySessionId;
        if (audioIndex === null) audioIndex = valueOr(source.DefaultAudioStreamIndex, null);
        if (subtitleIndex === null) subtitleIndex = valueOr(source.DefaultSubtitleStreamIndex, -1);

        var url;
        if (source.SupportsDirectPlay && !request.forceTranscode) {
          method = 'DirectPlay';
          url = S.jf.directUrl(item.Id, source);
        } else if (source.TranscodingUrl) {
          method = 'Transcode';
          url = S.jf.transcodeUrl(source.TranscodingUrl);
        } else {
          throw new Error(S.t('player.cannotConvert'));
        }

        return backend.load(url, position).then(function () {
          if (mine !== generation || !screen.alive) return backend.stop();
          started = true;
          if (!counted) S.stats.add('plays');
          counted = true;
          events.buffering(false);
          if (method === 'DirectPlay') {
            var ordinal = streams('Audio').map(function (s) { return s.Index; }).indexOf(audioIndex);
            if (ordinal > 0) backend.selectAudio(ordinal);
          }
          loadSubtitles();
          reportedAt = Date.now();
          S.jf.report('start', reportData());
        });
      }).catch(function (error) { failed(error, mine); });
    }

    /* A file the TV refuses gets a second chance: Jellyfin converts it. */
    function failed(error, mine) {
      if (mine !== generation || !screen.alive) return;
      if (method === 'DirectPlay' && !convert) {
        convert = true;
        stopStream();
        backend.stop();
        S.app.toast(S.t('player.converting'));
        start();
        return;
      }
      S.app.fail(error);
      S.app.pop();
    }

    function valueOr(value, fallback) { return value === undefined || value === null ? fallback : value; }

    function restart(options) {
      stopStream();
      start(options);
    }

    function duration() {
      return (started && backend.duration()) || (source && source.RunTimeTicks || item.RunTimeTicks || 0) / 10000;
    }
    function isPaused() { return started && backend.isPaused(); }
    function isOpen(box) { return !box.classList.contains('hidden'); }

    function browsing() { return !!season && isOpen(osd) && season.hasFocus(); }

    function showControls() {
      var wasOpen = isOpen(osd);
      controlsUntil = Date.now() + (browsing() ? BROWSE_MS : CONTROLS_MS);
      update();
      if (wasOpen) return;
      S.nav.focus(bar);
      if (season) season.place();
    }

    function setText(node, text) { if (node.textContent !== text) node.textContent = text; }

    function update() {
      var paused = isPaused();
      var now = Date.now();
      if (started && !paused && !isOpen(spinner)) watchedMs += Math.min(1000, now - tickedAt);
      tickedAt = now;
      if (started) {
        if (!seeking && target === null) position = backend.position() || position;
        setText(subtitle, cues.filter(function (c) { return position >= c.from && position < c.to; })
          .map(function (c) { return c.text; }).join('\n'));
        if (Date.now() - reportedAt > 10000) {
          reportedAt = Date.now();
          S.jf.report('progress', reportData());
          countTime();
        }
      }

      var visible = Date.now() < controlsUntil || paused || isOpen(menu);
      if (visible) {
        var total = duration();
        var at = target === null ? position : target;
        fill.style.width = knob.style.left = (total ? Math.min(100, at / total * 100) : 0) + '%';
        setText(elapsed, S.formatTime(at));
        setText(left, total ? '−' + S.formatTime(total - at) : '');
        setText(ends, total && !paused ? S.t('details.endsAt', { time: S.formatClock(new Date(Date.now() + total - at)) }) : '');
        setText(playButton, paused ? '▶ ' + S.t('details.play') : S.t('player.pause'));
        if (season) season.progress(total ? at / total * 100 : 0);
      }
      osd.classList.toggle('hidden', !visible);
      el.classList.toggle('controls', visible);
      el.classList.toggle('browsing', browsing());
      updateOffer(visible);
      if (isOpen(info) && Date.now() - infoAt > 3000) refreshInfo();
    }

    /* One that was turned down comes back only if the user leaves that part and returns to it. */
    function updateOffer(controls) {
      var at = target === null ? position : target;
      var found = null;
      if (started && !next) {
        offers.forEach(function (o) {
          if (!o.isNow(at)) o.refused = false;
          else if (!o.refused && !found) found = o;
        });
      }
      if (found !== offered) {
        offered = found;
        if (found) offer.textContent = found.label;
        offer.classList.toggle('hidden', !found);
      }
      if (offered && !controls && S.nav.current() !== offer) S.nav.focus(offer);
      else if (!offered && S.nav.current() === offer) S.nav.focus(bar);
    }

    function prepareSeason() {
      // An episode that was just left has to be saved first, for its bar to be right.
      saved.then(function () { return S.season.row(item, pickEpisode); }).then(function (row) {
        if (!row || !screen.alive) return;
        season = row;
        osd.appendChild(row.el);
        el.classList.add('with-season');
        if (isOpen(osd)) row.place();
      }).catch(function () { /* the controls work without it */ });
    }

    function pickEpisode(episode) {
      if (!episode) return S.nav.focus(bar); // it is already playing
      changeTo(episode, (episode.UserData && episode.UserData.PlaybackPositionTicks || 0) / 10000);
    }

    function changeTo(episode, startMs, aloneNow) {
      S.app.pop();
      open(episode, startMs, aloneNow);
    }

    function prepareOffers() {
      S.segments.find(item.Id).then(function (parts) {
        parts.forEach(function (part) {
          if (part.type === 'Outro') { outro = outro || part; return; }
          offers.push({
            label: S.t(part.type === 'Recap' ? 'player.skipRecap' : 'player.skipIntro'),
            isNow: function (at) { return at >= part.from && at < part.to - SKIP_MARGIN_MS; },
            act: function () {
              S.stats.add('skips');
              S.stats.add('skippedMs', Math.max(0, Math.round(part.to - position)));
              seekTo(part.to, 0);
              update();
            }
          });
        });
      }).catch(function () { /* nothing to skip */ });
      S.jf.episodeAfter(item).then(function (episode) {
        if (!episode) return;
        following = episode;
        offers.push({
          label: S.t('player.next', { title: (episode.IndexNumber ? episode.IndexNumber + '. ' : '') + episode.Name }),
          isNow: function (at) {
            var total = duration();
            return total > 0 && at >= (outro ? outro.from : total - Math.min(NEXT_MS, total * NEXT_SHARE));
          },
          act: function () { complete(); next = following; playNext(); }
        });
      }).catch(function () { /* asked again at the end */ });
    }

    function setPaused(paused) {
      if (!started) return;
      if (paused) backend.pause();
      else backend.play();
      showControls();
      S.jf.report('progress', reportData());
    }

    /* The timeline moves at once. The stream follows when the presses stop. */
    function seekBy(ms) {
      if (started) seekTo((target === null ? position : target) + ms, SEEK_DELAY_MS);
    }
    function seekTo(ms, delay) {
      var total = duration();
      target = Math.max(0, Math.min(total ? total - 2000 : Infinity, ms));
      clearTimeout(seekTimer);
      seekTimer = setTimeout(seek, delay);
    }
    function seek() {
      if (seeking) { seekTimer = setTimeout(seek, 100); return; }
      var to = target;
      var mine = {};
      var done = function () {
        if (seeking !== mine) return;
        seeking = null;
        position = to;
        if (target === to) target = null;
      };
      seeking = mine;
      backend.seek(to, done);
      setTimeout(done, 10000); // in case the player never answers
    }
    function endSeek() {
      clearTimeout(seekTimer);
      seeking = null;
      target = null;
    }

    function openMenu(button, heading, options, active, pick) {
      menuOpener = button;
      menu.classList.remove('hidden');
      S.ui.options(menu, heading, options, active, function (id) {
        closeMenu();
        if (id !== active) pick(id);
      });
    }
    function closeMenu() {
      menu.classList.add('hidden');
      showControls();
      S.nav.focus(menuOpener);
    }

    function openAudio() {
      if (!source) return;
      openMenu(audioButton, S.t('player.audio'), streams('Audio').map(function (s) {
        return { id: s.Index, label: s.DisplayTitle || s.Language || S.t('player.track', { number: s.Index }) };
      }), audioIndex, function (index) {
        audioIndex = index;
        restart({ forceTranscode: !backend.canSelectAudio });
      });
    }

    function openSubtitles() {
      if (!source) return;
      openMenu(textButton, S.t('player.subtitles'), [{ id: -1, label: S.t('player.off') }].concat(streams('Subtitle').map(function (s) {
        return { id: s.Index, label: s.DisplayTitle || s.Language || S.t('player.text', { number: s.Index }) };
      })), subtitleIndex, function (index) {
        var before = subtitleIndex >= 0 ? stream(subtitleIndex) : null;
        var after = index >= 0 ? stream(index) : null;
        subtitleIndex = index;
        var burned = (before && !before.IsTextSubtitleStream) || (after && !after.IsTextSubtitleStream);
        if (burned) restart({ forceTranscode: !!(after && !after.IsTextSubtitleStream) });
        else loadSubtitles();
      });
    }

    function toggleInfo() {
      if (!source) return;
      info.classList.toggle('hidden');
      if (isOpen(info)) refreshInfo();
    }
    function refreshInfo() {
      infoAt = Date.now();
      renderInfo();
      if (method !== 'Transcode') return;
      S.jf.transcoding().then(function (found) {
        server = found;
        if (screen.alive) renderInfo();
      }).catch(function () { /* the other lines are still right */ });
    }
    function renderInfo() {
      S.clear(info).appendChild(S.el('h3', { text: S.t('info.title') }));
      S.playInfo.rows({
        source: source, converting: method === 'Transcode', refused: convert, server: server,
        audio: stream(audioIndex), subtitle: subtitleIndex >= 0 ? stream(subtitleIndex) : null,
        tv: started && !seeking ? backend.now() : []
      }).forEach(function (row) {
        info.appendChild(S.el('div', { class: 'info-row' },
          [S.el('span', { class: 'info-label', text: row[0] }), S.el('span', { class: 'info-text', text: row[1] })]));
      });
    }

    function cancelNext() {
      clearInterval(countdown);
      countdown = null;
      next = null;
    }

    function playNext(aloneNow) {
      var episode = next;
      cancelNext();
      changeTo(episode, 0, aloneNow);
    }

    /* Stops with the position at the end, so that Jellyfin marks it as watched. */
    function complete() {
      endSeek();
      position = duration() || position;
      stopStream();
      cues = [];
      subtitle.textContent = '';
    }

    function finished() {
      complete();
      if (item.Type !== 'Episode') return S.app.pop();
      (following ? Promise.resolve(following) : S.jf.episodeAfter(item)).then(function (episode) {
        if (!screen.alive) return;
        if (!episode) return S.app.pop();
        next = episode;
        upNext.classList.remove('hidden');
        var aloneNow = touched ? 0 : (alone || 0) + 1;
        if (aloneNow >= ALONE_MAX) {
          upNext.textContent = S.t('player.stillThere', { title: episode.Name }) + '  (' + S.t('player.stillThereKeys') + ')';
          return;
        }
        var seconds = 10;
        var render = function () {
          upNext.textContent = S.t('player.nextIn', { seconds: seconds, title: episode.Name }) + '  (' + S.t('player.nextInKeys') + ')';
        };
        render();
        countdown = setInterval(function () {
          seconds -= 1;
          if (seconds <= 0) playNext(aloneNow);
          else render();
        }, 1000);
      }).catch(function () { if (screen.alive) S.app.pop(); });
    }

    screen.onKey = function (code) {
      var K = S.KEY;
      var back = code === K.BACK || code === K.ESC || code === K.BACKSPACE;
      touched = true;
      if (next) {
        if (code === K.ENTER) playNext();
        else if (back || code === K.STOP) S.app.pop();
        return;
      }
      if (isOpen(menu)) {
        if (back) closeMenu();
        else if (code === K.ENTER) S.nav.select();
        else if (code === K.UP || code === K.DOWN) S.nav.move(menu, code);
        return;
      }
      if (code === K.STOP) return S.app.pop();

      var shown = isOpen(osd);
      var onOffer = !!offered && (!shown || S.nav.current() === offer);
      var inSeason = browsing();
      if (code === K.ENTER && onOffer) return offered.act();
      if (back) {
        // Back closes one thing at a time, and leaves when nothing is in the way of the picture.
        if (inSeason) { S.nav.focus(playButton); showControls(); }
        else if (isOpen(info)) info.classList.add('hidden');
        else if (shown && started && !isPaused()) { controlsUntil = 0; update(); }
        else if (offered) { offered.refused = true; update(); }
        else S.app.pop();
        return;
      }

      var onBar = !shown || onOffer || S.nav.current() === bar;
      if (code === K.PLAY_PAUSE || (code === K.ENTER && onBar)) setPaused(!isPaused());
      else if (code === K.ENTER) S.nav.select();
      else if (code === K.PLAY) setPaused(false);
      else if (code === K.PAUSE) setPaused(true);
      else if (code === K.REW || (code === K.LEFT && onBar)) seekBy(-10000);
      else if (code === K.FF || (code === K.RIGHT && onBar)) seekBy(30000);
      else if (code === K.LEFT || code === K.RIGHT) S.nav.move(inSeason ? season.el : buttons, code);
      else if (code === K.UP) S.nav.focus(inSeason ? playButton : shown && onBar && offered ? offer : bar);
      else if (code === K.DOWN && shown && onBar) S.nav.focus(onOffer ? bar : playButton);
      else if (code === K.DOWN && season && !inSeason) season.focus();
      if (screen.alive) showControls(); // another episode may have been chosen
    };

    function visibility() {
      if (!started) return;
      if (document.hidden) {
        S.jf.report('progress', reportData()).then(S.preview.refresh);
        backend.suspend();
      } else backend.restore();
    }

    screen.onDestroy = function () {
      generation += 1;
      clearInterval(ticker);
      cancelNext();
      stopStream();
      saved.then(S.preview.refresh);
      backend.stop();
      document.removeEventListener('visibilitychange', visibility);
      document.body.classList.remove('playing');
    };

    title.textContent = item.Type === 'Episode'
      ? item.SeriesName + ' · ' + S.ui.episodeCode(item) + ' · ' + item.Name
      : item.Name;
    document.body.classList.add('playing');
    document.addEventListener('visibilitychange', visibility);
    S.app.push(screen);
    ticker = setInterval(update, 250);
    if (item.Type === 'Episode') {
      prepareOffers();
      prepareSeason();
    }
    start();
  }

  return {
    open: open,
    plays: function () { return plays; },
    /* Something was marked as watched, or put on the list, without being played. */
    marked: function () {
      plays += 1;
      S.preview.refresh();
    },
    last: function () { return last; },
    saved: function () { return saved; },
    parseVtt: parseVtt
  };
})();
