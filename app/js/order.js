/*
 * The user's own order of the rows on the home page and of the buttons in the menu. What is not in the
 * saved order yet, such as a new library, comes after the one it follows from the start.
 */
'use strict';

S.order = (function () {
  var K = S.KEY;
  var changes = 0;

  /* entries are { id, label, ... } in the order they have from the start. */
  function sorted(name, entries) {
    var saved = S.storage.get('order.' + name);
    if (!Array.isArray(saved)) return entries.slice();
    function place(entry) { return saved.indexOf(entry.id); }
    var list = entries.filter(function (entry) { return place(entry) !== -1; })
      .sort(function (a, b) { return place(a) - place(b); });
    entries.forEach(function (entry, i) {
      if (place(entry) === -1) list.splice(i ? list.indexOf(entries[i - 1]) + 1 : 0, 0, entry);
    });
    return list;
  }

  /* A page where the rows are picked up, moved and put down. loaded is a promise of the entries. */
  function screen(name, title, loaded) {
    var page = S.ui.screen('form');
    var list = S.el('div');
    var entries = [];

    function save() {
      S.storage.set('order.' + name, [].map.call(list.children, function (row) { return row.entryId; }));
      changes += 1;
    }
    function hold(row) {
      var moved = false;
      row.classList.add('held');
      function putDown() {
        row.classList.remove('held');
        page.onKey = page.onClick = null;
        if (moved) save();
      }
      // With the mouse the next click is where it goes.
      page.onClick = function (node) {
        var other = [].filter.call(list.children, function (r) { return r.contains(node); })[0];
        if (other && other !== row) {
          var below = [].indexOf.call(list.children, other) > [].indexOf.call(list.children, row);
          list.insertBefore(row, below ? other.nextSibling : other);
          moved = true;
        }
        putDown();
        return true;
      };
      page.onKey = function (code) {
        if (code === K.UP || code === K.DOWN) {
          var other = code === K.UP ? row.previousSibling : row.nextSibling;
          if (!other) return;
          list.insertBefore(row, code === K.UP ? other : other.nextSibling);
          moved = true;
          S.nav.focus(row); // brings it into view
          return;
        }
        putDown();
      };
    }
    function fill() {
      S.clear(list);
      sorted(name, entries).forEach(function (entry) {
        var row = S.ui.button('↕  ' + entry.label, function () { hold(row); });
        row.entryId = entry.id;
        list.appendChild(row);
      });
    }

    [S.el('h1', { text: title }), S.el('p', { text: S.t(S.host.touch ? 'settings.arrangeTouch' : 'settings.arrangeHow') }), list,
      S.ui.button(S.t('filter.reset'), function () {
        S.storage.remove('order.' + name);
        changes += 1;
        fill();
      })
    ].forEach(function (n) { page.body.appendChild(n); });
    list.appendChild(S.ui.sofa('small'));
    loaded.then(function (found) {
      if (!page.alive) return;
      entries = found;
      fill();
      S.app.ensureFocus(page);
    }).catch(function (error) {
      S.clear(list);
      S.app.fail(error);
    });
    return page;
  }

  return {
    sorted: sorted,
    screen: screen,
    /* Grows when something has been moved, so that the home page knows when to be built again. */
    changes: function () { return changes; }
  };
})();
