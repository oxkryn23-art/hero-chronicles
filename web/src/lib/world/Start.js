// ===========================================================================
//  Start.js — the Overlord Rising world map
//  One file. Its only imports are the shared region unlock rules
//  (src/game/regions.ts) and the config they read.
//
//  Layers:  0 map  ·  1 waves (masked to the sea)  ·  3 location darkening
//
//  EVERY land pixel belongs to some location. Where the masks do not reach
//  (small islets outside the outlines), the nearest location decides —
//  nothing is left uncovered.
//
//  ---------------------------------------------------------------------
//  Originally the developer's tested build, now actively maintained here.
//  Dev-only tooling (debug layers, live darkening tuning, U/R hotkeys,
//  coordinate-dump click handler, manual overrides) has been removed —
//  progression is now rule-driven (see UNLOCK_RULES + checkUnlocks()
//  below) instead of a hardcoded START_OPEN list. Layout/scale/camera/
//  Scale-Manager/mount/backdrop/darkening+wave look/unlock animation are
//  all untouched. This file does `class Start extends Phaser.Scene` at
//  module scope, so it must only ever be imported from the one
//  already-guarded boot path in WorldMapScene.svelte: WebGL probe ->
//  import("phaser") -> set globalThis.Phaser -> THEN import this file. A
//  static/early import anywhere else throws "Phaser is not defined". The
//  REGIONS id/name/position data used by the no-WebGL fallback + the
//  ?worldmap=1 test harness is duplicated as plain data in
//  ./worldRegions.js instead of imported from here, specifically to
//  avoid that.
//  ---------------------------------------------------------------------
// ===========================================================================


import { canUnlockRegion, UNLOCKABLE_REGIONS } from "../../../../src/game/regions";
import { DEFAULT_CONFIG } from "../../../../src/game/config";
// The map's own key/path, and the rule for a boot that lost it, live in
// ./mapAssets.ts — the same module WorldMapScene.svelte checks against after
// every boot, so the key loaded here and the key checked there cannot drift.
import { MAP_TEXTURE, MAP_NATIVE, MAP_MAX_ZOOM, mapTextureFile, missingTextures } from "./mapAssets";
import { separateAddBlend } from "../phaserBlend.js";
import { WORK_W, buildStaticData } from "./mapStatic.js";
import { runInIdle } from "./idleSteps";
import { isleBoxFrame, isleView, regionFree } from "./isleFrame";
import { cameraAt, easeInOut } from "./villageFly.js";

const REGIONS_PAINT = '/world/regions_paint.png';
const LAND_MASK = '/world/land_mask.png';   // optional, takes precedence over isSea()

// Where on the map the camera's move between the village and the map lands
// (villageFly.js): the village's 16:9 frame, its middle at fx, fy, w of the map's width.
// No island is drawn there, by the developer's decision.
const VILLAGE_PLACE = { fx: 0.652, fy: 0.615, w: 0.158, aspect: 16 / 9 };

// Every region's name plaque is BAKED into the map art as an ornate frame with a
// BLANK cream interior — the developer's map render deliberately leaves the
// text out this time (the plaques are blank now and the name is drawn by
// Phaser), so unlike an earlier map render there is nothing to cover here;
// buildPlaques() only ever draws fresh text on top of an already-clean sign.
// PLAQUE_POS gives each region's own plaque as {cx, cy, w, h, fontPx} —
// cx/cy/w/h are fractions of the full map image, `fontPx` is a LITERAL pixel
// size in the map's own native 6656x3712 resolution — all re-measured by the
// developer directly against each plaque's own WRITING AREA (not its outer
// frame — Arena's tall ornamental spike was previously counted into its box
// height, which is why its label sat too high; cy is now measured against
// the actual text-bearing area). cx/cy is each plaque's own CENTROID, not a
// bounding-box midpoint, since these are irregular, slightly skewed
// trapezoids, not rectangles. `fontPx` is used AS-IS — no width-fit
// auto-scaling — each value is hand-computed so the text fills 92% of its
// own writing area with a cap-height matching the plaque's own originally
// baked name. A single fixed brightness threshold used to measure several
// plaques' widths (an earlier round) under-counted on darker parchment
// (Mirehollow 185, Hellvorge 182 vs. 200-210 elsewhere) — that clipped their
// edges and made them measure narrower than they really are (Mirehollow
// measured 341px wide, actually 456px), producing too-small fontPx values;
// this round's numbers were re-derived per-plaque (no shared threshold) and
// are noticeably bigger, especially Mirehollow/Hellvorge/Arena. `w`/`h` (box
// size, only used for the click-zone below) are carried over unchanged from
// the previous measurement. Re-measure + update an entry here if a region's
// art is ever re-rendered with its plaque moved/resized.
const PLAQUE_POS = {
    frosthold:  { cx: 0.2052, cy: 0.2480, w: 0.0614, h: 0.0207, fontPx: 50 },
    dragonscar: { cx: 0.4749, cy: 0.2407, w: 0.0699, h: 0.0210, fontPx: 59 },
    verdanthia: { cx: 0.7123, cy: 0.2452, w: 0.0663, h: 0.0275, fontPx: 57 },
    aurelium:   { cx: 0.9117, cy: 0.3362, w: 0.0583, h: 0.0213, fontPx: 50 },
    sunderash:  { cx: 0.2046, cy: 0.5385, w: 0.0634, h: 0.0251, fontPx: 52 },
    arena:      { cx: 0.5080, cy: 0.5543, w: 0.0561, h: 0.0399, fontPx: 100 },
    mirehollow: { cx: 0.7580, cy: 0.5570, w: 0.0441, h: 0.0242, fontPx: 58 },
    windhaven:  { cx: 0.2104, cy: 0.8613, w: 0.0591, h: 0.0210, fontPx: 54 },
    nelychbo:   { cx: 0.4595, cy: 0.8879, w: 0.0655, h: 0.0191, fontPx: 70 },
    hellvorge:  { cx: 0.8051, cy: 0.8754, w: 0.0594, h: 0.0259, fontPx: 76 },
};

// Plaque ink color is now explicitly tied to lock state again (reintroduced
// this round) — LOCKED reads golden (the same warm cream as the glow below,
// used directly as the fill too, so it's unambiguously gold rather than an
// emergent contrast trick), UNLOCKED reads solid black. The switch is
// TWEENED (see tweenColor()) in lockstep with the darkening overlay's own
// fade during unlockRegion(), so the ink visibly settles to black at the
// exact moment the parchment beneath it brightens — never a jump-cut.
// applyLocked() sets the static (non-animated) color for every other case
// (initial boot, a persisted-already-unlocked region). The glow itself stays
// a single shared color regardless of lock state — a soft, CENTERED
// (offsetX/Y = 0, see buildPlaques()) light halo that keeps the locked gold
// ink legible against dark parchment without reading as a duplicated
// outline once the ink turns black on bright parchment.
const PLAQUE_COLOR_LOCKED = '#fbeecb';
const PLAQUE_COLOR_UNLOCKED = '#14100a';
const PLAQUE_GLOW_COLOR = '#fbeecb';

