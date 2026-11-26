<script lang="ts">
  /** ChestScene's place in ChestReward.defeatChest.test.ts: its props on a global, so a test can play the scene's own moments. */
  let props = $props();
  $effect(() => {
    (globalThis as any).__chestSceneStub = { dim: props.dim, onOpening: props.onOpening, onLidOpen: props.onLidOpen, onOpened: props.onOpened };
  });
</script>
