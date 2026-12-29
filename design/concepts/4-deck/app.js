(function () {
  "use strict";
  var M = window.MOCK, A = window.ART;
  var $ = function (id) { return document.getElementById(id); };
  var calm = matchMedia("(prefers-reduced-motion: reduce)");
  var wide = matchMedia("(min-width: 1180px)");

  var S = {
    queue: M.queue.map(function (t) { return Object.assign({}, t); }),
    cur: M.currentTlid, pos: M.positionMs, playing: M.state === "playing",
    volume: M.volume, muted: M.muted, modes: Object.assign({}, M.modes),
    view: "player", moving: null,
    query: M.search.query, results: M.search,
    sources: M.sources.map(function (s) { return Object.assign({ on: true }, s); })
  };
  var nextId = 100, volumeFlash = 0;

  // ---------- Icons: one 24px set, 2px round strokes ----------
  var P = {
    prev: '<path class="f" d="M19 5v14L8.5 12zM5 5h2.4v14H5z"/>', next: '<path class="f" d="M5 5v14l10.5-7zM16.6 5H19v14h-2.4z"/>',
    play: '<path class="f" d="M7 4.5v15L19.5 12z"/>', pause: '<path class="f" d="M6 5h4.2v14H6zM13.8 5H18v14h-4.2z"/>',
    mute: '<path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5zM16 9.5l5 5M21 9.5l-5 5"/>',
    repeat: '<path d="M4 11V9.5A2.5 2.5 0 0 1 6.5 7H19M16 4l3 3-3 3M20 13v1.5a2.5 2.5 0 0 1-2.5 2.5H5M8 20l-3-3 3-3"/>',
    random: '<path d="M3 7h3.5L15 17h5M3 17h3.5l2.3-2.7M12.8 9.6 15 7h5M17.5 4.5 20 7l-2.5 2.5M17.5 14.5 20 17l-2.5 2.5"/>',
    single: '<path d="M4 5v14M20 5v14M10 9.5 12.5 8v8.5"/>',
    consume: '<path d="M6 4h12v9M6 4v9M6 17v.01M10 16v.01M14 17v.01M18 16v.01M8 20.5v.01M12 20v.01M16 20.5v.01M10 8.5h4"/>',
    clear: '<path d="M4 6h16M4 11h9M4 16h6M15 14l5 5M20 14l-5 5"/>', x: '<path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>',
    grip: '<path d="M6 8.5h12M6 12h12M6 15.5h12"/>', up: '<path d="M12 19V6M6.5 11 12 5.5l5.5 5.5"/>', down: '<path d="M12 5v13M6.5 13l5.5 5.5 5.5-5.5"/>',
    check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>', search: '<path d="M10.5 17a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13zM15.5 15.5 20.5 20.5"/>',
    list: '<path d="M4 6.5h16M4 12h16M4 17.5h10"/>', dial: '<path d="M12 20a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM12 12l3.5-4.5"/>',
    after: '<path d="M4 5.5h9M4 18.5h16M4 12h11M17.5 8.5 21 12l-3.5 3.5"/>', end: '<path d="M4 5.5h16M4 11h16M4 17.5h6M17 14.5v6M14 17.5h6"/>',
    wait: '<path d="M7 4h10M7 20h10M8 4c0 5 8 6 8 16M16 4c0 5-8 6-8 16"/>', fail: '<path d="M12 4 21 19.5H3zM12 10v4M12 16.8v.01"/>', person: '<path d="M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.5 20.5c.6-4 3.6-6 7.5-6s6.9 2 7.5 6"/>'
  };
  function icon(n) { return '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true">' + P[n] + "</svg>"; }
  document.querySelectorAll("[data-icon]").forEach(function (el) { el.innerHTML = icon(el.dataset.icon); });

  // ---------- Helpers ----------
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function time(ms) { var s = Math.floor(ms / 1000); return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0"); }
  function plural(n, w) { return n + " " + w + (n === 1 ? "" : "s"); }
  function index() { return S.queue.findIndex(function (t) { return t.tlid === S.cur; }); }
  function current() { return S.queue[index()] || null; }
  function source(scheme) { return S.sources.find(function (s) { return s.scheme === scheme; }); }
  function same(a, b) { return a.title === b.title && a.artist === b.artist; }
  function fold(s) { return s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D").toLowerCase(); }
  function say(text) { $("live").textContent = ""; setTimeout(function () { $("live").textContent = text; }, 30); }

  // ---------- Playback ----------
  function start(tlid, keepPaused) {
    S.cur = tlid; S.pos = 0;
    if (!keepPaused) S.playing = true;
    if (tlid === null) S.playing = false;
    render(true);
    var t = current();
    if (t) say((S.playing ? "Playing " : "Ready: ") + t.title + " by " + t.artist);
  }
  function advance(natural) {
    var i = index(), t = S.queue[i], to = null;
    if (!t) return S.queue.length ? start(S.queue[0].tlid) : null;
    if (natural && S.modes.single) {
      if (S.modes.repeat) return start(t.tlid);
      S.pos = 0; S.playing = false; return render();
    }
    var others = S.queue.filter(function (q) { return q !== t; });
    if (S.modes.random && others.length) to = others[Math.floor(Math.random() * others.length)];
    else to = S.queue[i + 1] || (S.modes.repeat ? S.queue[0] : null);
    if (S.modes.consume) { S.queue.splice(i, 1); if (to === t) to = null; }
    start(to ? to.tlid : null, !S.playing);
  }
  function previous() {
    var i = index();
    if (i > 0) start(S.queue[i - 1].tlid, !S.playing);
    else { S.pos = 0; render(); }
  }
  function toggle() {
    if (!current()) { if (S.queue.length) start(S.queue[0].tlid); return; }
    S.playing = !S.playing; render();
  }
  function setVolume(v) {
    S.volume = Math.max(0, Math.min(100, Math.round(v)));
    S.muted = false; volumeFlash = performance.now() + 1100;
    renderVolume(); drawLcd(); setTimeout(drawLcd, 1150);
  }

  // ---------- Queue edits ----------
  var undoState = null, toastTimer;
  function toast(text, undoable) {
    $("toastText").textContent = text; $("undo").hidden = !undoable; $("toast").hidden = false; say(text);
    clearTimeout(toastTimer); toastTimer = setTimeout(function () { $("toast").hidden = true; }, undoable ? 7000 : 2600);
  }
  function snapshot() { undoState = { queue: S.queue.slice(), cur: S.cur, pos: S.pos, playing: S.playing }; }
  function remove(tlid) {
    var i = S.queue.findIndex(function (t) { return t.tlid === tlid; }), t = S.queue[i];
    snapshot();
    S.queue.splice(i, 1);
    if (tlid === S.cur) { var n = S.queue[i]; S.cur = n ? n.tlid : null; S.pos = 0; if (!n) S.playing = false; }
    render(true);
    var near = S.queue[Math.min(i, S.queue.length - 1)];
    focusKey(near ? "remove-" + near.tlid : null);
    toast("Removed " + t.title, true);
  }
  function move(tlid, to, key) {
    var i = S.queue.findIndex(function (t) { return t.tlid === tlid; });
    to = Math.max(0, Math.min(S.queue.length - 1, to));
    if (i === to) return;
    var t = S.queue.splice(i, 1)[0]; S.queue.splice(to, 0, t);
    render(true); focusKey(key || "grip-" + tlid);
    say(t.title + ", position " + (to + 1) + " of " + S.queue.length);
  }
  function add(track, where) {
    var t = { tlid: nextId++, title: track.title, artist: track.artist, album: track.album, lengthMs: track.lengthMs, source: track.source };
    var i = index();
    if (where === "end") S.queue.push(t); else S.queue.splice(i + 1, 0, t);
    if (where === "now") start(t.tlid); else render(true);
    toast(where === "now" ? "Playing " + t.title : where === "next" ? t.title + " plays next" : t.title + " added to the end");
  }
  function focusKey(k) { var el = k && document.querySelector('[data-key="' + k + '"]'); if (el) el.focus({ preventScroll: false }); }

  // ---------- Rendering ----------
  function render(moved) {
    renderBay(); renderQueue(moved); renderControls(); renderVolume(); renderResults(); renderNow();
  }
  function cartridge(t, spent) {
    var ink = A.inks(t.album, spent);
    return '<span class="shell" style="--shell:' + ink[3] + '"><span class="ribs"></span><span class="print" style="--paper:' + ink[0] + ";--dark:" + ink[2] + '">' +
      A.label(t.album, 40, spent) + "<b>" + esc(t.title) + "</b></span></span>";
  }
  // Cartridges keep their DOM node so that a track change really travels: one rises, the next one seats.
  function renderBay() {
    var bay = $("bay"), at = index(), seen = {}, before = bay.dataset.cur;
    S.queue.forEach(function (t, i) {
      var li = bay.querySelector('[data-cart="' + t.tlid + '"]');
      if (!li) { li = document.createElement("li"); li.dataset.cart = t.tlid; li.innerHTML = '<button type="button"></button>'; }
      var spent = i < at, b = li.firstChild, state = i === at ? "now" : spent ? "spent" : "next";
      if (li.dataset.state !== state) {
        if ((li.dataset.state === "spent") !== spent || !b.firstChild) b.innerHTML = cartridge(t, spent);
        li.dataset.state = state;
      }
      b.setAttribute("aria-label", (state === "now" ? "Now playing: " : "Play ") + t.title + " by " + t.artist);
      if (state === "now") b.setAttribute("aria-current", "true"); else b.removeAttribute("aria-current");
      if (bay.children[i] !== li) bay.insertBefore(li, bay.children[i] || null);
      seen[t.tlid] = 1;
    });
    Array.from(bay.children).forEach(function (li) { if (!seen[li.dataset.cart]) li.remove(); });
    if (before !== String(S.cur)) { bay.dataset.cur = S.cur; seat(before !== undefined); }
  }
  function seat(smooth) {
    var li = $("bay").querySelector('[data-state="now"]');
    if (li) $("bay").scrollTo({ left: li.offsetLeft - ($("bay").clientWidth - li.offsetWidth) / 2, behavior: smooth && !calm.matches ? "smooth" : "auto" });
  }

  function row(t, state) {
    var moving = S.moving === t.tlid, id = t.tlid, name = esc(t.title);
    return '<li class="row ' + state + (moving ? " moving" : "") + '" data-id="' + id + '">' +
      '<button class="cover" data-act="play" data-key="play-' + id + '" aria-label="' + (state === "now" ? "Restart " : "Play now: ") + name + '">' + A.label(t.album, 24, state === "spent") + "<i>" + icon("play") + "</i></button>" +
      '<div class="text"><p class="t">' + name + '</p><p class="s">' + esc(t.artist) + "</p></div>" +
      '<p class="alb">' + esc(t.album) + '</p><p class="src">' + source(t.source).name + '</p><p class="len">' + time(t.lengthMs) + "</p>" +
      (moving
        ? '<div class="acts"><button class="plain" data-act="up" data-key="up-' + id + '" aria-label="Move ' + name + ' up">' + icon("up") + '</button><button class="plain" data-act="down" data-key="down-' + id + '" aria-label="Move ' + name + ' down">' + icon("down") + '</button><button class="plain done" data-act="grip" data-key="grip-' + id + '" aria-label="Finish moving ' + name + '">' + icon("check") + "</button></div>"
        : '<div class="acts"><button class="plain" data-act="remove" data-key="remove-' + id + '" aria-label="Remove ' + name + '">' + icon("x") + '</button><button class="plain grip" data-act="grip" data-key="grip-' + id + '" aria-label="Move ' + name + '. Arrow keys move it up or down">' + icon("grip") + "</button></div>") +
      "</li>";
  }
  function rects() {
    var o = {}; document.querySelectorAll("#queueList .row").forEach(function (r) { o[r.dataset.id] = r.getBoundingClientRect().top; }); return o;
  }
  function renderQueue(moved) {
    var box = $("queueList"), at = index(), old = moved ? rects() : {}, html = "", act = document.activeElement, key = box.contains(act) && act.dataset.key;
    var groups = [["Played", S.queue.slice(0, Math.max(0, at)), "spent"], ["Now playing", at < 0 ? [] : [S.queue[at]], "now"], ["Up next", S.queue.slice(at + 1), "next"]];
    groups.forEach(function (g) {
      if (g[1].length) html += "<h3>" + g[0] + "</h3><ol>" + g[1].map(function (t) { return row(t, g[2]); }).join("") + "</ol>";
    });
    if (!S.queue.length) html = '<div class="empty"><p>The queue is empty.</p><a class="key small" href="#search"><span class="cap">Find a song</span></a></div>';
    else if (at === S.queue.length - 1) html += '<p class="note">Nothing after this. Add a song from Search.</p>';
    box.innerHTML = html;
    if (key) { var el = box.querySelector('[data-key="' + key + '"]'); if (el) el.focus({ preventScroll: true }); }
    if (moved && !calm.matches) box.querySelectorAll(".row").forEach(function (r) {
      var d = old[r.dataset.id] - r.getBoundingClientRect().top;
      if (d) r.animate([{ transform: "translateY(" + d + "px)" }, { transform: "none" }], { duration: 240, easing: "cubic-bezier(.16,1,.3,1)" });
    });
    $("shuffle").disabled = S.queue.length - at < 3; $("clear").disabled = !S.queue.length;
  }

  var MODES = [["repeat", "Repeat", "Play the queue again when it ends"], ["random", "Random", "Pick the next track at random"], ["single", "Single", "Stop after the current track"], ["consume", "Consume", "Remove tracks once they have played"]];
  $("modes").innerHTML = MODES.map(function (m) {
    return '<button class="key latch" data-mode="' + m[0] + '" title="' + m[2] + '"><span class="cap"><i>' + icon(m[0]) + "</i><b>" + m[1] + '</b><i class="lamp"></i></span></button>';
  }).join("");
  function renderControls() {
    var p = $("play");
    if (p.dataset.on !== String(S.playing)) { p.dataset.on = S.playing; p.firstElementChild.innerHTML = icon(S.playing ? "pause" : "play"); }
    p.setAttribute("aria-label", S.playing ? "Pause" : "Play");
    $("modes").querySelectorAll("button").forEach(function (b) { b.setAttribute("aria-pressed", S.modes[b.dataset.mode]); });
  }

  // ---------- Dial ----------
  var ticks = "";
  for (var k = 0; k <= 30; k++) {
    var a = (-135 + k * 9) * Math.PI / 180, big = k % 5 === 0, r0 = big ? 84 : 88;
    ticks += '<path d="M' + (Math.sin(a) * r0).toFixed(1) + " " + (-Math.cos(a) * r0).toFixed(1) + "L" + (Math.sin(a) * 96).toFixed(1) + " " + (-Math.cos(a) * 96).toFixed(1) + '"' + (big ? ' class="big"' : "") + "/>";
  }
  $("scale").innerHTML = ticks;
  function renderVolume() {
    var d = $("dial"), n = Math.round(S.volume * 0.3);
    d.style.setProperty("--turn", (-135 + S.volume * 2.7) + "deg");
    d.classList.toggle("off", S.muted);
    d.setAttribute("aria-valuenow", S.volume);
    d.setAttribute("aria-valuetext", S.volume + " percent" + (S.muted ? ", muted" : ""));
    Array.from($("scale").children).forEach(function (t, i) { t.classList.toggle("lit", S.volume > 0 && i <= n); });
    $("mute").setAttribute("aria-pressed", S.muted);
  }
  (function () {
    var d = $("dial"), last = null, raw = 0;
    function angle(e) { var b = d.getBoundingClientRect(); return Math.atan2(e.clientY - b.top - b.height / 2, e.clientX - b.left - b.width / 2) * 180 / Math.PI; }
    d.addEventListener("pointerdown", function (e) { d.setPointerCapture(e.pointerId); last = angle(e); raw = S.volume; d.classList.add("held"); d.focus({ preventScroll: true }); e.preventDefault(); });
    d.addEventListener("pointermove", function (e) {
      if (last === null) return;
      var now = angle(e), diff = now - last;
      if (diff > 180) diff -= 360; if (diff < -180) diff += 360;
      last = now; raw = Math.max(0, Math.min(100, raw + diff / 2.7)); setVolume(raw);
    });
    ["pointerup", "pointercancel"].forEach(function (n) { d.addEventListener(n, function () { last = null; d.classList.remove("held"); }); });
    d.addEventListener("wheel", function (e) { e.preventDefault(); setVolume(S.volume + (e.deltaY < 0 ? 2 : -2)); }, { passive: false });
    d.addEventListener("keydown", function (e) {
      var step = { ArrowUp: 2, ArrowRight: 2, ArrowDown: -2, ArrowLeft: -2, PageUp: 10, PageDown: -10, Home: -100, End: 100 }[e.key];
      if (step) { e.preventDefault(); setVolume(S.volume + step); }
    });
  })();

  // ---------- Display ----------
  var lcd = $("lcd"), ctx = lcd.getContext("2d"), INKC = "#1b3a2c", wipe = 0, prevFrame = null, lastTrack, size = [0, 0, 2];
  var SEG = ["abcdef", "bc", "abged", "abgcd", "fgbc", "afgcd", "afgedc", "abc", "abcdefg", "abcfgd"];
  function digit(n, x, y, w, h, t) {
    var m = Math.floor((h - t) / 2), s = {
      a: [1, 0, w - 2, t], g: [1, m, w - 2, t], d: [1, h - t, w - 2, t], f: [0, 1, t, m - 0], b: [w - t, 1, t, m - 0], e: [0, m + 1, t, h - m - 2], c: [w - t, m + 1, t, h - m - 2]
    };
    Object.keys(s).forEach(function (k) { var r = s[k]; ctx.globalAlpha = SEG[n].indexOf(k) >= 0 ? 1 : 0.07; ctx.fillRect(x + r[0], y + r[1], r[2], r[3]); });
    ctx.globalAlpha = 1;
  }
  // Large segment numerals; returns the width used.
  function numerals(text, x, y, h) {
    var w = Math.round(h * 0.55), t = h > 20 ? 3 : 2, x0 = x;
    text.split("").forEach(function (c) {
      if (c === ":") { ctx.fillRect(x, y + Math.round(h * 0.28), t, t); ctx.fillRect(x, y + Math.round(h * 0.66), t, t); x += t + 2; }
      else { digit(+c, x, y, w, h, t); x += w + 2; }
    });
    return x - x0 - 2;
  }
  var MINI = { done: ["....#", "...#.", "#.#..", ".#..."], failed: ["#...#", ".#.#.", "..#..", ".#.#.", "#...#"], cancelled: [".....", ".....", "#####"] };
  function sourceLine(s, x, y, w, active) {
    if (active) { ctx.fillRect(x - 2, y - 2, w + 3, 11); ctx.globalCompositeOperation = "destination-out"; }
    var g = MINI[s.status];
    if (g) g.forEach(function (r, j) { for (var i = 0; i < 5; i++) if (r[i] === "#") ctx.fillRect(x + i, y + 1 + j, 1, 1); });
    else { var f = calm.matches ? 2 : 1 + Math.floor(performance.now() / 300) % 3; for (var i = 0; i < 3; i++) if (i < f) ctx.fillRect(x + i * 2, y + 5, 1, 2); }
    A.draw(ctx, A.fit(s.name, 1, w - 9), x + 8, y, 1);
    ctx.globalCompositeOperation = "source-over";
  }
  function art(album, x, y, n) {
    var on = A.bit(album, n);
    for (var j = 0; j < n; j++) for (var i = 0; i < n; i++) if (on(i, j)) ctx.fillRect(x + i, y + j, 1, 1);
  }
  function title(text, x, y, w, h, max) {
    for (var s = max; s >= 1; s--) {
      var lines = A.wrap(text, s, w, Math.max(1, Math.floor((h + 2 * s) / (11 * s))));
      if (lines) { lines.forEach(function (l, i) { A.draw(ctx, l, x, y + i * 11 * s, s); }); return lines.length * 11 * s; }
    }
    A.draw(ctx, A.fit(text, 1, w), x, y, 1); return 11;
  }
  function progress(x, y, w, h, len) {
    var f = Math.round(w * Math.min(1, S.pos / len));
    for (var i = 0; i < w; i += 3) if (i > f) ctx.fillRect(x + i, y + Math.floor(h / 2), 1, 1);
    ctx.fillRect(x, y, f, h); ctx.fillRect(x + Math.min(f, w - 2), y - (h > 1 ? 2 : 1), 2, h > 1 ? h + 4 : 3);
  }
  function drawFrame(W, H, mini) {
    var t = current(), flash = performance.now() < volumeFlash;
    ctx.fillStyle = INKC;
    if (!t) {
      var m = mini ? 1 : 2;
      A.draw(ctx, "Nothing playing", 5, mini ? 5 : Math.round(H / 2) - 16, m);
      A.draw(ctx, S.queue.length ? "Press play to start" : "Add a song from Search", 5, mini ? 18 : Math.round(H / 2) + 8, 1);
      return null;
    }
    if (mini) {
      var c = H - 6; art(t.album, 2, 3, c);
      var right = flash ? "Vol " + S.volume : S.muted ? "Muted" : time(S.pos), rw = A.measure(right, 1);
      A.draw(ctx, A.fit(t.title, 1, W - c - rw - 14), c + 7, 4, 1);
      A.draw(ctx, right, W - rw - 3, 4, 1);
      A.draw(ctx, A.fit(t.artist, 1, W - c - 12), c + 7, 15, 1);
      progress(c + 7, H - 4, W - c - 10, 1, t.lengthMs);
      return null;
    }
    var state = S.playing ? "Playing" : "Paused", vol = S.muted ? "Muted" : "Vol " + S.volume;
    if (S.playing) for (var i = 0; i < 4; i++) ctx.fillRect(5 + i, 4 + i, 1, 7 - 2 * i); else { ctx.fillRect(4, 4, 2, 7); ctx.fillRect(8, 4, 2, 7); }
    A.draw(ctx, state, 14, 4, 1); A.draw(ctx, vol, W - 4 - A.measure(vol, 1), 4, 1);
    var x, y, w, src = source(t.source);
    ctx.fillRect(4, 14, W - 8, 1);
    var py = H - 9; progress(4, py, W - 8, 3, t.lengthMs);
    if (W > 230 && H >= 134) {
      var C = Math.min(106, H - 36); art(t.album, 4, 19, C);
      x = C + 14; w = W - x - 4; y = 22;
      y += title(t.title, x, y, w, 44, 3) + 3;
      A.draw(ctx, A.fit(t.artist, 1, w), x, y, 1); A.draw(ctx, A.fit(t.album, 1, w), x, y + 12, 1);
      var by = 19 + C - 28;
      readout(t, x, by, 27, flash, w);
      var sx = W - 4 - 68;
      S.sources.forEach(function (s, i) { sourceLine(s, sx, 19 + C - 43 + i * 12, 67, s === src); });
    } else if (H < 134) {
      // Short phones: cover beside the text, and only the playing source.
      var K = Math.max(24, H - 34); art(t.album, 4, 19, K);
      x = K + 11; w = W - x - 4; y = 21;
      if (W > 230 && K >= 48) { w -= 76; S.sources.forEach(function (s, i) { sourceLine(s, W - 72, 21 + i * 12, 67, s === src); }); }
      y += title(t.title, x, y, w, K - 28, 2);
      A.draw(ctx, A.fit(t.artist, 1, w), x, y, 1);
      if (K > 40) { readout(t, x, 19 + K - 13, 13, flash, w); }
    } else {
      var N = Math.max(62, Math.min(W - 78, H - 85)); art(t.album, 4, 19, N);
      x = N + 11; w = W - x - 4;
      readout(t, x, 19, N > 70 ? 21 : 13, flash, w);
      var step = Math.min(12, Math.floor((N - (N > 70 ? 34 : 14)) / 4));
      S.sources.forEach(function (s, i) { sourceLine(s, x + 1, 19 + N - 4 * step + 2 + i * step, w - 2, s === src); });
      y = 19 + N + 8; w = W - 8;
      var room = py - y - 3, used = title(t.title, 4, y, w, room - 10, 2);
      if (room - used >= 20) { A.draw(ctx, A.fit(t.artist, 1, w), 4, y + used + 1, 1); A.draw(ctx, A.fit(t.album, 1, w), 4, y + used + 12, 1); }
      else A.draw(ctx, A.fit(t.artist, 1, w), 4, y + used, 1);
    }
    return [4, py + 1, W - 8];
  }
  function readout(t, x, y, h, flash, w) {
    var used = numerals(flash ? String(S.volume) : time(S.pos), x, y, h), tail = flash ? "Vol" : time(t.lengthMs);
    if (h > 25) A.draw(ctx, tail, x + used + 5, y + h - 7, 1);
    else if (h > 15) A.draw(ctx, tail, x, y + h + 4, 1);
    else if (used + 4 + A.measure(tail, 1) <= w) A.draw(ctx, tail, x + used + 4, y + h - 7, 1);
  }
  function drawLcd() {
    var box = lcd.parentElement, mini = !wide.matches && S.view !== "player", px = 2;
    var W = Math.floor(box.clientWidth / px), H = Math.floor(box.clientHeight / px);
    if (!W || !H) return;
    if (size[0] !== W || size[1] !== H) { lcd.width = W; lcd.height = H; lcd.style.width = W * px + "px"; lcd.style.height = H * px + "px"; size = [W, H]; prevFrame = null; }
    ctx.clearRect(0, 0, W, H);
    var bar = drawFrame(W, H, mini), sk = $("seek"), t = wipe && (performance.now() - wipe) / 380;
    // A track change is written column by column, like a slow panel refreshing.
    if (prevFrame && t && t < 1) { var cut = Math.round(W * (1 - Math.pow(1 - t, 3))); ctx.clearRect(cut, 0, W, H); ctx.drawImage(prevFrame, cut, 0, W - cut, H, cut, 0, W - cut, H); ctx.fillRect(cut, 0, 2, H); requestAnimationFrame(drawLcd); }
    else { prevFrame = null; wipe = 0; }
    sk.hidden = !bar;
    if (bar) { sk.style.left = bar[0] * px + "px"; sk.style.width = bar[2] * px + "px"; sk.style.top = bar[1] * px - 22 + "px"; }
  }
  function renderNow() {
    var t = current(), sk = $("seek");
    if (lastTrack !== undefined && lastTrack !== S.cur && !calm.matches && lcd.width) {
      prevFrame = document.createElement("canvas"); prevFrame.width = lcd.width; prevFrame.height = lcd.height;
      prevFrame.getContext("2d").drawImage(lcd, 0, 0); wipe = performance.now();
    }
    lastTrack = S.cur;
    $("lcdText").innerHTML = t ? "<h2>" + esc(t.title) + "</h2><p>" + esc(t.artist) + ", " + esc(t.album) + ". From " + source(t.source).name + ".</p>" : "<h2>Nothing playing</h2>";
    document.title = t ? t.title + " · " + M.room : M.room;
    if (t) { sk.max = Math.floor(t.lengthMs / 1000); tickSeek(); }
    drawLcd();
  }
  function tickSeek() {
    var t = current(), sk = $("seek"); if (!t) return;
    sk.value = Math.floor(S.pos / 1000); sk.setAttribute("aria-valuetext", time(S.pos) + " of " + time(t.lengthMs));
  }
  $("seek").addEventListener("input", function () { S.pos = +this.value * 1000; tickSeek(); drawLcd(); });

  // ---------- Search ----------
  var STATUS = { done: "Done", searching: "Searching", failed: "Failed", cancelled: "Cancelled" }, timers = [], lib = null;
  function library() {
    if (lib) return lib;
    lib = M.search.tracks.slice();
    M.queue.forEach(function (t) { if (!lib.some(function (o) { return same(o, t); })) lib.push(t); });
    return lib;
  }
  function find(q) {
    q = fold(q.trim());
    if (q === M.search.query) return M.search;
    var hit = function () { return Array.from(arguments).some(function (s) { return fold(s).indexOf(q) >= 0; }); };
    var albums = M.search.albums.slice(), artists = M.search.artists.slice();
    library().forEach(function (t) {
      if (!albums.some(function (x) { return x.title === t.album; })) albums.push({ title: t.album, artist: t.artist, source: t.source });
      if (!artists.some(function (x) { return x.name === t.artist; })) artists.push({ name: t.artist, source: t.source });
    });
    return {
      tracks: library().filter(function (t) { return hit(t.title, t.artist, t.album); }),
      artists: artists.filter(function (x) { return hit(x.name); }), albums: albums.filter(function (x) { return hit(x.title, x.artist); })
    };
  }
  function ask(s) {
    s.status = "searching";
    var data = M.sources.find(function (m) { return m.scheme === s.scheme; });
    timers.push(setTimeout(function () { s.status = data.status === "failed" ? "failed" : "done"; renderResults(); drawLcd(); }, data.ms || (data.status === "failed" ? 1300 : 2600)));
  }
  function search(q) {
    timers.forEach(clearTimeout); timers = [];
    S.query = q; S.results = q.trim() ? find(q) : null;
    if (S.results) S.sources.forEach(ask);
    renderResults();
  }
  function cancelSearch() {
    timers.forEach(clearTimeout); timers = [];
    S.sources.forEach(function (s) { if (s.status === "searching") s.status = "cancelled"; });
    renderResults(); drawLcd(); say("Search cancelled");
  }
  function names(status) { return S.sources.filter(function (s) { return s.on && s.status === status; }).map(function (s) { return s.name; }).join(", ").replace(/, ([^,]*)$/, " and $1"); }
  function act(what, i, ic, label, t) {
    return '<button class="key small act" data-act="' + what + '" data-i="' + i + '" data-key="' + what + i + '" aria-label="' + label + ": " + esc(t.title) + '"><span class="cap"><i>' + icon(ic) + '</i><b><span class="long">' + label + '</span><span class="short">' + (what === "next" ? "Next" : "End") + "</span></b></span></button>";
  }
  function renderResults() {
    var act0 = document.activeElement, key = act0 && act0.dataset ? act0.dataset.key : null;
    $("sources").innerHTML = S.sources.map(function (s) {
      var st = S.results ? s.status : "idle";
      return '<button class="key latch source ' + st + '" data-key="src-' + s.scheme + '" data-src="' + s.scheme + '" aria-pressed="' + s.on + '"><span class="cap"><i>' +
        (st === "idle" ? "" : icon({ done: "check", searching: "wait", failed: "fail", cancelled: "x" }[st])) + "</i><b>" + s.name + "<small>" + (STATUS[st] || "Ready") + "</small></b></span></button>";
    }).join("");
    var busy = S.sources.some(function (s) { return s.status === "searching"; }) && S.results;
    $("cancel").hidden = !busy;
    var html = "", R = S.results, show = function (x) { var s = source(x.source); return s.on && s.status === "done"; };
    if (!R) html = '<div class="empty"><p>Type a track, artist or album to search all sources.</p></div>';
    else {
      var tr = R.tracks.filter(show), ar = R.artists.filter(show), al = R.albums.filter(show), wait = names("searching"), bad = names("failed");
      if (tr.length) html += '<section class="g-tracks"><h3>Tracks</h3><ol>' + tr.map(function (t) {
        var i = library().findIndex(function (o) { return same(o, t); }), inq = S.queue.some(function (q) { return same(q, t); });
        return '<li class="row hit"><button class="cover" data-act="now" data-i="' + i + '" data-key="now' + i + '" aria-label="Play now: ' + esc(t.title) + '">' + A.label(t.album, 24) + "<i>" + icon("play") + "</i></button>" +
          '<div class="text"><p class="t">' + esc(t.title) + '</p><p class="s">' + esc(t.artist) + '</p><p class="s2">' + source(t.source).name + ", " + time(t.lengthMs) + (inq ? '<span class="inq">In queue</span>' : "") + "</p></div>" +
          '<div class="acts">' + act("next", i, "after", "Play next", t) + act("end", i, "end", "Add to end", t) + "</div></li>";
      }).join("") + "</ol></section>";
      var side = "";
      if (ar.length) side += "<section><h3>Artists</h3><ul>" + ar.map(function (x) {
        return '<li><button class="line" data-q="' + esc(x.name) + '" data-key="a-' + esc(x.name) + '"><i>' + icon("person") + '</i><span><b>' + esc(x.name) + "</b><small>" + (x.albums ? plural(x.albums, "album") + ", " : "") + source(x.source).name + "</small></span></button></li>";
      }).join("") + "</ul></section>";
      if (al.length) side += '<section><h3>Albums</h3><ul>' + al.map(function (x) {
        return '<li><button class="line" data-q="' + esc(x.title) + '" data-key="b-' + esc(x.title) + '"><span class="cover">' + A.label(x.album || x.title, 24) + "</span><span><b>" + esc(x.title) + "</b><small>" + esc(x.artist) + "</small><small>" + (x.year ? x.year + ", " + plural(x.tracks, "track") + ", " : "") + source(x.source).name + "</small></span></button></li>";
      }).join("") + "</ul></section>";
      if (side) html += '<div class="g-side">' + side + "</div>";
      if (!html) html = '<div class="empty"><p>' + (busy ? "Waiting for the first results." : S.sources.some(function (s) { return s.on; }) ? "No matches. Check the spelling or try fewer words." : "All sources are switched off. Press one to show its results.") + "</p></div>";
      if (wait) html += '<p class="note">' + wait + (wait.indexOf(" and ") > 0 ? " are" : " is") + " still searching. More results may appear.</p>";
      if (bad) html += '<p class="note">' + bad + ' did not answer. <button class="retry" data-act="retry" data-key="retry">Try again</button></p>';
    }
    $("results").innerHTML = html;
    if (key) { var el = document.querySelector('#searchPanel [data-key="' + CSS.escape(key) + '"]'); if (el && el !== document.activeElement) el.focus({ preventScroll: true }); }
  }

  // ---------- Views ----------
  function route(first) {
    var v = location.hash.slice(1); if (["queue", "search"].indexOf(v) < 0) v = "player";
    S.view = v; document.body.dataset.view = v; volumeFlash = 0;
    document.querySelectorAll("[data-tab]").forEach(function (a) {
      var on = a.dataset.tab === v || (wide.matches && v === "player" && a.dataset.tab === "queue");
      if (on) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
    });
    prevFrame = null; drawLcd(); seat(false);
    if (v === "queue" && !wide.matches) { var n = $("queueList").querySelector(".row.now"); if (n) $("queueList").scrollTop = n.offsetTop - 104; }
    if (v === "search" && !first && wide.matches) $("q").focus();
  }

  // ---------- Events ----------
  $("prev").onclick = previous; $("next").onclick = function () { advance(false); }; $("play").onclick = toggle;
  $("mute").onclick = function () { S.muted = !S.muted; renderVolume(); drawLcd(); };
  $("modes").onclick = function (e) { var b = e.target.closest("button"); if (b) { S.modes[b.dataset.mode] = !S.modes[b.dataset.mode]; renderControls(); } };
  $("bay").onclick = function (e) { var li = e.target.closest("li"); if (li && +li.dataset.cart !== S.cur) start(+li.dataset.cart); };
  $("shuffle").onclick = function () {
    snapshot();
    var i = index() + 1, rest = S.queue.splice(i);
    for (var n = rest.length - 1; n > 0; n--) { var r = Math.floor(Math.random() * (n + 1)), t = rest[n]; rest[n] = rest[r]; rest[r] = t; }
    S.queue = S.queue.concat(rest); render(true); toast("Upcoming tracks shuffled", true);
  };
  $("clear").onclick = function () { snapshot(); S.queue = []; start(null); toast("Queue cleared", true); };
  $("undo").onclick = function () { if (undoState) { Object.assign(S, undoState); undoState = null; render(true); } $("toast").hidden = true; say("Restored"); };

  var dragged = false;
  $("queueList").addEventListener("click", function (e) {
    var b = e.target.closest("[data-act]"), li = b && b.closest(".row"); if (!li) return;
    if (dragged) { dragged = false; return; }
    var id = +li.dataset.id, i = S.queue.findIndex(function (t) { return t.tlid === id; });
    if (b.dataset.act === "play") start(id);
    if (b.dataset.act === "remove") remove(id);
    if (b.dataset.act === "up") move(id, i - 1, "up-" + id);
    if (b.dataset.act === "down") move(id, i + 1, "down-" + id);
    if (b.dataset.act === "grip") { S.moving = S.moving === id ? null : id; renderQueue(); focusKey((S.moving ? "up-" : "grip-") + id); }
  });
  $("queueList").addEventListener("keydown", function (e) {
    var b = e.target.closest(".grip"), step = { ArrowUp: -1, ArrowDown: 1 }[e.key]; if (!b || !step) return;
    e.preventDefault(); var id = +b.closest(".row").dataset.id;
    move(id, S.queue.findIndex(function (t) { return t.tlid === id; }) + step);
  });
  // Drag: the row follows the finger, the others make room, and the order commits on release.
  $("queueList").addEventListener("pointerdown", function (e) {
    var g = e.target.closest(".grip"); if (!g) return;
    dragged = false;
    var li = g.closest(".row"), all = Array.from(document.querySelectorAll("#queueList .row")), from = all.indexOf(li), to = from, y0 = e.clientY, scroll = $("queueList"), s0 = scroll.scrollTop;
    var mids = all.map(function (r) { var b = r.getBoundingClientRect(); return b.top + b.height / 2; }), h = li.offsetHeight;
    g.setPointerCapture(e.pointerId);
    function onMove(ev) {
      var dy = ev.clientY - y0 + scroll.scrollTop - s0; if (!dragged && Math.abs(dy) < 5) return;
      dragged = true; li.classList.add("held"); li.style.transform = "translateY(" + dy + "px)";
      var y = mids[from] + dy; to = from;
      mids.forEach(function (m, i) { if (i < from && y < m) to = Math.min(to, i); if (i > from && y > m) to = Math.max(to, i); });
      all.forEach(function (r, i) { if (r !== li) r.style.transform = i > from && i <= to ? "translateY(-" + h + "px)" : i < from && i >= to ? "translateY(" + h + "px)" : ""; });
      var b = scroll.getBoundingClientRect(); if (ev.clientY > b.bottom - 40) scroll.scrollTop += 8; if (ev.clientY < b.top + 40) scroll.scrollTop -= 8;
    }
    function done(ev) {
      g.removeEventListener("pointermove", onMove); g.removeEventListener("pointerup", done); g.removeEventListener("pointercancel", done);
      if (dragged) { if (ev.type === "pointerup" && to !== from) move(+li.dataset.id, to); else renderQueue(); setTimeout(function () { dragged = false; }, 0); }
    }
    g.addEventListener("pointermove", onMove); g.addEventListener("pointerup", done); g.addEventListener("pointercancel", done);
  });

  var typing;
  $("q").addEventListener("input", function () { var v = this.value; clearTimeout(typing); typing = setTimeout(function () { search(v); }, 250); });
  $("searchForm").onsubmit = function (e) { e.preventDefault(); clearTimeout(typing); search($("q").value); $("q").blur(); };
  $("cancel").onclick = function () { cancelSearch(); $("q").focus(); };
  $("sources").onclick = function (e) { var b = e.target.closest("button"); if (b) { var s = source(b.dataset.src); s.on = !s.on; renderResults(); } };
  $("results").onclick = function (e) {
    var b = e.target.closest("button"); if (!b) return;
    if (b.dataset.q) { $("q").value = b.dataset.q; $("results").scrollTop = 0; return search(b.dataset.q); }
    if (b.dataset.act === "retry") { S.sources.filter(function (s) { return s.status === "failed"; }).forEach(ask); return renderResults(); }
    add(library()[+b.dataset.i], b.dataset.act);
  };
  addEventListener("hashchange", function () { route(); });
  wide.addEventListener("change", function () { route(true); });
  new ResizeObserver(function () { drawLcd(); }).observe(lcd.parentElement);
  document.fonts.ready.then(function () { seat(false); });

  var then = performance.now();
  setInterval(function () {
    var now = performance.now(), t = current(), dt = now - then; then = now;
    if (S.playing && t) { S.pos += dt; if (S.pos >= t.lengthMs) return advance(true); tickSeek(); }
    if (!document.hidden && !wipe) drawLcd();
  }, 250);

  $("room").textContent = M.room; $("listeners").textContent = M.listeners + " listening"; $("q").value = S.query;
  render(); route(true);
})();
