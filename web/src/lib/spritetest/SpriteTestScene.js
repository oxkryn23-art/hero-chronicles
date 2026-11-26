import { firstBackdrop } from "../battleBackdrop";

// ===========================================================================
//  SpriteTestScene.js — standalone DEBUG scene for previewing Blender/Meshy
//  hero sprite atlases (Summoners War style back/front camera) inside a real
//  3v3 SW-style diagonal formation, before wiring anything into the real game.
//
//  This is a throwaway verification tool, not production code. It does NOT
//  touch the ATB combat engine, UnitStatusBar.js, Effects.js, HeroesScene,
//  EquipmentScene, BattleScene, the world map, or the village — it is fully
//  self-contained. Reached only via ?spritetest=1 (see App.svelte), the same
//  convention already used for ?fliptest=1 / ?anim=1 / ?worldmap=1.
//
//  Like every other Phaser scene in this project, this class extends
//  Phaser.Scene at MODULE SCOPE — it must only ever be imported AFTER
//  globalThis.Phaser has been set by the caller (see SpriteTestScene.svelte's
//  boot sequence). Importing it any other way throws "Phaser is not defined".
//
//  ══════════════ ADD A CHARACTER / ANIMATION — ONE PLACE ══════════════
//  Edit the CHARACTERS object below. Nothing else in this file needs to
//  change — preload/create/anim-building all iterate this object.
//
//  Expected asset layout (Phaser JSONHash atlas export, 512×512 frames,
//  alpha channel — frame names inside the atlas can be anything, e.g. the
//  numbered "0001.png".."0060.png" sequence a Blender/Meshy export produces;
//  this file reads whatever frame names the atlas actually contains):
//
//    public/assets/sprites/<hero>/<animation>/<back|front>/atlas.png
//    public/assets/sprites/<hero>/<animation>/<back|front>/atlas.json
//
//  A missing atlas (404 on either file) never crashes the scene — it's
//  caught via the loader's own 'loaderror' event, logged once via
//  console.warn, and that hero/animation/view combo renders as a labelled
//  placeholder rectangle instead of a sprite (see spawnUnit()).
// ===========================================================================

export const CHARACTERS = {
  // Seeded with this project's own existing hero roster names so the 3v3
  // formation + size-comparison views are meaningful the moment real atlases
  // land — trivially editable, this is genuinely the only place to touch.
  aqua:   { label: "Aqua",   animations: ["idle", "walk", "attack_01", "cast_01", "hit", "die"] },
  zephyr: { label: "Zephyr", animations: ["idle", "walk", "attack_01", "cast_01", "hit", "die"] },
  cinder: { label: "Cinder", animations: ["idle", "walk", "attack_01", "cast_01", "hit", "die"] },
  thorus: { label: "Thorus", animations: ["idle", "walk", "attack_01", "cast_01", "hit", "die"] },
};

// The ONE tunable render-anchor constant, per the developer's own ask —
// tune this against the real Blender render instead of hunting for it
// scattered across the file. Ortho scale 2.273x targeting a 1.0m character
// puts the feet near 94% of the frame's own height from the top.
export const GROUND_LINE_RATIO = 0.94;

// Fixed export frame size, per the asset spec.
const FRAME_SIZE = 512;

// SW-style 3v3 diagonal formation (design space below). Allies climb toward
// the upper-right from the bottom-left corner, enemies climb toward the
// lower-left from the top-right corner — two staggered diagonals, not two
// flat rows. Tune freely; nothing else depends on the exact numbers.
export const FORMATION = {
  allies: [
    { x: 260, y: 560 },
    { x: 380, y: 610 },
    { x: 500, y: 660 },
  ],
  enemies: [
    { x: 780, y: 160 },
    { x: 900, y: 210 },
    { x: 1020, y: 260 },
  ],
};

// Shared ground line + spacing for the "compare sizes" layout.
const SIZE_COMPARE_Y = 560;
const SIZE_COMPARE_GAP = 220;

export const DESIGN_W = 1280;
export const DESIGN_H = 720;

