(function () {
  'use strict';
  var D = window.MOCK, C = window.COVERS;
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var calm = matchMedia('(prefers-reduced-motion: reduce)');
  var wide = matchMedia('(min-width: 960px)');
  var EASE = 'cubic-bezier(.16,1,.3,1)';

  /* ---------- icons: one 24px family, round 2.4 stroke ---------- */
  var I = {
    play: '<path d="M8 5.2v13.6a.8.8 0 0 0 1.2.7l11-6.8a.8.8 0 0 0 0-1.4l-11-6.8A.8.8 0 0 0 8 5.2Z" fill="currentColor" stroke="none"/>',
    pause: '<path d="M8 5v14M16 5v14" stroke-width="4.4"/>',
    prev: '<path d="M19 6.2v11.6L9.5 12Z" fill="currentColor"/><path d="M5.5 5.5v13"/>',
    next: '<path d="M5 6.2v11.6L14.500 12Z" fill="currentColor"/><path d="M18.500 5.500v13"/>',
    search: '<circle cx="10.500" cy="10.500" r="6.500"/><path d="m15.500 15.500 5 5"/>',
    x: '<path d="m6 6 12 12M18 6 6 18"/>',
    grip: '<path d="M8 4v16M4.500 7.500 8 4l3.500 3.500M16 20V4M12.500 16.500 16 20l3.500-3.500"/>',
    back: '<path d="M20 12H4.500M11 5l-7 7 7 7"/>',
    fwd: '<path d="M4 12h15.500M13 5l7 7-7 7"/>',
    first: '<path d="M4 5v14M20 12H9M14 6.500 8.500 12l5.500 5.500"/>',
    tick: '<path d="m5 12.500 4.500 4.500L19 7"/>',
    shuffle: '<path d="M3 7h3.500c5 0 6 10 11 10H21M18 14l3 3-3 3M3 17h3.500c1.700 0 2.900-1.100 3.900-2.700M13.500 9.500C14.500 8 15.700 7 17.500 7H21M18 4l3 3-3 3"/>',
    bin: '<path d="M4 7h16M9 7V4.500h6V7M6.500 7l1 13h9l1-13"/>',
    vol: '<path d="M4 9.500v5h3.500L12.500 19V5L7.500 9.500Z" fill="currentColor"/><path d="M16 9c1.600 1.700 1.600 4.300 0 6M18.800 6c3.300 3.400 3.300 8.600 0 12"/>',
    mute: '<path d="M4 9.500v5h3.500L12.500 19V5L7.500 9.500Z" fill="currentColor"/><path d="m16 9.500 5 5M21 9.500l-5 5"/>',
    ticket: '<path d="M3 4h18M6.500 4v15l2-1.600 2 1.600 1.500-1.600 1.500 1.600 2-1.600 2 1.600V4M10 9h4M10 13h4"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    jump: '<path d="M4 19V9a3 3 0 0 1 3-3h11M14 2l4 4-4 4M12 14h8M12 19h8"/>',
    warn: '<path d="M12 4 2.800 20h18.400ZM12 10v4.500M12 17.300v.2"/>',
    stop: '<rect x="6" y="6" width="12" height="12" rx="1.500" fill="currentColor"/>'
  };
  function ic(n) { return '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' + I[n] + '</svg>'; }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function time(ms) { var s = Math.max(0, Math.floor(ms / 1000)); return Math.floor(s / 60) + ':' + ('0' + s % 60).slice(-2); }
  function src(k) { for (var i = 0; i < D.sources.length; i++) if (D.sources[i].scheme === k) return D.sources[i].name; return k; }

  /* ---------- state ---------- */
  var S = {
    queue: D.queue.map(function (t) { return Object.assign({}, t); }),
    cur: D.currentTlid, ended: false, playing: D.state === 'playing', pos: D.positionMs,
    vol: D.volume, muted: D.muted, modes: Object.assign({}, D.modes),
    sources: D.sources.map(function (s) { return Object.assign({ on: true }, s); }),
    query: D.search.query, moving: null, view: 'home', nextId: 100
  };
  function at(id) { for (var i = 0; i < S.queue.length; i++) if (S.queue[i].tlid === id) return i; return -1; }
  function current() { return S.queue[at(S.cur)] || null; }
  function split() {
    var i = at(S.cur);
    if (i < 0) return S.ended ? { played: S.queue, next: [] } : { played: [], next: S.queue };
    return { played: S.queue.slice(0, i), next: S.queue.slice(i + 1) };
  }
  function same(a, b) { return a.title === b.title && a.artist === b.artist && a.source === b.source; }
  function snapshot() { return { queue: S.queue.slice(), cur: S.cur, ended: S.ended, playing: S.playing, pos: S.pos }; }

  /* ---------- templates ---------- */
  function ticket(t, i, n) {
    var name = esc(t.title), moving = S.moving === t.tlid;
    return '<li class="ticket' + (moving ? ' is-moving' : '') + '" data-tlid="' + t.tlid + '"><div class="paper">' +
      '<button type="button" class="art" data-do="play-entry" data-k="p' + t.tlid + '" aria-label="Play ' + name + ' now">' + C.svg(t.album) + '<span class="badge">' + ic('play') + '</span></button>' +
      '<div class="txt"><h3>' + name + '</h3><p class="by">' + esc(t.artist) + '</p><p class="meta"><span>' + time(t.lengthMs) + '</span> <span>' + src(t.source) + '</span></p></div>' +
      '<div class="acts"><button type="button" class="icon grip" data-do="move" data-k="m' + t.tlid + '" aria-expanded="' + moving + '" aria-label="Move ' + name + '. Use the arrow keys, or press for buttons">' + ic('grip') + '</button>' +
      '<button type="button" class="icon" data-do="remove" data-k="r' + t.tlid + '" aria-label="Remove ' + name + '">' + ic('x') + '</button></div>' +
      (moving ? '<div class="shift">' +
        '<button type="button" class="btn" data-do="earlier" data-k="e' + t.tlid + '"' + (i === 0 ? ' disabled' : '') + ' aria-label="Move ' + name + ' earlier">' + ic('back') + '<span>Earlier</span></button>' +
        '<button type="button" class="btn" data-do="later" data-k="l' + t.tlid + '"' + (i === n - 1 ? ' disabled' : '') + ' aria-label="Move ' + name + ' later">' + ic('fwd') + '<span>Later</span></button>' +
        '<button type="button" class="btn" data-do="front" data-k="f' + t.tlid + '"' + (i === 0 ? ' disabled' : '') + ' aria-label="Play ' + name + ' next">' + ic('first') + '<span>Next</span></button>' +
        '<button type="button" class="btn done" data-do="move" data-k="d' + t.tlid + '" aria-label="Done moving ' + name + '">' + ic('tick') + '</button></div>' : '') +
      '</div></li>';
  }
  function slipRow(t) {
    var name = esc(t.title);
    return '<li class="spiked" data-tlid="' + t.tlid + '"><div class="paper">' +
      '<button type="button" class="art" data-do="play-entry" data-k="p' + t.tlid + '" aria-label="Play ' + name + ' again now">' + C.svg(t.album) + '<span class="badge">' + ic('play') + '</span></button>' +
      '<div class="txt"><h3>' + name + '</h3><p class="by">' + esc(t.artist) + '</p></div>' +
      '<div class="acts"><button type="button" class="icon" data-do="front" data-k="f' + t.tlid + '" aria-label="Move ' + name + ' back to play next">' + ic('jump') + '</button>' +
      '<button type="button" class="icon" data-do="remove" data-k="r' + t.tlid + '" aria-label="Remove ' + name + '">' + ic('x') + '</button></div></div></li>';
  }
  function transport(big) {
    return '<button type="button" class="icon tp" data-do="prev" aria-label="Previous song">' + ic('prev') + '</button>' +
      '<button type="button" class="playbtn" data-do="toggle"></button>' +
      '<button type="button" class="icon tp" data-do="next" aria-label="Next song">' + ic('next') + '</button>';
  }
  function volume() {
    return '<button type="button" class="icon mute" data-do="mute"></button>' +
      '<input type="range" class="range vol" min="0" max="100" step="1" aria-label="Volume">' +
      '<output class="vol-n"></output>';
  }

  /* ---------- render ---------- */
  function renderNow() {
    var t = current(), q = split(), el = $('.now'), last = q.played[q.played.length - 1], nx = q.next[0];
    if (!t) {
      el.innerHTML = '<article class="big empty"><span class="clip" aria-hidden="true"></span><div class="paper"><h2 class="title">Nothing is playing</h2><p class="by">' +
        (q.next.length ? 'There are songs on the rail.' : 'Find a song to get the room going.') + '</p>' +
        (q.next.length ? '<button type="button" class="btn solid" data-do="toggle-empty">' + ic('play') + '<span>Play the queue</span></button>'
          : '<button type="button" class="btn solid" data-do="open-search">' + ic('search') + '<span>Find a song</span></button>') + '</div></article>';
      return;
    }
    var size = t.title.length > 34 ? ' xlong' : t.title.length > 18 ? ' long' : '';
    el.innerHTML = (last ? '<span class="peek left" aria-hidden="true">' + C.svg(last.album) + '</span>' : '') +
      (nx ? '<span class="peek right" aria-hidden="true">' + C.svg(nx.album) + '</span>' : '') +
      '<article class="big" data-tlid="' + t.tlid + '"><span class="clip" aria-hidden="true"></span><div class="paper">' + C.svg(t.album) +
      '<h2 class="title' + size + '">' + esc(t.title) + '</h2><p class="by">' + esc(t.artist) + '</p><p class="album">' + esc(t.album) + '</p>' +
      '<div class="seek"><input type="range" class="range pos" min="0" max="' + t.lengthMs + '" step="1000" aria-label="Seek"><div class="times"><span class="t0"></span><span>' + time(t.lengthMs) + '</span></div></div>' +
      '<div class="transport">' + transport() + '</div></div></article>';
  }
  function renderLists() {
    var q = split(), f = document.activeElement && document.activeElement.getAttribute('data-k');
    $('#tickets').innerHTML = q.next.length ? q.next.map(function (t, i) { return ticket(t, i, q.next.length); }).join('')
      : '<li class="none"><p>No songs waiting. Search and add one.</p><button type="button" class="btn solid" data-do="open-search">' + ic('search') + '<span>Find a song</span></button></li>';
    $('#spike').innerHTML = q.played.length ? q.played.slice().reverse().map(slipRow).join('') : '<li class="none"><p>' + (S.modes.consume ? 'Consume is on, so songs leave after they play.' : 'Songs land here after they play.') + '</p></li>';
    $$('[data-do=shuffle],[data-do=clear]').forEach(function (b) { b.disabled = b.getAttribute('data-do') === 'shuffle' ? q.next.length < 2 : !(q.next.length + q.played.length); });
    var n = $('.dock .count'); if (n) { n.textContent = q.next.length || ''; n.hidden = !q.next.length; }
    var qb = $('.dock [data-do=queue]'); if (qb) qb.setAttribute('aria-label', 'Queue, ' + q.next.length + ' up next');
    if (f) { var b = $('[data-k="' + f + '"]'); if (b && !b.disabled) b.focus({ preventScroll: true }); }
  }
  function renderModes() {
    var hint = { repeat: 'Start again at the end', random: 'Pick any waiting song', single: 'Stop after this song', consume: 'Remove after playing' };
    $('.modes').innerHTML = '<div class="cup"><i class="lid"></i><i class="body"></i><div class="sleeve"><svg class="arc" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><path class="phone" d="M0 11Q50 -10 100 11L95.500 100Q50 82 4.500 100Z"/><path class="desk" d="M0 0Q50 9 100 0L95.300 93Q50 101 4.700 93Z"/></svg>' + Object.keys(hint).map(function (m) {
      return '<label class="tick"><input type="checkbox" data-mode="' + m + '"' + (S.modes[m] ? ' checked' : '') + '><i class="box"><svg viewBox="0 0 30 30" aria-hidden="true"><path pathLength="1" d="M5 15.500 12 23C15 14 20 7 28 2"/></svg></i><span>' + m[0].toUpperCase() + m.slice(1) + '<small>' + hint[m] + '</small></span></label>';
    }).join('') + '</div></div>';
  }
  function sync() {
    var t = current(), lbl = S.playing ? 'Pause' : 'Play';
    $$('.playbtn').forEach(function (b) { b.innerHTML = ic(S.playing ? 'pause' : 'play'); b.setAttribute('aria-label', lbl); b.disabled = !t && !S.queue.length; });
    document.body.classList.toggle('paused', !S.playing);
    $$('.vol').forEach(function (r) { r.value = S.vol; r.style.setProperty('--p', (S.muted ? 0 : S.vol / 100)); r.setAttribute('aria-valuetext', S.vol + ' percent' + (S.muted ? ', muted' : '')); });
    $$('.vol-n').forEach(function (o) { o.textContent = S.muted ? 'Muted' : S.vol; });
    $$('.mute').forEach(function (b) { b.innerHTML = ic(S.muted ? 'mute' : 'vol'); b.setAttribute('aria-label', S.muted ? 'Unmute' : 'Mute'); b.classList.toggle('on', S.muted); });
    var m = $('.mini'); if (m) m.innerHTML = t ? '<b>' + esc(t.title) + '</b> <span>' + esc(t.artist) + '</span>' : '<b>Nothing is playing</b>';
    tickPos();
  }
  var seeking = false;
  function tickPos() {
    var t = current(), p = t ? S.pos / t.lengthMs : 0, r = $('.pos');
    if (r && !seeking) { r.value = S.pos; r.style.setProperty('--p', p); r.setAttribute('aria-valuetext', time(S.pos) + ' of ' + time(t.lengthMs)); $('.t0').textContent = time(S.pos); }
    $('.dock').style.setProperty('--p', p);
  }

  /* ---------- search ---------- */
  function results() {
    var q = S.query.trim().toLowerCase(), R = D.search, on = {}, pool;
    S.sources.forEach(function (s) { on[s.scheme] = s.on && s.status !== 'failed'; });
    var live = function (x) { return on[x.source]; };
    if (q === R.query) return { tracks: R.tracks.filter(live), artists: R.artists.filter(live), albums: R.albums.filter(live) };
    pool = R.tracks.concat(D.queue.filter(function (t) { return !R.tracks.some(function (u) { return same(t, u); }); }));
    var has = function () { return Array.prototype.some.call(arguments, function (v) { return v.toLowerCase().indexOf(q) > -1; }); };
    return {
      tracks: pool.filter(function (t) { return live(t) && has(t.title, t.artist, t.album); }),
      artists: R.artists.filter(function (a) { return live(a) && has(a.name); }),
      albums: R.albums.filter(function (a) { return live(a) && has(a.title, a.artist); })
    };
  }
  var found = { tracks: [], artists: [], albums: [] };
  function renderSearch() {
    var el = $('.search'), q = S.query.trim(), f = document.activeElement && document.activeElement.getAttribute('data-k');
    $('.find-clear').hidden = !S.query;
    if (!q) { el.innerHTML = '<div class="sheet"><p class="hint">Type a song, an artist or an album.</p></div>'; return; }
    var words = { done: 'Done', searching: 'Searching', failed: 'Failed', stopped: 'Stopped' };
    var busy = S.sources.filter(function (s) { return s.status === 'searching'; }), bad = S.sources.filter(function (s) { return s.status === 'failed'; });
    var h = '<div class="sheet"><fieldset class="sources"><legend class="sr">Show results from</legend>' + S.sources.map(function (s) {
      return '<label class="tick source ' + s.status + '"><input type="checkbox" data-source="' + s.scheme + '" data-k="s' + s.scheme + '"' + (s.on ? ' checked' : '') + '><i class="box"><svg viewBox="0 0 30 30" aria-hidden="true"><path pathLength="1" d="M5 15.500 12 23C15 14 20 7 28 2"/></svg></i><span>' + s.name + '<small>' + (s.status === 'failed' ? ic('warn') : '') + words[s.status] + '</small></span></label>';
    }).join('') + '</fieldset>';
    if (busy.length || bad.length || S.sources.some(function (s) { return s.status === 'stopped'; })) {
      h += '<div class="progress">' + (busy.length ? '<p><i class="feed" aria-hidden="true"></i>Still searching ' + busy.map(function (s) { return s.name; }).join(' and ') + '</p><button type="button" class="btn" data-do="cancel" data-k="cancel">' + ic('stop') + '<span>Stop searching</span></button>' : '') +
        S.sources.filter(function (s) { return s.status === 'stopped' || s.status === 'failed'; }).map(function (s) {
          return '<button type="button" class="btn" data-do="retry" data-s="' + s.scheme + '" data-k="t' + s.scheme + '">Try ' + s.name + ' again</button>'; }).join('') + '</div>';
    }
    found = results();
    var any = found.tracks.length + found.artists.length + found.albums.length;
    if (!any) h += '<p class="hint">' + (S.sources.some(function (s) { return s.on; }) ? 'No matches for “' + esc(q) + '”. Check the spelling or try another word.' : 'All sources are off. Tick one above to see its results.') + '</p>';
    h += '<div class="cols">';
    if (found.tracks.length) h += '<section class="tracks"><h2>Tracks</h2><ul>' + found.tracks.map(function (t, i) {
      var inq = S.queue.some(function (u) { return same(t, u); }), n = esc(t.title), a = ' data-i="' + i + '"';
      return '<li class="hit"><button type="button" class="art phone" data-do="add-now"' + a + ' data-k="hn' + i + '" aria-label="Play ' + n + ' now">' + C.svg(t.album) + '<span class="badge">' + ic('play') + '</span></button><span class="art desk">' + C.svg(t.album) + '</span>' +
        '<div class="txt"><h3>' + n + '</h3><p class="by">' + esc(t.artist) + '</p><p class="meta"><span>' + time(t.lengthMs) + '</span> <span>' + src(t.source) + '</span>' + (inq ? ' <span class="inq">' + ic('tick') + 'In the queue</span>' : '') + '</p></div>' +
        '<div class="adds"><button type="button" class="btn desk" data-do="add-now"' + a + ' data-k="hd' + i + '" aria-label="Play ' + n + ' now">' + ic('play') + '<span>Play now</span></button>' +
        '<button type="button" class="btn" data-do="add-next"' + a + ' data-k="hx' + i + '" aria-label="Play ' + n + ' next">' + ic('jump') + '<span><span class="desk">Play next</span><span class="phone">Next</span></span></button>' +
        '<button type="button" class="btn solid" data-do="add-end"' + a + ' data-k="he' + i + '" aria-label="Add ' + n + ' to the end">' + ic('plus') + '<span><span class="desk">Add to end</span><span class="phone">Add</span></span></button></div></li>';
    }).join('') + '</ul></section>';
    if (found.artists.length || found.albums.length) h += '<div class="aside">';
    if (found.artists.length) h += '<section><h2>Artists</h2><ul>' + found.artists.map(function (a) {
      return '<li><button type="button" class="pick round" data-q="' + esc(a.name) + '">' + C.svg('artist:' + a.name) + '<span><b>' + esc(a.name) + '</b><small>' + a.albums + (a.albums === 1 ? ' album' : ' albums') + ', ' + src(a.source) + '</small></span>' + ic('fwd') + '</button></li>'; }).join('') + '</ul></section>';
    if (found.albums.length) h += '<section><h2>Albums</h2><ul>' + found.albums.map(function (a) {
      return '<li><button type="button" class="pick" data-q="' + esc(a.title) + '">' + C.svg(a.title) + '<span><b>' + esc(a.title) + '</b><small>' + esc(a.artist) + '</small><small>' + a.year + ', ' + a.tracks + ' tracks, ' + src(a.source) + '</small></span>' + ic('fwd') + '</button></li>'; }).join('') + '</ul></section>';
    if (found.artists.length || found.albums.length) h += '</div>';
    el.innerHTML = h + '</div></div>';
    if (f) { var b = $('[data-k="' + f + '"]'); if (b) b.focus({ preventScroll: true }); }
  }

  /* ---------- motion: every ticket keeps its identity between the rail, the pass and the spike ---------- */
  function rects() { var m = {}; $$('[data-tlid]').forEach(function (e) { var r = e.getBoundingClientRect(); if (r.width) m[e.getAttribute('data-tlid')] = r; }); return m; }
  function flip(before) {
    if (calm.matches) return;
    $$('[data-tlid]').forEach(function (e) {
      var a = before[e.getAttribute('data-tlid')], b = e.getBoundingClientRect(), big = e.classList.contains('big');
      if (!b.width) return;
      if (!a) { // freshly printed: feeds out from under the rail
        if (big) return;
        e.animate(wide.matches ? [{ transform: 'translateY(-105%)' }, { transform: 'none' }] : [{ transform: 'translateX(-105%)' }, { transform: 'none' }], { duration: 520, easing: 'steps(9, end)' });
        return;
      }
      if (Math.abs(a.left - b.left) + Math.abs(a.top - b.top) < 2 && Math.abs(a.width - b.width) < 2) return;
      var resized = Math.abs(a.width - b.width) > 40;
      e.animate([{ transformOrigin: '0 0', transform: 'translate(' + (a.left - b.left) + 'px,' + (a.top - b.top) + 'px)' + (resized ? ' scale(' + a.width / b.width + ')' : '') }, { transformOrigin: '0 0', transform: 'none' }], { duration: resized ? 460 : 300, easing: EASE });
    });
  }
  function tear(id) { // the ticket rips away and drops
    var e = $('[data-tlid="' + id + '"]'); if (!e || calm.matches) return;
    var r = e.getBoundingClientRect(); if (!r.width) return;
    var g = e.cloneNode(true); g.removeAttribute('data-tlid'); g.setAttribute('aria-hidden', 'true'); g.inert = true; g.classList.add('ghost');
    g.style.cssText = 'left:' + r.left + 'px;top:' + r.top + 'px;width:' + r.width + 'px;height:' + r.height + 'px';
    document.body.appendChild(g);
    g.animate([{ transform: 'none', opacity: 1 }, { transform: 'translate(6px,10px) rotate(5deg)', opacity: 1, offset: .3 }, { transform: 'translate(30px,240px) rotate(16deg)', opacity: 0 }], { duration: 380, easing: 'cubic-bezier(.5,0,.8,.5)' }).onfinish = function () { g.remove(); };
  }
  function change(fn, nowToo) {
    var b = rects(); fn(); if (nowToo) renderNow(); renderLists(); if (S.view === 'search') renderSearch(); sync(); flip(b);
  }

  /* ---------- the printed slip (feedback and undo) ---------- */
  var slipTimer, undoState;
  function slip(msg, title, undo) {
    undoState = undo || null; clearTimeout(slipTimer);
    $('.slot').innerHTML = '<div class="slip"><p>' + msg + (title ? '<b>' + esc(title) + '</b>' : '') + '</p>' + (undo ? '<button type="button" class="btn" data-do="undo">Undo</button>' : '') + '</div>';
    slipTimer = setTimeout(hideSlip, undo ? 6000 : 3200);
  }
  function hideSlip() {
    if ($('.slot:hover') || $('.slot :focus')) { slipTimer = setTimeout(hideSlip, 1500); return; }
    var s = $('.slip'); if (s) { s.classList.add('out'); setTimeout(function () { if (s.parentNode) s.remove(); }, 220); }
  }

  /* ---------- actions ---------- */
  function advance(id) { // make `id` the current entry; the old one is spiked, or removed when consume is on
    var i = at(S.cur);
    if (S.modes.consume && i > -1 && S.cur !== id) S.queue.splice(i, 1);
    S.cur = id; S.pos = 0; S.ended = id == null; S.playing = id != null;
  }
  function next(auto) {
    var q = split(), i = at(S.cur);
    if (auto && S.modes.single) { S.pos = 0; if (!S.modes.repeat) S.playing = false; sync(); return; }
    var n = S.modes.random ? q.next[Math.floor(Math.random() * q.next.length)] : q.next[0];
    var gone = S.modes.consume && i > -1 ? S.cur : null;
    if (gone) tear(gone);
    change(function () {
      if (n) { place(n.tlid, i + 1); advance(n.tlid); }
      else if (S.modes.repeat && !S.modes.consume && S.queue.length) advance(S.queue[0].tlid);
      else advance(null);
    }, true);
  }
  function prev() {
    var i = at(S.cur);
    if (i > 0) change(function () { S.cur = S.queue[i - 1].tlid; S.pos = 0; S.playing = true; }, true); else { S.pos = 0; sync(); }
  }
  function place(id, to) { var i = at(id), t = S.queue.splice(i, 1)[0]; if (i < to) to--; S.queue.splice(to, 0, t); }
  function playEntry(id) { change(function () { if (S.cur != null) { place(id, at(S.cur) + 1); } advance(id); }, true); S.moving = null; }
  function shift(id, by) {
    var i = at(id), j = i + by, lo = at(S.cur) + 1;
    if (j < lo || j >= S.queue.length) return;
    change(function () { var t = S.queue.splice(i, 1)[0]; S.queue.splice(j, 0, t); });
    var e = $('#tickets [data-tlid="' + id + '"]'); if (e) e.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    announce((S.queue[j].title) + ', now ' + (j - lo + 1) + ' of ' + (S.queue.length - lo));
  }
  function announce(m) { var l = $('#say'); if (!l) { l = document.createElement('div'); l.id = 'say'; l.className = 'sr'; l.setAttribute('aria-live', 'polite'); document.body.appendChild(l); } l.textContent = m; }
  function remove(id) {
    var undo = snapshot(), t = S.queue[at(id)], el = $('[data-k="r' + id + '"]').closest('li'), sib = el.nextElementSibling || el.previousElementSibling, k = sib && $('[data-do=remove]', sib);
    k = k && k.getAttribute('data-k'); tear(id);
    change(function () { S.queue.splice(at(id), 1); });
    var f = k && $('[data-k="' + k + '"]'); (f || $('#up-next')).focus({ preventScroll: true });
    slip('Removed', t.title, undo);
  }
  function add(i, how) {
    var undo = snapshot(), t = Object.assign({}, found.tracks[i], { tlid: S.nextId++ }), c = at(S.cur);
    delete t.inQueue;
    change(function () {
      if (how === 'end') S.queue.push(t); else S.queue.splice(c + 1, 0, t);
      if (S.ended) S.ended = false;
      if (how === 'now') advance(t.tlid);
    }, true);
    var box = $('#tickets'); if (wide.matches) box.scrollTo({ left: how === 'end' ? box.scrollWidth : 0 });
    slip(how === 'end' ? 'Added to the end' : how === 'next' ? 'Playing next' : 'Playing now', t.title, undo);
  }
  function view(v, keepHash) {
    S.view = v; document.body.setAttribute('data-view', v);
    $('.search').hidden = v !== 'search';
    if (v === 'search') { $('#q').value = S.query; renderSearch(); } else $('#q').value = '';
    if (!keepHash) try { history.replaceState(null, '', v === 'search' ? '#search' : location.pathname + location.search); } catch (e) { }
    window.scrollTo(0, 0); lookMini();
  }
  function openSearch() { view('search'); $('#q').focus(); $('#q').select(); }
  function goQueue(smooth) {
    if (S.view === 'search') view('home', true);
    var y = wide.matches ? 0 : $('.modes').getBoundingClientRect().top + window.pageYOffset - 10;
    window.scrollTo({ top: y, behavior: smooth && !calm.matches ? 'smooth' : 'auto' });
  }
  function lookMini() { var n = $('.now').getBoundingClientRect(); document.body.classList.toggle('show-mini', S.view === 'search' || n.bottom < 260); }

  var DO = {
    toggle: function () { if (!current()) { DO['toggle-empty'](); return; } S.playing = !S.playing; sync(); },
    'toggle-empty': function () { if (S.queue.length) change(function () { advance(S.queue[0].tlid); }, true); },
    prev: prev, next: function () { next(false); },
    mute: function () { S.muted = !S.muted; sync(); },
    queue: function () { goQueue(true); $('#up-next').focus({ preventScroll: true }); },
    home: function () { view('home'); }, 'open-search': openSearch,
    'clear-query': function () { S.query = ''; $('#q').value = ''; renderSearch(); $('#q').focus(); },
    shuffle: function () { var u = snapshot(); change(function () { var lo = at(S.cur) + 1, a = S.queue.splice(lo); for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)), t = a[i]; a[i] = a[j]; a[j] = t; } S.queue = S.queue.concat(a); }); slip('Queue shuffled', '', u); },
    clear: function () { var u = snapshot(), q = split(); q.next.slice(0, 6).forEach(function (t) { tear(t.tlid); }); change(function () { var c = current(); S.queue = c ? [c] : []; S.moving = null; }, true); slip(current() ? 'Queue cleared. This song keeps playing.' : 'Queue cleared', '', u); $('#up-next').focus({ preventScroll: true }); },
    undo: function () { var u = undoState; if (!u) return; change(function () { var pos = S.cur === u.cur ? S.pos : u.pos; Object.assign(S, u); S.pos = pos; }, true); undoState = null; clearTimeout(slipTimer); $('.slot').innerHTML = ''; $('#up-next').focus({ preventScroll: true }); },
    cancel: function () { S.sources.forEach(function (s) { if (s.status === 'searching') s.status = 'stopped'; }); renderSearch(); },
    retry: function (b) {
      var k = b.getAttribute('data-s'), s = S.sources.filter(function (x) { return x.scheme === k; })[0], was = s.status; s.status = 'searching'; renderSearch();
      if (was === 'failed') setTimeout(function () { if (s.status === 'searching') { s.status = 'failed'; if (S.view === 'search') renderSearch(); } }, 2600);
    },
    'add-now': function (b) { add(+b.getAttribute('data-i'), 'now'); },
    'add-next': function (b) { add(+b.getAttribute('data-i'), 'next'); },
    'add-end': function (b) { add(+b.getAttribute('data-i'), 'end'); }
  };
  var ROW = {
    'play-entry': playEntry, remove: remove,
    move: function (id) { S.moving = S.moving === id ? null : id; renderLists(); var b = $('[data-k="m' + id + '"]'); if (S.moving && b && !b.offsetParent) b = $('[data-k="d' + id + '"]'); if (b) b.focus({ preventScroll: true }); },
    earlier: function (id) { shift(id, -1); }, later: function (id) { shift(id, 1); },
    front: function (id) { change(function () { place(id, at(S.cur) + 1); S.moving = null; }); slip('Playing next', S.queue[at(id)].title); }
  };

  /* ---------- events ---------- */
  var dragged = false;
  document.addEventListener('click', function (e) {
    var p = e.target.closest('[data-q]');
    if (p) { S.query = $('#q').value = p.getAttribute('data-q'); renderSearch(); $('.search').scrollTop = 0; window.scrollTo(0, 0); $('#q').focus({ preventScroll: true }); return; }
    var b = e.target.closest('[data-do]'); if (!b || b.disabled) return;
    var a = b.getAttribute('data-do');
    if (ROW[a]) { if (a === 'move' && dragged) { dragged = false; return; } ROW[a](+b.closest('[data-tlid]').getAttribute('data-tlid')); }
    else if (DO[a]) DO[a](b);
  });
  document.addEventListener('input', function (e) {
    var t = e.target;
    if (t.classList.contains('vol')) { S.vol = +t.value; S.muted = false; sync(); }
    else if (t.classList.contains('pos')) { seeking = true; S.pos = +t.value; t.style.setProperty('--p', S.pos / t.max); $('.t0').textContent = time(S.pos); }
    else if (t.id === 'q') { S.query = t.value; if (S.view !== 'search') view('search'); renderSearch(); }
  });
  document.addEventListener('change', function (e) {
    var t = e.target, m = t.getAttribute('data-mode'), s = t.getAttribute('data-source');
    if (t.classList.contains('pos')) { seeking = false; sync(); }
    if (m) { S.modes[m] = t.checked; renderLists(); slip(m[0].toUpperCase() + m.slice(1) + (t.checked ? ' is on' : ' is off')); }
    if (s) { S.sources.forEach(function (x) { if (x.scheme === s) x.on = t.checked; }); renderSearch(); }
  });
  $('.find').addEventListener('submit', function (e) { e.preventDefault(); $('#q').blur(); });
  $('#q').addEventListener('focus', function () { if (S.view !== 'search') { view('search'); $('#q').select(); } });
  document.addEventListener('keydown', function (e) {
    var g = e.target.closest && e.target.closest('.grip'), typing = /INPUT|BUTTON/.test(e.target.tagName);
    if (g && /^Arrow/.test(e.key)) { e.preventDefault(); shift(+g.closest('[data-tlid]').getAttribute('data-tlid'), /Up|Left/.test(e.key) ? -1 : 1); }
    else if (e.key === 'Escape' && S.view === 'search') { view('home'); $('#up-next').focus({ preventScroll: true }); }
    else if (e.key === '/' && e.target.id !== 'q') { e.preventDefault(); openSearch(); }
    else if (e.key === ' ' && !typing) { e.preventDefault(); DO.toggle(); }
  });

  // Drag a ticket along the rail by its handle.
  document.addEventListener('pointerdown', function (e) {
    var g = e.target.closest('.grip'); if (!g || e.button) return;
    var li = g.closest('.ticket'), id = +li.getAttribute('data-tlid'), h = wide.matches, on = false, start = h ? e.clientX : e.clientY, base = start;
    dragged = false; g.setPointerCapture(e.pointerId);
    function move(ev) {
      var v = h ? ev.clientX : ev.clientY;
      if (!on) { if (Math.abs(v - start) < 6) return; on = true; dragged = true; li.classList.add('drag'); }
      var o = v - base; li.style.transform = h ? 'translateX(' + o + 'px) rotate(1.5deg)' : 'translate(8px,' + o + 'px) rotate(-1deg)';
      var pv = li.previousElementSibling, nx = li.nextElementSibling;
      function mid(x) { var r = x.getBoundingClientRect(); return h ? r.left + r.width / 2 : r.top + r.height / 2; }
      function start0(x) { return h ? x.offsetLeft : x.offsetTop; }
      var was = start0(li), hop = pv && v < mid(pv) ? pv : nx && v > mid(nx) ? nx : null;
      if (hop) {
        var r0 = hop.getBoundingClientRect(); hop.parentNode.insertBefore(hop, hop === pv ? li.nextSibling : li);
        var r1 = hop.getBoundingClientRect(); base += start0(li) - was;
        li.style.transform = h ? 'translateX(' + (v - base) + 'px) rotate(1.5deg)' : 'translate(8px,' + (v - base) + 'px) rotate(-1deg)';
        if (!calm.matches) hop.animate([{ transform: 'translate(' + (r0.left - r1.left) + 'px,' + (r0.top - r1.top) + 'px)' }, { transform: 'none' }], { duration: 220, easing: EASE });
      }
    }
    function up() {
      g.removeEventListener('pointermove', move); g.removeEventListener('pointerup', up); g.removeEventListener('pointercancel', up);
      if (!on) return;
      var order = $$('#tickets .ticket').map(function (x) { return +x.getAttribute('data-tlid'); });
      change(function () { var lo = at(S.cur) + 1, by = {}; S.queue.forEach(function (t) { by[t.tlid] = t; }); S.queue = S.queue.slice(0, lo).concat(order.map(function (x) { return by[x]; })); });
      setTimeout(function () { dragged = false; }, 0);
    }
    g.addEventListener('pointermove', move); g.addEventListener('pointerup', up); g.addEventListener('pointercancel', up);
  });

  window.addEventListener('scroll', lookMini, { passive: true });
  wide.addEventListener('change', function () { renderLists(); lookMini(); });
  function route(first) {
    if (location.hash === '#search') view('search', true);
    else if (location.hash === '#queue') goQueue(!first);
    else if (!first) view('home', true);
  }
  window.addEventListener('hashchange', function () { route(false); });

  /* ---------- start ---------- */
  $('#defs').innerHTML = C.defs;
  $('#room').innerHTML = '<span>' + esc(D.room) + '</span> <span>' + D.listeners + ' listening</span>';
  $('.find-icon').innerHTML = ic('search');
  $('.find-back').innerHTML = ic('back'); $('.find-clear').innerHTML = ic('x');
  $('[data-do=shuffle]').innerHTML = ic('shuffle') + '<span>Shuffle</span>'; $('[data-do=clear]').innerHTML = ic('bin') + '<span>Clear</span>';
  $('.volume').innerHTML = volume();
  $('.dock').innerHTML = '<button type="button" class="mini" data-do="home"></button>' +
    '<div class="row"><button type="button" class="tab" data-do="open-search">' + ic('search') + '<span>Search</span></button>' + transport() +
    '<button type="button" class="tab" data-do="queue">' + ic('ticket') + '<span>Queue</span><i class="count"></i></button></div><div class="row vrow">' + volume() + '</div>';
  renderNow(); renderModes(); renderLists(); sync(); route(true); lookMini();
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { if (location.hash === '#queue') goQueue(false); });

  var last = performance.now();
  setInterval(function () {
    var n = performance.now(), d = n - last; last = n; var t = current();
    if (!S.playing || !t || seeking) return;
    S.pos += d; if (S.pos >= t.lengthMs) next(true); else tickPos();
  }, 250);
})();
