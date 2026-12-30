/**
 * The ink drifts while music plays. The still picture is only bent, on a grid
 * whose corners a shader moves, so that it costs little.
 */

/** Pictures per second, at most. */
const RATE = 15;
const CELLS = 40;
const MOST_PIXELS = 1_000_000;
/** As large as the SVG says it is; a power of two, for the mipmaps. */
const PICTURE = 1024;

// At time 0 nothing is bent, so the canvas replaces the picture without a jump.
const VERTICES = `
attribute vec2 corner; uniform vec2 size; uniform float time; varying vec2 at;
vec2 turn(vec2 p, vec2 centre, float angle, float reach) {
  vec2 v = p - centre;
  float a = angle * exp(-dot(v, v) / (reach * reach));
  return centre + vec2(cos(a) * v.x - sin(a) * v.y, sin(a) * v.x + cos(a) * v.y);
}
void main() {
  vec2 p = corner * size;
  p = turn(p, vec2(-.22, -.46), 1.0 * sin(time * .130), .36);
  p = turn(p, vec2( .27, -.12), 1.1 * sin(time * .097), .33);
  p = turn(p, vec2(-.30,  .20), 0.9 * sin(time * .113), .38);
  p = turn(p, vec2( .55,  .42), 1.0 * sin(time * .089), .40);
  p = turn(p, vec2(-.72, -.10), 1.0 * sin(time * .105), .36);
  at = vec2(.5 + .5 * p.x, .5 - .5 * p.y);
  gl_Position = vec4(corner, 0., 1.);
}`;

const PIXELS = `
precision mediump float; uniform sampler2D picture; varying vec2 at;
void main() { gl_FragColor = texture2D(picture, at); }`;

type Scene = {
  gl: WebGLRenderingContext;
  time: WebGLUniformLocation | null;
  size: WebGLUniformLocation | null;
};

/** A grid over the whole canvas, as triangles. */
function grid() {
  const corners = new Float32Array((CELLS + 1) ** 2 * 2);
  for (let y = 0; y <= CELLS; y++) {
    for (let x = 0; x <= CELLS; x++) {
      const at = (y * (CELLS + 1) + x) * 2;
      corners.set([(x / CELLS) * 2 - 1, (y / CELLS) * 2 - 1], at);
    }
  }
  const triangles = new Uint16Array(CELLS ** 2 * 6);
  for (let y = 0; y < CELLS; y++) {
    for (let x = 0; x < CELLS; x++) {
      const a = y * (CELLS + 1) + x;
      const b = a + CELLS + 1;
      triangles.set([a, a + 1, b, b, a + 1, b + 1], (y * CELLS + x) * 6);
    }
  }
  return { corners, triangles };
}

/** Everything that drawing needs; throws where WebGL cannot give it. */
function setUp(canvas: HTMLCanvasElement, image: HTMLImageElement): Scene {
  const gl = canvas.getContext("webgl", {
    alpha: false,
    antialias: false,
    depth: false,
    powerPreference: "low-power",
  });
  if (!gl) throw new Error("no WebGL");
  const program = gl.createProgram();
  for (const [type, source] of [
    [gl.VERTEX_SHADER, VERTICES],
    [gl.FRAGMENT_SHADER, PIXELS],
  ] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    throw new Error("the shaders do not work");
  }
  gl.useProgram(program);

  const { corners, triangles } = grid();
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, corners, gl.STATIC_DRAW);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, triangles, gl.STATIC_DRAW);
  const corner = gl.getAttribLocation(program, "corner");
  gl.enableVertexAttribArray(corner);
  gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0);

  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, image);
  gl.generateMipmap(gl.TEXTURE_2D);
  // Or WebGL takes the nearest texel, and the edges are jagged.
  gl.texParameteri(
    gl.TEXTURE_2D,
    gl.TEXTURE_MIN_FILTER,
    gl.LINEAR_MIPMAP_LINEAR,
  );
  for (const side of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) {
    gl.texParameteri(gl.TEXTURE_2D, side, gl.CLAMP_TO_EDGE);
  }
  return {
    gl,
    time: gl.getUniformLocation(program, "time"),
    size: gl.getUniformLocation(program, "size"),
  };
}

