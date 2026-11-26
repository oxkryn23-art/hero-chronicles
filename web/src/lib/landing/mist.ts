/**
 * The landing page's mist (the developer, 2026-11-03, "like real mist"): one WebGL canvas over the painting, drawn
 * at half the box's size and scaled up - the mist is soft, more pixels would be spent on nothing.
 *
 * What it draws: four layers of mist over the valley, the lake and the bottom corners, each its own band of the
 * painting, its own drift speed and direction, its own slow breath (density rising and falling over tens of
 * seconds). Each layer's density is fractal noise read from one small tileable noise texture at four scales and
 * rotations, its coordinates bent by a second, slower noise (domain warping): the edges come out in tufts, and
 * nothing repeats on a visible period - no strip, no seam. The three valley layers are masked by
 * `/landing/v2/fog-mask.png` (baked from the foreground's alpha, tools/landing/make_assets.py), so they fade out
 * before the foreground's cut edge exactly as the CSS strips did; the fourth, the veil, lies over the foreground's
 * bottom corners.
 *
 * What it answers to: the pointer leaves a short trail; each point of it parts the mist around it and turns it in
 * two small counter-rotating eddies (a wake), and both close again in about 1.5 s. A press outside the controls sends
 * a ring outwards that pushes the mist aside and lets it fall back. The parallax of the page's other layers is
 * passed in too, so the mist keeps moving with them.
 *
 * It stops whenever it is not seen: a hidden tab cancels the frame loop. Everything it does per frame is one draw
 * call; the page's layout is never touched.
 *
 * Where it starts (2026-11-05): on index.html's boot splash, before the game's bundle has come (boot/bootMist.ts),
 * and the landing and the loading screen after PLAY take that same instance over (mistKeeper.ts). Nothing of its
 * making holds the page up: the shaders compile on the driver's thread where KHR_parallel_shader_compile is there
 * (the loop asks each frame whether the link is done), the noise is made in a worker (makeNoise), the mask is the
 * splash's inlined copy. `fade` says how far it has come in, for the CSS mist under it to give way by as much.
 *
 * Its pace (the developer, 2026-11-04: "I cannot see the mist move"): the first version drifted ~20 px a second at
 * 1920 and its warp barely turned - true to slow mist, and invisible in the few seconds anyone looks. The layers now
 * drift 2.5 times as fast and the warp that bends them churns six times as fast, so the rolling shows within two or
 * three seconds, and the pointer's wake parts the mist further and wider.
 *
 * Reduced motion (`calm`) is no longer one still frame: Windows reports it for anyone who switched off "Animation
 * effects", often without knowing, and a still frame read as broken. It runs the same mist on a clock at CALM_RATE
 * - a slow, even drift, no faster than the first version's - and answers nothing: no wake, no ring, no parallax.
 * What reduced motion is for is large, fast or user-triggered motion (zoom, parallax, things flying at the
 * pointer); a faint background drifting a few px a second is none of those.
 */

/** Points of the pointer's trail the shader reads (a ring buffer). */
export const TRAIL = 16;
/** Press rings alive at once. */
export const WAVES = 4;
/** How long a trail point keeps parting the mist, s: the wake closes over this. */
export const TRAIL_LIFE = 1.6;
/** How long a press ring runs, s. */
export const WAVE_LIFE = 1.7;
/** The drawing buffer against the box's CSS size, and its widest. */
export const BUFFER_SCALE = 0.5;
export const BUFFER_MAX_W = 1280;
/** The clock's rate under reduced motion: the same mist, this much slower. */
export const CALM_RATE = 0.3;

/** The pointer's trail and the press rings, in the painting's 0..1 coordinates, kept apart from WebGL for the test. */
export class Disturbance {
  /** x, y, time (s), strength - and the point's velocity, in the painting's units per second */
  readonly trail = new Float32Array(TRAIL * 4);
  readonly vel = new Float32Array(TRAIL * 2);
  readonly waves = new Float32Array(WAVES * 4);
  private ti = 0;
  private wi = 0;
  private last: { x: number; y: number; t: number } | null = null;

  constructor() {
    // every slot starts long dead
    for (let i = 0; i < TRAIL; i++) this.trail[i * 4 + 2] = -1e4;
    for (let i = 0; i < WAVES; i++) this.waves[i * 4 + 2] = -1e4;
  }

