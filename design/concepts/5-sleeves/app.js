(() => {
  const $ = (id) => document.getElementById(id);
  const root = document.documentElement;
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
  const clock = (ms) => `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, "0")}`;
  const still = matchMedia("(prefers-reduced-motion: reduce)");
  const wide = matchMedia("(min-width: 900px)");
  const icon = (id) => `<svg class="i" aria-hidden="true"><use href="#i-${id}"/></svg>`;

  // Sprite: icons on one 24 px grid, plus one symbol per sleeve
  const ICONS = {
    play: '<path d="M6 3.5 21 12 6 20.5Z" fill="currentColor" stroke="none"/>',
    pause: '<path d="M5 4h5v16H5zM14 4h5v16h-5z" fill="currentColor" stroke="none"/>',
    next: '<path d="M4 4.5 15 12 4 19.5Z" fill="currentColor" stroke="none"/><path d="M18.5 4v16"/>',
    prev: '<path d="M20 4.5 9 12l11 7.5Z" fill="currentColor" stroke="none"/><path d="M5.5 4v16"/>',
    vol: '<path d="M3 9h4l6-5v16l-6-5H3z" fill="currentColor" stroke="none"/><path d="M16 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13"/>',
    mute: '<path d="M3 9h4l6-5v16l-6-5H3z" fill="currentColor" stroke="none"/><path d="m16 9 6 6m0-6-6 6"/>',
    random: '<path d="M2 7h4l9 10h6M2 17h4l3-3.3M12.3 10 15 7h6M18 3.5 21.5 7 18 10.5M18 13.5l3.5 3.5-3.5 3.5"/>',
    search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m15.5 15.5 6 6"/>',
    x: '<path d="m5 5 14 14M19 5 5 19"/>',
    grip: '<path d="M4 8h16M4 12h16M4 16h16"/>',
    up: '<path d="M12 21V4M5 11l7-7 7 7"/>',
    down: '<path d="M12 3v17M5 13l7 7 7-7"/>',
    plus: '<path d="M12 4v16M4 12h16"/>',
    crate: '<path d="M3 12h18v9H3zM6 8.5h12M8.5 5h7"/>',
    list: '<path d="M3 6h18M3 12h18M3 18h18"/>',
    expand: '<path d="M9 5 2 12l7 7M15 5l7 7-7 7"/>',
    done: '<path d="m4 12 6 6L20 6"/>',
    searching: '<path d="M12 3a9 9 0 1 1-9 9"/>',
    failed: '<path d="M12 3v11M12 18v3"/>',
    stopped: '<path d="M6 6h12v12H6z"/>'
  };
  const names = Object.keys(SLEEVES);
  $("sprite").innerHTML = Object.entries(ICONS).map(([id, d]) => `<symbol id="i-${id}" viewBox="0 0 24 24">${d}</symbol>`).join("") +
    names.map((n, i) => `<symbol id="s-${i}" viewBox="0 0 600 600">${SLEEVES[n].art()}</symbol>`).join("");
  const art = (album) => `<svg viewBox="0 0 600 600" aria-hidden="true"><use href="#s-${names.indexOf(album)}"/></svg>`;

  // Colour: a cover gives four flat colours; quieter text and fills are mixed from them and checked for AA
  const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const mix = (a, b, t) => "#" + rgb(a).map((v, i) => Math.round(v + (rgb(b)[i] - v) * t).toString(16).padStart(2, "0")).join("");
  const lum = (h) => rgb(h).map((v) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
  const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  const tones = (bg, fg) => {
    let tint = mix(bg, fg, 0.13);
    if (contrast(fg, tint) < 5) tint = mix(bg, lum(fg) > lum(bg) ? "#000000" : "#ffffff", 0.16);
    let soft = fg;
    for (let t = 0.34; t > 0; t -= 0.02) { const c = mix(fg, bg, t); if (contrast(c, bg) >= 4.6 && contrast(c, tint) >= 4.6) { soft = c; break; } }
    return { tint, soft };
  };
  const paint = (album) => {
    const s = SLEEVES[album], a = tones(s.ground, s.ink), b = tones(s.panel, s.onPanel);
    const set = { ground: s.ground, ink: s.ink, "ink-soft": a.soft, "ink-tint": a.tint, panel: s.panel, "on-panel": s.onPanel, "on-panel-soft": b.soft, "panel-tint": b.tint, "dock-tint": mix(s.ink, s.ground, 0.3) };
    for (const k in set) root.style.setProperty("--" + k, set[k]);
  };

  // State
  const M = window.MOCK;
  const S = {
    queue: M.queue.map((t) => ({ ...t })), current: M.currentTlid, playing: M.state === "playing", pos: M.positionMs,
    volume: M.volume, muted: M.muted, modes: { ...M.modes }, browse: null, moving: null, fresh: null,
    query: M.search.query, only: null, pick: null, open: "Steam",
    sources: M.sources.map((s) => ({ ...s }))
  };
  let nextId = Math.max(...S.queue.map((t) => t.tlid)) + 1;
  const at = () => S.queue.findIndex((t) => t.tlid === S.current);
  const song = () => S.queue[at()];
  const view = () => document.body.dataset.view;
  const sourceName = (scheme) => M.sources.find((s) => s.scheme === scheme).name;
  const same = (a, b) => a.title === b.title && a.artist === b.artist;
  const say = (text) => { $("live").textContent = ""; requestAnimationFrame(() => { $("live").textContent = text; }); };

  // Crate
  const stack = $("stack"), sleeves = new Map();
  const LAST = 7;
  function pose(rel) {
    if (rel >= 0) return { z: -rel * 0.105, y: 0, rx: Math.min(rel, 1) * 3, o: rel > LAST ? 0 : 1, i: -Math.round(rel) };
    const older = Math.max(0, -rel - 1);
    return { z: older * 0.028, y: 0, rx: -72 * Math.min(1, -rel) - older * 1.5, o: older > 3 ? 0 : 1, i: 50 - Math.ceil(older) };
  }
  const put = (el, p) => {
    el.style.transform = `translate3d(0, calc(var(--S) * ${p.y.toFixed(3)}), calc(var(--S) * ${p.z.toFixed(4)})) rotateX(${p.rx.toFixed(2)}deg)`;
    el.style.opacity = p.o; el.style.zIndex = p.i; el.classList.toggle("gone", !p.o);
  };
  function drawCrate() {
    const front = S.browse ?? Math.max(0, at()), held = $("crate").classList.contains("held");
    const keep = new Set(S.queue.map((t) => t.tlid));
    for (const [id, s] of sleeves) if (!keep.has(id)) {
      const fell = s.rel < 0 || s.finished;
      s.el.classList.add("fall"); s.el.style.transitionDelay = "0s, .4s";
      put(s.el, fell ? { ...pose(-1.6), o: 0 } : { ...pose(s.rel), y: -0.45, o: 0 });
      setTimeout(() => s.el.remove(), 700); sleeves.delete(id);
    }
    S.queue.forEach((t, i) => {
      let s = sleeves.get(t.tlid);
      const rel = i - front, first = !s;
      if (first) {
        const c = SLEEVES[t.album], el = document.createElement("div");
        el.className = "sleeve"; el.dataset.tlid = t.tlid;
        el.innerHTML = `<div class="body"><div class="face">${art(t.album)}</div><div class="rear" style="background:${c.panel};color:${c.onPanel}"><span>${esc(t.title)}</span><span>${esc(t.artist)}</span></div><div class="edge" style="background:${mix(c.ground, "#ffffff", 0.45)}"></div></div>`;
        s = { el, rel }; sleeves.set(t.tlid, s); stack.append(el);
        if (root.classList.contains("ready")) { put(el, { ...pose(rel), y: -1.1, o: 0 }); el.offsetWidth; }
      }
      const falls = s.rel > -0.5 && rel <= -0.5;
      s.el.classList.toggle("fall", falls && !held);
      s.el.classList.toggle("behind", rel > 0);
      // Records that stand closer move first, so a jump of several reads as a riffle
      const wait = falls ? clamp(s.rel, 0, 6) * 0.07 : clamp(rel, 0, 6) * 0.028;
      s.el.style.transitionDelay = held || still.matches ? "0s" : `${wait}s, ${falls ? wait + 0.4 : 0}s`;
      put(s.el, pose(rel));
      if (rel === 0 && s.rel > 0 && !held && !still.matches) {
        s.el.firstChild.animate([{ transform: "none" }, { transform: "translateY(-9%) rotateX(5deg)", offset: 0.4, easing: "cubic-bezier(.5,0,.3,1)" }, { transform: "none" }], { duration: 760, easing: "cubic-bezier(.2,.7,.3,1)" });
      }
      s.rel = rel;
    });
    let vacant = $("crate").querySelector(".vacant");
    if (!S.queue.length && !vacant) $("crate").insertAdjacentHTML("beforeend", '<p class="vacant">The crate is empty. Search for a song and add it.</p>');
    if (S.queue.length && vacant) vacant.remove();
  }
  function measure() {
    const box = $("crate"), w = box.clientWidth, h = box.clientHeight;
    if (!w || !h) return;
    const big = wide.matches, list = view() === "queue";
    const lip = big ? clamp(h * 0.075, 36, 60) : clamp(h * 0.09, 28, 42);
    const size = big ? Math.min((w - 40) / 1.13, (h - lip - 8) / 1.33) : Math.min(w * 0.87, (h - lip - 6) / 1.33);
    root.style.setProperty("--S", `${Math.floor(size)}px`);
    root.style.setProperty("--lip", `${Math.round(lip)}px`);
    root.style.setProperty("--x", big ? (list ? `${Math.max(40, (w - size * 1.1) / 2)}px` : "40px") : `${Math.round((w - size) / 2)}px`);
    root.style.setProperty("--eye", big ? "162%" : "78%");
  }
  function look(i, quiet) {
    if (!S.queue.length) return;
    i = clamp(i, 0, S.queue.length - 1);
    S.browse = i === at() ? null : i;
    drawCrate(); drawNow();
    if (!quiet) say(`${S.queue[i].title} by ${S.queue[i].artist}. ${place(i)}`);
  }

  // Title block
  const place = (i) => { const d = i - at(); return d === 0 ? `From ${sourceName(S.queue[i].source)}` : d === 1 ? "Next up" : d > 0 ? `In ${d} songs` : "Played"; };
  let shown = "";
  function drawNow() {
    const i = S.browse ?? at(), t = S.queue[i];
    $("now").hidden = !t;
    if (!t) { shown = ""; return; }
    $("title").textContent = t.title; $("artist").textContent = t.artist; $("album").textContent = t.album;
    $("where").textContent = place(i);
    const away = S.browse !== null;
    $("peekPlay").hidden = $("peekBack").hidden = !away;
    $("nearer").disabled = i === 0; $("deeper").disabled = i === S.queue.length - 1;
    const { wdth, wght, align } = SLEEVES[t.album].type, now = $("now");
    now.style.setProperty("--t-wdth", wdth + "%"); now.style.setProperty("--t-wght", wght); now.style.setProperty("--t-align", align);
    now.classList.toggle("viet", /[ăđơưĂĐƠƯ\u1ea0-\u1ef9]/.test(t.title));
    fit();
    const key = t.tlid + "";
    if (shown && shown !== key && !still.matches) $("title").animate([{ opacity: 0, transform: "translateY(.25em)" }, { opacity: 1, transform: "none" }], { duration: 420, easing: "cubic-bezier(.16,1,.3,1)" });
    shown = key;
  }
  function fit() {
    const box = $("fit"), h = $("title");
    if (!box.clientWidth) return;
    h.style.textAlign = "left"; h.style.overflowWrap = "normal";
    let lo = 18, hi = wide.matches ? 136 : 76;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; h.style.fontSize = m + "px"; h.scrollWidth <= box.clientWidth && h.offsetHeight <= box.clientHeight ? (lo = m) : (hi = m); }
    h.style.fontSize = (lo * 0.98).toFixed(1) + "px"; h.style.textAlign = h.style.overflowWrap = "";
  }

  // Queue list
  let listed = null;
  function drawRows() {
    const ci = at(), keep = document.activeElement?.dataset?.key;
    $("rows").innerHTML = S.queue.map((t, i) => {
      const cls = i === ci ? "current" : i < ci ? "played" : "", by = i === ci ? (S.playing ? "Playing" : "Paused") : i < ci ? "Played" : "";
      return `<li class="row ${cls} ${S.fresh === t.tlid ? "new" : ""}" data-tlid="${t.tlid}"${i === ci ? ' aria-current="true"' : ""}>
        <button class="row-main" data-act="play" data-key="p${t.tlid}" aria-label="Play ${esc(t.title)} by ${esc(t.artist)}${by ? ". " + by : ""}">
          <span class="thumb">${art(t.album)}</span>
          <span><span class="name">${esc(t.title)}</span><span class="by">${esc(t.artist)}</span></span>
          <span class="col clip">${esc(t.album)}</span><span class="col">${sourceName(t.source)}</span>
          <span class="len">${clock(t.lengthMs)}</span>
        </button>
        <button class="icon" data-act="remove" data-key="x${t.tlid}" aria-label="Remove ${esc(t.title)}">${icon("x")}</button>
        <button class="icon grip" data-act="move" data-key="m${t.tlid}" aria-expanded="${S.moving === t.tlid}" aria-label="Move ${esc(t.title)}, position ${i + 1} of ${S.queue.length}. Drag, or use the arrow keys">${icon("grip")}</button>
        ${S.moving === t.tlid ? `<div class="more"><button class="btn" data-act="up" data-key="u${t.tlid}" ${i ? "" : "disabled"}>${icon("up")}Up</button><button class="btn" data-act="down" data-key="d${t.tlid}" ${i < S.queue.length - 1 ? "" : "disabled"}>${icon("down")}Down</button>${i !== ci ? `<button class="btn" data-act="soon" data-key="s${t.tlid}">Play next</button>` : ""}</div>` : ""}
      </li>`;
    }).join("") || '<li class="empty">Nothing in the queue. Search for a song and add it.</li>';
    const spot = S.fresh ?? (S.current !== listed ? S.current : null); S.fresh = null; listed = S.current;
    if (spot !== null) $("rows").querySelector(`[data-tlid="${spot}"]`)?.scrollIntoView({ block: "nearest" });
    if (keep) $("rows").querySelector(`[data-key="${keep}"]`)?.focus({ preventScroll: true });
    $("shuffle").disabled = S.queue.length - ci < 3; $("clear").disabled = !S.queue.length;
  }
  const flip = (change) => {
    const spot = () => new Map([...$("rows").children].map((li) => [li.dataset.tlid, li.getBoundingClientRect().top]));
    const before = spot(); change();
    if (still.matches) return;
    const after = spot();
    for (const li of $("rows").children) {
      const d = before.get(li.dataset.tlid) - after.get(li.dataset.tlid);
      if (d) li.animate([{ transform: `translateY(${d}px)` }, { transform: "none" }], { duration: 260, easing: "cubic-bezier(.16,1,.3,1)" });
    }
  };
  function move(tlid, to) {
    const from = S.queue.findIndex((t) => t.tlid === tlid);
    to = clamp(to, 0, S.queue.length - 1);
    if (from === to) return;
    S.queue.splice(to, 0, ...S.queue.splice(from, 1)); S.browse = null;
    flip(render);
    say(`${S.queue[to].title} moved to position ${to + 1} of ${S.queue.length}`);
  }

  // Player
  function drawDock() {
    const t = song();
    document.body.classList.toggle("elsewhere", view() !== "crate" && !!t);
    $("mini").innerHTML = t ? `${art(t.album)}<span>${esc(t.title)}<br><span>${esc(t.artist)}</span></span>` : "";
    $("play").innerHTML = icon(S.playing ? "pause" : "play"); $("play").setAttribute("aria-label", S.playing ? "Pause" : "Play");
    for (const id of ["play", "prev", "next", "seek"]) $(id).disabled = !t;
    $("seek").max = t ? t.lengthMs : 1; $("length").textContent = clock(t ? t.lengthMs : 0);
    $("mute").innerHTML = icon(S.muted ? "mute" : "vol"); $("mute").setAttribute("aria-label", S.muted ? "Unmute" : "Mute");
    $("volume").value = S.volume; $("vol").style.setProperty("--v", (S.muted ? 0 : S.volume) + "%");
    for (const b of $("vol").querySelectorAll("b")) b.textContent = S.muted ? "Muted" : S.volume;
    $("modes").innerHTML = [["repeat", "Repeat", "Start again when the queue ends"], ["random", "Random", "Play in random order"], ["single", "Single", "Stop after each song"], ["consume", "Consume", "Remove songs once they have played"]]
      .map(([k, label, hint]) => `<button data-mode="${k}" aria-pressed="${S.modes[k]}" title="${hint}">${label}</button>`).join("");
    drawTime();
  }
  function drawTime() {
    const t = song(), len = t ? t.lengthMs : 1, el = $("seek");
    el.value = t ? S.pos : 0; el.style.setProperty("--p", (100 * (t ? S.pos : 0)) / len + "%");
    $("elapsed").textContent = clock(t ? S.pos : 0); el.setAttribute("aria-valuetext", `${clock(S.pos)} of ${clock(len)}`);
  }
  function start(tlid) { S.current = tlid; S.pos = 0; S.playing = true; S.browse = null; repaint(); }
  function advance(auto) {
    const i = at(), t = song();
    if (!t) return;
    if (auto && S.modes.single) { S.pos = 0; S.playing = S.modes.repeat; if (S.playing || !S.modes.consume) return render(); }
    const rest = S.queue.slice(i + 1);
    let to = S.modes.random && rest.length ? rest[Math.floor(Math.random() * rest.length)] : rest[0];
    if (!to && S.modes.repeat) to = S.queue.find((q) => q !== t) ?? t;
    if (S.modes.consume && to !== t) { const s = sleeves.get(t.tlid); if (s) s.finished = true; S.queue.splice(i, 1); }
    if (to) { const playing = S.playing; start(to.tlid); if (!playing) { S.playing = false; drawDock(); drawRows(); } return; }
    S.playing = false; S.pos = 0; if (!song()) S.current = S.queue.at(-1)?.tlid ?? null;
    render();
  }

  // Undo keeps a shared room friendly: nothing asks first, everything can be taken back
  let toastTimer;
  function toast(text, before) {
    $("toastText").textContent = text; $("toast").hidden = false; clearTimeout(toastTimer);
    $("undo").onclick = () => { Object.assign(S, before); $("toast").hidden = true; render(); say("Undone"); };
    toastTimer = setTimeout(() => { $("toast").hidden = true; }, 6000);
  }
  const snap = () => ({ queue: [...S.queue], current: S.current, pos: S.pos, playing: S.playing });
  function remove(tlid) {
    const i = S.queue.findIndex((t) => t.tlid === tlid), t = S.queue[i], before = snap();
    S.queue.splice(i, 1); S.browse = null; S.moving = null;
    if (tlid === S.current) { S.current = (S.queue[i] ?? S.queue[i - 1])?.tlid ?? null; S.pos = 0; if (!S.queue.length) S.playing = false; }
    flip(render); toast(`Removed ${t.title}`, before);
    ($("rows").children[Math.min(i, S.queue.length - 1)]?.querySelector('[data-act="remove"]') ?? $("list")).focus({ preventScroll: true });
  }
  function add(track, how) {
    const before = snap(), t = { tlid: nextId++, title: track.title, artist: track.artist, album: track.album, lengthMs: track.lengthMs, source: track.source };
    how === "end" ? S.queue.push(t) : S.queue.splice(at() + 1, 0, t);
    S.fresh = t.tlid; S.browse = null;
    if (how === "now" || !song()) start(t.tlid); else flip(render);
    toast(how === "now" ? `Playing ${t.title}` : how === "next" ? `${t.title} plays next` : `Added ${t.title} to the end`, before);
  }

  // Search
  const known = [...M.search.tracks, ...M.queue.filter((q) => !M.search.tracks.some((t) => same(t, q)))];
  function results() {
    const plain = (s) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d"), q = plain(S.query.trim());
    if (!q) return { tracks: [], artists: [], albums: [] };
    if (q === M.search.query) return M.search;
    const has = (...f) => f.some((s) => plain(s).includes(q));
    return { tracks: known.filter((t) => has(t.title, t.artist, t.album)), artists: M.search.artists.filter((a) => has(a.name)), albums: M.search.albums.filter((a) => has(a.title, a.artist)) };
  }
  function drawSearch() {
    if (document.activeElement !== $("q") && view() === "search") $("q").value = S.query;
    const keep = document.activeElement?.dataset?.key, r = results(), from = (x) => !S.only || x.source === S.only;
    const label = { done: "Done", searching: "Searching", failed: "Failed", stopped: "Stopped" };
    $("sources").innerHTML = S.sources.map((s) => `<button data-source="${s.scheme}" data-key="f${s.scheme}" aria-pressed="${S.only === s.scheme}">${s.name}<small class="${s.status}">${icon(s.status)}${label[s.status]}</small></button>`).join("");
    const list = (st) => S.sources.filter((s) => s.status === st).map((s) => s.name).join(", "), busy = list("searching"), bad = list("failed"), cut = list("stopped");
    $("status").innerHTML = (busy ? `<button class="btn" data-key="cancel" id="cancel">Cancel ${busy.includes(",") ? "search" : busy}</button>` : "") +
      (bad || cut ? `<button class="btn" data-key="retry" id="retry">Retry ${[bad, cut].filter(Boolean).join(", ")}</button>` : "") || "<span>All sources answered.</span>";
    const news = [busy && `Still searching ${busy}.`, bad && `${bad} failed.`, cut && `${cut} stopped.`].filter(Boolean).join(" ");
    if ($("news").textContent !== news) $("news").textContent = news;

    const artists = r.artists.filter(from), albums = r.albums.filter(from), loose = albums.filter((a) => !artists.some((x) => x.name === a.artist));
    const chosen = (kind, name) => S.pick && S.pick.kind === kind && S.pick.name === name;
    const sleeve = (a) => `<button class="album" data-kind="album" data-name="${esc(a.title)}" data-key="b${esc(a.title)}" aria-pressed="${!!chosen("album", a.title)}" aria-label="${esc(a.title)} by ${esc(a.artist)}, ${a.year}, ${a.tracks} tracks, ${sourceName(a.source)}"><span class="card">${art(a.title)}</span></button>`;
    $("bin").innerHTML = artists.map((a) => `<button class="divider" data-kind="artist" data-name="${esc(a.name)}" data-key="a${esc(a.name)}" aria-pressed="${!!chosen("artist", a.name)}"><span class="card"><span class="tab">${esc(a.name)}</span><small>${a.albums} ${a.albums === 1 ? "album" : "albums"}<br>${sourceName(a.source)}</small></span></button>${albums.filter((x) => x.artist === a.name).map(sleeve).join("")}`).join("") +
      (loose.length ? `<button class="divider" data-kind="loose" data-name="" data-key="loose" aria-pressed="${S.pick?.kind === "loose"}"><span class="card"><span class="tab">Other albums</span></span></button>${loose.map(sleeve).join("")}` : "");
    $("bin").hidden = !artists.length && !albums.length;

    const p = S.pick, hits = r.tracks.filter(from).filter((t) => !p || (p.kind === "album" ? t.album === p.name : p.kind === "artist" ? t.artist === p.name : loose.some((a) => a.title === t.album)));
    const album = p?.kind === "album" && r.albums.find((a) => a.title === p.name);
    $("tracksHead").parentElement.classList.toggle("plain", !p && !S.only); $("tracksHead").textContent = album ? `${album.title}, ${album.year}` : p?.name || "Tracks"; $("unfilter").hidden = !p && !S.only;
    const cur = song();
    $("tracks").innerHTML = hits.map((t) => {
      const on = cur && same(cur, t), queued = S.queue.some((q) => same(q, t)), open = S.open === t.title, i = known.indexOf(t);
      return `<li class="hit ${open ? "is-open" : ""}"><button class="open" data-hit="${i}" data-how="toggle" data-key="o${i}" aria-expanded="${open}"><span class="thumb">${art(t.album)}</span><span><span class="name">${esc(t.title)}</span><span class="by">${on || queued ? `<span class="tag">${on ? "Playing" : "In queue"}</span>` : ""}${esc(t.artist)}, ${esc(t.album)}</span></span><span class="len"><span class="src">${sourceName(t.source)}</span>${clock(t.lengthMs)}</span></button>
        <button class="icon add" data-hit="${i}" data-how="end" data-key="e${i}" aria-label="Add ${esc(t.title)} to the end">${icon("plus")}</button>
        <div class="acts">${[["now", "Play now"], ["next", "Play next"], ["end", "Add to end"]].map(([how, text]) => `<button class="btn" data-hit="${i}" data-how="${how}" data-key="${how}${i}" aria-label="${text}: ${esc(t.title)}">${text}</button>`).join("")}</div></li>`;
    }).join("") || `<li class="empty">${S.query.trim() ? (p || S.only ? "No tracks here in these results. Show all to see the rest." : `Nothing found for “${esc(S.query.trim())}”. Check the spelling or try the artist.`) : "Type a song, artist or album."}</li>`;
    if (keep) $("results").querySelector(`[data-key="${CSS.escape(keep)}"]`)?.focus({ preventScroll: true });
  }

  function render() {
    const t = song();
    if (t) { paint(t.album); document.title = `${t.title}, ${t.artist}`; } else document.title = "Mopidy Coffee";
    drawNow(); drawCrate(); drawRows(); drawDock(); drawSearch();
  }
  // A new record repaints the room: the new colours wipe across from the crate, and each
  // pixel keeps a readable pair the whole time. The crate stays live above the wipe.
  let painted = song()?.album, wipes = 0;
  function repaint() {
    const album = song()?.album, change = album !== painted;
    painted = album;
    if (!change || still.matches || !document.startViewTransition || document.hidden) return render();
    const mine = ++wipes; root.classList.add("wiping");
    const wipe = document.startViewTransition(render);
    wipe.ready.catch(() => {}); // A second press during the wipe skips the first one
    wipe.finished.finally(() => { if (mine === wipes) root.classList.remove("wiping"); });
  }
  function go(v) {
    if (!["crate", "queue", "search"].includes(v)) v = "crate";
    document.body.dataset.view = v;
    for (const a of document.querySelectorAll("[data-go]")) a.dataset.go === v ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current");
    $("expand").setAttribute("aria-label", v === "queue" ? "Make the queue narrow" : "Make the queue wide"); $("expand").setAttribute("aria-pressed", v === "queue");
    S.browse = null; $("toast").hidden = true;
    if (document.activeElement !== $("q") || v === "search") $("q").value = v === "search" ? S.query : "";
    measure(); drawNow(); drawCrate(); drawDock();
  }
  const visit = (v) => { if (location.hash.slice(1) !== v) location.hash = v; else go(v); };

  // Events
  $("room").textContent = M.room; $("listeners").textContent = `${M.listeners} listening`;
  $("play").onclick = () => { S.playing = !S.playing; drawDock(); drawRows(); };
  $("next").onclick = () => advance(false);
  $("prev").onclick = () => { const i = at(); if (S.pos > 5000 && i === 0) { S.pos = 0; drawTime(); } else if (i > 0) start(S.queue[i - 1].tlid); else { S.pos = 0; drawTime(); } };
  $("seek").oninput = (e) => { S.pos = +e.target.value; drawTime(); };
  $("volume").oninput = (e) => { S.volume = +e.target.value; S.muted = false; drawDock(); };
  $("mute").onclick = () => { S.muted = !S.muted; drawDock(); };
  $("modes").onclick = (e) => { const k = e.target.closest("button")?.dataset.mode; if (k) { S.modes[k] = !S.modes[k]; drawDock(); $("modes").querySelector(`[data-mode="${k}"]`).focus(); } };
  $("mini").onclick = () => { visit("crate"); $("play").focus(); };
  $("nearer").onclick = () => look((S.browse ?? at()) - 1); $("deeper").onclick = () => look((S.browse ?? at()) + 1);
  $("peekBack").onclick = () => look(at()); $("peekPlay").onclick = () => start(S.queue[S.browse].tlid);
  $("expand").onclick = () => visit(view() === "queue" ? "crate" : "queue");
  $("shuffle").onclick = () => {
    const before = snap(), i = at() + 1, rest = S.queue.slice(i);
    for (let n = rest.length - 1; n > 0; n--) { const j = Math.floor(Math.random() * (n + 1)); [rest[n], rest[j]] = [rest[j], rest[n]]; }
    S.queue = [...S.queue.slice(0, i), ...rest]; S.browse = null; flip(render); toast("Shuffled what is coming up", before);
  };
  $("clear").onclick = () => { const before = snap(); Object.assign(S, { queue: [], current: null, playing: false, pos: 0, browse: null }); render(); toast("Cleared the queue", before); };

  $("rows").onclick = (e) => {
    const b = e.target.closest("[data-act]"); if (!b) return;
    const id = +b.closest("li").dataset.tlid, i = S.queue.findIndex((t) => t.tlid === id), act = b.dataset.act;
    if (act === "play") id === S.current ? $("play").click() : start(id);
    if (act === "remove") remove(id);
    if (act === "up") move(id, i - 1);
    if (act === "down") move(id, i + 1);
    if (act === "soon") { S.moving = null; move(id, i > at() ? at() + 1 : at()); }
    if (act === "move" && !dragged) { S.moving = S.moving === id ? null : id; drawRows(); }
    dragged = false;
  };
  $("rows").onkeydown = (e) => {
    const b = e.target.closest('[data-act="move"]'), d = { ArrowUp: -1, ArrowDown: 1 }[e.key];
    if (b && d) { e.preventDefault(); const id = +b.closest("li").dataset.tlid; move(id, S.queue.findIndex((t) => t.tlid === id) + d); }
  };
  let dragged = false;
  $("rows").onpointerdown = (e) => {
    const grip = e.target.closest(".grip"); if (!grip || e.button) return;
    const li = grip.closest("li"), rows = $("rows"); let y0 = e.clientY, on = false; dragged = false;
    const shift = (ev) => {
      let dy = ev.clientY - y0;
      if (!on && Math.abs(dy) < 5) return;
      if (!on) { on = dragged = true; li.classList.add("lift"); grip.setPointerCapture(e.pointerId); }
      for (const sib of [li.previousElementSibling, li.nextElementSibling]) {
        if (!sib) continue;
        const up = sib === li.previousElementSibling, h = sib.offsetHeight;
        if (up ? dy < -h / 2 : dy > h / 2) {
          const top = li.offsetTop, was = sib.offsetTop; up ? sib.before(li) : sib.after(li);
          const jump = li.offsetTop - top; y0 += jump; dy -= jump;
          if (!still.matches) sib.animate([{ transform: `translateY(${was - sib.offsetTop}px)` }, { transform: "none" }], { duration: 180, easing: "ease-out" });
          break;
        }
      }
      li.style.transform = `translateY(${dy}px)`;
      const box = rows.getBoundingClientRect(); if (ev.clientY < box.top + 40) rows.scrollTop -= 8; if (ev.clientY > box.bottom - 40) rows.scrollTop += 8;
    };
    const end = () => {
      removeEventListener("pointermove", shift); removeEventListener("pointerup", end); removeEventListener("pointercancel", end);
      if (!on) return;
      const order = [...rows.children].map((x) => +x.dataset.tlid);
      S.queue.sort((a, b) => order.indexOf(a.tlid) - order.indexOf(b.tlid)); S.browse = null; render();
      setTimeout(() => { dragged = false; });
    };
    addEventListener("pointermove", shift); addEventListener("pointerup", end); addEventListener("pointercancel", end);
  };

  // Flicking the crate looks through it. It never changes the music for the room.
  const crate = $("crate"); let hold = null, spin = 0, spinTimer;
  crate.onpointerdown = (e) => { if (e.button || !S.queue.length) return; hold = { y: e.clientY, t: e.timeStamp, from: S.browse ?? at(), target: e.target.closest(".sleeve"), on: false }; crate.setPointerCapture(e.pointerId); };
  crate.onpointermove = (e) => {
    if (!hold) return;
    const dy = e.clientY - hold.y;
    if (!hold.on && Math.abs(dy) < 6) return;
    hold.on = true; crate.classList.add("held");
    S.browse = clamp(hold.from + dy / (stack.offsetWidth * 0.5), 0, S.queue.length - 1); drawCrate();
  };
  const drop = (e) => {
    if (!hold) return;
    const h = hold, dy = e.clientY - h.y; hold = null; crate.classList.remove("held");
    if (h.on) {
      const fast = Math.abs(dy) / Math.max(1, e.timeStamp - h.t) > 0.35, b = S.browse;
      look(fast ? (dy > 0 ? Math.max(Math.ceil(b), h.from + 1) : Math.min(Math.floor(b), h.from - 1)) : Math.round(b + Math.sign(dy) * 0.25));
    } else if (h.target) look(S.queue.findIndex((t) => t.tlid === +h.target.dataset.tlid));
  };
  crate.onpointerup = drop; crate.onpointercancel = drop;
  crate.addEventListener("wheel", (e) => {
    e.preventDefault(); spin += e.deltaY; clearTimeout(spinTimer); spinTimer = setTimeout(() => { spin = 0; }, 160);
    if (Math.abs(spin) > 50) { look((S.browse ?? at()) + Math.sign(spin)); spin = 0; }
  }, { passive: false });

  let retryTimer;
  $("results").onclick = (e) => {
    const b = e.target.closest("button"); if (!b) return;
    const d = b.dataset;
    if (d.source) S.only = S.only === d.source ? null : d.source;
    else if (d.kind) { S.pick = S.pick?.kind === d.kind && S.pick.name === d.name ? null : { kind: d.kind, name: d.name }; }
    else if (b.id === "unfilter") { S.pick = S.only = null; }
    else if (b.id === "cancel") { clearTimeout(retryTimer); S.sources.forEach((s) => { if (s.status === "searching") s.status = "stopped"; }); }
    else if (b.id === "retry") {
      const again = S.sources.filter((s) => s.status === "failed" || s.status === "stopped"); again.forEach((s) => { s.status = "searching"; });
      retryTimer = setTimeout(() => { again.forEach((s) => { if (M.sources.find((m) => m.scheme === s.scheme).status === "failed" && s.status === "searching") s.status = "failed"; }); drawSearch(); }, 2500);
    } else if (d.how === "toggle") { const t = known[d.hit].title; S.open = S.open === t ? null : t; }
    else if (d.how) return add(known[d.hit], d.how);
    drawSearch();
  };
  $("q").oninput = (e) => { S.query = e.target.value; S.pick = null; S.open = null; if (view() !== "search") visit("search"); drawSearch(); };
  $("q").onfocus = () => { if (view() !== "search") visit("search"); };
  $("find").onsubmit = (e) => { e.preventDefault(); $("q").blur(); };
  addEventListener("keydown", (e) => {
    const typing = e.target.matches("input");
    if (e.key === "Escape" && view() !== "crate") visit("crate");
    if (e.key === "/" && !typing) { e.preventDefault(); visit("search"); setTimeout(() => $("q").select(), 60); }
  });
  addEventListener("hashchange", () => go(location.hash.slice(1)));
  new ResizeObserver(() => { measure(); fit(); }).observe(crate);
  addEventListener("resize", () => { measure(); fit(); drawSearch(); });

  let last = performance.now();
  setInterval(() => {
    const now = performance.now(), dt = now - last, t = song(); last = now;
    if (!S.playing || !t) return;
    S.pos += dt; S.pos >= t.lengthMs ? advance(true) : drawTime();
  }, 250);

  render(); go(location.hash.slice(1));
  document.fonts.ready.then(fit); document.fonts.addEventListener("loadingdone", fit);
  requestAnimationFrame(() => requestAnimationFrame(() => root.classList.add("ready")));
})();
