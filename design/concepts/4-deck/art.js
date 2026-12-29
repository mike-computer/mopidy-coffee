// Deck's drawing kit: album art as tone functions, a dithering plate-maker, and a pixel font.
(function () {
  "use strict";
  var BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
  function hyp(x, y) { return Math.sqrt(x * x + y * y); }
  function box(u, v, a, b, c, d) { return u >= a && u < c && v >= b && v < d; }
  // Distance from a point to a segment, for hands, stems and rain.
  function seg(u, v, a, b, c, d) {
    var dx = c - a, dy = d - b, t = Math.max(0, Math.min(1, ((u - a) * dx + (v - b) * dy) / (dx * dx + dy * dy)));
    return hyp(u - a - t * dx, v - b - t * dy);
  }

  // Each cover returns a tone from 0 (ink) to 1 (paper) for a point in the unit square.
  var ART = {
    "Low Season": function (u, v) {
      if (v < 0.6) return hyp(u - 0.5, v - 0.6) < 0.3 ? 0.42 - 0.5 * (0.6 - v) : 1 - 0.55 * v;
      var band = Math.floor((v - 0.6) * 12) % 2;
      return band && Math.abs(u - 0.5) < 0.34 - (v - 0.6) * 0.5 ? 1 : 0.12 + (v - 0.6) * 0.3;
    },
    "Phố Không Ngủ": function (u, v) {
      var tops = [0.46, 0.26, 0.56, 0.34, 0.5], tone = [0.42, 0.6, 0.34, 0.5, 0.62];
      var i = Math.min(4, Math.floor(u * 5)), x = u * 5 - i, y = v - tops[i];
      if (y < 0) return hyp(u - 0.8, v - 0.15) < 0.09 ? 1 : 0.06;
      if (y < 0.05) return 0.8;
      var row = (y - 0.09) / 0.16;
      if (row > 0 && x > 0.28 && x < 0.76 && row % 1 < 0.55) return (i * 3 + Math.floor(row) * 2) % 5 < 3 ? 1 : 0;
      return tone[i];
    },
    "Kitchen Radio": function (u, v) {
      if (v > 0.82) return 0.45;
      if (box(u, v, 0.08, 0.34, 0.92, 0.82)) {
        var d = hyp(u - 0.33, v - 0.58);
        if (d < 0.18) return d < 0.06 ? 0.1 : d < 0.115 ? 1 : d < 0.145 ? 0.1 : 0.9;
        if (box(u, v, 0.58, 0.42, 0.84, 0.54)) return Math.abs(u - 0.75) < 0.022 ? 0 : 1;
        if (hyp(u - 0.64, v - 0.68) < 0.055 || hyp(u - 0.79, v - 0.68) < 0.055) return 1;
        return v < 0.38 ? 0.4 : 0.05;
      }
      if (seg(u, v, 0.7, 0.34, 0.9, 0.08) < 0.02) return 0;
      return 0.95 - 0.35 * v;
    },
    "Timetable": function (u, v) {
      var d = hyp(u - 0.5, v - 0.5), a = Math.atan2(v - 0.5, u - 0.5) / Math.PI * 6;
      if (d > 0.44) return 0.5;
      if (d > 0.385) return 0;
      if (seg(u, v, 0.5, 0.5, 0.5, 0.23) < 0.026 || seg(u, v, 0.5, 0.5, 0.68, 0.6) < 0.036) return 0;
      if (d > 0.29 && d < 0.35 && Math.abs(a - Math.round(a)) < 0.16) return 0;
      return u + v < 0.9 ? 1 : 0.92;
    },
    "Ground Floor": function (u, v) {
      if (v < 0.22) return v > 0.07 && Math.abs(u - 0.5) < (0.19 - v) * 0.95 ? 1 : 0.3;
      if (!box(u, v, 0.14, 0.22, 0.86, 1.1)) return 0.55 - v * 0.3;
      var x = Math.abs(u - 0.5);
      if (x < 0.13) return 1 - Math.max(0, v - 0.55) * 0.7;
      if (x < 0.155) return 0;
      return x > 0.33 ? 0 : 0.42 - (x - 0.15) * 1.6;
    },
    "Long Titles": function (u, v) {
      var pitch = 0.22, r = Math.floor((v - 0.07) / pitch), y = v - 0.07 - r * pitch;
      if (r < 0 || r > 3) return 1;
      var end = r === 3 ? 0.56 : 0.9;
      if (y < 0.13 && u > 0.1 && u < end) return r % 2 ? 0.44 : 0.02;
      if (r < 3 && y >= 0.13 && (r % 2 ? u > 0.1 && u < 0.24 : u > 0.76 && u < 0.9)) return 0.22;
      return 1;
    },
    "Fruit Stand": function (u, v) {
      if (seg(u, v, 0.5, 0.2, 0.56, 0.08) < 0.022) return 0;
      if (hyp((u - 0.68) * 0.6, (v - 0.1) * 1.5) < 0.075) return 0.1;
      var c = [[0.5, 0.39], [0.27, 0.73], [0.73, 0.73]];
      for (var i = 0; i < 3; i++) {
        var x = (u - c[i][0]) / 0.225, y = (v - c[i][1]) / 0.225, q = x * x + y * y;
        if (q < 1) return q > 0.86 ? 0.08 : Math.max(0.1, 0.42 - 0.38 * x - 0.44 * y + 0.12 * Math.sqrt(1 - q));
      }
      return v > 0.94 ? 0.2 : 1;
    },
    "Small Hours": function (u, v) {
      var hill = 0.8 - 0.14 * Math.sin(u * 3.1 + 0.2);
      if (box(u, v, 0.24, hill - 0.12 > 0 ? 0.62 : 0, 0.34, 0.7)) return 1;
      if (v > hill) return 0;
      if (box(u, v, 0.18, 0.56, 0.4, 0.8)) return 0.02;
      var d = hyp(u - 0.56, v - 0.34);
      if (d < 0.25 && hyp(u - 0.67, v - 0.27) > 0.21) return 1;
      return 0.2 + v * 0.42;
    }
  };
  function plain(u, v) { return hyp(u - 0.5, v - 0.5) < 0.3 ? 0.2 : 0.8; }

  // Printed ink sets: paper, middle ink, dark ink, cartridge shell.
  var INK = {
    "Low Season": ["#ffe9ac", "#f29a3f", "#1f3a66", "#f3bf45"],
    "Phố Không Ngủ": ["#ffe27a", "#6277dc", "#1b1f5e", "#4a5cc9"],
    "Kitchen Radio": ["#e6f5c9", "#70b06a", "#143d36", "#2b8a66"],
    "Timetable": ["#f6f1ff", "#a18fe4", "#35206e", "#8370d2"],
    "Ground Floor": ["#dcf6f4", "#4fb3b8", "#0e3b4a", "#24899b"],
    "Long Titles": ["#ffece4", "#ec5a44", "#5a0f1b", "#d6402f"],
    "Fruit Stand": ["#fff3c4", "#ff9326", "#7a2408", "#f58a1c"],
    "Small Hours": ["#e3ecf6", "#6f88ad", "#18233b", "#46608a"]
  };
  var SPENT = ["#ffdcd9", "#e08a93", "#8a3a4c", "#d9808a"];
  function inks(album, spent) { return spent ? SPENT : INK[album] || ["#ffe9ac", "#d9808a", "#3a0b1c", "#b5475a"]; }

  var cache = {};
  function plate(album, n) {
    var key = album + n;
    if (cache[key]) return cache[key];
    var f = ART[album] || plain, out = new Float32Array(n * n);
    for (var y = 0; y < n; y++) for (var x = 0; x < n; x++) out[y * n + x] = f((x + 0.5) / n, (y + 0.5) / n);
    return (cache[key] = out);
  }
  // One-bit version for the display: true means the pixel is on (dark).
  function bit(album, n) {
    var p = plate(album, n);
    return function (x, y) { return p[y * n + x] < (BAYER[(y & 3) * 4 + (x & 3)] + 0.5) / 16; };
  }
  // Three-ink printed version for cartridge labels and lists, as crisp SVG paths.
  function label(album, n, spent) {
    var key = "svg" + album + n + !!spent;
    if (cache[key]) return cache[key];
    var p = plate(album, n), ink = inks(album, spent), d = ["", "", ""];
    for (var y = 0; y < n; y++) {
      for (var x = 0, run = 0, last = -1; x <= n; x++) {
        var k = -1;
        if (x < n) {
          var t = p[y * n + x] * 2, base = Math.min(1, Math.floor(t));
          k = 2 - (base + (t - base > (BAYER[(y & 3) * 4 + (x & 3)] + 0.5) / 16 ? 1 : 0));
        }
        if (k !== last) {
          if (last > 0) d[last] += "M" + run + " " + y + "h" + (x - run) + "v1h-" + (x - run) + "z";
          run = x; last = k;
        }
      }
    }
    return (cache[key] = '<svg viewBox="0 0 ' + n + " " + n + '" shape-rendering="crispEdges" aria-hidden="true"><path fill="' + ink[0] +
      '" d="M0 0h' + n + "v" + n + 'H0z"/><path fill="' + ink[1] + '" d="' + d[1] + '"/><path fill="' + ink[2] + '" d="' + d[2] + '"/></svg>');
  }

  // Pixel font. Rows run top to bottom; caps use 7 rows, descenders 9. Accents are composed.
  var G = {
    A: ".###./#...#/#...#/#####/#...#/#...#/#...#", B: "####./#...#/#...#/####./#...#/#...#/####.",
    C: ".###./#...#/#..../#..../#..../#...#/.###.", D: "####./#...#/#...#/#...#/#...#/#...#/####.",
    E: "####/#.../#.../###./#.../#.../####", F: "####/#.../#.../###./#.../#.../#...",
    G: ".###./#...#/#..../#.###/#...#/#...#/.###.", H: "#...#/#...#/#...#/#####/#...#/#...#/#...#",
    I: "###/.#./.#./.#./.#./.#./###", J: "...#/...#/...#/...#/...#/#..#/.##.",
    K: "#...#/#..#./#.#../##.../#.#../#..#./#...#", L: "#.../#.../#.../#.../#.../#.../####",
    M: "#...#/##.##/#.#.#/#.#.#/#...#/#...#/#...#", N: "#...#/##..#/#.#.#/#..##/#...#/#...#/#...#",
    O: ".###./#...#/#...#/#...#/#...#/#...#/.###.", P: "####./#...#/#...#/####./#..../#..../#....",
    Q: ".###./#...#/#...#/#...#/#.#.#/#..#./.##.#", R: "####./#...#/#...#/####./#.#../#..#./#...#",
    S: ".###./#...#/#..../.###./....#/#...#/.###.", T: "#####/..#../..#../..#../..#../..#../..#..",
    U: "#...#/#...#/#...#/#...#/#...#/#...#/.###.", V: "#...#/#...#/#...#/#...#/#...#/.#.#./..#..",
    W: "#...#/#...#/#...#/#.#.#/#.#.#/##.##/#...#", X: "#...#/#...#/.#.#./..#../.#.#./#...#/#...#",
    Y: "#...#/#...#/.#.#./..#../..#../..#../..#..", Z: "#####/....#/...#./..#../.#.../#..../#####",
    a: "//.##./...#/.###/#..#/.###", b: "#.../#.../###./#..#/#..#/#..#/###.", c: "//.###/#.../#.../#.../.###",
    d: "...#/...#/.###/#..#/#..#/#..#/.###", e: "//.##./#..#/####/#.../.###", f: ".##/#../###/#../#../#../#..",
    g: "//.###/#..#/#..#/#..#/.###/...#/.##.", h: "#.../#.../###./#..#/#..#/#..#/#..#", i: "#/./#/#/#/#/#",
    j: ".#/../.#/.#/.#/.#/.#/.#/#.", k: "#.../#.../#..#/#.#./##../#.#./#..#", l: "#./#./#./#./#./#./.#",
    m: "//####./#.#.#/#.#.#/#.#.#/#.#.#", n: "//###./#..#/#..#/#..#/#..#", o: "//.##./#..#/#..#/#..#/.##.",
    p: "//###./#..#/#..#/#..#/###./#.../#...", q: "//.###/#..#/#..#/#..#/.###/...#/...#", r: "//#.#/##./#../#../#..",
    s: "//.###/#.../.##./...#/###.", t: ".#./.#./###/.#./.#./.#./..#", u: "//#..#/#..#/#..#/#..#/.###",
    v: "//#...#/#...#/#...#/.#.#./..#..", w: "//#...#/#...#/#.#.#/#.#.#/.#.#.", x: "//#..#/#..#/.##./#..#/#..#",
    y: "//#..#/#..#/#..#/#..#/.###/...#/.##.", z: "//####/...#/.##./#.../####",
    0: ".##./#..#/#..#/#..#/#..#/#..#/.##.", 1: ".#/##/.#/.#/.#/.#/.#", 2: ".##./#..#/...#/..#./.#../#.../####",
    3: ".##./#..#/...#/.##./...#/#..#/.##.", 4: "..#./.##./#.#./#.#./####/..#./..#.", 5: "####/#.../###./...#/...#/#..#/.##.",
    6: ".##./#.../#.../###./#..#/#..#/.##.", 7: "####/...#/...#/..#./..#./.#../.#..", 8: ".##./#..#/#..#/.##./#..#/#..#/.##.",
    9: ".##./#..#/#..#/.###/...#/...#/.##.", ".": "//////#", ",": "//////.#/#.", "'": "#/#", "’": "#/#", "-": "///###",
    ":": "//#////#", "/": "..#/..#/.#./.#./.#./#../#..", "(": ".#/#./#./#./#./#./.#", ")": "#./.#/.#/.#/.#/.#/#.", "!": "#/#/#/#/#//#",
    "?": ".##./#..#/...#/..#./.#..//.#..", "&": ".#.../#.#../#.#../.#.../#.#.#/#..#./.##.#", "·": "///#", "+": "//.#./###/.#.", "…": "//////#.#.#", '"': "#.#/#.#",
    "Đ": ".###./.#..#/.#..#/###.#/.#..#/.#..#/.###."
  };
  G["đ"] = "...#./..###/.###./#..#./#..#./#..#./.###."; // the bar crosses the stem
  var MARK = {
    "\u0300": "#./.#", "\u0301": ".#/#.", "\u0309": "##./..#/.#.", "\u0303": ".#.#/#.#.", "\u0302": ".#./#.#", "\u0306": "#..#/.##.", "\u0308": "#.#"
  };
  var glyphs = {};
  function rows(s) { return s.split("/"); }
  // Returns { w, px: [[x, y], ...] } or null when the character is not in the font.
  function glyph(ch) {
    if (ch in glyphs) return glyphs[ch];
    var parts = ch.normalize("NFD"), base = parts[0], src = G[base], out = null;
    if (ch === " ") out = { w: 2, px: [] };
    else if (src) {
      var r = rows(src), w = 0, px = [], top = 9;
      if (base === "i" && parts.length > 1 && parts[1] !== "\u0323") r[0] = "";
      r.forEach(function (line, y) {
        w = Math.max(w, line.length);
        for (var x = 0; x < line.length; x++) if (line[x] === "#") { px.push([x, y]); top = Math.min(top, y); }
      });
      var bottom = top - 2;
      out = { w: w, px: px };
      for (var i = 1; i < parts.length; i++) {
        if (parts[i] === "\u0323") px.push([Math.floor((w - 1) / 2), 8], [Math.floor(w / 2), 8]);
        else if (parts[i] === "\u031b") { px.push([w, top - 1], [w, top]); if (base !== "o" && base !== "O") px.push([w - 1, top]); out.w = w + 1; }
        else if (MARK[parts[i]]) {
          var m = rows(MARK[parts[i]]), mw = m[0].length, ox = Math.round((w - mw) / 2);
          m.forEach(function (line, y) { for (var x = 0; x < mw; x++) if (line[x] === "#") px.push([ox + x, bottom - m.length + 1 + y]); });
          bottom -= m.length + 1;
        } else { out = null; break; }
      }
    }
    return (glyphs[ch] = out);
  }
  // Characters outside the font (other scripts) are thresholded from a system face, so any title still shows.
  var probe;
  function fallback(ch) {
    probe = probe || document.createElement("canvas").getContext("2d", { willReadFrequently: true });
    probe.canvas.width = 16; probe.canvas.height = 14;
    probe.font = "11px sans-serif"; probe.fillText(ch, 1, 10);
    var d = probe.getImageData(0, 0, 16, 14).data, px = [], w = Math.ceil(probe.measureText(ch).width);
    for (var i = 0; i < 224; i++) if (d[i * 4 + 3] > 110) px.push([i % 16, Math.floor(i / 16) - 3]);
    return (glyphs[ch] = { w: Math.max(2, w), px: px });
  }
  function each(text, fn) {
    var x = 0;
    Array.from(text.normalize("NFC")).forEach(function (ch) { var g = glyph(ch) || fallback(ch); if (fn) fn(g, x); x += g.w + 1; });
    return Math.max(0, x - 1);
  }
  function measure(text, s) { return each(text) * s; }
  function draw(ctx, text, x, y, s) {
    return each(text, function (g, gx) { g.px.forEach(function (p) { ctx.fillRect(x + (gx + p[0]) * s, y + p[1] * s, s, s); }); }) * s;
  }
  function fit(text, s, max) {
    if (measure(text, s) <= max) return text;
    while (text && measure(text + "…", s) > max) text = text.slice(0, -1);
    return text.trim() + "…";
  }
  // Break into lines; null when it cannot be done within `limit` lines.
  function wrap(text, s, max, limit) {
    var lines = [""];
    text.split(" ").forEach(function (word) {
      var next = (lines[lines.length - 1] + " " + word).trim();
      if (measure(next, s) <= max) lines[lines.length - 1] = next; else lines.push(word);
    });
    return lines.length > limit || lines.some(function (l) { return measure(l, s) > max; }) ? null : lines;
  }
  window.ART = { bit: bit, label: label, inks: inks, measure: measure, draw: draw, fit: fit, wrap: wrap };
})();