  /** The pointer is at (x, y) at time t (s). A point is kept every 1.2 % of the width or 45 ms, whichever first. */
  move(x: number, y: number, t: number): boolean {
    const l = this.last;
    if (l) {
      const dx = x - l.x, dy = y - l.y, dt = Math.max(t - l.t, 1e-3);
      if (Math.hypot(dx, dy) < 0.012 && dt < 0.045) return false;
      // a pointer that jumped (it left the window, a finger lifted and came down elsewhere) starts a new trail
      if (dt > 0.25 || Math.hypot(dx, dy) > 0.25) { this.last = { x, y, t }; return false; }
      const speed = Math.hypot(dx, dy) / dt;
      const k = Math.min(1, speed / 0.6); // a slow drift of the hand barely stirs it; a quick one is the full wake
      const i = this.ti;
      this.trail.set([x, y, t, 0.25 + 0.75 * k], i * 4);
      // the velocity clamped, so a flick does not tear the picture
      const cap = Math.min(1, 1.5 / Math.max(speed, 1e-6));
      this.vel.set([dx / dt * cap, dy / dt * cap], i * 2);
      this.ti = (i + 1) % TRAIL;
    }
    this.last = { x, y, t };
    return true;
  }

  /** The pointer left (the window, or a finger lifted): the next move starts a new trail. */
  lift(): void {
    this.last = null;
  }

  /** A press at (x, y) at time t: a ring outwards. */
  press(x: number, y: number, t: number): void {
    this.waves.set([x, y, t, 1], this.wi * 4);
    this.wi = (this.wi + 1) % WAVES;
  }

  /** Is anything still moving at time t - a frame loop may idle otherwise (the mist itself never idles). */
  active(t: number): boolean {
    for (let i = 0; i < TRAIL; i++) if (t - this.trail[i * 4 + 2]! < TRAIL_LIFE) return true;
    for (let i = 0; i < WAVES; i++) if (t - this.waves[i * 4 + 2]! < WAVE_LIFE) return true;
    return false;
  }
}

export { tileNoise } from "./noise";
import { tileNoise } from "./noise";

const VERT = `
attribute vec2 aPos;
varying vec2 vUv;
void main() {
  vUv = vec2(aPos.x * 0.5 + 0.5, 0.5 - aPos.y * 0.5); // the painting's coordinates: y down, as the CSS had them
  gl_Position = vec4(aPos, 0.0, 1.0);
}`;

