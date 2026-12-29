// Bag-label artwork, one per album. Flat shapes in the packaging palette, drawn on a 200 x 200 label.
window.COVERS = (function () {
  var G = '#0a3a2c', P = '#ff9cc4', Y = '#ffdf3d', B = '#2a3bff', T = '#ff4b2b', O = '#ff8a1f', M = '#7fe3c0', L = '#b79cff', W = '#fff';
  function r(x, y, w, h, f, q) { return '<rect x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '" fill="' + f + '"' + (q ? ' rx="' + q + '"' : '') + '/>'; }
  function c(x, y, s, f) { return '<circle cx="' + x + '" cy="' + y + '" r="' + s + '" fill="' + f + '"/>'; }
  function p(d, f) { return '<path d="' + d + '" fill="' + f + '"/>'; }
  function l(d, s, w) { return '<path d="' + d + '" fill="none" stroke="' + s + '" stroke-width="' + w + '" stroke-linecap="round" stroke-linejoin="round"/>'; }
  var i, j, s, art = {};

  // Low Season: a shut parasol and an empty sea
  function wave(y, f) { var d = 'M-20 ' + y; for (var k = 0; k < 6; k++) d += ' q20 -26 40 0'; return p(d + ' V220 H-20Z', f); }
  art['Low Season'] = r(0, 0, 200, 200, M) + c(58, 104, 40, T) + wave(112, B) + wave(140, L) + wave(168, B) +
    l('M138 36 V196', G, 7) + p('M138 22 C120 60 112 96 114 132 L126 124 L138 134 L150 124 L162 132 C164 96 156 60 138 22Z', W) +
    p('M138 22 C131 60 127 96 126 124 L138 134 L150 124 C149 96 145 60 138 22Z', T);

  // Phố Không Ngủ: tube houses with the lights on
  s = r(0, 0, 200, 200, B) + c(160, 38, 20, Y);
  [[0, 84, 46, P], [46, 48, 40, G], [86, 98, 34, T], [120, 72, 44, G], [164, 106, 36, P]].forEach(function (h, n) {
    s += r(h[0], h[1], h[2], 200, h[3]);
    for (var y = h[1] + 14; y < 176; y += 28) for (var k = 0; k < 2; k++) {
      var w = (h[2] - 18) / 2; s += r(h[0] + 6 + k * (w + 6), y, w, 17, (n * 3 + k + y) % 5 === 0 ? L : Y);
    }
  });
  art['Phố Không Ngủ'] = s;

  // Kitchen Radio: one big set, dial glowing
  s = r(0, 0, 200, 200, T) + l('M128 62 L170 16', G, 7) + c(170, 16, 8, Y) + r(18, 58, 164, 112, P, 22) + r(34, 170, 22, 12, G) + r(144, 170, 22, 12, G) +
    c(74, 114, 40, G) + c(74, 114, 28, T) + c(74, 114, 15, Y) + r(126, 78, 42, 26, Y, 6) + r(145, 78, 5, 26, T) + c(136, 130, 10, G) + c(160, 130, 10, G);
  art['Kitchen Radio'] = s;

  // Timetable: a line map
  art['Timetable'] = r(0, 0, 200, 200, Y) + l('M-10 50 H70 L130 110 H210', G, 18) + l('M40 210 V140 L150 30 V-10', T, 18) + l('M-10 164 H110 L160 164 L210 164', B, 18) +
    c(40, 50, 13, W) + c(100, 80, 15, W) + c(166, 110, 13, W) + c(40, 164, 15, W) + c(122, 164, 13, W) + c(100, 80, 6, G) + c(40, 164, 6, G);

  // Ground Floor: the lift has arrived
  art['Ground Floor'] = r(0, 0, 200, 200, L) + r(38, 52, 124, 148, G) + r(48, 64, 50, 136, M) + r(102, 64, 50, 136, M) + r(80, 64, 40, 136, Y) +
    p('M100 116 v38 m0 0', G) + r(94, 104, 12, 40, G) + p('M78 138 H122 L100 166Z', G) +
    [0, 1, 2, 3].map(function (k) { return c(64 + k * 24, 30, 8, k === 0 ? T : W); }).join('');

  // Long Titles: one line that will not end
  art['Long Titles'] = r(0, 0, 200, 200, O) + l('M-20 30 H150 a19 19 0 0 1 0 38 H50 a19 19 0 0 0 0 38 H150 a19 19 0 0 1 0 38 H50 a19 19 0 0 0 0 38 H230', G, 26) +
    l('M-20 30 H150 a19 19 0 0 1 0 38 H50 a19 19 0 0 0 0 38 H150 a19 19 0 0 1 0 38 H50 a19 19 0 0 0 0 38 H230', P, 12);

  // Fruit Stand: citrus, cut open
  function cit(x, y, R, a, b) { var o = c(x, y, R, a) + c(x, y, R * .86, W); for (var k = 0; k < 8; k++) { var t = k * Math.PI / 4 + .06, u = t + Math.PI / 4 - .12, q = R * .76, z = R * .1, m = (t + u) / 2;
    o += p('M' + (x + z * Math.cos(m)).toFixed(1) + ' ' + (y + z * Math.sin(m)).toFixed(1) + ' L' + (x + q * Math.cos(t)).toFixed(1) + ' ' + (y + q * Math.sin(t)).toFixed(1) + ' A' + q + ' ' + q + ' 0 0 1 ' + (x + q * Math.cos(u)).toFixed(1) + ' ' + (y + q * Math.sin(u)).toFixed(1) + 'Z', b); } return o; }
  art['Fruit Stand'] = r(0, 0, 200, 200, P) + cit(70, 78, 62, O, O) + cit(164, 142, 50, G, M) + c(58, 182, 30, T) + l('M58 152 q4 -12 16 -14', G, 6);

  // Small Hours: a clock just past two
  art['Small Hours'] = r(0, 0, 200, 200, G) + c(100, 100, 78, L) + p('M100 100 L100 22 A78 78 0 0 1 167.5 61Z', Y) + l('M100 100 V44', G, 12) + l('M100 100 L134 80', G, 12) + c(100, 100, 11, T) +
    [[100, 178], [22, 100], [178, 100]].map(function (q) { return c(q[0], q[1], 7, G); }).join('');

  // Round stickers for the two artists
  art['artist:Odette Marlowe'] = r(0, 0, 200, 200, B) + c(100, 100, 66, P) + c(100, 100, 40, T) + c(100, 100, 16, Y);
  art['artist:Odette & the Weather'] = r(0, 0, 200, 200, Y) + c(130, 78, 34, T) + p('M46 140 a30 30 0 0 1 8 -59 a40 40 0 0 1 74 8 a26 26 0 0 1 20 51Z', W) + l('M68 160 l-8 16 M100 160 l-8 16 M132 160 l-8 16', B, 9);

  var ids = {}, defs = '';
  Object.keys(art).forEach(function (k, n) { ids[k] = 'cv' + n; defs += '<symbol id="cv' + n + '" viewBox="0 0 200 200">' + art[k] + '</symbol>'; });
  return {
    defs: '<svg width="0" height="0" style="position:absolute">' + defs + '</svg>',
    svg: function (k) { return '<svg class="cover" viewBox="0 0 200 200" aria-hidden="true" focusable="false"><use href="#' + (ids[k] || 'cv0') + '"/></svg>'; }
  };
})();
