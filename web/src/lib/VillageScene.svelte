<script lang="ts">
  // Animated village (Phaser 3.88) — the developer's Phaser Editor "Start" scene
  // ported 1:1 (his code is the source of truth; re-pull = copy assets from
  // the original Phaser prototype's assets + mirror Start.js constants here;
  // the five full-picture masks go through tools/village_masks/make_masks.py):
  // three masked water tileSprites (MaskY ↓, MaskX ←, maskWaterfall ↓ faster,
  // alpha 0.35, tint 0xaaddff), a chimney SMOKE particle emitter anchored via
  // the smoke.png mask (findMaskAnchor + offsets), and a SPLASH emitter whose
  // drops are born from the white pixels of locationWaterfall.png (weighted
  // mask sampler — no clip mask, so no hard edge), and PORTAL FX — random
  // lightning bursts (Graphics bolts + additive sparkDot swarm) from the white
  // area of locationSummon.png. Delta-corrected scrolling.
  // Game integration on top: drifting clouds, the summon-platform hit zone
  // (baked into the art; tap → Summon), camera zoom/pan, the `inert` input
  // lock, and a no-WebGL static <img> fallback.
  import { VILLAGE_BG } from "./villageArt";
  import { villageGame, villageHold } from "./world/sharedMap";
  import { onMount } from "svelte";
  import { DEV_SCENES } from "./devScenes";
  import { SMOKE_FRAG } from "./smokeShader";
  import { separateAddBlend } from "./phaserBlend";
  import { setLoopMode } from "./villageLoop";
  import { registerTarget, phaserTarget, tutTarget } from "./tutorial/targets";
  import { MASK_SAMPLE_W, redRegion, summonEllipse, summonZoneFromMask, type Ellipse } from "./villageSummonZone";
  import { clampToEllipse, maskEllipse, pointInEllipse } from "./villageBolts";
  import { loaderFraction } from "./loadingRing";
  import { pcLayoutActive } from "./pcLayout";

  let {
    onSummon,
    onSacrifice,
    sacrificeUnlocked = false,
    onUpgrade,
    upgradeUnlocked = false,
    inert = false,
    covered = false,
    onReady,
    onProgress,
  }: {
    onSummon?: () => void;
    /** Opens the Sacrifice Hall. */
    onSacrifice?: () => void;
    /** Server-derived (account.playerLevel >= account.sacrificeUnlockLevel). */
    sacrificeUnlocked?: boolean;
    /** Opens the Upgrade building. */
    onUpgrade?: () => void;
    /** Server-derived (account.playerLevel >= account.upgradeUnlockLevel); the
     *  server refuses a roll below it anyway (upgrade.ts requireUpgradeUnlocked). */
    upgradeUnlocked?: boolean;
    /** A window is open over the village: no input, and the loop slows (see below). */
    inert?: boolean;
    /** The open screen hides the village completely (Adventure, Summon): sleep. */
    covered?: boolean;
    /**
     * The island is really on screen — the loop has run its first step, or
     * there is no WebGL and the static fallback is all there will ever be.
     *
     * Fires EXACTLY ONCE, and on both paths on purpose: whoever holds a
     * loading screen for this needs an answer even when the answer is "there
     * is no scene". Entering the game used to flip straight to the village the
     * moment the SERVER answered, which is ~1s before Phaser has drawn
     * anything — so a new account got the tutorial's first line over a
     * half-built island.
     */
    onReady?: () => void;
    /** The scene's own loader, 0..1, bytes in flight included (loadingRing.ts)
     *  - what the loading screen's ring fills with while the island loads. */
    onProgress?: (p: number) => void;
  } = $props();
  let readyFired = false;
  const fireReady = () => { if (!readyFired) { readyFired = true; onReady?.(); } };
  /**
   * Whether the Phaser village is running and has drawn, i.e. whether its own
   * platform zone exists. While it does not - no WebGL at all, or a reboot
   * after a lost context, which under load can take long or never finish -
   * the static picture shows the platform and nothing can press it, so a DOM
   * stand-in does (villageSummonZone.ts says why, and where it is).
   */
  let sceneLive = $state(false);
  /** The platform's ellipse as fractions of the picture, read from its mask. */
  let standInZone = $state<Ellipse | null>(null);
  /** The static picture's own aspect, once it has loaded (2560x1428, not 16:9). */
  let pictureAspect = $state(16 / 9);
  // The two summon masks (the click zone, where the portal's lightning
  // strikes), re-drawn with the platform (2026-10-10): bump on a new export,
  // they are overwritten at the same filenames.
  const SUMMON_MASK_V = "?v=3";
  onMount(() => {
    let live = true;
    void summonZoneFromMask("/village/summonMask.png" + SUMMON_MASK_V).then((z) => { if (live) standInZone = z; });
    return () => { live = false; };
  });
  let container = $state<HTMLDivElement | null>(null);
  let gameRef = $state<{ input?: { enabled: boolean }; destroy: (b: boolean) => void } | null>(null);
  // Set on the game's first step, i.e. once its loop is really running.
  let booted = $state(false);
  // Below 560px every window's backdrop is opaque (their own CSS), so the
  // village under a window is not visible there either.
  let narrow = $state(false);

  // ── tunable consts (mirror the developer's Start.js statics) ──
  // ── SACRIFICE HALL ───────────────────────────────────────────────────────
  // Position is a FRACTION of the map, not a mask: unlike the summon platform
  // (whose hit area is read from the developer's own summonMask.png), this
  // building has no art baked into background.jpg and therefore no mask to
  // read. Picked on the open grass in the island's lower-left field — clear of
  // the house, the statue, the summon platform and the river.
  //
  // The picture: web/public/buildings/sacrifice.png, a domed dark-stone temple
  // generated with Leonardo the Upgrade forge's way (Kino XL, transparent, no
  // input image; one of twenty variants) until 2026-10-28, the icon pack's
  // own temple since (approved by the developer). It is placed exactly as the
  // Upgrade picture is (feet at the footprint's centre). `art` makes it LOOK
  // the forge's size (the developer: "the same size as Upgrade"): the Leonardo
  // temple was 417 px wide of its 512 and drawn at 155; the pack's is 408, so
  // 155 x 417/408 = 158 keeps the hall on screen as wide as it was. Without
  // the picture (a failed load) the plinth + altar + rune slab are drawn in
  // code, as before.
  // Placement was SOLVED, not eyeballed: a live sweep of fx 0.30-0.70 x
  // fy 0.54-0.80 was run at four viewports (840x500, 1400x620, 900x800 and
  // 440x820 portrait), each candidate projected to page coordinates through
  // the camera and rejected if it came within 40px of .chatbox / .bottom /
  // .left / .right / .tl. 116 spots are clear in all four; this is the one
  // nearest the island's lower-middle grass. (0.36, 0.66) sat 37px from the
  // chat panel and (0.44, 0.70) landed INSIDE it once portrait moves the chat
  // down-left — both rejected by that sweep.
  const SACRIFICE = { fx: 0.52, fy: 0.70, w: 132, h: 96, art: 158 };
  const SACRIFICE_ART = "/buildings/sacrifice.png?v=3";
  // Both pictures are SEATED on the island by tools/village_buildings/seat.py
  // (2026-10-12; the pack's two, 2026-10-28, are drawn at the island's camera
  // and need neither the squash nor the rim fade): each with a contact shadow - its own
  // picture, the same square as the building, drawn under it with the
  // building's own placement so it never joins the click target.
  const SACRIFICE_SHADOW = "/buildings/sacrifice_shadow.png?v=2";
  // ── UPGRADE ──────────────────────────────────────────────────────────────
  // On the open grass of the island's right field, right of the river - the
  // one big field the summon platform, the house and the Sacrifice Hall leave.
  // Measured in real Chrome on the Sacrifice Hall's four viewports (its hit
  // zone projected through the camera against .chatbox / .bottom / .left /
  // .right / .tl / .res): 219px from the HUD at 1920x1080 and 143px at
  // 1400x620; at 900x800 the right rail covers its right edge (the rail is
  // 63px wide, the building 160px there); at 440x820 it is off to the right,
  // reached by panning. A sweep of the whole island found no grass that
  // clears all four - the Sacrifice Hall's own spot meets the chat at 440x820.
  // The picture: web/public/buildings/upgrade.png, generated with Leonardo
  // (Kino XL, transparent, no input image; one of twenty variants) until 2026-10-28, the icon pack's own forge since
  // (approved by the developer). `art` is the picture's size in design px;
  // its feet sit at the footprint's centre. The Leonardo forge was 367 px
  // wide of its 512 without its grass patch and drawn at 176; the pack's
  // stands on a stone slab, 403 px wide, so 176 x 367/403 = 160 keeps the
  // forge as wide on screen as it was. Bump the ?v= on a new picture.
  const UPGRADE = { fx: 0.76, fy: 0.50, w: 120, h: 104, art: 160 };
  const UPGRADE_ART = "/buildings/upgrade.png?v=3";
  const UPGRADE_SHADOW = "/buildings/upgrade_shadow.png?v=2";

  const SPEED_Y = 0.3;
  const SPEED_X = 0.3;
  const SPEED_FALL = 0.6;
  const SMOKE_OFFSET_X = 10;
  const SMOKE_OFFSET_Y = 12;
  // The manual tweak on top of the mask-derived summon hit area lives in
  // villageSummonZone.ts, shared with the DOM stand-in below.
  // === PORTAL / SUMMON FX (developer's Start.js statics, 1:1) ===
  const SUMMON_FX_OFFSET_X = 0; // manual nudge of the FX vs the locationSummon mask
  const SUMMON_FX_OFFSET_Y = 0;
  // RE-TUNED FOR THE NEW DECK (2026-10-12). The numbers below were the old
  // platform's: bolts reached 55 design px from a point of the mask, so on the
  // round deck baked into village.jpg (2026-10-11) they flew over its steps,
  // past its pillars and onto the grass. The developer: a bigger area the bolts
  // come from, a shorter reach, a bit more intensity. So a strike now starts
  // anywhere on the whole deck (the mask's ellipse grown by SUMMON_AREA - the
  // painted ellipse covers ~85% of the deck's lit disc), runs a short way, its
  // vertical flattened to the deck's iso tilt, and never ends past the deck's
  // rim (SUMMON_RIM x the mask's ellipse).
  const SUMMON_MIN_DELAY = 1600; // min pause between bursts (ms)
  const SUMMON_MAX_DELAY = 4000;
  const SUMMON_RADIUS = 34; // how far bolts reach from where they start (design px)
  const SUMMON_AREA = 1.15; // the strike area: the mask's ellipse x this
  const SUMMON_RIM = 1.06; // no bolt ends outside the mask's ellipse x this
  const SUMMON_BOLTS_MIN = 3;
  const SUMMON_BOLTS_MAX = 4;
  const SUMMON_SPARK_SCALE = 0.1;
  const SUMMON_JITTER = true; // each burst strikes a different point of the mask
  const SUMMON_MULTI_CHANCE = 0.4; // chance one trigger strikes several spots
  const SUMMON_MULTI_MIN = 2;
  const SUMMON_MULTI_MAX = 4;
  const SUMMON_COLORS = [0xffffff, 0xcf7bff, 0x9b5cff, 0xe0b3ff];
  // bump when the developer re-exports the masks (same filenames, new content)
  const MASK_V = "?v=3";
  // Default = the most distant view (whole island); max zoom-in trimmed.
  const ZOOM = { start: 1.0, min: 1.0, max: 1.7 };

  onMount(() => {
    let game: { input?: { enabled: boolean }; destroy: (b: boolean) => void } | null = null;
    // The village left while its scene was still on the way (2026-10-06): the
    // boot waits for Phaser to load, and a game made after the cleanup below
    // has run is a game nothing destroys - it kept running off the page with
    // its own WebGL context, one more every time the village was left too
    // soon (back from a fight, straight on to Adventure), until the browser
    // ran out of contexts and the game froze. Checked before every boot.
    let gone = false;
    (async () => {
      const probe = document.createElement("canvas");
      const gl = (probe.getContext("webgl") || probe.getContext("experimental-webgl")) as WebGLRenderingContext | null;
      if (!gl || !container) {
        console.warn("[village] no WebGL context — showing the static fallback image");
        fireReady(); // the fallback <img> IS the village here — nobody may wait on a scene
        return;
      }
      // free the probe context right away (leaked probes can exhaust the
      // browser's WebGL context limit across HMR remounts → silent fallback)
      gl.getExtension("WEBGL_lose_context")?.loseContext();
      const Phaser = (await import("phaser")).default;
      if (gone || !container) return;
      console.info("[village] phaser loaded, booting scene");
      // Supersampled render target: the scene is laid out in a 1280×720 design
      // space ×SS. A bigger canvas = the camera zoom (up to ~2×) still has real
      // pixels to show instead of stretching a 720p buffer over the screen.
      // FIXED at 2 — what the removed Quality setting's HIGH was, and the
      // value every px number in the water/splash/smoke code below is tuned
      // at (see settingsStore.ts for why there is no setting). If a perf lever
      // is ever needed again, this is the biggest one in the app: every layer
      // below (3 masked water tileSprites, 2 emitters, the bg) is
      // fragment-bound, so SS=1 is 4x less work than SS=2.
      const SS = 2;
      const W = 1280 * SS, H = 720 * SS;

      class Village extends Phaser.Scene {
        world: any; clouds: any[] = [];
        waterY: any; waterX: any; waterFall: any;
        sparks: any; summonSample: (() => { x: number; y: number }) | null = null;
        /** The deck's ellipse, read from locationSummon.png (findMaskEllipse). */
        summonDeck: { cx: number; cy: number; rx: number; ry: number } | null = null;
        summonPos: { x: number; y: number } = { x: 0, y: 0 };
        summonTimer: any = null;
        sacrificeBox: any = null;
        sacrificeZone: any = null;
        upgradeBox: any = null;
        upgradeZone: any = null;
        ADD: any;
        constructor() { super("Start"); }
        preload() {
          const report = () => onProgress?.(loaderFraction(this.load));
          // Reaching preload at all means the engine has arrived: say so at
          // once, before the first file reports anything.
          onProgress?.(0);
          this.load.on("fileprogress", report);
          this.load.on("progress", report);
          this.load.image("background", VILLAGE_BG);
          this.load.image("water", "/village/waterflow.png");
          this.load.image("splash", "/village/waterdrop.png");
          // masks re-exported for the new art → MASK_V cache-busts old copies
          this.load.image("maskY", "/village/MaskY.png" + MASK_V);
          this.load.image("maskX", "/village/MaskX.png" + MASK_V);
          this.load.image("maskWaterfall", "/village/maskWaterfall.png" + MASK_V);
          this.load.image("locationWaterfall", "/village/locationWaterfall.png" + MASK_V);
          this.load.image("maskSmoke", "/village/smoke.png"); // only to locate the chimney
          this.load.image("smokeEffect", "/village/smokeefekt.png"); // smoke texture
          this.load.image("maskSummon", "/village/summonMask.png" + SUMMON_MASK_V); // red blob = the platform hit area
          this.load.image("cloud", "/village/cloudusethis.png");
          this.load.image("upgradeBuilding", UPGRADE_ART);
          this.load.image("sacrificeBuilding", SACRIFICE_ART);
          this.load.image("upgradeShadow", UPGRADE_SHADOW);
          this.load.image("sacrificeShadow", SACRIFICE_SHADOW);
          // === PORTAL FX ===
          this.load.image("locationSummon", "/village/locationSummon.png" + SUMMON_MASK_V); // white mask = where the portal is
          this.load.image("sparkDot", "/village/sparkDot.png"); // glowing dot / flash
          // (sparkBolt.png is in his preload but unused — bolts are drawn via Graphics)
        }
        create() {
          console.info("[village] scene created — canvas", this.scale.gameSize.width, "×", this.scale.gameSize.height);
          /**
           * The village is "ready" at the first frame that HAS a village in it.
           *
           * This used to hang off the game's first `poststep`, registered at
           * boot — but the loop starts stepping while `preload` is still
           * fetching fourteen textures, so that step happens before `create`
           * has drawn anything. Whoever waited on it (App's loading cover, and
           * the tutorial gated behind it) was released onto a half-built island
           * that then assembled under the player: reported live twice, and the
           * second report is what found this.
           *
           * `create` runs to completion before the next render, so the first
           * `postrender` from here is a frame with the island actually in it.
           */
          this.game.events.once("postrender", () => { sceneLive = true; fireReady(); });
          // First, before any additive draw below. See phaserBlend.js.
          this.ADD = separateAddBlend(this);

          // warm-up: compile BattlePrep's SmokeBg shader here, off-screen, so its
          // GLSL source is already in the GPU driver's shader cache by the time the
          // player opens a battle-prep screen — SmokeBg boots a SEPARATE Phaser.Game
          // (its own WebGL context), so this can't skip that context's own compile,
          // but an identical source recompiles near-instantly once the driver has
          // already cached the compiled program from this warm-up.
          const warm = new Phaser.Display.BaseShader("smoke", SMOKE_FRAG);
          this.add.shader(warm, -9999, -9999, 8, 8);

          // === container = zoom-ready (bg + water + fx) ===
          this.world = this.add.container(0, 0);

          const bg = this.add.image(0, 0, "background").setOrigin(0, 0);
          bg.setDisplaySize(W, H);
          this.world.add(bg);

          // water layer clipped by a bitmap mask (developer's makeWater, 1:1)
          const makeWater = (maskKey: string) => {
            const water = this.add.tileSprite(0, 0, W, H, "water")
              .setOrigin(0, 0)
              .setAlpha(0.35)
              .setBlendMode(Phaser.BlendModes.SCREEN)
              .setTileScale(0.7 * SS, 0.7 * SS) // ×SS keeps the streak size (and scroll speed) visually identical
              .setTint(0xaaddff);
            water.setMask(this.makeMask(maskKey, W, H));
            this.world.add(water);
            return water;
          };
          // Each of these is a BitmapMask'd full-canvas tileSprite, and a
          // Phaser BitmapMask costs TWO extra full-canvas render-target
          // passes plus a composite — ~33 Mpx/frame between the three, about
          // 80% of this scene's entire per-frame fill.
          this.waterY = makeWater("maskY"); // vertical run
          this.waterX = makeWater("maskX"); // horizontal run
          this.waterFall = makeWater("maskWaterfall"); // the waterfall

          // === SMOKE — chimney located from the smoke.png mask ===
          const smokeAnchor = this.findMaskAnchor("maskSmoke", W, H);
          smokeAnchor.x += SMOKE_OFFSET_X * SS;
          smokeAnchor.y += SMOKE_OFFSET_Y * SS;
          // pixel-unit params ×SS so the smoke looks identical on the supersampled canvas
          const smoke = this.add.particles(0, 0, "smokeEffect", {
            x: smokeAnchor.x, y: smokeAnchor.y,
            lifespan: 3800,
            speedY: { min: -45 * SS, max: -18 * SS },
            speedX: { min: -14 * SS, max: 14 * SS },
            accelerationX: { min: -6 * SS, max: 6 * SS },
            scale: { start: 0.4 * SS, end: 1.2 * SS },
            alpha: {
              onEmit: () => 0,
              onUpdate: (_p: any, _k: any, t: number) =>
                t < 0.18 ? (t / 0.18) * 0.85 : 0.85 * (1 - (t - 0.18) / 0.82),
            },
            rotate: { min: -180, max: 180 },
            tint: 0x777777,
            frequency: 130,
            quantity: 1,
            emitZone: { type: "random", source: new Phaser.Geom.Rectangle(-6 * SS, -10 * SS, 12 * SS, 6 * SS) },
          });
          this.world.add(smoke);

          // === SPLASH — drops born from the white area of locationWaterfall.png
          // (weighted sampler; NO clip mask, so no hard cut edge) ===
          const samplePoint = this.createMaskSampler("locationWaterfall", W, H);
          const splash = this.add.particles(0, 0, "splash", {
            lifespan: { min: 400, max: 400 },
            speedX: { min: -20 * SS, max: 20 * SS },
            gravityY: 120 * SS,
            scale: { start: 1.1 * SS, end: 0, random: true },
            alpha: { start: 0.6, end: 0, ease: "cubic.in" },
            blendMode: "SCREEN",
            tint: 0xf4fbff,
            // ⚠ 1, exactly as in the developer's own Phaser Editor scene this
            // was ported from — DO NOT "optimise" this. frequency is
            // MILLISECONDS between emissions, so 1 means Phaser's flow loop
            // emits ~16 drops per 16ms frame (~400 alive at once): that dense
            // spray IS the waterfall's look. A previous pass raised it to 16
            // (~1 per frame) purely to save fill rate, and the waterfall
            // visibly fell apart — the developer spotted it immediately.
            frequency: 1,
            quantity: 1,
            emitZone: {
              type: "random",
              source: {
                getRandomPoint: (p: any) => {
                  const q = samplePoint();
                  p.x = q.x + (Math.random() - 0.5) * 6 * SS;
                  p.y = q.y + (Math.random() - 0.5) * 2 * SS;
                },
              } as any,
            },
          });
          this.world.add(splash);

          // === PORTAL — occasional lightning bursts + sparks (developer's, 1:1) ===
          this.setupSummon(W, H);

          // summon platform hit zone — position + size read from the developer's
          // summonMask.png (red blob over the platform), not hand-tuned numbers
          const sm = this.findRedRegion("maskSummon", W, H);
          const { cx, cy, rx, ry } = summonEllipse(sm, SS);
          // hover feedback: a soft pulsing golden GLOW over the platform
          // (runtime radial-gradient texture, additive blend — no hard edges)
          if (!this.textures.exists("summonGlow")) {
            const gc = document.createElement("canvas");
            gc.width = 256; gc.height = 256;
            const gctx = gc.getContext("2d")!;
            const grad = gctx.createRadialGradient(128, 128, 10, 128, 128, 128);
            grad.addColorStop(0, "rgba(255,225,140,0.9)");
            grad.addColorStop(0.5, "rgba(255,200,90,0.35)");
            grad.addColorStop(1, "rgba(255,200,90,0)");
            gctx.fillStyle = grad;
            gctx.fillRect(0, 0, 256, 256);
            this.textures.addCanvas("summonGlow", gc);
          }
          const glow = this.add.image(cx, cy, "summonGlow")
            .setBlendMode(this.ADD)
            .setAlpha(0);
          const glowW = rx * 3.2, glowH = ry * 3.2; // flattened — matches the iso platform
          glow.setDisplaySize(glowW, glowH);
          this.world.add(glow);

          // The PC layout names the platform while it is hovered, as Upgrade
          // and the Sacrifice Hall name themselves (pcLayout.ts).
          const plateY = cy - ry * 1.5;
          const plate = this.add.text(cx, plateY, "SUMMON", {
            fontFamily: "Cinzel, Georgia, serif", fontStyle: "700",
            fontSize: `${Math.round(18 * SS)}px`, color: "#ffe9b0",
          }).setOrigin(0.5).setAlpha(0);
          plate.setShadow(0, 2 * SS, "#000000", 4 * SS, false, true);
          this.world.add(plate);

          const zone = this.add.zone(cx, cy, rx * 2, ry * 2);
          // One config object: as a third argument `{ useHandCursor }` was
          // Phaser's `dropZone` flag, and the platform never showed the
          // pointer cursor the other buildings show (found 2026-10-11).
          zone.setInteractive({
            hitArea: new Phaser.Geom.Ellipse(rx, ry, rx * 2, ry * 2),
            hitAreaCallback: Phaser.Geom.Ellipse.Contains,
            useHandCursor: true,
          } as any);
          zone.on("pointerover", () => {
            this.tweens.killTweensOf(glow);
            this.tweens.add({ targets: glow, alpha: 0.8, duration: 180 });
            // gentle breathing pulse while hovered
            this.tweens.add({
              targets: glow,
              displayWidth: glowW * 1.15, displayHeight: glowH * 1.15,
              duration: 700, yoyo: true, repeat: -1, ease: "sine.inOut",
            });
            if (pcLayoutActive()) {
              this.tweens.killTweensOf(plate);
              this.tweens.add({ targets: plate, alpha: 1, y: plateY - 8 * SS, duration: 200, ease: "cubic.out" });
            }
          });
          zone.on("pointerout", () => {
            this.tweens.killTweensOf(glow);
            this.tweens.add({ targets: glow, alpha: 0, duration: 250 });
            glow.setDisplaySize(glowW, glowH);
            this.tweens.killTweensOf(plate);
            this.tweens.add({ targets: plate, alpha: 0, y: plateY, duration: 200 });
          });
          zone.on("pointerup", (p: any) => { if (p.getDistance() < 10) onSummon?.(); });
          this.world.add(zone);
          // The tutorial points here (tutorial/targets.ts). The zone is
          // projected through the main camera every frame, so the pointer
          // follows a pan or a zoom.
          const offTarget = registerTarget(
            "village-summon",
            phaserTarget(this.game, () => this.cameras?.main, () => zone),
          );
          this.events.once(Phaser.Scenes.Events.SHUTDOWN, offTarget);
          this.events.once(Phaser.Scenes.Events.DESTROY, offTarget);

          // ── SACRIFICE HALL — a second building, same interaction as above ──
          this.buildSacrifice(W, H, SS);
          // ── UPGRADE — the third building, the same interaction again ──
          this.buildUpgrade(W, H, SS);

          // drifting clouds (kept from the game integration; px units ×SS)
          for (let i = 0; i < 4; i++) {
            const c = this.add.image(Phaser.Math.Between(0, W), Phaser.Math.Between(30 * SS, 210 * SS), "cloud")
              .setScale(Phaser.Math.FloatBetween(0.4, 0.8) * SS).setAlpha(0.8);
            c.setData("vx", Phaser.Math.FloatBetween(10, 24) * SS);
            this.world.add(c);
            this.clouds.push(c);
          }

          // zoom/pan via the CAMERA (Phaser-3 BitmapMask renders THROUGH the camera,
          // so mask + water stay locked to the river at any zoom/pan)
          const cam = this.cameras.main;
          cam.setBounds(0, 0, W, H);
          cam.setZoom(ZOOM.start);
          cam.centerOn(W * 0.5, H * 0.46);
          this.input.on("wheel", (_p: any, _o: any, _dx: number, dy: number) => {
            cam.setZoom(Phaser.Math.Clamp(cam.zoom - Math.sign(dy) * 0.15, ZOOM.min, ZOOM.max));
          });
          // drag-to-pan tracked from the press point (robust vs per-frame deltas)
          let drag: { x: number; y: number; sx: number; sy: number } | null = null;
          this.input.on("pointerdown", (p: any) => { drag = { x: p.x, y: p.y, sx: cam.scrollX, sy: cam.scrollY }; });
          this.input.on("pointerup", () => { drag = null; });
          this.input.on("pointermove", (p: any) => {
            if (!p.isDown || !drag) return;
            cam.scrollX = drag.sx - (p.x - drag.x) / cam.zoom;
            cam.scrollY = drag.sy - (p.y - drag.y) / cam.zoom;
          });

          // cleanup on scene shutdown (developer's, 1:1)
          this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
            if (this.summonTimer) this.summonTimer.remove(false);
          });
        }

        // ================== PORTAL (developer's Start.js, px units ×SS) ==================

        // prepare the portal (sampler for the shifting position), spark layer,
        // and schedule the first burst
        /**
         * The Sacrifice Hall building: its picture (see the SACRIFICE const),
         * wired like the summon platform - a hover glow, a click target and a
         * `pointerup` guarded by getDistance() so a drag-to-pan never counts
         * as a tap. With the picture the click target is the picture itself,
         * pixel-perfect: the temple's outline opens the hall and the grass
         * round it does not (a box round a dome and a diamond slab would take
         * a third of its area in grass). Without the picture (a failed load:
         * Phaser would still hand back an image, bound to __MISSING) the plinth + altar are drawn in
         * code with the old rectangular zone, so the building never vanishes.
         *
         * Everything lives in one container so the level gate is a single
         * setVisible() - see setSacrificeUnlocked().
         */
        buildSacrifice(W: number, H: number, SS: number) {
          const cx = W * SACRIFICE.fx, cy = H * SACRIFICE.fy;
          const w = SACRIFICE.w * SS, h = SACRIFICE.h * SS;

          const box = this.add.container(0, 0);

          let target: any;
          const hasArt = this.textures.exists("sacrificeBuilding");
          if (hasArt) {
            const s = SACRIFICE.art * SS;
            // the contact shadow first, so it lies under the building (seat.py)
            if (this.textures.exists("sacrificeShadow")) {
              box.add(this.add.image(cx, cy + h * 0.42, "sacrificeShadow").setOrigin(0.5, 0.9).setDisplaySize(s, s));
            }
            const art = this.add.image(cx, cy + h * 0.42, "sacrificeBuilding").setOrigin(0.5, 0.9);
            art.setDisplaySize(s, s);
            // alpha >= 64 counts: the cut-out's soft rim is a few px wide
            art.setInteractive({ pixelPerfect: true, alphaTolerance: 64, useHandCursor: true } as any);
            box.add(art);
            target = art;
          } else {
            // stone plinth (an ellipse, matching the island's iso projection)
            const g = this.add.graphics();
            g.fillStyle(0x2e2a24, 1);
            g.fillEllipse(cx, cy + h * 0.34, w * 1.05, h * 0.42);
            g.fillStyle(0x4a4238, 1);
            g.fillEllipse(cx, cy + h * 0.30, w * 0.92, h * 0.36);
            // altar block
            g.fillStyle(0x3b3630, 1);
            g.fillRect(cx - w * 0.30, cy - h * 0.30, w * 0.60, h * 0.60);
            g.fillStyle(0x565049, 1);
            g.fillRect(cx - w * 0.30, cy - h * 0.30, w * 0.60, h * 0.12);
            // rune slab
            g.fillStyle(0x7a4bd0, 0.85);
            g.fillRect(cx - w * 0.16, cy - h * 0.14, w * 0.32, h * 0.10);
            box.add(g);
          }

          // hover glow - reuses the summon platform's own runtime texture
          const glowW = w * 1.6, glowH = h * 1.2;
          const glow = this.add.image(cx, cy + h * 0.2, "summonGlow")
            .setBlendMode(this.ADD)
            .setAlpha(0);
          glow.setDisplaySize(glowW, glowH);
          box.add(glow);

          // A label, because this build ships WITHOUT a tutorial (the developer's
          // own call) - a building without a name is not discoverable. UNDER
          // the picture's base, not above its dome as Upgrade's is: above the
          // dome it sat right under the Summon platform's steps, and the
          // platform read as the Sacrifice Hall (the developer, 2026-10-12, took
          // the platform's lightning for the hall's). The base's bottom corner
          // is at the picture's anchor (origin 0.9, opaque to 0.91). Above the
          // drawn altar when there is no picture.
          const labelY = hasArt ? cy + h * 0.42 + 0.02 * SACRIFICE.art * SS + 11 * SS : cy - h * 0.62;
          const label = this.add.text(cx, labelY, "SACRIFICE", {
            fontFamily: "Cinzel, Georgia, serif", fontStyle: "700",
            fontSize: `${Math.round(15 * SS)}px`, color: "#e8c476",
          }).setOrigin(0.5);
          label.setShadow(0, 2 * SS, "#000000", 4 * SS, false, true);
          box.add(label);

          if (!target) {
            target = this.add.zone(cx, cy, w * 1.2, h * 1.4).setOrigin(0.5);
            target.setInteractive({ useHandCursor: true } as any);
            box.add(target);
          }
          target.on("pointerover", () => {
            this.tweens.killTweensOf(glow);
            this.tweens.add({ targets: glow, alpha: 0.75, duration: 180 });
            this.nameHover(label, true);
          });
          target.on("pointerout", () => {
            this.tweens.killTweensOf(glow);
            this.tweens.add({ targets: glow, alpha: 0, duration: 250 });
            this.nameHover(label, false);
          });
          target.on("pointerup", (p: any) => { if (p.getDistance() < 10) onSacrifice?.(); });

          this.world.add(box);
          this.sacrificeBox = box;
          // the click target (the picture, or the zone round the drawn altar):
          // the level gate's setInteractive() only re-enables it, keeping the
          // pixel-perfect test it was made with (Phaser's InputPlugin.enable)
          this.sacrificeZone = target;
          this.setSacrificeUnlocked(sacrificeUnlocked);
        }

        /**
         * Level gate. Hidden AND non-interactive below the unlock — a hidden
         * Phaser object still hit-tests, so visibility alone would leave an
         * invisible clickable patch on the grass.
         *
         * Called both at build time and from the wrapper's own $effect, so a
         * player who levels up while standing in the village sees the building
         * appear without a reload.
         */
        setSacrificeUnlocked(on: boolean) {
          if (!this.sacrificeBox) return;
          this.sacrificeBox.setVisible(!!on);
          if (on) this.sacrificeZone?.setInteractive({ useHandCursor: true } as any);
          else this.sacrificeZone?.disableInteractive();
        }

        /**
         * The Upgrade building: the Sacrifice Hall's wiring (a hover glow, a
         * click zone, a drag-safe `pointerup`, a label, one container so the
         * level gate is a single setVisible), drawn with its picture. Without
         * the picture (a failed load: Phaser would still hand back an image,
         * bound to __MISSING) the forge is
         * drawn in code instead, so the building never vanishes.
         */
        buildUpgrade(W: number, H: number, SS: number) {
          const cx = W * UPGRADE.fx, cy = H * UPGRADE.fy;
          const w = UPGRADE.w * SS, h = UPGRADE.h * SS;
          const box = this.add.container(0, 0);

          const hasArt = this.textures.exists("upgradeBuilding");
          if (hasArt) {
            const s = UPGRADE.art * SS;
            if (this.textures.exists("upgradeShadow")) {
              box.add(this.add.image(cx, cy + h * 0.42, "upgradeShadow").setOrigin(0.5, 0.9).setDisplaySize(s, s));
            }
            const art = this.add.image(cx, cy + h * 0.42, "upgradeBuilding").setOrigin(0.5, 0.9);
            art.setDisplaySize(s, s);
            box.add(art);
          } else {
            const g = this.add.graphics();
            // footprint (the island's iso ellipse)
            g.fillStyle(0x2e2a24, 1);
            g.fillEllipse(cx, cy + h * 0.36, w * 1.1, h * 0.4);
            // stone walls
            g.fillStyle(0x5a534a, 1);
            g.fillRect(cx - w * 0.34, cy - h * 0.12, w * 0.68, h * 0.46);
            g.fillStyle(0x6d655a, 1);
            g.fillRect(cx - w * 0.34, cy - h * 0.12, w * 0.68, h * 0.08);
            // slate roof
            g.fillStyle(0x2c3e6b, 1);
            g.fillTriangle(cx - w * 0.44, cy - h * 0.10, cx + w * 0.44, cy - h * 0.10, cx, cy - h * 0.52);
            // chimney
            g.fillStyle(0x7a4a36, 1);
            g.fillRect(cx + w * 0.16, cy - h * 0.56, w * 0.1, h * 0.3);
            // furnace mouth, glowing
            g.fillStyle(0x1c1410, 1);
            g.fillRect(cx - w * 0.16, cy + h * 0.02, w * 0.32, h * 0.28);
            g.fillStyle(0xff8a2a, 0.95);
            g.fillRect(cx - w * 0.12, cy + h * 0.10, w * 0.24, h * 0.2);
            g.fillStyle(0xffd27a, 0.9);
            g.fillRect(cx - w * 0.07, cy + h * 0.17, w * 0.14, h * 0.13);
            // anvil in front
            g.fillStyle(0x2a2a2e, 1);
            g.fillRect(cx + w * 0.22, cy + h * 0.30, w * 0.2, h * 0.06);
            g.fillRect(cx + w * 0.28, cy + h * 0.36, w * 0.08, h * 0.08);
            box.add(g);
          }

          const glowW = w * 1.6, glowH = h * 1.1;
          const glow = this.add.image(cx, cy + h * 0.15, "summonGlow").setBlendMode(this.ADD).setAlpha(0);
          glow.setDisplaySize(glowW, glowH);
          box.add(glow);

          // above the picture's roof, or above the drawn forge
          const labelY = hasArt ? cy + h * 0.42 - 0.86 * UPGRADE.art * SS : cy - h * 0.72;
          const label = this.add.text(cx, labelY, "UPGRADE", {
            fontFamily: "Cinzel, Georgia, serif", fontStyle: "700",
            fontSize: `${Math.round(15 * SS)}px`, color: "#e8c476",
          }).setOrigin(0.5);
          label.setShadow(0, 2 * SS, "#000000", 4 * SS, false, true);
          box.add(label);

          const zone = this.add.zone(cx, cy, w * 1.2, h * 1.3).setOrigin(0.5);
          zone.setInteractive({ useHandCursor: true } as any);
          zone.on("pointerover", () => {
            this.tweens.killTweensOf(glow);
            this.tweens.add({ targets: glow, alpha: 0.75, duration: 180 });
            this.nameHover(label, true);
          });
          zone.on("pointerout", () => {
            this.tweens.killTweensOf(glow);
            this.tweens.add({ targets: glow, alpha: 0, duration: 250 });
            this.nameHover(label, false);
          });
          zone.on("pointerup", (p: any) => { if (p.getDistance() < 10) onUpgrade?.(); });
          box.add(zone);

          this.world.add(box);
          this.upgradeBox = box;
          this.upgradeZone = zone;
          this.setUpgradeUnlocked(upgradeUnlocked);
        }

        /**
         * A building's name while it is hovered, on the PC layout only
         * (pcLayout.ts): a little larger and brighter, with the glow under the
         * building. Off the PC layout the name stays as it always was.
         */
        nameHover(label: any, on: boolean) {
          if (!pcLayoutActive() || !label) return;
          this.tweens.killTweensOf(label);
          this.tweens.add({ targets: label, scale: on ? 1.18 : 1, duration: 160, ease: "cubic.out" });
          label.setColor(on ? "#ffe9b0" : "#e8c476");
        }

        /** The Upgrade building's level gate - setSacrificeUnlocked's twin. */
        setUpgradeUnlocked(on: boolean) {
          if (!this.upgradeBox) return;
          this.upgradeBox.setVisible(!!on);
          if (on) this.upgradeZone?.setInteractive({ useHandCursor: true } as any);
          else this.upgradeZone?.disableInteractive();
        }

        setupSummon(W: number, H: number) {
          // weighted sampler of the mask's white area → random point inside the portal
          this.summonSample = this.createMaskSampler("locationSummon", W, H);
          // centre as the fallback (if JITTER = false)
          this.summonPos = this.findMaskCenter("locationSummon", W, H);
          this.summonPos.x += SUMMON_FX_OFFSET_X * SS;
          this.summonPos.y += SUMMON_FX_OFFSET_Y * SS;
          this.summonDeck = this.findMaskEllipse("locationSummon", W, H);

          // flying sparks (fired in batches via .explode) — tiny
          this.sparks = this.add.particles(0, 0, "sparkDot", {
            lifespan: { min: 250, max: 600 },
            speed: { min: 40 * SS, max: 160 * SS },
            scale: { start: SUMMON_SPARK_SCALE * SS, end: 0 },
            alpha: { start: 1, end: 0 },
            rotate: { min: 0, max: 360 },
            gravityY: 120 * SS,
            blendMode: this.ADD, // glows; dark parts vanish
            tint: SUMMON_COLORS,
            emitting: false, // nothing until explode() is called
          });
          this.world.add(this.sparks);
          this.scheduleSummon();
        }

        // schedule the next burst after a random delay
        scheduleSummon() {
          const delay = Phaser.Math.Between(SUMMON_MIN_DELAY, SUMMON_MAX_DELAY);
          this.summonTimer = this.time.delayedCall(delay, () => {
            this.triggerSummon();
            this.scheduleSummon(); // queue the next one right away
          });
        }

        // decide whether it strikes once or at several spots at once
        triggerSummon() {
          const multi = Math.random() < SUMMON_MULTI_CHANCE;
          const count = multi ? Phaser.Math.Between(SUMMON_MULTI_MIN, SUMMON_MULTI_MAX) : 1;
          for (let i = 0; i < count; i++) {
            // tiny stagger (0–70 ms) → "almost at once", reads livelier
            this.time.delayedCall(i * Phaser.Math.Between(0, 70), () => this.summonBurst());
          }
        }

        // one burst: portal flash + a few bolts + a spark swarm
        summonBurst() {
          // position: a random point of the whole deck (shifts), or the fixed centre
          const deck = this.summonDeck;
          const p = !SUMMON_JITTER ? this.summonPos
            : deck ? pointInEllipse(deck.cx, deck.cy, deck.rx * SUMMON_AREA, deck.ry * SUMMON_AREA)
            : this.summonSample ? this.summonSample() : this.summonPos;
          const x = p.x + SUMMON_FX_OFFSET_X * SS;
          const y = p.y + SUMMON_FX_OFFSET_Y * SS;

          // 1) soft flash in the portal (small, to match the tiny sparks)
          const flash = this.add.image(x, y, "sparkDot")
            .setBlendMode(this.ADD)
            .setTint(Phaser.Utils.Array.GetRandom(SUMMON_COLORS))
            .setScale(0.6 * SS).setAlpha(0);
          this.world.add(flash);
          this.tweens.add({
            targets: flash, alpha: 0.95, scale: 2.8 * SS,
            duration: 110, yoyo: true, hold: 35,
            onComplete: () => flash.destroy(),
          });

          // 2) jagged bolts in random directions across the deck, flattened
          //    to its tilt and held inside its rim (its own layer per burst →
          //    several can glow at once)
          const gfx = this.add.graphics();
          this.world.add(gfx);
          const n = Phaser.Math.Between(SUMMON_BOLTS_MIN, SUMMON_BOLTS_MAX);
          const tilt = deck ? deck.ry / deck.rx : 0.6;
          for (let i = 0; i < n; i++) {
            const ang = Math.random() * Math.PI * 2;
            const len = SUMMON_RADIUS * SS * (0.5 + Math.random() * 0.5);
            let tx = x + Math.cos(ang) * len;
            let ty = y + Math.sin(ang) * len * tilt;
            if (deck) ({ x: tx, y: ty } = clampToEllipse(tx, ty, deck.cx, deck.cy, deck.rx * SUMMON_RIM, deck.ry * SUMMON_RIM));
            const col = Phaser.Utils.Array.GetRandom(SUMMON_COLORS);
            this.drawLightningBolt(gfx, x, y, tx, ty, col);
          }
          this.tweens.add({
            targets: gfx, alpha: 0,
            duration: 220, ease: "Quad.in",
            onComplete: () => gfx.destroy(),
          });

          // 3) spark swarm out of the portal (null when particles are off —
          // scheduleSummon() isn't started then either, but the debug handle
          // can still call in here directly)
          this.sparks?.explode(Phaser.Math.Between(12, 20), x, y);
        }

        // draw one jagged bolt from (x0,y0) to (x1,y1)
        // two strokes on top of each other: wide faint = glow, thin bright = core
        drawLightningBolt(g: any, x0: number, y0: number, x1: number, y1: number, color: number) {
          const segs = 6;
          // small jitter = a finer discharge; on a short bolt a fixed 8 px
          // crumpled it into a scribble, so it is a share of the length
          const sway = Math.min(8 * SS, Math.hypot(x1 - x0, y1 - y0) * 0.22);
          const pts = [{ x: x0, y: y0 }];
          for (let i = 1; i < segs; i++) {
            const t = i / segs;
            pts.push({
              x: x0 + (x1 - x0) * t + (Math.random() - 0.5) * sway,
              y: y0 + (y1 - y0) * t + (Math.random() - 0.5) * sway,
            });
          }
          pts.push({ x: x1, y: y1 });

          const stroke = (width: number, alpha: number, col: number) => {
            g.lineStyle(width, col, alpha);
            g.beginPath();
            g.moveTo(pts[0]!.x, pts[0]!.y);
            for (let i = 1; i < pts.length; i++) g.lineTo(pts[i]!.x, pts[i]!.y);
            g.strokePath();
          };

          stroke(5 * SS, 0.16, color); // outer soft glow
          stroke(3 * SS, 0.36, color); // inner glow
          stroke(1.5 * SS, 0.95, 0xffffff); // bright white core
        }

        // find the CENTRE (centroid) of the mask's white area — the portal wants
        // the centre, not the bottom (developer's helper, 1:1)
        findMaskCenter(key: string, W: number, H: number) {
          const src = this.textures.get(key).getSourceImage() as HTMLImageElement;
          const sw = 128;
          const sh = Math.max(1, Math.round((sw * H) / W));
          const cnv = document.createElement("canvas");
          cnv.width = sw; cnv.height = sh;
          const ctx = cnv.getContext("2d")!;
          ctx.drawImage(src, 0, 0, sw, sh);
          const px = ctx.getImageData(0, 0, sw, sh).data;
          let sumX = 0, sumY = 0, count = 0;
          for (let y = 0; y < sh; y++) {
            for (let x = 0; x < sw; x++) {
              const i = (y * sw + x) * 4;
              const bright = px[i]! + px[i + 1]! + px[i + 2]!;
              if (px[i + 3]! > 40 && bright > 150) { sumX += x; sumY += y; count++; }
            }
          }
          if (!count) {
            console.warn("findMaskCenter: mask", key, "has no white pixels!");
            return { x: W / 2, y: H / 2 };
          }
          return { x: (sumX / count / sw) * W, y: (sumY / count / sh) * H };
        }

        // hidden full-canvas image → bitmap mask (developer's helper, 1:1)
        makeMask(key: string, W: number, H: number) {
          const img = this.add.image(0, 0, key).setOrigin(0, 0).setVisible(false);
          img.setDisplaySize(W, H);
          this.world.add(img);
          return img.createBitmapMask();
        }

        // find the RED blob of a hit-area mask → its centre + half-extents
        // (canvas coords). Red-on-white per the developer's convention.
        findRedRegion(key: string, W: number, H: number) {
          const src = this.textures.get(key).getSourceImage() as HTMLImageElement;
          const sw = MASK_SAMPLE_W;
          const sh = Math.max(1, Math.round((sw * H) / W));
          const cnv = document.createElement("canvas");
          cnv.width = sw; cnv.height = sh;
          const ctx = cnv.getContext("2d")!;
          ctx.drawImage(src, 0, 0, sw, sh);
          // the scan is villageSummonZone.ts's, shared with the DOM stand-in
          const region = redRegion(ctx.getImageData(0, 0, sw, sh).data, sw, sh, W, H);
          if (!region) {
            console.warn("findRedRegion: mask", key, "has no red pixels!");
            return { cx: W / 2, cy: H / 2, rx: W * 0.06, ry: W * 0.04 };
          }
          return region;
        }

        // find the white area of a mask → a point at its bottom centre (canvas coords)
        findMaskAnchor(key: string, W: number, H: number) {
          const src = this.textures.get(key).getSourceImage() as HTMLImageElement;
          const sw = 96;
          const sh = Math.max(1, Math.round((sw * H) / W));
          const cnv = document.createElement("canvas");
          cnv.width = sw; cnv.height = sh;
          const ctx = cnv.getContext("2d")!;
          ctx.drawImage(src, 0, 0, sw, sh);
          const px = ctx.getImageData(0, 0, sw, sh).data;
          let sumX = 0, count = 0, maxY = -1;
          for (let y = 0; y < sh; y++) {
            for (let x = 0; x < sw; x++) {
              const i = (y * sw + x) * 4;
              const bright = px[i]! + px[i + 1]! + px[i + 2]!;
              if (px[i + 3]! > 40 && bright > 150) {
                sumX += x; count++;
                if (y > maxY) maxY = y;
              }
            }
          }
          if (!count) {
            console.warn("findMaskAnchor: mask", key, "has no white pixels!");
            return { x: W / 2, y: H / 2 };
          }
          return { x: (sumX / count / sw) * W, y: (maxY / sh) * H };
        }

        // the ellipse of a mask's lit area, in canvas px (villageBolts.ts maskEllipse)
        findMaskEllipse(key: string, W: number, H: number) {
          const src = this.textures.get(key).getSourceImage() as HTMLImageElement;
          const sw = 256;
          const sh = Math.max(1, Math.round((sw * H) / W));
          const cnv = document.createElement("canvas");
          cnv.width = sw; cnv.height = sh;
          const ctx = cnv.getContext("2d")!;
          ctx.drawImage(src, 0, 0, sw, sh);
          const e = maskEllipse(ctx.getImageData(0, 0, sw, sh).data, sw, sh);
          return e && { cx: e.cx * W, cy: e.cy * H, rx: e.rx * W, ry: e.ry * H };
        }

        // weighted mask sampler: returns a fn yielding random points from the mask's
        // visible area, probability ∝ brightness×alpha (soft brush edges just splash less)
        createMaskSampler(key: string, W: number, H: number) {
          const src = this.textures.get(key).getSourceImage() as HTMLImageElement;
          const sw = 256;
          const sh = Math.max(1, Math.round((sw * H) / W));
          const cnv = document.createElement("canvas");
          cnv.width = sw; cnv.height = sh;
          const ctx = cnv.getContext("2d")!;
          ctx.drawImage(src, 0, 0, sw, sh);
          const px = ctx.getImageData(0, 0, sw, sh).data;

          const pts: { x: number; y: number }[] = [];
          const cum: number[] = [];
          let total = 0;
          for (let y = 0; y < sh; y++) {
            for (let x = 0; x < sw; x++) {
              const i = (y * sw + x) * 4;
              const a = px[i + 3]! / 255;
              const b = (px[i]! + px[i + 1]! + px[i + 2]!) / 765;
              const wgt = a * b;
              if (wgt > 0.02) {
                total += wgt;
                pts.push({ x, y });
                cum.push(total);
              }
            }
          }
          if (!pts.length) {
            console.warn("createMaskSampler:", key, "is fully black/transparent!");
            return () => ({ x: W / 2, y: H / 2 });
          }
          const cellW = W / sw;
          const cellH = H / sh;
          return () => {
            const r = Math.random() * total;
            let lo = 0, hi = cum.length - 1;
            while (lo < hi) {
              const mid = (lo + hi) >> 1;
              if (cum[mid]! < r) lo = mid + 1; else hi = mid;
            }
            const q = pts[lo]!;
            return { x: (q.x + Math.random()) * cellW, y: (q.y + Math.random()) * cellH };
          };
        }

        update(_time: number, delta: number) {
          // delta-corrected → same speed on 60 and 144 Hz (developer's update, 1:1)
          const d = delta / (1000 / 60);
          this.waterY.tilePositionY -= SPEED_Y * d;
          this.waterX.tilePositionX -= SPEED_X * d;
          this.waterFall.tilePositionY -= SPEED_FALL * d;
          // clouds drift + wrap
          for (const c of this.clouds) {
            c.x += c.getData("vx") / 60;
            if (c.x - c.displayWidth / 2 > W) c.x = -c.displayWidth / 2;
          }
        }
      }

      let rebootsLeft = 2; // guard against a reboot loop on a broken GPU
      const boot = () => {
        if (gone || !container) return; // left - a context-loss reboot included
        game = new Phaser.Game({
          type: Phaser.AUTO, width: W, height: H, parent: container, transparent: true,
          scale: { mode: Phaser.Scale.ENVELOP, autoCenter: Phaser.Scale.CENTER_BOTH },
          // `render` and `fps` are deliberately NOT set: Phaser's defaults —
          // antialias and antialiasGL on, roundPixels off, no fps limit — are
          // exactly what the removed HIGH preset set explicitly. Antialias off
          // switches every texture to NEAREST filtering, which is what made
          // this downscaled buffer read as low quality under LOW.
          scene: Village, banner: false,
          // no pre-FX in this scene: without it Phaser builds ~100 render targets and the FX shaders per game (phaserRendering.test.ts)
          disablePreFX: true,
        });
        gameRef = game;
        booted = false;
        // The LOOP has started — what `setLoopMode` needs to know. Not the same
        // question as "is the village drawn": see `fireReady` in create().
        (game as any).events.once("poststep", () => { booted = true; });
        if (DEV_SCENES) (window as any).__village = game; // debug handle, not in a release build
        villageGame.set(game);

        // Resilience 1: a game booted while the container had zero size (hidden/
        // background tab) leaves ScaleManager stuck at displaySize 0×0 — force the
        // aspect recompute once real size exists. Checked on resize + post-boot.
        const unstick = () => {
          const sc: any = (game as any)?.scale;
          if (!sc || !container) return;
          if (sc.displaySize.width === 0 && container.clientWidth > 0) {
            sc.displaySize.setAspectRatio(W / H);
          }
          // unconditional refresh: also recovers a stale inline canvas style left
          // behind by an HMR remount (cheap no-op when everything is fine)
          sc.refresh();
        };
        window.addEventListener("resize", unstick);
        setTimeout(unstick, 500);
        setTimeout(unstick, 2000);
        // dragging the window to another monitor (different DPI) can resize the
        // container WITHOUT a reliable window resize event → observe the container
        // itself, and re-arm a devicePixelRatio listener on every DPI change
        const ro = new ResizeObserver(() => unstick());
        ro.observe(container);
        let dprCleanup: (() => void) | null = null;
        const watchDpr = () => {
          dprCleanup?.();
          const mq = window.matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
          const onDpr = () => { unstick(); watchDpr(); };
          mq.addEventListener("change", onDpr, { once: true });
          dprCleanup = () => mq.removeEventListener("change", onDpr);
        };
        watchDpr();

        // Resilience 2: a LOST WebGL context leaves the loop running (fps counts,
        // clicks work) but nothing redraws — a frozen frame + "zoom doesn't work".
        // Detect it and reboot the whole game (fresh context + assets).
        const g: any = game;
        (g.events as any)?.once?.("ready", () => {
          const t = g.renderer?.type;
          console.info("[village] renderer:", t === (Phaser as any).WEBGL ? "WebGL" : "Canvas");
          g.canvas?.addEventListener("webglcontextlost", (e: Event) => {
            e.preventDefault();
            // Destroying the game on the way out loses its context too - that
            // is no failure, and rebooting then made a game after the village
            // had gone (boot() checks `gone` as well).
            if (gone) return;
            console.error("[village] WebGL context LOST — rebooting the scene");
            if (rebootsLeft-- <= 0) {
              console.error("[village] too many context losses — staying on the static fallback (restart the browser to free GPU contexts)");
              return;
            }
            // No Phaser zone until the next scene has drawn: the DOM stand-in
            // below takes the platform until then.
            sceneLive = false;
            setTimeout(() => {
              try { game?.destroy(true); } catch { /* noop */ }
              boot();
            }, 150);
          });
        });

        const cleanupUnstick = () => {
          window.removeEventListener("resize", unstick);
          ro.disconnect();
          dprCleanup?.();
        };
        const origDestroy = game.destroy.bind(game);
        (game as any).destroy = (b: boolean) => { cleanupUnstick(); origDestroy(b); };
      };
      boot();
    })().catch((e) => { console.error("village scene failed", e); });
    // `destroy()` only FLAGS the game (pendingDestroy=true) — the real
    // teardown (renderer.destroy(), which frees every texture + the WebGL
    // context) runs inside Game.step(), and step() is driven exclusively by
    // the RAF loop. If `inert` had put the loop to sleep (loop.sleep() stops
    // the RAF entirely) and the component unmounts while still asleep — the
    // ordinary "open Adventure, then Start Battle" path, since activeScreen
    // is never cleared before the phase flip to "battle" — step() never runs
    // again and pendingDestroy is stuck forever: a genuinely leaked Game
    // instance + its ~21 textures + its live WebGL context, every single
    // time. wake() first guarantees at least one more RAF tick is scheduled,
    // so that already-correct teardown actually gets to run.
    // (matchMedia is missing under jsdom — tests only; every browser has it.)
    const narrowMq = typeof window.matchMedia === "function" ? window.matchMedia("(max-width: 560px)") : null;
    const onNarrow = () => { narrow = !!narrowMq?.matches; };
    onNarrow();
    narrowMq?.addEventListener("change", onNarrow);
    return () => {
      narrowMq?.removeEventListener("change", onNarrow);
      gone = true;
      villageGame.set(null);
      try { game?.loop?.wake(); game?.destroy(true); } catch { /* noop */ }
    };
  });

  // The level gate, applied live: a player who dings 5 while standing in the
  // village sees the building appear without a reload (the scene keeps running,
  // only its own visibility/interactivity flips).
  $effect(() => {
    const on = sacrificeUnlocked;
    const g = gameRef as any;
    // The scene's own key is "Start" (it is the developer's ported Phaser-Editor
    // scene), not "Village" — look it up by that, with the first-scene fallback
    // kept in case the key ever changes again.
    const scene = g?.scene?.getScene?.("Start") ?? g?.scene?.scenes?.[0];
    scene?.setSacrificeUnlocked?.(on);
  });
  $effect(() => {
    const on = upgradeUnlocked;
    const g = gameRef as any;
    const scene = g?.scene?.getScene?.("Start") ?? g?.scene?.scenes?.[0];
    scene?.setUpgradeUnlocked?.(on);
  });

  // While a window is open: disable Phaser input (no click-through / no pan),
  // and slow the render loop down rather than stop it.
  //
  // This scene runs a 2560x1440 supersampled buffer with 3 BitmapMask'd water
  // tileSprites (each mask costs two full-canvas render passes) plus two
  // particle emitters — roughly 41 Mpx of fill per frame. It used to sleep
  // under every window, which froze the village behind a 60% dim and made the
  // background read as empty. Under a window it now runs at 30fps (villageLoop.ts)
  // (developer, 2026-09-16): the slow water and clouds look the same at 30, and
  // measured on an RTX 2070 an awake village cost 0.6ms CPU and 0.64ms GPU
  // (p50, 2.8-3.4ms p90) a frame at full rate.
  //
  // It still SLEEPS where not a pixel of it shows: under a screen that covers
  // it completely (`covered`: Adventure's world map, Summon), and below 560px,
  // where every window's backdrop is opaque.
  //
  // (`__village.loop.sleep()` is the same handle already used for pausing the
  // loop when taking screenshots, so this is a known-safe operation here.)
  $effect(() => {
    const g = gameRef as any;
    if (!g) return;
    if (g.input) g.input.enabled = !inert;
    // See villageLoop.ts; `booted` re-runs this once the loop has really started.
    // The camera's move to the map (world/sharedMap.ts): drawing until it has copied a
    // frame; back from it, frozen on that frame until the move has landed on it.
    setLoopMode(g.loop, $villageHold === "sleep" ? "sleep" : !inert || $villageHold === "awake" ? "full" : covered || narrow ? "sleep" : "throttle", booted);
  });