const FRAG = `
precision mediump float;
varying vec2 vUv;
uniform sampler2D uNoise;
uniform sampler2D uMask;
uniform float uTime;
uniform float uFade;
uniform float uAspect;
uniform vec2 uPar;
uniform vec4 uTrail[${TRAIL}];
uniform vec2 uVel[${TRAIL}];
uniform vec4 uWaves[${WAVES}];

float n1(vec2 p) { return texture2D(uNoise, p).r; }
// four octaves, each turned and scaled off the grid, so the texture's own period never lines up
float fbm(vec2 p) {
  float v = 0.5 * n1(p);
  p = mat2(0.8, 0.6, -0.6, 0.8) * p * 2.03 + vec2(0.31, 0.17);
  v += 0.25 * n1(p);
  p = mat2(0.8, -0.6, 0.6, 0.8) * p * 2.11 + vec2(0.13, 0.47);
  v += 0.14 * n1(p);
  p = mat2(0.6, 0.8, -0.8, 0.6) * p * 1.97 + vec2(0.71, 0.29);
  v += 0.11 * n1(p);
  return v;
}

// one layer: a band of the painting (top, height), drifting at its speed, breathing over its period
float layer(vec2 q, vec2 warp, float y, float top, float h, float scale, vec2 drift, float breathe, float ph, float op) {
  float t = (y - top) / h + (warp.y - 0.5) * 0.35;
  float band = pow(sin(3.14159 * clamp(t, 0.0, 1.0)), 1.6);
  // stretched sideways, as mist lies; bent by the warp a couple of the noise's cells
  vec2 p = q * vec2(scale * 0.7, scale) + drift * uTime + (warp - 0.5) * 0.09;
  float n = fbm(p);
  // a second, slower field drifting the other way: the shapes change, not only slide
  n = n * 0.72 + 0.28 * n1(p * 0.57 - drift.yx * uTime * 0.6 + 3.7);
  n = (n - 0.5) * 1.7 + 0.5; // the octaves' sum lies close to its middle: spread it, so tufts and gaps both show
  float breath = sin(uTime * 6.2832 / breathe + ph);
  float a = smoothstep(0.3 - 0.07 * breath, 0.78, n);
  return a * band * op * (0.86 + 0.14 * breath);
}

void main() {
  vec2 uv = vUv;
  vec2 bend = vec2(0.0);
  float clear = 0.0;
  // the pointer's wake: around each recent point the mist is parted and turned in two counter-rotating eddies
  for (int i = 0; i < ${TRAIL}; i++) {
    vec4 tp = uTrail[i];
    float age = uTime - tp.z;
    if (age < 0.0 || age > ${TRAIL_LIFE.toFixed(2)}) continue;
    float life = 1.0 - age / ${TRAIL_LIFE.toFixed(2)};
    life = life * life * (3.0 - 2.0 * life);
    vec2 d = (uv - tp.xy) * vec2(uAspect, 1.0);
    float r = 0.06 + 0.06 * age; // the hole widens a little as it closes, as stirred air spreads
    float f = exp(-dot(d, d) / (r * r));
    vec2 v = uVel[i];
    float side = sign(v.x * d.y - v.y * d.x);
    vec2 perp = vec2(-d.y, d.x);
    bend += (v * 0.03 + perp * side * 1.3) * f * life * tp.w;
    clear = max(clear, f * life * tp.w);
  }
  // a press: a ring running outwards, the mist pushed before it and thinned inside
  for (int i = 0; i < ${WAVES}; i++) {
    vec4 w = uWaves[i];
    float age = uTime - w.z;
    if (age < 0.0 || age > ${WAVE_LIFE.toFixed(2)}) continue;
    float life = 1.0 - age / ${WAVE_LIFE.toFixed(2)};
    vec2 d = (uv - w.xy) * vec2(uAspect, 1.0);
    float r = length(d) + 1e-4;
    float rr = 0.38 * sqrt(age);
    float ring = exp(-pow((r - rr) / 0.05, 2.0));
    bend += d / r * ring * 0.045 * life * w.w;
    clear = max(clear, (1.0 - smoothstep(rr * 0.5, rr, r)) * life * life * 0.8 * w.w);
  }
  uv -= bend / vec2(uAspect, 1.0);

  vec2 q = uv * vec2(uAspect, 1.0);
  vec2 warp = vec2(n1(q * 0.07 + vec2(uTime * 0.0072, 0.0)), n1(q * 0.07 + vec2(0.52, 0.13) - vec2(0.0, uTime * 0.0054)));

  vec2 par = uPar;
  float far = layer(q + par * 0.002, warp, uv.y, 0.40, 0.24, 0.18, vec2(0.0055, 0.00025), 41.0, 0.0, 0.72);
  float mid = layer(q + par * 0.004, warp, uv.y, 0.47, 0.28, 0.24, vec2(-0.00875, 0.0005), 33.0, 2.1, 0.62);
  float low = layer(q + par * 0.006, warp, uv.y, 0.54, 0.28, 0.30, vec2(0.0125, -0.00025), 27.0, 4.0, 0.55);
  float mask = texture2D(uMask, vUv).a;
  float valley = 1.0 - (1.0 - far) * (1.0 - mid) * (1.0 - low);
  valley *= mask;
  // the veil over the foreground's bottom corners, stronger at the sides
  float sides = mix(1.0, 0.35, smoothstep(0.0, 0.35, min(vUv.x, 1.0 - vUv.x)));
  float veil = layer(q + par * 0.008, warp, uv.y, 0.64, 0.5, 0.22, vec2(-0.01, 0.00025), 37.0, 5.3, 0.42) * sides;
  float a = 1.0 - (1.0 - valley) * (1.0 - veil);
  a *= (1.0 - 0.85 * clamp(clear, 0.0, 1.0)) * uFade;
  vec3 col = mix(vec3(0.78, 0.76, 0.90), vec3(0.85, 0.83, 0.95), a);
  gl_FragColor = vec4(col * a, a);
}`;

export interface MistOptions {
  /** The fog mask's URL - the loading screen's inline copy (boot/fog-mask-lqip.webp), so it needs no request. */
  mask: string;
  /** Reduced motion: the mist on a clock at CALM_RATE, no answer to the pointer. */
  calm: boolean;
  /** What the clock reads (s); a test may hand in its own. */
  now?: () => number;
  /**
   * The shader failed after all. With KHR_parallel_shader_compile its link is only known some frames later, after
   * createMist has returned: the page falls back to its CSS mist here, as it does for a null from createMist.
   */
  onFail?: (reason: MistFailure) => void;
}

