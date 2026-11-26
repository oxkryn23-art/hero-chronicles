<script lang="ts">
  // The developer's Phaser `Chestka` scene, ported 1:1 into a Svelte component
  // (same dynamic-import + WebGL-probe pattern as VillageScene/SmokeBg). A
  // treasure chest sits centred; clicking it (or an auto-open after
  // `autoOpenMs`) plays the closed→mid→open crossfade + glow bloom, then fires
  // `onOpened` so the parent can smoothly reveal the reward panel. Assets live
  // at /chest/*.png (copied from the developer's assets/ui/chest).
  import { onMount } from "svelte";
  import { uiPicture } from "./sheetFormat";
  import { chestPictures } from "./chestPictures";
  import { DEV_SCENES } from "./devScenes";
  import { decodedPicture, installBitmapImages, useBitmapImages } from "./phaserBitmaps";
  import { separateAddBlend } from "./phaserBlend";
  import { phaserTarget, registerTarget } from "./tutorial/targets";
  import { LID_MID_MS, LID_OPEN_MS, OPENED_HOLD_MS, SQUASH_MS } from "./chestTiming";

  let {
    autoOpenMs = 5000,
    onOpening = () => {},
    onLidOpen = () => {},
    onOpened = () => {},
    onNoWebgl = () => {},
    onReady = () => {},
    onFailed = () => {},
    dim = false,
  }: {
    /** A lost fight's chest: dark, and no light of any kind comes out of it. */
    dim?: boolean;
    autoOpenMs?: number;
    /** The moment the chest starts to open (the tap, or the auto-open) - the
     *  host's opening sound. `onOpened` is the end of the animation. */
    onOpening?: () => void;
    /** The lid is fully open: the flash - the host's glow sound. */
    onLidOpen?: () => void;
    onOpened?: () => void;
    onNoWebgl?: () => void;
    /** The chest is drawn and can be pressed (the tutorial's "Select the chest" has its target). */
    onReady?: () => void;
    /** The scene's boot threw: it will never be ready. The host shows its own button instead. */
    onFailed?: () => void;
  } = $props();

  let container = $state<HTMLDivElement | null>(null);
  // The canvas stays hidden (the CSS fallback <img> shows instead — already
  // the correct closed-chest art, never black) until Phaser has genuinely
  // painted a real frame. Belt-and-suspenders on top of the preload fix: even
  // if Phaser's own boot sequence takes an extra tick or two before create()
  // runs, nothing empty can ever be visible in that window.
  let canvasReady = $state(false);

  onMount(() => {
    let game: { destroy: (b: boolean) => void } | null = null;
    let offTarget: (() => void) | null = null;
    // THE BUG THIS GUARDS (2026-10-03): the game is built after two awaits
    // (the images, then Phaser itself). Unmounted in between - the reward
    // scene mounting and unmounting as the battle's last beat starts - the
    // cleanup below ran with `game` still null, the game was built anyway, and
    // its auto-open fired the dead host's callbacks five seconds later: a gold
    // and XP count, with sound, before the visible chest had even opened.
    let destroyed = false;
    (async () => {
      const probe = document.createElement("canvas");
      const gl = (probe.getContext("webgl") || probe.getContext("experimental-webgl")) as WebGLRenderingContext | null;
      if (!gl || !container) {
        // no WebGL → the CSS fallback <img> shows; tell the parent so IT drives
        // the open (tap / auto-timer → reveal) since the Phaser animation can't.
        onNoWebgl();
        return;
      }
      gl.getExtension("WEBGL_lose_context")?.loseContext();

      // Preload every texture via plain Image() BEFORE Phaser.Game even boots
      // (the same fix already applied to SmokeBg.svelte's black-frame bug):
      // Phaser starts rendering every tick the instant it's constructed, but
      // with nothing added to the scene yet (still awaiting its OWN preload()
      // network round-trip) each of those ticks paints an opaque black frame —
      // that's the "black structure behind the chest" the developer saw. Loading
      // the images ourselves first means create() can add them on the very
      // first rendered frame. Plain onload/onerror (not .decode() — hangs
      // indefinitely in this sandbox) + a hard timeout so a broken image can
      // never block the scene from booting.
      // One list with the fight's preload (chestPictures.ts).
      const SOURCES: Record<string, string> = chestPictures();
      // decoded off the main thread (phaserBitmaps.ts decodedPicture): an <img> decoded inside create()'s
      // texImage2D, the rewards' worst task; the same 2 s cap, and an <img> as before where that fails
      const images: Record<string, ImageBitmap | HTMLImageElement> = {};
      await Promise.all(
        Object.entries(SOURCES).map(async ([key, src]) => { images[key] = await decodedPicture(src, 2000); }),
      );

      const Phaser = (await import("phaser")).default;
      // Nothing fires once this component is gone: a destroyed chest must not
      // open a reward sequence nobody sees (see the boot guard below).
      const fireOpened = () => { if (!destroyed) onOpened(); };
      const fireOpening = () => { if (!destroyed) onOpening(); };
      const fireLidOpen = () => { if (!destroyed) onLidOpen(); };
      const openDelay = autoOpenMs;
      const DIM_TINT = 0x56545c;
      const markReady = () => {
        // double-RAF: the first RAF fires before the browser paints the
        // frame that create() just built; the second one is guaranteed to
        // run after that paint has happened.
        requestAnimationFrame(() => requestAnimationFrame(() => {
          canvasReady = true;
          if (!destroyed) onReady();
        }));
      };

      class Chestka extends Phaser.Scene {
        CHEST_SCALE = 0.5;
        GLOW_Y_OFFSET = 40;
        chest: any; glowBack: any; glowHalo: any; glowFront: any; glowHot: any;
        glowBright: any[] = []; glowLayers: any[] = [];
        ADD: any;
        constructor() { super("Chestka"); }
        create() {
          // Four overlapping additive glows on a transparent canvas: under
          // Phaser's raw ADD each glow's quad cut a hard edge into the halo
          // behind it. See phaserBlend.js.
          this.ADD = separateAddBlend(this);
          for (const [key, img] of Object.entries(images)) {
            if (!this.textures.exists(key)) this.textures.addImage(key, img as HTMLImageElement);
          }
          const cx = this.scale.width / 2;
          const cy = this.scale.height / 2;
          const gy = cy - this.GLOW_Y_OFFSET;

          this.glowBack = this.add.image(cx, gy, "glowCore")
            .setOrigin(0.496, 0.488).setBlendMode(this.ADD)
            .setAlpha(0).setScale(1.05, 0.55);

          this.chest = this.add.image(cx, cy, "chestClosed").setScale(this.CHEST_SCALE);
          if (dim) this.chest.setTint(DIM_TINT);
          this.chest.setInteractive({ useHandCursor: true });
          this.chest.setData("opened", false);
          this.chest.on("pointerdown", () => this.openChest());

          this.glowHalo = this.add.image(cx, gy, "glowSoft")
            .setBlendMode(this.ADD).setAlpha(0).setScale(2.0, 0.95);
          this.glowFront = this.add.image(cx, gy, "glowCore")
            .setOrigin(0.496, 0.488).setBlendMode(this.ADD)
            .setAlpha(0).setScale(0.70, 0.40);
          this.glowHot = this.add.image(cx, gy, "glowSoft")
            .setBlendMode(this.ADD).setAlpha(0).setScale(1.0, 0.42);

          this.glowBright = [this.glowBack, this.glowFront, this.glowHot];
          this.glowLayers = [this.glowBack, this.glowHalo, this.glowFront, this.glowHot];

          if (openDelay > 0) this.time.delayedCall(openDelay, () => this.openChest());
          this.events.once("shutdown", () => this.tweens.killTweensOf(this.glowLayers));
          markReady();
        }
        openChest() {
          const chest = this.chest;
          if (chest.getData("opened")) return;
          chest.setData("opened", true);
          try { fireOpening(); } catch { /* noop */ }
          const s = this.CHEST_SCALE;
          this.tweens.add({ targets: chest, scaleX: s * 1.08, scaleY: s * 0.92, duration: SQUASH_MS, yoyo: true, ease: "Sine.easeInOut", onComplete: () => this.popOpen(s) });
          if (dim) return;
          this.tweens.add({ targets: this.glowBright, alpha: 1.0, duration: 260, ease: "Sine.easeOut" });
          this.tweens.add({ targets: this.glowHalo, alpha: 0.5, duration: 260, ease: "Sine.easeOut" });
        }
        popOpen(s: number) {
          this.crossfadeTo("chestMid", LID_MID_MS, () => {
            this.crossfadeTo("chestOpen", LID_OPEN_MS, () => {
              this.tweens.add({ targets: this.chest, scaleX: s * 1.15, scaleY: s * 1.15, duration: 150, yoyo: true, ease: "Back.easeOut" });
              if (!dim) {
                this.pulseGlow();
                this.spawnFlash();
              }
              try { fireLidOpen(); } catch { /* noop */ }
              // let the burst read, then hand off to the reward reveal
              this.time.delayedCall(OPENED_HOLD_MS, () => { try { fireOpened(); } catch { /* noop */ } });
            });
          });
        }
        crossfadeTo(textureKey: string, duration: number, onDone: () => void) {
          const chest = this.chest;
          const next = this.add.image(chest.x, chest.y, textureKey).setScale(chest.scaleX, chest.scaleY).setAlpha(0);
          if (dim) next.setTint(DIM_TINT);
          this.tweens.add({ targets: next, alpha: 1, duration, ease: "Linear", onComplete: () => { chest.setTexture(textureKey); next.destroy(); onDone(); } });
        }
        pulseGlow() {
          this.tweens.add({ targets: this.glowHalo, alpha: { from: 0.5, to: 0.28 }, scaleX: { from: 2.05, to: 1.9 }, scaleY: { from: 0.98, to: 0.9 }, duration: 1600, ease: "Sine.easeInOut", yoyo: true, repeat: -1 });
          this.tweens.add({ targets: this.glowBack, alpha: { from: 1.0, to: 0.72 }, scaleX: { from: 1.08, to: 1.0 }, scaleY: { from: 0.57, to: 0.52 }, duration: 1100, ease: "Sine.easeInOut", yoyo: true, repeat: -1 });
          this.tweens.add({ targets: this.glowFront, alpha: { from: 0.75, to: 0.45 }, scaleX: { from: 0.72, to: 0.66 }, scaleY: { from: 0.42, to: 0.38 }, duration: 1300, ease: "Sine.easeInOut", yoyo: true, repeat: -1 });
          this.tweens.add({ targets: this.glowHot, alpha: { from: 1.0, to: 0.6 }, scaleX: { from: 1.05, to: 0.9 }, scaleY: { from: 0.44, to: 0.38 }, duration: 850, ease: "Sine.easeInOut", yoyo: true, repeat: -1 });
        }
        spawnFlash() {
          const chest = this.chest;
          const flash = this.add.image(chest.x, chest.y - 10, "chestOpen").setScale(chest.scaleX).setBlendMode(this.ADD).setTint(0xffffcc);
          this.tweens.add({ targets: flash, alpha: 0, scale: chest.scaleX * 1.6, duration: 400, ease: "Cubic.easeOut", onComplete: () => flash.destroy() });
        }
      }

      if (destroyed) return;
      game = new Phaser.Game({
        type: Phaser.AUTO, width: 1280, height: 720, parent: container, transparent: true,
        scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
        scene: Chestka, banner: false,
        // no pre-FX in this scene: without it Phaser builds ~100 render targets and the FX shaders per game (phaserRendering.test.ts)
        disablePreFX: true,
      });
      if (DEV_SCENES) (window as any).__chest = game; // a console handle, not in a release build
      // its pictures decoded off the main thread, the same texels for a PNG (phaserBitmaps.ts); none let go -
      // the game goes with its screen
      installBitmapImages(Phaser);
      useBitmapImages(game, { minPixels: Number.POSITIVE_INFINITY });
      // The tutorial's "select the chest" step rings the chest itself, not the
      // whole box the scene is drawn in: projected through the scene camera
      // like every other Phaser target (ChestReward registers the box only for
      // the no-WebGL fallback button).
      const booted: any = game;
      offTarget = registerTarget("chest-open", () => {
        const sc: any = booted.scene?.getScene?.("Chestka");
        if (!sc?.chest) return null;
        return phaserTarget(booted, () => sc.cameras?.main, () => sc.chest)();
      });
    })().catch((e) => {
      console.error("[chest] scene failed", e);
      if (!destroyed) onFailed();
    });
    return () => { destroyed = true; offTarget?.(); try { game?.destroy(true); } catch { /* noop */ } };
  });
</script>

<div class="chestlayer" class:ready={canvasReady} bind:this={container}>
  <!-- no-WebGL / test fallback: a static closed chest — ALSO what's visible
       during the brief window before the canvas is confirmed painted -->
  <img class="fallback" class:dim decoding="async" src={uiPicture("/chest/chestkaClosed.png")} alt="Treasure chest" />
</div>

<style>
  .chestlayer { position: absolute; inset: 0; overflow: hidden; }
  /* hidden (opacity, not display — so Phaser keeps measuring real layout)
     until canvasReady flips; the fallback <img> below is what shows instead */
  .chestlayer :global(canvas) { position: absolute; inset: 0; opacity: 0; }
  .chestlayer.ready :global(canvas) { opacity: 1; }
  /* the fallback sits behind the canvas; when WebGL works the canvas covers it */
  .fallback.dim { filter: grayscale(0.92) brightness(0.42); }
  .fallback {
    position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%);
    width: 32%; max-width: 340px; object-fit: contain; pointer-events: none;
  }
</style>
