<script lang="ts">
  // Test stand-in for BattleSpriteScene.svelte: no Phaser, no WebGL - it only
  // hands Battle the hit boxes a test put on `globalThis.__testHitBoxes`, the
  // way the real scene reports them once its sheets are on the GPU. A test
  // reports again through `globalThis.__testReportHitBoxes`, as the real scene
  // does when a figure is hidden or shown (a raised one under its column).
  let { onHitBoxes, onSpritesReady }: { onHitBoxes?: (b: Record<string, unknown>) => void; onSpritesReady?: () => void; [k: string]: unknown } = $props();
  (globalThis as { __testReportHitBoxes?: (b: Record<string, unknown>) => void }).__testReportHitBoxes = (b) => onHitBoxes?.(b);
  $effect(() => {
    onHitBoxes?.((globalThis as { __testHitBoxes?: Record<string, unknown> }).__testHitBoxes ?? {});
    onSpritesReady?.();
  });
</script>