/** Why there is no WebGL mist: the page falls back to its CSS strips and `?mist=debug` says which. */
export type MistFailure = "no-webgl" | "shader-error" | "context-lost";

/**
 * The noise texture (noise.ts), made in a worker: ~40 ms of arithmetic on a desktop and four times that on a slow
 * phone, asked for while the game's own script is still being parsed - nothing waits for it. Where a worker cannot
 * start (an old engine, a test) it is made on the main thread a task later, never before the first paint.
 */
export function makeNoise(): Promise<Uint8Array> {
  const here = () => new Promise<Uint8Array>((ok) => setTimeout(() => ok(tileNoise()), 0));
  if (typeof Worker === "undefined") return here();
  return new Promise((ok) => {
    let w: Worker;
    try {
      w = new Worker(new URL("./noiseWorker.ts", import.meta.url), { type: "module" });
    } catch {
      void here().then(ok);
      return;
    }
    w.onmessage = (e: MessageEvent<Uint8Array>) => { w.terminate(); ok(e.data); };
    w.onerror = () => { w.terminate(); void here().then(ok); };
    w.postMessage(0);
  });
}

/** null when WebGL is not there - the page falls back to its CSS mist; `why` hears the reason. */
export function createMist(canvas: HTMLCanvasElement, opts: MistOptions, why?: (reason: MistFailure) => void): Mist | null {
  // a page without WebGL at all (jsdom, an old engine) is not asked for a context
  if (typeof WebGLRenderingContext === "undefined") { why?.("no-webgl"); return null; }
  let gl: WebGLRenderingContext | null = null;
  try {
    gl = canvas.getContext("webgl", { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false, powerPreference: "low-power" }) as WebGLRenderingContext | null;
  } catch { gl = null; }
  if (!gl) { why?.("no-webgl"); return null; }
  try { return new Mist(canvas, gl, opts); } catch (e) { console.warn("[landing] mist unavailable", e); why?.("shader-error"); return null; }
}

/**
 * What `?mist=debug` says: how the mist is drawn right now and why. `static` is a mist that does not move at all -
 * a hidden tab, or the WebGL mist before its mask has arrived.
 */
export function mistStatus(s: { renderer: "gl" | "css" | "pending"; failure: string | null; reduced: boolean; hidden: boolean; loaded: boolean }): { mode: "webgl" | "css" | "static"; reason: string } {
  const why: string[] = [];
  if (s.failure) why.push(s.failure);
  if (s.reduced) why.push("reduced-motion (calm drift, no pointer)");
  if (s.hidden) return { mode: "static", reason: ["hidden-tab", ...why].join(", ") };
  if (s.renderer === "pending") return { mode: "static", reason: ["starting", ...why].join(", ") };
  if (s.renderer === "gl" && !s.loaded) return { mode: "static", reason: ["loading-mask", ...why].join(", ") };
  return { mode: s.renderer === "gl" ? "webgl" : "css", reason: why.join(", ") || "ok" };
}

/** Frames a second, from the frame times of the last second. */
export class FpsMeter {
  private times: number[] = [];
  tick(nowMs: number): void {
    this.times.push(nowMs);
    while (this.times.length && nowMs - this.times[0]! > 1000) this.times.shift();
  }
  fps(nowMs: number): number {
    return this.times.filter((x) => nowMs - x <= 1000).length;
  }
}

/** KHR_parallel_shader_compile's COMPLETION_STATUS_KHR. */
const COMPLETION_STATUS = 0x91b1;

export class Mist {
  readonly dist = new Disturbance();
  private prog: WebGLProgram;
  private u: Record<string, WebGLUniformLocation | null> = {};
  private raf = 0;
  private running = false;
  private ready = false;
  /** What the first frame still waits for: the program's link, the noise (a worker), the mask's decode. */
  private linked = false;
  private noiseIn = false;
  private maskIn = false;
  private parallel = false;
  private fadeFrom = 0;
  private par = [0, 0];
  private readonly clock: () => number;
  /** the mist's own time (s) and the wall clock it was last read at: the rate may change while it runs */
  private mistT = 20;
  private wallT: number;
  private readonly wall: () => number;
  /** frames drawn by the loop over the last second, for `?mist=debug` */
  readonly meter = new FpsMeter();
  get loaded(): boolean { return this.ready; }
  private gone = false;
  /** ms the last frame's draw took on the main thread (the measurement in the report reads it). */
  lastDrawMs = 0;

