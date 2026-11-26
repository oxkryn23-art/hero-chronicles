<script lang="ts">
  // Test stand-in for BattleSpriteScene.svelte: no Phaser, no WebGL - it puts
  // the `units` Battle hands the sprite scene on `globalThis.__testSpriteUnits`,
  // so a test can run them through the scene's own buildRenderList.
  let { units, onSpritesReady }: { units?: unknown[]; onSpritesReady?: () => void; [k: string]: unknown } = $props();
  $effect(() => {
    (globalThis as { __testSpriteUnits?: unknown[] }).__testSpriteUnits = units ?? [];
    onSpritesReady?.();
  });
</script>
