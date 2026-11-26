<script lang="ts">
  // Animated "living" smoke behind a UI frame image (Phaser 3.88), the
  // developer's Smoke scene ported 1:1: a WebGL fragment-shader fog (fbm noise,
  // two drifting coverage masks so smoke patches appear/vanish) sits behind the
  // frame's own art, which is drawn SCREEN-blended on top so the smoke glows
  // through the panel. Reused for BOTH the boss frame and the normal 4-enemy
  // frame — callers just pass a different `src`.
  //
  // No separate no-WebGL fallback image is needed: this mounts as an overlay
  // INSIDE a parent that already has the same image as its own CSS
  // background-image (BattlePrep's `.nlart`) — if WebGL/Phaser isn't
  // available, this component simply mounts nothing and that plain
  // background shows through untouched.
  import { onMount } from "svelte";
  import { DEV_SCENES } from "./devScenes";
  import { decodedPicture } from "./phaserBitmaps";
  import { SMOKE_FRAG } from "./smokeShader";

  // width/height set the internal Phaser game's render size (what ENVELOP
  // scale-fits to cover whatever element this mounts in) — default to
  // BattlePrep's own landscape frame (2048x1142). A caller with a
  // differently-shaped background (e.g. a portrait panel) should pass its
  // OWN real dimensions so the canvas isn't oversized/cropped to the wrong
  // aspect — the shader itself is resolution-aware (see smokeShader.ts's
  // `resolution.x/resolution.y` correction) so any W/H renders correctly,
  // it's purely about matching the container's own shape.
  // showArt=false skips the screen-blended frame-art reproduction entirely
  // (no image preload, no "ui" sprite) — pure shader fog only. Use this for
  // a spot that must stay fully opaque without ever re-drawing (and so
  // risking exposing) whatever the source image contains at that spot.
  // density: 0 (default) = the original look, byte-identical for every
  // existing caller that doesn't pass it. Higher = denser/more-frequently-
  // visible fog (see smokeShader.ts) — set this per call site, never by
  // editing the shared shader's defaults, so it stays scoped to whichever
  // scene actually asks for it.
  let {
    src = "", width = 2048, height = 1142, showArt = true, density = 0, softIn = false,
  }: { src?: string; width?: number; height?: number; showArt?: boolean; density?: number; softIn?: boolean } = $props();
  let container = $state<HTMLDivElement | null>(null);
  // softIn: the layer comes in over the parent's own picture. The camera's fade is black on a
  // transparent canvas, and dims what is already on show under it for its 400 ms.
  let arrived = $state(false);

  onMount(() => {
    let game: { destroy: (b: boolean) => void } | null = null;
    // Built after awaits: unmounted before then, it must not be built at all
    // (the same leak ChestScene had - a game nothing would ever destroy).
    let destroyed = false;
    (async () => {
      const probe = document.createElement("canvas");
      const gl = (probe.getContext("webgl") || probe.getContext("experimental-webgl")) as WebGLRenderingContext | null;
      if (!gl || !container) return; // no WebGL — the parent's own CSS bg shows through
      gl.getExtension("WEBGL_lose_context")?.loseContext();

      // load the ui image BEFORE booting Phaser at all — otherwise the canvas
      // exists and renders (a black frame each tick) for however long Phaser's
      // own loader takes to fetch it in preload(), which is exactly the
      // "black, then smoke pops in after a while" the developer saw. Plain
      // onload/onerror (not .decode() — that hung indefinitely in this
      // sandbox's throttled/backgrounded-tab environment), plus a hard
      // timeout so a broken image can never block the scene from booting.
      // decoded off the main thread (phaserBitmaps.ts decodedPicture), not inside create()'s texImage2D;
      // the same 2 s cap, and an <img> as before where that fails
      let img: ImageBitmap | HTMLImageElement | null = null;
      if (showArt) img = await decodedPicture(src, 2000);

      const Phaser = (await import("phaser")).default;

      class Smoke extends Phaser.Scene {
        smoke: any; ui: any;
        // seeded with a random offset so the very first rendered frame already
        // reads as an established, mid-motion smoke pattern (not a "fresh" t=0
        // frame) — it then keeps advancing normally from there.
        elapsed = Math.random() * 200;
        constructor() { super("Smoke"); }
        create() {
          const W = this.scale.width;
          const H = this.scale.height;

          const baseShader = new Phaser.Display.BaseShader("smoke", SMOKE_FRAG);
          this.smoke = this.add.shader(baseShader, W / 2, H / 2, W, H).setDepth(-1000);
          this.smoke.setUniform("time.value", this.elapsed);
          this.smoke.setUniform("density.value", density);

          if (img) {
            // the image is already decoded — add it as a texture directly,
            // no load/preload round trip, so it's on screen the very first frame
            if (!this.textures.exists("ui")) this.textures.addImage("ui", img as HTMLImageElement);
            this.ui = this.add.image(W / 2, H / 2, "ui")
              .setDisplaySize(W, H)
              .setBlendMode(Phaser.BlendModes.SCREEN)
              .setDepth(0);
          }

          this.scale.on("resize", (size: { width: number; height: number }) => {
            this.smoke.setSize(size.width, size.height).setPosition(size.width / 2, size.height / 2);
            this.ui?.setDisplaySize(size.width, size.height).setPosition(size.width / 2, size.height / 2);
          });

          if (softIn) requestAnimationFrame(() => requestAnimationFrame(() => (arrived = true)));
          else this.cameras.main.fadeIn(400, 0, 0, 0);
        }
        update(_time: number, delta: number) {
          // drive the shader's time uniform ourselves — Phaser doesn't
          // auto-advance a plain `uniform float time` (only the ShaderToy
          // `iTime`/`iResolution` aliases are wired up automatically)
          this.elapsed += delta / 1000;
          this.smoke.setUniform("time.value", this.elapsed);
        }
      }

      if (destroyed) return;
      game = new Phaser.Game({
        type: Phaser.AUTO, width, height, parent: container, transparent: true,
        scale: { mode: Phaser.Scale.ENVELOP, autoCenter: Phaser.Scale.CENTER_BOTH },
        scene: Smoke, banner: false,
        // no pre-FX in this scene: without it Phaser builds ~100 render targets and the FX shaders per game (phaserRendering.test.ts)
        disablePreFX: true,
      });
      if (DEV_SCENES) (window as any).__smokebg = game; // debug handle, not in a release build
    })().catch((e) => console.error("[smokebg] scene failed", e));
    return () => { destroyed = true; try { game?.destroy(true); } catch { /* noop */ } };
  });
</script>

<div class="smokelayer" class:soft={softIn} class:arrived bind:this={container}></div>

<style>
  .smokelayer { position: absolute; inset: 0; overflow: hidden; pointer-events: none; }
  .smokelayer :global(canvas) { position: absolute; inset: 0; }
  .smokelayer.soft { opacity: 0; transition: opacity 0.4s ease-out; }
  .smokelayer.soft.arrived { opacity: 1; }
</style>