  constructor(private readonly canvas: HTMLCanvasElement, private readonly gl: WebGLRenderingContext, private readonly opts: MistOptions) {
    this.wall = opts.now ?? (() => performance.now() / 1000);
    this.wallT = this.wall();
    // the mist's time starts 20 s in, so the first frame is mist already settled; under reduced motion it runs at
    // CALM_RATE of the wall clock
    this.clock = () => {
      const w = this.wall();
      this.mistT += (w - this.wallT) * (this.opts.calm ? CALM_RATE : 1);
      this.wallT = w;
      return this.mistT;
    };
    // The shaders compile and link without the page waiting on them: with KHR_parallel_shader_compile the driver
    // does it on its own thread and the loop asks each frame whether it is done (pollLink); without it, the status
    // is read here as it always was.
    this.parallel = !!gl.getExtension("KHR_parallel_shader_compile");
    const sh = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      return s;
    };
    const vs = sh(gl.VERTEX_SHADER, VERT), fs = sh(gl.FRAGMENT_SHADER, FRAG);
    const p = gl.createProgram()!;
    gl.attachShader(p, vs);
    gl.attachShader(p, fs);
    gl.linkProgram(p);
    this.prog = p;
    this.shaders = [vs, fs];
    if (!this.parallel) this.finishLink(); // throws on a shader error: createMist answers null