// An open island under the pointer is lit (the developer, 2026-10-29, the Arena;
// 2026-10-31, Nelychbo in the same way) - only one the host names in `lightOnHover`
// (WorldMapScene: the regions with a hover card and HOVER_LIT; not Fenrirs): its own land, in this warm colour, ADDED at
// HOVER_ALPHA - light, where a normal-blended veil read as haze. Through
// separateAddBlend(), never raw ADD (phaserBlend.js).
const HOVER_ALPHA = 0.22;

// Phaser rasterizes a Text object's canvas texture at `resolution` pixels per
// CSS/game pixel (default 1, i.e. tied to the WHOLE GAME's own resolution
// setting, which this scene's Scale.RESIZE config never overrides). On any
// screen with a device pixel ratio above 1 (most laptops/monitors today),
// that leaves the text's own backing texture genuinely lower-resolution than
// the physical screen — the browser then has to upscale it, which reads as
// "blurry." Matching this to (double) the SCREEN's own devicePixelRatio
// (capped at 4, so an unusually high DPR doesn't blow up texture memory for
// 10 labels) is the documented Phaser fix for exactly this ("the higher the
// resolution, the more clear the text will be") — this is about SOURCE pixel
// density; see buildPlaques() for the SEPARATE (and, it turned out, much
// larger) fix of rendering fontSize in actual on-screen pixels instead of
// the map's native resolution inside a heavily-downscaled container.
const PLAQUE_TEXT_RESOLUTION = Math.min(
    ((typeof window !== 'undefined' && window.devicePixelRatio) || 1) * 2,
    4
);

// The cutscene's own peak camera zoom (see unlockRegion()'s camMove() call,
// which references this SAME constant instead of a second hardcoded literal
// so the two can never drift apart). Also drives buildPlaques()'s sharpness
// trick: each label's raster is created at `fontPx * scale * PLAQUE_MAX_ZOOM`
// (its size at the cutscene's closest zoom) and then shrunk on-screen via
// `label.setScale(1 / PLAQUE_MAX_ZOOM)` — at rest the raster is downscaled
// (harmless, never blurry), and at peak zoom `label.scale(1/MAXZOOM) *
// camera.zoom(MAXZOOM) === 1`, i.e. the raster displays at its own native
// resolution, sharpest exactly when the player is looking at it closest.
const PLAQUE_MAX_ZOOM = MAP_MAX_ZOOM;

// The flight onto a region its plaque or island was pressed for (enterRegion):
// the developer's "the player flies there", 0.6-0.9 s with an ease (2026-10-19).
// FLY_FILL is how much of the screen the island's bounds fill at the end.
const FLY_MS = 750;
const FLY_HOME_MS = 650;
const FLY_FILL = 0.8;
// The clock of a free camera's flight starts once the frames have been short this long:
// what the host's screen costs comes in pieces in the first ~300 ms after a press
// (measured, 1920x1080), and on top of the move each one is a jump. Not longer than the cap.
const GLIDE_CALM_MS = 100;
const GLIDE_CALM_FRAME_MS = 20;
const GLIDE_CALM_CAP_MS = 600;
// How much of the map's height its faded edge takes (buildEdgeFade).
const EDGE_FADE = 0.03;

const REGIONS = [
    { id: 'nelychbo',   name: 'NIGHTFALLEN', cx: 0.4929, cy: 0.8160 },
    { id: 'windhaven',  name: 'WINDHAVEN',   cx: 0.1886, cy: 0.7955 },
    { id: 'sunderash',  name: 'SUNDERASH',   cx: 0.1872, cy: 0.4655 },
    { id: 'frosthold',  name: 'FROSTHOLD',   cx: 0.1816, cy: 0.1619 },
    { id: 'dragonscar', name: 'DRAGONSCAR',  cx: 0.4713, cy: 0.1625 },
    { id: 'verdanthia', name: 'VERDANTHIA',  cx: 0.7159, cy: 0.1921 },
    { id: 'mirehollow', name: 'MIREHOLLOW',  cx: 0.7909, cy: 0.4962 },
    { id: 'hellvorge',  name: 'HELLVORGE',   cx: 0.8238, cy: 0.8125 },
    { id: 'aurelium',   name: 'AURELIUM',    cx: 0.9073, cy: 0.2616 },
    { id: 'arena',      name: 'ARENA',       cx: 0.5081, cy: 0.4601 },
];

const IDS = REGIONS.map(r => r.id);

// Regions with a REAL, chosen name — the only ones whose plaque shows an
// actual title. Every other region falls back to PLACEHOLDER_TEXT below
// until the developer names it for real. ONE table, ONE place to add/rename
// a region — this is the ONLY thing that changes on a rename; the region's
// internal `id` (used everywhere else — REGIONS, PLAQUE_POS, UNLOCK_RULES,
// save-data keys) never changes.
const PLAQUE_TEXT = {
    nelychbo: 'NELYCHBO',
    hellvorge: 'FENRIRS',
    arena: 'ARENA',
};
const PLACEHOLDER_TEXT = 'coming soon';

/** The DISPLAYED name for a region — PLAQUE_TEXT[id] if it has a real one,
 *  else PLACEHOLDER_TEXT. Used for both the plaque text and the "REGION
 *  UNLOCKED" banner, so they can never say two different things. */
function regionLabel(id) {
    return PLAQUE_TEXT[id] || PLACEHOLDER_TEXT;
}

// --- region unlock progression -------------------------------------------
// EVERY region starts locked (see create()). WHEN a region unlocks is not
// decided here: the rules live in src/game/regions.ts, shared with the server,
// which checks the same rules before it stores an unlock (
// this list used to be the only place they existed, and the server stored
// whatever id the map sent). `check(ctx)` gets the account facts the host
// passes to checkUnlocks() below: { playerLevel, dungeonWins, completedChapters,
// tutorialDone }.
const UNLOCK_RULES = UNLOCKABLE_REGIONS.map((id) => ({
    id,
    check: (ctx) => canUnlockRegion(id, {
      playerLevel: ctx.playerLevel ?? 0,
      dungeonWins: ctx.dungeonWins ?? {},
      completedChapters: ctx.completedChapters ?? [],
      tutorialDone: ctx.tutorialDone === true,
    }, DEFAULT_CONFIG),
}));

const WAVE_SPEED_A = { x: -0.06, y: -0.06 };
const WAVE_SPEED_B = { x:  0.09, y: -0.09 };

// Smaller number = denser pattern. 0.90 matches 460 / 230 px from the original CSS.
const WAVE_TILE_A = 0.90;
const WAVE_TILE_B = 0.90;

