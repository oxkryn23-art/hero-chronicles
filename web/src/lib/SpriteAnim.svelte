<script lang="ts">
  // ── ANIM PREVIEW — plays pre-rendered Blender spritesheets in Phaser.
  // Isolated dev tool (Adventure map button). All the real work lives in
  // ./heroAnims.ts (config + generic Phaser helpers); this is just a place to
  // see it + drive playAnim.
  //
  // IT USED TO HAVE AN "Element (tint + aura)" ROW. Removed 2026-09-09: it was
  // a flat setTint over the whole sheet — every pixel the same colour, face
  // included — which is NOT how an elemental variant is drawn. Variants are
  // recoloured per pixel by a luminance ramp with a painted skin mask
  // (elementRamp.ts, rampPipeline.js, threeRamp.ts). Keeping a control that
  // reddened a face right beside the real thing cost an investigation: it is
  // one of the places a red face can come from and it means nothing.
  import {
    heroIds, animsOf, viewsOf, DEFAULT_FRAME_RATE,
    preloadHero, createHeroAnims, makeHero, playAnim, isVariant,
    sheetKey,
    type AnimName,
  } from "./heroAnims";

  let { onClose }: { onClose: () => void } = $props();

  // Bases only: this preview binds no recolour, so a variant here would be its
  // base in the base's colours under the variant's name (2026-10-02). Variants
  // are previewed in the Sprite Lab, which recolours them.
  const CHARACTERS = heroIds().filter((c) => !isVariant(c));
  let charId = $state(CHARACTERS.includes("aqua") ? "aqua" : (CHARACTERS[0] ?? "mage"));
  let frameRate = $state(DEFAULT_FRAME_RATE); // tunable
  let status = $state("");
  let stageEl = $state<HTMLDivElement | null>(null);

  const anims = $derived(animsOf(charId));

  // remount the Phaser scene when the character or fps changes
  let reloadKey = $state(0);
  $effect(() => {
    reloadKey; charId; frameRate;
    const container = stageEl;
    if (!container) return;
    let game: any = null;
    let disposed = false;

    (async () => {
      const probe = document.createElement("canvas");
      if (!(probe.getContext("webgl2") || probe.getContext("webgl"))) { status = "WebGL unavailable."; return; }
      const Phaser = (await import("phaser")).default;
      if (disposed || !container) return;

      const char = charId;
      const fps = frameRate;
      let missing = false;

      // Force EVERY sheet this character has onto the GPU before anything is
      // shown, via a throwaway near-invisible sprite per key — avoids the
      // visible hitch of the FIRST play() of a given animation/view paying
      // for its own texture upload (confirmed as a real hikup cause in the
      // diagnostic task: preloadHero() only queues the FETCH, not the GPU
      // upload, which Phaser otherwise defers until an object using that
      // texture first renders). No-ops on the Canvas renderer (nothing to
      // warm there).
      function warmUp(scene: any, keys: string[]) {
        if (scene.renderer.type !== Phaser.WEBGL) return;
        const cam = scene.cameras.main;
        const junk = keys.map((k) =>
          scene.add.image(cam.centerX, cam.centerY, k, 0).setScale(0.001).setAlpha(0.004).setDepth(-9999));
        scene.time.delayedCall(64, () => junk.forEach((o: any) => o.destroy()));
      }

      class Preview extends Phaser.Scene {
        heroes: any[] = [];
        preload() {
          preloadHero(this, char);
          this.load.on("loaderror", () => { missing = true; });
        }
        create() {
          if (missing || animsOf(char).length === 0) {
            status = `No spritesheets for "${char}". Drop web/public/sprites/${char}_idle.png (+ attack/cast/hit).`;
            this.add.text(this.scale.width / 2, this.scale.height / 2, `No sprites for "${char}"`, { color: "#ffcf6a", fontFamily: "Manrope", fontSize: "16px" }).setOrigin(0.5);
            return;
          }
          createHeroAnims(this, char, fps);
          const W = this.scale.width, H = this.scale.height;
          const groundY = H - 44; // feet here, room for a label below
          // one sprite per VIEW angle (front + back), else a single centred sprite
          const views = viewsOf(char, animsOf(char)[0]!);
          // warm up every animation×view sheet this character has, BEFORE any
          // hero sprite is created (same set preloadHero() fetched in preload())
          warmUp(this, animsOf(char).flatMap((a) => viewsOf(char, a).map((v) => sheetKey(char, a, v))));
          const xs = views.length === 1 ? [W / 2] : views.map((_, i) => (W * (i + 1)) / (views.length + 1));
          views.forEach((view, i) => {
            const s = makeHero(this, char, xs[i]!, groundY, view);
            // fit against the ALREADY-SCALED height (makeHero may have set a
            // baseline DISPLAY_SCALE) and COMPOUND, never overwrite it —
            // s.height is the sheet's native frame size, unaffected by scale.
            const fit = Math.min(1, (H - 90) / s.displayHeight);
            s.setScale(s.scaleX * fit, s.scaleY * fit);
            playAnim(s, "idle");
            this.heroes.push(s);
            if (view) {
              this.add.text(xs[i]!, groundY + 18, view === "back" ? "back · ally view" : "front · face", { color: "#f3e2bf", fontFamily: "Manrope, sans-serif", fontSize: "15px", fontStyle: "700" }).setOrigin(0.5, 0);
            }
          });
          status = `Playing ${char} · idle · ${views.length > 1 ? views.join(" + ") : "single"} · ${fps}fps.`;

          const each = (fn: (h: any) => void) => this.heroes.forEach(fn);
          (window as any).__spriteAnim = {
            // a one-shot chains STRAIGHT back to idle via Phaser's own
            // anims.chain() instead of a once("animationcomplete") listener —
            // the listener version could stack duplicate handlers across
            // repeated play() calls (each one re-registers its own "once",
            // and Phaser doesn't dedupe them), a real, confirmed hikup cause.
            play: (a: AnimName) => each((h) => {
              h.anims.stop();
              playAnim(h, a);
              if (a !== "idle") {
                const c = h.getData("char");
                const v = h.getData("view") ?? null;
                h.anims.chain(sheetKey(c, "idle", v));
              }
            }),
            curAnim: () => this.heroes[0]?.anims?.currentAnim?.key,
            originY: () => this.heroes[0]?.originY,
            count: () => this.heroes.length,
            views: () => this.heroes.map((h) => h.getData("view")),
          };
        }
      }

      game = new Phaser.Game({
        type: Phaser.AUTO,
        parent: container,
        width: container.clientWidth || 380,
        height: container.clientHeight || 460,
        transparent: true,
        scene: Preview,
        scale: { mode: Phaser.Scale.RESIZE, autoCenter: Phaser.Scale.CENTER_BOTH },
        render: { antialias: true, roundPixels: true, mipmapFilter: "LINEAR_MIPMAP_LINEAR" },
      });
    })().catch((e) => { status = "Failed: " + (e as Error).message; console.error("[anim]", e); });

    return () => {
      disposed = true;
      try { game?.destroy(true); } catch { /* noop */ }
      delete (window as any).__spriteAnim;
    };
  });

  function play(a: AnimName) {
    (window as any).__spriteAnim?.play?.(a);
    status = `Playing ${charId} · ${a}.`;
  }
