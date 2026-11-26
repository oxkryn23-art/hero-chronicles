<script lang="ts">
  /**
   * The phone's line for the Arena's minigames (the PC HUD draws the same in
   * its turn order and its VS strip, PcBattleHud.svelte): the blessings each
   * side holds, as text - never a badge on a hero - and how far off the next
   * minigame is ("MINIGAME IN 2 ROUNDS", "MINIGAME NEXT ROUND"). Under ranked's turn clock
   * (TurnClock.svelte) when there is one, at the top otherwise (casual). On the
   * village kit's pass-through Stage, so it takes no press from the battle.
   */
  import { DESIGN_W } from "../equipment/shared.js";
  import Stage from "../ui/Stage.svelte";
  import Label from "../ui/Label.svelte";

  let { you, foe, minigame = null, underClock = false }: {
    /** The player's side's blessing lines (pcBattle.ts blessingLines). */
    you: string[];
    foe: string[];
    /** How far off the next minigame is, in words, or null. */
    minigame?: string | null;
    /** Ranked's clock is drawn above: start under it. */
    underClock?: boolean;
  } = $props();

  const LINE = 26;
  const top = $derived(underClock ? 18 + 56 + 10 : 18);
  const lines = $derived([
    ...(minigame ? [{ text: minigame, color: "#f5d696" }] : []),
    ...you.map((t) => ({ text: `YOU · ${t}`, color: "#a9d4ff" })),
    ...foe.map((t) => ({ text: `FOE · ${t}`, color: "#ffb3a8" })),
  ]);
  const box = $derived({ x: Math.round(DESIGN_W / 2 - 220), y: top, w: 440, h: Math.max(1, lines.length) * LINE });
</script>

{#if lines.length}
  <div class="ab-layer" aria-live="polite">
    <Stage panel={box} passThrough>
      {#each lines as l, i (i)}
        <Label x={DESIGN_W / 2} y={top + i * LINE + LINE / 2} text={l.text} size={17} family="manrope" weight="800"
          spacing={0.5} color={l.color} align="center" baseline="middle" />
      {/each}
    </Stage>
  </div>
{/if}

<style>
  /* Over the battle (.battle is fixed at z-index 60), beside the turn clock, taking no press. */
  .ab-layer { position: fixed; inset: 0; z-index: 61; pointer-events: none; }
  /* text straight over the field: a shadow so it reads on any map */
  .ab-layer :global(.ui-label) { text-shadow: 0 1px 2px #000, 0 0 6px #000; }
</style>