let _staticCache = null;

export class Start extends Phaser.Scene {

    /** The camera pans and zooms past the map's cover fit (mapControls.js): the map in the village. */
    static freeCamera = false;
    /** The files and pixels made ready off the main thread (mapPreload.ts), or null: the loader, in one go. */
    static prepared = null;
    /** buildStaticData's result made off the main thread for a boot without `prepared` (mapPreload.ts prepareStaticData), or null. */
    static staticData = null;
    /** Is someone waiting for a prepared build? Then it does not wait for idle time. */
    static rush = () => false;

    constructor() {
        super('Start');
    }

    preload() {
        // Prepared off the main thread (mapPreload.ts): nothing left to load.
        if (Start.prepared) return;
        this.load.image(MAP_TEXTURE.key, mapTextureFile());
        this.load.image('land_mask', LAND_MASK);
        this.load.image('regions_paint', REGIONS_PAINT);
        this.load.on('loaderror', f => {
            if (String(f.src).endsWith('land_mask.png')) return;
            const x = f.xhrLoader;
            console.error('NOT LOADED:', f.src, `state ${f.state}, xhr status ${x?.status} readyState ${x?.readyState} timeout ${x?.timeout} bytes ${x?.response?.size ?? '?'}`);
        });
    }

    /**
     * The scene is built in steps. With a map prepared off the main thread the
     * steps run in the browser's idle time (`built` says when they are through):
     * the village is on screen and running in front of this, and one piece of
     * work over ~100 ms is a stutter there (the map in the village, measured
     * 2026-10-30). Without one they run here, in one go, as they always did.
     */
    create() {
        const steps = this.buildSteps();
        if (!Start.prepared) {
            for (const step of steps) step();
            return;
        }
        const game = this.sys.game;
        this.built = runInIdle(steps, {
            alive: () => !game.pendingDestroy && this.sys.settings.status < Phaser.Scenes.SHUTDOWN,
            rush: Start.rush,
        });
    }

    /** create()'s work, one step per piece that takes noticeable time. */
    buildSteps() {
        const W = this.scale.width;
        const H = this.scale.height;
        const prepared = Start.prepared;
        const steps = [];
        if (prepared) steps.push(() => { this.blitTexture(MAP_TEXTURE.key, prepared.map); });

        if (!prepared && !this.textures.exists('regions_paint')) {
            console.error('MISSING assets/regions_paint.png - nothing will be dimmed');
        }

        // Same guard, one step harsher: without regions_paint the map is merely
        // un-darkened, but without the keys below there is nothing to look at
        // at all — and this scene cannot notice that on its own, because
        // `add.image` with an unknown key still hands back an object (bound to
        // Phaser's `__MISSING` texture), so every object below is still built
        // and nothing throws. Recorded on the scene as well as logged:
        // WorldMapScene.svelte reads the same check after boot and turns a
        // second failure into a retry the player can see and press.
        const checkMissing = () => {
            this.missingTextures = missingTextures((key) => this.textures.exists(key));
            if (this.missingTextures.length) {
                console.error(
                    '[worldmap] required map textures missing after preload:',
                    this.missingTextures.join(', '),
                );
            }
        };
        if (prepared) steps.push(checkMissing); else checkMissing();

        // Heavy per-pixel processing (sea/land classification, darkening, the
        // per-region crops, the wave + sea-mask textures) depends only on the
        // static source art + fixed constants, never on the current viewport
        // — computed once (see buildStaticData() above the class) and reused
        // on every later boot of this scene, including every window-resize-
        // triggered reboot of the whole Phaser.Game (WorldMapScene.svelte's
        // ResizeObserver destroys + recreates the Game on a container-size
        // change). Only the per-viewport POSITION/SIZE below is still
        // computed fresh every boot, exactly as before.
        // A prepared map brings its result along (the worker made it).
        if (prepared) _staticCache = prepared.staticData;
        else if (!_staticCache && Start.staticData) _staticCache = Start.staticData;
        if (!_staticCache) _staticCache = buildStaticData({
            map: this.textures.get(MAP_TEXTURE.key).getSourceImage(),
            landMask: this.textures.exists('land_mask') ? this.textures.get('land_mask').getSourceImage() : null,
            regionsPaint: this.textures.exists('regions_paint') ? this.textures.get('regions_paint').getSourceImage() : null,
        });
        const cache = _staticCache;

        // --- map --------------------------------------------------------------
        this.mapW = cache.mapW;
        this.mapH = cache.mapH;

        const scale = Math.max(W / this.mapW, H / this.mapH);
        const dispW = this.mapW * scale;
        const dispH = this.mapH * scale;
        const left = W / 2 - dispW / 2;
        const top  = H / 2 - dispH / 2;

        steps.push(() => {
        this.map = this.add.image(W / 2, H / 2, MAP_TEXTURE.key).setOrigin(0.5).setDepth(0);
        this.map.setScale(scale);
        });

        // --- waves (depth 1) — blit the cached wave/sea-mask canvases into
        // fresh Phaser textures (one cheap drawImage each) instead of
        // regenerating their pixel data on every boot.
        steps.push(() => {
        this.blitTexture('wave_a', cache.waveACanvas);
        this.blitTexture('wave_b', cache.waveBCanvas);
        });
        steps.push(() => { this.blitTexture('sea_mask', cache.seaMaskCanvas); });

        // Two full-viewport SCREEN-blended tileSprites sharing one BitmapMask,
        // and a Phaser BitmapMask costs two extra full-canvas render-target
        // passes — ~6x the viewport in fill per frame. Always built: the
        // "Animated water" setting that could skip them was removed (see
        // settingsStore.ts).
        steps.push(() => {
        this.waveA = this.add.tileSprite(W / 2, H / 2, dispW, dispH, 'wave_a')
            .setDepth(1).setAlpha(0.75).setBlendMode(Phaser.BlendModes.SCREEN)
            .setTileScale(WAVE_TILE_A, WAVE_TILE_A);
        this.waveB = this.add.tileSprite(W / 2, H / 2, dispW, dispH, 'wave_b')
            .setDepth(1).setAlpha(0.55).setBlendMode(Phaser.BlendModes.SCREEN)
            .setTileScale(WAVE_TILE_B, WAVE_TILE_B);

        const maskSrc = this.make.image({ x: W / 2, y: H / 2, key: 'sea_mask', add: false }).setOrigin(0.5);
        maskSrc.setDisplaySize(dispW, dispH);
        const seaMask = new Phaser.Display.Masks.BitmapMask(this, maskSrc);
        this.waveA.setMask(seaMask);
        this.waveB.setMask(seaMask);
        });

        // --- location darkening (depth 3) — blit each cached per-region canvas.
        this.overlays = {};
        this.veils = {};
        this.hovered = {};
        // which islands light up under the pointer: the host's to say (WorldMapScene sets it at boot)
        this.lightOnHover = new Set();
        REGIONS.forEach((r) => steps.push(() => {
            const rc = cache.regionCanvases[r.id];
            if (!rc) return;
            const texKey = 'dark_' + r.id;
            this.blitTexture(texKey, rc.canvas);
            const img = this.add.image(
                left + (rc.bx0 / WORK_W) * dispW,
                top  + (rc.by0 / cache.workH) * dispH,
                texKey
            ).setOrigin(0, 0).setDepth(3);
            img.setDisplaySize((rc.sw / WORK_W) * dispW, (rc.sh / cache.workH) * dispH);
            this.overlays[r.id] = img;
            // the hover light, under the darkening (an island still dark is never lit)
            this.blitTexture('veil_' + r.id, rc.veil);
            this.veils[r.id] = this.add.image(img.x, img.y, 'veil_' + r.id).setOrigin(0, 0).setDepth(2)
                .setDisplaySize(img.displayWidth, img.displayHeight).setAlpha(0).setBlendMode(separateAddBlend(this));
        }));

        // Region plaques (name + click zone). Every plaque's TEXT is always
        // visible regardless of lock state — "coming soon" only means
        // anything if it's readable before the region ever unlocks, and
        // Arena's real name must show before its own level-10 gate opens
        // too (see applyLocked()/unlockRegion() below — lock state only
        // ever touches the darkening overlay now, never plaque visibility).
        // This is the ONLY click mechanism for entering a region — it
        // replaces the old separate "zone over the baked sign" loop, since
        // every region's plaque already carries its own hit zone at the same
        // spot (or better, for Nightfallen, which needed the more precise
        // hand-measured position).
        if (Start.freeCamera) steps.push(() => { this.buildVillagePlace(left, top, dispW, dispH); });

        // The map's own edge fades out where the camera can see past it (the
        // free camera only: mapControls.js lets the map be pulled over its edge).
        if (Start.freeCamera) steps.push(() => { this.buildEdgeFade(left, top, dispW, dispH); });

        steps.push(...this.plaqueSteps(dispW, dispH));
        steps.push(() => { this.buildIslandHits(cache, left, top, dispW, dispH); });

        // initial state: ALL locations locked (checkUnlocks() handles unlocking)
        steps.push(() => {
        this.locked = new Set(IDS);
        this.applyLocked();

        // --- camera + controls ---------------------------------------------------------
        this.baseZoom = 1;
        const cam = this.cameras.main;
        if (!Start.freeCamera) cam.setBounds(0, 0, W, H);          // the camera never leaves the map
        cam.setZoom(this.baseZoom);
        cam.centerOn(W / 2, H / 2);

        // A separate camera for text (the unlockRegion() "REGION UNLOCKED"
        // banner only). setScrollFactor(0) turns off scrolling, but zoom still
        // applies to the object — at zoom 1.7 the title would grow and drift
        // off centre. The UI camera never changes zoom.
        //
        // Region plaques render on mainCam like any other normal world
        // object (see buildPlaques()) — NOT on this camera. A manual
        // per-frame reprojection onto a static uiCam used to be tried here
        // instead, but scene.update() runs before the camera's own transform
        // is applied for that same frame, so anything computed there is
        // always one frame stale relative to what mainCam itself renders —
        // a structural lag no amount of correcter math can fix. Letting
        // Phaser's own native camera transform own the plaques' position/
        // scale (mainCam, scrollFactor 1, set once) removes that lag
        // entirely, since it then happens inside the same render pass as
        // the map itself, with no separate JS step to fall behind.
        this.uiCam = this.cameras.add(0, 0, W, H);
        this.uiCam.setScroll(0, 0);
        this.uiCam.ignore(this.children.list);
        });
        return steps;
    }

