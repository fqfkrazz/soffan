/* Turns what Jellyfin and the TV know about a playback into lines for the information box. */
'use strict';

S.playInfo = (function () {
  var CODECS = {
    h264: 'H.264', hevc: 'HEVC', av1: 'AV1', vp8: 'VP8', vp9: 'VP9', mpeg2video: 'MPEG-2', vc1: 'VC-1',
    aac: 'AAC', ac3: 'Dolby Digital', eac3: 'Dolby Digital Plus', truehd: 'Dolby TrueHD', dts: 'DTS',
    flac: 'FLAC', opus: 'Opus', vorbis: 'Vorbis', mp3: 'MP3'
  };
  var RANGES = {
    HDR10: 'HDR10', HDR10Plus: 'HDR10+', HLG: 'HLG', DOVI: 'Dolby Vision', DOVIWithHDR10: 'Dolby Vision/HDR10',
    DOVIWithHLG: 'Dolby Vision/HLG', DOVIWithSDR: 'Dolby Vision/SDR'
  };

  var number = S.i18n.number;
  function join(parts) { return parts.filter(Boolean).join(' · '); }
  function codec(name) { return name ? CODECS[String(name).toLowerCase()] || String(name).toUpperCase() : ''; }
  function size(width, height) { return width > 0 && height > 0 ? width + ' × ' + height : ''; }

  function rate(bits) {
    bits = Number(bits);
    if (!(bits > 0)) return '';
    return bits >= 1000000 ? number(bits / 1000000, 1) + ' Mbit/s' : Math.round(bits / 1000) + ' kbit/s';
  }

  function video(s) {
    var fps = s.RealFrameRate || s.AverageFrameRate;
    return join([codec(s.Codec) + (s.Profile ? ' ' + s.Profile : ''), size(s.Width, s.Height),
      fps ? S.t('info.framesPerSecond', { rate: number(fps, fps % 1 ? 3 : 0) }) : '', s.BitDepth ? S.t('info.bits', { bits: s.BitDepth }) : '',
      RANGES[s.VideoRangeType] || '', rate(s.BitRate)]);
  }
  function audio(s) {
    return join([s.DisplayTitle || codec(s.Codec), s.SampleRate ? number(s.SampleRate / 1000, s.SampleRate % 1000 ? 1 : 0) + ' kHz' : '',
      rate(s.BitRate)]);
  }

  function reason(state) {
    if (state.refused) return S.t('info.refused');
    var m = String(state.source.TranscodingUrl || '').match(/[?&]TranscodeReasons=([^&]*)/i);
    var names = m ? decodeURIComponent(m[1]).split(',').filter(Boolean) : [];
    // Jellyfin's own name is shown for a reason without a text here.
    return names.map(function (name) {
      var text = S.t('reason.' + name);
      return text === 'reason.' + name ? name : text;
    }).join(', ');
  }

  function converted(info) {
    return join([info.IsVideoDirect ? S.t('info.pictureUnchanged') : join([codec(info.VideoCodec), size(info.Width, info.Height)]),
      info.IsAudioDirect ? S.t('info.soundUnchanged') : codec(info.AudioCodec), rate(info.Bitrate)]);
  }

  /*
   * state: { source, converting, refused, audio, subtitle, server, tv }. server is Jellyfin's
   * TranscodingInfo and tv what the player reports. Gives [[label, text], …] without empty lines.
   */
  function rows(state) {
    var source = state.source;
    var picture = (source.MediaStreams || []).filter(function (s) { return s.Type === 'Video'; })[0];
    return [
      [S.t('info.playback'), S.t(state.converting ? 'info.converting' : 'info.original')],
      [S.t('info.reason'), state.converting ? reason(state) : ''],
      [S.t('info.convertedTo'), state.converting && state.server ? converted(state.server) : ''],
      [S.t('info.file'), join([String(source.Container || '').toUpperCase(), source.Size ? number(source.Size / 1e9, 1) + ' GB' : '', rate(source.Bitrate)])],
      [S.t('info.picture'), picture ? video(picture) : ''],
      [S.t('info.sound'), state.audio ? audio(state.audio) : ''],
      [S.t('info.subtitle'), state.subtitle ? state.subtitle.DisplayTitle || state.subtitle.Language || S.t('info.subtitleOn') : S.t('player.off')]
    ].concat((state.tv || []).map(function (t) {
      return t.type === 'VIDEO'
        ? [S.t('info.tvShows'), join([codec(t.codec), size(t.width, t.height), rate(t.rate)])]
        : [S.t('info.tvPlays'), join([codec(t.codec), t.channels > 0 ? S.t('info.channels', { count: t.channels }) : '', rate(t.rate)])];
    })).filter(function (row) { return row[1]; });
  }

  return { rows: rows };
})();
