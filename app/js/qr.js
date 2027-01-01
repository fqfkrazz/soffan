/*
 * Draws a QR code for a short address. Always version 3 (29 squares wide) with error correction M, which
 * holds 42 characters, and always the same mask. See ISO/IEC 18004.
 */
'use strict';

S.qr = (function () {
  var SIZE = 29;
  var DATA = 44; // bytes with the text
  var CHECK = 26; // bytes to repair it with
  var FORMAT = '101010000010010'; // level M and mask 0, with its own error correction

  /* Arithmetic in the field with 256 elements that QR codes use. */
  var exp = [];
  var log = [];
  for (var i = 0, x = 1; i < 255; i++) {
    exp[i] = x;
    log[x] = i;
    x = x * 2 ^ (x > 127 ? 0x11d : 0);
  }
  function times(a, b) { return a && b ? exp[(log[a] + log[b]) % 255] : 0; }

  function bytesOf(text) {
    if (text.length > 42 || /[^\x20-\x7e]/.test(text)) throw new Error('Too long for the QR code');
    var bits = '0100' + binary(text.length, 8);
    for (var i = 0; i < text.length; i++) bits += binary(text.charCodeAt(i), 8);
    bits += '0000';
    var bytes = [];
    for (i = 0; i < bits.length; i += 8) bytes.push(parseInt(bits.substr(i, 8), 2));
    for (i = 0; bytes.length < DATA; i++) bytes.push(i % 2 ? 0x11 : 0xec);
    return bytes;
  }
  function binary(number, length) {
    var text = number.toString(2);
    while (text.length < length) text = '0' + text;
    return text;
  }

  /* The rest when the text, seen as a polynomial, is divided by the generator. */
  function checkOf(data) {
    var generator = [1];
    for (var i = 0; i < CHECK; i++) {
      var next = generator.concat(0);
      for (var k = 0; k < generator.length; k++) next[k + 1] ^= times(generator[k], exp[i]);
      generator = next;
    }
    var rest = data.slice();
    for (i = 0; i < CHECK; i++) rest.push(0);
    for (i = 0; i < data.length; i++) {
      var factor = rest[i];
      for (k = 0; k < generator.length; k++) rest[i + k] ^= times(generator[k], factor);
    }
    return rest.slice(data.length);
  }

  /* Rows of squares, true for a dark one. */
  function matrix(text) {
    var rows = [];
    for (var r = 0; r < SIZE; r++) {
      rows.push([]);
      for (var c = 0; c < SIZE; c++) rows[r].push(null);
    }
    function set(row, column, dark) { if (row >= 0 && column >= 0 && row < SIZE && column < SIZE) rows[row][column] = dark; }

    // The three large corner marks with a light edge, and the small one.
    [[0, 0], [0, SIZE - 7], [SIZE - 7, 0]].forEach(function (corner) {
      for (var r = -1; r < 8; r++) {
        for (var c = -1; c < 8; c++) {
          var ring = Math.max(Math.abs(r - 3), Math.abs(c - 3));
          set(corner[0] + r, corner[1] + c, ring !== 2 && ring !== 4);
        }
      }
    });
    for (r = -2; r < 3; r++) for (c = -2; c < 3; c++) set(22 + r, 22 + c, Math.max(Math.abs(r), Math.abs(c)) !== 1);
    for (var i = 8; i < SIZE - 8; i++) rows[6][i] = rows[i][6] = i % 2 === 0;
    for (i = 0; i < 15; i++) {
      var on = FORMAT.charAt(i) === '1';
      // Once around the first corner, and once split between the other two.
      if (i < 6) set(8, i, on); else if (i < 8) set(8, i + 1, on); else if (i === 8) set(7, 8, on); else set(14 - i, 8, on);
      if (i < 7) set(SIZE - 1 - i, 8, on); else set(8, SIZE - 15 + i, on);
    }
    set(SIZE - 8, 8, true);

    // The text in columns of two, up and down from the right.
    var data = bytesOf(text);
    var bits = data.concat(checkOf(data)).map(function (byte) { return binary(byte, 8); }).join('');
    var at = 0;
    var up = true;
    for (var right = SIZE - 1; right > 0; right -= 2) {
      if (right === 6) right = 5; // the column with the dotted line
      for (var step = 0; step < SIZE; step++) {
        r = up ? SIZE - 1 - step : step;
        for (c = right; c > right - 2; c--) {
          if (rows[r][c] !== null) continue;
          rows[r][c] = (bits.charAt(at) === '1') !== ((r + c) % 2 === 0);
          at += 1;
        }
      }
      up = !up;
    }
    return rows;
  }

  return {
    matrix: matrix,
    /* scale is the width of a square. There has to be an empty edge around the code. */
    canvas: function (text, scale) {
      var EDGE = 4;
      var side = (SIZE + 2 * EDGE) * scale;
      var canvas = S.el('canvas', { width: side, height: side });
      var context = canvas.getContext('2d');
      context.fillStyle = '#fff';
      context.fillRect(0, 0, side, side);
      context.fillStyle = '#000';
      matrix(text).forEach(function (row, r) {
        row.forEach(function (dark, c) { if (dark) context.fillRect((c + EDGE) * scale, (r + EDGE) * scale, scale, scale); });
      });
      return canvas;
    }
  };
})();
