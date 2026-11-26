<!--
  Test host: mounts <Battle> the way App.svelte does - inside {#if battle} -
  so a test can leave a fight as the game does: `battle` goes null first,
  and the {#if} unmounts the battle after. Used by battleExit.test.ts.
-->
<script lang="ts">
  import Battle from "../Battle.svelte";
  import type { BattleState } from "../api";

  let { battle, speed = 1 }: { battle: BattleState | null; speed?: number } = $props();
</script>

{#if battle}
  <Battle {battle} {speed} onSubmit={() => {}} onExit={() => {}} />
{/if}
