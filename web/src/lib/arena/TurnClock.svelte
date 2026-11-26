<script lang="ts">
  /**
   * The ranked turn clock over a live battle: whose turn it is and how long is
   * left before the server takes it on auto-play (pvp.live.turnTimeoutMs).
   *
   * The number is the SERVER's (`turnEndsInMs` from the last poll), only
   * counted down here between polls so it does not jump - the server decides
   * when a turn runs out, never this clock. On the village kit (a frame_button
   * on a pass-through Stage), so it takes no press from the battle under it.
   */
  import { onMount } from "svelte";
  import { GOLD, TEXT_PRIMARY, DESIGN_W } from "../equipment/shared.js";
  import { warmTints, framePairs, frameSrc } from "../ui/tint";
  import { warmFrames } from "../ui/nineSlice";
  import { bumpPaint } from "../ui/stageContext.svelte";
  import Stage from "../ui/Stage.svelte";
  import Box from "../ui/Box.svelte";
  import Label from "../ui/Label.svelte";
  import { clockText } from "./turnClock";

  let { yourTurn, endsInMs, receivedAt, opponentAway = false, opponentLoading = false }: {
    yourTurn: boolean;
    /** The server's ms left on the turn, as of `receivedAt`. */
    endsInMs: number;
    /** performance.now() when that number arrived. */
    receivedAt: number;
    opponentAway?: boolean;
    /** The opponent's screen is still building the fight. */
    opponentLoading?: boolean;
  } = $props();

  const ACTIVE_GOLD = 0xf5d696;
  const ACTIVE_GOLD_TEXT = "#f5d696";
  const WARN_TEXT = "#e8a33b";
  const BOX = { w: 340, h: 56, y: 18 };
  const box = { x: Math.round(DESIGN_W / 2 - BOX.w / 2), y: BOX.y, w: BOX.w, h: BOX.h };

  let now = $state(performance.now());
  let resolution = $state(1);
  const left = $derived(Math.max(0, endsInMs - (now - receivedAt)));
  const text = $derived(clockText(yourTurn, left, opponentAway, opponentLoading));
  const urgent = $derived(left < 5000);

  onMount(() => {
    const id = setInterval(() => (now = performance.now()), 250);
    return () => clearInterval(id);
  });

  async function paint(res: number) {
    await warmTints(framePairs([["frame_button", GOLD], ["frame_button", ACTIVE_GOLD]]));
    await warmFrames(
      [
        { src: frameSrc("frame_button"), tint: GOLD, w: box.w, h: box.h },
        { src: frameSrc("frame_button"), tint: ACTIVE_GOLD, w: box.w, h: box.h },
      ],
      res,
    );
    bumpPaint();
  }
  $effect(() => {
    const res = resolution;
    void paint(res);
  });
</script>

<div class="tc-layer" aria-live="polite">
  <Stage panel={box} passThrough onresolution={(r) => (resolution = r)}>
    <Box x={box.x} y={box.y} w={box.w} h={box.h} frame="frame_button" tint={yourTurn ? ACTIVE_GOLD : GOLD} backdrop>
      <Label
        x={box.w / 2} y={box.h / 2} {text} size={18} family="cinzel" weight="700" spacing={1}
        color={urgent ? WARN_TEXT : yourTurn ? ACTIVE_GOLD_TEXT : TEXT_PRIMARY} align="center" baseline="middle"
      />
    </Box>
  </Stage>
</div>

<style>
  /* Over the battle (.battle is fixed at z-index 60), taking no press. */
  .tc-layer { position: fixed; inset: 0; z-index: 61; pointer-events: none; }
</style>