// A reused, already-in-repo dungeon backdrop stands in for "battle
// background" — no dedicated asset was specified for this debug tool, and
// this keeps the toggle meaningful (real art behind the sprites, not just a
// second flat colour) without waiting on a new asset. Swap the path if a
// different backdrop is wanted; nothing else references it.
// The first map in the developer's own pool (battleBackdrop.ts). The arena
// JPG this used to name is parked in web/_legacy_prerepack/bg/.
const DEMO_BATTLE_BG = firstBackdrop() ?? "";

function atlasKey(charId, anim, view) {
  return `${charId}_${anim}_${view}`;
}

function atlasPaths(charId, anim, view) {
  const base = `/assets/sprites/${charId}/${anim}/${view}`;
  return { png: `${base}/atlas.png`, json: `${base}/atlas.json` };
}

// Every (character, animation, view) combo this scene could ever want to
// load — computed once, reused by preload(), createAnimsFromConfig(), AND
// probeAvailability() below.
export function allCombos() {
  const out = [];
  for (const [charId, cfg] of Object.entries(CHARACTERS)) {
    for (const anim of cfg.animations) {
      for (const view of ["back", "front"]) {
        out.push({ charId, anim, view });
      }
    }
  }
  return out;
}

// Pre-boot existence check — call this BEFORE constructing the Phaser.Game
// and pass its result in as init data (see SpriteTestScene.svelte). This is
// the actual fix for "a missing atlas must never crash the scene": Vite's
// dev server 200s a nonexistent /assets/sprites/... path with its own
// SPA-fallback index.html (confirmed live — status 200, content-type
// text/html, body "<!doctype html>..."), and Phaser's loader TRUSTS that
// 200 and tries to JSON.parse() the HTML body, throwing an uncaught
// SyntaxError instead of a graceful loaderror. Checking content-type
// ourselves, for every combo, before Phaser ever sees the URL, means it
// only ever gets handed files confirmed to actually be an atlas — this
// holds regardless of whether the surrounding server is Vite's dev
// middleware or a real production static-file server, since it never
// trusts HTTP status alone.
export async function probeAvailability() {
  const available = new Set();
  await Promise.all(allCombos().map(async ({ charId, anim, view }) => {
    const key = atlasKey(charId, anim, view);
    const { png, json } = atlasPaths(charId, anim, view);
    try {
      const [jsonRes, pngRes] = await Promise.all([fetch(json), fetch(png)]);
      const jsonOk = jsonRes.ok && (jsonRes.headers.get("content-type") || "").includes("json");
      const pngOk = pngRes.ok && (pngRes.headers.get("content-type") || "").includes("image");
      if (jsonOk && pngOk) available.add(key);
    } catch {
      // network error of any kind — treat as unavailable, never throw
    }
  }));
  return available;
}

export default class SpriteTestScene extends Phaser.Scene {
  constructor() {
    super("SpriteTest");
  }

  init(data) {
    this.availableKeys = data?.availableKeys instanceof Set
      ? data.availableKeys
      : new Set(data?.availableKeys ?? []);
  }

  preload() {
    // ONLY atlases probeAvailability() already confirmed real are ever
    // queued — Phaser's own loader never sees a URL that could 200 with
    // the wrong content (see the doc comment on probeAvailability above).
    this.missingKeys = new Set();

    this.load.image("battle_bg_demo", DEMO_BATTLE_BG);

    for (const { charId, anim, view } of allCombos()) {
      const key = atlasKey(charId, anim, view);
      if (!this.availableKeys.has(key)) {
        this.missingKeys.add(key);
        const { png, json } = atlasPaths(charId, anim, view);
        console.warn(`[SpriteTest] missing atlas "${key}" — expected both\n  ${png}\n  ${json}`);
        continue;
      }
      const { png, json } = atlasPaths(charId, anim, view);
      this.load.atlas(key, png, json);
    }

    // Belt-and-suspenders: a file that passed the pre-boot probe but still
    // fails to load for real (deleted mid-session, genuinely malformed,
    // a network hiccup) is still caught here, never left to throw uncaught.
    this.load.on("loaderror", (file) => {
      this.missingKeys.add(file.key);
      console.warn(`[SpriteTest] failed to load atlas "${file.key}" — expected both\n  ${file.url}`);
    });
  }

