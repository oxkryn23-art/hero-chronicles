<script lang="ts">
  /**
   * The ONE hero slot, as `equipment/shared.js`'s `buildHeroTile` draws it:
   * the gold frame_slot, the element aura over its interior, and the hero's
   * portrait masked into a square inside it. A hero with no portrait gets the
   * monogram letter the Phaser tile has always drawn instead.
   *
   * THE AURA IS THE ELEMENT, NEVER THE RARITY — the developer's own colour rule,
   * and the one thing that makes a hero tile different from ItemTile. Phaser
   * paints a white radial texture and tints it; a tint on white reproduces the
   * colour exactly, so here it is that same gradient in CSS, with the same
   * stops (full strength to 75% of the radius, then a fade) and the same alpha.
   * The plateau is not decoration: the portrait covers the inner ~80%, so a
   * plain centre-to-edge fade spends its brightest paint where nothing shows.
   *
   * A hero with a HEAD AVATAR (heroArt.ts's avatarOf) draws that instead: the
   * aura, its lightning and the head composited into one image and cut to the
   * frame's interior, exactly as the Phaser tile prefers it. One hero has one
   * today, and a tile that fell back to the portrait for that hero would look
   * different from every other screen showing it.
   */
  import { GOLD, GOLD_DIM, TEXT_UNIFIED, TEXT_DIM, AURA_ALPHA } from "../equipment/shared.js";
  import { ELEMENT_GLOW } from "../elementGlow";
  import { tinted } from "./tint";
  import { heroAvatarUrl, DIM_TINT } from "./heroAvatar";
  import { paintTick, stageResolutionOf } from "./stageContext.svelte";
  import Box from "./Box.svelte";
  import type { TutTargetParam } from "../tutorial/targets";
  import LevelBadge from "./LevelBadge.svelte";
  import { UI_ICON } from "./uiIcons";

  let {
    x,
    y,
    size,
    hero,
    /** A hero that cannot be acted on: dim frame, greyed avatar or portrait, no aura. */
    dim = false,
    /** A lit frame — the kit's rule: recolour the frame's own line, never add one. */
    selected = false,
    /** The portrait's inset from the tile's edge. The Phaser default is 16. */
    inset = 16,
    /** Collection's grid draws no element aura — its own look. */
    aura: wantAura = true,
    /**
     * A small filled circle in the top-right corner: ONE secondary yes/no
     * fact, whatever the caller's mode needs it to be. This kit has twice
     * tried a second marker (a checkmark, then a star) and reverted both.
     */
    dot = false,
    /** The monogram's size when there is no portrait. */
    glyphSize = null,
    onclick = null,
    tut = null,
    label = null,
    /** The hero's level, drawn on the tile (levelBadge.ts). Left out, nothing is. */
    level = null,
    /**
     * The avatar file fitted to the stage's resolution (bakedArt.ts bakedAvatarUrl) instead of the twice-size one.
     * Only for a screen that does not warm its avatars ahead (the Arena's pick): a warmed file is the twice-size one.
     */
    fit = false,
    /** Not yet: the tile waits on its loading look and asks for no file (a roster row scrolled out of sight). */
    defer = false,
  }: {
    x: number;
    y: number;
    size: number;
    hero: {
      name?: string | null;
      element?: string | null;
      portraitUrl?: string | null;
      /** The composited head avatar's source art, when this hero has one. */
      avatarUrl?: string | null;
      avatarMaskUrl?: string | null;
      /** What that avatar's pattern is seeded from: the hero's own id. */
      heroId?: string | null;
    } | null;
    dim?: boolean;
    selected?: boolean;
    inset?: number;
    aura?: boolean;
    dot?: boolean;
    glyphSize?: number | null;
    onclick?: ((e: MouseEvent) => void) | null;
    tut?: TutTargetParam;
    label?: string | null;
    level?: number | null;
    fit?: boolean;
    defer?: boolean;
  } = $props();

  const stageResolution = stageResolutionOf();

  /** The aura sits closer to the frame than the portrait — see the header. */
  const AURA_INSET = 6;
  /** The muted-icon convention, the same value the Phaser tile uses. */
  // DIM_TINT lives beside the avatar painter now (ui/heroAvatar.ts), so a
  // dimmed avatar and a dimmed portrait cannot drift apart.

  const glyph = $derived((hero?.name || "?").charAt(0).toUpperCase());
  /** The baked avatar's url, when this hero has one (heroAvatar.ts). */
  const avatar = $derived.by(() => {
    if (!hero?.avatarUrl || defer) return "";
    // A dimmed hero gets its avatar too, baked without aura and darkened by
    // the portrait's own tint; the portrait below is only for a hero with no
    // avatar at all.
    return heroAvatarUrl({
      avatarUrl: hero.avatarUrl,
      avatarMaskUrl: hero.avatarMaskUrl,
      seedId: hero.heroId ?? "",
      element: hero.element ?? null,
      size,
      framed: true,
      ...(dim ? { dim: true } : {}),
      ...(fit ? { resolution: stageResolution() } : {}),
    });
  });
  // The avatar carries its own aura, so the tile must not draw a second one -
  // and a hero whose avatar has not LOADED yet is PENDING, not auraed: the
  // coloured disc it used to show there read as a broken picture (2026-10-02).
  // Loaded, not merely named: the url is known at once, the file is not.
  let landed = $state("");
  let avatarEl: HTMLImageElement | undefined = $state();
  $effect(() => {
    // an image the browser already holds may not fire `load` for this element
    if (avatarEl && avatar && avatarEl.complete && avatarEl.naturalWidth > 0) landed = avatar;
  });
  const pending = $derived(!!hero?.avatarUrl && (!avatar || landed !== avatar));
  const aura = $derived(
    wantAura && !dim && !avatar && !pending && hero?.element ? ELEMENT_GLOW[hero.element as never] : null,
  );
  const tint = $derived(dim ? GOLD_DIM : selected ? 0xffe9a8 : GOLD);
  /** A dimmed portrait takes the SAME multiply the Phaser tile puts on it,
   *  through the kit's tint — painted, so it re-reads once the cache fills. */
  const portrait = $derived.by(() => {
    paintTick();
    const url = hero?.portraitUrl ?? null;
    if (!url) return null;
    return dim ? tinted(url, DIM_TINT) : url;
  });