</script>

<div class="villagestage" class:inert bind:this={container}>
  <img class="fallbackbg" src="/bg/village.jpg?v=6" alt="" aria-hidden="true"
       onload={(e) => { const i = e.currentTarget as HTMLImageElement; if (i.naturalWidth && i.naturalHeight) pictureAspect = i.naturalWidth / i.naturalHeight; }} />
  {#if !sceneLive && standInZone}
    <!-- The Summon Platform while the Phaser village is not running: the same
         ellipse the scene's zone uses (villageSummonZone.ts), over the
         picture's platform. Gone the moment the scene has drawn. -->
    <div class="standin" style="--ar:{pictureAspect}">
      <div class="standincover">
        <button
          class="standinsummon"
          aria-label="Summon Platform"
          style="left:{(standInZone.cx - standInZone.rx) * 100}%; top:{(standInZone.cy - standInZone.ry) * 100}%; width:{standInZone.rx * 200}%; height:{standInZone.ry * 200}%"
          use:tutTarget={"village-summon"}
          onclick={() => onSummon?.()}
        ></button>
      </div>
    </div>
  {/if}
</div>

<style>
  .villagestage { position: absolute; inset: 0; z-index: 0; overflow: hidden; }
  .villagestage.inert { pointer-events: none; }
  .fallbackbg { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
  /* The stand-in sits over the PICTURE, which is what shows while the scene
     is not running: a box of the picture's own aspect (`--ar`) that covers
     the stage, centred - exactly what object-fit: cover does to the <img> -
     so the mask's fractions land on the painted platform at any window shape.
     The mask has the picture's aspect too. Above the canvas (z-index 1):
     during a reboot a fresh, still-empty canvas is there. */
  .standin {
    position: absolute; inset: 0; z-index: 2;
    container-type: size;
    pointer-events: none;
  }
  .standincover {
    position: absolute; left: 50%; top: 50%;
    width: max(100cqw, 100cqh * var(--ar));
    height: max(100cqh, 100cqw / var(--ar));
    translate: -50% -50%;
  }
  .standinsummon {
    position: absolute;
    pointer-events: auto;
    border: 0; padding: 0; margin: 0;
    background: transparent;
    border-radius: 50%;
    cursor: var(--cursor-pointer);
  }
  /* NO width/height override on the canvas — Phaser's ENVELOP scale mode sizes it
     to COVER the stage while keeping the 16:9 aspect (overflow is clipped above;
     forcing 100%/100% used to squash the scene at non-16:9 window sizes). BUT it
     must be positioned: the absolutely-positioned fallback <img> otherwise paints
     ABOVE the in-flow canvas (frozen-looking village, wheel eaten by the img). */
  .villagestage :global(canvas) { position: relative; z-index: 1; }
</style>
