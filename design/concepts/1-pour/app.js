(function () {
  "use strict";
  const M = window.MOCK;
  const $ = (id) => document.getElementById(id);
  const icon = (n) => `<svg class="i" aria-hidden="true"><use href="#i-${n}"/></svg>`;
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const clock = (ms) => { const s = Math.floor(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
  const fold = (s) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/gi, "d").toLowerCase();
  const wide = matchMedia("(min-width: 1200px)");
  const sourceName = (scheme) => M.sources.find((s) => s.scheme === scheme).name;

  const state = {
    queue: M.queue.map((t) => ({ ...t })),
    current: M.currentTlid,
    playing: M.state === "playing",
    pos: M.positionMs,
    volume: M.volume,
    muted: M.muted,
    modes: { ...M.modes },
    moving: null,
    nextId: Math.max(...M.queue.map((t) => t.tlid)) + 1
  };
  const index = () => state.queue.findIndex((t) => t.tlid === state.current);
  const now = () => state.queue[index()];

  Pour.defineCovers($("cover-defs"));
  const pool = new Pour.Pool($("pool"), now().album);
  pool.volume = state.volume / 100;
  pool.setPlaying(state.playing);

  /* ---------- Player ---------- */

  let lastPress = null;
  addEventListener("pointerdown", (e) => { lastPress = { x: e.clientX, y: e.clientY, at: performance.now() }; }, true);

  // The ink goes in where the finger was, kept inside the part of the pool you can see.
  function pourPoint() {
    const slabTop = $("player").getBoundingClientRect().top;
    const w = wide.matches ? $("queue-sheet").getBoundingClientRect().left : innerWidth;
    const p = lastPress && performance.now() - lastPress.at < 1000 ? lastPress : { x: w * 0.5, y: slabTop * 0.5 };
    return [Math.min(Math.max(p.x, 30), w - 60), Math.min(Math.max(p.y, 30), Math.max(slabTop - 70, 30))];
  }

  let shownAlbum = null;
  function paintSong() {
    const t = now();
    $("title").textContent = t ? t.title : "Nothing playing";
    $("title").classList.toggle("long", !!t && t.title.length > 34);
    $("artist").textContent = t ? t.artist : "Add a song to start the music";
    $("album").textContent = t ? t.album : "";
    document.title = t ? `${t.title}, ${t.artist}` : M.room;
    if (t && t.album !== shownAlbum) {
      const r = Pour.recipe(t.album), root = document.documentElement.style;
      root.setProperty("--ink", r.ink); root.setProperty("--paper", r.paper); root.setProperty("--accent", r.accent); root.setProperty("--tint", r.tint);
      document.querySelector("meta[name=theme-color]").content = r.ink;
      $("cover").innerHTML = Pour.cover(t.album);
      if (shownAlbum) {
        pool.pour(t.album, ...pourPoint());
        const c = $("pool"); c.classList.remove("fresh"); void c.offsetWidth; c.classList.add("fresh");
      }
      shownAlbum = t.album;
    }
    $("seek").max = t ? t.lengthMs : 1;
    for (const id of ["seek", "prev", "next", "play"]) $(id).disabled = !t;
    const after = state.queue.length - index() - 1;
    $("next-count").textContent = t && after ? `${after} next` : "";
    paintPlay(); paintTime();
  }
  function paintPlay() {
    $("play").setAttribute("aria-label", state.playing ? "Pause" : "Play");
    $("play").querySelector("use").setAttribute("href", state.playing ? "#i-pause" : "#i-play");
    document.querySelectorAll(".row.now .badge use").forEach((u) => u.setAttribute("href", state.playing ? "#i-pause" : "#i-play"));
    document.querySelectorAll(".row.now .art").forEach((b) => b.setAttribute("aria-label", state.playing ? "Pause" : "Play"));
    pool.setPlaying(state.playing);
  }
  function paintTime() {
    const t = now(), s = $("seek"), len = t ? t.lengthMs : 0;
    s.value = state.pos;
    s.style.setProperty("--fill", `${len ? (state.pos / len) * 100 : 0}%`);
    s.setAttribute("aria-valuetext", `${clock(state.pos)} of ${clock(len)}`);
    $("at").textContent = clock(state.pos);
    $("len").textContent = clock(len);
  }
  function paintVolume() {
    const v = $("volume"), level = state.muted ? 0 : state.volume;
    v.value = state.volume;
    v.style.setProperty("--fill", `${state.volume}%`);
    $("level").textContent = state.muted ? "Off" : state.volume;
    $("mute").setAttribute("aria-label", state.muted ? "Turn sound on" : "Mute");
    $("mute").querySelector("use").setAttribute("href", state.muted ? "#i-mute" : "#i-vol");
    v.parentElement.classList.toggle("muted", state.muted);
    pool.setVolume(level / 100);
  }

  function playEntry(tlid) {
    state.current = tlid; state.pos = 0; state.playing = true;
    paintSong(); paintQueue();
  }
  function step(dir, auto) {
    const i = index();
    if (i < 0) return;
    const { repeat, random, single, consume } = state.modes;
    if (auto && single) {
      state.pos = 0;
      if (!repeat) state.playing = false;
      return paintSong();
    }
    let to = i + dir;
    if (random && dir > 0) {
      const later = state.queue.map((_, k) => k).filter((k) => k > i);
      if (later.length) to = later[Math.floor(Math.random() * later.length)];
    }
    if (to < 0) to = repeat ? state.queue.length - 1 : 0;
    if (to >= state.queue.length) {
      if (!repeat) { state.pos = 0; state.playing = false; say("That was the last song in the queue"); return paintSong(); }
      to = 0;
    }
    const target = state.queue[to].tlid;
    if (consume && dir > 0 && target !== state.current) state.queue.splice(i, 1);
    playEntry(target);
  }

  $("play").onclick = () => { state.playing = !state.playing; paintPlay(); };
  $("next").onclick = () => step(1);
  $("prev").onclick = () => step(-1);
  let seekFrom = 0;
  $("seek").addEventListener("input", (e) => {
    seekFrom = state.pos; state.pos = +e.target.value;
    pool.stir((state.pos - seekFrom) / 1000);
    paintTime();
  });
  const wave = (strength) => {
    const b = $("volume").getBoundingClientRect(), top = $("player").getBoundingClientRect().top;
    pool.ripple(b.left + (b.width * state.volume) / 100, top, strength);
  };
  let waved = 0;
  $("volume").addEventListener("input", (e) => {
    const was = state.volume;
    state.volume = +e.target.value; state.muted = false;
    paintVolume();
    if (performance.now() - waved > 260) { waved = performance.now(); wave(0.02 + Math.min(Math.abs(state.volume - was), 30) * 0.001); }
  });
  $("mute").onclick = () => { state.muted = !state.muted; paintVolume(); wave(0.03); };

  let tick = performance.now();
  setInterval(() => {
    const t = performance.now(), dt = t - tick;
    tick = t;
    if (!state.playing || !now()) return;
    state.pos += dt;
    if (state.pos >= now().lengthMs) step(1, true); else paintTime();
  }, 250);

  /* ---------- Messages ---------- */

  let undoTo = null, toastTimer = 0;
  function say(text, undo) {
    undoTo = undo || null;
    $("toast-text").textContent = text; $("live").textContent = text;
    $("undo").hidden = !undo;
    const el = $("toast"); el.hidden = true; void el.offsetWidth; el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.hidden = true; }, undo ? 8000 : 3500);
  }
  const snapshot = () => ({ queue: state.queue.slice(), current: state.current, pos: state.pos, playing: state.playing });
  $("undo").onclick = () => {
    if (!undoTo) return;
    Object.assign(state, undoTo);
    paintSong(); paintQueue(); paintResults();
    say("Queue restored");
  };

  /* ---------- Queue ---------- */

  const MODES = [
    ["repeat", "Repeat", "Repeat is on: the queue starts again at the end", "Repeat is off"],
    ["random", "Random", "Random is on: the next song is picked from the queue", "Random is off: songs play in order"],
    ["single", "Single", "Single is on: music stops after this song", "Single is off"],
    ["consume", "Consume", "Consume is on: songs leave the queue after playing", "Consume is off: played songs stay in the queue"]
  ];
  function paintModes() {
    keepFocus(() => {
      $("modes").innerHTML = MODES.map(([k, label]) =>
        `<button type="button" class="mode" data-key="mode-${k}" data-mode="${k}" aria-pressed="${state.modes[k]}">${icon(k)}${label}</button>`).join("");
    });
  }
  $("modes").onclick = (e) => {
    const b = e.target.closest("[data-mode]");
    if (!b) return;
    const k = b.dataset.mode;
    state.modes[k] = !state.modes[k];
    paintModes(); paintQueue();
    const m = MODES.find((x) => x[0] === k);
    say(state.modes[k] ? (k === "single" && state.modes.repeat ? "Single is on: this song repeats" : m[2]) : m[3]);
  };

  // Lists are redrawn whole, so put focus back on the same control afterwards.
  function keepFocus(draw) {
    const key = document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.key : null;
    draw();
    if (key) { const el = document.querySelector(`[data-key="${CSS.escape(key)}"]`); if (el) el.focus({ preventScroll: true }); }
  }

  function rowHtml(t, i, cur) {
    const isNow = i === cur, name = esc(t.title), id = t.tlid;
    const label = isNow ? (state.playing ? "Pause" : "Play") : `Play ${name} now`;
    const end = state.moving === id
      ? `<button type="button" class="tap" data-key="up-${id}" data-do="up" aria-label="Move ${name} up" ${i === 0 ? "disabled" : ""}>${icon("up")}</button>
         <button type="button" class="tap" data-key="down-${id}" data-do="down" aria-label="Move ${name} down" ${i === state.queue.length - 1 ? "disabled" : ""}>${icon("down")}</button>
         <button type="button" class="tap" data-key="done-${id}" data-do="done" aria-label="Finish moving">${icon("check")}</button>`
      : `<button type="button" class="tap grip" data-key="grip-${id}" data-do="grip" aria-label="Move ${name}. Drag, or use the arrow keys">${icon("move")}</button>
         <button type="button" class="tap" data-key="remove-${id}" data-do="remove" aria-label="Remove ${name}">${icon("x")}</button>`;
    return `<li class="row ${isNow ? "now" : i < cur ? "played" : ""}" data-id="${id}" ${isNow ? 'aria-current="true"' : ""}>
      <button type="button" class="art" data-key="play-${id}" data-do="play" aria-label="${label}">${Pour.cover(t.album)}<span class="badge">${icon(isNow && state.playing ? "pause" : "play")}</span></button>
      <div class="words"><strong>${name}</strong><small><span>${esc(t.artist)}</span><span class="num">${clock(t.lengthMs)}</span></small></div>${end}</li>`;
  }

  function paintQueue() {
    const q = state.queue, cur = index();
    $("shuffle").disabled = q.length - cur - 1 < 2;
    $("clear").disabled = !q.length;
    keepFocus(() => {
      if (!q.length) {
        $("queue-list").innerHTML = `<div class="empty"><strong>The queue is empty</strong>Find a song and it will start playing here.<br><a class="solid" href="#search">${icon("search")}Find a song</a></div>`;
        return;
      }
      const part = (title, note, rows) => rows.length
        ? `<section><h3 class="group">${title}${note ? `<span class="num">${note}</span>` : ""}</h3><ol>${rows.join("")}</ol></section>` : "";
      const rows = q.map((t, i) => rowHtml(t, i, cur));
      const left = q.slice(cur + 1);
      $("queue-list").innerHTML =
        part("Played", "", rows.slice(0, Math.max(cur, 0))) +
        part(state.playing ? "Playing now" : "Paused", "", rows.slice(cur, cur + 1)) +
        part("Next", `${left.length} ${left.length === 1 ? "song" : "songs"}, ${Math.round(left.reduce((a, t) => a + t.lengthMs, 0) / 60000)} min`, rows.slice(cur + 1)) +
        (left.length ? "" : `<p class="note">Nothing after this song yet.</p>`) +
        (state.modes.random ? `<p class="note">Random is on, so this order is not followed.</p>` : "");
    });
  }

  function move(id, dir) {
    const i = state.queue.findIndex((t) => t.tlid === id), to = i + dir;
    if (to < 0 || to >= state.queue.length) return;
    const [t] = state.queue.splice(i, 1);
    state.queue.splice(to, 0, t);
    paintQueue(); paintSong();
    const row = document.querySelector(`#queue-list [data-id="${id}"]`);
    row.scrollIntoView({ block: "nearest" });
    if (!row.contains(document.activeElement)) row.querySelector("[data-do=down]:not(:disabled), [data-do=up]:not(:disabled)")?.focus();
    $("live").textContent = `${t.title}, now ${to + 1} of ${state.queue.length}`;
  }

  function removeEntry(id) {
    const i = state.queue.findIndex((t) => t.tlid === id), t = state.queue[i], before = snapshot();
    if (id === state.current) {
      const heir = state.queue[i + 1] || state.queue[i - 1];
      state.queue.splice(i, 1);
      state.current = heir ? heir.tlid : null; state.pos = 0;
      if (!heir) state.playing = false;
    } else state.queue.splice(i, 1);
    paintSong(); paintQueue(); paintResults();
    const rest = document.querySelectorAll("#queue-list [data-do=remove]");
    (rest[Math.min(i, rest.length - 1)] || $("queue-h")).focus({ preventScroll: true });
    say(`Removed ${t.title}`, before);
  }

  let dragged = false;
  $("queue-list").addEventListener("click", (e) => {
    const b = e.target.closest("[data-do]");
    if (!b) return;
    const id = +b.closest(".row").dataset.id;
    switch (b.dataset.do) {
      case "play": if (id === state.current) $("play").click(); else playEntry(id); break;
      case "remove": removeEntry(id); break;
      case "up": move(id, -1); break;
      case "down": move(id, 1); break;
      case "done": state.moving = null; paintQueue(); document.querySelector(`[data-key="grip-${id}"]`).focus(); break;
      case "grip":
        if (dragged) { dragged = false; break; }
        state.moving = id; paintQueue();
        document.querySelector(`#queue-list [data-id="${id}"] .tap:not(:disabled)`).focus();
    }
  });
  $("queue-list").addEventListener("keydown", (e) => {
    const b = e.target.closest("[data-do]");
    if (!b || !["grip", "up", "down"].includes(b.dataset.do) || !["ArrowUp", "ArrowDown"].includes(e.key)) return;
    e.preventDefault();
    move(+b.closest(".row").dataset.id, e.key === "ArrowUp" ? -1 : 1);
  });
  $("queue-list").addEventListener("pointerdown", (e) => {
    const grip = e.target.closest(".grip");
    if (!grip || e.button) return;
    const row = grip.closest(".row"), list = $("queue-list"), startY = e.clientY;
    dragged = false;
    grip.setPointerCapture(e.pointerId);
    const onMove = (ev) => {
      if (!dragged && Math.abs(ev.clientY - startY) < 6) return;
      dragged = true; row.classList.add("lifted");
      const box = list.getBoundingClientRect();
      if (ev.clientY < box.top + 40) list.scrollTop -= 10; else if (ev.clientY > box.bottom - 40) list.scrollTop += 10;
      const others = [...list.querySelectorAll(".row")].filter((r) => r !== row);
      const before = others.find((r) => { const b = r.getBoundingClientRect(); return ev.clientY < b.top + b.height / 2; });
      const last = others[others.length - 1];
      if (before && row.nextElementSibling !== before) before.before(row);
      else if (!before && last && last.nextElementSibling !== row) last.after(row);
      if (!grip.hasPointerCapture(ev.pointerId)) grip.setPointerCapture(ev.pointerId);
    };
    const onEnd = () => {
      removeEventListener("pointermove", onMove); removeEventListener("pointerup", onEnd); removeEventListener("pointercancel", onEnd);
      if (!dragged) return;
      const order = [...list.querySelectorAll(".row")].map((r) => +r.dataset.id);
      state.queue.sort((a, b) => order.indexOf(a.tlid) - order.indexOf(b.tlid));
      paintQueue(); paintSong();
      setTimeout(() => { dragged = false; }, 0);
    };
    addEventListener("pointermove", onMove); addEventListener("pointerup", onEnd); addEventListener("pointercancel", onEnd);
  });

  $("shuffle").onclick = () => {
    const before = snapshot(), cur = index(), rest = state.queue.slice(cur + 1);
    for (let i = rest.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [rest[i], rest[j]] = [rest[j], rest[i]]; }
    state.queue = state.queue.slice(0, cur + 1).concat(rest);
    paintQueue(); say("Shuffled the next songs", before);
  };
  $("clear").onclick = () => {
    const before = snapshot();
    Object.assign(state, { queue: [], current: null, pos: 0, playing: false, moving: null });
    paintSong(); paintQueue(); paintResults();
    say("Queue cleared and music stopped", before);
  };

  /* ---------- Search ---------- */

  const find = { q: M.search.query, only: "all", open: 1, timers: [], status: {}, hits: null };
  M.sources.forEach((s) => { find.status[s.scheme] = s.status; });
  find.hits = M.search;
  const STATUS = { done: ["Done", icon("check")], searching: ["Waiting", '<i class="wait"></i>'], failed: ["Failed", icon("warn")], stopped: ["Stopped", icon("x")], idle: ["Ready", ""] };

  function lookup(q) {
    if (fold(q.trim()) === M.search.query) return M.search;
    const f = fold(q.trim()), has = (...x) => x.some((s) => fold(s).includes(f));
    const seen = new Set();
    const tracks = M.search.tracks.concat(M.queue).filter((t) => {
      const k = `${t.title}|${t.artist}`;
      return !seen.has(k) && seen.add(k) && has(t.title, t.artist, t.album);
    });
    return { tracks, artists: M.search.artists.filter((a) => has(a.name)), albums: M.search.albums.filter((a) => has(a.title, a.artist)) };
  }
  function runSearch(schemes) {
    find.timers.forEach(clearTimeout); find.timers = [];
    const empty = !find.q.trim();
    if (!schemes) find.hits = empty ? null : lookup(find.q);
    M.sources.filter((s) => !schemes || schemes.includes(s.scheme)).forEach((s) => {
      find.status[s.scheme] = empty ? "idle" : "searching";
      // In the mock, YouTube is still working on "odette"; let it answer any other search.
      const slow = s.status === "searching";
      if (empty || (slow && find.hits === M.search)) return;
      find.timers.push(setTimeout(() => { find.status[s.scheme] = slow ? "done" : s.status; paintSources(); paintResults(); }, s.ms || 1800));
    });
    paintSources(); paintResults();
  }
  const list = (names) => names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;

  function paintSources() {
    const by = (st) => M.sources.filter((s) => find.status[s.scheme] === st);
    const busy = by("searching"), bad = by("failed"), stopped = by("stopped");
    keepFocus(() => {
      $("sources").innerHTML =
        `<button type="button" class="source" data-key="src-all" data-src="all" aria-pressed="${find.only === "all"}">All</button>` +
        M.sources.map((s) => {
          const st = find.status[s.scheme];
          return `<button type="button" class="source ${st}" data-key="src-${s.scheme}" data-src="${s.scheme}" aria-pressed="${find.only === s.scheme}">${s.name}<small>${STATUS[st][1]}${STATUS[st][0]}</small></button>`;
        }).join("");
      const btn = (act, label) => `<button type="button" class="text" data-key="search-act" data-act="${act}">${label}</button>`;
      $("progress").innerHTML = busy.length ? `<span>Still searching ${list(busy.map((s) => s.name))}</span>${btn("cancel", "Cancel")}`
        : stopped.length ? `<span>Search stopped before ${list(stopped.map((s) => s.name))} answered</span>${btn("again", "Search again")}`
        : bad.length ? `<span>${list(bad.map((s) => s.name))} did not answer</span>${btn("retry", "Try again")}` : "";
    });
  }
  $("sources").onclick = (e) => {
    const b = e.target.closest("[data-src]");
    if (b) { find.only = b.dataset.src; paintSources(); paintResults(); $("results").scrollTop = 0; }
  };
  $("progress").onclick = (e) => {
    const b = e.target.closest("[data-act]");
    if (!b) return;
    const pick = (st) => Object.keys(find.status).filter((k) => find.status[k] === st);
    if (b.dataset.act === "cancel") {
      find.timers.forEach(clearTimeout);
      pick("searching").forEach((k) => { find.status[k] = "stopped"; });
      paintSources(); paintResults();
    } else runSearch(pick(b.dataset.act === "retry" ? "failed" : "stopped"));
  };

  function paintResults() {
    const box = $("results"), h = find.hits;
    const queued = new Set(state.queue.map((t) => `${t.title}|${t.artist}`));
    const shown = (x) => (find.only === "all" || x.source === find.only) && find.status[x.source] === "done";
    const waiting = Object.keys(find.status).filter((k) => find.status[k] === "searching" && (find.only === "all" || k === find.only));
    box.classList.remove("split");
    if (!h) { box.innerHTML = `<div class="empty"><strong>What should play next?</strong>Type a song, artist or album.</div>`; return; }

    const tracks = h.tracks.map((t, i) => ({ t, i })).filter((x) => shown(x.t));
    const artists = h.artists.filter(shown), albums = h.albums.filter(shown);
    const ghosts = waiting.length ? `<div class="row ghost" aria-hidden="true"><div class="art"></div><div class="words"><i></i><i></i></div></div>` : "";

    if (!tracks.length && !artists.length && !albums.length) {
      const src = find.only !== "all" && sourceName(find.only), st = src && find.status[find.only];
      box.innerHTML = waiting.length ? ghosts.repeat(3)
        : st === "failed" ? `<div class="empty"><strong>${src} did not answer</strong>Try again, or use another source.</div>`
        : st === "stopped" ? `<div class="empty"><strong>${src} was stopped</strong>Search again to get its results.</div>`
        : `<div class="empty"><strong>No match for “${esc(find.q.trim())}”</strong>Check the spelling, or try only the artist or the album.</div>`;
      return;
    }
    const hit = ({ t, i }) => {
      const open = find.open === i, name = esc(t.title), q = queued.has(`${t.title}|${t.artist}`);
      return `<li class="row hit ${open ? "open" : ""}" data-i="${i}">
        <div class="art">${Pour.cover(t.album)}</div>
        <button type="button" class="more" data-key="more-${i}" data-do="more" aria-expanded="${open}"><span class="words"><strong>${name}</strong>
          <small><span>${esc(t.artist)}</span><span class="num">${clock(t.lengthMs)}</span><span class="from">${sourceName(t.source)}</span></small></span></button>
        ${q ? `<span class="in">${icon("check")}In queue</span>` : ""}
        <button type="button" class="tap quick" data-key="quick-${i}" data-do="add" aria-label="Add ${name} to end">${icon("plus")}</button>
        <div class="acts">
          <button type="button" class="act icon" data-key="now-${i}" data-do="now" title="Play now">${icon("play")}<span>Play now</span></button>
          <button type="button" class="act icon" data-key="nxt-${i}" data-do="next" title="Play next">${icon("after")}<span>Play next</span></button>
          <button type="button" class="act main" data-key="add-${i}" data-do="add">${icon("plus")}<span>Add to end</span></button>
        </div></li>`;
    };
    const works = (a) => (h.albums.concat(M.search.albums).find((x) => x.artist === a.name) || { title: "Small Hours" }).title;
    const side = (artists.length ? `<h3 class="group">Artists</h3><div class="people">${artists.map((a) =>
        `<button type="button" class="person" data-key="artist-${esc(a.name)}" data-go="${esc(a.name)}"><span class="art">${Pour.cover(works(a))}</span>
         <span class="words"><strong>${esc(a.name)}</strong><small><span>${a.albums} ${a.albums === 1 ? "album" : "albums"}</span><span>${sourceName(a.source)}</span></small></span></button>`).join("")}</div>` : "") +
      (albums.length ? `<h3 class="group">Albums</h3><div class="albums">${albums.map((a) =>
        `<button type="button" class="record" data-key="album-${esc(a.title)}" data-go="${esc(a.title)}">${Pour.cover(a.title)}<strong>${esc(a.title)}</strong><span>${esc(a.artist)}, ${a.year}<br>${a.tracks} tracks</span></button>`).join("")}</div>` : "");
    keepFocus(() => {
      box.classList.toggle("split", !!side);
      box.innerHTML = `<div>${tracks.length || waiting.length ? `<h3 class="group">Tracks</h3><ol>${tracks.map(hit).join("")}</ol>${ghosts}` : ""}</div>${side ? `<div class="aside">${side}</div>` : ""}`;
    });
  }

  $("results").addEventListener("click", (e) => {
    const go = e.target.closest("[data-go]");
    if (go) { find.q = $("q").value = go.dataset.go; find.open = 0; runSearch(); $("results").scrollTop = 0; $("q").focus({ preventScroll: true }); return; }
    const b = e.target.closest("[data-do]");
    if (!b) return;
    const i = +b.closest(".row").dataset.i;
    if (b.dataset.do === "more") { find.open = find.open === i ? -1 : i; return paintResults(); }
    const { title, artist, album, lengthMs, source } = find.hits.tracks[i];
    const t = { tlid: state.nextId++, title, artist, album, lengthMs, source };
    const before = snapshot(), wasEmpty = !state.queue.length;
    const at = b.dataset.do === "add" ? state.queue.length : index() + 1;
    state.queue.splice(at, 0, t);
    if (b.dataset.do === "now" || wasEmpty) playEntry(t.tlid); else { paintSong(); paintQueue(); }
    paintResults();
    if (wide.matches) document.querySelector(`#queue-list [data-id="${t.tlid}"]`).scrollIntoView({ block: "nearest" });
    say(b.dataset.do === "now" || wasEmpty ? `Playing ${title}` : b.dataset.do === "next" ? `${title} plays next` : `Added ${title} to the end`, before);
  });

  let typing = 0;
  $("q").value = find.q;
  $("q").addEventListener("input", (e) => {
    find.q = e.target.value; find.open = 0;
    clearTimeout(typing); typing = setTimeout(() => runSearch(), 250);
  });
  $("q-clear").onclick = () => { clearTimeout(typing); find.q = $("q").value = ""; runSearch(); $("q").focus(); };
  $("search-form").addEventListener("submit", (e) => { e.preventDefault(); clearTimeout(typing); runSearch(); $("q").blur(); });

  /* ---------- Views: #queue and #search, so the phone's Back button closes a sheet ---------- */

  let opener = null, depth = 0;
  function route(first) {
    const view = { "#queue": "queue", "#search": "search" }[location.hash] || "home";
    const was = document.body.dataset.view;
    if (was === "home" && view !== "home") opener = document.activeElement;
    document.body.dataset.view = view;
    $("queue-sheet").inert = !wide.matches && view !== "queue";
    $("search-sheet").inert = view !== "search";
    pool.fps = !wide.matches && view !== "home" ? 15 : 30;
    if (view === "queue") {
      const cur = document.querySelector(".row.now"), box = $("queue-list");
      if (cur && !wide.matches) box.scrollTop = 0;
      $("queue-h").focus({ preventScroll: true });
    } else if (view === "search") {
      // Opening on a phone should show results, not a keyboard over them.
      if (!first && wide.matches) { $("q").focus({ preventScroll: true }); $("q").select(); }
    } else if (!first && opener && opener.isConnected) opener.focus({ preventScroll: true });
  }
  function close() {
    if (depth > 0) history.back();
    else { history.replaceState(null, "", location.pathname + location.search); route(); }
  }
  document.addEventListener("click", (e) => {
    if (e.target.closest('a[href^="#"]')) depth = 1;
    if (e.target.closest("[data-close]") || (e.target.id === "pool" && document.body.dataset.view !== "home")) close();
  });
  addEventListener("keydown", (e) => {
    if (e.key === "Escape" && document.body.dataset.view !== "home") close();
    if (e.key === "/" && !/INPUT/.test(document.activeElement.tagName)) { e.preventDefault(); depth = 1; location.hash = "search"; }
  });
  addEventListener("hashchange", () => { route(); if (document.body.dataset.view === "home") depth = 0; });
  wide.addEventListener("change", () => route(true));
  new ResizeObserver(() => document.documentElement.style.setProperty("--slab-h", `${$("player").offsetHeight}px`)).observe($("player"));

  $("room-name").textContent = M.room;
  $("room-count").textContent = `${M.listeners} listeners`;
  paintSong(); paintVolume(); paintModes(); paintQueue(); paintSources(); paintResults();
  route(true);
})();
