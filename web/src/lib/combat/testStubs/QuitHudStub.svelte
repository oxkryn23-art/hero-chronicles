<script lang="ts">
  // Test stand-in for CombatHudScene.svelte: no Phaser - only the pause
  // window's quit, as a button that calls what Battle wired to `onQuit`
  // (QUIT DUNGEON's CONFIRM, or the Arena's "Forfeit?" YES). Its kind on
  // `data-kind`. The scene's own window is CombatHudScene.test.ts's.
  let { onQuit, quitKind = "dungeon" }: { onQuit?: () => void; quitKind?: string; [k: string]: unknown } = $props();
</script>

<button class="stubquit" data-kind={quitKind} onclick={() => onQuit?.()}>QUIT</button>