  create() {
    this.units = []; // { charId, anim, view, baseX, baseY, key, isPlaceholder, go, label }
    this.debugOn = false;
    this.mode = "formation"; // "formation" | "compare"
    this.globalAnim = "idle";
    this.globalFps = 12;
    this.globalFlip = false;
    this.globalScale = 1.0;

    this.bgFlat = this.add.rectangle(DESIGN_W / 2, DESIGN_H / 2, DESIGN_W, DESIGN_H, 0x3a3a3a).setDepth(-100);
    this.bgImage = this.add.image(DESIGN_W / 2, DESIGN_H / 2, "battle_bg_demo")
      .setDisplaySize(DESIGN_W, DESIGN_H).setDepth(-100).setVisible(false);

    this.createAnimsFromConfig();

    this.debugLayer = this.add.container(0, 0).setDepth(9000);

    this.buildFormation();

    // Debug handle, matching this project's own established convention
    // (window.__village, window.__spriteAnim, window.__summonScene, …) —
    // used by the Svelte control panel AND by hand for live inspection.
    window.__spriteTest = this.buildDebugApi();
  }

  update() {
    if (this.debugOn) this.renderDebugOverlay();
  }

  // ─────────────────────────────────────────────────────────── animations
  createAnimsFromConfig() {
    for (const { charId, anim, view } of allCombos()) {
      const key = atlasKey(charId, anim, view);
      if (this.missingKeys.has(key) || !this.textures.exists(key)) continue;
      if (this.anims.exists(key)) continue;

      // Read the atlas's OWN frame names rather than assuming a naming
      // convention — works whether the packer names frames "0001".."0060",
      // "0001.png".."0060.png", or anything else, as long as they sort in
      // playback order.
      const frameNames = this.textures.get(key).getFrameNames().filter((n) => n !== "__BASE").sort();
      if (frameNames.length === 0) continue;

      this.anims.create({
        key,
        frames: frameNames.map((frame) => ({ key, frame })),
        frameRate: this.globalFps,
        repeat: anim === "hit" || anim === "die" ? 0 : -1,
      });
    }
  }

  // ─────────────────────────────────────────────────────────── layouts
  buildFormation() {
    this.mode = "formation";
    this.clearUnits();
    const ids = Object.keys(CHARACTERS);
    FORMATION.allies.forEach((pos, i) => {
      this.spawnUnit(ids[i % ids.length] ?? ids[0], pos.x, pos.y, "back");
    });
    FORMATION.enemies.forEach((pos, i) => {
      this.spawnUnit(ids[(i + 3) % ids.length] ?? ids[0], pos.x, pos.y, "front");
    });
  }

  buildCompareLayout() {
    this.mode = "compare";
    this.clearUnits();
    const ids = Object.keys(CHARACTERS);
    const totalW = (ids.length - 1) * SIZE_COMPARE_GAP;
    const startX = DESIGN_W / 2 - totalW / 2;
    ids.forEach((charId, i) => {
      // Always idle, on the shared ground line — the whole point of this
      // view is a fair like-for-like size comparison, independent of
      // whatever animation the main dropdown is currently set to.
      this.spawnUnit(charId, startX + i * SIZE_COMPARE_GAP, SIZE_COMPARE_Y, "back", "idle");
    });
  }

  clearUnits() {
    for (const u of this.units) { u.go?.destroy(); u.label?.destroy(); }
    this.units = [];
  }

