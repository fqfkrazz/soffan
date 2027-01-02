/*
 * Small pictures, drawn for Soffan. They are not the logos of IMDb, Rotten Tomatoes or anyone else, because those
 * are trademarks and could not be shared under the licence of this project.
 */
'use strict';

S.icon = (function () {
  var SVG = 'http://www.w3.org/2000/svg';
  var CIRCLE = 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z ';

  // Drawn with a thin line in the colour of the text. All are 24 by 24.
  var LINES = {
    director: 'M3 10h18v10H3z M3 10L2.4 6.2 19.8 3l.7 3.6z M8 5.2l2.4 3.3 M13.4 4.2l2.4 3.3',
    cast: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z M2.5 20c0-4 3-6 6.5-6s6.5 2 6.5 6 M16 4.4a3.5 3.5 0 0 1 0 6.3 M18 14.6c2.2.8 3.5 2.6 3.5 5.4',
    calendar: 'M4 5.5h16v15H4z M4 10h16 M8.5 3v4 M15.5 3v4',
    channel: 'M3 7h18v12H3z M8 22h8 M8 3l4 4 4-4',
    studio: 'M3 9.5h12V20H3z M15 13l6-3v9.5l-6-3 M6 9a2.7 2.7 0 1 0 0-5.4 2.7 2.7 0 0 0 0 5.4z M12.3 9a2.7 2.7 0 1 0 0-5.4 2.7 2.7 0 0 0 0 5.4z',
    globe: CIRCLE + 'M3 12h18 M12 3c5 5 5 13 0 18 M12 3c-5 5-5 13 0 18',
    original: 'M4 5h16v11h-9l-4 4v-4H4z M8 9h8 M8 12h5',
    shield: 'M12 3l8 3v6c0 5-3.5 8-8 9.5C7.5 20 4 17 4 12V6z M8.5 12l2.5 2.5 4.5-5',
    stack: 'M12 3l9 4.5-9 4.5-9-4.5z M3 12l9 4.5 9-4.5 M3 16.5L12 21l9-4.5',
    coin: CIRCLE + 'M14.8 9.5c-.5-1-1.5-1.5-2.8-1.5-1.6 0-2.8.7-2.8 2 0 2.8 5.6 1.3 5.6 4 0 1.3-1.2 2-2.8 2-1.4 0-2.5-.5-3-1.5 M12 6.3V8 M12 16v1.7',
    ticket: 'M3 7h18v3.5a1.5 1.5 0 0 0 0 3V17H3v-3.5a1.5 1.5 0 0 0 0-3z M14.5 7v2 M14.5 11v2 M14.5 15v2',
    play: CIRCLE + 'M10 8.3v7.4l6-3.7z',
    pause: 'M8.5 5v14 M15.5 5v14',
    triangle: 'M8 4.8v14.4L19.5 12z',
    back: 'M15 5l-7 7 7 7',
    close: 'M6 6l12 12 M18 6L6 18',
    forward: 'M9 5l7 7-7 7',
    full: 'M4 9V4h5 M20 9V4h-5 M4 15v5h5 M20 15v5h-5',
    bag: 'M5 8h14l1 12.5H4z M8.5 11V6.5a3.5 3.5 0 0 1 7 0V11'
  };

  // Filled shapes, the lowest first.
  var COLOURED = {
    star: [['#ffc83d', 'M12 1.8l3.1 6.7 7.3.9-5.4 5 1.4 7.3L12 18.1l-6.4 3.6L7 14.4l-5.4-5 7.3-.9z']],
    tomato: [
      ['#e8452c', 'M12 6c6 0 10 3 10 8 0 5.5-4.5 8.5-10 8.5S2 19.5 2 14c0-5 4-8 10-8z'],
      ['#ff8a70', 'M5 12.5c.6-2 2-3.2 4-3.7-.8 1.7-2 3-4 3.7z'],
      ['#3f9b46', 'M12.8 5.8c2-.9 4-.7 6 .7-1.8.2-3 .8-3.8 1.9-1.2-.6-2-.6-3 1.2-1-1.8-1.8-1.8-3-1.2C8.2 7.3 7 6.7 5.2 6.5c2-1.4 4-1.6 6-.7L10.6 2l1.8-.5z']
    ],
    splat: [
      ['#7fb83a', 'M11.5 2.5c1.5 0 1.7 2.8 3 3.3 1.4.5 3.5-1.7 4.6-.6 1.2 1.2-1.1 3.2-.6 4.6.4 1.3 3.5 1.5 3.5 3.2s-3 1.7-3.5 3c-.5 1.5 1.4 3.7.1 4.8-1.2 1-2.9-1.3-4.4-.9-1.3.4-1.4 2.6-2.9 2.6s-1.5-2.3-2.8-2.8c-1.5-.5-3.6 1.5-4.7.3-1.1-1.1.9-3 .4-4.5C3.8 14.2 2 14 2 12.5s2.3-1.6 2.8-3c.5-1.3-1.3-3.2-.2-4.3s3 .9 4.3.4c1.3-.5 1.1-3.1 2.6-3.1z'],
      ['#a9d86a', 'M8.5 9.5c1-.9 2.3-1.3 3.7-1.2-1 .9-2.2 1.4-3.7 1.2z']
    ],
    popcorn: [
      ['#ffe08a', 'M5 10.5a3 3 0 0 1 .8-5.6 3.2 3.2 0 0 1 5-2.4 3.3 3.3 0 0 1 5.4 1.4 3 3 0 0 1 2.8 6.6z'],
      ['#ffffff', 'M4 9.5h16L17.8 22.5H6.2z'],
      ['#e8452c', 'M4 9.5h3.3l1.3 13H6.2z M10.4 9.5h3.2l-.4 13h-2.4z M16.7 9.5H20l-2.2 13h-2.4z']
    ]
  };

  function path(attributes) {
    var node = document.createElementNS(SVG, 'path');
    Object.keys(attributes).forEach(function (key) { node.setAttribute(key, attributes[key]); });
    return node;
  }

  return function (name) {
    var icon = document.createElementNS(SVG, 'svg');
    icon.setAttribute('viewBox', '0 0 24 24');
    icon.setAttribute('aria-hidden', 'true');
    icon.setAttribute('class', 'icon icon-' + name);
    if (LINES[name]) {
      icon.appendChild(path({ d: LINES[name], fill: 'none', stroke: 'currentColor', 'stroke-width': '1.7', 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }));
    } else COLOURED[name].forEach(function (shape) { icon.appendChild(path({ fill: shape[0], d: shape[1] })); });
    return icon;
  };
})();