/**
 * Bend `picture`, the background of the canvas's parent, on `canvas`, which is
 * hidden as long as the still picture is what shows.
 */
export function startDrift(canvas: HTMLCanvasElement, picture: string) {
  const box = canvas.parentElement!;
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  let playing = false;
  let speed = 0;
  let time = 0;
  let timer: number | undefined;
  let frame: number | undefined;
  let scene: Scene | null = null;
  let preparing = false;
  /** Given up until the next picture, or stopped. */
  let over = false;

  function mayDraw() {
    // Hidden here too: once a step has read the new setting, the browser may
    // never announce the change.
    if (reduced.matches) canvas.hidden = true;
    return !over && !document.hidden && !reduced.matches;
  }

  function giveUp() {
    over = true;
    canvas.hidden = true;
  }

  function resize() {
    const { clientWidth, clientHeight } = box;
    const area = clientWidth * clientHeight * window.devicePixelRatio ** 2;
    const scale =
      window.devicePixelRatio * Math.min(Math.sqrt(MOST_PIXELS / area), 1);
    canvas.width = Math.floor(clientWidth * scale);
    canvas.height = Math.floor(clientHeight * scale);
  }

  function draw({ gl, ...uniforms }: Scene) {
    const longer = Math.max(canvas.width, canvas.height);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.uniform2f(uniforms.size, canvas.width / longer, canvas.height / longer);
    gl.uniform1f(uniforms.time, time);
    gl.drawElements(gl.TRIANGLES, CELLS ** 2 * 6, gl.UNSIGNED_SHORT, 0);
  }

  async function prepare() {
    preparing = true;
    const image = new Image(PICTURE, PICTURE);
    image.src = picture;
    await image.decode();
    if (over) return;
    scene = setUp(canvas, image);
    resize();
    preparing = false;
    plan();
  }

  function step() {
    frame = undefined;
    // Also here, or a step that was planned before would show the canvas again.
    if (!mayDraw()) return;
    if (!scene) {
      if (!preparing) prepare().catch(giveUp);
      return;
    }
    if (scene.gl.isContextLost()) {
      giveUp();
      return;
    }
    // Comes to speed and to rest softly.
    speed += (Number(playing) - speed) * 0.08;
    time += speed / RATE;
    draw(scene);
    canvas.hidden = false;
    plan();
  }

  function plan() {
    if (timer !== undefined || frame !== undefined || !mayDraw()) return;
    if (!playing && speed < 0.01) return;
    timer = window.setTimeout(() => {
      timer = undefined;
      frame = window.requestAnimationFrame(step);
    }, 1000 / RATE);
  }

  function handleMotion() {
    if (reduced.matches) canvas.hidden = true;
    plan();
  }

  // A new size empties the canvas, so it is drawn again at once.
  const sizes = new ResizeObserver(() => {
    if (!scene || over) return;
    resize();
    if (!canvas.hidden) draw(scene);
  });
  sizes.observe(box);
  canvas.addEventListener("webglcontextlost", giveUp);
  document.addEventListener("visibilitychange", plan);
  reduced.addEventListener("change", handleMotion);

  return {
    setPlaying(value: boolean) {
      playing = value;
      plan();
    },
    stop() {
      over = true;
      window.clearTimeout(timer);
      if (frame !== undefined) window.cancelAnimationFrame(frame);
      sizes.disconnect();
      canvas.removeEventListener("webglcontextlost", giveUp);
      document.removeEventListener("visibilitychange", plan);
      reduced.removeEventListener("change", handleMotion);
      // Browsers keep only a few contexts.
      scene?.gl.getExtension("WEBGL_lose_context")?.loseContext();
    },
  };
}
