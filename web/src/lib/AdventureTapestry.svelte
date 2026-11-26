<script lang="ts">
  /**
   * ADVENTURE in the PC village: a navy tapestry hung down the right of the
   * window, with the strip of the world map that holds Nelychbo, the Arena and
   * Dragonscar sewn into it, in the HUD's own navy and gold. The
   * whole tapestry is the button; it opens Adventure.
   *
   * The map shows the account's progress: the strip is drawn dimmed, and each
   * region the account has unlocked on the world map (account.unlockedRegions,
   * the map's own save) gets its colour layer over it - the strip cut to that
   * region's territory in world/regions_paint.png, baked by
   * tools/hud_tapestry/bake_map.py from adventureTapestry.json. A region's
   * plaque on the painted map says its name once open, "Locked" until then.
   *
   * Drawn at 336x960 and scaled down to the window's height (the PC layout
   * reaches 1280x680, pcLayout.ts). Its hover recolours the lines it already
   * has - the stitches, the map's frame, the medallion's ring - and lifts the
   * colour of the open lands; no glow (the UI kit's rule).
   */
  import { PLAQUES, REGIONS } from "./world/worldRegions.js";
  import strip from "./adventureTapestry.json";
  import { tutTarget, type TutTargetParam } from "./tutorial/targets";

  let { unlocked = [], onOpen, onPrefetch, target = null }: {
    /** account.unlockedRegions: the world map's region ids. */
    unlocked?: readonly string[];
    onOpen: () => void;
    onPrefetch?: () => void;
    /** The tutorial's target: the only way into Adventure on the PC layout. */
    target?: TutTargetParam;
  } = $props();

  /** The design size; the top it hangs from and the room kept below it. */
  const W = 336, H = 960, TOP = 92, BOTTOM = 28;
  /** The map panel inside the tapestry, in design px. */
  const MAP = { x: 18, y: 78, w: 300, h: 640 };

  let innerHeight = $state(1080);
  const scale = $derived(Math.min(1, Math.max(0.3, (innerHeight - TOP - BOTTOM) / H)));

  const open = $derived(new Set(unlocked));
  const layers = $derived(strip.layers.filter((id) => open.has(id)));
  const names: Record<string, string> = Object.fromEntries(REGIONS.map((r: { id: string; name: string }) => [r.id, r.name]));
  const PLAQUE_TABLE = PLAQUES as Record<string, { cx: number; cy: number; w: number; h: number }>;
  /** The painted plaques that fall inside the strip, placed on the panel. */
  const plaques = Object.entries(PLAQUE_TABLE)
    .map(([id, p]) => ({
      id,
      x: ((p.cx - p.w / 2 - strip.strip.x) / strip.strip.w) * MAP.w,
      y: ((p.cy - p.h / 2 - strip.strip.y) / strip.strip.h) * MAP.h,
      w: (p.w / strip.strip.w) * MAP.w,
      h: (p.h / strip.strip.h) * MAP.h,
    }))
    .filter((p) => p.x >= 0 && p.y >= 0 && p.x + p.w <= MAP.w && p.y + p.h <= MAP.h);
  /** Every region the account has open, on the strip or not. */
  const lands = $derived(REGIONS.filter((r: { id: string }) => open.has(r.id)).length);
</script>

<svelte:window bind:innerHeight />

