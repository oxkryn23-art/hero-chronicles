<script lang="ts">
  /**
   * "Rotate your device": what a phone or tablet held upright shows instead of
   * the game (the developer, 2026-10-11 - the game is played in landscape
   * only). Mounted beside #app, never inside it (main.ts), so it covers the
   * whole screen and not just the stage; #app is `inert` meanwhile
   * (landscapeStage.ts), and the game under it keeps running with its state,
   * so turning the device back carries on exactly where it was.
   *
   * Built from the UI kit like every other window - the Stage's design space,
   * the gold `frame_rect` on its backdrop, a Cinzel label - and the painted
   * device turning (the icon pack of 2026-10-28). No emoji.
   */
  import { DESIGN_W, DESIGN_H, GOLD_HEX } from "./ui/designSpace";
  import Stage from "./ui/Stage.svelte";
  import Box from "./ui/Box.svelte";
  import Label from "./ui/Label.svelte";
  import { buildFrame } from "./ui/nineSlice";
  import { frameSrc } from "./ui/tint";
  import { bumpPaint } from "./ui/stageContext.svelte";
  import { blockCanvas } from "./tutorial/blockCanvas";
  import { portrait } from "./landscapeStage";
  import { UI_ICON } from "./ui/uiIcons";

  const WIN = { w: 1000, h: 620 };
  const x = Math.round((DESIGN_W - WIN.w) / 2);
  const y = Math.round((DESIGN_H - WIN.h) / 2);
  const TEXT = "Rotate your device";

  /** The frame is painted at the stage's resolution once that is known (as Modal does). */
  function warm(resolution: number) {
    void buildFrame(frameSrc("frame_rect"), WIN.w, WIN.h, { resolution })
      .then(() => bumpPaint())
      .catch(() => { /* a frame that will not paint leaves the window borderless */ });
  }
</script>

{#if $portrait}
  <div class="ls-rotate" use:blockCanvas role="alertdialog" aria-modal="true" aria-label={TEXT}>
    <Stage panel={{ x: 0, y: 0, w: DESIGN_W, h: DESIGN_H }} scrim="transparent" onresolution={warm}>
      <Box {x} {y} w={WIN.w} h={WIN.h} frame="frame_rect" backdrop>
        <!-- the painted device and its turn (ui/icons/rotate-device.png, the
             icon pack of 2026-10-28; drawn in SVG until then): 63 % of its
             picture, so 420 px makes the drawn one's ~260 -->
        <img class="ls-rotate-icon" src={UI_ICON.rotateDevice} alt="" aria-hidden="true" width="420" height="420"
          style:left="{(WIN.w - 420) / 2}px" style:top="10px" />
        <Label
          x={WIN.w / 2} y={480} text={TEXT} size={64} family="cinzel" weight="700"
          color={GOLD_HEX} align="center" baseline="middle" spacing={2}
        />
      </Box>
    </Stage>
  </div>
{/if}

<style>
  /* Over everything - the whole screen, not the stage - and opaque: the game
     is not played upright, so it is not shown upright either. */
  .ls-rotate {
    position: fixed;
    inset: 0;
    z-index: 2147483000;
    background:
      radial-gradient(ellipse 60% 45% at 50% 50%, rgba(232, 196, 118, 0.08), rgba(232, 196, 118, 0) 70%),
      radial-gradient(ellipse at 50% 50%, #15120d 0%, #0a0907 60%, #040303 100%);
    touch-action: none;
  }
  /* the picture rocks a little the way it asks the device to turn */
  .ls-rotate-icon { position: absolute; animation: ls-rock 2.8s ease-in-out infinite; }
  @keyframes ls-rock {
    0%, 22% { transform: rotate(0deg); }
    50%, 78% { transform: rotate(14deg); }
    100% { transform: rotate(0deg); }
  }
  @media (prefers-reduced-motion: reduce) {
    .ls-rotate-icon { animation: none; }
  }
</style>
