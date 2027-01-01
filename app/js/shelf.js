/* Sorting and filters for the libraries in Jellyfin. What is chosen is kept by filters.js. */
'use strict';

S.shelf = (function () {
  /* The names are in the texts under "sort", except for those with a text. */
  var SORTS = [
    { id: 'name', by: 'SortName', order: 'Ascending' },
    { id: 'added', by: 'DateCreated', seriesBy: 'DateLastContentAdded', order: 'Descending' },
    { id: 'rating', by: 'CommunityRating', order: 'Descending' },
    { id: 'year', text: 'sort.newest', by: 'PremiereDate', order: 'Descending' },
    { id: 'short', by: 'Runtime', order: 'Ascending', films: true },
    { id: 'long', by: 'Runtime', order: 'Descending', films: true }
  ];
  var SHOW = [
    { id: '', text: 'filter.everything' },
    { id: 'unseen', query: { isPlayed: false } },
    { id: 'started', query: { filters: 'IsResumable' }, films: true },
    { id: 'seen', query: { isPlayed: true } },
    { id: 'mine', text: 'home.myList', query: { isFavorite: true } }
  ];

  function pick(options, id) { return options.filter(function (o) { return o.id === id; })[0]; }

  /* Gives a promise of a library as a list for filters.js. The genres come from Jellyfin. */
  function of(view) {
    var films = view.CollectionType === 'movies';
    function fits(option) { return films || !option.films; }
    return S.jf.genres(view.Id).catch(function () { return []; }).then(function (genres) {
      var menus = [
        { id: 'sort', label: S.t('filter.sorting'), options: S.filters.labelled(SORTS.filter(fits), 'sort') },
        { id: 'show', label: S.t('filter.show'), options: S.filters.labelled(SHOW.filter(fits), 'filter') }
      ];
      if (genres.length) {
        menus.push({ id: 'genre', label: S.t('filter.genre'), options: [{ id: '', label: S.t('filter.all') }].concat(genres.map(function (genre) {
          return { id: genre.Id, label: genre.Name };
        })) });
      }
      return { key: 'library-' + view.Id, sort: 'name', series: view.CollectionType === 'tvshows', menus: menus };
    });
  }

  /* The parameters Jellyfin wants. */
  function query(list) {
    var chosen = S.filters.chosen(list);
    var sort = pick(SORTS, chosen.sort);
    return Object.assign({
      sortBy: list.series && sort.seriesBy || sort.by, sortOrder: sort.order, genreIds: chosen.genre
    }, pick(SHOW, chosen.show).query);
  }

  return { of: of, query: query };
})();
