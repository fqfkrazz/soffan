/* Screen stack and the building blocks the screens share. */
'use strict';

S.app = (function () {
  var stack = [];
  var toastTimer = null;

  function host() { return document.getElementById('screens'); }
  function top() { return stack[stack.length - 1]; }

  /* Below an overlay (a side menu) the screen stays in view. */
  function hide(screen, overlay) {
    screen.lastFocus = S.nav.current();
    screen.scrollTop = screen.body.scrollTop;
    screen.plays = S.player.plays();
    if (!overlay) screen.el.classList.add('hidden');
  }

  function show(screen) {
    screen.el.classList.remove('hidden');
    screen.body.scrollTop = screen.scrollTop || 0;
    if (screen.lastFocus && screen.el.contains(screen.lastFocus)) S.nav.focus(screen.lastFocus);
    else S.nav.first(screen.el);
    if (screen.lastFocus && screen.lastFocus.onReturn) screen.lastFocus.onReturn();
    if (screen.onShow) screen.onShow();
    if (screen.plays !== S.player.plays()) {
      S.player.saved().then(function () { if (screen.alive) S.ui.refreshProgress(screen.el); });
    }
  }

  /*
   * The picture of a title goes behind its screen. screen.picture is null until it is known, and then what is there
   * stays, as it does for what covers everything anyway. Screens without the property have the ordinary background.
   */
  function setScene() {
    var screen = stack.filter(function (s) { return !s.overlay; }).pop();
    if (screen && screen.picture !== null) S.background.title(screen.picture || '');
    S.host.cover(!!screen && screen.covers === true);
  }

  function destroy(screen) {
    screen.alive = false;
    if (screen.onDestroy) screen.onDestroy();
    host().removeChild(screen.el);
  }

  return {
    top: top,
    depth: function () { return stack.length; },
    push: function (screen) {
      if (top()) hide(top(), screen.overlay);
      if (S.host.touch && top() && !screen.overlay && !screen.covers) { // what covers the screen has an arrow of its own
        screen.el.classList.add('with-back');
        screen.el.appendChild(S.touch.back());
      }
      screen.alive = true;
      stack.push(screen);
      host().appendChild(screen.el);
      S.nav.first(screen.el);
      if (screen.onShow) screen.onShow();
      setScene();
    },
    pop: function () {
      if (stack.length < 2) return;
      destroy(stack.pop());
      show(top());
      setScene();
    },
    reset: function (screen) {
      while (stack.length) destroy(stack.pop());
      this.push(screen);
    },
    setPicture: function (screen, url) {
      screen.picture = url || '';
      setScene();
    },
    /*
     * Called as content arrives. Until a key is pressed the focus follows the topmost item,
     * whatever order things load in. After that it is never moved away from the user.
     * screen.main is the part to start in, when that is not the top.
     */
    ensureFocus: function (screen) {
      if (top() !== screen) return;
      var current = S.nav.current();
      if (!screen.touched || !current || !screen.el.contains(current)) {
        S.nav.first(screen.main || screen.body);
        if (!screen.body.contains(S.nav.current())) S.nav.first(screen.el);
      }
    },
    toast: function (message) {
      var el = document.getElementById('toast');
      el.textContent = message;
      el.classList.remove('hidden');
      clearTimeout(toastTimer);
      toastTimer = setTimeout(function () { el.classList.add('hidden'); }, 5000);
    },
    fail: function (error) { S.app.toast(error.message || String(error)); }
  };
})();