  spawnUnit(charId, x, y, view, animOverride) {
    const anim = animOverride ?? this.globalAnim;
    const key = atlasKey(charId, anim, view);
    const hasAnim = this.anims.exists(key);
    const unit = { charId, anim, view, baseX: x, baseY: y, key, isPlaceholder: !hasAnim, go: null, label: null };

    if (hasAnim) {
      const sprite = this.add.sprite(x, y, key).setOrigin(0.5, GROUND_LINE_RATIO);
      sprite.play(key);
      sprite.setFlipX(this.globalFlip);
      sprite.anims.msPerFrame = 1000 / this.globalFps;
      sprite.setScale(this.globalScale);
      sprite.setDepth(y);
      unit.go = sprite;
    } else {
      const w = FRAME_SIZE * 0.6, h = FRAME_SIZE;
      const rect = this.add.rectangle(x, y, w, h, 0x552222, 0.55)
        .setStrokeStyle(2, 0xff5555).setOrigin(0.5, GROUND_LINE_RATIO);
      rect.setScale(this.globalScale);
      rect.setDepth(y);
      const label = this.add.text(x, y - h * GROUND_LINE_RATIO * this.globalScale * 0.5,
        `${charId}\n${anim}\n${view}\n(missing atlas)`,
        { fontFamily: "monospace", fontSize: "12px", color: "#ffb0b0", align: "center" })
        .setOrigin(0.5).setDepth(y + 1);
      unit.go = rect;
      unit.label = label;
    }

    this.units.push(unit);
    return unit;
  }

  // ─────────────────────────────────────────────────────────── controls
  setGlobalAnimation(anim) {
    this.globalAnim = anim;
    if (this.mode === "formation") this.buildFormation(); else this.buildCompareLayout();
  }

  setFrameRate(fps) {
    this.globalFps = fps;
    for (const u of this.units) if (u.go?.anims) u.go.anims.msPerFrame = 1000 / fps;
  }

  setFlip(flip) {
    this.globalFlip = flip;
    for (const u of this.units) if (!u.isPlaceholder) u.go.setFlipX(flip);
  }

  setScale(scale) {
    this.globalScale = scale;
    if (this.mode === "formation") this.buildFormation(); else this.buildCompareLayout();
  }

  setBackground(showBattleBg) {
    this.bgFlat.setVisible(!showBattleBg);
    this.bgImage.setVisible(showBattleBg);
  }

  setDebug(on) {
    this.debugOn = on;
    if (!on) this.debugLayer.removeAll(true);
  }

  showFormation() { this.buildFormation(); }
  compareSizes() { this.buildCompareLayout(); }

  // ─────────────────────────────────────────────────────────── debug overlay
  renderDebugOverlay() {
    this.debugLayer.removeAll(true);
    for (const u of this.units) {
      const go = u.go;
      const b = go.getBounds();

      const gfx = this.add.graphics();
      gfx.lineStyle(1, 0xff00ff, 1);
      gfx.strokeRect(b.x, b.y, b.width, b.height);
      gfx.lineStyle(1, 0x00ffff, 1);
      gfx.moveTo(b.x - 10, u.baseY);
      gfx.lineTo(b.x + b.width + 10, u.baseY);
      gfx.strokePath();
      this.debugLayer.add(gfx);

      const frameLabel = u.isPlaceholder ? "n/a" : (go.anims?.currentFrame?.index ?? "?");
      const animLabel = u.isPlaceholder ? `${u.anim} (missing)` : (go.anims?.currentAnim?.key ?? u.key);
      const txt = this.add.text(b.x, b.y - 14,
        `${animLabel}\nframe ${frameLabel}\n${Math.round(go.displayWidth)}×${Math.round(go.displayHeight)}`,
        { fontFamily: "monospace", fontSize: "11px", color: "#00ffff", backgroundColor: "rgba(0,0,0,0.5)" });
      this.debugLayer.add(txt);
    }
  }

  // ─────────────────────────────────────────────────────────── debug API
  buildDebugApi() {
    return {
      setAnimation: (a) => this.setGlobalAnimation(a),
      setFrameRate: (fps) => this.setFrameRate(fps),
      setFlip: (b) => this.setFlip(b),
      setScale: (s) => this.setScale(s),
      setBackground: (b) => this.setBackground(b),
      setDebug: (b) => this.setDebug(b),
      showFormation: () => this.showFormation(),
      compareSizes: () => this.compareSizes(),
      missingAtlases: () => Array.from(this.missingKeys).sort(),
      units: () => this.units.map((u) => ({
        charId: u.charId, anim: u.anim, view: u.view, isPlaceholder: u.isPlaceholder, key: u.key,
      })),
      characters: () => Object.keys(CHARACTERS),
      animationsFor: (charId) => CHARACTERS[charId]?.animations ?? [],
      mode: () => this.mode,
    };
  }

  shutdown() {
    delete window.__spriteTest;
  }
}
