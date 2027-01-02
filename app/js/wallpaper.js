/* The page where the background is chosen. Every choice shows at once behind the page itself. */
'use strict';

S.wallpaper = (function () {
  var el = S.el;
  var ui = S.ui;

  /* A row of buttons where one is chosen. */
  function choices(options, active, onPick) {
    var row = el('div', { class: 'tabs scroll-x' });
    var buttons = options.map(function (option) {
      return row.appendChild(ui.button('', function () {
        onPick(option.id);
        update();
      }, 'tab'));
    });
    function update() {
      buttons.forEach(function (button, i) { button.textContent = (options[i].id === active() ? '● ' : '○ ') + options[i].label; });
    }
    update();
    return row;
  }

  function colors(place) {
    var row = el('div', { class: 'swatches' });
    function update() {
      var picked = S.background.picked();
      [].forEach.call(row.children, function (swatch) {
        var at = picked.indexOf(swatch.color);
        swatch.textContent = at === -1 ? '' : String(at + 1);
        swatch.classList.toggle('on', at !== -1);
      });
    }
    Object.keys(S.background.colors).forEach(function (name) {
      var swatch = el('div', { class: 'swatch focusable', onSelect: function () {
        S.background.toggle(name);
        update();
      } });
      swatch.color = name;
      swatch.style.background = S.background.colors[name];
      row.appendChild(swatch);
    });
    update();
    place.appendChild(el('p', { text: S.t('background.pickColors') }));
    place.appendChild(row);
  }

  function screen() {
    var page = ui.screen('wallpaper');
    var place = el('div');
    var transfer = null; // while the phone can send a picture

    function stopTransfer() {
      if (transfer) transfer.stop();
      transfer = null;
    }
    function add(node) { return place.appendChild(node); }

    function own() {
      S.clear(place);
      if (S.background.hasPicture()) {
        add(el('p', { text: S.t('background.howToShow') }));
        add(choices(S.background.fits(), S.background.fit, S.background.setFit));
      } else add(el('p', { text: S.t(S.host.touch ? 'background.fromHere' : S.host.files ? 'background.fromFile' : 'background.fromPhone') }));
      var get = add(ui.button(S.t(S.background.hasPicture() ? 'background.replace' : S.host.files ? 'background.chooseFile' : 'background.get'), S.host.files ? choose : receive, 'tab primary'));
      if (S.background.hasPicture()) {
        add(ui.button(S.t('background.remove'), function () {
          S.background.forget();
          S.background.choose('own');
          own();
        }, 'tab'));
      }
      S.nav.focus(get);
    }

    function choose() {
      S.upload.choose(function (data) {
        if (!page.alive) return;
        if (!data) S.app.toast(S.t('background.phoneNotPicture'));
        else if (!S.background.setPicture(data)) S.app.toast(S.t('background.tooLarge'));
        own();
      });
    }

    /* Shows where the phone should go, and waits for the picture. */
    function receive() {
      S.clear(place);
      var code = el('div', { class: 'qr' });
      var address = el('p', { class: 'address' });
      var status = el('p', { class: 'note', text: S.t('background.opening') });
      var cancel = ui.button(S.t('background.cancel'), function () {
        stopTransfer();
        own();
      }, 'tab');
      add(el('div', { class: 'transfer' }, [code, el('div', {}, [el('p', { text: S.t('background.scan') }), address, status, cancel])]));
      S.nav.focus(cancel);

      transfer = S.upload.open({
        ready: function (at) {
          S.clear(code).appendChild(S.qr.canvas(at.url, 10));
          address.textContent = S.t('background.orType', { address: at.address, code: at.code });
          status.textContent = S.t('background.waiting');
        },
        picture: function (data) {
          transfer = null;
          if (!S.background.setPicture(data)) S.app.toast(S.t('background.tooLarge'));
          own();
        },
        failed: function (message) {
          transfer = null;
          S.app.toast(message);
          own();
        }
      });
    }

    function draw() {
      stopTransfer();
      S.clear(place);
      if (S.background.chosen() === 'colors') colors(place);
      if (S.background.chosen() === 'own') own();
    }
    page.body.appendChild(el('h1', { text: S.t('settings.background') }));
    page.body.appendChild(choices(S.background.options(), S.background.chosen, function (kind) {
      S.background.choose(kind);
      draw();
    }));
    page.body.appendChild(place);
    page.onDestroy = stopTransfer;

    var shown = false;
    page.onShow = function () {
      if (!shown) draw();
      shown = true;
      S.nav.first(page.el);
    };
    return page;
  }

  return { screen: screen };
})();
