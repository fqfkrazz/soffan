/*
 * Sorting and filters for the lists from Seerr. The choices are remembered on the TV, separately
 * for each list and genre. A list without a type (trending, search) cannot be sorted by Seerr.
 */
'use strict';

S.filters = (function () {
  /* The names of the sortings are in the texts under "sort". text is the key of any other name. */
  var SORTS = [
    { id: 'popular', field: 'popularity.desc' },
    { id: 'soonest', field: 'date.asc', upcoming: true },
    { id: 'rating', field: 'vote_average.desc', votes: 200, released: true },
    { id: 'newest', field: 'date.desc', votes: 10, untilToday: true, released: true },
    { id: 'oldest', field: 'date.asc', votes: 10, released: true },
    { id: 'votes', field: 'vote_count.desc', released: true },
    { id: 'title', field: 'title.asc' }
  ];

  function decade(year) {
    return { id: String(year), text: 'filter.decade', values: { year: year }, from: year + '-01-01', to: (year + 9) + '-12-31' };
  }
  function atLeast(rating) { return { id: rating, text: 'filter.atLeast', values: { rating: rating } }; }
  function language(code) { return { id: code, text: 'language.' + code }; }
  var FILTERS = [
    { id: 'year', released: true, options: [
      { id: '', text: 'filter.all' },
      { id: 'recent', text: 'filter.recent', from: (new Date().getFullYear() - 1) + '-01-01' },
      decade(2020), decade(2010), decade(2000), decade(1990), decade(1980), decade(1970),
      { id: 'old', text: 'filter.before1970', to: '1969-12-31' }
    ] },
    { id: 'rating', released: true, options: [{ id: '', text: 'filter.all' }, atLeast('5'), atLeast('6'), atLeast('7'), atLeast('8')] },
    { id: 'language', options: [{ id: '', text: 'filter.all' }].concat(
      ['sv', 'en', 'da', 'no', 'fi', 'de', 'fr', 'es', 'it', 'ja', 'ko', 'hi'].map(language)) },
    { id: 'length', type: 'movie', options: [
      { id: '', text: 'filter.all' }, { id: 'short', text: 'filter.under90', min: 1, max: 89 },
      { id: 'medium', text: 'filter.between', min: 90, max: 120 }, { id: 'long', text: 'filter.over120', min: 121 }
    ] },
    { id: 'missing', text: 'filter.show', options: [{ id: '', text: 'filter.everything' }, { id: 'yes', text: 'filter.onlyMissing' }] }
  ];

  function byId(options, id) { return options.filter(function (o) { return o.id === id; })[0]; }

  function today() {
    var now = new Date();
    return now.getFullYear() + '-' + S.pad(now.getMonth() + 1) + '-' + S.pad(now.getDate());
  }

  /* Options ready for a menu. group is where their names are, for those without a text of their own. */
  function labelled(options, group) {
    return options.map(function (o) { return { id: o.id, label: S.t(o.text || group + '.' + o.id, o.values) }; });
  }

  /* The menus for a list: [{ id, label, options }], sorting first. */
  function menus(list) {
    if (list.menus) return list.menus; // a list that brings its own, see shelf.js
    if (!list.type) return [];
    function fits(x) {
      return (!x.released || !list.upcoming) && (!x.upcoming || list.upcoming) && (!x.type || x.type === list.type);
    }
    return [{ id: 'sort', label: S.t('filter.sorting'), options: labelled(SORTS.filter(fits), 'sort') }].concat(FILTERS.filter(fits).map(function (f) {
      return { id: f.id, label: S.t(f.text || 'filter.' + f.id), options: labelled(f.options) };
    }));
  }

  function standard(list, menu) { return menu.id === 'sort' ? list.sort || 'popular' : ''; }

  /* What is chosen in every menu of a list, { sort: 'popular', year: '', … }. */
  function chosen(list) {
    var saved = (S.storage.get('filters') || {})[list.key] || {};
    var result = {};
    menus(list).forEach(function (menu) {
      result[menu.id] = byId(menu.options, saved[menu.id]) ? saved[menu.id] : standard(list, menu);
    });
    return result;
  }

  function save(list, choices) {
    var all = S.storage.get('filters') || {};
    if (choices) all[list.key] = choices;
    else delete all[list.key];
    S.storage.set('filters', all);
  }

  /* The parameters Seerr wants. */
  function query(list) {
    var picked = chosen(list);
    var movie = list.type === 'movie';
    var sort = byId(SORTS, picked.sort);
    var year = byId(FILTERS[0].options, picked.year || '');
    var length = byId(FILTERS[3].options, picked.length || '');
    var from = list.upcoming ? today() : year.from;
    var to = year.to;
    if (sort.untilToday && (!to || to > today())) to = today();

    // A handful of votes says nothing, so ratings only count with enough of them.
    var votes = Math.max(sort.id === list.sort && list.votes || sort.votes || 0, picked.rating ? 50 : 0);
    var result = {
      sortBy: sort.field.replace('date.', movie ? 'primary_release_date.' : 'first_air_date.')
        .replace('title.', movie ? 'original_title.' : 'original_name.'),
      genre: list.genre,
      language: picked.language, // the language of the film itself, not of the texts
      voteAverageGte: picked.rating,
      voteCountGte: votes || '',
      withRuntimeGte: length.min,
      withRuntimeLte: length.max
    };
    result[movie ? 'primaryReleaseDateGte' : 'firstAirDateGte'] = from;
    result[movie ? 'primaryReleaseDateLte' : 'firstAirDateLte'] = to;
    return result;
  }

  return {
    menus: menus,
    labelled: labelled,
    chosen: chosen,
    query: query,
    pick: function (list, menuId, value) {
      var choices = chosen(list);
      choices[menuId] = value;
      save(list, choices);
    },
    reset: function (list) { save(list, null); },
    changed: function (list) {
      var picked = chosen(list);
      return menus(list).some(function (menu) { return picked[menu.id] !== standard(list, menu); });
    }
  };
})();