<button class="tapestry" aria-label="Adventure" style="--s:{scale}" use:tutTarget={target} onclick={onOpen} onpointerenter={() => onPrefetch?.()}>
  <span class="cloth"></span>
  <svg class="stitch" viewBox="0 0 {W} {H - 20}" aria-hidden="true"><path d="M10,10 H{W - 10} V842 L{W / 2},928 L10,842 Z" /></svg>
  <span class="rod"></span>
  <span class="loops"><i></i><i></i><i></i><i></i><i></i></span>
  <span class="title">The known world</span>
  <span class="panel-map" style="left:{MAP.x}px;top:{MAP.y}px;width:{MAP.w}px;height:{MAP.h}px">
    <span class="lands">
      <span class="land locked"></span>
      {#each layers as id (id)}<span class="land open" style="background-image:url(/hud/tapestry/open-{id}.webp)"></span>{/each}
    </span>
    {#each plaques as p (p.id)}
      <span class="plq" class:off={!open.has(p.id)} style="left:{p.x}px;top:{p.y}px;width:{p.w}px;height:{p.h}px">
        {#if open.has(p.id)}{names[p.id]}{:else}<img src="/ui/icons/padlock.png" alt="" />Locked{/if}
      </span>
    {/each}
  </span>
  <span class="cta">Adventure</span>
  <span class="sub">{lands === 0 ? "The world awaits" : lands === 1 ? "1 land open" : `${lands} lands open`}</span>
  <span class="tassel l"></span><span class="tassel r"></span>
  <span class="medal"><img src="/hud/adventure.png" alt="" /></span>
</button>

<style>
  /* the HUD's palette (PcHud.svelte): navy #0b1a33 / rgba(1, 11, 22), gold #d6b06c / #ffe2a0, the gold gradient #ffd982 -> #cf8a2a, muted #8f9bb0 */
  .tapestry { position: absolute; right: 12px; top: 92px; width: 336px; height: 960px; padding: 0; border: 0; background: none; color: inherit; font: inherit;
    transform: scale(var(--s, 1)); transform-origin: top right; filter: drop-shadow(0 14px 18px rgba(0, 0, 0, 0.6)); }
  .tapestry > span, .tapestry > svg { position: absolute; display: block; }
  .rod { left: -2px; right: -2px; top: 0; height: 14px; border-radius: 7px; background: linear-gradient(180deg, #9a958c, #3c3934 60%, #1b1a17); }
  .rod::before, .rod::after { content: ""; position: absolute; top: -7px; width: 26px; height: 28px; border-radius: 50% 50% 40% 40%;
    background: radial-gradient(circle at 40% 30%, #ffe9b0, #cf8a2a 55%, #4a2c08); }
  .rod::before { left: -8px; } .rod::after { right: -8px; }
  .loops { left: 14px; right: 14px; top: -2px; height: 26px; display: flex !important; justify-content: space-between; }
  .loops i { width: 26px; height: 26px; border-radius: 6px 6px 3px 3px; background: linear-gradient(90deg, #030c18, #0f2140 50%, #030c18);
    box-shadow: inset 0 0 0 1px rgba(214, 176, 108, 0.35); }
  /* the cloth: woven, a swallowtail foot */
  .cloth { left: 0; right: 0; top: 20px; bottom: 0; clip-path: polygon(0 0, 100% 0, 100% 90%, 50% 100%, 0 90%);
    background:
      repeating-linear-gradient(0deg, rgba(0, 0, 0, 0.13) 0 1px, transparent 1px 3px),
      repeating-linear-gradient(90deg, rgba(180, 210, 255, 0.05) 0 1px, transparent 1px 3px),
      radial-gradient(120% 70% at 50% 40%, #13294a 0%, #0b1a33 55%, #020b17 100%);
    transition: filter 0.2s; }
  .stitch { left: 0; top: 20px; width: 336px; height: 940px; overflow: visible; }
  .stitch path { fill: none; stroke: rgba(214, 176, 108, 0.7); stroke-width: 2; stroke-dasharray: 6 5; transition: stroke 0.2s; }
  .title { left: 0; right: 0; top: 46px; font: 700 15px Cinzel, serif; letter-spacing: 0.3em; text-transform: uppercase; color: #d6b06c; text-shadow: 0 1px 0 #000; }
  /* the map panel: the strip dimmed into the night, the open lands in colour over it */
  .panel-map { background: #06101f; box-shadow: 0 0 0 3px #020b17, 0 0 0 4px rgba(214, 176, 108, 0.6), inset 0 0 30px rgba(0, 0, 0, 0.7); transition: box-shadow 0.2s; }
  .lands { position: absolute; inset: 0;
    -webkit-mask-image: radial-gradient(85% 76% at 50% 48%, #000 72%, transparent 100%); mask-image: radial-gradient(85% 76% at 50% 48%, #000 72%, transparent 100%); }
  .land { position: absolute; inset: 0; background: url(/hud/tapestry/map.jpg) 0 0 / 100% 100% no-repeat; }
  .land.open { background-size: 100% 100%; filter: saturate(0.85) brightness(0.95); transition: filter 0.25s; }
  .land.locked { filter: grayscale(1) brightness(0.42) contrast(1.1) sepia(0.35) hue-rotate(175deg) saturate(1.6); }
  /* the painted plaques: the name once open, "Locked" until then */
  .plq { position: absolute; display: flex; align-items: center; justify-content: center; gap: 4px; font: 800 11px Cinzel, serif; letter-spacing: 0.06em;
    color: #4a2a0c; text-transform: uppercase; white-space: nowrap; }
  .plq.off { color: #b9c3d3; text-shadow: 0 1px 2px #000; }
  .plq img { width: 14px; height: 14px; filter: grayscale(1) brightness(0.6); }
  .cta { left: 0; right: 0; top: 744px; font: 800 36px Cinzel, serif; letter-spacing: 0.08em; text-transform: uppercase;
    background: linear-gradient(180deg, #ffe2a0, #ffd982 45%, #cf8a2a); -webkit-background-clip: text; background-clip: text; color: transparent;
    filter: drop-shadow(0 2px 0 #000); transition: filter 0.2s; }
  .sub { left: 0; right: 0; top: 792px; font: 700 12px Manrope, sans-serif; letter-spacing: 0.22em; text-transform: uppercase; color: #8f9bb0; }
  /* the medallion on the point, a tassel either side */
  .medal { left: 50%; top: 832px; width: 92px; height: 92px; margin-left: -46px; border-radius: 50%;
    background: radial-gradient(circle at 38% 32%, #ffe9b0, #d6b06c 45%, #6b4a14 100%); box-shadow: 0 6px 10px rgba(0, 0, 0, 0.6); transition: background 0.2s; }
  .medal img { position: absolute; left: 9px; top: 9px; width: 74px; height: 74px; border-radius: 50%; box-shadow: 0 0 0 2px #020b17; }
  .tassel { top: 866px; width: 12px; height: 70px; background: repeating-linear-gradient(90deg, #ffd982 0 2px, #9a6a22 2px 3px);
    clip-path: polygon(30% 0, 70% 0, 70% 20%, 100% 100%, 0 100%, 30% 20%); }
  .tassel.l { left: 6px; } .tassel.r { right: 6px; }

  /* hover: the lines it has turn light gold, the open lands come up */
  .tapestry:hover .cloth { filter: brightness(1.25); }
  .tapestry:hover .stitch path { stroke: #ffe2a0; }
  .tapestry:hover .panel-map { box-shadow: 0 0 0 3px #020b17, 0 0 0 4px #ffe2a0, inset 0 0 30px rgba(0, 0, 0, 0.7); }
  .tapestry:hover .land.open { filter: saturate(1.2) brightness(1.12); }
  .tapestry:hover .cta { filter: drop-shadow(0 2px 0 #000) brightness(1.15); }
  .tapestry:hover .medal { background: radial-gradient(circle at 38% 32%, #fff6d8, #ffe2a0 45%, #9a6a22 100%); }
</style>