    const noise = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, noise);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    for (const [k, v] of [[gl.TEXTURE_WRAP_S, gl.REPEAT], [gl.TEXTURE_WRAP_T, gl.REPEAT], [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]] as const) gl.texParameteri(gl.TEXTURE_2D, k, v);
    void makeNoise().then((n) => {
      if (this.gone) return;
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, noise);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.LUMINANCE, 256, 256, 0, gl.LUMINANCE, gl.UNSIGNED_BYTE, n);
      this.noiseIn = true;
      this.settle();
    });

    const img = new Image();
    img.decoding = "async";
    img.onload = () => {
      if (this.gone) return;
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
      for (const [k, v] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]] as const) gl.texParameteri(gl.TEXTURE_2D, k, v);
      this.maskIn = true;
      this.settle();
    };
    img.src = opts.mask;
    this.resize();
  }

  private shaders: WebGLShader[] = [];
  /** The link is done (the driver says so, or there is no parallel compile): its status, the program in use. */
  private finishLink(): void {
    const gl = this.gl, p = this.prog;
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
      const [vs, fs] = this.shaders;
      const log = [vs && gl.getShaderInfoLog(vs), fs && gl.getShaderInfoLog(fs), gl.getProgramInfoLog(p)].filter(Boolean).join(" | ");
      throw new Error(log || "link");
    }
    gl.useProgram(p);
    for (const n of ["uNoise", "uMask", "uTime", "uFade", "uAspect", "uPar", "uTrail", "uVel", "uWaves"]) this.u[n] = gl.getUniformLocation(p, n);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(p, "aPos");
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    gl.uniform1i(this.u.uNoise!, 0);
    gl.uniform1i(this.u.uMask!, 1);
    this.linked = true;
  }

  /** With the parallel compile: is the link done yet? A failed one ends the mist (`onFail`). */
  private pollLink(): void {
    if (this.linked || this.gone) return;
    if (!this.gl.getProgramParameter(this.prog, COMPLETION_STATUS)) return;
    try {
      this.finishLink();
    } catch (e) {
      console.warn("[landing] mist unavailable", e);
      this.destroy();
      this.opts.onFail?.("shader-error");
      return;
    }
    this.settle();
  }

  /** Everything the first frame needs has come: the mist fades in from here. */
  private settle(): void {
    if (this.ready || this.gone || !this.linked || !this.noiseIn || !this.maskIn) return;
    this.ready = true;
    this.fadeFrom = this.clock();
    if (this.running && !this.raf) this.raf = requestAnimationFrame(this.loop);
  }

  /** The canvas's CSS size changed: a new drawing buffer, half of it, at most BUFFER_MAX_W wide. */
  resize(): void {
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    if (!w || !h) return;
    const s = Math.min(BUFFER_SCALE, BUFFER_MAX_W / w);
    const bw = Math.max(1, Math.round(w * s)), bh = Math.max(1, Math.round(h * s));
    if (this.canvas.width !== bw || this.canvas.height !== bh) {
      this.canvas.width = bw;
      this.canvas.height = bh;
      this.gl.viewport(0, 0, bw, bh);
      if (this.ready) this.frame();
    }
  }

  /** Reduced motion switched while the page is open: the clock's rate changes from here on, no jump. */
  setCalm(calm: boolean): void {
    this.clock();
    this.opts.calm = calm;
    if (calm) this.dist.lift();
  }
  get calm(): boolean {
    return this.opts.calm;
  }

  /** The page's parallax, -1..1 each way. */
  parallax(x: number, y: number): void {
    this.par = [x, y];
  }

  /** The pointer, in the canvas's own 0..1. */
  pointer(x: number, y: number): void {
    if (!this.opts.calm) this.dist.move(x, y, this.clock());
  }
  lift(): void {
    this.dist.lift();
  }
  press(x: number, y: number): void {
    if (!this.opts.calm) this.dist.press(x, y, this.clock());
  }

  start(): void {
    if (this.gone || this.running) return;
    this.running = true;
    // the time a hidden tab spent is not mist time: the drift goes on where it stopped
    this.wallT = this.wall();
    // before it is ready the loop only asks whether the link is done (parallel compile); it draws from `settle` on
    if (this.ready || (this.parallel && !this.linked)) this.raf = requestAnimationFrame(this.loop);
  }
  stop(): void {
    this.running = false;
    cancelAnimationFrame(this.raf);
    this.raf = 0;
  }
  get isRunning(): boolean {
    return this.running && this.raf !== 0;
  }

  private loop = () => {
    this.raf = 0;
    if (!this.running || this.gone) return;
    if (!this.ready) {
      this.pollLink();
      // still waiting for the noise or the mask: their arrival (settle) starts the drawing loop
      if (!this.ready && this.linked) return;
    }
    if (this.ready) {
      this.frame();
      this.meter.tick(performance.now());
    }
    if (this.running && !this.gone) this.raf = requestAnimationFrame(this.loop);
  };

  /** The canvas it draws on. */
  get element(): HTMLCanvasElement {
    return this.canvas;
  }
  /**
   * How far the mist has faded in, 0..1, as of its last frame. The CSS mist under it fades out by the same amount,
   * so the two together never thin out or thicken (index.html's `--gl`, boot/bootMist.ts, Loading.svelte).
   */
  get fade(): number {
    return this.lastFade;
  }
  private lastFade = 0;
  /** Fading out (fadeOut): from when, over how long, both in the mist's own time. */
  private outFrom: number | null = null;
  private outLen = 1.2;
  /**
   * Fade away over `seconds` (the loading screen after the landing hands the mist back to its CSS strips this way
   * before the village's own WebGL starts working - Loading.svelte). `gone` once it is all out.
   */
  fadeOut(seconds = 1.2): void {
    if (this.outFrom !== null) return;
    this.outFrom = this.clock();
    this.outLen = seconds * (this.opts.calm ? CALM_RATE : 1);
  }
  get out(): boolean {
    return this.outFrom !== null && this.lastFade <= 0;
  }

  /** One frame: uniforms and a draw. */
  frame(): void {
    if (!this.ready || this.gone) return;
    const t0 = performance.now();
    const gl = this.gl, u = this.u;
    const t = this.clock();
    gl.uniform1f(u.uTime!, t);
    let f = Math.max(0, Math.min(1, (t - this.fadeFrom) / (this.opts.calm ? 1.2 * CALM_RATE : 1.2)));
    if (this.outFrom !== null) f = Math.min(f, Math.max(0, 1 - (t - this.outFrom) / this.outLen));
    this.lastFade = f;
    gl.uniform1f(u.uFade!, this.lastFade);
    gl.uniform1f(u.uAspect!, this.canvas.clientWidth / Math.max(1, this.canvas.clientHeight));
    gl.uniform2f(u.uPar!, this.par[0]!, this.par[1]!);
    gl.uniform4fv(u.uTrail!, this.dist.trail);
    gl.uniform2fv(u.uVel!, this.dist.vel);
    gl.uniform4fv(u.uWaves!, this.dist.waves);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    this.lastDrawMs = performance.now() - t0;
  }

  destroy(): void {
    this.stop();
    this.gone = true;
    this.gl.getExtension("WEBGL_lose_context")?.loseContext();
  }
}
