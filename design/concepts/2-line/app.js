(function () {
  "use strict";
  var M = window.MOCK, R = window.ROUTE, cover = window.COVERS;
  var $ = function (id) { return document.getElementById(id); };
  var calm = matchMedia("(prefers-reduced-motion: reduce)"), wide = matchMedia("(min-width: 900px)");

  /* ---------- Lines: one per music source ---------- */
  // c: line colour, on: text on it, pale: the same track once the train has passed.
  var PAINT = {
    local: { code: "LO", c: "#0B50D0", on: "#FFFFFF", pale: "#BCCFF3" },
    spotify: { code: "SP", c: "#007A4B", on: "#FFFFFF", pale: "#B5DACA" },
    youtube: { code: "YT", c: "#D3123F", on: "#FFFFFF", pale: "#F5BECB" },
    soundcloud: { code: "SC", c: "#FF9A00", on: "#12151D", pale: "#FFDFAE" }
  };
  var LINES = {}, scheme = M.sources.map(function (s) { return s.scheme; });
  M.sources.forEach(function (s, i) {
    var p = PAINT[s.scheme] || { code: s.name.slice(0, 2).toUpperCase(), c: "#5B32B8", on: "#FFFFFF", pale: "#D3C7EE" };
    LINES[s.scheme] = { name: s.name, code: p.code, c: p.c, on: p.on, pale: p.pale, lane: i };
  });
  var INK = "#12151D", GROUND = "#FFFFFF";

  /* ---------- State ---------- */
  var S = {
    queue: M.queue.slice(), cur: M.currentTlid, pos: M.positionMs, playing: M.state === "playing",
    volume: M.volume, muted: M.muted, modes: Object.assign({}, M.modes),
    q: M.search.query, status: {}, show: {}, moving: null, drag: null
  };
  var uid = 100;
  M.sources.forEach(function (s) { S.status[s.scheme] = s.status; S.show[s.scheme] = true; });

  function idx() { return S.queue.findIndex(function (e) { return e.tlid === S.cur; }); }
  function now() { return S.queue[idx()] || null; }

  /* ---------- Small helpers ---------- */
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function icon(id) { return '<svg class="i" aria-hidden="true"><use href="#i-' + id + '"/></svg>'; }
  function clock(ms) { var s = Math.max(0, Math.floor(ms / 1000)); return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0"); }
  function badge(src) {
    var l = LINES[src];
    return '<span class="badge" style="--c:' + l.c + ";--on:" + l.on + '" title="' + esc(l.name) + '"><span aria-hidden="true">' + l.code + '</span><span class="sr">' + esc(l.name) + "</span></span>";
  }
  function say(t) { $("live").textContent = t; }
  var toastTimer, undoFn;
  function toast(text, undo) {
    clearTimeout(toastTimer);
    $("toast-t").textContent = text; undoFn = undo || null;
    $("undo").hidden = !undo; $("toast").hidden = false; say(text);
    toastTimer = setTimeout(function () { $("toast").hidden = true; }, undo ? 7000 : 3200);
  }
  $("undo").onclick = function () { if (undoFn) undoFn(); $("toast").hidden = true; };
  function snapshot() { var q = S.queue.slice(), c = S.cur, p = S.pos, on = S.playing; return function () { S.queue = q; S.cur = c; S.pos = p; S.playing = on; sync(); }; }

  /* ---------- Player actions ---------- */
  function go(tlid) {
    var from = S.cur, i = idx(), j = S.queue.findIndex(function (e) { return e.tlid === tlid; });
    if (j < 0) return;
    // Random or a jump ahead: the chosen station moves up so passed track stays behind the train.
    if (S.modes.consume && from !== tlid && i >= 0 && j > i) { S.queue.splice(i, 1); }
    S.cur = tlid; S.pos = 0; S.playing = true; sync();
  }
  function advance(auto) {
    var i = idx();
    if (i < 0) return;
    if (auto && S.modes.single) { S.pos = 0; S.playing = S.modes.repeat; return sync(); }
    var rest = S.queue.slice(i + 1), nxt = rest[0];
    if (S.modes.random && rest.length) {
      nxt = rest[Math.floor(Math.random() * rest.length)];
      S.queue.splice(S.queue.indexOf(nxt), 1); S.queue.splice(i + 1, 0, nxt);
    }
    if (!nxt && S.modes.repeat) nxt = S.queue[0];
    if (nxt) return go(nxt.tlid);
    S.pos = 0; S.playing = false; sync(); toast("That was the last song in the queue.");
  }
  function previous() {
    var i = idx();
    if (i < 0) return;
    if (S.pos > 5000 || i === 0) { S.pos = 0; return sync(); }
    S.cur = S.queue[i - 1].tlid; S.pos = 0; S.playing = true; sync();
  }
  function removeEntry(tlid) {
    var i = S.queue.findIndex(function (e) { return e.tlid === tlid; }), e = S.queue[i], back = snapshot();
    if (i < 0) return;
    if (tlid === S.cur) { S.cur = (S.queue[i + 1] || {}).tlid || null; S.pos = 0; if (S.cur === null) S.playing = false; }
    S.queue.splice(i, 1); sync(); toast("Removed " + e.title + ".", back);
    var f = nodes[(S.queue[Math.min(i, S.queue.length - 1)] || {}).tlid];
    if (f) f.querySelector("[data-act=remove]").focus({ preventScroll: true });
  }
  function moveTo(tlid, to, quiet) {
    var i = S.queue.findIndex(function (e) { return e.tlid === tlid; }), lo = idx() + 1;
    to = Math.max(lo, Math.min(S.queue.length - 1, to));
    if (i < lo || to === i) return false;
    var e = S.queue.splice(i, 1)[0]; S.queue.splice(to, 0, e); sync();
    if (!quiet) say(e.title + ", now number " + (to - lo + 1) + " of " + (S.queue.length - lo) + " to come.");
    return true;
  }
  function add(track, how) {
    var e = { tlid: ++uid, title: track.title, artist: track.artist, album: track.album, lengthMs: track.lengthMs, source: track.source }, back = snapshot();
    if (how === "end") S.queue.push(e); else S.queue.splice(idx() + 1, 0, e);
    if (how === "now" || !now()) go(e.tlid); else sync();
    renderFound();
    toast(how === "now" ? "Playing " + e.title + "." : how === "next" ? e.title + " plays next." : e.title + " added to the end.", function () { back(); renderFound(); });
  }

  /* ---------- Queue list ---------- */
  var stops = $("stops"), nodes = {}, END = "end";
  function makeStop(e) {
    var li = document.createElement("li"), t = esc(e.title);
    li.className = "stop"; li.dataset.tlid = e.tlid;
    li.innerHTML =
      '<button type="button" class="go" data-act="play" aria-label="Play ' + t + ' now">' + cover(e.album) + '<span class="go-i">' + icon("play") + "</span></button>" +
      '<div class="txt"><p class="t">' + t + '</p><p class="a">' + esc(e.artist) + "</p></div>" +
      '<p class="meta">' + badge(e.source) + '<span class="eta"></span><span class="len">' + clock(e.lengthMs) + "</span></p>" +
      '<div class="acts"><button type="button" class="ib" data-act="remove" aria-label="Remove ' + t + '">' + icon("x") + "</button>" +
      '<button type="button" class="ib grip" data-act="grip" aria-expanded="false" aria-label="Move ' + t + '. Drag, use the arrow keys, or press for buttons.">' + icon("move") + "</button></div>" +
      '<div class="mv" hidden><button type="button" data-act="up">Earlier</button><button type="button" data-act="down">Later</button><button type="button" data-act="first">Next up</button></div>';
    return li;
  }
  var endStop = document.createElement("li");
  endStop.className = "stop end";
  endStop.innerHTML = '<div class="txt"><p class="t" id="end-t"></p><p class="a" id="end-a"></p></div><a class="tool" href="#search">' + icon("search") + "Add songs</a>";

  function renderStops() {
    var i = idx(), seen = {};
    S.queue.forEach(function (e, k) {
      var li = nodes[e.tlid] || (nodes[e.tlid] = makeStop(e)), l = LINES[e.source];
      seen[e.tlid] = 1;
      li.classList.toggle("played", k < i); li.classList.toggle("current", k === i);
      li.classList.toggle("lifted", S.drag === e.tlid || S.moving === e.tlid);
      li.style.setProperty("--c", l.c); li.style.setProperty("--on", l.on);
      li.toggleAttribute("aria-current", false); if (k === i) li.setAttribute("aria-current", "true");
      li.querySelector(".grip").hidden = k <= i;
      li.querySelector(".mv").hidden = S.moving !== e.tlid || k <= i;
      li.querySelector(".grip").setAttribute("aria-expanded", S.moving === e.tlid);
    });
    Object.keys(nodes).forEach(function (id) { if (!seen[id]) { nodes[id].remove(); delete nodes[id]; delete live[id]; } });
    if (!S.drag) {
      // Keep DOM order equal to play order, without losing the focused button.
      var f = document.activeElement, moved = false;
      S.queue.concat([null]).forEach(function (e, k) {
        var li = e ? nodes[e.tlid] : endStop;
        if (stops.children[k] !== li) { stops.insertBefore(li, stops.children[k] || null); moved = true; }
      });
      if (moved && f && f !== document.activeElement && f.isConnected) f.focus({ preventScroll: true });
    }
    var first = S.queue[0], last = S.queue[S.queue.length - 1];
    endStop.querySelector("#end-t").textContent = !first ? "The queue is empty" : S.modes.repeat ? "Back to the start" : "End of the queue";
    endStop.querySelector("#end-a").textContent = !first ? "Find a song to start the music." : S.modes.repeat ? "Next round: " + first.title : "The music stops after " + last.title + ".";
    renderTimes();
  }
  function renderTimes() {
    var i = idx(), wait = i < 0 ? 0 : S.queue[i].lengthMs - S.pos, guess = !S.modes.random && !S.modes.single;
    var toGo = S.queue.length - i - 1, left = wait;
    S.queue.forEach(function (e, k) {
      var el = nodes[e.tlid].querySelector(".eta"), txt;
      if (k < i) txt = "Played";
      else if (k === i) txt = S.playing ? clock(Math.ceil(wait / 1000) * 1000) + " left" : "Paused";
      else {
        txt = !guess ? (S.modes.random ? "Any time" : "After stop") : left < 60000 ? "in 1 min" : "in " + Math.round(left / 60000) + " min";
        left += e.lengthMs;
      }
      if (el.textContent !== txt) el.textContent = txt;
    });
    $("q-sum").textContent = i < 0 ? "" : toGo + " to come, " + Math.round((left - wait) / 60000) + " min";
  }

  /* ---------- Layout: where every station sits ---------- */
  var goal = {}, live = {}, geo = null, seq = [], raf = 0;
  function measure() {
    var map = $("map"), W = map.clientWidth, i = idx(), horizontal = W >= 700;
    map.classList.toggle("across", horizontal); map.classList.toggle("down", !horizontal);
    goal = {}; seq = S.queue.map(function (e) { return e.tlid; }).concat(END);
    var used = Math.max.apply(null, S.queue.map(function (e) { return LINES[e.source].lane; }).concat(0));
    var H = 0;
    if (!horizontal) {
      geo = { vertical: true, w: 14, r: 9, step: 11, back: 9, soft: 8 };
      seq.forEach(function (id, k) {
        var li = id === END ? endStop : nodes[id], e = S.queue[k], a = li.querySelector(".go") || li.querySelector(".t");
        var lane = e ? LINES[e.source].lane : k ? LINES[S.queue[k - 1].source].lane : 0;
        li.style.width = "";
        goal[id] = { bx: 0, by: H, x: 30 + lane * geo.step, y: H + a.offsetTop + a.offsetHeight / 2, row: 0 };
        H += li.offsetHeight;
      });
    } else {
      var m = 60, C = Math.max(2, Math.floor((W - 2 * m) / 244)), cw = (W - 2 * m) / C, tall = 0, top = 24;
      geo = { vertical: false, w: 26, r: 15, step: 12, left: 38, right: W - 26, chamfer: 38, back: 13, soft: 14 };
      var head = top + used * geo.step + 32;
      seq.forEach(function (id) { var li = id === END ? endStop : nodes[id]; li.style.width = cw - 26 + "px"; tall = Math.max(tall, li.offsetHeight); });
      var pitch = Math.max(head + tall + 12, Math.min(290, Math.floor(map.clientHeight / Math.ceil(seq.length / C)) - 4));
      seq.forEach(function (id, k) {
        var e = S.queue[k], row = Math.floor(k / C), col = k % C, lane = e ? LINES[e.source].lane : k ? LINES[S.queue[k - 1].source].lane : 0;
        if (row % 2) col = C - 1 - col;
        goal[id] = { bx: m + col * cw, by: row * pitch + head, x: m + col * cw + 22, y: row * pitch + top + lane * geo.step, row: row };
      });
      H = Math.ceil(seq.length / C) * pitch;
      geo.bottom = H - 8;
    }
    geo.H = H;
    stops.style.height = H + "px";
    $("route").setAttribute("width", W); $("route").setAttribute("height", H);
  }

  /* ---------- Drawing the route ---------- */
  function seg(P, col, extra) { return '<path d="' + P + '" stroke="' + col + '" stroke-width="' + geo.w + '"' + (extra || "") + "/>"; }
  function track(P, a, b, mode) {
    // Colour changes half-way between two stations, on the diagonal.
    // Lifted track (consume) keeps only its sleepers: thin and evenly spaced.
    return [[0, 0.502, a], [0.5, 1, b]].map(function (h) {
      if (mode === "braid") {
        var w = geo.w * 0.42, amp = geo.w * 0.5;
        return [1, -1].map(function (side) {
          var d = R.braid(P, h[0], h[1], amp, side);
          return '<path d="' + d + '" stroke="' + GROUND + '" stroke-width="' + (w + 5) + '"/><path d="' + d + '" stroke="' + h[2].c + '" stroke-width="' + w + '"/>';
        }).join("");
      }
      var d = R.path(R.slice(P, h[0], h[1]), geo.soft);
      if (mode === "played") return seg(d, h[2].pale);
      if (mode === "lifted") return '<path d="' + d + '" stroke="' + h[2].pale + '" stroke-width="' + geo.w * 0.5 + '" stroke-dasharray="' + geo.w * 0.32 + " " + geo.w * 0.3 + '"/>';
      return seg(d, h[2].c);
    }).join("");
  }
  function lineOf(k) { return LINES[(S.queue[k] || S.queue[S.queue.length - 1] || { source: scheme[0] }).source]; }
  function draw() {
    var i = idx(), line = "", dots = "", passed = S.modes.consume ? "lifted" : "played", last = seq.length - 1;
    var P = seq.map(function (id) { return live[id] || goal[id]; });
    for (var k = 0; k < last; k++) {
      if (k === i) continue;
      line += track(R.link(P[k], P[k + 1], geo), lineOf(k), lineOf(k + 1), k < i ? passed : S.modes.random && k < last - 1 ? "braid" : "");
    }
    $("r-line").innerHTML = line;
    for (k = 0; k < last; k++) {
      var p = P[k], c = lineOf(k), up = S.drag === seq[k] || S.moving === seq[k], leg = geo.vertical ? "" : '<path d="M' + p.x + " " + p.y + "V" + (p.by - (k === i || up ? 9 : 7)) + '" stroke="' + (k < i ? c.pale : k === i ? c.c : INK) + '" stroke-width="' + (k === i ? 10 : 3) + '"/>', r = geo.r + (k === i ? 5 : up ? 4 : 0);
      dots += leg + (k < i ? '<circle cx="' + p.x + '" cy="' + p.y + '" r="' + (r - 3) + '" fill="#fff" stroke="' + c.pale + '" stroke-width="4"/>'
        : '<circle cx="' + p.x + '" cy="' + p.y + '" r="' + r + '" fill="#fff" stroke="' + INK + '" stroke-width="' + (geo.w * 0.27) + '"/>' +
          (k === i || up ? '<circle cx="' + p.x + '" cy="' + p.y + '" r="' + (r * 0.45) + '" fill="' + c.c + '"/>' : ""));
    }
    // End of the line: a buffer, or the way back to the first station.
    var e = P[last], o = S.modes.repeat && last > 0 ? "" : INK, b = geo.w * 0.95, dir = !geo.vertical && e.row % 2 ? -1 : 1;
    if (o) dots += geo.vertical ? '<path d="M' + (e.x - b) + " " + e.y + "h" + 2 * b + '" stroke="' + INK + '" stroke-width="' + geo.w * 0.5 + '"/>'
      : '<path d="M' + e.x + " " + (e.y - b) + "v" + 2 * b + '" stroke="' + INK + '" stroke-width="' + geo.w * 0.5 + '"/>';
    $("r-stops").innerHTML = dots;
    var back = "";
    if (S.modes.repeat && last > 0) {
      var f = P[0], X = geo.back, B, q;
      if (geo.vertical) { q = 12; B = [[e.x, e.y - 1], [e.x, e.y + 6], [e.x - q, e.y + 6 + q], [X + q, e.y + 6 + q], [X, e.y + 6], [X, f.y - 8], [X + 9, f.y - 17], [f.x - 9, f.y - 17], [f.x, f.y - 8], [f.x, f.y]]; }
      else if (dir < 0) { q = 24; B = [[e.x, e.y], [X + q, e.y], [X, e.y - q], [X, f.y + q], [X + q, f.y], [f.x, f.y]]; }
      else { q = 24; B = [[e.x, e.y], [geo.right - q, e.y], [geo.right, e.y + q], [geo.right, geo.bottom - q], [geo.right - q, geo.bottom], [X + q, geo.bottom], [X, geo.bottom - q], [X, f.y + q], [X + q, f.y], [f.x, f.y]]; }
      var L = R.length(B), w = geo.w * 0.5;
      back = '<path d="' + R.path(B, 6) + '" stroke="' + INK + '" stroke-width="' + w + '"/>';
      for (var s = 50; s < L - 30; s += geo.vertical ? 70 : 90) {
        var a = R.at(B, s), z = w * 0.26;
        back += '<path d="M' + -z + " " + -z + "L" + z + " 0L" + -z + " " + z + '" stroke="#fff" stroke-width="1.8" transform="translate(' + a.x + " " + a.y + ") rotate(" + Math.atan2(a.dy, a.dx) * 57.2958 + ')"/>';
      }
    }
    $("r-back").innerHTML = back;
    drawNow();
  }
  // The stretch the train is on. Redrawn on every tick, so it stays separate.
  function drawNow() {
    var i = idx();
    if (i < 0 || !goal[S.cur]) { $("r-now").innerHTML = $("r-train").innerHTML = ""; return; }
    var a = live[S.cur] || goal[S.cur], b = live[seq[i + 1]] || goal[seq[i + 1]], P = R.link(a, b, geo), L = R.length(P);
    var A = lineOf(i), B = lineOf(i + 1), stop = S.modes.single ? 0.8 : 1, h = "";
    var tl = geo.vertical ? 30 : 46, tw = geo.w * 1.12, s0 = geo.r + 7 + tl / 2, s1 = L * stop - (S.modes.single ? tl / 2 + 5 : geo.r + 2 + tl / 2);
    var s = s0 + Math.max(0, s1 - s0) * Math.min(1, S.pos / now().lengthMs), p = R.at(P, s);
    if (S.modes.single) {
      h += seg(R.path(R.slice(P, 0, Math.min(0.5, stop)), geo.soft), A.c) + seg(R.path(R.slice(P, 0.499, stop), geo.soft), B.c);
      var e = R.at(P, L * stop), bw = geo.w * 0.95;
      h += '<path d="M' + (e.x - e.dy * bw) + " " + (e.y + e.dx * bw) + "L" + (e.x + e.dy * bw) + " " + (e.y - e.dx * bw) + '" stroke="' + INK + '" stroke-width="' + geo.w * 0.5 + '"/>';
    } else h += track(P, A, B, S.modes.random && i < S.queue.length - 1 ? "braid" : "");
    // Track already covered by the train.
    h += '<path d="' + R.path(R.slice(P, 0, s / L), geo.soft) + '" stroke="#fff" stroke-width="' + (geo.w + 1) + '"/>' + seg(R.path(R.slice(P, 0, s / L), geo.soft), A.pale);
    $("r-now").innerHTML = h;
    var x = tl / 2, y = tw / 2, c = y * 0.62, wn = tl * 0.17, wy = tw * 0.36;
    $("r-train").innerHTML = '<g transform="translate(' + p.x + " " + p.y + ") rotate(" + Math.atan2(p.dy, p.dx) * 57.2958 + ')">' +
      '<path d="M' + -x + " " + -y + "H" + (x - c) + "L" + x + " " + (-y + c) + "V" + (y - c) + "L" + (x - c) + " " + y + "H" + -x + 'z" fill="' + INK + '" stroke="#fff" stroke-width="3" paint-order="stroke" stroke-linejoin="round"/>' +
      [-0.36, -0.1, 0.16].map(function (f) { return '<rect x="' + f * tl + '" y="' + -wy / 2 + '" width="' + wn + '" height="' + wy + '" fill="#fff"/>'; }).join("") + "</g>";
  }
  function place() {
    seq.forEach(function (id) {
      var li = id === END ? endStop : nodes[id], p = live[id];
      li.style.transform = "translate(" + p.bx.toFixed(1) + "px," + p.by.toFixed(1) + "px)";
    });
    draw();
  }
  // Stations glide to their new places and the track bends with them.
  function settle(instant) {
    cancelAnimationFrame(raf);
    var from = {}, t0 = performance.now(), ms = 280;
    seq.forEach(function (id) { from[id] = Object.assign({}, live[id] || goal[id]); });
    var still = instant || calm.matches || document.hidden || !seq.some(function (id) { return Math.abs(from[id].bx - goal[id].bx) + Math.abs(from[id].by - goal[id].by) + Math.abs(from[id].x - goal[id].x) + Math.abs(from[id].y - goal[id].y) > 0.5; });
    (function step(t) {
      var f = still ? 1 : Math.min(1, Math.max(0, (t - t0) / ms)), k = 1 - Math.pow(1 - f, 4), next = {};
      seq.forEach(function (id) {
        var a = from[id], b = goal[id], o = { row: b.row };
        ["bx", "by", "x", "y"].forEach(function (p) { o[p] = a[p] + (b[p] - a[p]) * k; });
        next[id] = o;
      });
      live = next; place();
      if (f < 1) raf = requestAnimationFrame(step);
    })(t0);
  }

  /* ---------- Sign and player ---------- */
  var shown = null;
  function renderSign() {
    var e = now(), l = e ? LINES[e.source] : { c: INK, on: "#FFFFFF" }, root = document.documentElement.style;
    if (shown && shown !== l.c && !calm.matches && $("wipe").animate) {
      var w = $("wipe"); w.style.background = shown;
      w.animate([{ clipPath: "polygon(0 0,calc(100% + 400px) 0,100% 100%,0 100%)", transform: "none", visibility: "visible" }, { clipPath: "polygon(100% 0,calc(100% + 400px) 0,100% 100%,calc(100% - 400px) 100%)", visibility: "visible" }], { duration: 420, easing: "cubic-bezier(.16,1,.3,1)" });
    }
    shown = l.c;
    root.setProperty("--line", l.c); root.setProperty("--on-line", l.on);
    document.querySelector('meta[name="theme-color"]').content = l.c;
    $("np-cover").innerHTML = e ? cover(e.album) : "";
    $("np-title").textContent = e ? e.title : "Nothing is playing";
    $("np-title").dataset.size = !e || e.title.length <= 18 ? "l" : e.title.length <= 34 ? "m" : "s";
    $("np-artist").textContent = e ? e.artist : "Add a song to start the music.";
    $("np-album").innerHTML = e ? badge(e.source) + "<span>" + esc(e.album) + "</span>" : "";
    $("mini").innerHTML = e ? "<b>" + esc(e.title) + "</b> " + esc(e.artist) : "Nothing is playing";
    var i = idx(), n = S.queue[i + 1] || (S.modes.repeat ? S.queue[0] : null);
    $("then").innerHTML = !e ? "" : S.modes.single ? "<span>Stops after this song</span>" : S.modes.random && S.queue[i + 1] ? "<span>Next: a random song</span>" : n ? "<span>Next: <b>" + esc(n.title) + "</b></span>" : "<span>Last song in the queue</span>";
    ["prev", "play", "next", "seek"].forEach(function (id) { $(id).disabled = !e; });
    $("play").setAttribute("aria-label", S.playing ? "Pause" : "Play");
    $("play-i").setAttribute("href", S.playing ? "#i-pause" : "#i-play");
    document.title = e ? e.title + " · " + M.room : M.room;
    renderVolume(); renderPos();
  }
  function fill(el, f) { el.style.setProperty("--f", f); }
  function renderPos() {
    var e = now(), len = e ? e.lengthMs : 1, s = $("seek");
    s.max = Math.round(len / 1000); if (!seeking) s.value = S.pos / 1000;
    var at = seeking ? s.value * 1000 : S.pos;
    fill(s, e ? at / len : 0); s.setAttribute("aria-valuetext", clock(at) + " of " + clock(e ? len : 0));
    $("t-pos").textContent = clock(at); $("t-len").textContent = clock(e ? len : 0);
  }
  function renderVolume() {
    var v = S.muted ? 0 : S.volume;
    $("vol").value = v; fill($("vol"), v / 100); $("vol-n").textContent = S.muted ? "Off" : v;
    $("mute").setAttribute("aria-pressed", S.muted); $("mute").setAttribute("aria-label", S.muted ? "Unmute" : "Mute");
    $("mute-i").setAttribute("href", S.muted ? "#i-mute" : "#i-vol");
  }
  var MODES = [
    ["repeat", "Repeat", "Repeat on: the queue starts over at the end.", "Repeat off."],
    ["random", "Random", "Random on: songs play in any order.", "Random off."],
    ["single", "Single", "Single on: the music stops after this song.", "Single off."],
    ["consume", "Consume", "Consume on: songs leave the queue once played.", "Consume off: played songs stay in the queue."]
  ];
  $("modes").innerHTML = MODES.map(function (m) { return '<button type="button" class="mode" data-mode="' + m[0] + '" title="' + m[2] + '">' + icon(m[0]) + m[1] + "</button>"; }).join("");
  function renderModes() { MODES.forEach(function (m) { $("modes").querySelector("[data-mode=" + m[0] + "]").setAttribute("aria-pressed", !!S.modes[m[0]]); }); }

  var ready = false;
  function sync() {
    if (S.moving && S.queue.findIndex(function (e) { return e.tlid === S.moving; }) <= idx()) S.moving = null;
    renderSign(); renderModes(); renderStops(); measure(); settle(!ready); ready = true;
    $("shuffle").disabled = S.queue.length - idx() < 3; $("clear").disabled = S.queue.length - idx() < 2;
  }

  /* ---------- Search ---------- */
  var pool = M.search.tracks.concat(M.queue).filter(function (t, i, a) { return a.findIndex(function (u) { return u.title === t.title && u.artist === t.artist && u.source === t.source; }) === i; });
  function norm(s) { return s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/gi, "d").toLowerCase(); }
  function hits() {
    var q = norm(S.q.trim());
    if (q === M.search.query) return M.search;
    var has = function (s) { return norm(s).indexOf(q) >= 0; };
    return {
      tracks: q ? pool.filter(function (t) { return has(t.title) || has(t.artist) || has(t.album); }) : [],
      artists: q ? M.search.artists.filter(function (a) { return has(a.name); }) : [],
      albums: q ? M.search.albums.filter(function (a) { return has(a.title) || has(a.artist); }) : []
    };
  }
  function visible(x) { return S.show[x.source] && S.status[x.source] === "done"; }
  var STAT = { done: "Done", searching: "Searching", failed: "Failed", cancelled: "Cancelled", idle: "Ready" };
  function renderSources() {
    $("sources").innerHTML = M.sources.map(function (s) {
      var l = LINES[s.scheme], st = S.status[s.scheme], ms = s.ms && st === "done" ? " " + (s.ms / 1000).toFixed(2).replace(/0$/, "") + " s" : "";
      return '<button type="button" class="src ' + st + '" data-src="' + s.scheme + '" aria-pressed="' + S.show[s.scheme] + '" style="--c:' + l.c + ";--on:" + l.on + ";--pale:" + l.pale + '">' +
        '<span class="badge" aria-hidden="true">' + l.code + '</span><span class="src-t"><b>' + esc(s.name) + "</b><span>" + STAT[st] + ms + '</span></span><span class="tick">' + icon("check") + '</span><span class="src-l" aria-hidden="true"><i></i></span></button>';
    }).join("");
    var busy = M.sources.filter(function (s) { return S.status[s.scheme] === "searching"; }), bad = M.sources.filter(function (s) { return S.status[s.scheme] === "failed" || S.status[s.scheme] === "cancelled"; });
    var names = function (a) { return a.map(function (s) { return s.name; }).join(" and "); };
    $("notes").innerHTML = (busy.length ? '<p><span>Still searching ' + esc(names(busy)) + '.</span><button type="button" class="tool" data-do="cancel">Cancel search</button></p>' : "") +
      bad.map(function (s) { return "<p><span>" + esc(s.name) + (S.status[s.scheme] === "failed" ? " did not answer." : " was cancelled.") + '</span><button type="button" class="tool" data-do="retry" data-src="' + s.scheme + '">Retry ' + esc(s.name) + '</button></p>'; }).join("");
  }
  function mark(text) {
    var q = S.q.trim(), i = q ? text.toLowerCase().indexOf(q.toLowerCase()) : -1;
    return i < 0 ? esc(text) : esc(text.slice(0, i)) + "<mark>" + esc(text.slice(i, i + q.length)) + "</mark>" + esc(text.slice(i + q.length));
  }
  var list = { tracks: [] };
  function renderFound() {
    var h = hits(), queued = function (t) { return S.queue.some(function (e) { return e.title === t.title && e.artist === t.artist && e.source === t.source; }); };
    var tr = list.tracks = h.tracks.filter(visible), ar = h.artists.filter(visible), al = h.albums.filter(visible), out = "";
    if (tr.length) out += '<section class="f-tracks"><h2>Tracks</h2><ul>' + tr.map(function (t, i) {
      return '<li class="hit">' + cover(t.album) + '<div class="txt"><p class="t">' + mark(t.title) + '</p><p class="a">' + mark(t.artist) + '<span class="alb">, ' + esc(t.album) + '</span></p><p class="meta">' + badge(t.source) +
        '<span class="len">' + clock(t.lengthMs) + "</span>" + (queued(t) ? '<span class="inq">' + icon("check") + "In queue</span>" : "") + '</p></div><div class="adds">' +
        [["now", "play", "Now", "Play " + t.title + " now"], ["next", "insert", "Next", "Play " + t.title + " next"], ["end", "append", "End", "Add " + t.title + " to the end of the queue"]].map(function (b) {
          return '<button type="button" data-add="' + b[0] + '" data-i="' + i + '" aria-label="' + esc(b[3]) + '" title="' + esc(b[3]) + '">' + icon(b[1]) + "<span>" + b[2] + "</span></button>";
        }).join("") + "</div></li>";
    }).join("") + "</ul></section>";
    var side = "";
    if (ar.length) side += "<section><h2>Artists</h2><ul>" + ar.map(function (a) {
      return '<li><button type="button" class="row" data-q="' + esc(a.name) + '">' + badge(a.source) + '<span class="txt"><span class="t">' + mark(a.name) + '</span><span class="a">' + a.albums + (a.albums === 1 ? " album" : " albums") + "</span></span></button></li>";
    }).join("") + "</ul></section>";
    if (al.length) side += "<section><h2>Albums</h2><ul>" + al.map(function (a) {
      return '<li><button type="button" class="row" data-q="' + esc(a.title) + '">' + cover(a.title) + '<span class="txt"><span class="t">' + mark(a.title) + '</span><span class="a">' + mark(a.artist) + '</span><span class="meta">' + badge(a.source) + '<span class="len">' + a.year + ", " + a.tracks + " tracks</span></span></span></button></li>";
    }).join("") + "</ul></section>";
    if (side) out += '<div class="f-side">' + side + "</div>";
    if (!out) {
      var hidden = h.tracks.some(function (t) { return !S.show[t.source]; }), busy = scheme.some(function (s) { return S.status[s] === "searching"; });
      out = !S.q.trim() ? '<p class="none">Type a song, an artist or an album.</p>' : '<p class="none">' + (hidden ? "The songs found are in sources you switched off. Switch one on above." : busy ? "Nothing yet. Songs appear as each source answers." : "No songs match “" + esc(S.q.trim()) + "”. Check the spelling or try the artist.") + "</p>";
    }
    $("found").innerHTML = out;
  }
  var jobs = [];
  function search(q) {
    S.q = q; jobs.forEach(clearTimeout); jobs = [];
    var on = !!q.trim();
    M.sources.forEach(function (s) {
      S.status[s.scheme] = on ? "searching" : "idle";
      if (on && s.status !== "searching") jobs.push(setTimeout(function () { S.status[s.scheme] = s.status; renderSources(); renderFound(); }, s.ms || 900));
    });
    $("clearq").hidden = !on; renderSources(); renderFound();
  }

  /* ---------- Views ---------- */
  function view() {
    var h = location.hash, v = h === "#search" ? "search" : "home", was = document.body.dataset.view;
    document.body.dataset.view = v; $("results").hidden = v !== "search";
    $("swap").setAttribute("href", v === "search" ? "#" : "#search");
    $("swap-t").textContent = v === "search" ? "Queue" : "Search"; $("swap-i").setAttribute("href", v === "search" ? "#i-queue" : "#i-search");
    if (v === "search") {
      if (!$("q").value) { $("q").value = S.q = M.search.query; M.sources.forEach(function (s) { S.status[s.scheme] = s.status; }); }
      $("clearq").hidden = false; renderSources(); renderFound();
      if (was !== "search") scrollTo(0, 0);
      $("q").focus({ preventScroll: true });
    }
    measure(); settle(true);
    if (h === "#queue") { $("queue-panel").scrollIntoView(); $("queue-h").focus({ preventScroll: true }); }
    else if (v === "home" && was === "search") scrollTo(0, 0);
  }
  function leaveSearch() { location.hash = ""; view(); $("swap").offsetParent ? $("swap").focus({ preventScroll: true }) : $("queue-h").focus({ preventScroll: true }); }
  addEventListener("hashchange", view);

  /* ---------- Events ---------- */
  $("play").onclick = function () { S.playing = !S.playing; renderSign(); renderTimes(); };
  $("next").onclick = function () { advance(false); };
  $("prev").onclick = previous;
  var seeking = false;
  $("seek").addEventListener("input", function () { seeking = true; renderPos(); });
  $("seek").addEventListener("change", function () { S.pos = $("seek").value * 1000; seeking = false; renderPos(); renderTimes(); drawNow(); });
  $("vol").addEventListener("input", function () { S.volume = +$("vol").value; S.muted = false; renderVolume(); });
  $("mute").onclick = function () { S.muted = !S.muted; renderVolume(); };
  $("modes").onclick = function (ev) {
    var b = ev.target.closest("[data-mode]"); if (!b) return;
    var m = MODES.find(function (x) { return x[0] === b.dataset.mode; }); S.modes[m[0]] = !S.modes[m[0]];
    sync(); toast(S.modes[m[0]] ? m[2] : m[3]);
  };
  $("shuffle").onclick = function () {
    var back = snapshot(), i = idx() + 1, rest = S.queue.splice(i);
    for (var k = rest.length - 1; k > 0; k--) { var j = Math.floor(Math.random() * (k + 1)), t = rest[k]; rest[k] = rest[j]; rest[j] = t; }
    S.queue = S.queue.concat(rest); sync(); toast("Shuffled the songs to come.", back);
  };
  $("clear").onclick = function () { var back = snapshot(), n = S.queue.length; S.queue = S.queue.filter(function (e) { return e.tlid === S.cur; }); n -= S.queue.length; sync(); renderFound(); toast("Cleared " + n + (n === 1 ? " song." : " songs."), function () { back(); renderFound(); }); };

  stops.addEventListener("click", function (ev) {
    var b = ev.target.closest("[data-act]"); if (!b) return;
    var id = +b.closest(".stop").dataset.tlid, i = S.queue.findIndex(function (e) { return e.tlid === id; }), a = b.dataset.act;
    if (a === "play") { if (id === S.cur) $("play").click(); else go(id); }
    if (a === "remove") removeEntry(id);
    if (a === "grip" && !dragged) { S.moving = S.moving === id ? null : id; sync(); }
    if (a === "up") moveTo(id, i - 1);
    if (a === "down") moveTo(id, i + 1);
    if (a === "first") { moveTo(id, idx() + 1); S.moving = null; sync(); nodes[id].querySelector(".grip").focus({ preventScroll: true }); }
  });
  stops.addEventListener("keydown", function (ev) {
    var g = ev.target.closest(".grip"), d = { ArrowUp: -1, ArrowLeft: -1, ArrowDown: 1, ArrowRight: 1 }[ev.key]; if (!g || !d) return;
    ev.preventDefault();
    var id = +g.closest(".stop").dataset.tlid;
    if (moveTo(id, S.queue.findIndex(function (e) { return e.tlid === id; }) + d)) g.scrollIntoView({ block: "nearest" });
  });

  // Drag: the station jumps to the nearest stop on the line and the track re-forms around it.
  var start = null, dragged = false;
  stops.addEventListener("pointerdown", function (ev) {
    var g = ev.target.closest(".grip"); dragged = false; if (!g || ev.button) return;
    start = { id: +g.closest(".stop").dataset.tlid, x: ev.clientX, y: ev.clientY };
    if (ev.pointerType === "mouse") ev.preventDefault();
    g.focus({ preventScroll: true });
  });
  addEventListener("pointermove", function (ev) {
    if (!start) return;
    if (!S.drag) { if (Math.hypot(ev.clientX - start.x, ev.clientY - start.y) < 7) return; S.drag = start.id; S.moving = null; dragged = true; document.body.classList.add("dragging"); sync(); }
    var box = $("map").getBoundingClientRect(), x = ev.clientX - box.left, y = ev.clientY - box.top + $("map").scrollTop, best = null, bd = 1e9;
    seq.forEach(function (id, k) {
      if (id === END || k <= idx()) return;
      var g = goal[id], li = nodes[id], d = geo.vertical ? Math.abs(g.by + li.offsetHeight / 2 - y) : Math.hypot(g.bx + li.offsetWidth / 2 - x, g.by + li.offsetHeight / 2 - y);
      if (d < bd) { bd = d; best = k; }
    });
    if (best !== null) moveTo(S.drag, best, true);
    if (!wide.matches) { if (ev.clientY < 90) scrollBy(0, -14); else if (ev.clientY > $("player").getBoundingClientRect().top - 40) scrollBy(0, 14); }
  });
  function drop() {
    if (S.drag) { var id = S.drag, e = nodes[id]; S.drag = null; document.body.classList.remove("dragging"); sync(); e.querySelector(".grip").focus({ preventScroll: true }); say("Moved. Now number " + (S.queue.findIndex(function (q) { return q.tlid === id; }) - idx()) + " to come."); }
    start = null;
  }
  addEventListener("pointerup", drop); addEventListener("pointercancel", drop);

  var typing;
  $("q").addEventListener("input", function () { clearTimeout(typing); var v = $("q").value; typing = setTimeout(function () { if (document.body.dataset.view !== "search") location.hash = "#search"; search(v); }, 180); });
  $("q").addEventListener("focus", function () { if (document.body.dataset.view !== "search" && $("q").value) location.hash = "#search"; });
  $("find").addEventListener("submit", function (ev) { ev.preventDefault(); if (document.body.dataset.view !== "search") location.hash = "#search"; else if ($("q").value !== S.q) search($("q").value); $("q").blur(); });
  $("clearq").onclick = function () { $("q").value = ""; search(""); $("q").focus(); };
  $("back").onclick = leaveSearch;
  $("brand").onclick = function (ev) { ev.preventDefault(); if (document.body.dataset.view === "search") leaveSearch(); else scrollTo(0, 0); };
  $("swap").onclick = function (ev) { if (document.body.dataset.view === "search") { ev.preventDefault(); leaveSearch(); } };
  $("sources").onclick = function (ev) { var b = ev.target.closest("[data-src]"); if (!b) return; var s = b.dataset.src; S.show[s] = !S.show[s]; renderSources(); renderFound(); $("sources").querySelector('[data-src="' + s + '"]').focus(); };
  $("notes").onclick = function (ev) {
    var b = ev.target.closest("[data-do]"); if (!b) return;
    if (b.dataset.do === "cancel") { jobs.forEach(clearTimeout); scheme.forEach(function (s) { if (S.status[s] === "searching") S.status[s] = "cancelled"; }); }
    else { var s = b.dataset.src, end = M.sources.find(function (x) { return x.scheme === s; }).status; S.status[s] = "searching"; if (end !== "searching") jobs.push(setTimeout(function () { S.status[s] = end; renderSources(); renderFound(); }, 1500)); }
    renderSources(); renderFound(); $("q").focus({ preventScroll: true });
  };
  $("found").onclick = function (ev) {
    var a = ev.target.closest("[data-add]"), r = ev.target.closest("[data-q]");
    if (a) { var how = a.dataset.add, i = a.dataset.i; add(list.tracks[i], how); var f = $("found").querySelector('[data-add="' + how + '"][data-i="' + i + '"]'); if (f) f.focus({ preventScroll: true }); }
    if (r) { $("q").value = r.dataset.q; search(r.dataset.q); $("q").focus({ preventScroll: true }); if (!wide.matches) scrollTo(0, 0); }
  };
  addEventListener("keydown", function (ev) {
    if (ev.key === "/" && !/INPUT/.test(document.activeElement.tagName)) { ev.preventDefault(); location.hash = "#search"; $("q").focus(); }
    if (ev.key === "Escape") { if (S.moving) { S.moving = null; sync(); } else if (document.body.dataset.view === "search") leaveSearch(); }
  });

  /* ---------- Clock ---------- */
  var last = performance.now();
  setInterval(function () {
    var t = performance.now(), d = t - last; last = t;
    if (!S.playing || !now()) return;
    S.pos += d;
    if (S.pos >= now().lengthMs) return advance(true);
    renderPos(); renderTimes(); drawNow();
  }, 250);

  $("room").textContent = M.room;
  $("listeners").textContent = M.listeners + " listening";
  if (window.IntersectionObserver) new IntersectionObserver(function (es) { document.body.classList.toggle("past", !es[0].isIntersecting); }).observe($("np-title"));
  sync(); view();
  var size = "";
  new ResizeObserver(function () {
    var m = $("map"), k = m.clientWidth + "x" + (wide.matches ? m.clientHeight : 0);
    if (k !== size) { size = k; measure(); settle(true); }
  }).observe($("map"));
  if (document.fonts) document.fonts.ready.then(function () { measure(); settle(true); });
})();