    /** `villageFrame`: the village's whole frame at its place on the map, in the world. Nothing is drawn. */
    buildVillagePlace(left, top, dispW, dispH) {
        const v = VILLAGE_PLACE;
        const w = v.w * dispW, h = w / v.aspect;
        this.villageFrame = { x: left + v.fx * dispW - w / 2, y: top + v.fy * dispH - h / 2, w, h };
    }

    /**
     * Erases a band along each of the map's four edges from the canvas, which
     * is transparent: past the edge the blurred copy behind it shows (the map
     * layer, MapLayer.svelte), and the map runs out into it instead of ending
     * in a line. Under the plaques, over everything else on the map.
     */
    buildEdgeFade(left, top, dispW, dispH) {
        const band = Math.round(dispH * EDGE_FADE);
        const size = 64;
        const tex = this.textures.createCanvas('edge_fade', size, 1);
        const ctx = tex.getContext('2d');
        const g = ctx.createLinearGradient(0, 0, size, 0);
        g.addColorStop(0, 'rgba(255,255,255,1)');
        g.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, size, 1);
        tex.refresh();
        const strip = (x, y, w, h, angle) => this.add.image(x, y, 'edge_fade').setOrigin(0, 0)
            .setDisplaySize(w, h).setAngle(angle).setDepth(4).setBlendMode(Phaser.BlendModes.ERASE);
        strip(left, top, band, dispH, 0);
        strip(left + dispW, top + dispH, band, dispH, 180);
        strip(left + dispW, top, band, dispW, 90);
        strip(left, top + dispH, band, dispW, 270);
    }

    /** Copies an already-rendered, cached plain <canvas> into a fresh Phaser
     *  CanvasTexture keyed `key` — a cheap blit, replacing the old pattern of
     *  redoing the underlying per-pixel math on every scene boot (see
     *  buildStaticData() above the class for where the source canvases come
     *  from). */
    blitTexture(key, sourceCanvas) {
        if (this.textures.exists(key)) this.textures.remove(key);
        // Decoded off the main thread (mapPreload.ts): no canvas in between, so
        // the one copy is the upload.
        if (typeof ImageBitmap !== 'undefined' && sourceCanvas instanceof ImageBitmap) return this.textures.addImage(key, sourceCanvas);
        const tex = this.textures.createCanvas(key, sourceCanvas.width, sourceCanvas.height);
        tex.getContext('2d').drawImage(sourceCanvas, 0, 0);
        tex.refresh();
        return tex;
    }

    update() {
        if (!this.waveA) return;
        // The layers move against each other (A up-left, B up-right) — their
        // interference creates the swelling and fading. No wandering needed.
        this.waveA.tilePositionX += WAVE_SPEED_A.x;
        this.waveA.tilePositionY += WAVE_SPEED_A.y;
        this.waveB.tilePositionX += WAVE_SPEED_B.x;
        this.waveB.tilePositionY += WAVE_SPEED_B.y;
    }

    applyLocked() {
        // Lock state drives the darkening overlay AND (statically, no tween
        // — see tweenColor() for the animated version used during the live
        // unlock cutscene) the plaque's own ink color: gold while locked,
        // black once unlocked. Covers boot time (all locked) and a
        // persisted-already-unlocked region (reads black immediately, no
        // animation needed, matching how the overlay itself already jumps
        // straight to alpha 0 for such a region).
        for (const id of IDS) {
            const img = this.overlays[id];
            if (img) img.setAlpha(this.locked.has(id) ? 1 : 0);
            const label = this.plaques && this.plaques[id] && this.plaques[id].label;
            if (label) label.setColor(this.locked.has(id) ? PLAQUE_COLOR_LOCKED : PLAQUE_COLOR_UNLOCKED);
        }
    }

    /**
     * One name label per region, rendered as a NORMAL mainCam world object
     * (scrollFactor 1, set once) — NOT reprojected manually every frame.
     *
     * An earlier round tried a static `uiCam` (never zooms/scrolls) plus a
     * per-frame manual reprojection in update(): recompute each label's
     * screen position/fontSize from the CURRENT camera zoom/scroll, every
     * tick, while unlockRegion()'s cutscene was running. That math was
     * eventually made correct (round-tripped against `cam.getWorldPoint()`),
     * but the architecture itself was still wrong: `scene.update()` runs
     * BEFORE the camera applies that frame's own zoom/scroll transform, so
     * anything computed there reads one-frame-stale camera state relative to
     * what mainCam itself renders THAT SAME FRAME for every other
     * camera-projected object (the map, the darkening overlays, the waves) —
     * a persistent one-frame lag/jitter no amount of correcter math can fix,
     * since the bug is in WHEN the JS runs, not what it computes.
     *
     * Fixed by removing the manual reprojection step entirely: labels are
     * children of `this.plaqueLayer`, a plain unscaled container parented to
     * the scene like any other object — mainCam transforms it (and every
     * label inside) automatically, inside the SAME render pass as the map,
     * with zero separate JS-side timing to fall behind. Position is set
     * ONCE, in world coordinates, using:
     *   x = map.x + (cx - map.originX) * map.displayWidth
     *   y = map.y + (cy - map.originY) * map.displayHeight
     * (equivalent to the old left+cx*dispW screen-space formula for this
     * map's own transform, but expressed directly off `this.map`'s own
     * properties, which is what actually matters here — it now needs no
     * separate camera-relative math at all, since mainCam's own transform
     * handles projecting these world coordinates to the screen every frame).
     * This position is only ever recomputed on a real window resize — which
     * already reruns create() (and this whole method) from scratch, since
     * WorldMapScene.svelte's own ResizeObserver destroys + recreates the
     * whole Phaser.Game on a container-size change — so no separate
     * resize-listener is needed inside this method either.
     *
     * Sharpness during zoom: rather than resizing fontSize every frame
     * (impossible now — there's no per-frame hook left, and re-rasterizing
     * a Text canvas every tick would be expensive besides), each label's
     * raster is created ONCE at the size it needs for the cutscene's PEAK
     * zoom (`PLAQUE_MAX_ZOOM`, shared with unlockRegion()'s own camMove()
     * call so the two can never drift apart), then shrunk on-screen via
     * `label.setScale(1 / PLAQUE_MAX_ZOOM)`. At rest (camera zoom 1) the
     * label displays at `1/PLAQUE_MAX_ZOOM` of its raster's native size — a
     * harmless downscale, never blurry. At the cutscene's peak zoom, the
     * combined effective scale is `label.scale(1/MAXZOOM) *
     * camera.zoom(MAXZOOM) === 1` — the raster displays at EXACTLY its own
     * native resolution, sharpest at precisely the moment the player is
     * looking at it closest.
     */
    plaqueSteps(dispW, dispH) {
        const first = () => {
        this.plaques = {};
        this.plaqueLayer = this.add.container(0, 0).setDepth(5);
        };
        // A normal world container on mainCam now — no ignore() call here;
        // mainCam's own transform (pan/zoom during unlockRegion()) applies
        // to it exactly like the map itself, with no separate reprojection
        // step to fall out of sync with.

        return [first, ...REGIONS.map((r) => () => {
            const pos = PLAQUE_POS[r.id];
            if (!pos) return;
            // World-space position, per the developer's own formula — set
            // ONCE, never touched again outside a real resize (which
            // rebuilds this whole scene from scratch anyway). Mathematically
            // identical to the old left+cx*dispW screen-space formula for
            // this map's actual origin(0.5)/scale transform, but derived
            // directly off `this.map`'s own properties, matching how the
            // map's own transform is expressed everywhere else in this file.
            const px = this.map.x + (pos.cx - this.map.originX) * this.map.displayWidth;
            const py = this.map.y + (pos.cy - this.map.originY) * this.map.displayHeight;

            // Real names render ALL-CAPS (baked-sign look); the placeholder
            // stays literal lowercase "coming soon" so it reads as an obvious
            // stand-in, never confused for a real title. This is the ONLY
            // thing that varies by region beyond the plaque's own literal
            // fontPx — every label below shares the exact same fontFamily/
            // fontStyle/shadow/padding CODE, no per-region font branching.
            const text = PLAQUE_TEXT[r.id] || PLACEHOLDER_TEXT;
            // fontPx is chosen in the map's NATIVE resolution (see
            // PLAQUE_POS's own comment) — converted to the RASTER size
            // needed at the cutscene's PEAK zoom (see this method's own doc
            // comment for the setScale(1/PLAQUE_MAX_ZOOM) sharpness trick),
            // by how wide the map is drawn against its NATIVE width - not by
            // create()'s `scale`, which is relative to whichever file was
            // loaded (mapAssets.ts serves 2048 and 4096 wide copies).
            const fontPx = pos.fontPx * (dispW / MAP_NATIVE.w) * PLAQUE_MAX_ZOOM;

            // Symmetric padding — the glow below is CENTERED (offsetX/Y=0),
            // so unlike a directional drop shadow it can bleed evenly in
            // every direction, and needs room on all 4 sides, not just
            // bottom (descenders) as before. Computed off the RASTER fontPx
            // (already scaled up for PLAQUE_MAX_ZOOM) — the shadow is baked
            // into the same canvas bitmap the text itself is, so it shrinks
            // right along with everything else once setScale() is applied.
            const glowBlur = fontPx * 0.18;
            const padding = {
                left: glowBlur, right: glowBlur,
                top: fontPx * 0.12 + glowBlur, bottom: fontPx * 0.22 + glowBlur,
            };

            const label = this.add.text(px, py, text, {
                fontFamily: 'Cinzel, Georgia, serif',
                fontStyle: '900',
                fontSize: `${fontPx}px`,
                color: PLAQUE_COLOR_LOCKED, // safe initial default — applyLocked() runs right
                                            // after in create() and corrects this per the
                                            // region's REAL lock state.
                // A soft, CENTERED light glow (offsetX/Y=0, so it's a halo,
                // not a directional drop shadow) — keeps the locked gold ink
                // legible against dark parchment without reading as a
                // duplicated outline once the ink turns black. No stroke/
                // outline (that read as doubled/embossed in earlier rounds).
                shadow: { offsetX: 0, offsetY: 0, color: PLAQUE_GLOW_COLOR, blur: glowBlur, fill: true },
                padding,
                resolution: PLAQUE_TEXT_RESOLUTION,
            }).setOrigin(0.5).setScale(1 / PLAQUE_MAX_ZOOM);

            this.plaqueLayer.add(label);

            // Highlight ONLY on hover/click — no ambient shimmer. Applied to
            // the label itself (there's no separate frame/patch object to
            // glow anymore — the plaque art is baked and untouched).
            let glow = null;
            if (label.preFX) {
                glow = label.preFX.addGlow(0xffe096, 0, 0, false, 0.3, 10);
                glow.outerStrength = 0;
            }
            const setGlow = (strength, duration) => {
                if (!glow) return;
                this.tweens.add({ targets: glow, outerStrength: strength, duration });
            };

            // Hit zone a little larger than the plaque box, so it also
            // covers the visible baked frame around it (not measured
            // precisely — a generous multiplier is fine here since a bigger
            // click target is only ever a usability win). Same px/py world
            // position as the label above (one source, so the two can never
            // drift apart) — zones don't render, so camera-filter/scale
            // concerns above don't apply to it.
            const dispBoxW = pos.w * dispW;
            const dispBoxH = pos.h * dispH;
            const hit = this.add.zone(px, py, dispBoxW * 1.3, dispBoxH * 1.8)
                .setOrigin(0.5).setDepth(200).setInteractive({ useHandCursor: true });
            hit.on('pointerover', () => { setGlow(2.5, 150); this.setHover(r.id, 'plaque', true); });
            hit.on('pointerout', () => { setGlow(0, 150); this.setHover(r.id, 'plaque', false); });
            hit.on('pointerdown', () => setGlow(5, 80));
            hit.on('pointerup', () => {
                setGlow(2.5, 120); // back to the hover level, cursor is still over it
                if (this.pressWasDrag?.()) return;
                if (this.locked.has(r.id)) {
                    this.events.emit('region:locked', r.id);
                    return;
                }
                void this.enterRegion(r.id);
            });

            this.plaques[r.id] = { label, hit, glow, setGlow };
        })];
    }

    /**
     * The whole island is the button, not only its plaque (the developer,
     * 2026-10-19). One zone per region over the region's bounds, answering a
     * press only on that region's own LAND (landOwner, the same ownership the
     * darkening is cut from) - the sea between islands and a neighbour's
     * shore are nobody's press. Under the plaque's own zone (depth 200), which
     * keeps its locked answer; an island that is still locked takes no press
     * and shows no hand, so only its plaque says "locked".
     */
    buildIslandHits(cache, left, top, dispW, dispH) {
        this.islandHits = {};
        REGIONS.forEach((r, ri) => {
            const rc = cache.regionCanvases[r.id];
            if (!rc || !cache.landOwner) return;
            const x = left + (rc.bx0 / WORK_W) * dispW;
            const y = top + (rc.by0 / cache.workH) * dispH;
            const w = (rc.sw / WORK_W) * dispW;
            const h = (rc.sh / cache.workH) * dispH;
            const zone = this.add.zone(x, y, w, h).setOrigin(0, 0).setDepth(150);
            zone.setInteractive({
                hitArea: new Phaser.Geom.Rectangle(0, 0, w, h),
                hitAreaCallback: (area, lx, ly) => {
                    if (lx < 0 || ly < 0 || lx >= w || ly >= h || this.locked.has(r.id)) return false;
                    const gx = Math.min(WORK_W - 1, rc.bx0 + Math.floor((lx / w) * rc.sw));
                    const gy = Math.min(cache.workH - 1, rc.by0 + Math.floor((ly / h) * rc.sh));
                    return cache.landOwner[gy * WORK_W + gx] === ri + 1;
                },
                useHandCursor: true,
            });
            const glow = (strength, duration) => this.plaques?.[r.id]?.setGlow?.(strength, duration);
            zone.on('pointerover', () => { glow(2.5, 150); this.setHover(r.id, 'island', true); });
            zone.on('pointerout', () => { glow(0, 150); this.setHover(r.id, 'island', false); });
            zone.on('pointerdown', () => glow(5, 80));
            zone.on('pointerup', () => { glow(2.5, 120); if (this.pressWasDrag?.()) return; void this.enterRegion(r.id); });
            this.islandHits[r.id] = zone;
        });
    }

    /**
     * An open region was pressed. A region the host opens a screen of its own
     * for (`flyInto`, set by WorldMapScene.svelte) is flown to first - the
     * camera closes in on the island, "the player flies there" - and only then
     * handed on, so `region:enter` still marks the moment the host opens it.
     */
    /**
     * The pointer came onto (or left) a region's plaque or its island - `src`
     * says which, since the two overlap and moving from one to the other must
     * not read as leaving. An open island the host named in `lightOnHover` is lit; either way the host hears
     * `region:hover` / `region:hout` with the id (WorldMapScene's hover card).
     */
    setHover(id, src, on) {
        const h = this.hovered[id] || (this.hovered[id] = new Set());
        const was = h.size > 0;
        if (on) h.add(src); else h.delete(src);
        const is = h.size > 0;
        if (was === is) return;
        const veil = this.veils && this.veils[id];
        if (veil) {
            this.tweens.killTweensOf(veil);
            this.tweens.add({ targets: veil, alpha: is && !this.locked.has(id) && this.lightOnHover.has(id) ? HOVER_ALPHA : 0, duration: is ? 160 : 220 });
        }
        this.events.emit(is ? 'region:hover' : 'region:hout', id);
    }

    /** Nothing is under the pointer any more (a press flew in, the host covered the map): every light out, the card gone. */
    clearHover() {
        for (const id of Object.keys(this.hovered || {})) {
            if (!this.hovered[id].size) continue;
            this.hovered[id].clear();
            const veil = this.veils && this.veils[id];
            if (veil) { this.tweens.killTweensOf(veil); veil.setAlpha(0); }
            // the press's own glow would stay on the plaque: no release comes under a flight
            const plaque = this.plaques && this.plaques[id];
            if (plaque && plaque.glow) { this.tweens.killTweensOf(plaque.glow); plaque.glow.outerStrength = 0; }
            this.events.emit('region:hout', id);
        }
    }

    async enterRegion(id) {
        if (this._busy) return;
        this.clearHover();
        if (this.flyInto && this.flyInto.has(id)) {
            // A screen drawn over this very picture (`closeUps`) is built first, in the
            // frames before the camera starts, not on top of the move. `landing` is the
            // move, for the host to show that screen when it ends.
            if (this.closeUpView(id)) {
                const landing = this.flyTo(id).finally(() => { if (this.landing === landing) this.landing = null; });
                this.landing = landing;
                this.events.emit('region:enter', id);
                return landing;
            }
            await this.flyTo(id);
        }
        this.events.emit('region:enter', id);
    }

    /** The camera a region's close-up screen is drawn over (isleFrame.ts), or null: a region the host named in `closeUps` alone. */
    closeUpView(id) {
        const focus = this.closeUps && this.closeUps[id];
        if (focus === undefined || !this.map) return null;
        const W = this.scale.width, H = this.scale.height, m = this.map;
        const box = { x: m.x - m.displayWidth / 2, y: m.y - m.displayHeight / 2, w: m.displayWidth, h: m.displayHeight };
        return isleView(isleBoxFrame(W, H, focus), box, W, H);
    }

    /** The close-up at once, with no move: a screen already open over a game that has just come up. */
    holdCloseUp(id) {
        const v = this.closeUpView(id);
        if (!v || this._busy) return;
        this.cameras.main.setZoom(v.zoom);
        this.cameras.main.centerOn(v.x, v.y);
    }

    /** The camera's close-up on a region: its land's bounds, framed with a margin, never past MAP_MAX_ZOOM. */
    flyTarget(id) {
        const W = this.scale.width, H = this.scale.height;
        const ov = this.overlays && this.overlays[id];
        if (!ov) {
            const r = REGIONS.find((x) => x.id === id);
            return { x: (r ? r.cx : 0.5) * W, y: (r ? r.cy : 0.5) * H, zoom: Math.min(MAP_MAX_ZOOM, 1.5) };
        }
        // In the village a region's screen stands in the map's rectangle, left of its menu; the Arena's on the whole window.
        const area = Start.freeCamera && id !== 'arena' ? regionFree(W, H) : { cx: W / 2, cy: H / 2, w: W, h: H };
        const zoom = Math.max(1, Math.min(MAP_MAX_ZOOM, (area.w * FLY_FILL) / ov.displayWidth, (area.h * FLY_FILL) / ov.displayHeight));
        return { x: ov.x + ov.displayWidth / 2 - (area.cx - W / 2) / zoom, y: ov.y + ov.displayHeight / 2 - (area.cy - H / 2) / zoom, zoom };
    }

    /** Fly in on `id` (eased, FLY_MS). Input is off for the flight; the camera stays close in until flyHome(). */
    async flyTo(id) {
        if (this._busy) return;
        this._busy = true;
        this.input.enabled = false;
        try {
            const t = this.closeUpView(id) ?? this.flyTarget(id);
            await this.raceTimeout(this.camGo(t, FLY_MS), FLY_MS + 1500);
            // a move a stalled frame cut short still ends exactly on its screen
            if (this._stopGlide) { this._stopGlide(); this.cameras.main.setZoom(t.zoom); this.cameras.main.centerOn(t.x, t.y); }
        } finally {
            this.input.enabled = true;
            this._busy = false;
        }
    }

    /** Back out to the whole map (the region's screen closed): the same flight in reverse, then exactly at rest. */
    async flyHome() {
        // a press against the flight in: its move ends first
        if (this.landing) await this.landing;
        const cam = this.cameras.main;
        const home = this.home();
        if (this._busy || cam.zoom === home.zoom) return;
        this._busy = true;
        this.input.enabled = false;
        try {
            await this.raceTimeout(this.camGo(home, FLY_HOME_MS), FLY_HOME_MS + 1500);
        } finally {
            // as the reveal's own finally: a flight cut short by a stalled
            // frame must not leave the effects pulling the camera after it
            this._stopGlide?.();
            cam.panEffect.reset();
            cam.zoomEffect.reset();
            cam.setZoom(home.zoom);
            cam.centerOn(home.x, home.y);
            this.input.enabled = true;
            this._busy = false;
        }
    }

    /** Where the camera rests: the view the player left it at (mapControls.js), else the whole map. */
    home() {
        return this.restView || { x: this.scale.width / 2, y: this.scale.height / 2, zoom: this.baseZoom };
    }

    // -------------------------------------------------------------- odemykani

    /**
     * Evaluates UNLOCK_RULES against the given context and unlocks every rule
     * that now passes (while its location is still locked) — with an animation
     * (see unlockRegion). The context comes from the host app (Adventure.svelte);
     * this scene itself knows nothing about the player's level or dungeon wins.
     * Returns the ids actually unlocked by this call (the host may store them
     * in its save layer).
     */
    async checkUnlocks(ctx = {}) {
        const unlocked = [];
        for (const rule of UNLOCK_RULES) {
            if (this.locked.has(rule.id) && rule.check(ctx)) {
                await this.unlockRegion(rule.id);
                if (!this.locked.has(rule.id)) unlocked.push(rule.id);
            }
        }
        return unlocked;
    }

    async unlockRegion(id) {
        if (this._busy || !this.locked.has(id)) return;
        this._busy = true;
        this.input.enabled = false;
        // Plaques stay visible + in the right place for the WHOLE cutscene
        // with NO extra code here — they're now normal mainCam world objects
        // (see buildPlaques()), so the camera's own pan/zoom below carries
        // them along automatically, same as the map itself.

        const region = REGIONS.find(r => r.id === id);
        const W = this.scale.width, H = this.scale.height;

        // Just 4 things happen in this cutscene: camera pan+zoom onto the
        // location; the "REGION UNLOCKED" banner, shown the instant the
        // camera arrives at peak zoom; a synchronized reveal of the
        // darkening fade + the plaque's own gold->black color tween; and the
        // camera returning to rest. PLAQUE_MAX_ZOOM is the SAME constant
        // buildPlaques() uses for its sharpness trick, so the label's raster
        // is guaranteed sharp at exactly this peak zoom.
        try {
            await this.raceTimeout(this.camMove(region.cx * W, region.cy * H, PLAQUE_MAX_ZOOM, 800), 3000);

            // "REGION UNLOCKED" now appears the INSTANT the camera reaches
            // its peak zoom — before the darkening starts lifting off the
            // island (was: only after the darkening fade fully finished).
            const title = this.add.text(W / 2, H * 0.13, 'REGION UNLOCKED', {
                fontFamily: 'Georgia, serif', fontSize: '26px', color: '#ffe9a8',
            }).setOrigin(0.5).setDepth(1000).setAlpha(0)
              .setShadow(0, 3, '#000000', 8, true, true);

            const name = this.add.text(W / 2, H * 0.13 + 40, regionLabel(id), {
                fontFamily: 'Georgia, serif', fontSize: '42px', fontStyle: 'bold', color: '#ffffff',
            }).setOrigin(0.5).setDepth(1000).setAlpha(0)
              .setShadow(0, 4, '#000000', 10, true, true);

            this.cameras.main.ignore([title, name]);   // belongs to the UI camera only

            await this.raceTimeout(this.tweenTo([title, name], { alpha: 1 }, 420), 3000);

            // The darkening overlay AND the plaque's own ink color fade
            // TOGETHER, same duration — the label visibly settles from gold
            // to black at the exact moment the parchment beneath it
            // brightens, never a jump-cut. The plaque's own name label
            // itself is ALWAYS visible (see applyLocked()/buildPlaques()),
            // so it never disappears/reappears as part of this — only its
            // color changes (its position/size need no attention here at
            // all — see buildPlaques()'s doc comment).
            this.locked.delete(id);
            await this.raceTimeout(Promise.all([
                this.tweenTo([this.overlays[id]], { alpha: 0 }, 1000),
                this.tweenColor(this.plaques[id] && this.plaques[id].label, PLAQUE_COLOR_LOCKED, PLAQUE_COLOR_UNLOCKED, 1000),
            ]), 3000);

            await this.raceTimeout(this.wait(1300), 3000);
            await this.raceTimeout(this.tweenTo([title, name], { alpha: 0 }, 350), 3000);
            title.destroy(); name.destroy();

            await this.raceTimeout(this.camMove(this.home().x, this.home().y, this.home().zoom, 700), 3000);
        } finally {
            // Force the definitive end-state no matter HOW the animation
            // finished — a normal finish, or a raceTimeout bailing out
            // because the browser stalled a tween (e.g. a backgrounded tab
            // can suspend rAF-driven tweens indefinitely, which would
            // otherwise leave `_busy`/`input.enabled` stuck forever and make
            // the ENTIRE map — every region, not just this one — permanently
            // unclickable). This is idempotent with the normal-path code
            // above, so it's a no-op when nothing went wrong.
            this.locked.delete(id);
            if (this.overlays[id]) this.overlays[id].setAlpha(0);
            const label = this.plaques[id] && this.plaques[id].label;
            if (label) label.setColor(PLAQUE_COLOR_UNLOCKED);
            // The camera's own pan and zoom effects as well: a camMove() that
            // timed out above leaves them RUNNING (and the return camMove()
            // never started, since Phaser does not start a pan over a running
            // one), so over the next frames they pulled the camera back onto
            // the island and the map stayed zoomed in after a slow reveal
            // (found 2026-10-04 at ~4 fps). Not resetFX(): it leaves the zoom
            // effect alone.
            this.cameras.main.panEffect.reset();
            this.cameras.main.zoomEffect.reset();
            this.cameras.main.setZoom(this.home().zoom);
            this.cameras.main.centerOn(this.home().x, this.home().y);
            // No plaque-position snap needed here — labels are normal mainCam
            // world objects (see buildPlaques()), so resetting the camera's
            // own zoom/center above is all it takes for every plaque to
            // render at its correct rest position/scale on the very next
            // frame, exactly like the map itself.
            this.input.enabled = true;
            this._busy = false;
        }
    }

    /** Tweens a Text label's fill color from `fromHex` to `toHex` over
     *  `duration` ms — used to fade a plaque's ink from gold (locked) to
     *  black (unlocked) in lockstep with the darkening overlay's own alpha
     *  fade (see unlockRegion()), so the two happen together rather than as
     *  a jump-cut. Resolves immediately if `label` is missing (defensive —
     *  should never happen in practice). */
    tweenColor(label, fromHex, toHex, duration) {
        if (!label) return Promise.resolve();
        const from = Phaser.Display.Color.HexStringToColor(fromHex);
        const to = Phaser.Display.Color.HexStringToColor(toHex);
        return new Promise(resolve => {
            this.tweens.addCounter({
                from: 0, to: 100, duration,
                onUpdate: (tw) => {
                    const c = Phaser.Display.Color.Interpolate.ColorWithColor(from, to, 100, tw.getValue());
                    label.setColor(Phaser.Display.Color.RGBToString(c.r, c.g, c.b));
                },
                onComplete: resolve,
            });
        });
    }

    /** Resolves when `promise` settles OR after `ms`, whichever comes first
     *  — a plain setTimeout, not `this.time.delayedCall` (which is itself
     *  driven by the same rAF-based game loop that can stall a tween in the
     *  first place, so it would be no safety net at all). */
    raceTimeout(promise, ms) {
        return new Promise((resolve) => {
            const t = setTimeout(resolve, ms);
            const done = () => { clearTimeout(t); resolve(); };
            Promise.resolve(promise).then(done, done);
        });
    }

    camMove(x, y, zoom, duration) {
        const cam = this.cameras.main;
        return new Promise(resolve => {
            let done = 0;
            const tick = () => { if (++done === 2) resolve(); };
            cam.pan(x, y, duration, 'Sine.easeInOut', false, (c, p) => { if (p === 1) tick(); });
            cam.zoomTo(zoom, duration, 'Sine.easeInOut', false, (c, p) => { if (p === 1) tick(); });
        });
    }

    /** A flight of its own screen. The free camera moves as it does between the village and the map. */
    camGo(t, ms) {
        return Start.freeCamera ? this.camGlide(t, ms) : this.camMove(t.x, t.y, t.zoom, ms);
    }

    /**
     * One motion, on the game's own frames: log-zoom about the one point that keeps its
     * place on screen, on one ease-in-out (villageFly.js), so scale and position arrive
     * together.
     */
    camGlide(to, ms) {
        const cam = this.cameras.main, game = this.game;
        const from = { x: cam.scrollX + cam.width / 2, y: cam.scrollY + cam.height / 2, zoom: cam.zoom };
        const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
        const span = reduced ? 0 : ms;
        return new Promise((resolve) => {
            let t0 = 0, last = performance.now(), calmSince = last;
            const began = last;
            const stop = () => {
                game.events.off('prestep', step);
                game.events.off('destroy', stop);
                this._stopGlide = null;
                resolve();
            };
            const step = () => {
                if (!t0) {
                    const now = performance.now();
                    if (now - last > GLIDE_CALM_FRAME_MS) calmSince = now;
                    last = now;
                    if (now - calmSince < GLIDE_CALM_MS && now - began < GLIDE_CALM_CAP_MS) return;
                    t0 = game.loop.now;
                }
                const t = span > 0 ? Math.min(1, (game.loop.now - t0) / span) : 1;
                const v = t >= 1 ? to : cameraAt(from, to, easeInOut(t));
                cam.setZoom(v.zoom);
                cam.centerOn(v.x, v.y);
                if (t >= 1) stop();
            };
            this._stopGlide = stop;
            game.events.on('prestep', step);
            game.events.once('destroy', stop);
        });
    }

    tweenTo(targets, props, duration) {
        return new Promise(resolve => {
            this.tweens.add({ targets, ...props, duration, onComplete: resolve });
        });
    }

    wait(ms) {
        return new Promise(resolve => this.time.delayedCall(ms, resolve));
    }
}
