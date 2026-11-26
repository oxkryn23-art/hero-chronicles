<script lang="ts">
  // ── SPRITE TEST — standalone debug tool to verify a Blender/Meshy sprite
  // camera angle (Summoners War style back/front) inside a real 3v3 diagonal
  // formation. Isolated dev tool, reached only via ?spritetest=1. All the
  // scene logic + the CHARACTERS config lives in ./spritetest/SpriteTestScene.js
  // — this file is just the boot sequence + the DOM control panel driving it
  // via window.__spriteTest, matching this project's own SpriteAnim.svelte /
  // SummonScene.svelte / ChestScene.svelte convention exactly.
  let { onClose }: { onClose: () => void } = $props();

  let stageEl = $state<HTMLDivElement | null>(null);
  let status = $state("Booting…");
  let characters = $state<string[]>([]);
  let animations = $state<string[]>([]);
  let missing = $state<string[]>([]);

  let animation = $state("idle");
  let frameRate = $state(12);
  let flip = $state(false);
  let showBattleBg = $state(false);
  let debugOverlay = $state(false);
  let scale = $state(1.0);
  let mode = $state<"formation" | "compare">("formation");

  $effect(() => {
    const container = stageEl;
    if (!container) return;
    let game: any = null;
    let disposed = false;
    let poll: any = null;

    (async () => {
      const probe = document.createElement("canvas");
      if (!(probe.getContext("webgl2") || probe.getContext("webgl"))) {
        status = "WebGL unavailable — sprite preview needs it.";
        return;
      }
      const Phaser = (await import("phaser")).default;
      if (disposed || !container) return;
      (globalThis as any).Phaser = Phaser;

      const { default: SpriteTestScene, CHARACTERS, probeAvailability } = await import("./spritetest/SpriteTestScene.js");
      if (disposed || !container) return;

      characters = Object.keys(CHARACTERS);
      const animSet = new Set<string>();
      for (const c of Object.values(CHARACTERS) as any[]) for (const a of c.animations) animSet.add(a);
      animations = Array.from(animSet);
      if (!animations.includes(animation)) animation = animations[0] ?? "idle";

      status = "Checking which atlases actually exist…";
      const availableKeys = await probeAvailability();
      if (disposed || !container) return;

      // No `scene:` in the config — Phaser's SceneManager boots
      // ASYNCHRONOUSLY, so calling game.scene.add() right after
      // `new Phaser.Game(...)` silently no-ops (the same documented gotcha
      // EquipmentScene.svelte/WorldMapScene.svelte both wait out below).
      game = new Phaser.Game({
        type: Phaser.AUTO,
        parent: container,
        width: 1280,
        height: 720,
        transparent: true,
        scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
      });

      const bootedGame = game;
      await new Promise<void>((resolve) => {
        if (bootedGame.isBooted) { resolve(); return; }
        bootedGame.events.once("ready", () => resolve());
        setTimeout(resolve, 3000);
      });
      if (disposed || !container) return;

      game.scene.add("SpriteTest", SpriteTestScene, true, { availableKeys });

      // window.__spriteTest is set inside the scene's own create() — poll
      // briefly for it, same reason as the boot wait above.
      let tries = 0;
      poll = setInterval(() => {
        tries++;
        const api = (window as any).__spriteTest;
        if (api) {
          clearInterval(poll);
          api.setAnimation(animation);
          api.setFrameRate(frameRate);
          api.setFlip(flip);
          api.setBackground(showBattleBg);
          api.setDebug(debugOverlay);
          api.setScale(scale);
          missing = api.missingAtlases();
          status = missing.length
            ? `${missing.length} atlas(es) missing — showing placeholders. See console.`
            : "All configured atlases loaded.";
        } else if (tries > 200) {
          clearInterval(poll);
          status = "Scene never reported ready.";
        }
      }, 25);
    })().catch((e) => { status = "Failed: " + (e as Error).message; console.error("[spritetest]", e); });

    return () => {
      disposed = true;
      if (poll) clearInterval(poll);
      try { game?.destroy(true); } catch { /* noop */ }
      delete (window as any).__spriteTest;
    };
  });

  function api() { return (window as any).__spriteTest; }

  function onAnimation(a: string) { animation = a; api()?.setAnimation(a); }
  function onFrameRate(v: number) { frameRate = v; api()?.setFrameRate(v); }
  function onFlip(v: boolean) { flip = v; api()?.setFlip(v); }
  function onBattleBg(v: boolean) { showBattleBg = v; api()?.setBackground(v); }
  function onDebug(v: boolean) { debugOverlay = v; api()?.setDebug(v); }
  function onScale(v: number) { scale = v; api()?.setScale(v); }
  function toFormation() { mode = "formation"; api()?.showFormation(); }
  function toCompare() { mode = "compare"; api()?.compareSizes(); }
  function refreshMissing() { missing = api()?.missingAtlases() ?? []; }
</script>

