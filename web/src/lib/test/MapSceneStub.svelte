<script lang="ts">
  /** WorldMapScene's place in MapLayer.test.ts: its props, live, on a global the test reads, and a way to bind its api. */
  let { api = $bindable(), ...props } = $props();
  $effect(() => {
    const seen: Record<string, unknown> = { setApi: (a: unknown) => { api = a; } };
    for (const k of ["fill", "awake", "rush", "underWindow", "insets", "inert", "onEnter", "closeUps", "onReady", "onLost"]) seen[k] = props[k];
    (globalThis as any).__mapSceneStub = seen;
  });
</script>