</script>

<!-- z 0: the tile is its own stacking context, so its level badge and its dot
     (z-index 1 inside it) stay inside it. Without one they competed with the
     whole screen: in Equipment the comparison panel covers the roster, and the
     covered tiles' "LV 20" badges showed through over AUTO SELECT and CONFIRM
     (found 2026-10-12). -->
<Box {x} {y} w={size} h={size} frame="frame_slot" {tint} {onclick} {label} {tut} z={0}>
  {#if aura}
    <div
      class="ui-herotile-aura"
      style:left="{AURA_INSET}px" style:top="{AURA_INSET}px"
      style:width="{size - AURA_INSET * 2}px" style:height="{size - AURA_INSET * 2}px"
      style:opacity={AURA_ALPHA}
      style:background="radial-gradient(circle closest-side, {aura} 0%, {aura} 75%, transparent 100%)"
    ></div>
  {/if}
  {#if dot}
    <img class="ui-herotile-dot" src={UI_ICON.favouriteMark} alt="" style:right="{1}px" style:top="{1}px" />
  {/if}
  {#if pending}
    <!-- Its avatar is being painted: a quiet dark tile with a small spinner,
         replaced by the avatar the moment it lands. -->
    <div
      class="ui-herotile-pending" class:dim
      style:left="{inset}px" style:top="{inset}px"
      style:width="{size - inset * 2}px" style:height="{size - inset * 2}px"
    ><span class="ui-herotile-spinner" style:width="{Math.round(size * 0.3)}px" style:height="{Math.round(size * 0.3)}px"></span></div>
  {/if}
  {#if avatar}
    <!-- Aura, lightning and head in one image, already cut to the frame's
         interior — nothing else goes over it. -->
    <img
      class="ui-herotile-avatar" src={avatar} alt="" bind:this={avatarEl}
      style:width="{size}px" style:height="{size}px" style:visibility={landed === avatar ? "visible" : "hidden"}
      onload={() => (landed = avatar)}
      onerror={() => console.error(`HeroTile: ${avatar} did not load`)}
    />
  {:else if portrait}
    <!-- Masked to a square inside the frame and filled edge to edge, exactly
         as the Phaser tile scales by max(target/w, target/h). -->
    <div
      class="ui-herotile-mask"
      style:left="{inset}px" style:top="{inset}px"
      style:width="{size - inset * 2}px" style:height="{size - inset * 2}px"
    >
      <img src={portrait} alt="" />
    </div>
  {:else if !hero?.avatarUrl}
    <!-- The monogram is for a tile with no art at all. A hero whose avatar
         is still being painted shows the empty frame on its aura instead. -->
    <div
      class="ui-herotile-glyph"
      style:width="{size}px" style:height="{size}px"
      style:font-size="{glyphSize ?? Math.round(size * 0.24)}px"
      style:color={dim ? TEXT_DIM : TEXT_UNIFIED}
    >{glyph}</div>
  {/if}
  {#if level != null}
    <!-- Bottom-right, inside the frame (levelBadge.ts). -->
    <LevelBadge {level} {size} {dim} />
  {/if}
</Box>

<style>
  .ui-herotile-avatar { position: absolute; left: 0; top: 0; display: block; }
  /* Drawn over the art, not under it, and never touching the frame's tint.
     The painted gold mark (ui/icons/favourite-mark.png, the icon pack of
     2026-10-28; a pale 14 px dot until then): the mark is 60 % of its
     picture, so 26 px, its centre where the dot's was. */
  .ui-herotile-dot {
    position: absolute; width: 26px; height: 26px; z-index: 1;
    filter: drop-shadow(0 1px 2px rgba(0, 0, 0, 0.8));
  }
  .ui-herotile-aura { position: absolute; border-radius: 50%; }
  .ui-herotile-pending {
    position: absolute; display: flex; align-items: center; justify-content: center;
    background: #0d1520;
  }
  .ui-herotile-spinner {
    box-sizing: border-box; border-radius: 50%;
    border: 3px solid rgba(214, 176, 108, 0.22); border-top-color: rgba(214, 176, 108, 0.9);
    animation: ui-herotile-spin 0.9s linear infinite;
  }
  .ui-herotile-pending.dim .ui-herotile-spinner { opacity: 0.5; }
  @keyframes ui-herotile-spin { to { transform: rotate(360deg); } }
  @media (prefers-reduced-motion: reduce) { .ui-herotile-spinner { animation: none; } }
  .ui-herotile-mask { position: absolute; overflow: hidden; }
  .ui-herotile-mask img { display: block; width: 100%; height: 100%; object-fit: cover; }
  .ui-herotile-glyph {
    position: absolute; left: 0; top: 0;
    display: flex; align-items: center; justify-content: center;
    font-family: Cinzel, Georgia, serif; font-weight: 700;
  }
</style>