<div class="wrap">
  <button class="close" onclick={onClose} aria-label="Close">✕</button>
  <div class="title">🧍 Sprite Test — camera-angle preview (debug only)</div>

  <div class="cols">
    <div class="stage" bind:this={stageEl}></div>

    <div class="panel">
      <label>Animation
        <select bind:value={animation} onchange={() => onAnimation(animation)}>
          {#each animations as a (a)}<option value={a}>{a}</option>{/each}
        </select>
      </label>

      <label>FPS <input type="range" min="6" max="30" step="1" bind:value={frameRate} oninput={() => onFrameRate(frameRate)} /><span>{frameRate}</span></label>
      <label>Scale <input type="range" min="0.5" max="2" step="0.05" bind:value={scale} oninput={() => onScale(scale)} /><span>{scale.toFixed(2)}</span></label>

      <label class="check"><input type="checkbox" bind:checked={flip} onchange={() => onFlip(flip)} /> Flip horizontal</label>
      <label class="check"><input type="checkbox" bind:checked={showBattleBg} onchange={() => onBattleBg(showBattleBg)} /> Battle background (vs flat gray)</label>
      <label class="check"><input type="checkbox" bind:checked={debugOverlay} onchange={() => onDebug(debugOverlay)} /> Debug overlay (bbox / ground line / info)</label>

      <div class="group">Layout</div>
      <div class="row">
        <button class:active={mode === "formation"} onclick={toFormation}>3v3 formation</button>
        <button class:active={mode === "compare"} onclick={toCompare}>Compare sizes (idle)</button>
      </div>

      <div class="status">{status}</div>
      {#if missing.length}
        <div class="missing">
          <b>Missing atlases ({missing.length}):</b>
          <ul>{#each missing as m (m)}<li>{m}</li>{/each}</ul>
          <button class="refresh" onclick={refreshMissing}>Re-check</button>
        </div>
      {/if}

      <div class="howto">
        <b>Add a character/animation:</b> edit <code>CHARACTERS</code> at the
        top of <code>spritetest/SpriteTestScene.js</code> — nothing else needs
        to change.<br /><br />
        <b>Drop sprite files at:</b><br />
        <code>web/public/assets/sprites/&lt;hero&gt;/&lt;animation&gt;/&lt;back|front&gt;/atlas.png</code><br />
        <code>web/public/assets/sprites/&lt;hero&gt;/&lt;animation&gt;/&lt;back|front&gt;/atlas.json</code>
      </div>
    </div>
  </div>
</div>

<style>
  .wrap { position: fixed; inset: 0; z-index: 960; background: #0a0a12; color: #e8e2d0; overflow: auto; padding: 16px; }
  .close { position: absolute; right: 16px; top: 14px; width: 32px; height: 32px; border-radius: 50%; border: 1px solid rgba(232,196,118,0.5); background: rgba(10,10,10,0.7); color: #f3e2bf; cursor: var(--cursor-pointer); }
  .title { font: 800 15px Manrope, sans-serif; color: #ffd982; margin: 2px 0 12px; }
  .cols { display: grid; grid-template-columns: 1fr 340px; gap: 14px; }
  @media (max-width: 780px) { .cols { grid-template-columns: 1fr; } }
  .stage { min-height: 460px; height: 65vh; background: repeating-conic-gradient(#222 0% 25%, #2b2b2b 0% 50%) 50% / 24px 24px; border-radius: 8px; overflow: hidden; }
  .panel { background: rgba(20,18,14,0.6); border: 1px solid rgba(232,196,118,0.28); border-radius: 10px; padding: 12px; }
  label { display: flex; align-items: center; gap: 6px; font: 600 11px Manrope, sans-serif; color: rgba(255,255,255,0.8); margin: 6px 0; }
  label.check { justify-content: flex-start; }
  select, input[type="range"] { flex: 1; }
  select { font: 700 12px Manrope, sans-serif; color: #f3e2bf; background: rgba(20,18,14,0.85); border: 1px solid rgba(232,196,118,0.45); border-radius: 6px; padding: 4px 6px; }
  label span { min-width: 34px; text-align: right; color: #ffd982; }
  .group { font: 800 11px Manrope, sans-serif; color: #ffd982; margin: 10px 0 4px; }
  .row { display: flex; flex-wrap: wrap; gap: 6px; }
  .row button { font: 700 12px Manrope; color: #201607; background: linear-gradient(180deg,#ffd982,#cf8a2a); border: none; border-radius: 7px; padding: 6px 12px; cursor: var(--cursor-pointer); opacity: 0.6; }
  .row button.active { opacity: 1; }
  .status { margin-top: 12px; font: 600 12px Manrope; color: #9fe0a0; }
  .missing { margin-top: 8px; font: 600 11px/1.5 Manrope; color: #ff9d9d; background: rgba(255,80,80,0.08); border: 1px solid rgba(255,80,80,0.3); border-radius: 6px; padding: 8px; }
  .missing ul { margin: 4px 0 6px 16px; padding: 0; max-height: 140px; overflow: auto; }
  .missing .refresh { font: 700 11px Manrope; color: #201607; background: #ffd982; border: none; border-radius: 5px; padding: 3px 8px; cursor: var(--cursor-pointer); }
  .howto { margin-top: 12px; font: 500 11px/1.6 Manrope, sans-serif; color: rgba(255,255,255,0.72); }
  .howto code { background: rgba(255,255,255,0.08); padding: 1px 4px; border-radius: 3px; color: #ffd982; word-break: break-all; }
</style>
