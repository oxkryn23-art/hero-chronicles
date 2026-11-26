/**
 * A stand-in for the few Phaser calls spellFx.js makes, for tests: every
 * image, particle burst, tween and delayed call is written down, so a test can
 * read back WHAT was drawn - its texture, its tint, how long it lasts - with
 * no renderer. Textures "exist" once something has generated them.
 */
export interface Drawn {
  type: "image" | "particles" | "rope";
  key: string;
  x: number;
  y: number;
  tint?: number | number[];
  depth?: number;
  config?: Record<string, unknown>;
  count?: number;
  flipY?: boolean;
  sx?: number;
  sy?: number;
  rot?: number;
  alpha?: number;
  visible?: boolean;
  crop?: number[];
  /** a rope's points (its own space) and the alpha each point was last given */
  points?: { x: number; y: number }[];
  alphas?: number[];
  /** the blend mode it was given, if any (an additive draw) */
  blend?: unknown;
  destroyed: boolean;
}

export function fakeFxScene() {
  const textures = new Set<string>();
  const drawn: Drawn[] = [];
  const tweens: Record<string, unknown>[] = [];
  const delays: number[] = [];
  const obj = (d: Drawn) => {
    drawn.push(d);
    const o = {
      ...d,
      setTint(t: number) { d.tint = t; return o; },
      setBlendMode(b: unknown) { d.blend = b; return o; },
      setDepth(v: number) { d.depth = v; return o; },
      setScale(x: number, y?: number) { d.sx = x; d.sy = y ?? x; return o; },
      setAlpha(a: number) { d.alpha = a; return o; },
      setOrigin() { return o; },
      setRotation(r: number) { d.rot = r; return o; },
      setX(x: number) { d.x = x; return o; },
      setY(y: number) { d.y = y; return o; },
      get alpha() { return d.alpha ?? 1; },
      setFlipX() { return o; },
      setVisible(v: boolean) { d.visible = v; return o; },
      setCrop(...c: number[]) { d.crop = c; return o; },
      setFlipY(v: boolean) { d.flipY = v; return o; },
      setAlphas(a: number[]) { d.alphas = a; return o; },
      setAngle() { return o; },
      setPosition(x: number, y: number) { d.x = x; d.y = y; return o; },
      explode(n: number) { d.count = n; },
      stop() {},
      start() {},
      startFollow() { return o; },
      play() { return o; },
      anims: { timeScale: 1 },
      destroy() { d.destroyed = true; },
    };
    return o;
  };
  const graphics = () => {
    const g = {
      fillStyle() { return g; }, fillCircle() { return g; }, fillTriangle() { return g; }, fillRect() { return g; },
      fillEllipse() { return g; }, lineStyle() { return g; }, strokeCircle() { return g; }, strokeEllipse() { return g; },
      beginPath() { return g; }, fillPoints() { return g; }, moveTo() { return g; }, lineTo() { return g; }, strokePath() { return g; }, fillPath() { return g; },
      arc() { return g; }, closePath() { return g; }, lineBetween() { return g; }, strokePoints() { return g; },
      generateTexture(key: string) { textures.add(key); return g; },
      destroy() {},
    };
    return g;
  };
  const scene = {
    textures: { exists: (k: string) => textures.has(k) },
    add: {
      graphics,
      image: (x: number, y: number, key: string) => obj({ type: "image", key, x, y, destroyed: false }),
      sprite: (x: number, y: number, key: string) => obj({ type: "image", key, x, y, destroyed: false }),
      particles: (x: number, y: number, key: string, config: Record<string, unknown>) =>
        obj({ type: "particles", key, x, y, config, tint: config.tint as number | number[], destroyed: false }),
      rope: (x: number, y: number, key: string, _frame: unknown, points: { x: number; y: number }[]) =>
        obj({ type: "rope", key, x, y, points, destroyed: false }),
    },
    tweens: { add: (cfg: Record<string, unknown>) => { tweens.push(cfg); return cfg; }, addCounter: (cfg: Record<string, unknown>) => { tweens.push(cfg); return cfg; } },
    time: { delayedCall: (ms: number, fn: () => void) => { delays.push(ms); return { fn }; } },
  };
  return { scene, textures, drawn, tweens, delays };
}

/** A fighter's slot as BattleSpriteScene._slot() gives it: 150 px tall at k = 1. */
export const SLOT = { x: 500, gx: 500, footY: 600, bodyY: 525, bodyH: 150, k: 1, depth: 600 };