</script>

<div class="wrap">
  <button class="close" onclick={onClose} aria-label="Close">✕</button>
  <div class="title">🎞 Anim Preview — Blender spritesheets</div>

  <div class="cols">
    <div class="stage" bind:this={stageEl}></div>

    <div class="panel">
      <label>Character
        <select bind:value={charId}>
          {#each CHARACTERS as c (c)}<option value={c}>{c}</option>{/each}
        </select>
      </label>
      <label>frameRate <input type="range" min="4" max="30" step="1" bind:value={frameRate} /><span>{frameRate}</span></label>

      <div class="group">Animation</div>
      <div class="row">
        {#each anims as a (a)}
          <button onclick={() => play(a)}>{a}</button>
        {/each}
        {#if anims.length === 0}<span class="hint">no sheets configured</span>{/if}
      </div>

      <div class="status">{status}</div>
      <div class="howto">
        <b>Add a character/animation:</b><br />
        1. Drop the PNG at <code>web/public/sprites/&lt;char&gt;_&lt;anim&gt;.png</code>
        (e.g. <code>mage_cast.png</code>), frames horizontal, transparent bg.<br />
        2. Add its frameWidth/frameHeight to <code>HERO_SHEETS</code> in
        <code>heroAnims.ts</code>.<br />
        3. Done — it appears here and in-game via <code>playAnim</code>.
      </div>
    </div>
  </div>
</div>

<style>
  .wrap { position: fixed; inset: 0; z-index: 960; background: #0a0a12; color: #e8e2d0; overflow: auto; padding: 16px; }
  .close { position: absolute; right: 16px; top: 14px; width: 32px; height: 32px; border-radius: 50%; border: 1px solid rgba(232,196,118,0.5); background: rgba(10,10,10,0.7); color: #f3e2bf; cursor: var(--cursor-pointer); }
  .title { font: 800 15px Manrope, sans-serif; color: #ffd982; margin: 2px 0 12px; }
  .cols { display: grid; grid-template-columns: 1fr 320px; gap: 14px; }
  @media (max-width: 720px) { .cols { grid-template-columns: 1fr; } }
  .stage { min-height: 460px; height: 60vh; background: repeating-conic-gradient(#222 0% 25%, #2b2b2b 0% 50%) 50% / 24px 24px; border-radius: 8px; overflow: hidden; }
  .panel { background: rgba(20,18,14,0.6); border: 1px solid rgba(232,196,118,0.28); border-radius: 10px; padding: 12px; }
  label { display: flex; align-items: center; gap: 6px; font: 600 11px Manrope, sans-serif; color: rgba(255,255,255,0.8); margin: 4px 0; }
  select, input[type="range"] { flex: 1; }
  select { font: 700 12px Manrope, sans-serif; color: #f3e2bf; background: rgba(20,18,14,0.85); border: 1px solid rgba(232,196,118,0.45); border-radius: 6px; padding: 4px 6px; }
  label span { min-width: 26px; text-align: right; color: #ffd982; }
  .group { font: 800 11px Manrope, sans-serif; color: #ffd982; margin: 10px 0 4px; }
  .row { display: flex; flex-wrap: wrap; gap: 6px; }
  .row button { font: 700 12px Manrope; text-transform: capitalize; color: #201607; background: linear-gradient(180deg,#ffd982,#cf8a2a); border: none; border-radius: 7px; padding: 6px 12px; cursor: var(--cursor-pointer); }
  .hint { font: 600 11px Manrope; color: #ffb; }
  .status { margin-top: 12px; font: 600 12px Manrope; color: #9fe0a0; }
  .howto { margin-top: 12px; font: 500 11px/1.6 Manrope, sans-serif; color: rgba(255,255,255,0.72); }
  .howto code { background: rgba(255,255,255,0.08); padding: 1px 4px; border-radius: 3px; color: #ffd982; }
</style>