S.ui = {
  screen: function (className) {
    var body = S.el('div', { class: 'body scroll-y' });
    var el = S.el('div', { class: 'screen ' + (className || '') }, [body]);
    return { el: el, body: body };
  },

  button: function (label, onSelect, extra) {
    return S.el('div', { class: 'button focusable ' + (extra || ''), text: label, onSelect: onSelect });
  },

  /* Lets what has just been added fade in. Not for what the user has seen already. */
  arrive: function (node) {
    node.classList.add('arriving');
    setTimeout(function () { node.classList.remove('arriving'); }, 400); // a little longer than in the style sheet
    return node;
  },

  /* The sofa that hops while something loads. 'small' is for one among other things, and not in the middle of the screen. */
  sofa: function (className, text) {
    return S.el('div', { class: 'sofa ' + className }, [
      S.el('img', { src: 'css/sofa-still.svg', alt: '' }), S.el('span', { text: text || S.t('common.loading') })
    ]);
  },

  /*
   * A page with nothing to show yet has the sofa in the middle, and the titles of its rows are not seen. expect() is called
   * for each thing the page waits for, and came() when it is here. The sofa leaves with the first that has something
   * to show, otherwise with the last.
   */
  expect: function (screen) {
    if (screen.filled) return;
    screen.awaited = (screen.awaited || 0) + 1;
    if (screen.sofa) return;
    screen.sofa = screen.el.appendChild(S.ui.sofa('big'));
    screen.body.classList.add('waiting');
  },
  came: function (screen, something) {
    if (screen.filled) return;
    screen.awaited -= 1;
    screen.filled = something;
    if (something || !screen.awaited) S.ui.stopWaiting(screen);
  },
  stopWaiting: function (screen) {
    var sofa = screen.sofa;
    if (!sofa) return;
    screen.sofa = null;
    screen.body.classList.remove('waiting');
    [].forEach.call(screen.body.querySelectorAll('.row'), S.ui.arrive);
    // It fades away from as much as there is to see of it, which is nothing when the answer was quick.
    sofa.style.opacity = getComputedStyle(sofa).opacity;
    sofa.style.animation = 'none';
    sofa.getBoundingClientRect();
    sofa.style.transition = 'opacity 0.2s';
    sofa.style.opacity = 0;
    setTimeout(function () { if (sofa.parentNode) sofa.parentNode.removeChild(sofa); }, 250);
  },

  /* A picture that fades in when it has loaded. */
  image: function (url) {
    var image = S.el('img', { class: 'loading', alt: '' });
    image.onload = function () { image.classList.add('loaded'); };
    image.src = url;
    return image;
  },

  /* Fills a side menu with options { id, label } and puts the focus on the active one. */
  options: function (menu, title, options, active, onPick) {
    S.clear(menu).appendChild(S.el('h3', {}, [S.host.touch && S.touch.backInMenu(), S.el('span', { text: title })]));
    var current = null;
    options.forEach(function (option) {
      var on = option.id === active;
      var button = S.ui.button((on ? '● ' : '○ ') + option.label, function () { onPick(option.id); }, 'option');
      menu.appendChild(button);
      if (on) current = button;
    });
    S.nav.focus(current || menu.querySelector('.option'));
    S.nav.reveal(S.nav.current());
  },

  /* Lets the user pick one option in a side menu on top of the screen. */
  choose: function (title, options, active, onPick) {
    var menu = S.el('div', { class: 'menu scroll-y' });
    S.app.push({ el: S.el('div', { class: 'screen overlay' }, [menu]), body: menu, overlay: true });
    S.ui.options(menu, title, options, active, function (id) {
      S.app.pop();
      if (id !== active) onPick(id);
    });
  },

  /*
   * A text field. The TV keyboard opens only when the user presses Enter on it.
   * wrap.onSubmit, if set, is called when the user is done typing.
   */
  input: function (label, type, value) {
    var input = S.el('input', { type: type || 'text', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false' });
    input.value = value || '';
    var wrap = S.el('div', { class: 'field focusable', onSelect: function () { input.focus(); } },
      [S.el('label', { text: label }), input]);
    wrap.input = input;
    return wrap;
  },

  /* How much of a title in Jellyfin has been watched, in percent. For a series it is the share of episodes. */
  watched: function (item) {
    var data = item.UserData || {};
    return data.PlayedPercentage || (data.Played ? 100 : 0);
  },
  isWatched: function (item) { return !!(item.UserData && item.UserData.Played); },

  /* What remains of something started, such as "1 h 5 min left", or ''. started is for a series with no whole episode watched. */
  timeLeft: function (item, started) {
    var data = item.UserData || {};
    if (item.Type === 'Series') {
      var unseen = data.UnplayedItemCount || 0;
      return unseen && (started || unseen < (item.RecursiveItemCount || 0)) ? S.t('details.episodesLeft', { count: unseen }) : '';
    }
    if (!data.PlaybackPositionTicks) return '';
    var minutes = Math.round(((item.RunTimeTicks || 0) - data.PlaybackPositionTicks) / 600000000);
    return minutes > 0 ? S.t('details.timeLeft', { time: S.formatLength(minutes) }) : S.t('details.almostDone');
  },
  fullLength: function (item) {
    if (item.Type === 'Series') return item.RecursiveItemCount ? S.t('details.episodes', { count: item.RecursiveItemCount }) : '';
    return item.RunTimeTicks ? S.formatLength(Math.max(1, Math.round(item.RunTimeTicks / 600000000))) : '';
  },
  /* Writes on a picture how much is left. For something not started it is the full length, which a card shows when focused. */
  setLeft: function (art, item, started) {
    var left = S.ui.timeLeft(item, started);
    var text = left || S.ui.fullLength(item);
    var label = art.querySelector('.left');
    if (!label && text) label = art.appendChild(S.el('span'));
    if (!label) return;
    label.textContent = text;
    label.className = 'left' + (left ? '' : ' quiet') + (text ? '' : ' hidden');
  },

  /* Text that follows the clock, for as long as the node is on a screen. */
  live: (function () {
    var nodes = [];
    setInterval(function () {
      nodes = nodes.filter(function (n) { return document.body.contains(n.node); });
      nodes.forEach(function (n) { n.node.textContent = n.text(); });
    }, 5000);
    return function (node, text) {
      node.textContent = text();
      nodes.push({ node: node, text: text });
      return node;
    };
  })(),

  /* The bar along the bottom of a picture. It is always long enough to be seen on something started. */
  setProgress: function (art, percent) {
    var bar = art.querySelector('.progress');
    if (!percent) {
      if (bar) art.removeChild(bar);
      return;
    }
    if (!bar) bar = art.appendChild(S.el('div', { class: 'progress' }, [S.el('i')]));
    bar.firstChild.style.width = Math.max(3, Math.min(100, percent)) + '%';
  },

  setImage: function (card, url) {
    if (url) card.art.insertBefore(S.ui.image(url), card.art.children[1] || null);
  },

  /*
   * Asks Jellyfin how much has been watched of the titles on these cards. Used when the card itself
   * could not tell (titles from Seerr, and series where only a part of one episode has been watched),
   * and when something has been played since the cards were made.
   */
  readProgress: function (cards) {
    var PER_CALL = 100;
    var plain = function (id) { return String(id).replace(/-/g, '').toLowerCase(); };
    if (!cards.length) return;
    S.jf.resume().then(function (started) {
      var startedSeries = {};
      started.forEach(function (item) { if (item.SeriesId) startedSeries[plain(item.SeriesId)] = true; });
      for (var i = 0; i < cards.length; i += PER_CALL) read(cards.slice(i, i + PER_CALL), startedSeries);
    }).catch(function () { /* the cards are fine without */ });

    function read(part, startedSeries) {
      S.jf.states(part.map(function (card) { return card.libraryId; })).then(function (items) {
        var byId = {};
        items.forEach(function (item) { byId[plain(item.Id)] = item; });
        part.forEach(function (card) {
          var id = plain(card.libraryId);
          var item = byId[id];
          if (!item) return;
          S.ui.setProgress(card.art, S.ui.watched(item) || (startedSeries[id] ? 1 : 0));
          S.ui.setLeft(card.art, item, startedSeries[id]);
          if (card.ownBadge) S.ui.setWatchedBadge(card.art, S.ui.isWatched(item));
        });
      }).catch(function () { /* the cards are fine without */ });
    }
  },
  refreshProgress: function (root) {
    S.ui.readProgress([].filter.call(root.querySelectorAll('.card'), function (card) { return card.libraryId; }));
  },

  setWatchedBadge: function (art, on) {
    var badge = art.querySelector('.badge');
    if (on && !badge) art.appendChild(S.el('span', { class: 'badge', text: '✓' }));
    else if (!on && badge) art.removeChild(badge);
  },

  /* Cards made at about the same time share one question to the server. */
  askLater: (function () {
    var waiting = [];
    return function (card) {
      if (!waiting.length) {
        setTimeout(function () { S.ui.readProgress(waiting.splice(0)); }, 100);
      }
      waiting.push(card);
    };
  })(),

  /*
   * item is the title as Jellyfin gives it, and libraryId its id, if it is there. unsure means that Jellyfin
   * has to be asked how much of it has been watched, and ownBadge that the badge is only used for the watched mark.
   * picture is the large one that shows behind the title when it is opened.
   */
  card: function (data) {
    var art = S.el('div', { class: 'art' }, [S.el('span', { class: 'art-title', text: data.title })]);
    if (data.badge) art.appendChild(S.el('span', { class: 'badge ' + (data.badgeClass || ''), text: data.badge }));
    S.ui.setProgress(art, data.progress);
    if (data.item) S.ui.setLeft(art, data.item);
    var node = S.el('div', { class: 'card focusable', onSelect: data.open }, [
      art,
      S.el('div', { class: 'card-title', text: data.title }),
      S.el('div', { class: 'card-sub', text: data.subtitle || '' })
    ]);
    node.art = art;
    node.libraryId = data.libraryId;
    node.ownBadge = data.ownBadge;
    if (data.picture) node.onFocused = function () { S.background.prepare(data.picture); };
    S.ui.setImage(node, data.image);
    if (data.libraryId && data.unsure) S.ui.askLater(node);
    // A card whose status can change while its details are open gets its new badge on the way back.
    if (data.newBadge) {
      node.onReturn = function () {
        var badge = data.newBadge();
        if (!badge || art.querySelector('.badge')) return;
        art.appendChild(S.el('span', { class: 'badge wait', text: badge }));
      };
    }
    return node;
  },

  /*
   * A titled horizontal row that fills itself when the promise resolves. row.load(promise) fills it
   * again. The old cards stay until the new ones are here. within is for a row that is not last on the page.
   */
  row: function (screen, title, promise, toCard, showAll, within) {
    var track = S.el('div', { class: 'track scroll-x' }, [S.ui.sofa('small')]);
    var row = S.el('section', { class: 'row' }, [S.el('h2', { text: title }), track]);
    var shown = null;
    var round = 0; // only the latest load counts
    var awaited = true;
    (within || screen.body).appendChild(row);
    S.ui.expect(screen);

    function came(something) {
      if (awaited) S.ui.came(screen, something);
      awaited = false;
    }

    function fill(items) {
      var onTop = S.app.top() === screen;
      var place = [].indexOf.call(track.children, onTop ? S.nav.current() : screen.lastFocus);
      var held = shown && shown[place];
      S.clear(track);
      if (!shown) S.ui.arrive(track);
      shown = items;
      row.classList.toggle('hidden', !items.length);
      if (items.length) {
        items.forEach(function (item) { track.appendChild(S.ui.card(toCard(item))); });
        if (showAll) {
          track.appendChild(S.el('div', { class: 'card focusable show-all', onSelect: showAll },
            [S.el('div', { class: 'art' }, [S.el('span', { class: 'art-title', text: S.t('list.showAll') + ' ›' })])]));
        }
        if (held) {
          // The focus follows its title, or stays in the same place when the title is gone.
          var same = items.map(function (item) { return item.Id; }).indexOf(held.Id);
          var card = track.children[same === -1 ? Math.min(place, items.length - 1) : same];
          if (onTop) S.nav.focus(card);
          else screen.lastFocus = card;
        }
      }
      came(items.length > 0);
      S.app.ensureFocus(screen);
    }

    row.load = function (promise) {
      var mine = ++round;
      promise.then(function (items) {
        if (screen.alive && mine === round) fill(items);
      }).catch(function (error) {
        if (!screen.alive || mine !== round || shown) return;
        S.clear(track).appendChild(S.el('div', { class: 'note error', text: error.message }));
        came(true);
      });
    };
    row.load(promise);
    return row;
  },

  /* Such as "S1:E5". */
  episodeCode: function (episode) {
    return S.t('common.episodeCode', { season: episode.ParentIndexNumber, episode: episode.IndexNumber });
  },

  jellyfinCard: function (item) {
    var episode = item.Type === 'Episode';
    var progress = S.ui.watched(item);
    var picture = S.jf.backdropUrl(item);
    return {
      title: episode ? item.SeriesName : item.Name,
      subtitle: episode
        ? S.ui.episodeCode(item) + ' · ' + item.Name
        : String(item.ProductionYear || ''),
      image: S.jf.posterUrl(item),
      picture: picture,
      badge: S.ui.isWatched(item) ? '✓' : '',
      ownBadge: true,
      progress: progress,
      item: item,
      libraryId: item.Id,
      unsure: item.Type === 'Series' && !progress,
      open: function () { S.screens.item(item.Id, picture); }
    };
  },

  seerrCard: function (media) {
    var info = media.mediaInfo;
    var asked = function () { return S.seerr.wasRequested(media.mediaType, media.id) ? S.t('media.requested') : ''; };
    var status = S.seerr.statusLabel(info) || asked();
    var date = media.releaseDate || media.firstAirDate || '';
    var picture = S.seerr.backdropUrl(media);
    return {
      title: media.title || media.name,
      subtitle: S.t(media.mediaType === 'tv' ? 'common.series' : 'common.movie') + (date ? ' · ' + date.slice(0, 4) : ''),
      image: S.seerr.image(media.posterPath, 'w300'),
      picture: picture,
      badge: status,
      badgeClass: info && info.status === S.seerr.MEDIA.AVAILABLE ? 'ok' : 'wait',
      newBadge: asked,
      libraryId: info && info.jellyfinMediaId,
      unsure: true,
      open: function () { S.screens.media(media.mediaType, media.id, picture); }
    };
  }
};
