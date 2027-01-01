/*
 * The texts of the app, in the TV's language or the one chosen in the settings. They are written in
 * lang/*.json and get here through languages.js, which tools/build.js makes. What is missing in a
 * language is shown in English.
 */
'use strict';

S.i18n = (function () {
  var ALL = S.LANGUAGES; // { code: { name, texts } }
  var BASE = 'en';
  // What TVs call languages that have another code here, and what TMDB calls ours.
  var ALIASES = { no: 'nb', zh: 'zh-hans', 'zh-tw': 'zh-hant', 'zh-hk': 'zh-hant', 'zh-mo': 'zh-hant' };
  var TMDB = { 'zh-Hans': 'zh-CN', 'zh-Hant': 'zh-TW' };
  var code = BASE;
  var plurals = null;

  /* The language here that is closest to a tag such as "sv-SE", or null. */
  function closest(tag) {
    var wanted = String(tag || '').toLowerCase().replace(/_/g, '-');
    var base = wanted.split('-')[0];
    wanted = ALIASES[wanted] || ALIASES[base] || wanted;
    base = wanted.split('-')[0];
    function first(test) { return Object.keys(ALL).filter(function (c) { return test(c.toLowerCase()); })[0]; }
    return first(function (c) { return c === wanted; }) || first(function (c) { return c === base; }) ||
      first(function (c) { return c.split('-')[0] === base; }) || null;
  }

  function ofTv() { return closest(navigator.language) || BASE; }

  function use() {
    var chosen = S.storage.get('language');
    code = ALL[chosen] ? chosen : ofTv();
    // TVs before 2019 have no plural rules. Then one is told from several, which is right for most languages.
    try { plurals = new window.Intl.PluralRules(code); } catch (e) { plurals = null; }
    document.documentElement.lang = code;
  }

  function find(key, count) {
    var forms = [key];
    if (count !== undefined) forms = [key + '_' + (plurals ? plurals.select(count) : count === 1 ? 'one' : 'other'), key + '_other', key];
    var texts = [ALL[code].texts, ALL[BASE].texts];
    for (var i = 0; i < texts.length; i++) {
      for (var j = 0; j < forms.length; j++) if (texts[i][forms[j]]) return texts[i][forms[j]];
    }
    return key;
  }

  /* The text for a key, with {{name}} replaced by values.name. values.count chooses between singular and plural. */
  S.t = function (key, values) {
    return find(key, values && values.count).replace(/\{\{(\w+)\}\}/g, function (all, name) {
      return values && values[name] !== undefined ? String(values[name]) : all;
    });
  };

  use();
  return {
    code: function () { return code; },
    /* The same language, as Seerr and TMDB want it. */
    tmdb: function () { return TMDB[code] || code; },
    /* [{ id, label }] for the menu. The empty id follows the TV. */
    options: function () {
      return [{ id: '', label: S.t('settings.languageOfTv', { language: ALL[ofTv()].name }) }].concat(Object.keys(ALL).map(function (c) {
        return { id: c, label: ALL[c].name };
      }));
    },
    chosen: function () { return ALL[S.storage.get('language')] ? S.storage.get('language') : ''; },
    choose: function (id) {
      if (id) S.storage.set('language', id);
      else S.storage.remove('language');
      use();
    },
    name: function () { return ALL[code].name; },
    /* The country of the TV's language setting, such as "SE", or '' when it does not tell. */
    country: function () {
      var tag = String(navigator.language || '');
      var region = /[-_]([a-z]{2})(?:[-_]|$)/i.exec(tag);
      if (region) return region[1].toUpperCase();
      try { return new window.Intl.Locale(tag).maximize().region || ''; } catch (e) { return ''; }
    },
    countryName: function (country) {
      try { return new window.Intl.DisplayNames([code], { type: 'region' }).of(country); } catch (e) { return country; } // before 2022
    },
    number: function (value, decimals) {
      var digits = decimals || 0;
      return Number(value || 0).toLocaleString(code, { minimumFractionDigits: digits, maximumFractionDigits: digits });
    },
    dollars: function (value) {
      return Number(value).toLocaleString(code, { style: 'currency', currency: 'USD', minimumFractionDigits: 0, maximumFractionDigits: 0 });
    },
    date: function (date) { return date.toLocaleDateString(code, { day: 'numeric', month: 'long', year: 'numeric' }); }
  };
})();
