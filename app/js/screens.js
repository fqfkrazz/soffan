/* The screens: sign in, home, library, search, requests, details and settings. */
'use strict';

S.screens = (function () {
  var el = S.el;
  var ui = S.ui;

  function goHome() {
    S.network.stop();
    S.app.reset(home());
    S.background.start();
  }

  function busy(button, promise) {
    if (button.classList.contains('busy')) return;
    button.classList.add('busy');
    promise().catch(S.app.fail).then(function () { button.classList.remove('busy'); });
  }

  /* For a page whose content did not come: says why, and stops waiting for it. */
  function failed(screen) {
    return function (error) {
      ui.came(screen, true);
      S.app.fail(error);
    };
  }

  /* ---------- sign in ---------- */

  /* Runs a step that may throw at once, for example on an address that makes no sense. */
  function attempt(step) { return new Promise(function (resolve) { resolve(step()); }); }

  /*
   * A server address that the search on the network can fill in. The user always sees the address
   * before signing in, and picks it when there are several.
   */
  function serverField(label, storageKey) {
    var field = ui.input(label, 'url', S.storage.get(storageKey));
    var choices = el('div');
    var servers = [];
    var filled = null; // what the search wrote

    function addChoice(server) {
      choices.appendChild(ui.button(server.address + ' · ' + server.name, function () {
        filled = null;
        field.input.value = server.address;
      }));
    }
    return {
      nodes: [field, choices],
      input: field.input,
      url: function () {
        var value = S.normalizeServerUrl(field.input.value);
        S.storage.set(storageKey, value);
        return value;
      },
      offer: function (server) {
        servers.push(server);
        var typing = document.activeElement === field.input;
        if (servers.length === 1) {
          if (!field.input.value && !typing) field.input.value = filled = server.address;
          else if (field.input.value.replace(/^http:\/\//, '') !== server.address) addChoice(server);
          return;
        }
        if (servers.length === 2) {
          S.clear(choices).appendChild(el('p', { class: 'note', text: S.t('network.several') }));
          addChoice(servers[0]);
        }
        addChoice(server);
        if (filled && field.input.value === filled && !typing) field.input.value = '';
        filled = null;
      },
      forget: function () {
        servers = [];
        S.clear(choices);
      }
    };
  }

  /*
   * Looks for servers of a kind, 'jellyfin' or 'seerr', and fills in the field. Gives the parts to show.
   * ready() is called when every address has been asked and something was found. Before that the first
   * to answer could be a server that only pretends, so nothing should point to signing in.
   */
  function networkSearch(screen, kind, field, ready) {
    var name = kind === 'seerr' ? 'Seerr' : 'Jellyfin';
    var status = el('p', { class: 'note' });
    var round = 0;

    function run(again) {
      var mine = ++round;
      var found = false;
      function active() { return screen.alive !== false && mine === round; }
      // A Mac asks the user first, and nothing answers until that is done. The window then gets the focus back.
      function retry() {
        window.removeEventListener('focus', retry);
        if (active()) run(true);
      }
      field.forget();
      status.textContent = S.t('network.looking', { name: name });
      return S.network.find(function (server) {
        if (!active() || server.kind !== kind) return;
        found = true;
        field.offer(server);
      }, again).then(function () {
        if (!active()) return;
        status.textContent = S.t(found ? 'network.found' : 'network.notFound', { name: name });
        if (!found && S.host.device === 'Mac') window.addEventListener('focus', retry);
        // Unless the user is already busy with something else.
        // With several servers the field is empty, and choosing one comes first.
        if (found && field.input.value && !screen.touched && S.app.top() === screen) ready();
      }).catch(function (error) {
        if (active()) status.textContent = error.message;
      });
    }
    var again = ui.button(S.t('network.again'), function () { busy(again, function () { return run(true); }); });
    run(false);
    return { status: status, again: again };
  }

  /* Shows and changes the language of the app. done() builds the screen again in the new one. */
  function languageButton(done) {
    return ui.button(S.t('settings.language') + ': ' + S.i18n.name(), function () {
      ui.choose(S.t('settings.language'), S.i18n.options(), S.i18n.chosen(), function (id) {
        S.i18n.choose(id);
        done();
      });
    });
  }

  function backgroundButton() {
    function label() {
      return S.t('settings.background') + ': ' + S.background.options().filter(function (o) { return o.id === S.background.chosen(); })[0].label;
    }
    var button = ui.button(label(), function () { S.app.push(S.wallpaper.screen()); });
    button.onReturn = function () { button.textContent = label(); };
    return button;
  }

  /* Seerr comes on a screen of its own after this one, see seerrSetup. */
  function setup() {
    var screen = ui.screen('form');
    var timer = null;
    var server = serverField(S.t('signIn.jellyfinAddress'), 'lastJellyfinUrl');
    var user = ui.input(S.t('signIn.user'));
    var password = ui.input(S.t('signIn.password'), 'password');
    var code = el('div', { class: 'code' });

    function done() {
      clearInterval(timer);
      if (!screen.alive) return null;
      // A session left behind by somebody else must not be used by the one who signs in now.
      return (S.seerr.session() ? S.seerr.signOut() : Promise.resolve()).then(function () { S.app.reset(seerrSetup(true)); });
    }

    var quick = ui.button(S.t('signIn.quickConnect'), function () {
      busy(quick, function () {
        return attempt(server.url).then(function (base) {
          return S.jf.quickConnectStart(base).then(function (start) {
            code.textContent = S.t('signIn.code', { code: start.Code });
            clearInterval(timer);
            var checking = false;
            var attempts = 0;
            timer = setInterval(function () {
              if (checking) return;
              checking = true;
              attempts += 1;
              S.jf.quickConnectCheck(base, start.Secret).then(function (state) {
                if (state.Authenticated) {
                  clearInterval(timer);
                  return S.jf.quickConnectFinish(base, start.Secret).then(done);
                }
                if (attempts >= 100) throw new Error(S.t('signIn.codeExpired'));
                return null;
              }).catch(function (error) {
                clearInterval(timer);
                code.textContent = '';
                S.app.fail(error);
              }).then(function () { checking = false; });
            }, 3000);
          });
        });
      });
    }, 'primary');

    var login = ui.button(S.t('signIn.withPassword'), function () {
      busy(login, function () {
        return attempt(server.url).then(function (base) {
          return S.jf.signIn(base, user.input.value.trim(), password.input.value);
        }).then(function () {
          password.input.value = '';
          return done();
        });
      });
    });

    var search = networkSearch(screen, 'jellyfin', server, function () { S.nav.focus(quick); });
    [el('h1', { text: 'Soffan' }), search.status].concat(server.nodes, [
      el('p', { text: S.t('signIn.intro') }),
      quick, code, user, password, login, search.again, languageButton(function () { S.app.reset(setup()); })
    ]).forEach(function (n) { screen.body.appendChild(n); });
    screen.onDestroy = function () { clearInterval(timer); };
    return screen;
  }

  /*
   * Connecting gives the server access to the user's Jellyfin account. So it is always the user who does it,
   * with the address in view, also right after signing in to Jellyfin.
   */
  function seerrSetup(firstRun) {
    var screen = ui.screen('form');
    var server = serverField(S.t('signIn.seerrAddress'), 'lastSeerrUrl');
    var user = ui.input(S.t('signIn.user'), 'text', S.jf.session().userName);
    var password = ui.input(S.t('signIn.password'), 'password');

    function leave() {
      if (firstRun) goHome();
      else S.app.pop();
    }
    function connectWith(button, signIn) {
      busy(button, function () {
        return attempt(server.url).then(signIn).then(function () {
          password.input.value = '';
          S.app.toast(S.t('seerr.connected'));
          goHome();
        });
      });
    }
    var connect = ui.button(S.t('seerr.connect'), function () { connectWith(connect, S.seerr.signInWithJellyfin); }, 'primary');
    var login = ui.button(S.t('seerr.connectPassword'), function () {
      connectWith(login, function (base) { return S.seerr.signIn(base, user.input.value.trim(), password.input.value); });
    });

    var search = networkSearch(screen, 'seerr', server, function () { S.nav.focus(connect); });
    [el('h1', { text: S.t('seerr.connect') }),
      el('p', { text: S.t('seerr.intro') }),
      search.status
    ].concat(server.nodes, [
      connect, ui.button(S.t('seerr.skip'), leave),
      el('p', { class: 'note', text: S.t('seerr.passwordInstead') }),
      user, password, login, search.again
    ]).forEach(function (n) { screen.body.appendChild(n); });
    screen.onDestroy = S.network.stop;
    return screen;
  }

  /* Out of both servers, so that nothing is left for the next one who signs in. */
  function signOut() {
    S.background.stop();
    return S.seerr.signOut().then(S.jf.signOut).then(function () {
      S.preview.clear();
      S.app.reset(setup());
    });
  }

  /* ---------- top menu ---------- */

  /* The buttons in the order they have from the start, see order.js. */
  function menuItems(views) {
    var items = [{ id: 'search', label: S.t('menu.search'), open: search }];
    if (S.seerr.session()) items.push({ id: 'discover', label: S.t('menu.discover'), open: discover });
    views.forEach(function (view) {
      items.push({ id: 'library.' + view.Id, label: view.Name, open: function () { return library(view); } });
    });
    if (S.seerr.session()) items.push({ id: 'requests', label: S.t('menu.requests'), open: requests });
    items.push({ id: 'settings', label: S.t('menu.settings'), open: settings });
    return items;
  }

  function topMenu(screen, views) {
    var bar = el('nav', { class: 'topbar scroll-x' });
    S.order.sorted('menu', menuItems(views)).forEach(function (item) {
      bar.appendChild(ui.button(item.label, function () { S.app.push(item.open()); }, 'nav-item'));
    });
    screen.el.insertBefore(ui.arrive(bar), screen.body);
    screen.el.appendChild(ui.live(el('div', { class: 'clock' }), function () { return S.formatClock(new Date()); }));
  }

  /* ---------- home ---------- */

  /* The rows in the order they have from the start: those from Jellyfin have load, and those from Seerr have list. */
  function homeRows(views) {
    var seerr = S.seerr.session();
    var rows = [
      { id: 'resume', label: S.t('home.resume'), load: S.jf.resume },
      { id: 'nextUp', label: S.t('home.nextUp'), load: S.jf.nextUp }
    ];
    if (seerr) rows.push({ id: 'arrived', label: S.t('home.arrived'), load: arrivedWishes });
    rows.push({ id: 'myList', label: S.t('home.myList'), load: S.jf.favorites });
    views.forEach(function (view) {
      rows.push({ id: 'latest.' + view.Id, label: S.t('home.latest', { library: view.Name }), load: function () { return S.jf.latest(view.Id); } });
    });
    if (seerr) {
      ['trending', 'popularMovies', 'popularTv', 'upcomingMovies'].forEach(function (name) {
        rows.push({ id: name, label: S.seerr.titleOf(S.seerr.LISTS[name]), list: S.seerr.LISTS[name] });
      });
    }
    return rows;
  }

  function home() {
    var screen = ui.screen('with-bar');
    var arranged = S.order.changes();
    var placed = {};
    var views = S.jf.views();
    var plays = S.player.plays();
    var stale = false;
    var reloads = [];
    S.preview.refresh();

    function ownRow(title, load) {
      var row = ui.row(screen, title, load(), ui.jellyfinCard);
      reloads.push(function () { row.load(load()); });
      return row;
    }

    /* What is started and watched changes when something is played, here or on another device. */
    function refresh() {
      if (arranged !== S.order.changes()) return goHome();
      if (!stale && plays === S.player.plays()) return;
      stale = false;
      plays = S.player.plays();
      S.player.saved().then(function () {
        if (screen.alive) reloads.forEach(function (reload) { reload(); });
      });
    }
    function visibility() {
      if (document.hidden) return;
      stale = true;
      if (S.app.top() === screen) refresh();
    }
    screen.onShow = refresh;
    screen.onDestroy = function () { document.removeEventListener('visibilitychange', visibility); };
    document.addEventListener('visibilitychange', visibility);

    /* Adds the rows that are not there yet, each before the one that comes after it. */
    function place(known) {
      var rows = S.order.sorted('home', homeRows(known));
      rows.forEach(function (entry, i) {
        if (placed[entry.id]) return;
        var row = placed[entry.id] = entry.list ? listRow(screen, entry.list) : ownRow(entry.label, entry.load);
        var next = rows.slice(i + 1).filter(function (later) { return placed[later.id]; })[0];
        if (next) screen.body.insertBefore(row, placed[next.id]);
      });
    }
    ui.expect(screen);
    place([]); // the libraries are not known until Jellyfin has answered

    views.then(function (list) {
      if (!screen.alive) return;
      topMenu(screen, list);
      place(list);
      ui.came(screen, false); // the menu, but still no titles
      S.app.ensureFocus(screen);
    }).catch(function (error) {
      if (!screen.alive) return;
      if (error.status === 401) return signOut();
      ui.came(screen, false);
      topMenu(screen, []);
      S.app.ensureFocus(screen);
      S.app.fail(error);
    });
    return screen;
  }

  /* What the user has asked for and that has arrived, until they start watching it. */
  function arrivedWishes() {
    return S.seerr.arrived().then(S.jf.byIds).then(function (items) {
      return items.filter(function (item) { return !ui.watched(item) && !(item.UserData && item.UserData.PlaybackPositionTicks); });
    });
  }

  /* ---------- grids that load more as the focus gets near the end ---------- */

  var AHEAD = 24; // cards kept ready past the focused one

  /*
   * next() gives a promise of { cards, last } for the following part. emptyText() gives what to say when
   * there is nothing. toolbar is an optional element above the grid. screen.reload() starts over from an
   * empty grid.
   */
  function endlessGrid(title, emptyText, next, toolbar) {
    var screen = ui.screen();
    var grid = el('div', { class: 'grid' });
    screen.body.appendChild(el('h1', { text: title }));
    if (toolbar) screen.body.appendChild(toolbar);
    screen.body.appendChild(grid);
    screen.main = grid;
    var loading = false;
    var done = false;
    var round = 0; // answers from before a reload are dropped

    function more() {
      if (loading || done) return;
      loading = true;
      var mine = round;
      if (!grid.children.length) ui.expect(screen);
      next().then(function (part) {
        if (!screen.alive || mine !== round) return;
        loading = false;
        done = part.last;
        if (!grid.children.length) ui.arrive(grid);
        part.cards.forEach(function (data) {
          var card = ui.card(data);
          var index = grid.children.length;
          var prepare = card.onFocused;
          card.onFocused = function () {
            if (prepare) prepare();
            if (index > grid.children.length - AHEAD) more();
          };
          grid.appendChild(card);
        });
        if (done && !grid.children.length) grid.appendChild(el('div', { class: 'note', text: emptyText() }));
        S.app.ensureFocus(screen);
        if (grid.children.length < AHEAD) more();
        ui.came(screen, grid.children.length > 0);
      }).catch(function (error) {
        if (!screen.alive || mine !== round) return;
        loading = false;
        ui.came(screen, true);
        S.app.fail(error);
      });
    }
    // A finger moves the page without moving the focus.
    if (S.host.touch) {
      screen.body.addEventListener('scroll', function () {
        if (screen.body.scrollHeight - screen.body.scrollTop < 3 * screen.body.clientHeight) more();
      });
    }
    screen.reload = function () {
      round += 1;
      loading = false;
      done = false;
      screen.filled = false;
      screen.awaited = 0;
      S.clear(grid);
      more();
    };
    more();
    return screen;
  }

  /*
   * One button per menu of a list, showing what is chosen. They stay in place when something changes.
   * changed() is called when the list has to be read again.
   */
  function filterButtons(toolbar, list, changed) {
    var labels = [];
    function update() {
      labels.forEach(function (label) { label(); });
    }
    function add(button, label) {
      labels.push(label);
      toolbar.appendChild(button);
    }
    S.filters.menus(list).forEach(function (menu) {
      var button = ui.button('', function () {
        ui.choose(menu.label, menu.options, S.filters.chosen(list)[menu.id], function (id) {
          S.filters.pick(list, menu.id, id);
          update();
          changed();
        });
      }, 'tab');
      add(button, function () {
        var active = S.filters.chosen(list)[menu.id];
        var option = menu.options.filter(function (o) { return o.id === active; })[0];
        button.textContent = menu.label + ': ' + option.label;
        button.classList.toggle('set', menu.id !== 'sort' && active !== '');
      });
    });
    var reset = ui.button(S.t('filter.reset'), function () {
      S.filters.reset(list);
      update();
      changed();
      S.nav.first(toolbar); // this button is hidden now
    }, 'tab');
    add(reset, function () { reset.classList.toggle('hidden', !S.filters.changed(list)); });
    update();
  }

  function library(view) {
    var at = null; // how far the library is read
    var list = null;
    function restart() { at = { loaded: 0 }; }
    restart();

    var toolbar = el('div', { class: 'tabs scroll-x' });
    var ready = S.shelf.of(view).then(function (found) {
      list = found;
      var button = ui.button(S.t('library.surprise'), function () {
        busy(button, function () {
          return S.jf.surprise(view.Id, S.shelf.query(list)).then(function (item) {
            if (item) S.screens.item(item.Id, S.jf.backdropUrl(item));
            else S.app.toast(S.t('library.nothingLeft'));
          });
        });
      }, 'tab');
      toolbar.appendChild(button);
      filterButtons(toolbar, list, function () {
        restart();
        screen.reload();
      });
    });

    var screen = endlessGrid(view.Name, function () {
      return S.t(S.filters.changed(list) ? 'list.noMatch' : 'library.empty');
    }, function () {
      var mine = at;
      return ready.then(function () { return S.jf.library(view.Id, S.shelf.query(list), mine.loaded, 60); }).then(function (result) {
        mine.loaded += result.Items.length;
        return {
          cards: result.Items.map(ui.jellyfinCard),
          last: !result.Items.length || mine.loaded >= result.TotalRecordCount
        };
      });
    }, toolbar);
    return screen;
  }

  /* ---------- discover: Seerr's lists and genres ---------- */

  function browse(list) {
    var at = null; // how far the list is read
    function restart() { at = { page: 0, seen: {} }; }
    restart();

    var toolbar = el('div', { class: 'tabs scroll-x' });
    var screen = endlessGrid(S.seerr.titleOf(list), function () { return S.t(list.type ? 'list.noMatch' : 'list.noHits'); }, function () {
      var mine = at;
      return S.seerr.page(list, mine.page + 1).then(function (result) {
        mine.page += 1;
        var fresh = result.items.filter(function (media) {
          var id = media.mediaType + media.id;
          if (mine.seen[id]) return false; // a title can move between pages while the user scrolls
          mine.seen[id] = true;
          return true;
        });
        return { cards: fresh.map(ui.seerrCard), last: result.last };
      });
    }, list.type ? toolbar : null);

    if (list.type) {
      filterButtons(toolbar, list, function () {
        restart();
        screen.reload();
      });
    }
    return screen;
  }

  function listRow(screen, list) {
    var first = S.seerr.page(list, 1).then(function (result) { return result.items; });
    return ui.row(screen, S.seerr.titleOf(list), first, ui.seerrCard, function () { S.app.push(browse(list)); });
  }

  /* The genres opened most often come first. The order is updated the next time the screen opens. */
  function byUse(lists) {
    var uses = S.storage.get('genreUse') || {};
    return lists.map(function (list, place) {
      return { list: list, uses: uses[list.key] || 0, place: place };
    }).sort(function (a, b) {
      return b.uses - a.uses || a.place - b.place;
    }).map(function (x) { return x.list; });
  }
  function countUse(list) {
    var uses = S.storage.get('genreUse') || {};
    uses[list.key] = (uses[list.key] || 0) + 1;
    S.storage.set('genreUse', uses);
  }

  function genreRow(screen, title, mediaType) {
    var track = el('div', { class: 'tabs scroll-x' });
    var row = el('section', { class: 'row hidden' }, [el('h2', { text: title }), track]);
    screen.main.appendChild(row);
    ui.expect(screen);
    S.seerr.genres(mediaType).then(function (genres) {
      if (!screen.alive) return;
      byUse(genres.map(function (genre) {
        var list = S.seerr.genreList(mediaType, genre);
        list.name = genre.name;
        return list;
      })).forEach(function (list) {
        track.appendChild(ui.button(list.name, function () {
          countUse(list);
          S.app.push(browse(list));
        }, 'tab'));
      });
      ui.arrive(row).classList.toggle('hidden', !genres.length);
      ui.came(screen, genres.length > 0);
      S.app.ensureFocus(screen);
    }).catch(function (error) {
      ui.came(screen, false);
      S.app.fail(error);
    });
  }

  function discover() {
    var screen = ui.screen();
    var lists = S.seerr.LISTS;
    var field = ui.input(S.t('search.everything'), 'search');
    field.onSubmit = function () {
      var term = field.input.value.trim();
      if (term) S.app.push(browse(S.seerr.searchList(term)));
    };
    screen.main = el('div');
    [el('h1', { text: S.t('menu.discover') }), field, screen.main].forEach(function (n) { screen.body.appendChild(n); });
    genreRow(screen, S.t('list.movieGenres'), 'movie');
    genreRow(screen, S.t('list.seriesGenres'), 'tv');
    Object.keys(lists).forEach(function (name) { screen.main.appendChild(listRow(screen, lists[name])); });
    return screen;
  }

  /* ---------- search both sources ---------- */

  function search() {
    var screen = ui.screen();
    var field = ui.input(S.t('search.field'), 'search');
    var results = el('div');
    screen.body.appendChild(field);
    screen.body.appendChild(results);
    var last = '';
    var scope = null; // what the rows take for their screen

    function run() {
      var term = field.input.value.trim();
      if (!term || term === last) return;
      last = term;
      if (S.game.isWord(term)) setTimeout(S.game.open, 0); // when the field has let go of the focus
      if (scope) ui.stopWaiting(scope);
      S.clear(results);
      var mine = scope = { body: results, el: screen.el, alive: true };
      var current = function () { return screen.alive && term === last; };
      var found = S.jf.search(term);
      var wrap = function (promise) {
        return promise.then(function (x) { mine.alive = current(); return x; });
      };
      ui.row(mine, S.t('search.inLibrary'), wrap(found), ui.jellyfinCard);
      if (S.seerr.session()) {
        var others = Promise.all([S.seerr.search(term), found.catch(function () { return []; })]).then(function (r) {
          var owned = {};
          r[1].forEach(function (item) {
            var id = item.ProviderIds && item.ProviderIds.Tmdb;
            if (id) owned[(item.Type === 'Series' ? 'tv' : 'movie') + id] = true;
          });
          return r[0].filter(function (m) { return !owned[m.mediaType + m.id]; });
        });
        ui.row(mine, S.t('search.canRequest'), wrap(others), ui.seerrCard);
      }
    }
    field.input.addEventListener('blur', run);
    screen.submit = run;
    return screen;
  }

  /* ---------- my requests ---------- */

  function requests() {
    var screen = ui.screen();
    var grid = el('div', { class: 'grid' });
    screen.body.appendChild(el('h1', { text: S.t('menu.requests') }));
    screen.body.appendChild(grid);
    var states = { 1: 'waiting', 2: 'approved', 3: 'declined', 4: 'failed', 5: 'completed' };

    function load() {
      S.seerr.myRequests().then(function (list) {
        return Promise.all(list.map(function (request) {
          return S.seerr.details(request.media.mediaType, request.media.tmdbId).then(function (details) {
            details.mediaType = request.media.mediaType;
            var card = ui.seerrCard(details);
            var available = details.mediaInfo && details.mediaInfo.status === S.seerr.MEDIA.AVAILABLE;
            card.badge = available ? S.t('media.available') : states[request.status] ? S.t('request.' + states[request.status]) : '';
            return card;
          }).catch(function () { return null; });
        }));
      }).then(function (cards) {
        if (!screen.alive) return;
        ui.came(screen, true);
        ui.arrive(S.clear(grid));
        cards.filter(Boolean).forEach(function (card) { grid.appendChild(ui.card(card)); });
        if (!grid.children.length) grid.appendChild(el('div', { class: 'note', text: S.t('request.none') }));
        S.app.ensureFocus(screen);
      }).catch(failed(screen));
    }
    ui.expect(screen);
    load();
    return screen;
  }

  /* ---------- details for something in Jellyfin ---------- */

  function detailLayout(screen, info) {
    S.app.setPicture(screen, info.backdrop);
    if (!screen.arrived) ui.arrive(screen.body);
    screen.arrived = true;
    var watched = el('div', { class: 'watched hidden' });
    var actions = el('div', { class: 'actions' });
    var below = el('div');
    var meta = el('div', { class: 'meta' }, [el('span', { text: info.meta })]);
    [el('h1', { text: info.title }), info.tagline && el('p', { class: 'tagline', text: info.tagline }), meta,
      el('p', { class: 'overview', text: info.overview || '' }), watched, actions, below
    ].filter(Boolean).forEach(function (n) { screen.body.appendChild(n); });
    return { meta: meta, watched: watched, actions: actions, below: below };
  }

  /* A bar and a few words about how much of the title has been watched. */
  function watchedLine(item, line) {
    var data = item.UserData || {};
    var text = '';
    if (item.Type === 'Series') {
      var all = item.RecursiveItemCount || 0;
      var seen = all - (data.UnplayedItemCount || 0);
      if (seen > 0) text = S.t('details.episodesSeen', { seen: seen, count: all });
    } else text = ui.timeLeft(item) || (data.Played ? S.t('details.seen') : '');
    if (!text) return;
    var bar = el('div', { class: 'watched-bar' });
    ui.setProgress(bar, ui.watched(item));
    line.appendChild(bar);
    line.appendChild(el('span', { text: text }));
    line.classList.remove('hidden');
  }

  /* When a film would end if it was started now. */
  function endsAt(item) {
    var left = ((item.RunTimeTicks || 0) - (item.UserData && item.UserData.PlaybackPositionTicks || 0)) / 10000;
    return '  ·  ' + S.t('details.endsAt', { time: S.formatClock(new Date(Date.now() + left)) });
  }

  /* Buttons that remember something in Jellyfin: the user's own list, and what has been watched. */
  function markButtons(item, actions, render) {
    function add(kind, label, save) {
      var button = ui.button(label, function () {
        busy(button, function () {
          return save().then(function () {
            S.player.marked();
            render(kind);
          });
        });
      });
      button.kind = kind;
      actions.appendChild(button);
    }
    var mine = !!(item.UserData && item.UserData.IsFavorite);
    var seen = ui.isWatched(item);
    if (item.Type !== 'Episode') {
      add('list', mine ? '✓ ' + S.t('details.inList') : '+ ' + S.t('details.addToList'), function () { return S.jf.setFavorite(item.Id, !mine); });
    }
    // Not for a whole series: one press too many would forget what has been watched of it.
    if (item.Type !== 'Series') {
      add('seen', S.t(seen ? 'details.markUnseen' : 'details.markSeen'), function () { return S.jf.setPlayed(item.Id, !seen); });
    }
  }

  function play(item, fromStart) {
    var ticks = item.UserData && item.UserData.PlaybackPositionTicks;
    S.player.open(item, fromStart || !ticks ? 0 : ticks / 10000);
  }

  /* picture is the one behind it, when that is known already. */
  function itemScreen(id, picture) {
    var screen = ui.screen();
    var plays = S.player.plays();
    screen.picture = picture || null;

    /* kind is given when one of the buttons that mark something was used. The focus then stays on that button. */
    function render(kind) {
      S.jf.item(id).then(function (item) {
        if (!screen.alive) return;
        if (kind) screen.episodeId = null; // do not go back to the episode watched last
        ui.came(screen, true);
        S.clear(screen.body);
        var rated = item.Type === 'Movie' || item.Type === 'Series'; // by others than Jellyfin too, so the ratings have a line of their own
        var about = screen.about = screen.about || S.extras.about(item);
        var meta = [years(item),
          item.Type !== 'Series' && ui.fullLength(item),
          !rated && item.CommunityRating ? '★ ' + item.CommunityRating.toFixed(1) : '',
          (item.Genres || []).slice(0, 3).join(', ')].filter(Boolean).join('  ·  ');
        var parts = detailLayout(screen, {
          title: item.Type === 'Episode' ? item.SeriesName + ': ' + item.Name : item.Name,
          tagline: item.Type === 'Movie' && (item.Taglines || [])[0],
          meta: meta, overview: item.Overview, backdrop: S.jf.backdropUrl(item)
        });
        if (rated) screen.body.insertBefore(S.extras.ratings(item, about), parts.meta.nextSibling);
        watchedLine(item, parts.watched);
        if (item.Type !== 'Series' && item.RunTimeTicks) parts.meta.appendChild(ui.live(el('span'), function () { return endsAt(item); }));

        if (item.Type === 'Series') series(screen, item, about, parts, render);
        else {
          var ticks = item.UserData && item.UserData.PlaybackPositionTicks;
          parts.actions.appendChild(ui.button('▶ ' + (ticks ? S.t('details.resumeFrom', { time: S.formatTime(ticks / 10000) }) : S.t('details.play')),
            function () { play(item); }, 'primary'));
          if (ticks) parts.actions.appendChild(ui.button(S.t('details.fromStart'), function () { play(item, true); }));
          if (item.Type === 'Episode') {
            parts.actions.appendChild(ui.button(S.t('details.showSeries'), function () { S.screens.item(item.SeriesId); }));
          }
          markButtons(item, parts.actions, render);
          parts.below.appendChild(S.extras.facts(item, about));
          S.app.ensureFocus(screen);
          if (rated) S.extras.similar(screen, about);
        }
        if (kind && S.app.top() === screen) {
          S.nav.focus([].filter.call(parts.actions.children, function (button) { return button.kind === kind; })[0]);
        }
        if (rated) {
          trailerButton(screen, item.Name, parts.actions, function () {
            about.trailers = about.trailers || itemTrailers(item, about); // once, like the rest
            return about.trailers;
          });
        }
      }).catch(failed(screen));
    }

    /* The user can go to other episodes in the player. Come back to the one watched last. */
    function followPlayer() {
      var last = S.player.last();
      if (last.from !== screen || last.item.Type !== 'Episode') return;
      if (last.item.SeriesId === id) {
        screen.episodeId = last.item.Id;
        screen.seasonId = last.item.SeasonId || screen.seasonId;
      } else id = last.item.Id;
    }

    // Reload after playback so resume position and watched marks are current.
    screen.onShow = function () {
      if (plays === S.player.plays()) return;
      plays = S.player.plays();
      followPlayer();
      S.player.saved().then(function () { if (screen.alive) render(); });
    };
    ui.expect(screen);
    render();
    return screen;
  }

  /* about is from S.extras.about. Seerr finds trailers in the app's language first. Those Jellyfin knows about are a second choice. */
  function itemTrailers(item, about) {
    var own = S.jf.trailers(item);
    var tmdb = item.ProviderIds && item.ProviderIds.Tmdb;
    if (!tmdb) return Promise.resolve(own);
    return about.details()
      .then(function (found) { return S.seerr.trailers(item.Type === 'Series' ? 'tv' : 'movie', tmdb, found && found.media); })
      .catch(function () { return []; })
      .then(function (found) {
        return found.concat(own.filter(function (key) { return found.indexOf(key) === -1; }));
      });
  }

  /* When it came, and for a series that has ended also when that was. */
  function years(item) {
    var last = item.Type === 'Series' && item.Status === 'Ended' && String(item.EndDate || '').slice(0, 4);
    return item.ProductionYear && last && last !== String(item.ProductionYear) ? item.ProductionYear + '–' + last : item.ProductionYear;
  }

  /*
   * The episodes are what the page is for, so they are close at hand. What there is to read about the series has a tab of its own,
   * before those of the seasons, where it can be seen also when they are many.
   */
  function series(screen, item, about, parts, render) {
    var ABOUT = 'about'; // in place of the id of a season
    var tabs = el('div', { class: 'tabs scroll-x' });
    var episodes = el('div', { class: 'episodes' });
    var tmdb = item.ProviderIds && item.ProviderIds.Tmdb;
    if (tmdb && S.seerr.session()) {
      parts.actions.appendChild(ui.button(S.t('request.moreSeasons'), function () { S.screens.media('tv', tmdb); }));
    }
    markButtons(item, parts.actions, render);
    parts.below.appendChild(tabs);
    parts.below.appendChild(episodes);
    episodes.appendChild(ui.sofa('small'));

    var shown = null;
    function choose(id) {
      shown = screen.seasonId = id;
      [].forEach.call(tabs.children, function (tab) { tab.classList.toggle('set', tab.shows === id); });
    }
    function addTab(id, label, act) {
      var tab = ui.button(label, act, 'tab');
      tab.shows = id;
      tabs.appendChild(tab);
    }

    function showAbout() {
      if (shown === ABOUT) return;
      choose(ABOUT);
      var tagline = (item.Taglines || [])[0];
      var box = ui.arrive(el('div', { class: 'about-series' }, [tagline && el('p', { class: 'tagline', text: tagline }), S.extras.facts(item, about)]));
      S.clear(episodes).appendChild(box);
      S.extras.similar(screen, about, box);
    }

    function showSeason(season) {
      if (shown === season.Id) return;
      choose(season.Id);
      if (!episodes.querySelector('.sofa')) S.clear(episodes).appendChild(ui.sofa('small'));
      S.jf.episodes(item.Id, season.Id).then(function (list) {
        if (!screen.alive || shown !== season.Id) return;
        ui.arrive(S.clear(episodes));
        list.forEach(function (episode) {
          var image = S.jf.primaryUrl(episode, 320);
          var thumb = el('div', { class: 'thumb' }, image ? [ui.image(image)] : []);
          ui.setProgress(thumb, ui.watched(episode));
          ui.setLeft(thumb, episode);
          var start = function () {
            screen.episodeId = episode.Id;
            play(episode);
          };
          var line = el('div', { class: 'episode focusable', onSelect: start }, [
            thumb,
            el('div', { class: 'episode-text' }, [
              el('div', { class: 'card-title', text: (ui.isWatched(episode) ? '✓ ' : '') + episode.IndexNumber + '. ' + episode.Name }),
              el('div', { class: 'card-sub', text: episode.Overview || '' })
            ])
          ]);
          episodes.appendChild(line);
          if (screen.episodeId === episode.Id && S.app.top() === screen) S.nav.focus(line);
        });
      }).catch(function (error) {
        if (shown === season.Id) {
          shown = null; // so that the same season can be tried again
          S.clear(episodes);
        }
        S.app.fail(error);
      });
    }

    S.jf.seasons(item.Id).then(function (seasons) {
      if (!screen.alive) return;
      addTab(ABOUT, S.t('details.aboutSeries'), showAbout);
      seasons.forEach(function (season) { addTab(season.Id, season.Name, function () { showSeason(season); }); });
      // the season last looked at, otherwise the first with something unwatched
      var first = seasons.filter(function (s) { return s.Id === screen.seasonId; })[0] || seasons.filter(function (s) {
        return s.IndexNumber !== 0 && s.UserData && s.UserData.UnplayedItemCount > 0;
      })[0] || seasons[0];
      if (!first || screen.seasonId === ABOUT) showAbout();
      else showSeason(first);
      S.app.ensureFocus(screen);
    }).catch(function (error) {
      S.clear(episodes);
      S.app.fail(error);
    });
  }

  /* ---------- details for something in Seerr ---------- */

  function mediaScreen(mediaType, tmdbId, picture) {
    var screen = ui.screen();
    screen.picture = picture || null;

    function render() {
      Promise.all([S.seerr.details(mediaType, tmdbId), S.seerr.country()]).then(function (found) {
        var media = found[0];
        if (!screen.alive) return;
        ui.came(screen, true);
        S.clear(screen.body);
        var info = media.mediaInfo;
        var parts = detailLayout(screen, {
          title: media.title || media.name,
          tagline: media.tagline,
          meta: S.extras.meta(media, mediaType).concat(S.seerr.statusLabel(info) || []).join('  ·  '),
          overview: media.overview,
          backdrop: S.seerr.backdropUrl(media)
        });

        if (info && info.jellyfinMediaId) {
          parts.actions.appendChild(ui.button('▶ ' + S.t('details.openInLibrary'), function () {
            S.screens.item(info.jellyfinMediaId);
          }, 'primary'));
        }
        if (mediaType === 'tv') seasonPicker(screen, media, parts, render);
        else if (!info || info.status < S.seerr.MEDIA.PENDING || info.status > S.seerr.MEDIA.AVAILABLE) {
          var button = ui.button('+ ' + S.t('request.send'), function () {
            busy(button, function () {
              return S.seerr.request('movie', tmdbId).then(function () {
                S.app.toast(S.t('request.sent'));
                render();
              });
            });
          }, 'primary');
          parts.actions.appendChild(button);
        }
        if (!parts.actions.children.length) { // there has to be something that can have the focus
          var none = mediaType === 'tv' && !(media.seasons || []).some(function (season) { return season.seasonNumber > 0; });
          parts.actions.appendChild(ui.button(S.t(none ? 'request.noSeasons' : 'request.already'), function () { S.app.pop(); }));
        }
        try { S.extras.add(screen, media, mediaType, found[1], parts); } catch (e) {
          console.error('Soffan: ' + e.message); // the title can still be requested
        }
        S.app.ensureFocus(screen);
        trailerButton(screen, media.title || media.name, parts.actions, function () {
          return S.seerr.trailers(mediaType, media.id, media);
        });
      }).catch(failed(screen));
    }
    ui.expect(screen);
    render();
    return screen;
  }

  /* Looks for a trailer in the background. The button shows up only when there is one. */
  function trailerButton(screen, title, actions, find) {
    if (!S.seerr.hasTrailers()) return; // needs a bridge
    find().then(function (keys) {
      if (!screen.alive || !keys.length || !screen.body.contains(actions)) return;
      actions.appendChild(ui.arrive(ui.button('▶ ' + S.t('trailer.name'), function () { S.trailer.open(keys, title); })));
      S.app.ensureFocus(screen);
    }).catch(function () { /* no trailer, no button */ });
  }

  function seasonPicker(screen, media, parts, reload) {
    var chosen = {};
    var open = [];
    var list = el('div', { class: 'seasons' });
    var send;

    function update() {
      var count = Object.keys(chosen).length;
      send.textContent = '+ ' + (count ? S.t('request.selected', { count: count }) : S.t('request.allMissing'));
    }

    (media.seasons || []).forEach(function (season) {
      var number = season.seasonNumber;
      if (number === 0) return; // specials
      var state = S.seerr.seasonState(media.mediaInfo, number);
      var label = S.t('request.season', { number: number, count: season.episodeCount || 0 });
      if (state !== 'open') label += ' — ' + S.t(state === 'available' ? 'request.seasonAvailable' : 'request.seasonRequested');
      if (state !== 'open') {
        list.appendChild(el('div', { class: 'season done', text: label }));
        return;
      }
      open.push(number);
      var row = ui.button('☐ ' + label, function () {
        if (chosen[number]) delete chosen[number];
        else chosen[number] = true;
        row.textContent = (chosen[number] ? '☑ ' : '☐ ') + label;
        update();
      }, 'season');
      list.appendChild(row);
    });

    if (open.length) {
      send = ui.button('', function () {
        busy(send, function () {
          var picked = Object.keys(chosen).map(Number);
          return S.seerr.request('tv', media.id, picked.length ? picked : open).then(function () {
            S.app.toast(S.t('request.sent'));
            reload();
          });
        });
      }, 'primary');
      update();
      parts.actions.appendChild(send);
    }
    parts.below.appendChild(list);
  }

  /* ---------- settings ---------- */

  function settings() {
    var screen = ui.screen('form');
    var jf = S.jf.session();
    var seerr = S.seerr.session();
    screen.body.appendChild(el('h1', { text: S.t('menu.settings') }));
    screen.body.appendChild(el('p', { text: S.t('settings.account', { server: 'Jellyfin', user: jf.userName, address: jf.url }) }));
    screen.body.appendChild(el('p', { text: seerr
      ? S.t('settings.account', { server: 'Seerr', user: seerr.name, address: seerr.url }) : 'Seerr: ' + S.t('seerr.notConnected') }));
    function together(buttons) { screen.body.appendChild(el('div', { class: 'pair' }, buttons)); }
    function arrange(label, name, entries) {
      return ui.button(label, function () { S.app.push(S.order.screen(name, label, S.jf.views().then(entries))); });
    }
    screen.body.appendChild(ui.button(S.t('about.button'), function () { S.app.push(S.about.screen()); }));
    screen.body.appendChild(languageButton(function () {
      goHome();
      S.app.push(settings());
    }));
    screen.body.appendChild(backgroundButton());
    together([arrange(S.t('settings.arrangeHome'), 'home', homeRows), arrange(S.t('settings.arrangeMenu'), 'menu', menuItems)]);
    together([
      ui.button(S.t(seerr ? 'seerr.reconnect' : 'seerr.connect'), function () { S.app.push(seerrSetup(false)); }),
      seerr && ui.button(S.t('seerr.disconnect'), function () { S.seerr.signOut().then(goHome); })
    ]);
    screen.body.appendChild(ui.button(S.t('settings.signOut'), function () {
      signOut().then(S.stats.clear).then(S.background.forget);
    }));
    if (window.tizen) screen.body.appendChild(el('p', { class: 'note', text: S.t('settings.homeScreen', { status: S.preview.status() }) }));
    screen.body.appendChild(el('p', { class: 'note', text: 'Soffan ' + S.VERSION }));
    return screen;
  }

  return {
    start: function () {
      if (S.jf.session()) goHome();
      else S.app.reset(setup());
    },
    /* Plays a title chosen on the TV's home screen. Back leads to its details and then home. */
    resume: function (id) {
      if (S.app.depth() !== 1) goHome();
      S.screens.item(id);
      var screen = S.app.top();
      S.jf.item(id).then(function (item) {
        if (S.app.top() === screen) play(item);
      }).catch(S.app.fail);
    },
    item: function (id, picture) { S.app.push(itemScreen(id, picture)); },
    media: function (type, id, picture) { S.app.push(mediaScreen(type, id, picture)); }
  };
})();
