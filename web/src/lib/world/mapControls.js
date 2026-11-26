// The world map's camera on the PC layout, where the map stands in the village's
// own screen (MapLayer.svelte): drag, wheel about the pointer, a double click that
// flies in and back, and the pointer at the edge of the free area pans. The free
// area is the window less the HUD's top bar and side menu; at rest the map stands
// closer than covering it, on its bottom edge. `restView` on the scene is where its own flights and the unlock reveal
// come back to (Start.js home()).

const DRAG_START_PX = 6;
const DOUBLE_MS = 320;
const WHEEL_STEP = 1.18;
const ZOOM_SMOOTH_MS = 70;
const EDGE_PX = 26;
const EDGE_DWELL_MS = 260;
const EDGE_SPEED = 900;
const DOUBLE_ZOOM = 1.7;
const FLY_MS = 420;

/** How far a drag may pull the map past its edge, in screen px at any zoom (the developer, 2026-10-31: no emptiness past the picture). */
export const PULL_PX = 6;
/** The rest view against the map's cover fit (the developer, 2026-10-31: on the map's south; its north may go). */
export const REST_ZOOM = 1.12;

/** The camera's rules, with no scene in them. W, H: the canvas. map: the map's box in world px. */
export function mapCamera({ W, H, map, insets, maxZoom }) {
  const free = () => {
    const i = insets();
    return { l: i.left, t: i.top, r: W - i.right, b: H - i.bottom, w: W - i.left - i.right, h: H - i.top - i.bottom };
  };
  /** The farthest out: the map covers the free area, never an empty bar. */
  const minZoom = () => { const f = free(); return Math.max(f.w / map.w, f.h / map.h); };
  const axis = (centre, mapStart, mapLen, screenLen, lo, hi, z, slack) => {
    const len = mapLen * z;
    const start = screenLen / 2 + (mapStart - centre) * z;
    const min = Math.min(hi - len, lo) - slack, max = Math.max(hi - len, lo) + slack;
    const at = Math.min(max, Math.max(min, start));
    return centre - (at - start) / z;
  };
  const zoomOf = (z) => Math.min(maxZoom, Math.max(minZoom(), z));
  return {
    free,
    minZoom,
    zoomOf,
    /** `pull` lets the map past its edge: a drag does, nothing else. */
    clamp(v, pull = false) {
      const f = free(), z = zoomOf(v.zoom);
      return {
        zoom: z,
        x: axis(v.x, map.x, map.w, W, f.l, f.r, z, pull ? PULL_PX : 0),
        y: axis(v.y, map.y, map.h, H, f.t, f.b, z, pull ? PULL_PX : 0),
      };
    },
    rest() {
      const f = free(), z = zoomOf(minZoom() * REST_ZOOM);
      return { zoom: z, x: map.x + map.w / 2 - ((f.l + f.r) / 2 - W / 2) / z, y: map.y + map.h - (f.b - H / 2) / z };
    },
    /** The view at zoom `z` that keeps the world point under `p` where it is. */
    about(p, v, z) {
      const a = { x: v.x + (p.x - W / 2) / v.zoom, y: v.y + (p.y - H / 2) / v.zoom };
      return { zoom: z, x: a.x - (p.x - W / 2) / z, y: a.y - (p.y - H / 2) / z };
    },
    project: (v, fx, fy) => ({
      x: W / 2 + (map.x + fx * map.w - v.x) * v.zoom,
      y: H / 2 + (map.y + fy * map.h - v.y) * v.zoom,
      scale: map.w * v.zoom,
    }),
  };
}

