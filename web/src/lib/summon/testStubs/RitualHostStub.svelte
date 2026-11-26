<script lang="ts">
  // Test stand-in for SummonRitualHost.svelte: no Phaser, no WebGL - it reports
  // the platform's top at `globalThis.__testPlatformTop` the way the real host
  // does once its scene has drawn, so a test can see where the screen puts its
  // pity bar.
  let { onPlatformTop }: { onPlatformTop: (px: number) => void; [k: string]: unknown } = $props();
  $effect(() => {
    const px = (globalThis as { __testPlatformTop?: number }).__testPlatformTop;
    if (px != null) onPlatformTop(px);
  });
</script>
