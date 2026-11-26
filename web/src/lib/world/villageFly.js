// One camera move between the village and the world map, all of it in the map's
// own canvas (the developer's pick, 2026-10-30: no fade and no blur, one motion).
// The village has its place on the map (Start.js buildVillagePlace), so the two are
// one world. At the press the village's frame is copied into a texture
// and drawn over the map as a world object, its sky closing on the island like an
// iris (a shader, so nothing is masked or re-rastered by the browser); the map's
// camera then zooms by log-zoom on a single ease-in-out about one fixed point, while
// the iris closes to nothing.

/** The one curve. PcHud's CSS uses the same one for what slides aside. */
export const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

/** Frames the first picture may take before the clock starts: nothing moves yet, so a slow one does not show. */
const HOLD_FRAMES = 3;
/** Open this wide the iris leaves the whole frame opaque. */
const IRIS_OPEN = 2.2;
/** Shut: not a pixel left of the frame, so its going away shows no edge. */
const IRIS_SHUT = 0.004;
const SNAP = "village_snap";

const FRAG = `
precision mediump float;
uniform vec2 resolution;
uniform sampler2D iChannel0;
uniform float uIris;
varying vec2 fragCoord;
void main() {
  vec2 uv = fragCoord / resolution;
  vec4 c = texture2D(iChannel0, vec2(uv.x, 1.0 - uv.y));
  float d = length((uv - vec2(0.49, 0.53)) / 0.52) / uIris;
  float a = 1.0 - smoothstep(0.72, 1.0, d);
  gl_FragColor = vec4(c.rgb * a, a);
}`;

/** Where the map's camera must stand for the village's frame to lie exactly where its canvas shows it. */
export function viewOverVillage(scene, canvas, villageCam) {
  const W = scene.scale.width, H = scene.scale.height;
  const m = scene.game.canvas.getBoundingClientRect();
  const r = canvas.getBoundingClientRect();
  const k = W / m.width;
  const rx = (r.left - m.left) * k, ry = (r.top - m.top) * k, rw = r.width * k, rh = r.height * k;
  const V = scene.villageFrame;
  const zc = villageCam?.zoom ?? 1, sx = villageCam?.scrollX ?? 0, sy = villageCam?.scrollY ?? 0;
  const dw = canvas.width, dh = canvas.height;
  const zoom = (zc * rw) / V.w;
  const view = {
    zoom,
    x: V.x + ((dw / 2 + sx) / dw) * V.w - (rx + rw / 2 - W / 2) / zoom,
    y: V.y + ((dh / 2 + sy) / dh) * V.h - (ry + rh / 2 - H / 2) / zoom,
  };
  // the canvas's own rectangle, in the map's world: what the frozen frame covers
  view.frame = { x: view.x + (rx - W / 2) / zoom, y: view.y + (ry - H / 2) / zoom, w: rw / zoom, h: rh / zoom };
  return view;
}

/**
 * The camera at `e` (0 over the village, 1 at the map's view): log-zoom, about the one
 * world point that keeps its place on screen through the whole move.
 */
export function cameraAt(a, b, e) {
  const span = a.zoom - b.zoom;
  // no change of zoom has no fixed point: a straight pan
  if (Math.abs(span) < 1e-6) return { zoom: a.zoom, x: a.x + (b.x - a.x) * e, y: a.y + (b.y - a.y) * e };
  const F = { x: (a.zoom * a.x - b.zoom * b.x) / span, y: (a.zoom * a.y - b.zoom * b.y) / span };
  const zoom = Math.exp(Math.log(a.zoom) + (Math.log(b.zoom) - Math.log(a.zoom)) * e);
  const q = a.zoom / zoom;
  return { zoom, x: F.x - q * (F.x - a.x), y: F.y - q * (F.y - a.y) };
}

/** The shader object and its texture, made once (the map's warm-up makes them). */
function ensureSnap(scene, canvas) {
  if (!scene.textures.exists(SNAP)) scene.textures.create(SNAP, canvas, canvas.width, canvas.height).add("__BASE", 0, 0, 0, canvas.width, canvas.height);
  if (!scene.villageSnap) {
    const base = new Phaser.Display.BaseShader("village_iris", FRAG, undefined, { uIris: { type: "1f", value: IRIS_OPEN } });
    // The texture data is not optional: without it the texture is incomplete and
    // draws black, while every number about the flight stays perfect.
    const sh = scene.add.shader(base, 0, 0, 16, 16, [SNAP], { min: "linear", mag: "linear", wrapS: "clamp", wrapT: "clamp" }).setOrigin(0, 0).setDepth(600).setVisible(false);
    scene.uiCam.ignore(sh);
    scene.villageSnap = sh;
  }
  return scene.villageSnap;
}

/**
 * Copies the village's picture into the texture. Only right after the village has drawn
 * (a WebGL canvas keeps its buffer until then): call it from its `postrender`.
 */
export function copyVillageFrame(scene, canvas) {
  ensureSnap(scene, canvas);
  const gl = scene.renderer.gl;
  const tex = scene.textures.get(SNAP).source[0].glTexture.webGLTexture;
  // Phaser remembers what is bound where: rebind what was there, or its next draw uses the wrong texture
  const was = gl.getParameter(gl.TEXTURE_BINDING_2D);
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
  gl.bindTexture(gl.TEXTURE_2D, was);
  scene.villageSnapCopied = true;
}

/**
 * The move between "over the village" and the map's `mapView`. `seek(p)` puts everything at
 * p (0 the village, 1 the map); `run(toMap, ms)` plays it on the game's own frames.
 */
export function villageFly(scene, canvas, villageCam, mapView) {
  const cam = scene.cameras.main;
  const a = viewOverVillage(scene, canvas, villageCam), b = mapView;
  const sh = ensureSnap(scene, canvas);
  sh.setPosition(a.frame.x, a.frame.y);
  sh.setSize(a.frame.w, a.frame.h);

  const seek = (p) => {
    const e = Math.min(1, Math.max(0, p));
    const v = cameraAt(a, b, e);
    cam.setZoom(v.zoom);
    cam.centerOn(v.x, v.y);
    // the iris in the curve's time (e is slow at its ends): k is 1 half way
    const k = Math.min(1, Math.cbrt(e / 4) / 0.5);
    sh.setUniform("uIris.value", IRIS_OPEN - (IRIS_OPEN - IRIS_SHUT) * (1 - Math.pow(1 - k, 4)));
    sh.setVisible(k < 1);
  };
  const clear = () => { sh.setVisible(false); };
  const run = (toMap, ms) => new Promise((resolve) => {
    let t0 = 0, held = 0;
    const game = scene.game;
    const onStep = () => {
      const now = game.loop.now;
      if (++held <= HOLD_FRAMES) { seek(toMap ? 0 : 1); return; }
      if (!t0) t0 = now;
      const t = ms > 0 ? Math.min(1, (now - t0) / ms) : 1;
      const e = easeInOut(t);
      seek(toMap ? e : 1 - e);
      if (t >= 1) { game.events.off("prestep", onStep); resolve(); }
    };
    seek(toMap ? 0 : 1);
    game.events.on("prestep", onStep);
    // a game going away mid-flight steps no more
    game.events.once("destroy", resolve);
  });
  return { seek, run, clear };
}