export function attachMapControls(scene, canvas, { insets, maxZoom }) {
  const cam = scene.cameras.main;
  const W = scene.scale.width, H = scene.scale.height;
  const m = scene.map;
  const rules = mapCamera({
    W, H, insets, maxZoom,
    map: { x: m.x - m.displayWidth / 2, y: m.y - m.displayHeight / 2, w: m.displayWidth, h: m.displayHeight },
  });

  let view = rules.rest();
  const apply = () => {
    scene.restView = view;
    cam.setZoom(view.zoom);
    cam.centerOn(view.x, view.y);
    scene.events.emit("view:changed");
  };
  apply();

  const local = (e) => {
    const r = canvas.getBoundingClientRect();
    return { x: (e.clientX - r.left) * (W / r.width), y: (e.clientY - r.top) * (H / r.height) };
  };
  const idle = () => !scene._busy && canvas.style.pointerEvents !== "none";

  // a press that moved is a drag: the plaque and island under it must not act (Start.js)
  let wasDrag = false;
  scene.pressWasDrag = () => wasDrag;

  let down = null, dragging = false, lastTap = 0;
  let zoomTo = null, fly = null, mouse = null;

  const onDown = (e) => {
    if (!idle() || e.button !== 0) return;
    try { canvas.setPointerCapture(e.pointerId); } catch { /* a synthetic pointer */ }
    const p = local(e);
    zoomTo = null;
    fly = null;
    down = { ...p, view: { ...view } };
    dragging = false;
    wasDrag = false;
    const now = performance.now();
    if (now - lastTap >= DOUBLE_MS) { lastTap = now; return; }
    lastTap = 0;
    // in, about the pointer; closer than that already, back to rest
    const to = view.zoom < rules.minZoom() * 1.3
      ? rules.clamp(rules.about(p, view, rules.zoomOf(view.zoom * DOUBLE_ZOOM)))
      : rules.rest();
    fly = { from: { ...view }, to, t: 0 };
  };
  const onMove = (e) => {
    const onCanvas = e.target === canvas;
    const p = local(e);
    if (e.pointerType === "mouse") {
      // the dwell starts over whenever the pointer enters or leaves the band
      const same = mouse && mouse.onCanvas === onCanvas && inEdge(mouse.p) === inEdge(p);
      mouse = { p, onCanvas, since: same ? mouse.since : performance.now() };
    }
    if (!down) return;
    const dx = p.x - down.x, dy = p.y - down.y;
    if (!dragging && Math.hypot(dx, dy) < DRAG_START_PX) return;
    if (!dragging) { dragging = true; wasDrag = true; fly = null; scene.clearHover?.(); }
    view = rules.clamp({ zoom: down.view.zoom, x: down.view.x - dx / down.view.zoom, y: down.view.y - dy / down.view.zoom }, true);
    apply();
  };
  const onUp = () => {
    if (!down) return;
    down = null;
    dragging = false;
    // Phaser reads the same release; the flag outlives it by a tick
    setTimeout(() => { if (!down) wasDrag = false; }, 30);
  };
  const onWheel = (e) => {
    e.preventDefault();
    if (!idle() || down) return;
    fly = null;
    const from = zoomTo?.zoom ?? view.zoom;
    zoomTo = { p: local(e), zoom: rules.zoomOf(from * (e.deltaY < 0 ? WHEEL_STEP : 1 / WHEEL_STEP)) };
  };
  // Phaser listens on the canvas alone here (no window events: the panels over
  // it must not count), so it never hears the pointer leave onto a panel, and
  // an island under the last spot would stay lit and never light up again. A
  // move far off the canvas is how it hears that.
  const onLeave = () => {
    const mgr = scene.input?.manager;
    if (mgr?.mousePointer) mgr.onMouseMove({ pageX: -9999, pageY: -9999, movementX: 0, movementY: 0, buttons: 0 });
  };

  /** The band along the free area's edges where the pointer pans the map. */
  function inEdge(p) {
    if (!p) return false;
    const f = rules.free();
    return p.x < f.l + EDGE_PX || p.x > f.r - EDGE_PX || p.y < f.t + EDGE_PX || p.y > f.b - EDGE_PX;
  }
  const onUpdate = (_t, dt) => {
    if (!idle()) return;
    if (fly) {
      fly.t = Math.min(1, fly.t + dt / FLY_MS);
      const k = 0.5 - Math.cos(Math.PI * fly.t) / 2; // the map's flights' Sine.easeInOut
      const mix = (a, b) => a + (b - a) * k;
      view = { zoom: mix(fly.from.zoom, fly.to.zoom), x: mix(fly.from.x, fly.to.x), y: mix(fly.from.y, fly.to.y) };
      if (fly.t === 1) { view = fly.to; fly = null; }
      apply();
    } else if (zoomTo) {
      const k = 1 - Math.exp(-dt / ZOOM_SMOOTH_MS);
      const near = Math.abs(zoomTo.zoom - view.zoom) < 0.002;
      view = rules.clamp(rules.about(zoomTo.p, view, near ? zoomTo.zoom : view.zoom + (zoomTo.zoom - view.zoom) * k));
      if (near) zoomTo = null;
      apply();
    }
    if (!fly && !down && mouse?.onCanvas && inEdge(mouse.p) && performance.now() - mouse.since > EDGE_DWELL_MS) {
      const f = rules.free(), s = (EDGE_SPEED * dt) / 1000 / view.zoom;
      const dx = mouse.p.x < f.l + EDGE_PX ? -s : mouse.p.x > f.r - EDGE_PX ? s : 0;
      const dy = mouse.p.y < f.t + EDGE_PX ? -s : mouse.p.y > f.b - EDGE_PX ? s : 0;
      view = rules.clamp({ zoom: view.zoom, x: view.x + dx, y: view.y + dy });
      apply();
    }
  };

  canvas.addEventListener("pointerdown", onDown);
  canvas.addEventListener("pointerleave", onLeave);
  window.addEventListener("pointermove", onMove);
  window.addEventListener("pointerup", onUp);
  window.addEventListener("pointercancel", onUp);
  canvas.addEventListener("wheel", onWheel, { passive: false });
  scene.events.on("update", onUpdate);

  return {
    off() {
      canvas.removeEventListener("pointerdown", onDown);
      canvas.removeEventListener("pointerleave", onLeave);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      canvas.removeEventListener("wheel", onWheel);
      scene.events.off("update", onUpdate);
    },
    get view() { return view; },
    /** Back to the whole map, at once: the layer is hidden. */
    reset() {
      view = rules.rest();
      zoomTo = null;
      fly = null;
      cam.panEffect.reset();
      cam.zoomEffect.reset();
      apply();
    },
    project: (fx, fy) => rules.project(view, fx, fy),
  };
}
