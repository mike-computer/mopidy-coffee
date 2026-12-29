/* The ink. One recipe per album drives both the live pool (WebGL) and the frozen covers (SVG).
 *
 * The maths is real paper marbling: a drop of radius r landing at C pushes every point P away to
 *   P' = C + (P - C) * sqrt(1 + r^2 / |P - C|^2)
 * which keeps every ink's area, so later drops squeeze earlier ones into thin veins.
 * Covers push outlines forwards through it; the shader runs it backwards for each pixel. */
(function () {
  "use strict";

  // inks: [bath, a, b, c]. ink = calm dark plate, paper = calm light sheet, tint = quiet fills on it, accent = controls on ink.
  const RECIPES = {
    "Kitchen Radio": { seed: 11, style: "swirl", inks: ["#e23d28", "#f9c63f", "#0f6a5b", "#f7b4c2"], ink: "#0a3a34", paper: "#fbe8ec", tint: "#f9cdd7", accent: "#f9c63f" },
    "Low Season":    { seed: 23, style: "rings", inks: ["#1d5fa8", "#bfe4ea", "#e0592a", "#0e2c55"], ink: "#0e2c55", paper: "#e2f1f5", tint: "#bfe0e8", accent: "#ff9a6b" },
    "Phố Không Ngủ": { seed: 37, style: "comb",  inks: ["#f28a17", "#0d3140", "#ee4f5f", "#fbdf8e"], ink: "#0d3140", paper: "#fdeccb", tint: "#fad896", accent: "#ffae4a" },
    "Timetable":     { seed: 41, style: "waves", inks: ["#1f9a62", "#f3f0d2", "#f2552c", "#17306e"], ink: "#152a5e", paper: "#e4f3e6", tint: "#c0e4c9", accent: "#7fe0a4" },
    "Ground Floor":  { seed: 58, style: "rings", inks: ["#12a5a2", "#f4e13a", "#22262a", "#d6f3e8"], ink: "#22262a", paper: "#dff4ec", tint: "#bde7d9", accent: "#f4e13a" },
    "Long Titles":   { seed: 64, style: "comb",  inks: ["#7cc5ee", "#4a2217", "#e2a21f", "#f5a89c"], ink: "#41190f", paper: "#e3f2fb", tint: "#bfe1f5", accent: "#9ad6f7" },
    "Fruit Stand":   { seed: 72, style: "swirl", inks: ["#ff7d1c", "#d61f59", "#b9d636", "#17653a"], ink: "#5f0d33", paper: "#f3f6d3", tint: "#dfe9a0", accent: "#ff9d4f" },
    "Small Hours":   { seed: 89, style: "waves", inks: ["#f58c79", "#3d0c20", "#a6d3e9", "#e5b338"], ink: "#3d0c20", paper: "#fbe4de", tint: "#f7c8bb", accent: "#a6d3e9" }
  };
  const FALLBACK = "Kitchen Radio";
  const MAX_DROPS = 36;
  const POUR_SECONDS = 3.4;

  function rng(seed) {
    let s = seed * 7919;
    return () => {
      s = (s + 0x6d2b79f5) | 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // Turn a recipe into the ordered list of things done to the bath.
  const cache = new Map();
  function steps(name) {
    const key = RECIPES[name] ? name : FALLBACK;
    if (cache.has(key)) return cache.get(key);
    const { seed, style } = RECIPES[key];
    const rand = rng(seed);
    const between = (a, b) => a + (b - a) * rand();
    // Pour in rings: each spot takes several inks in turn. The outer spots reach the long
    // sides of a phone and the wide sides of a desktop.
    const drops = [];
    const drop = (x, y, r, c) => drops.push({ x, y, r, c: c % 4 });
    const outer = [[0.08, -0.84], [-0.06, 0.82], [-0.84, 0.05], [0.84, -0.08]];
    const inner = [];
    const count = style === "rings" ? 4 : 5;
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + between(-0.4, 0.4) + seed;
      const d = between(0.26, 0.5);
      inner.push([Math.cos(a) * d * 0.85, Math.sin(a) * d]);
    }
    const spot = ([x, y], i, rounds, r, wander) => {
      for (let k = 0; k < rounds; k++) {
        drop(x + between(-wander, wander), y + between(-wander, wander), r * between(0.85, 1.15) * (1 - k * 0.09), 1 + (i % 3) + k);
      }
    };
    if (style === "rings") {
      outer.forEach((p, i) => spot(p, i, 3, 0.27, 0.03));
      inner.forEach((p, i) => spot(p, i + 1, 6, 0.215, 0.03));
    } else {
      const wander = style === "swirl" ? 0.07 : 0.05;
      for (let half = 0; half < 2; half++) {
        outer.forEach((p, i) => spot(p, i + half * 2, 2, 0.21, wander));
        inner.forEach((p, i) => spot(p, i + half * 2, 2, 0.19, wander));
      }
    }
    const shears = {
      swirl: [[0, 0.1, 3.1, 0.4], [1, 0.07, 4.3, 1.2]],
      rings: [[0, 0.05, 2.6, 0.2], [1, 0.05, 3.4, 2.0]],
      waves: [[0, 0.09, 9.5, 0.0], [1, 0.14, 3.0, 0.7]],
      comb:  [[1, 0.12, 15.0, 0.0], [0, 0.07, 6.0, 0.9]]
    }[style];
    const turn = style === "swirl" ? 2.6 : style === "rings" ? 1.0 : 0.6;
    const curls = [
      { x: between(-0.2, 0.0), y: between(-0.42, -0.2), a: turn, s: 0.34 },
      { x: between(0.05, 0.25), y: between(0.1, 0.36), a: -turn, s: 0.3 }
    ];
    const out = { drops, shears, curls };
    cache.set(key, out);
    return out;
  }

  function recipe(name) { return RECIPES[name] || RECIPES[FALLBACK]; }

  /* ---------- Covers: the same steps pushed forwards through outlines ---------- */

  function outline(name) {
    const rand = rng(recipe(name).seed + 500);
    const a = rand() * 6.3, b = rand() * 6.3;
    const pts = [];
    for (let i = 0; i < 48; i++) {
      const t = (i / 48) * Math.PI * 2;
      const r = 47 + 1.9 * Math.sin(2 * t + a) + 1.1 * Math.sin(3 * t + b);
      pts.push(`${(50 + r * Math.cos(t)).toFixed(1)} ${(50 + r * Math.sin(t)).toFixed(1)}`);
    }
    return `M${pts.join("L")}Z`;
  }

  // Drop points that landed on top of each other, then run curves through the midpoints.
  function smooth(raw) {
    const pts = raw.filter((p, i) => { const q = raw[(i || raw.length) - 1]; return Math.hypot(p[0] - q[0], p[1] - q[1]) > 0.25; });
    const f = (v) => v.toFixed(1), mid = (a, b) => `${f((a[0] + b[0]) / 2)} ${f((a[1] + b[1]) / 2)}`;
    if (pts.length < 3) return "";
    let d = `M${mid(pts[pts.length - 1], pts[0])}`;
    pts.forEach((p, i) => { d += `Q${f(p[0])} ${f(p[1])} ${mid(p, pts[(i + 1) % pts.length])}`; });
    return d + "Z";
  }

  function coverMarkup(name) {
    const { drops, shears, curls } = steps(name);
    const { inks } = recipe(name);
    const view = 0.44; // half-width of the pool that this drop froze
    const n = 150;
    const shapes = [];
    drops.forEach((d) => {
      for (const s of shapes) {
        for (const p of s.pts) {
          const vx = p[0] - d.x, vy = p[1] - d.y;
          const k = Math.sqrt(1 + (d.r * d.r) / Math.max(vx * vx + vy * vy, 1e-9));
          p[0] = d.x + vx * k;
          p[1] = d.y + vy * k;
        }
      }
      const pts = [];
      for (let i = 0; i < n; i++) {
        const t = (i / n) * Math.PI * 2;
        pts.push([d.x + d.r * Math.cos(t), d.y + d.r * Math.sin(t)]);
      }
      shapes.push({ c: d.c, pts });
    });
    let body = "";
    for (const s of shapes) {
      const path = s.pts.map((p) => {
        let [x, y] = p;
        for (const [axis, amp, freq, ph] of shears) {
          if (axis === 0) x += amp * Math.sin(y * freq + ph);
          else y += amp * Math.sin(x * freq + ph);
        }
        for (const c of curls) {
          const vx = x - c.x, vy = y - c.y;
          const t = c.a * Math.exp(-(vx * vx + vy * vy) / (c.s * c.s));
          x = c.x + vx * Math.cos(t) - vy * Math.sin(t);
          y = c.y + vx * Math.sin(t) + vy * Math.cos(t);
        }
        return [50 + (x / view) * 50, 50 + (y / view) * 50];
      });
      body += `<path fill="${inks[s.c]}" d="${smooth(path)}"/>`;
    }
    return { inks, body };
  }

  // Every cover is defined once as an SVG symbol; rows only reference it.
  const ids = new Map();
  function defineCovers(host) {
    let html = "";
    Object.keys(RECIPES).forEach((name, i) => {
      const id = `ink-${i}`;
      ids.set(name, id);
      const { inks, body } = coverMarkup(name);
      html += `<clipPath id="${id}-c"><path d="${outline(name)}"/></clipPath>` +
        `<symbol id="${id}" viewBox="0 0 100 100"><g clip-path="url(#${id}-c)">` +
        `<rect width="100" height="100" fill="${inks[0]}"/>${body}</g></symbol>`;
    });
    host.innerHTML = html;
  }
  function cover(name) {
    return `<svg class="drop" viewBox="0 0 100 100" aria-hidden="true" focusable="false"><use href="#${ids.get(name) || ids.get(FALLBACK)}"/></svg>`;
  }

  /* ---------- The pool ---------- */

  const VERT = `#version 300 es
  in vec2 a; void main(){ gl_Position = vec4(a, 0., 1.); }`;

  const FRAG = `#version 300 es
  precision highp float;
  uniform vec2 uRes; uniform float uT, uAmp;
  uniform int uN;
  uniform vec4 uPour[3];          // centre in screen space, radius, final radius
  uniform vec4 uDrop[${3 * MAX_DROPS}];
  uniform vec4 uShear[6];
  uniform vec4 uCurl[6];
  uniform vec3 uInk[12];
  uniform vec4 uRipple[3];        // centre, age, strength
  out vec4 o;

  vec2 turn(vec2 p, vec2 c, float a, float s){
    vec2 v = p - c; float t = a * exp(-dot(v, v) / (s * s));
    float k = cos(t), n = sin(t);
    return c + vec2(k * v.x - n * v.y, n * v.x + k * v.y);
  }
  // The bath itself: slow eddies that every layer of ink floats on.
  vec2 flow(vec2 p){
    p = turn(p, vec2(-.22, -.46), uAmp * 1.25 * sin(uT * .130), .36);
    p = turn(p, vec2( .27, -.12), uAmp * 1.40 * sin(uT * .097 + 1.1), .33);
    p = turn(p, vec2(-.30,  .20), uAmp * 1.10 * sin(uT * .113 + 2.4), .38);
    p = turn(p, vec2( .55,  .42), uAmp * 1.30 * sin(uT * .089 + .6), .40);
    p = turn(p, vec2(-.72, -.10), uAmp * 1.20 * sin(uT * .105 + 3.5), .36);
    p.x += uAmp * .05 * sin(p.y * 3.1 + uT * .21);
    p.y += uAmp * .05 * sin(p.x * 2.7 - uT * .17);
    return p;
  }
  void main(){
    float unit = 2. / max(uRes.x, uRes.y);
    vec2 s = (gl_FragCoord.xy - .5 * uRes) * unit; s.y = -s.y;
    for (int i = 0; i < 3; i++) {
      vec4 w = uRipple[i];
      if (w.w <= 0.) continue;
      vec2 v = s - w.xy; float d = length(v) + 1e-4;
      float front = w.z * .9;
      s -= v / d * w.w * sin((d - front) * 34.) * exp(-pow((d - front) * 5., 2.));
    }
    vec2 p = flow(s);
    int layer = 0; float rim = 0.; vec3 rimInk = vec3(0.);
    for (int i = uN - 1; i > 0; i--) {
      vec4 q = uPour[i];
      vec2 c = flow(q.xy), v = p - c; float d = length(v) + 1e-5;
      float px = unit * 1.2;
      // The leading edge is the new album's palest ink, like milk meeting coffee.
      float edge = smoothstep(px, -px, d - q.z) * smoothstep(-px, px, d - q.z * .955);
      if (edge > rim) { rim = edge; rimInk = uInk[i * 4 + 3]; }
      if (d < q.z) { layer = i; p = c + v * pow(q.w / q.z, .6); break; }
      p = c + v * sqrt(max(1. - q.z * q.z / (d * d), 0.));
    }
    // Undo curls and combs, last one first.
    for (int k = 1; k >= 0; k--) { vec4 c = uCurl[layer * 2 + k]; p = turn(p, c.xy, -c.z, c.w); }
    for (int k = 1; k >= 0; k--) {
      vec4 h = uShear[layer * 2 + k];
      if (h.x < .5) p.x -= h.y * sin(p.y * h.z + h.w); else p.y -= h.y * sin(p.x * h.z + h.w);
    }
    // Undo the drops, newest first, carrying the Jacobian so edges stay one pixel wide.
    mat2 J = mat2(dFdx(p), dFdy(p));
    float j = max(length(J[0]), length(J[1]));
    if (j > unit * 14.) J *= unit * 14. / j;
    vec3 col = vec3(0.); float left = 1.;
    for (int i = ${MAX_DROPS - 1}; i >= 0; i--) {
      vec4 q = uDrop[layer * ${MAX_DROPS} + i];
      vec2 v = p - q.xy; float d2 = max(dot(v, v), 1e-7), d = sqrt(d2);
      vec2 g = (v / d) * J;
      float w = clamp(1.2 * length(g), 1e-5, q.z * .25);
      float a = clamp((q.z - d) / w + .5, 0., 1.);
      if (a > 0.) {
        vec3 ink = uInk[layer * 4 + int(q.w)];
        // Ink dries a touch darker where it meets its neighbour.
        ink *= 1. - .07 * smoothstep(q.z - max(.005, 1.5 * w), q.z, d);
        col += left * a * ink; left *= 1. - a;
        if (left < .01) break;
      }
      float k = sqrt(max(1. - q.z * q.z / d2, .002));
      vec2 m = v * J;
      J = J * k + (q.z * q.z / (d2 * d2 * k)) * outerProduct(v, m);
      p = q.xy + v * k;
    }
    col += left * uInk[layer * 4];
    col = mix(col, rimInk, rim);
    // Paper tooth, so flat ink reads as printed.
    float n = fract(sin(dot(floor(gl_FragCoord.xy), vec2(12.9898, 78.233))) * 43758.5453);
    o = vec4(col * (.975 + .04 * n), 1.);
  }`;

  const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);

  class Pool {
    constructor(canvas, name) {
      this.canvas = canvas;
      this.gl = canvas.getContext("webgl2", { alpha: false, antialias: false, depth: false, powerPreference: "low-power" });
      this.layers = [{ name, x: 0, y: 0, r: 1, max: 1 }];
      this.time = 9; this.speed = 0; this.push = 0;
      this.playing = false; this.volume = 0.6; this.amp = 0.8;
      this.ripples = [];
      this.fps = 30; this.quality = 1; this.slow = 0;
      this.still = matchMedia("(prefers-reduced-motion: reduce)");
      if (!this.gl || !this.build()) { this.gl = null; this.paintFallback(); return; }
      canvas.addEventListener("webglcontextlost", (e) => { e.preventDefault(); cancelAnimationFrame(this.raf); this.raf = 0; });
      canvas.addEventListener("webglcontextrestored", () => { this.build(); this.upload(); this.wake(); });
      document.addEventListener("visibilitychange", () => this.wake());
      this.still.addEventListener("change", () => { this.settle(); this.wake(); });
      new ResizeObserver(() => { this.resize(); this.draw(); }).observe(canvas);
      this.upload();
      this.resize();
      this.draw();
    }

    build() {
      const gl = this.gl, prog = gl.createProgram();
      for (const [type, src] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, FRAG]]) {
        const sh = gl.createShader(type);
        gl.shaderSource(sh, src); gl.compileShader(sh); gl.attachShader(prog, sh);
      }
      gl.linkProgram(prog);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
        console.error("Pool shader failed", gl.getProgramInfoLog(prog));
        return false;
      }
      gl.useProgram(prog);
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
      const a = gl.getAttribLocation(prog, "a");
      gl.enableVertexAttribArray(a); gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0);
      this.u = {};
      for (const n of ["uRes", "uT", "uAmp", "uN", "uPour", "uDrop", "uShear", "uCurl", "uInk", "uRipple"]) this.u[n] = gl.getUniformLocation(prog, n);
      return true;
    }

    // No WebGL: show the album's frozen marbling instead.
    paintFallback() {
      const { inks, body } = coverMarkup(this.layers[this.layers.length - 1].name);
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" preserveAspectRatio="xMidYMid slice"><rect width="100" height="100" fill="${inks[0]}"/>${body}</svg>`;
      this.canvas.style.background = `url("data:image/svg+xml,${encodeURIComponent(svg)}") center / cover`;
    }

    // Cap the pixels: marbling is large shapes, so phones never need full density.
    resize() {
      const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
      if (!w || !h) return;
      const cap = (matchMedia("(pointer: coarse)").matches ? 0.8e6 : 1.5e6) * this.quality;
      const k = Math.min(window.devicePixelRatio || 1, Math.sqrt(cap / (w * h)));
      this.canvas.width = Math.round(w * k);
      this.canvas.height = Math.round(h * k);
      this.gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    }

    upload() {
      const gl = this.gl, drop = [], shear = [], curl = [], ink = [];
      this.layers.forEach((l) => {
        const s = steps(l.name);
        s.drops.forEach((d) => drop.push(d.x, d.y, d.r, d.c));
        s.shears.forEach((h) => shear.push(...h));
        s.curls.forEach((c) => curl.push(c.x, c.y, c.a, c.s));
        recipe(l.name).inks.forEach((h) => ink.push(...rgb(h)));
      });
      gl.uniform1i(this.u.uN, this.layers.length);
      gl.uniform4fv(this.u.uDrop, drop); gl.uniform4fv(this.u.uShear, shear);
      gl.uniform4fv(this.u.uCurl, curl); gl.uniform3fv(this.u.uInk, ink);
    }

    toPool(cx, cy) {
      const w = this.canvas.clientWidth, h = this.canvas.clientHeight, u = 2 / Math.max(w, h);
      return [(cx - w / 2) * u, (cy - h / 2) * u];
    }

    // New album: its ink goes in at one point and pushes the old ink out to the edges.
    pour(name, cx, cy) {
      if (this.layers[this.layers.length - 1].name === name) return;
      const [x, y] = this.gl ? this.toPool(cx, cy) : [0, 0];
      if (this.layers.length === 3) this.layers.shift();
      this.layers.push({ name, x, y, r: 0.001, max: 2.9, age: 0 });
      if (!this.gl) return this.paintFallback();
      if (this.still.matches || document.hidden) this.settle();
      this.upload();
      this.wake();
    }
    settle() {
      this.layers = [this.layers[this.layers.length - 1]];
      this.ripples = [];
      if (this.gl) this.upload();
    }

    setPlaying(on) { this.playing = on; this.wake(); }
    // Louder rooms move more ink.
    setVolume(v) { this.volume = v; this.wake(); }
    ripple(cx, cy, strength) {
      if (!this.gl || this.still.matches) return;
      const [x, y] = this.toPool(cx, cy);
      if (this.ripples.length === 3) this.ripples.shift();
      this.ripples.push({ x, y, age: 0, s: strength });
      this.wake();
    }
    // Seeking drags the whole surface forwards or back.
    stir(seconds) {
      this.push = Math.max(-14, Math.min(14, this.push + seconds * 0.25));
      this.wake();
    }

    wake() {
      if (!this.gl) return;
      if (this.still.matches) return this.draw();
      if (!this.raf && !document.hidden) { this.last = 0; this.raf = requestAnimationFrame((t) => this.frame(t)); }
    }

    frame(now) {
      this.raf = 0;
      if (document.hidden) return;
      const gap = 1000 / this.fps;
      if (this.last && now - this.last < gap - 4) { this.raf = requestAnimationFrame((t) => this.frame(t)); return; }
      const real = this.last ? now - this.last : gap;
      const dt = Math.min(real, 80) / 1000;
      this.last = now;
      // Still too slow at the cap: draw fewer pixels.
      this.slow = real > gap * 2 ? this.slow + 1 : Math.max(0, this.slow - 1);
      if (this.slow > 20 && this.quality > 0.4) { this.quality *= 0.7; this.slow = 0; this.resize(); }

      const ease = (from, to, rate) => from + (to - from) * (1 - Math.exp(-dt * rate));
      this.speed = ease(this.speed, this.playing ? 1 : 0, this.playing ? 2.6 : 3.6);
      const amp = 0.45 + 0.6 * this.volume;
      this.amp = ease(this.amp, amp, 3);
      const step = this.push * (1 - Math.exp(-dt * 3));
      this.push -= step;
      this.time += dt * this.speed + step;

      let landed = false;
      this.layers.forEach((l, i) => {
        if (!i) return;
        l.age += dt;
        const k = Math.min(l.age / POUR_SECONDS, 1);
        l.r = Math.max(0.001, l.max * 0.5 * (k * k * (3 - 2 * k) + 1 - (1 - k) * (1 - k)));
        if (k === 1) landed = true;
      });
      if (landed) {
        const top = this.layers.map((l, i) => (i && l.age >= POUR_SECONDS ? i : 0)).reduce((a, b) => Math.max(a, b));
        this.layers = this.layers.slice(top);
        this.upload();
      }
      this.ripples = this.ripples.filter((r) => (r.age += dt) < 1.8);
      this.draw();

      const calm = !this.playing && this.speed < 0.01 && Math.abs(this.push) < 0.01 &&
        this.layers.length === 1 && !this.ripples.length && Math.abs(this.amp - amp) < 0.004;
      if (calm) { this.speed = 0; this.push = 0; this.amp = amp; return; }
      this.raf = requestAnimationFrame((t) => this.frame(t));
    }

    draw() {
      const gl = this.gl;
      if (!gl) return;
      const pour = [], rip = [];
      this.layers.forEach((l) => pour.push(l.x, l.y, l.r, l.max));
      for (let i = 0; i < 3; i++) {
        const r = this.ripples[i];
        rip.push(...(r ? [r.x, r.y, r.age, r.s * Math.exp(-r.age * 2.2)] : [0, 0, 0, 0]));
      }
      gl.uniform2f(this.u.uRes, this.canvas.width, this.canvas.height);
      gl.uniform1f(this.u.uT, this.time);
      gl.uniform1f(this.u.uAmp, this.amp);
      gl.uniform4fv(this.u.uPour, pour);
      gl.uniform4fv(this.u.uRipple, rip);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
  }

  window.Pour = { recipe, cover, defineCovers, Pool };
})();
